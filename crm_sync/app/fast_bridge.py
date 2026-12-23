import asyncio
import hmac
import json
import logging
import os
import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import parse_qsl

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import case, delete, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.config import settings
from app.core.crm_client import crm_client
from app.core.database import AsyncSessionLocal, async_engine
from app.core.security import decrypt_token
from app.models import (
    Account,
    AmoUser,
    CrmOutbox,
    CrmWebhookEvent,
    Lead,
    LeadTask,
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
_NOTE_TYPE_NORMALIZE = {"10": "call_in", "11": "call_out"}
MAX_WEBHOOK_BODY_BYTES = 2 * 1024 * 1024  # 2 MB
FAST_INBOUND_CONCURRENCY = max(1, int(os.getenv("FAST_INBOUND_CONCURRENCY", "3")))
FAST_OUTBOX_CONCURRENCY = max(1, int(os.getenv("FAST_OUTBOX_CONCURRENCY", "2")))


class _TokenExpiredError(RuntimeError):
    pass


def _normalize_note_type(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    return _NOTE_TYPE_NORMALIZE.get(val, val)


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


def _nested_path_exists(obj: Any, path: List[str]) -> bool:
    cur = obj
    for part in path:
        if part == "":
            return False
        if not isinstance(cur, dict) or part not in cur:
            return False
        cur = cur[part]
    return True


def _set_nested(root: Dict[str, Any], keys: List[str], value: Any) -> None:
    cur: Any = root
    for i, key in enumerate(keys[:-1]):
        next_key = keys[i + 1]
        if key == "":
            # Should only occur when cur is already a list (handled by lookahead below)
            if isinstance(cur, list):
                if (
                    not cur
                    or not isinstance(cur[-1], dict)
                    or (next_key != "" and _nested_path_exists(cur[-1], keys[i + 1:]))
                ):
                    cur.append({} if next_key != "" else [])
                cur = cur[-1]
            continue

        if next_key == "":
            if key not in cur or not isinstance(cur[key], list):
                cur[key] = []
            lst = cur[key]
            if i + 2 < len(keys):
                following_key = keys[i + 2]
                if (
                    not lst
                    or not isinstance(lst[-1], dict)
                    or (following_key != "" and _nested_path_exists(lst[-1], keys[i + 2:]))
                ):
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
        nested_note = item.get("note") if isinstance(item.get("note"), dict) else None
        note_obj = nested_note if nested_note is not None else item
        note_id = str(note_obj.get("id") or "") or None
        fallback_lead_id = item.get("id") if nested_note is not None else None
        lead_id = str(note_obj.get("element_id") or note_obj.get("entity_id") or fallback_lead_id or "") or None
        norm_type = _normalize_note_type(note_obj.get("note_type"))
        events.append({
            "event_type": "note_lead",
            "external_entity_id": note_id,
            "external_lead_id": lead_id,
            "dedup_key": f"note_lead:{note_id}:{norm_type}" if note_id else None,
            "payload": note_obj,
        })

    # 2. note[add][...] fallback (lead notes only; skip contact/company/customer notes)
    for item in _as_items(note_root.get("add")):
        note_obj = item.get("note") if isinstance(item.get("note"), dict) else item
        elem_type = str(
            note_obj.get("element_type")
            if note_obj.get("element_type") is not None
            else (item.get("element_type") or "")
        ).strip().lower()
        if not elem_type:
            elem_type = str(
                note_obj.get("entity_type")
                if note_obj.get("entity_type") is not None
                else (item.get("entity_type") or "")
            ).strip().lower()
        if elem_type and elem_type not in ("2", "lead", "leads"):
            continue
        note_id = str(note_obj.get("id") or "") or None
        lead_id = str(note_obj.get("element_id") or note_obj.get("entity_id") or "") or None
        norm_type = _normalize_note_type(note_obj.get("note_type"))
        events.append({
            "event_type": "note_lead",
            "external_entity_id": note_id,
            "external_lead_id": lead_id,
            "dedup_key": f"note_lead:{note_id}:{norm_type}" if note_id else None,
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

    # 4. task[add], task[update], task[delete]
    for subkey in ("add", "update"):
        for item in _as_items(tasks.get(subkey)):
            task_id = str(item.get("id") or "") or None
            lead_id = str(item.get("element_id") or "") or None
            ts_part = str(item.get("last_modified") or item.get("updated_at") or "").strip()
            dedup_key = (
                f"task:{subkey}:{task_id}:{ts_part}"
                if (task_id and ts_part)
                else (f"task:{subkey}:{task_id}" if task_id else None)
            )
            events.append({
                "event_type": "task",
                "external_entity_id": task_id,
                "external_lead_id": lead_id,
                "dedup_key": dedup_key,
                "payload": {**item, "action": subkey},
            })

    for item in _as_items(tasks.get("delete")):
        elem_type = str(item.get("entity_type") or item.get("element_type") or "").strip().lower()
        if elem_type and elem_type not in ("2", "lead", "leads"):
            continue
        task_id = str(item.get("id") or "") or None
        lead_id = str(item.get("element_id") or "") or None
        events.append({
            "event_type": "task_delete",
            "external_entity_id": task_id,
            "external_lead_id": lead_id,
            "dedup_key": f"task:delete:{task_id}" if task_id else None,
            "payload": item,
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


def _webhook_payload_has_link(ev: Dict[str, Any]) -> bool:
    payload = ev.get("payload")
    if not isinstance(payload, dict):
        return False
    params = payload.get("params")
    if isinstance(params, dict):
        p_link = params.get("link")
        if isinstance(p_link, str) and p_link.strip().startswith("http"):
            return True
    raw_link = payload.get("link")
    return isinstance(raw_link, str) and raw_link.strip().startswith("http")


async def _sleep_or_stop(stop_event: asyncio.Event, timeout: float) -> None:
    if stop_event.is_set():
        return
    try:
        await asyncio.wait_for(stop_event.wait(), timeout=timeout)
    except asyncio.TimeoutError:
        pass


async def _listen_loop(channel: str, wakeup_event: asyncio.Event, stop_event: asyncio.Event) -> None:
    """Maintains a dedicated asyncpg LISTEN connection with auto-reconnect."""
    while not stop_event.is_set():
        conn: Optional[asyncpg.Connection] = None
        try:
            conn = await asyncpg.connect(dsn=settings.sync_database_url, timeout=10)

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
            await _sleep_or_stop(stop_event, 3.0)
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


async def _mark_account_token_expired(account_id: int, used_encrypted_token: Optional[str] = None) -> None:
    try:
        async with AsyncSessionLocal() as s:
            stmt = update(Account).where(Account.id == account_id)
            if used_encrypted_token is not None:
                stmt = stmt.where(Account.encrypted_token == used_encrypted_token)
            await s.execute(stmt.values(token_status="expired"))
            await s.commit()
    except Exception as e:
        logger.warning(f"Failed to mark token_status=expired for account #{account_id}: {e}")


async def _ensure_lead_local(
    session,
    acc: Account,
    amo_token: str,
    lead_ext_id: Optional[str],
    used_encrypted_token: Optional[str] = None,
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
    if status_code in (429, 500, 502, 503, 504):
        raise RuntimeError(f"Transient AmoCRM HTTP {status_code} ensuring lead {lead_ext_id}")
    if status_code == 401:
        await _mark_account_token_expired(acc.id, used_encrypted_token)
        logger.warning(f"Account #{acc.id}: token expired (401) ensuring lead {lead_ext_id}")
        raise _TokenExpiredError(f"AmoCRM token expired (401) while fetching lead {lead_ext_id}")
    if status_code != 200 or not isinstance(lead_data, dict):
        logger.warning(f"Account #{acc.id}: failed to fetch lead {lead_ext_id} (HTTP {status_code})")
        return None

    ctx = await build_sync_context(session, acc.id)
    upserted = await upsert_lead(session, acc.id, lead_data, ctx)
    if upserted is None:
        raise RuntimeError(f"upsert_lead returned None for lead {lead_ext_id}")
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
            if ev_type == "task_delete":
                task_id = ev_external_entity_id or (str(payload.get("id")) if payload.get("id") else None)
                if task_id:
                    await session.execute(
                        delete(LeadTask).where(
                            LeadTask.account_id == ev_account_id,
                            LeadTask.external_task_id == str(task_id),
                        )
                    )
                ev.status = "processed"
                ev.last_error = None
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
            if acc.status != "connected":
                ev.status = "failed"
                ev.last_error = f"account_disconnected (status={acc.status})"
                ev.processed_at = now
                ev.processing_started_at = None
                await session.commit()
                return
            if acc.sync_status != "active" or acc.token_status == "expired":
                ev.status = "retry"
                ev.attempts = max(0, ev_attempts - 1)
                ev.next_retry_at = now + timedelta(seconds=60)
                ev.last_error = (
                    f"deferred_account_paused_or_token_expired "
                    f"(sync_status={acc.sync_status}, token_status={acc.token_status})"
                )
                ev.processing_started_at = None
                await session.commit()
                return
            used_encrypted_token = acc.encrypted_token

            if ev_type == "task":
                task_id = ev_external_entity_id or (str(payload.get("id")) if payload.get("id") else None)
                if not _is_valid_ext_id(task_id):
                    ev.status = "processed"
                    ev.last_error = "missing_or_invalid_task_id"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                status_code, task_data = await crm_client.request(
                    subdomain=acc.subdomain,
                    base_domain=acc.base_domain,
                    token=amo_token,
                    method="GET",
                    path=f"/api/v4/tasks/{task_id}",
                )
                if status_code in (429, 500, 502, 503, 504):
                    raise RuntimeError(f"Transient AmoCRM HTTP {status_code} fetching task {task_id}")
                if status_code == 401:
                    await _mark_account_token_expired(ev_account_id, used_encrypted_token)
                    ev.status = "retry"
                    ev.attempts = max(0, ev_attempts - 1)
                    ev.next_retry_at = now + timedelta(seconds=60)
                    ev.last_error = f"deferred_token_expired_401 fetching task {task_id}"
                    ev.processing_started_at = None
                    await session.commit()
                    return
                if status_code in (404, 204):
                    await session.execute(
                        delete(LeadTask).where(
                            LeadTask.account_id == ev_account_id,
                            LeadTask.external_task_id == str(task_id),
                        )
                    )
                    ev.status = "processed"
                    ev.last_error = None
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return
                if status_code != 200 or not isinstance(task_data, dict):
                    ev.status = "failed"
                    ev.last_error = f"AmoCRM HTTP {status_code} fetching task {task_id}: {str(task_data)[:300]}"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                if task_data.get("entity_type") != "leads":
                    ev.status = "processed"
                    ev.last_error = f"ignored_non_lead_task:{task_data.get('entity_type')}"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                entity_id = task_data.get("entity_id")
                if not entity_id:
                    ev.status = "processed"
                    ev.last_error = "missing_task_entity_id"
                    ev.processed_at = now
                    ev.processing_started_at = None
                    await session.commit()
                    return

                lead_ext_id = str(entity_id)
                local_lead_id = (
                    await session.execute(
                        select(Lead.id).where(
                            Lead.account_id == ev_account_id,
                            Lead.external_id == lead_ext_id,
                        )
                    )
                ).scalar_one_or_none()

                resp_user_ext = str(task_data.get("responsible_user_id") or "")
                responsible_user_id = None
                if resp_user_ext:
                    responsible_user_id = (
                        await session.execute(
                            select(AmoUser.id).where(
                                AmoUser.account_id == ev_account_id,
                                AmoUser.external_id == resp_user_ext,
                            )
                        )
                    ).scalar_one_or_none()

                task_created_at = _safe_utc_dt(task_data.get("created_at"), fallback=now)
                task_updated_at = _safe_utc_dt(task_data.get("updated_at"), fallback=now)
                complete_till = _safe_utc_dt(task_data.get("complete_till"), fallback=None)
                is_completed = bool(task_data.get("is_completed"))
                task_closed_at = _safe_utc_dt(task_data.get("updated_at"), fallback=None) if is_completed else None

                insert_stmt = pg_insert(LeadTask).values(
                    account_id=ev_account_id,
                    external_task_id=str(task_id),
                    lead_id=local_lead_id,
                    lead_external_id=lead_ext_id,
                    responsible_user_id=responsible_user_id,
                    task_type_id=task_data.get("task_type_id"),
                    text=task_data.get("text"),
                    is_completed=is_completed,
                    task_created_at=task_created_at,
                    complete_till=complete_till,
                    task_closed_at=task_closed_at,
                    created_at=now,
                    updated_at=task_updated_at,
                )
                upsert_stmt = insert_stmt.on_conflict_do_update(
                    index_elements=["account_id", "external_task_id"],
                    set_={
                        "lead_id": insert_stmt.excluded.lead_id,
                        "lead_external_id": insert_stmt.excluded.lead_external_id,
                        "responsible_user_id": insert_stmt.excluded.responsible_user_id,
                        "task_type_id": insert_stmt.excluded.task_type_id,
                        "text": insert_stmt.excluded.text,
                        "is_completed": insert_stmt.excluded.is_completed,
                        "complete_till": insert_stmt.excluded.complete_till,
                        "task_closed_at": case(
                            (insert_stmt.excluded.is_completed.is_(False), None),
                            else_=func.coalesce(LeadTask.task_closed_at, insert_stmt.excluded.task_closed_at),
                        ),
                        "updated_at": insert_stmt.excluded.updated_at,
                    },
                    where=or_(
                        LeadTask.updated_at.is_(None),
                        LeadTask.updated_at <= insert_stmt.excluded.updated_at,
                    ),
                )
                await session.execute(upsert_stmt)

                ev.status = "processed"
                ev.last_error = None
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
                    await session.commit()
                    return
                if status_code in (429, 500, 502, 503, 504):
                    raise RuntimeError(f"Transient AmoCRM HTTP {status_code} fetching lead {lead_ext_id}")
                if status_code == 401:
                    await _mark_account_token_expired(ev_account_id, used_encrypted_token)
                    ev.status = "retry"
                    ev.attempts = max(0, ev_attempts - 1)
                    ev.next_retry_at = now + timedelta(seconds=60)
                    ev.last_error = f"deferred_token_expired_401 fetching lead {lead_ext_id}"
                    ev.processing_started_at = None
                    await session.commit()
                    return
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

                if status_code in (429, 500, 502, 503, 504):
                    raise RuntimeError(f"Transient AmoCRM HTTP {status_code} fetching note {note_id}")
                if status_code == 401:
                    await _mark_account_token_expired(ev_account_id, used_encrypted_token)
                    ev.status = "retry"
                    ev.attempts = max(0, ev_attempts - 1)
                    ev.next_retry_at = now + timedelta(seconds=60)
                    ev.last_error = f"deferred_token_expired_401 fetching note {note_id}"
                    ev.processing_started_at = None
                    await session.commit()
                    return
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
                lead = await _ensure_lead_local(session, acc, amo_token, note_lead_ext, used_encrypted_token)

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

                existing_call_id = (
                    await session.execute(
                        select(QcCallEvaluation.id).where(
                            QcCallEvaluation.account_id == ev_account_id,
                            QcCallEvaluation.external_call_id == str(note_id),
                        )
                    )
                ).scalar_one_or_none()

                should_notify_pin = False
                if existing_call_id is not None:
                    if link:
                        rec_res = await session.execute(
                            text("""
                                UPDATE qc_call_evaluations
                                SET recording_url = :link
                                WHERE id = :id
                                  AND (recording_url IS NULL OR btrim(recording_url) = '')
                            """),
                            {"id": existing_call_id, "link": link},
                        )
                        if rec_res.rowcount:
                            should_notify_pin = True
                    meta_sets: List[str] = []
                    meta_params: Dict[str, Any] = {"id": existing_call_id}
                    if duration > 0:
                        meta_sets.append("duration_seconds = COALESCE(NULLIF(duration_seconds, 0), :dur)")
                        meta_params["dur"] = duration
                    if lead:
                        meta_sets.append("lead_id = COALESCE(lead_id, :lead_id)")
                        meta_sets.append("pipeline_id = COALESCE(pipeline_id, :pipeline_id)")
                        meta_params["lead_id"] = lead.id
                        meta_params["pipeline_id"] = lead.pipeline_id
                    if amo_user_id is not None:
                        meta_sets.append("amo_user_id = COALESCE(amo_user_id, :amo_user_id)")
                        meta_params["amo_user_id"] = amo_user_id
                    if meta_sets:
                        await session.execute(
                            text(f"UPDATE qc_call_evaluations SET {', '.join(meta_sets)} WHERE id = :id"),
                            meta_params,
                        )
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
                        should_notify_pin = True

                if should_notify_pin:
                    ingested_payload = json.dumps({
                        "account_id": ev_account_id,
                        "external_call_id": str(note_id),
                        "lead_id": lead.id if lead else None,
                        "duration_seconds": duration,
                    })
                    notify_payload = json.dumps({
                        "account_id": ev_account_id,
                        "external_call_id": str(note_id),
                        "lead_id": lead.id if lead else None,
                    })
                    await session.execute(text("SELECT pg_notify('call_ingested', :p)"), {"p": ingested_payload})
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

        except _TokenExpiredError as e:
            logger.warning(f"Inbound event #{ev_id} deferred (token expired 401): {e}")
            await session.rollback()
            async with AsyncSessionLocal() as err_session:
                err_ev = (
                    await err_session.execute(select(CrmWebhookEvent).where(CrmWebhookEvent.id == ev_id))
                ).scalar_one_or_none()
                if err_ev:
                    err_ev.status = "retry"
                    err_ev.attempts = max(0, ev_attempts - 1)
                    err_ev.next_retry_at = datetime.now(timezone.utc) + timedelta(seconds=60)
                    err_ev.last_error = f"deferred_token_expired_401: {str(e)[:400]}"
                    err_ev.processing_started_at = None
                    await err_session.commit()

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


async def _wait_inflight_or_wakeup(
    inflight_tasks: Set[asyncio.Task],
    wakeup: asyncio.Event,
    stop_event: asyncio.Event,
    timeout: float,
) -> None:
    if stop_event.is_set():
        return
    wakeup_task = asyncio.create_task(wakeup.wait())
    stop_task = asyncio.create_task(stop_event.wait())
    try:
        _, pending = await asyncio.wait(
            inflight_tasks | {wakeup_task, stop_task},
            timeout=timeout,
            return_when=asyncio.FIRST_COMPLETED,
        )
        to_await = []
        for wt in (wakeup_task, stop_task):
            if wt in pending:
                wt.cancel()
                to_await.append(wt)
        if to_await:
            await asyncio.gather(*to_await, return_exceptions=True)
    except asyncio.CancelledError:
        for wt in (wakeup_task, stop_task):
            if not wt.done():
                wt.cancel()
        await asyncio.gather(wakeup_task, stop_task, return_exceptions=True)
        raise


async def _claim_inbound_batch(
    limit: int = 1,
    exclude_account_ids: Optional[List[int]] = None,
) -> List[Tuple[int, int]]:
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
        excluded: Set[int] = set(exclude_account_ids or [])
        claimed: List[Tuple[int, int]] = []
        for _ in range(max(0, limit)):
            excl_list = list(excluded)
            params: Dict[str, Any] = {}
            excl_clause = ""
            if excl_list:
                excl_clause = "AND e.account_id <> ALL(CAST(:excl AS int[]))"
                params["excl"] = excl_list
            row = (
                await session.execute(
                    text(f"""
                        WITH cte AS (
                            SELECT e.id
                            FROM crm_webhook_events e
                            JOIN accounts a ON a.id = e.account_id
                            LEFT JOIN crm_rate_limits rl
                              ON rl.domain = LOWER(a.subdomain || '.' || a.base_domain)
                            WHERE (
                                e.status = 'pending'
                                OR (e.status = 'retry' AND (e.next_retry_at IS NULL OR e.next_retry_at <= NOW()))
                                OR (
                                    e.status = 'processing'
                                    AND (e.processing_started_at IS NULL OR e.processing_started_at < NOW() - INTERVAL '5 minutes')
                                    AND e.attempts < e.max_attempts
                                )
                            )
                              AND (
                                  a.status <> 'connected'
                                  OR (
                                      a.sync_status = 'active'
                                      AND COALESCE(a.token_status, '') <> 'expired'
                                      AND (rl.next_allowed_at IS NULL OR rl.next_allowed_at <= NOW())
                                  )
                              )
                              {excl_clause}
                            ORDER BY e.id ASC
                            LIMIT 1
                            FOR UPDATE OF e SKIP LOCKED
                        )
                        UPDATE crm_webhook_events e
                        SET status = 'processing',
                            attempts = e.attempts + 1,
                            processing_started_at = NOW()
                        FROM cte
                        WHERE e.id = cte.id
                        RETURNING e.id, e.account_id
                    """),
                    params,
                )
            ).first()
            if not row:
                break
            eid, acc_id = int(row[0]), int(row[1])
            claimed.append((eid, acc_id))
            excluded.add(acc_id)
        await session.commit()
        return claimed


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
    inflight: Dict[asyncio.Task, Tuple[int, int]] = {}
    logger.info(f"Inbound webhook worker started (concurrency={FAST_INBOUND_CONCURRENCY}).")
    try:
        while not stop_event.is_set():
            done_tasks = [t for t in inflight if t.done()]
            for t in done_tasks:
                eid, acc_id = inflight.pop(t)
                if t.cancelled():
                    continue
                exc = t.exception()
                if exc is not None:
                    logger.error(f"Inbound task failed (event={eid}, acc={acc_id}): {exc}", exc_info=exc)

            wakeup.clear()
            free_slots = FAST_INBOUND_CONCURRENCY - len(inflight)
            if free_slots > 0 and not stop_event.is_set():
                try:
                    exclude_ids = list({acc_id for _, acc_id in inflight.values()})
                    claimed = await _claim_inbound_batch(limit=free_slots, exclude_account_ids=exclude_ids)
                    for eid, acc_id in claimed:
                        try:
                            task = asyncio.create_task(_process_inbound_event(eid), name=f"in_ev_{eid}")
                            inflight[task] = (eid, acc_id)
                        except Exception as spawn_err:
                            logger.error(f"Failed to spawn inbound task for event #{eid}: {spawn_err}")
                            try:
                                await _release_inbound_batch([eid])
                            except Exception:
                                pass
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    logger.error(f"Inbound worker claim error: {e}", exc_info=True)

            if stop_event.is_set():
                break

            free_slots = FAST_INBOUND_CONCURRENCY - len(inflight)
            if not inflight:
                await _wait_wakeup_or_stop(wakeup, stop_event, timeout=5.0)
            else:
                wait_timeout = 1.0 if free_slots > 0 else 5.0
                await _wait_inflight_or_wakeup(set(inflight.keys()), wakeup, stop_event, timeout=wait_timeout)
    finally:
        if inflight:
            tasks = list(inflight.keys())
            try:
                await asyncio.wait_for(asyncio.gather(*tasks, return_exceptions=True), timeout=10.0)
            except asyncio.TimeoutError:
                logger.warning(f"Inbound worker cancelling {sum(1 for t in tasks if not t.done())} task(s) on shutdown.")
                for t in tasks:
                    if not t.done():
                        t.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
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
            if acc.status != "connected":
                item.status = "failed"
                item.last_error = f"account_disconnected (status={acc.status})"
                item.processing_started_at = None
                item.updated_at = now
                await session.commit()
                return
            if acc.sync_status != "active" or acc.token_status == "expired":
                item.status = "retry"
                item.attempts = max(0, item_attempts - 1)
                item.next_retry_at = now + timedelta(seconds=60)
                item.last_error = (
                    f"deferred_account_paused_or_token_expired "
                    f"(sync_status={acc.sync_status}, token_status={acc.token_status})"
                )
                item.processing_started_at = None
                item.updated_at = now
                await session.commit()
                return
            used_encrypted_token = acc.encrypted_token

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
                if not ext_res_id and item_action in ("add_lead_note", "create_lead_task"):
                    logger.warning(
                        f"Outbox #{item_id} ({item_action}) received HTTP {status_code} "
                        f"without embedded result id: {str(resp_data)[:300]}"
                    )
                item.status = "sent"
                item.external_result_id = ext_res_id
                item.last_error = None
                item.processing_started_at = None
                item.sent_at = now
                item.updated_at = now

                await session.commit()
                logger.info(
                    f"Outbox #{item_id} sent: acc={item_account_id} action={item_action} "
                    f"target={item_entity_id} ext_res={ext_res_id}"
                )
                return

            is_ambiguous_post = (
                method == "POST"
                and (
                    status_code in (500, 502, 504)
                    or (isinstance(resp_data, dict) and bool(resp_data.get("ambiguous_write")))
                )
            )
            if is_ambiguous_post:
                item.status = "ambiguous"
                item.processing_started_at = None
                item.last_error = (
                    f"Ambiguous POST outcome (HTTP {status_code}) — manual verification required "
                    f"to avoid duplicates: {str(resp_data)[:350]}"
                )
                item.updated_at = now
                await session.commit()
                logger.warning(f"Outbox #{item_id} marked ambiguous (ambiguous POST): {item.last_error}")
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
                await _mark_account_token_expired(item_account_id, used_encrypted_token)
                item.status = "retry"
                item.attempts = max(0, item_attempts - 1)
                item.next_retry_at = now + timedelta(seconds=60)
                item.processing_started_at = None
                item.last_error = f"deferred_token_expired_401: {str(resp_data)[:400]}"
                item.updated_at = now
                await session.commit()
                logger.warning(f"Outbox #{item_id} deferred (HTTP 401 token expired): {item.last_error}")
                return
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


async def _claim_outbox_batch(
    limit: int = 1,
    exclude_account_ids: Optional[List[int]] = None,
) -> List[Tuple[int, int]]:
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
        excluded: Set[int] = set(exclude_account_ids or [])
        claimed: List[Tuple[int, int]] = []
        for _ in range(max(0, limit)):
            excl_list = list(excluded)
            params: Dict[str, Any] = {}
            excl_clause = ""
            if excl_list:
                excl_clause = "AND o.account_id <> ALL(CAST(:excl AS int[]))"
                params["excl"] = excl_list
            row = (
                await session.execute(
                    text(f"""
                        WITH cte AS (
                            SELECT o.id
                            FROM crm_outbox o
                            JOIN accounts a ON a.id = o.account_id
                            LEFT JOIN crm_rate_limits rl
                              ON rl.domain = LOWER(a.subdomain || '.' || a.base_domain)
                            WHERE (
                                o.status = 'pending'
                                OR (o.status = 'retry' AND (o.next_retry_at IS NULL OR o.next_retry_at <= NOW()))
                                OR (
                                    o.status = 'processing'
                                    AND (o.processing_started_at IS NULL OR o.processing_started_at < NOW() - INTERVAL '5 minutes')
                                    AND o.attempts < o.max_attempts
                                )
                            )
                              AND (
                                  a.status <> 'connected'
                                  OR (
                                      a.sync_status = 'active'
                                      AND COALESCE(a.token_status, '') <> 'expired'
                                      AND (rl.next_allowed_at IS NULL OR rl.next_allowed_at <= NOW())
                                  )
                              )
                              {excl_clause}
                            ORDER BY o.id ASC
                            LIMIT 1
                            FOR UPDATE OF o SKIP LOCKED
                        )
                        UPDATE crm_outbox o
                        SET status = 'processing',
                            attempts = o.attempts + 1,
                            processing_started_at = NOW(),
                            updated_at = NOW()
                        FROM cte
                        WHERE o.id = cte.id
                        RETURNING o.id, o.account_id
                    """),
                    params,
                )
            ).first()
            if not row:
                break
            oid, acc_id = int(row[0]), int(row[1])
            claimed.append((oid, acc_id))
            excluded.add(acc_id)
        await session.commit()
        return claimed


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
    inflight: Dict[asyncio.Task, Tuple[int, int]] = {}
    logger.info(f"Outbox worker started (concurrency={FAST_OUTBOX_CONCURRENCY}).")
    try:
        while not stop_event.is_set():
            done_tasks = [t for t in inflight if t.done()]
            for t in done_tasks:
                oid, acc_id = inflight.pop(t)
                if t.cancelled():
                    continue
                exc = t.exception()
                if exc is not None:
                    logger.error(f"Outbox task failed (outbox={oid}, acc={acc_id}): {exc}", exc_info=exc)

            wakeup.clear()
            free_slots = FAST_OUTBOX_CONCURRENCY - len(inflight)
            if free_slots > 0 and not stop_event.is_set():
                try:
                    exclude_ids = list({acc_id for _, acc_id in inflight.values()})
                    claimed = await _claim_outbox_batch(limit=free_slots, exclude_account_ids=exclude_ids)
                    for oid, acc_id in claimed:
                        try:
                            task = asyncio.create_task(_process_outbox_item(oid), name=f"out_it_{oid}")
                            inflight[task] = (oid, acc_id)
                        except Exception as spawn_err:
                            # Only release items that failed before task creation to avoid double-POST.
                            logger.error(f"Failed to spawn outbox task for item #{oid}: {spawn_err}")
                            try:
                                await _release_outbox_batch([oid])
                            except Exception:
                                pass
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    logger.error(f"Outbox worker claim error: {e}", exc_info=True)

            if stop_event.is_set():
                break

            free_slots = FAST_OUTBOX_CONCURRENCY - len(inflight)
            if not inflight:
                await _wait_wakeup_or_stop(wakeup, stop_event, timeout=3.0)
            else:
                wait_timeout = 1.0 if free_slots > 0 else 5.0
                await _wait_inflight_or_wakeup(set(inflight.keys()), wakeup, stop_event, timeout=wait_timeout)
    finally:
        if inflight:
            tasks = list(inflight.keys())
            try:
                await asyncio.wait_for(asyncio.gather(*tasks, return_exceptions=True), timeout=10.0)
            except asyncio.TimeoutError:
                logger.warning(f"Outbox worker cancelling {sum(1 for t in tasks if not t.done())} task(s) on shutdown.")
                for t in tasks:
                    if not t.done():
                        t.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        listener_task.cancel()
        await asyncio.gather(listener_task, return_exceptions=True)
        logger.info("Outbox worker stopped.")


async def _ensure_fast_bridge_schema() -> None:
    ddl_statements = (
        "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL",
        "ALTER TABLE crm_webhook_events ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL",
        "ALTER TABLE crm_outbox ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL",
        """
        CREATE TABLE IF NOT EXISTS crm_rate_limits (
            domain VARCHAR(255) PRIMARY KEY,
            next_allowed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_webhook_events_account_dedup
        ON crm_webhook_events (account_id, dedup_key)
        WHERE dedup_key IS NOT NULL AND status IN ('pending', 'processing', 'retry')
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_crm_webhook_events_acc_dedup_processed
        ON crm_webhook_events (account_id, dedup_key, processed_at DESC)
        WHERE dedup_key IS NOT NULL AND status = 'processed'
        """,
        "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS webhook_secret TEXT NULL",
        "UPDATE accounts SET webhook_secret = call_pins_settings->>'webhook_secret' WHERE (webhook_secret IS NULL OR btrim(webhook_secret) = '') AND call_pins_settings ? 'webhook_secret' AND btrim(call_pins_settings->>'webhook_secret') <> ''",
    )
    async with AsyncSessionLocal() as session:
        try:
            await session.execute(text("SET lock_timeout = '10s'"))
            for stmt in ddl_statements:
                await session.execute(text(stmt))
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            try:
                await session.execute(text("RESET lock_timeout"))
                await session.commit()
            except Exception:
                pass
    logger.info("Fast bridge schema self-heal completed.")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await _ensure_fast_bridge_schema()
    stop_event = asyncio.Event()
    in_wakeup = asyncio.Event()
    out_wakeup = asyncio.Event()
    in_task = asyncio.create_task(inbound_worker(stop_event, in_wakeup), name="crm_fast_inbound")
    out_task = asyncio.create_task(outbox_worker(stop_event, out_wakeup), name="crm_fast_outbox")
    app.state.inbound_task = in_task
    app.state.outbox_task = out_task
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
    in_task = getattr(app.state, "inbound_task", None)
    out_task = getattr(app.state, "outbox_task", None)
    inbound_ok = in_task is not None and not in_task.done()
    outbox_ok = out_task is not None and not out_task.done()
    db_ok = False
    try:
        async with AsyncSessionLocal() as session:
            await session.execute(text("SELECT 1"))
        db_ok = True
    except Exception as e:
        logger.warning(f"Healthcheck DB ping failed: {e}")

    if not (inbound_ok and outbox_ok and db_ok):
        return JSONResponse(
            status_code=503,
            content={
                "status": "unhealthy",
                "service": "crm_fast",
                "db": db_ok,
                "inbound_worker": inbound_ok,
                "outbox_worker": outbox_ok,
            },
        )
    return {
        "status": "ok",
        "service": "crm_fast",
        "db": True,
        "inbound_worker": True,
        "outbox_worker": True,
    }


@app.post("/webhooks/amocrm/{account_id}/{secret}")
async def receive_amocrm_webhook(account_id: int, secret: str, request: Request):
    # 1. Verify per-account webhook secret in a short DB session (released before reading body)
    async with AsyncSessionLocal() as session:
        acc = (
            await session.execute(
                select(
                    Account.id,
                    Account.webhook_secret,
                    Account.call_pins_settings,
                    Account.status,
                    Account.sync_status,
                ).where(Account.id == account_id)
            )
        ).first()

    if not acc:
        raise HTTPException(status_code=403, detail="Invalid webhook credentials")

    cfg = acc[2] if isinstance(acc[2], dict) else {}
    expected_secret = str(acc[1] or cfg.get("webhook_secret") or "").strip()
    if not expected_secret or not hmac.compare_digest(
        expected_secret.encode("utf-8"), secret.encode("utf-8")
    ):
        raise HTTPException(status_code=403, detail="Invalid webhook credentials")

    if acc[3] != "connected" or acc[4] != "active":
        logger.info(
            f"Ignoring webhook for inactive account #{account_id} (status={acc[3]}, sync_status={acc[4]})"
        )
        return {"ok": True, "queued": 0, "ignored": "account_inactive"}

    # 2. Enforce webhook payload size limit (2 MB) via Content-Length and streaming read
    content_length_hdr = request.headers.get("content-length")
    if content_length_hdr:
        try:
            if int(content_length_hdr) > MAX_WEBHOOK_BODY_BYTES:
                raise HTTPException(status_code=413, detail="Webhook payload too large")
        except ValueError:
            pass

    chunks: List[bytes] = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > MAX_WEBHOOK_BODY_BYTES:
            raise HTTPException(status_code=413, detail="Webhook payload too large")
        chunks.append(chunk)
    raw_bytes = b"".join(chunks)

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
            pairs = parse_qsl(qs, keep_blank_values=True, max_num_fields=1000)
            body_dict = parse_bracket_form(pairs)
        except ValueError as e:
            logger.warning(f"Webhook form payload rejected for account #{account_id}: {e}")
            raise HTTPException(status_code=400, detail="Too many form fields in webhook payload")
        except Exception as e:
            logger.warning(f"Malformed form webhook body for account #{account_id}: {e}")
            body_dict = {}

    # 4. Open a second short DB session strictly to persist deduplicated events & fire NOTIFY
    events = extract_webhook_events(body_dict)
    if not events:
        if body_dict:
            logger.info(
                f"Ignored unrecognized webhook for account #{account_id}: keys={sorted(body_dict.keys())[:20]}"
            )
        return {"ok": True, "queued": 0, "ignored": "unrecognized_event"}

    now = datetime.now(timezone.utc)
    queued = 0
    async with AsyncSessionLocal() as session:
        keys_10m: List[str] = []
        keys_2m: List[str] = []
        for ev in events:
            dkey = ev.get("dedup_key")
            if not dkey:
                continue
            if ev["event_type"] == "note_lead":
                if not _webhook_payload_has_link(ev):
                    keys_2m.append(dkey)
            else:
                keys_10m.append(dkey)

        recent_keys: Set[str] = set()
        if keys_10m or keys_2m:
            clauses: List[str] = []
            q_params: Dict[str, Any] = {"acc_id": account_id}
            if keys_10m:
                clauses.append(
                    "(dedup_key = ANY(CAST(:k10 AS text[])) AND processed_at >= NOW() - INTERVAL '10 minutes')"
                )
                q_params["k10"] = list(set(keys_10m))
            if keys_2m:
                clauses.append(
                    "(dedup_key = ANY(CAST(:k2 AS text[])) AND processed_at >= NOW() - INTERVAL '2 minutes')"
                )
                q_params["k2"] = list(set(keys_2m))
            recent_rows = (
                await session.execute(
                    text(
                        "SELECT DISTINCT dedup_key FROM crm_webhook_events "
                        "WHERE account_id = :acc_id AND status = 'processed' "
                        f"AND ({' OR '.join(clauses)})"
                    ),
                    q_params,
                )
            ).scalars().all()
            recent_keys = {str(k) for k in recent_rows if k is not None}

        for ev in events:
            dkey = ev.get("dedup_key")
            if dkey and dkey in recent_keys:
                if not (ev["event_type"] == "note_lead" and _webhook_payload_has_link(ev)):
                    continue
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
