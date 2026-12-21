import asyncio
import hmac
import json
import logging
import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qsl

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from sqlalchemy import select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.config import settings
from app.core.crm_client import crm_client
from app.core.database import AsyncSessionLocal, async_engine
from app.core.security import decrypt_token
from app.models import (
    Account,
    AmoUser,
    CallPin,
    CrmOutbox,
    CrmWebhookEvent,
    Lead,
    QcCallEvaluation,
)
from app.sync.event_sync import build_sync_context, upsert_lead

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("CrmFast")

_BRACKET_TOKEN_RE = re.compile(r"\[([^\]]*)\]")
_CALL_NOTE_TYPES = {"call_in", "call_out", "10", "11"}
MAX_WEBHOOK_BODY_BYTES = 2 * 1024 * 1024  # 2 MB


def _is_valid_ext_id(val: Any) -> bool:
    return val is not None and str(val).isdigit()


def _safe_int(value: Any, default: int = 0) -> int:
    if value is None or value == "":
        return default
    try:
        return int(float(value))
    except (ValueError, TypeError, OverflowError):
        return default


def _safe_utc_dt(ts: Any, fallback: Optional[datetime] = None) -> Optional[datetime]:
    if ts is None or ts == "":
        return fallback
    try:
        num = float(ts)
        if num <= 0:
            return fallback
        return datetime.fromtimestamp(num, tz=timezone.utc)
    except (ValueError, TypeError, OverflowError, OSError):
        return fallback


def _parse_bracket_key(raw_key: str) -> List[str]:
    if "[" not in raw_key:
        return [raw_key] if raw_key else []
    head, rest = raw_key.split("[", 1)
    parts = [head] if head else []
    for m in _BRACKET_TOKEN_RE.finditer("[" + rest):
        parts.append(m.group(1))
    return parts


def _set_nested(root: Dict[str, Any], keys: List[str], value: Any) -> None:
    cur: Any = root
    for i, key in enumerate(keys[:-1]):
        next_key = keys[i + 1]
        if key == "":
            # Should only occur when cur is already a list (handled by lookahead below)
            if isinstance(cur, list):
                if not cur or not isinstance(cur[-1], dict) or (next_key != "" and next_key in cur[-1]):
                    cur.append({} if next_key != "" else [])
                cur = cur[-1]
            continue

        if next_key == "":
            if key not in cur or not isinstance(cur[key], list):
                cur[key] = []
            lst = cur[key]
            if i + 2 < len(keys):
                following_key = keys[i + 2]
                if not lst or not isinstance(lst[-1], dict) or (following_key != "" and following_key in lst[-1]):
                    lst.append({} if following_key != "" else [])
                cur = lst[-1]
            else:
                cur = lst
            continue

        if key not in cur or not isinstance(cur[key], dict):
            cur[key] = {}
        cur = cur[key]

    last = keys[-1]
    if last == "":
        if isinstance(cur, list):
            cur.append(value)
        return
    if last in cur:
        existing = cur[last]
        if isinstance(existing, list):
            existing.append(value)
        else:
            cur[last] = [existing, value]
    else:
        cur[last] = value


def parse_bracket_form(pairs: List[Tuple[str, str]]) -> Dict[str, Any]:
    """Parses AmoCRM x-www-form-urlencoded bracket keys (including empty []) into nested dicts/lists."""
    result: Dict[str, Any] = {}
    for raw_key, raw_val in pairs:
        parts = _parse_bracket_key(raw_key)
        if not parts:
            continue
        _set_nested(result, parts, raw_val)
    return result


def _as_items(val: Any) -> List[Dict[str, Any]]:
    if isinstance(val, list):
        return [x for x in val if isinstance(x, dict)]
    if isinstance(val, dict):
        # Bracket-parsed numeric dict {"0": {...}, "1": {...}}
        if val and all(isinstance(v, dict) for v in val.values()):
            try:
                ordered = sorted(val.items(), key=lambda kv: int(kv[0]) if str(kv[0]).isdigit() else 999999)
                return [v for _, v in ordered]
            except Exception:
                return list(val.values())
        return [val]
    return []


