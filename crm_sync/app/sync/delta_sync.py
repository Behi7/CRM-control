import logging
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List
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

        window_from_sec = int(window_from.timestamp())
        ctx = await build_sync_context(session, account_id)

        logger.info(f"Starting delta sync for account {account_id} ({acc.subdomain}) from {window_from.isoformat()}...")

        # 1. Fetch updated leads
        MAX_DELTA_LEADS_PAGES = 100  # safety cap: 100 * 250 = 25,000 leads per delta window
        page = 1
        leads_count = 0
        last_leads_first_id = None
        leads_truncated = False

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

            embedded = (data.get("_embedded") or {}) if isinstance(data, dict) else {}
            items = embedded.get("leads") or []
            if not items:
                break

            # Loop detection
            current_first_id = items[0].get("id") if items else None
            if current_first_id and current_first_id == last_leads_first_id:
                logger.warning(f"Delta sync: detected pagination loop on page {page} for account {account_id}. Breaking.")
                leads_truncated = True
                break
            last_leads_first_id = current_first_id

            for idx, amo_lead in enumerate(items, start=1):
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

        # 2. Fetch status change events (batch-flushed every 10 pages to bound RAM)
        MAX_DELTA_EVENTS_PAGES = 200  # safety cap: 200 * 100 = 20,000 events per delta window
        page = 1
        pages_in_batch = 0
        event_groups = defaultdict(list)
        touched_lead_ids: set = set()
        events_count = 0
        last_events_first_id = None
        events_truncated = False

        while page <= MAX_DELTA_EVENTS_PAGES:
            status, data = await crm_client.request(
                subdomain=acc.subdomain,
                base_domain=acc.base_domain,
                token=token,
                method="GET",
                path="/api/v4/events",
                params={
                    "filter[type]": "lead_status_changed,lead_deleted,lead_restored",
                    "filter[created_at][from]": window_from_sec,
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
                return False

            if status == 204 or (status == 200 and not data):
                break
            if status != 200:
                logger.error(f"Error fetching delta events for account {account_id}: status={status}")
                await session.rollback()
                return False

            embedded = (data.get("_embedded") or {}) if isinstance(data, dict) else {}
            items = embedded.get("events") or []
            if not items:
                break

            # Loop detection
            current_first_id = items[0].get("id") if items else None
            if current_first_id and current_first_id == last_events_first_id:
                logger.warning(f"Delta sync events: detected pagination loop on page {page} for account {account_id}. Breaking.")
                events_truncated = True
                break
            last_events_first_id = current_first_id

            for ev in items:
                entity_id = ev.get("entity_id")
                if entity_id is None:
                    continue
                event_groups[entity_id].append(ev)
                events_count += 1
            pages_in_batch += 1

            if pages_in_batch >= EVENTS_FLUSH_EVERY_PAGES:
                await _flush_delta_event_groups(
                    session, account_id, acc.subdomain, acc.base_domain, token,
                    event_groups, ctx, touched_lead_ids,
                )
                pages_in_batch = 0

            links = data.get("_links", {})
            if len(items) < 100 or not links.get("next", {}).get("href"):
                break
            page += 1

        if page > MAX_DELTA_EVENTS_PAGES:
            logger.warning(f"Delta sync events hit max pages limit ({MAX_DELTA_EVENTS_PAGES}) for account {account_id}")
            events_truncated = True

        # Flush remaining events and run fallback interval check once per touched lead
        await _flush_delta_event_groups(
            session, account_id, acc.subdomain, acc.base_domain, token,
            event_groups, ctx, touched_lead_ids,
        )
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

        # 3. Advance last_synced_at only if neither leads nor events pagination was truncated
        if leads_truncated or events_truncated:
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

            items = data.get("_embedded", {}).get("leads", [])
            if not items:
                break

            # Loop detection
            current_first_id = items[0].get("id") if items else None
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
