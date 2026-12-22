import logging
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List, Optional, Tuple
from collections import defaultdict
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update
from app.models import Account, Lead
from app.core.security import decrypt_token
from app.core.crm_client import crm_client
from app.config import settings
from app.sync.event_sync import (
    build_sync_context, upsert_lead, process_status_changed,
    process_lead_deleted, process_lead_restored, create_fallback_interval
)

logger = logging.getLogger("DeltaSync")

LEADS_COMMIT_CHUNK_SIZE = 40  # Stay safely below Postgres 64-savepoint subxact cache limit
EVENTS_FLUSH_EVERY_PAGES = 10  # Bound memory (~1,000 events) instead of buffering 20k raw dicts
MAX_DELTA_EVENTS_PAGES = 200  # safety cap: 200 * 100 = 20,000 events per slice
MAX_EVENT_BISECTIONS = 10
MIN_EVENT_SLICE_SECONDS = 60


async def _fetch_delta_events_slice(
    session: AsyncSession,
    account_id: int,
    subdomain: str,
    base_domain: str,
    token: str,
    slice_from_sec: int,
    slice_to_sec: int,
    ctx,
    touched_lead_ids: set,
) -> Tuple[int, bool, bool, bool]:
    """Fetches events in [slice_from_sec, slice_to_sec].

    Returns (events_count, hit_cap, auth_failed, fatal_error).
    """
    page = 1
    pages_in_batch = 0
    event_groups = defaultdict(list)
    events_count = 0
    last_events_first_id = None
    hit_cap = False

    while page <= MAX_DELTA_EVENTS_PAGES:
        status, data = await crm_client.request(
            subdomain=subdomain,
            base_domain=base_domain,
            token=token,
            method="GET",
            path="/api/v4/events",
            params={
                "filter[type][]": ["lead_status_changed", "lead_deleted", "lead_restored"],
                "filter[created_at][from]": slice_from_sec,
                "filter[created_at][to]": slice_to_sec,
                "page": page,
                "limit": 100,
            },
        )

        if status == 401:
            logger.warning(f"Account {account_id} token expired (401) during delta events fetch")
            await session.execute(
                update(Account).where(Account.id == account_id).values(token_status="expired")
            )
            await session.commit()
            return events_count, False, True, False

        if status == 204 or (status == 200 and not data):
            break
        if status != 200:
            logger.error(f"Error fetching delta events for account {account_id}: status={status}")
            await session.rollback()
            return events_count, False, False, True

        raw_embedded = data.get("_embedded") if isinstance(data, dict) else None
        embedded = raw_embedded if isinstance(raw_embedded, dict) else {}
        raw_items = embedded.get("events")
        items = raw_items if isinstance(raw_items, list) else []
        if not items:
            break

        # Loop detection
        current_first_id = items[0].get("id") if (items and isinstance(items[0], dict)) else None
        if current_first_id and current_first_id == last_events_first_id:
            logger.warning(
                f"Delta sync events: detected pagination loop on page {page} "
                f"in [{slice_from_sec}, {slice_to_sec}] for account {account_id}. Breaking."
            )
            hit_cap = True
            break
        last_events_first_id = current_first_id

        for ev in items:
            if not isinstance(ev, dict):
                continue
            entity_id = ev.get("entity_id")
            if entity_id is None:
                continue
            event_groups[entity_id].append(ev)
            events_count += 1
        pages_in_batch += 1

        if pages_in_batch >= EVENTS_FLUSH_EVERY_PAGES:
            await _flush_delta_event_groups(
                session, account_id, subdomain, base_domain, token,
                event_groups, ctx, touched_lead_ids,
            )
            pages_in_batch = 0

        raw_links = data.get("_links") if isinstance(data, dict) else None
        links = raw_links if isinstance(raw_links, dict) else {}
        raw_next = links.get("next")
        next_href = raw_next.get("href") if isinstance(raw_next, dict) else None
        if len(items) < 100 or not next_href:
            break
        page += 1

    if page > MAX_DELTA_EVENTS_PAGES:
        logger.warning(
            f"Delta sync events hit max pages limit ({MAX_DELTA_EVENTS_PAGES}) "
            f"in [{slice_from_sec}, {slice_to_sec}] for account {account_id}"
        )
        hit_cap = True

    await _flush_delta_event_groups(
        session, account_id, subdomain, base_domain, token,
        event_groups, ctx, touched_lead_ids,
    )
    return events_count, hit_cap, False, False