def extract_webhook_events(body: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Normalizes AmoCRM webhook payloads (v2 form or JSON) into crm_webhook_events descriptors."""
    events: List[Dict[str, Any]] = []

    leads = body.get("leads") if isinstance(body.get("leads"), dict) else {}
    note_root = body.get("note") if isinstance(body.get("note"), dict) else {}
    tasks = body.get("task") if isinstance(body.get("task"), dict) else {}

    # 1. leads[note][...]
    for item in _as_items(leads.get("note")):
        note_obj = item.get("note") if isinstance(item.get("note"), dict) else item
        note_id = str(note_obj.get("id") or "") or None
        lead_id = str(note_obj.get("element_id") or note_obj.get("entity_id") or item.get("id") or "") or None
        note_type = str(note_obj.get("note_type") or "")
        events.append({
            "event_type": "note_lead",
            "external_entity_id": note_id,
            "external_lead_id": lead_id,
            "dedup_key": f"note_lead:{note_id}:{note_type}" if note_id else None,
            "payload": note_obj,
        })

    # 2. note[add][...] fallback
    for item in _as_items(note_root.get("add")):
        note_obj = item.get("note") if isinstance(item.get("note"), dict) else item
        note_id = str(note_obj.get("id") or "") or None
        lead_id = str(note_obj.get("element_id") or note_obj.get("entity_id") or "") or None
        note_type = str(note_obj.get("note_type") or "")
        events.append({
            "event_type": "note_lead",
            "external_entity_id": note_id,
            "external_lead_id": lead_id,
            "dedup_key": f"note_lead:{note_id}:{note_type}" if note_id else None,
            "payload": note_obj,
        })

    # 3. leads[status], leads[add], leads[update]
    for subkey, ev_type in (("status", "status_lead"), ("add", "add_lead"), ("update", "update_lead")):
        for item in _as_items(leads.get(subkey)):
            lead_id = str(item.get("id") or "") or None
            events.append({
                "event_type": ev_type,
                "external_entity_id": lead_id,
                "external_lead_id": lead_id,
                "dedup_key": f"{ev_type}:{lead_id}:{item.get('last_modified') or ''}" if lead_id else None,
                "payload": item,
            })

    # 4. task[add], task[update]
    for subkey in ("add", "update"):
        for item in _as_items(tasks.get(subkey)):
            task_id = str(item.get("id") or "") or None
            lead_id = str(item.get("element_id") or "") or None
            events.append({
                "event_type": "task",
                "external_entity_id": task_id,
                "external_lead_id": lead_id,
                "dedup_key": f"task:{subkey}:{task_id}" if task_id else None,
                "payload": item,
            })

    if not events and body:
        events.append({
            "event_type": "unknown",
            "external_entity_id": None,
            "external_lead_id": None,
            "dedup_key": None,
            "payload": body,
        })

    # Deduplicate identical events within the same webhook payload (preserving order)
    deduped: List[Dict[str, Any]] = []
    seen_keys = set()
    for ev in events:
        dkey = ev.get("dedup_key")
        if dkey is not None:
            sig = (ev.get("event_type"), dkey)
            if sig in seen_keys:
                continue
            seen_keys.add(sig)
        deduped.append(ev)

    return deduped


async def _listen_loop(channel: str, wakeup_event: asyncio.Event, stop_event: asyncio.Event) -> None:
    """Maintains a dedicated asyncpg LISTEN connection with auto-reconnect."""
    while not stop_event.is_set():
        conn: Optional[asyncpg.Connection] = None
        try:
            conn = await asyncpg.connect(dsn=settings.sync_database_url)

            def _cb(_connection, _pid, _channel, _payload):
                wakeup_event.set()

            await conn.add_listener(channel, _cb)
            logger.info(f"LISTEN active on channel '{channel}'")
            while not stop_event.is_set():
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=30.0)
                except asyncio.TimeoutError:
                    # Lightweight keepalive ping
                    await conn.execute("SELECT 1")
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.warning(f"LISTEN '{channel}' connection error: {e}; reconnecting in 3s")
            await asyncio.sleep(3.0)
        finally:
            if conn is not None:
                try:
                    await conn.close()
                except Exception:
                    pass


async def _get_account_and_token(session, account_id: int) -> Tuple[Optional[Account], Optional[str]]:
    acc = (await session.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc or not acc.encrypted_token:
        return acc, None
    try:
        token = decrypt_token(acc.encrypted_token)
    except Exception as e:
        logger.error(f"Cannot decrypt token for account #{account_id}: {e}")
        return acc, None
    return acc, token


async def _mark_account_token_expired(account_id: int) -> None:
    try:
        async with AsyncSessionLocal() as s:
            await s.execute(
                update(Account).where(Account.id == account_id).values(token_status="expired")
            )
            await s.commit()
    except Exception as e:
        logger.warning(f"Failed to mark token_status=expired for account #{account_id}: {e}")


async def _ensure_lead_local(
    session,
    acc: Account,
    amo_token: str,
    lead_ext_id: Optional[str],
) -> Optional[Lead]:
    if not _is_valid_ext_id(lead_ext_id):
        return None
    lead = (
        await session.execute(
            select(Lead).where(Lead.account_id == acc.id, Lead.external_id == str(lead_ext_id))
        )
    ).scalar_one_or_none()
    if lead:
        return lead

    status_code, lead_data = await crm_client.request(
        subdomain=acc.subdomain,
        base_domain=acc.base_domain,
        token=amo_token,
        method="GET",
        path=f"/api/v4/leads/{lead_ext_id}",
        params={"with": "tags,contacts,loss_reason,source_id,source"},
    )
    if status_code in (429, 502, 503, 504):
        raise RuntimeError(f"Transient AmoCRM HTTP {status_code} ensuring lead {lead_ext_id}")
    if status_code == 401:
        await _mark_account_token_expired(acc.id)
        logger.warning(f"Account #{acc.id}: token expired (401) ensuring lead {lead_ext_id}")
        return None
    if status_code != 200 or not isinstance(lead_data, dict):
        logger.warning(f"Account #{acc.id}: failed to fetch lead {lead_ext_id} (HTTP {status_code})")
        return None

    ctx = await build_sync_context(session, acc.id)
    upserted = await upsert_lead(session, acc.id, lead_data, ctx)
    if upserted is None:
        logger.warning(f"Account #{acc.id}: upsert_lead returned None for lead {lead_ext_id}")
    return upserted


async def _wait_wakeup_or_stop(wakeup: asyncio.Event, stop_event: asyncio.Event, timeout: float) -> None:
    if stop_event.is_set():
        return
    wakeup_task = asyncio.create_task(wakeup.wait())
    stop_task = asyncio.create_task(stop_event.wait())
    try:
        done, pending = await asyncio.wait(
            {wakeup_task, stop_task},
            timeout=timeout,
            return_when=asyncio.FIRST_COMPLETED,
        )
        for t in pending:
            t.cancel()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)
    except asyncio.CancelledError:
        for t in (wakeup_task, stop_task):
            if not t.done():
                t.cancel()
        await asyncio.gather(wakeup_task, stop_task, return_exceptions=True)
        raise


async def _process_inbound_event(event_id: int) -> None:
    async with AsyncSessionLocal() as session:
        ev = (
            await session.execute(select(CrmWebhookEvent).where(CrmWebhookEvent.id == event_id))
        ).scalar_one_or_none()
        if not ev:
            return

        now = datetime.now(timezone.utc)
        ev_id = ev.id
        ev_account_id = ev.account_id
        ev_type = ev.event_type
        ev_attempts = ev.attempts
        ev_max_attempts = ev.max_attempts
        ev_external_lead_id = ev.external_lead_id
        ev_external_entity_id = ev.external_entity_id
        payload = ev.payload if isinstance(ev.payload, dict) else {}

        try:
            if ev_type == "task":
                ev.status = "processed"
                ev.processed_at = now
                ev.processing_started_at = None
                await session.commit()
                return

            if ev_type == "unknown":
                ev.status = "ignored"
                ev.last_error = "unrecognized_webhook_event"
                ev.processed_at = now
                ev.processing_started_at = None
                await session.commit()
                return

            acc, amo_token = await _get_account_and_token(session, ev_account_id)
            if not acc or not amo_token:
                ev.status = "failed"
                ev.last_error = "account_or_token_unavailable"
                ev.processed_at = now
                ev.processing_started_at = None
                await session.commit()
                return

            if ev_type in ("add_lead", "update_lead", "status_lead"):
                lead_ext_id = ev_external_lead_id or ev_external_entity_id
                if not _is_valid_ext_id(lead_ext_id):
                    ev.status = "ignored"
                    ev.last_error = "missing_or_invalid_lead_id"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                status_code, lead_data = await crm_client.request(
                    subdomain=acc.subdomain,
                    base_domain=acc.base_domain,
                    token=amo_token,
                    method="GET",
                    path=f"/api/v4/leads/{lead_ext_id}",
                    params={"with": "tags,contacts,loss_reason,source_id,source"},
                )
                if status_code == 200 and isinstance(lead_data, dict):
                    ctx = await build_sync_context(session, acc.id)
                    upserted_lead = await upsert_lead(session, acc.id, lead_data, ctx)
                    if upserted_lead is None:
                        raise RuntimeError(f"upsert_lead returned None for lead_ext_id={lead_ext_id}")
                    ev.status = "processed"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.execute(
                        text("SELECT pg_notify('lead_updated', :payload)"),
                        {"payload": json.dumps({"account_id": ev_account_id, "lead_external_id": str(lead_ext_id)})},
                    )
                    await session.commit()
                    return
                if status_code in (429, 502, 503, 504):
                    raise RuntimeError(f"Transient AmoCRM HTTP {status_code} fetching lead {lead_ext_id}")
                if status_code == 401:
                    await _mark_account_token_expired(ev_account_id)
                ev.status = "failed"
                ev.last_error = f"AmoCRM HTTP {status_code}: {str(lead_data)[:300]}"
                ev.processed_at = now
                ev.processing_started_at = None
                await session.commit()
                return

            if ev_type == "note_lead":
                raw_note_type = str(payload.get("note_type") or "").strip().lower()
                if raw_note_type and raw_note_type not in _CALL_NOTE_TYPES:
                    ev.status = "ignored"
                    ev.last_error = f"non_call_note_type:{raw_note_type}"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                note_id = ev_external_entity_id or (str(payload.get("id")) if payload.get("id") else None)
                lead_ext_id = ev_external_lead_id or (
                    str(payload.get("element_id") or payload.get("entity_id") or "") or None
                )
                if not _is_valid_ext_id(note_id):
                    ev.status = "ignored"
                    ev.last_error = "missing_or_invalid_note_id"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                status_code, note_data = await crm_client.request(
                    subdomain=acc.subdomain,
                    base_domain=acc.base_domain,
                    token=amo_token,
                    method="GET",
                    path=f"/api/v4/leads/notes/{note_id}",
                )
                if status_code == 404 and _is_valid_ext_id(lead_ext_id):
                    status_code, note_data = await crm_client.request(
                        subdomain=acc.subdomain,
                        base_domain=acc.base_domain,
                        token=amo_token,
                        method="GET",
                        path=f"/api/v4/leads/{lead_ext_id}/notes/{note_id}",
                    )

                if status_code in (429, 502, 503, 504):
                    raise RuntimeError(f"Transient AmoCRM HTTP {status_code} fetching note {note_id}")
                if status_code == 401:
                    await _mark_account_token_expired(ev_account_id)
                if status_code != 200 or not isinstance(note_data, dict):
                    ev.status = "failed"
                    ev.last_error = f"AmoCRM HTTP {status_code} fetching note {note_id}: {str(note_data)[:300]}"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                actual_type = str(note_data.get("note_type") or "").strip().lower()
                if actual_type not in ("call_in", "call_out"):
                    ev.status = "ignored"
                    ev.last_error = f"fetched_non_call_note_type:{actual_type}"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                params = note_data.get("params") if isinstance(note_data.get("params"), dict) else {}
                duration = _safe_int(params.get("duration"), 0)
                raw_link = params.get("link")
                link = raw_link.strip() if isinstance(raw_link, str) and raw_link.strip().startswith("http") else None

                # Retry when telephony hasn't attached the recording URL yet (attempts 1, 2, 3 -> 10s, 20s, 40s)
                if not link and duration >= 15 and ev_attempts <= 3:
                    delay_sec = 10 * (2 ** max(0, ev_attempts - 1))  # 10s, 20s, 40s
                    ev.status = "retry"
                    ev.next_retry_at = now + timedelta(seconds=delay_sec)
                    ev.last_error = f"missing_recording_link_retry_{ev_attempts}"
                    ev.processing_started_at = None
                    await session.commit()
                    return

                note_lead_ext = str(note_data.get("entity_id") or lead_ext_id or "") or None
                lead = await _ensure_lead_local(session, acc, amo_token, note_lead_ext)

                phone = str(params.get("phone") or "")
                direction = "in" if actual_type == "call_in" else "out"
                call_date = _safe_utc_dt(note_data.get("created_at"), fallback=now)

                raw_call_status = params.get("call_status")
                call_status = None
                if raw_call_status is not None:
                    try:
                        call_status = int(raw_call_status)
                    except (ValueError, TypeError):
                        call_status = None

                amo_user_id = None
                resp_ext = str(note_data.get("responsible_user_id") or "")
                if resp_ext:
                    amo_user_id = (
                        await session.execute(
                            select(AmoUser.id).where(
                                AmoUser.account_id == ev_account_id,
                                AmoUser.external_id == resp_ext,
                            )
                        )
                    ).scalar_one_or_none()
                if not amo_user_id and lead:
                    amo_user_id = lead.responsible_user_id

                existing_call = (
                    await session.execute(
                        select(QcCallEvaluation).where(
                            QcCallEvaluation.account_id == ev_account_id,
                            QcCallEvaluation.external_call_id == str(note_id),
                        )
                    )
                ).scalar_one_or_none()

                should_notify_raw = False
                should_notify_pin = False
                if existing_call:
                    if (not existing_call.recording_url or not existing_call.recording_url.strip()) and link:
                        existing_call.recording_url = link
                        should_notify_pin = True
                        if existing_call.status == "skipped_no_audio":
                            existing_call.status = "raw"
                            existing_call.skip_reason = None
                            should_notify_raw = True
                    if not existing_call.duration_seconds and duration:
                        existing_call.duration_seconds = duration
                    if not existing_call.lead_id and lead:
                        existing_call.lead_id = lead.id
                        existing_call.pipeline_id = lead.pipeline_id
                    if not existing_call.amo_user_id and amo_user_id:
                        existing_call.amo_user_id = amo_user_id
                else:
                    stmt = pg_insert(QcCallEvaluation).values(
                        account_id=ev_account_id,
                        external_call_id=str(note_id),
                        lead_id=lead.id if lead else None,
                        pipeline_id=lead.pipeline_id if lead else None,
                        amo_user_id=amo_user_id,
                        phone=phone,
                        call_direction=direction,
                        call_date=call_date,
                        duration_seconds=duration,
                        recording_url=link,
                        call_status=call_status,
                        status="raw",
                        skip_reason=None,
                        created_at=now,
                    ).on_conflict_do_nothing(
                        index_elements=["account_id", "external_call_id"]
                    ).returning(QcCallEvaluation.id)
                    inserted_call_id = (await session.execute(stmt)).scalar_one_or_none()
                    if inserted_call_id is not None:
                        should_notify_raw = True
                        should_notify_pin = True

                notify_payload = json.dumps({
                    "account_id": ev_account_id,
                    "external_call_id": str(note_id),
                    "lead_id": lead.id if lead else None,
                })
                if should_notify_raw:
                    await session.execute(text("SELECT pg_notify('new_raw_call', :p)"), {"p": notify_payload})
                if should_notify_pin:
                    await session.execute(text("SELECT pg_notify('call_pin_candidate', :p)"), {"p": notify_payload})

                ev.status = "processed"
                ev.processed_at = now
                ev.last_error = None
                ev.processing_started_at = None
                await session.commit()
                logger.info(
                    f"Inbound call webhook processed: acc={ev_account_id} note={note_id} "
                    f"lead={note_lead_ext} dur={duration}s has_link={bool(link)}"
                )
                return

        except Exception as e:
            logger.warning(f"Inbound event #{ev_id} error (attempt {ev_attempts}/{ev_max_attempts}): {e}")
            await session.rollback()
            async with AsyncSessionLocal() as err_session:
                err_ev = (
                    await err_session.execute(select(CrmWebhookEvent).where(CrmWebhookEvent.id == ev_id))
                ).scalar_one_or_none()
                if err_ev:
                    err_ev.processing_started_at = None
                    if err_ev.attempts >= err_ev.max_attempts:
                        err_ev.status = "failed"
                        err_ev.processed_at = datetime.now(timezone.utc)
                    else:
                        backoff = min(300, 5 * (2 ** max(0, err_ev.attempts)))
                        err_ev.status = "retry"
                        err_ev.next_retry_at = datetime.now(timezone.utc) + timedelta(seconds=backoff)
                    err_ev.last_error = str(e)[:500]
                    await err_session.commit()


async def _claim_inbound_batch(limit: int = 10) -> List[int]:
    async with AsyncSessionLocal() as session:
        await session.execute(
            text("""
                UPDATE crm_webhook_events
                SET status = 'failed',
                    last_error = COALESCE(last_error, '') || ' [stale lease exceeded max_attempts]',
                    processing_started_at = NULL,
                    processed_at = NOW()
                WHERE status = 'processing'
                  AND (processing_started_at IS NULL OR processing_started_at < NOW() - INTERVAL '5 minutes')
                  AND attempts >= max_attempts
            """)
        )
        rows = (
            await session.execute(
                text("""
                    WITH cte AS (
                        SELECT id
                        FROM crm_webhook_events
                        WHERE status = 'pending'
                           OR (status = 'retry' AND (next_retry_at IS NULL OR next_retry_at <= NOW()))
                           OR (
                               status = 'processing'
                               AND (processing_started_at IS NULL OR processing_started_at < NOW() - INTERVAL '5 minutes')
                               AND attempts < max_attempts
                           )
                        ORDER BY id ASC
                        LIMIT :lim
                        FOR UPDATE SKIP LOCKED
                    )
                    UPDATE crm_webhook_events e
                    SET status = 'processing',
                        attempts = e.attempts + 1,
                        processing_started_at = NOW()
                    FROM cte
                    WHERE e.id = cte.id
                    RETURNING e.id
                """),
                {"lim": limit},
            )
        ).scalars().all()
        await session.commit()
        return list(rows)


async def _release_inbound_batch(ids: List[int]) -> None:
    if not ids:
        return
    async with AsyncSessionLocal() as session:
        await session.execute(
            text("""
                UPDATE crm_webhook_events
                SET status = 'pending',
                    processing_started_at = NULL,
                    attempts = GREATEST(attempts - 1, 0)
                WHERE id = ANY(:ids)
                  AND status = 'processing'
            """),
            {"ids": ids},
        )
        await session.commit()


async def inbound_worker(stop_event: asyncio.Event, wakeup: Optional[asyncio.Event] = None) -> None:
    wakeup = wakeup or asyncio.Event()
    listener_task = asyncio.create_task(_listen_loop("crm_webhook_new", wakeup, stop_event), name="listen_webhook")
    logger.info("Inbound webhook worker started.")
    try:
        while not stop_event.is_set():
            try:
                batch = await _claim_inbound_batch(limit=10)
                if batch:
                    for idx, eid in enumerate(batch):
                        if stop_event.is_set():
                            await _release_inbound_batch(batch[idx:])
                            return
                        await _process_inbound_event(eid)
                    continue
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"Inbound worker loop error: {e}", exc_info=True)

            if stop_event.is_set():
                break
            wakeup.clear()
            await _wait_wakeup_or_stop(wakeup, stop_event, timeout=5.0)
    finally:
        listener_task.cancel()
        await asyncio.gather(listener_task, return_exceptions=True)
        logger.info("Inbound webhook worker stopped.")


def _extract_outbox_result_id(action_type: str, data: Any) -> Optional[str]:
    if not isinstance(data, dict):
        return None
    embedded = data.get("_embedded") or {}
    if action_type == "add_lead_note":
        notes = embedded.get("notes") or []
        if notes and isinstance(notes[0], dict) and notes[0].get("id") is not None:
            return str(notes[0]["id"])
    elif action_type == "create_lead_task":
        tasks = embedded.get("tasks") or []
        if tasks and isinstance(tasks[0], dict) and tasks[0].get("id") is not None:
            return str(tasks[0]["id"])
    elif action_type == "update_lead_fields":
        if data.get("id") is not None:
            return str(data["id"])
    return None


async def _process_outbox_item(outbox_id: int) -> None:
    async with AsyncSessionLocal() as session:
        item = (
            await session.execute(select(CrmOutbox).where(CrmOutbox.id == outbox_id))
        ).scalar_one_or_none()
        if not item:
            return

        now = datetime.now(timezone.utc)
        item_id = item.id
        item_account_id = item.account_id
        item_attempts = item.attempts
        item_max_attempts = item.max_attempts
        item_action = item.action_type
        item_entity_id = item.target_external_id
        item_source_module = item.source_module
        item_source_ref_id = item.source_ref_id
        item_payload = item.payload if isinstance(item.payload, dict) else {}

        try:
            acc, amo_token = await _get_account_and_token(session, item_account_id)
            if not acc or not amo_token:
                item.status = "failed"
                item.last_error = "account_or_token_unavailable"
                item.processing_started_at = None
                item.updated_at = now
                await session.commit()
                return

            if item_action == "add_lead_note":
                if not _is_valid_ext_id(item_entity_id):
                    item.status = "failed"
                    item.last_error = f"invalid_target_external_id:{item_entity_id}"
                    item.processing_started_at = None
                    item.updated_at = now
                    await session.commit()
                    return
                note_text = str(item_payload.get("text") or "").strip()
                if not note_text:
                    item.status = "failed"
                    item.last_error = "empty_note_text"
                    item.processing_started_at = None
                    item.updated_at = now
                    await session.commit()
                    return
                method = "POST"
                path = f"/api/v4/leads/{item_entity_id}/notes"
                body: Any = [{"note_type": "common", "params": {"text": note_text}}]
            elif item_action == "update_lead_fields":
                if not _is_valid_ext_id(item_entity_id):
                    item.status = "failed"
                    item.last_error = f"invalid_target_external_id:{item_entity_id}"
                    item.processing_started_at = None
                    item.updated_at = now
                    await session.commit()
                    return
                method = "PATCH"
                path = f"/api/v4/leads/{item_entity_id}"
                body = item_payload
            elif item_action == "create_lead_task":
                method = "POST"
                path = "/api/v4/tasks"
                body = [item_payload]
            else:
                item.status = "failed"
                item.last_error = f"unsupported_action_type:{item_action}"
                item.processing_started_at = None
                item.updated_at = now
                await session.commit()
                return

            status_code, resp_data = await crm_client.request(
                subdomain=acc.subdomain,
                base_domain=acc.base_domain,
                token=amo_token,
                method=method,
                path=path,
                json_data=body,
            )

            if status_code in (200, 201):
                ext_res_id = _extract_outbox_result_id(item_action, resp_data)
                item.status = "sent"
                item.external_result_id = ext_res_id
                item.last_error = None
                item.processing_started_at = None
                item.sent_at = now
                item.updated_at = now

                if item_source_module == "call_pins" and item_source_ref_id and ext_res_id:
                    await session.execute(
                        update(CallPin)
                        .where(
                            CallPin.id == item_source_ref_id,
                            CallPin.account_id == item_account_id,
                        )
                        .values(external_note_id=ext_res_id, updated_at=now)
                    )

                await session.execute(
                    text("SELECT pg_notify('crm_outbox_done', :p)"),
                    {"p": json.dumps({
                        "outbox_id": item_id,
                        "account_id": item_account_id,
                        "action_type": item_action,
                        "external_result_id": ext_res_id,
                        "source_module": item_source_module,
                        "source_ref_id": item_source_ref_id,
                    })},
                )
                await session.commit()
                logger.info(
                    f"Outbox #{item_id} sent: acc={item_account_id} action={item_action} "
                    f"target={item_entity_id} ext_res={ext_res_id}"
                )
                return

            is_ambiguous_post = (
                method == "POST"
                and (
                    status_code in (502, 504)
                    or (isinstance(resp_data, dict) and bool(resp_data.get("ambiguous_write")))
                )
            )
            if is_ambiguous_post:
                item.status = "failed"
                item.processing_started_at = None
                item.last_error = (
                    f"Ambiguous POST outcome (HTTP {status_code}) — manual verification required "
                    f"to avoid duplicates: {str(resp_data)[:350]}"
                )
                item.updated_at = now
                await session.commit()
                logger.warning(f"Outbox #{item_id} marked failed (ambiguous POST): {item.last_error}")
                return

            is_retryable = (
                status_code in (429, 503)
                or (isinstance(resp_data, dict) and resp_data.get("ambiguous_write") is False)
                if method == "POST"
                else status_code in (429, 500, 502, 503, 504)
            )
            if is_retryable:
                backoff = min(300, 5 * (2 ** max(0, item_attempts)))
                item.last_error = f"HTTP {status_code}: {str(resp_data)[:400]}"
                item.processing_started_at = None
                item.updated_at = now
                if item_attempts >= item_max_attempts:
                    item.status = "failed"
                else:
                    item.status = "retry"
                    item.next_retry_at = now + timedelta(seconds=backoff)
                await session.commit()
                return

            # Non-retryable 4xx / unexpected status
            if status_code == 401:
                await _mark_account_token_expired(item_account_id)
            item.status = "failed"
            item.processing_started_at = None
            item.last_error = f"HTTP {status_code}: {str(resp_data)[:500]}"
            item.updated_at = now
            await session.commit()
            logger.warning(f"Outbox #{item_id} failed permanently: HTTP {status_code}: {str(resp_data)[:500]}")

        except Exception as e:
            logger.warning(f"Outbox #{item_id} exception (attempt {item_attempts}/{item_max_attempts}): {e}")
            await session.rollback()
            async with AsyncSessionLocal() as err_session:
                err_item = (
                    await err_session.execute(select(CrmOutbox).where(CrmOutbox.id == item_id))
                ).scalar_one_or_none()
                if err_item:
                    now_err = datetime.now(timezone.utc)
                    err_item.processing_started_at = None
                    err_item.updated_at = now_err
                    err_item.last_error = str(e)[:500]
                    if err_item.attempts >= err_item.max_attempts:
                        err_item.status = "failed"
                    else:
                        backoff = min(300, 5 * (2 ** max(0, err_item.attempts)))
                        err_item.status = "retry"
                        err_item.next_retry_at = now_err + timedelta(seconds=backoff)
                    await err_session.commit()


async def _claim_outbox_batch(limit: int = 10) -> List[int]:
    async with AsyncSessionLocal() as session:
        await session.execute(
            text("""
                UPDATE crm_outbox
                SET status = 'failed',
                    last_error = COALESCE(last_error, '') || ' [stale lease exceeded max_attempts]',
                    processing_started_at = NULL,
                    updated_at = NOW()
                WHERE status = 'processing'
                  AND (processing_started_at IS NULL OR processing_started_at < NOW() - INTERVAL '5 minutes')
                  AND attempts >= max_attempts
            """)
        )
        rows = (
            await session.execute(
                text("""
                    WITH cte AS (
                        SELECT id
                        FROM crm_outbox
                        WHERE status = 'pending'
                           OR (status = 'retry' AND (next_retry_at IS NULL OR next_retry_at <= NOW()))
                           OR (
                               status = 'processing'
                               AND (processing_started_at IS NULL OR processing_started_at < NOW() - INTERVAL '5 minutes')
                               AND attempts < max_attempts
                           )
                        ORDER BY id ASC
                        LIMIT :lim
                        FOR UPDATE SKIP LOCKED
                    )
                    UPDATE crm_outbox o
                    SET status = 'processing',
                        attempts = o.attempts + 1,
                        processing_started_at = NOW(),
                        updated_at = NOW()
                    FROM cte
                    WHERE o.id = cte.id
                    RETURNING o.id
                """),
                {"lim": limit},
            )
        ).scalars().all()
        await session.commit()
        return list(rows)


async def _release_outbox_batch(ids: List[int]) -> None:
    if not ids:
        return
    async with AsyncSessionLocal() as session:
        await session.execute(
            text("""
                UPDATE crm_outbox
                SET status = 'pending',
                    processing_started_at = NULL,
                    attempts = GREATEST(attempts - 1, 0),
                    updated_at = NOW()
                WHERE id = ANY(:ids)
                  AND status = 'processing'
            """),
            {"ids": ids},
        )
        await session.commit()


async def outbox_worker(stop_event: asyncio.Event, wakeup: Optional[asyncio.Event] = None) -> None:
    wakeup = wakeup or asyncio.Event()
    listener_task = asyncio.create_task(_listen_loop("crm_outbox_new", wakeup, stop_event), name="listen_outbox")
    logger.info("Outbox worker started.")
    try:
        while not stop_event.is_set():
            try:
                batch = await _claim_outbox_batch(limit=10)
                if batch:
                    for idx, oid in enumerate(batch):
                        if stop_event.is_set():
                            await _release_outbox_batch(batch[idx:])
                            return
                        await _process_outbox_item(oid)
                    continue
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"Outbox worker loop error: {e}", exc_info=True)

            if stop_event.is_set():
                break
            wakeup.clear()
            await _wait_wakeup_or_stop(wakeup, stop_event, timeout=3.0)
    finally:
        listener_task.cancel()
        await asyncio.gather(listener_task, return_exceptions=True)
        logger.info("Outbox worker stopped.")


@asynccontextmanager
async def lifespan(app: FastAPI):
    stop_event = asyncio.Event()
    in_wakeup = asyncio.Event()
    out_wakeup = asyncio.Event()
    in_task = asyncio.create_task(inbound_worker(stop_event, in_wakeup), name="crm_fast_inbound")
    out_task = asyncio.create_task(outbox_worker(stop_event, out_wakeup), name="crm_fast_outbox")
    yield
    stop_event.set()
    in_wakeup.set()
    out_wakeup.set()
    try:
        await asyncio.wait_for(asyncio.gather(in_task, out_task, return_exceptions=True), timeout=15.0)
    except asyncio.TimeoutError:
        logger.warning("Fast bridge workers did not drain within 15s; cancelling remaining tasks.")
        in_task.cancel()
        out_task.cancel()
        await asyncio.gather(in_task, out_task, return_exceptions=True)
    await crm_client.close()
    await async_engine.dispose()


app = FastAPI(title="AmoCRM Fast Bridge", version="1.0.0", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "crm_fast"}


@app.post("/webhooks/amocrm/{account_id}/{secret}")
async def receive_amocrm_webhook(account_id: int, secret: str, request: Request):
    # 1. Verify per-account webhook secret (fast DB lookup only, zero AmoCRM calls)
    async with AsyncSessionLocal() as session:
        acc = (
            await session.execute(
                select(
                    Account.id,
                    Account.call_pins_settings,
                    Account.status,
                    Account.sync_status,
                ).where(Account.id == account_id)
            )
        ).first()
        if not acc:
            raise HTTPException(status_code=403, detail="Invalid webhook credentials")

        cfg = acc[1] if isinstance(acc[1], dict) else {}
        expected_secret = str(cfg.get("webhook_secret") or "")
        if not expected_secret or not hmac.compare_digest(expected_secret, secret):
            raise HTTPException(status_code=403, detail="Invalid webhook credentials")

        if acc[2] != "connected" or acc[3] != "active":
            logger.info(
                f"Ignoring webhook for inactive account #{account_id} (status={acc[2]}, sync_status={acc[3]})"
            )
            return {"ok": True, "queued": 0, "ignored": "account_inactive"}

        # 2. Enforce webhook payload size limit (2 MB) before and after reading body
        content_length_hdr = request.headers.get("content-length")
        if content_length_hdr:
            try:
                if int(content_length_hdr) > MAX_WEBHOOK_BODY_BYTES:
                    raise HTTPException(status_code=413, detail="Webhook payload too large")
            except ValueError:
                pass

        raw_bytes = await request.body()
        if len(raw_bytes) > MAX_WEBHOOK_BODY_BYTES:
            raise HTTPException(status_code=413, detail="Webhook payload too large")

        # 3. Parse form-urlencoded (AmoCRM bracket notation) or JSON
        content_type = (request.headers.get("content-type") or "").lower()
        body_dict: Dict[str, Any] = {}
        if "application/json" in content_type:
            try:
                parsed = json.loads(raw_bytes.decode("utf-8"))
                body_dict = parsed if isinstance(parsed, dict) else {"raw": parsed}
            except Exception as e:
                logger.warning(f"Malformed JSON webhook body for account #{account_id}: {e}")
                body_dict = {}
        else:
            try:
                qs = raw_bytes.decode("utf-8", errors="replace")
                pairs = parse_qsl(qs, keep_blank_values=True)
                body_dict = parse_bracket_form(pairs)
            except Exception as e:
                logger.warning(f"Malformed form webhook body for account #{account_id}: {e}")
                body_dict = {}

        # 4. Persist deduplicated events & fire NOTIFY
        events = extract_webhook_events(body_dict)
        now = datetime.now(timezone.utc)
        queued = 0
        for ev in events:
            stmt = (
                pg_insert(CrmWebhookEvent)
                .values(
                    account_id=account_id,
                    source="amocrm",
                    event_type=ev["event_type"],
                    external_entity_id=ev["external_entity_id"],
                    external_lead_id=ev["external_lead_id"],
                    dedup_key=ev["dedup_key"],
                    payload=ev["payload"],
                    status="pending",
                    attempts=0,
                    max_attempts=5,
                    created_at=now,
                )
                .on_conflict_do_nothing(
                    index_elements=["account_id", "dedup_key"],
                    index_where=text("dedup_key IS NOT NULL AND status IN ('pending', 'processing', 'retry')"),
                )
                .returning(CrmWebhookEvent.id)
            )
            res = await session.execute(stmt)
            if res.scalar_one_or_none() is not None:
                queued += 1

        if queued > 0:
            await session.execute(
                text("SELECT pg_notify('crm_webhook_new', :p)"),
                {"p": json.dumps({"account_id": account_id, "count": queued})},
            )
        await session.commit()

    return {"ok": True, "queued": queued}