async def _flush_delta_event_groups(
    session: AsyncSession,
    account_id: int,
    subdomain: str,
    base_domain: str,
    token: str,
    event_groups: Dict[Any, List[Dict[str, Any]]],
    ctx,
    touched_lead_ids: set,
) -> None:
    if not event_groups:
        return
    for lead_id, ev_list in event_groups.items():
        ev_list.sort(key=lambda x: (x.get("created_at", 0), str(x.get("id", ""))))
        for ev in ev_list:
            ev_type = ev.get("type")
            if ev_type == "lead_status_changed":
                await process_status_changed(session, account_id, subdomain, base_domain, token, ev, ctx)
            elif ev_type == "lead_deleted":
                await process_lead_deleted(session, account_id, ev)
            elif ev_type == "lead_restored":
                await process_lead_restored(session, account_id, ev)
        touched_lead_ids.add(str(lead_id))
        await session.commit()
    event_groups.clear()

async def run_delta_sync(session: AsyncSession, account_id: int) -> bool:
    acc = (await session.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc or not acc.encrypted_token or acc.status != "connected" or acc.sync_status == "stopped":
        return False

    try:
        token = decrypt_token(acc.encrypted_token)
    except Exception as e:
        logger.error(f"Failed to decrypt token for account {account_id}: {e}")
        return False

    try:
        job_started_at = datetime.now(timezone.utc)
        window_from = acc.last_synced_at
        if not window_from:
            window_from = job_started_at - timedelta(days=3)
        elif window_from.tzinfo is None:
            window_from = window_from.replace(tzinfo=timezone.utc)

        window_from_sec = int(window_from.timestamp())
        job_started_sec = int(job_started_at.timestamp())
        ctx = await build_sync_context(session, account_id)

        logger.info(f"Starting delta sync for account {account_id} ({acc.subdomain}) from {window_from.isoformat()}...")

        # 1. Fetch updated leads
        MAX_DELTA_LEADS_PAGES = 100  # safety cap: 100 * 250 = 25,000 leads per delta window
        page = 1
        leads_count = 0
        last_leads_first_id = None
        leads_truncated = False
        max_lead_updated_ts: Optional[int] = None

        while page <= MAX_DELTA_LEADS_PAGES:
            status, data = await crm_client.request(
                subdomain=acc.subdomain,
                base_domain=acc.base_domain,
                token=token,
                method="GET",
                path="/api/v4/leads",
                params={
                    "filter[updated_at][from]": window_from_sec,
                    "order[updated_at]": "asc",
                    "page": page,
                    "limit": 250,
                    "with": "tags,contacts,loss_reason,source_id,source",
                },
            )

            if status == 401:
                logger.warning(f"Account {account_id} token expired (401)")
                await session.execute(
                    update(Account).where(Account.id == account_id).values(token_status="expired")
                )
                await session.commit()
                return False

            if status == 204 or (status == 200 and not data):
                break
            if status != 200:
                logger.error(f"Error fetching delta leads for account {account_id}: status={status}")
                await session.rollback()
                return False

            raw_embedded = data.get("_embedded") if isinstance(data, dict) else None
            embedded = raw_embedded if isinstance(raw_embedded, dict) else {}
            raw_items = embedded.get("leads")
            items = raw_items if isinstance(raw_items, list) else []
            if not items:
                break

            # Loop detection
            current_first_id = items[0].get("id") if (items and isinstance(items[0], dict)) else None
            if current_first_id and current_first_id == last_leads_first_id:
                logger.warning(f"Delta sync: detected pagination loop on page {page} for account {account_id}. Breaking.")
                leads_truncated = True
                break
            last_leads_first_id = current_first_id

            for idx, amo_lead in enumerate(items, start=1):
                if isinstance(amo_lead, dict):
                    raw_upd = amo_lead.get("updated_at")
                    try:
                        if raw_upd is not None and raw_upd != "":
                            upd_num = int(float(raw_upd))
                            if upd_num > 0 and (max_lead_updated_ts is None or upd_num > max_lead_updated_ts):
                                max_lead_updated_ts = upd_num
                    except (ValueError, TypeError, OverflowError):
                        pass
                await upsert_lead(session, account_id, amo_lead, ctx)
                leads_count += 1
                if idx % LEADS_COMMIT_CHUNK_SIZE == 0 and idx < len(items):
                    await session.commit()

            if len(items) < 250:
                break
            page += 1

        if page > MAX_DELTA_LEADS_PAGES:
            logger.warning(f"Delta sync hit max leads pages limit ({MAX_DELTA_LEADS_PAGES}) for account {account_id}")
            leads_truncated = True

        await session.commit()
        logger.info(f"Upserted {leads_count} updated leads for account {account_id}")

        # Determine safe upper bound for events window if leads pagination was capped
        target_to_sec = job_started_sec
        leads_watermark_sec: Optional[int] = None
        if leads_truncated and max_lead_updated_ts is not None:
            candidate_wm = max(window_from_sec, max_lead_updated_ts - 1)
            if candidate_wm > window_from_sec:
                leads_watermark_sec = candidate_wm
                target_to_sec = min(target_to_sec, leads_watermark_sec)

        # 2. Fetch status change events (with adaptive bisection on oversized windows so we never deadlock
        #    on page 1 and never skip older unprocessed events).
        touched_lead_ids: set = set()
        events_count = 0
        events_truncated = False
        slice_to_sec = max(window_from_sec, target_to_sec)
        bisections = 0
        completed_slice_to_sec: Optional[int] = None

        while True:
            slice_events, hit_cap, auth_failed, fatal_error = await _fetch_delta_events_slice(
                session, account_id, acc.subdomain, acc.base_domain, token,
                window_from_sec, slice_to_sec, ctx, touched_lead_ids,
            )
            events_count += slice_events
            if auth_failed or fatal_error:
                return False

            if not hit_cap:
                completed_slice_to_sec = slice_to_sec
                if slice_to_sec < target_to_sec:
                    events_truncated = True
                break

            events_truncated = True
            span = slice_to_sec - window_from_sec
            if span <= MIN_EVENT_SLICE_SECONDS or bisections >= MAX_EVENT_BISECTIONS:
                if span <= MIN_EVENT_SLICE_SECONDS:
                    logger.error(
                        f"Delta sync events exceeded cap even inside minimal {span}s slice "
                        f"[{window_from_sec}, {slice_to_sec}] for account {account_id}; "
                        "advancing watermark past slice to prevent permanent deadlock."
                    )
                    completed_slice_to_sec = slice_to_sec
                else:
                    logger.warning(
                        f"Delta sync events reached max bisections ({MAX_EVENT_BISECTIONS}) "
                        f"at [{window_from_sec}, {slice_to_sec}] for account {account_id}."
                    )
                break

            next_slice_to = window_from_sec + max(MIN_EVENT_SLICE_SECONDS, span // 2)
            if next_slice_to >= slice_to_sec:
                next_slice_to = slice_to_sec - 1
            logger.warning(
                f"Delta sync events capped on [{window_from_sec}, {slice_to_sec}] for account {account_id}; "
                f"bisecting older slice to [{window_from_sec}, {next_slice_to}] (attempt {bisections + 1}/{MAX_EVENT_BISECTIONS})."
            )
            slice_to_sec = next_slice_to
            bisections += 1

        # Fallback interval check once per touched lead
        for lead_idx, lead_ext_id in enumerate(touched_lead_ids, start=1):
            lead_row = (await session.execute(
                select(Lead).where(Lead.account_id == account_id, Lead.external_id == lead_ext_id)
            )).scalar_one_or_none()
            if lead_row:
                await create_fallback_interval(session, lead_row.id)
            if lead_idx % LEADS_COMMIT_CHUNK_SIZE == 0:
                await session.commit()
        if touched_lead_ids:
            await session.commit()

        # 3. Advance last_synced_at safely
        if leads_truncated or events_truncated:
            safe_advance_sec: Optional[int] = completed_slice_to_sec
            if leads_truncated:
                if leads_watermark_sec is None:
                    safe_advance_sec = None
                elif safe_advance_sec is not None:
                    safe_advance_sec = min(safe_advance_sec, leads_watermark_sec)

            if safe_advance_sec is not None and safe_advance_sec > window_from_sec:
                partial_sync_time = datetime.fromtimestamp(safe_advance_sec, tz=timezone.utc)
                await session.execute(
                    update(Account)
                    .where(Account.id == account_id)
                    .values(last_synced_at=partial_sync_time)
                )
                await session.commit()
                logger.warning(
                    f"Delta sync partially completed for account {account_id} "
                    f"(leads_truncated={leads_truncated}, events_truncated={events_truncated}, "
                    f"leads={leads_count}, events={events_count}). "
                    f"Advanced last_synced_at to {partial_sync_time.isoformat()} to prevent deadlock."
                )
                return False

            logger.warning(
                f"Delta sync incomplete for account {account_id} "
                f"(leads_truncated={leads_truncated}, events_truncated={events_truncated}, "
                f"leads={leads_count}, events={events_count}). "
                "last_synced_at will NOT be advanced."
            )
            return False

        overlap_min = settings.SYNC_OVERLAP_MINUTES
        new_sync_time = job_started_at - timedelta(minutes=overlap_min)

        await session.execute(
            update(Account)
            .where(Account.id == account_id)
            .values(last_synced_at=new_sync_time, token_status="active")
        )
        await session.commit()
        logger.info(f"Completed delta sync for account {account_id}. Synced {leads_count} leads, {events_count} events.")
        return True

    except Exception as e:
        logger.error(f"Error during delta sync for account {account_id}: {e}", exc_info=True)
        try:
            await session.rollback()
        except Exception:
            pass
        return False


async def run_enrich_account(session: AsyncSession, account_id: int) -> bool:
    """Полный проход обогащения кастомными полями, контактами и UTM для всех сделок аккаунта."""
    acc = (await session.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc or not acc.encrypted_token or acc.status != "connected" or acc.sync_status == "stopped":
        return False

    try:
        token = decrypt_token(acc.encrypted_token)
    except Exception as e:
        logger.error(f"Failed to decrypt token: {e}")
        return False

    try:
        ctx = await build_sync_context(session, account_id)
        MAX_ENRICH_PAGES = 2000  # safety cap: 2000 * 250 = 500,000 leads
        page = 1
        total = 0
        last_enrich_first_id = None
        logger.info(f"Starting full BI enrichment pass for account {account_id} ({acc.subdomain})...")

        while page <= MAX_ENRICH_PAGES:
            status, data = await crm_client.request(
                subdomain=acc.subdomain,
                base_domain=acc.base_domain,
                token=token,
                method="GET",
                path="/api/v4/leads",
                params={
                    "page": page,
                    "limit": 250,
                    "with": "tags,contacts,loss_reason,source_id,source",
                },
            )
            if status == 401:
                logger.warning(f"Account {account_id} token expired (401) during enrich pass")
                await session.execute(
                    update(Account).where(Account.id == account_id).values(token_status="expired")
                )
                await session.commit()
                return False
            if status != 200 or not data:
                break

            raw_embedded = data.get("_embedded") if isinstance(data, dict) else None
            embedded = raw_embedded if isinstance(raw_embedded, dict) else {}
            raw_items = embedded.get("leads")
            items = raw_items if isinstance(raw_items, list) else []
            if not items:
                break

            # Loop detection
            current_first_id = items[0].get("id") if (items and isinstance(items[0], dict)) else None
            if current_first_id and current_first_id == last_enrich_first_id:
                logger.warning(f"Enrich pass: detected pagination loop on page {page} for account {account_id}. Breaking.")
                break
            last_enrich_first_id = current_first_id

            for amo_lead in items:
                await upsert_lead(session, account_id, amo_lead, ctx)
                total += 1

            await session.commit()
            if len(items) < 250:
                break
            page += 1

        if page > MAX_ENRICH_PAGES:
            logger.warning(f"Enrich pass hit max pages limit ({MAX_ENRICH_PAGES}) for account {account_id}")

        logger.info(f"Finished full BI enrichment for account {account_id}: processed {total} leads.")
        return True

    except Exception as e:
        logger.error(f"Error during enrichment for account {account_id}: {e}", exc_info=True)
        try:
            await session.rollback()
        except Exception:
            pass
        return False
