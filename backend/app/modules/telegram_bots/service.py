import asyncio
import json
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone, date
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import and_, delete, desc, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal
from app.core.jsonb_utils import clamp_int, merge_jsonb_column, parse_json_dict
from app.core.module_access import parse_module_settings
from app.core.security import decrypt_token, encrypt_token
from app.models.models import (
    Account,
    AmoUser,
    TgAllowedUser,
    TgBotConfig,
    TgDeliveryLog,
    TgReportSchedule,
    TgTopic,
)
from app.modules.telegram_bots import client as tg_client
from app.modules.telegram_bots.data_queries import fetch_managers_report_data
from app.modules.telegram_bots.renderer import build_manager_report_cards

logger = logging.getLogger("TelegramBotsService")

DEFAULT_TZ = "Asia/Tashkent"
MAX_PENDING_TOPICS_PER_ACCOUNT = 20
MAX_AUTO_RETRIES = 3
RETRY_COOLDOWN_MINUTES = 15

_START_CMD_RE = re.compile(r"^/start(?:@([A-Za-z0-9_]+))?(?:\s+([A-Za-z0-9_\-]+))?\s*$", re.IGNORECASE)

_RU_MONTHS = (
    "", "янв", "фев", "мар", "апр", "май", "июн",
    "июл", "авг", "сен", "окт", "ноя", "дек",
)
_UZ_MONTHS = (
    "", "yan", "fev", "mar", "apr", "may", "iyn",
    "iyl", "avg", "sen", "okt", "noy", "dek",
)


def _generate_connect_code() -> str:
    return f"c_{secrets.token_hex(4)}"


def _normalize_username(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    u = str(raw).strip().lstrip("@").lower()
    return u or None


def _safe_zoneinfo(tz_name: Optional[str]) -> ZoneInfo:
    name = (tz_name or DEFAULT_TZ).strip() or DEFAULT_TZ
    try:
        return ZoneInfo(name)
    except Exception:
        return ZoneInfo(DEFAULT_TZ)


def get_day_bounds_utc(report_date_str: str, tz_name: str = DEFAULT_TZ) -> Tuple[datetime, datetime]:
    tz = _safe_zoneinfo(tz_name)
    y, m, d = (int(p) for p in report_date_str.split("-"))
    start_local = datetime(y, m, d, 0, 0, 0, 0, tzinfo=tz)
    end_local = datetime(y, m, d, 23, 59, 59, 999999, tzinfo=tz)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def format_period_label(report_date_str: str, lang: str = "ru") -> str:
    try:
        dt = date.fromisoformat(report_date_str)
        months = _UZ_MONTHS if lang == "uz" else _RU_MONTHS
        return f"{dt.day} {months[dt.month]} {dt.year}"
    except Exception:
        return report_date_str


def parse_tg_settings(raw: Any) -> Dict[str, Any]:
    """Parses accounts.telegram_bots_settings JSONB with safe defaults (no connect_code mutation)."""
    cfg = parse_json_dict(raw)
    is_enabled, vis = parse_module_settings(cfg)
    return {
        "is_enabled": is_enabled,
        "visibility_level": vis,
        "connect_code": str(cfg.get("connect_code") or "").strip(),
        "format": "jpg" if cfg.get("format") == "jpg" else "png",
        "language": "uz" if cfg.get("language") == "uz" else "ru",
        "include_sales": bool(cfg.get("include_sales", True)),
        "include_calls": bool(cfg.get("include_calls", True)),
        "include_tasks": bool(cfg.get("include_tasks", True)),
        "include_loss_reasons": bool(cfg.get("include_loss_reasons", False)),
        "include_qc": bool(cfg.get("include_qc", True)),
        "include_qc_details": bool(cfg.get("include_qc_details", False)),
        "include_anomalies": bool(cfg.get("include_anomalies", True)),
    }


def build_tg_settings_patch(
    *,
    is_enabled: Optional[bool] = None,
    visibility_level: Optional[int] = None,
    connect_code: Optional[str] = None,
    updates: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Builds a partial JSONB patch for accounts.telegram_bots_settings."""
    patch: Dict[str, Any] = {}
    if is_enabled is not None:
        patch["is_enabled"] = bool(is_enabled)
    if visibility_level is not None:
        patch["visibility_level"] = clamp_int(visibility_level, 1, 1, 3)
    if connect_code is not None:
        patch["connect_code"] = str(connect_code).strip()
    if updates:
        mapping = {
            "format": "format",
            "language": "language",
            "includeSales": "include_sales",
            "includeCalls": "include_calls",
            "includeTasks": "include_tasks",
            "includeLossReasons": "include_loss_reasons",
            "includeQc": "include_qc",
            "includeQcDetails": "include_qc_details",
            "includeAnomalies": "include_anomalies",
        }
        for dto_key, db_key in mapping.items():
            if dto_key in updates and updates[dto_key] is not None:
                patch[db_key] = updates[dto_key]
    return patch


async def _ensure_connect_code_atomic(db: AsyncSession, account_id: int) -> None:
    """Conditionally sets connect_code only if missing/blank so concurrent calls never overwrite."""
    candidate = _generate_connect_code()
    await db.execute(
        text("""
            UPDATE accounts
            SET telegram_bots_settings = COALESCE(telegram_bots_settings, '{}'::jsonb) || CAST(:patch AS jsonb)
            WHERE id = :id
              AND (
                  telegram_bots_settings->>'connect_code' IS NULL
                  OR btrim(telegram_bots_settings->>'connect_code') = ''
              )
        """),
        {"id": account_id, "patch": json.dumps({"connect_code": candidate})},
    )


def default_tg_settings(existing: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    cfg = dict(parse_json_dict(existing))
    cfg.setdefault("is_enabled", False)
    cfg.setdefault("visibility_level", 1)
    if not cfg.get("connect_code"):
        cfg["connect_code"] = _generate_connect_code()
    cfg.setdefault("format", "png")
    cfg.setdefault("language", "ru")
    cfg.setdefault("include_sales", True)
    cfg.setdefault("include_calls", True)
    cfg.setdefault("include_tasks", True)
    cfg.setdefault("include_loss_reasons", False)
    cfg.setdefault("include_qc", True)
    cfg.setdefault("include_qc_details", False)
    cfg.setdefault("include_anomalies", True)
    return cfg


def serialize_tg_settings(
    cfg: Dict[str, Any],
    bot_username: Optional[str] = None,
    *,
    bot_active: bool = False,
    bot_configured: bool = False,
) -> Dict[str, Any]:
    code = cfg.get("connect_code") or ""
    return {
        "isEnabled": bool(cfg.get("is_enabled", False)),
        "visibilityLevel": int(cfg.get("visibility_level", 1) or 1),
        "connectCode": code,
        "connectCommand": f"/start {code}" if code else "",
        "botUsername": bot_username,
        "botActive": bool(bot_active),
        "botConfigured": bool(bot_configured),
        "format": "jpg" if cfg.get("format") == "jpg" else "png",
        "language": "uz" if cfg.get("language") == "uz" else "ru",
        "includeSales": bool(cfg.get("include_sales", True)),
        "includeCalls": bool(cfg.get("include_calls", True)),
        "includeTasks": bool(cfg.get("include_tasks", True)),
        "includeLossReasons": bool(cfg.get("include_loss_reasons", False)),
        "includeQc": bool(cfg.get("include_qc", True)),
        "includeQcDetails": bool(cfg.get("include_qc_details", False)),
        "includeAnomalies": bool(cfg.get("include_anomalies", True)),
    }


def _safe_decrypt(encrypted: Optional[str]) -> Optional[str]:
    if not encrypted:
        return None
    try:
        return decrypt_token(encrypted)
    except Exception as exc:
        logger.warning(f"Failed to decrypt Telegram bot token: {exc}")
        return None


async def get_or_create_global_config(db: AsyncSession) -> TgBotConfig:
    cfg = (await db.execute(select(TgBotConfig).where(TgBotConfig.id == 1))).scalar_one_or_none()
    if cfg is None:
        cfg = TgBotConfig(id=1, is_active=False, last_update_id=0)
        db.add(cfg)
        await db.commit()
        await db.refresh(cfg)
    return cfg


def serialize_global_config(cfg: TgBotConfig) -> Dict[str, Any]:
    return {
        "hasToken": bool(cfg.encrypted_token),
        "botUsername": cfg.bot_username,
        "botFirstName": cfg.bot_first_name,
        "isActive": bool(cfg.is_active),
        "lastUpdateId": int(cfg.last_update_id or 0),
        "lastPolledAt": cfg.last_polled_at.isoformat() if cfg.last_polled_at else None,
        "lastError": cfg.last_error,
        "updatedAt": cfg.updated_at.isoformat() if cfg.updated_at else None,
    }


async def update_global_config(
    db: AsyncSession,
    *,
    token: Optional[str],
    is_active: Optional[bool],
) -> Dict[str, Any]:
    cfg = await get_or_create_global_config(db)
    was_configured = bool(cfg.encrypted_token)
    token_saved = False
    if token is not None and token.strip():
        clean_tok = token.strip()
        try:
            me = await tg_client.get_me(clean_tok)
        except tg_client.TelegramApiError as exc:
            raise HTTPException(status_code=400, detail=f"Ошибка Telegram API: {exc}")
        cfg.encrypted_token = encrypt_token(clean_tok)
        cfg.bot_username = me.get("username")
        cfg.bot_first_name = me.get("first_name")
        cfg.last_error = None
        token_saved = True
    if is_active is not None:
        cfg.is_active = bool(is_active)
    if token_saved and not was_configured and is_active is not False:
        # First-time setup: auto-activate polling unless caller explicitly disabled it
        cfg.is_active = True
    cfg.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(cfg)
    return serialize_global_config(cfg)


async def test_global_token(db: AsyncSession, raw_token: Optional[str] = None) -> Dict[str, Any]:
    tok = raw_token.strip() if (raw_token and raw_token.strip()) else None
    if not tok:
        cfg = await get_or_create_global_config(db)
        tok = _safe_decrypt(cfg.encrypted_token)
    if not tok:
        raise HTTPException(status_code=400, detail="Токен Telegram-бота не задан")
    try:
        me = await tg_client.get_me(tok)
        return {
            "ok": True,
            "botId": me.get("id"),
            "username": me.get("username"),
            "firstName": me.get("first_name"),
            "message": f"Бот @{me.get('username')} успешно отвечает",
        }
    except tg_client.TelegramApiError as exc:
        return {"ok": False, "message": f"Ошибка Telegram API: {exc}"}


async def get_account_tg_settings(db: AsyncSession, account_id: int) -> Dict[str, Any]:
    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")
    raw_settings = acc.telegram_bots_settings
    if not parse_tg_settings(raw_settings)["connect_code"]:
        await _ensure_connect_code_atomic(db, account_id)
        await db.commit()
        raw_settings = (
            await db.execute(
                select(Account.telegram_bots_settings).where(Account.id == account_id)
            )
        ).scalar_one_or_none()
    cfg = default_tg_settings(raw_settings)
    gcfg = await get_or_create_global_config(db)
    return serialize_tg_settings(
        cfg,
        gcfg.bot_username,
        bot_active=bool(gcfg.is_active),
        bot_configured=bool(gcfg.encrypted_token),
    )


async def update_account_tg_settings(db: AsyncSession, account_id: int, updates: Dict[str, Any]) -> Dict[str, Any]:
    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")
    if not parse_tg_settings(acc.telegram_bots_settings)["connect_code"]:
        await _ensure_connect_code_atomic(db, account_id)
    patch = build_tg_settings_patch(updates=updates)
    await merge_jsonb_column(db, "accounts", "telegram_bots_settings", account_id, patch)
    await db.commit()
    await db.refresh(acc)
    cfg = default_tg_settings(acc.telegram_bots_settings)
    gcfg = await get_or_create_global_config(db)
    return serialize_tg_settings(
        cfg,
        gcfg.bot_username,
        bot_active=bool(gcfg.is_active),
        bot_configured=bool(gcfg.encrypted_token),
    )


async def regenerate_connect_code(db: AsyncSession, account_id: int) -> Dict[str, Any]:
    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")
    patch = build_tg_settings_patch(connect_code=_generate_connect_code())
    await merge_jsonb_column(db, "accounts", "telegram_bots_settings", account_id, patch)
    await db.commit()
    await db.refresh(acc)
    cfg = default_tg_settings(acc.telegram_bots_settings)
    gcfg = await get_or_create_global_config(db)
    return serialize_tg_settings(
        cfg,
        gcfg.bot_username,
        bot_active=bool(gcfg.is_active),
        bot_configured=bool(gcfg.encrypted_token),
    )


# =====================================================================
# Global Allowlist CRUD (account_id IS NULL)
# =====================================================================

def _serialize_allowed_user(u: TgAllowedUser) -> Dict[str, Any]:
    return {
        "id": u.id,
        "accountId": u.account_id,
        "telegramUserId": u.telegram_user_id,
        "username": u.username,
        "displayName": u.display_name,
        "createdAt": u.created_at.isoformat() if u.created_at else None,
    }


async def list_allowed_users(db: AsyncSession) -> List[Dict[str, Any]]:
    rows = (
        await db.execute(
            select(TgAllowedUser)
            .where(TgAllowedUser.account_id.is_(None))
            .order_by(TgAllowedUser.created_at.desc())
        )
    ).scalars().all()
    return [_serialize_allowed_user(r) for r in rows]


async def create_allowed_user(
    db: AsyncSession,
    telegram_user_id: Optional[str],
    username: Optional[str],
    display_name: Optional[str],
) -> Dict[str, Any]:
    tg_id = telegram_user_id.strip() if telegram_user_id else None
    uname = _normalize_username(username)
    if not tg_id and not uname:
        raise HTTPException(status_code=400, detail="Укажите Telegram ID или @username")
    if tg_id and not re.match(r"^\d+$", tg_id):
        raise HTTPException(status_code=400, detail="Telegram User ID должен содержать только цифры")

    if tg_id:
        existing = (
            await db.execute(
                select(TgAllowedUser).where(
                    TgAllowedUser.account_id.is_(None),
                    TgAllowedUser.telegram_user_id == tg_id,
                )
            )
        ).scalar_one_or_none()
        if existing:
            if uname and not existing.username:
                existing.username = uname
            if display_name and not existing.display_name:
                existing.display_name = display_name
            await db.commit()
            await db.refresh(existing)
            return _serialize_allowed_user(existing)

    if uname:
        existing_u = (
            await db.execute(
                select(TgAllowedUser).where(
                    TgAllowedUser.account_id.is_(None),
                    func.lower(TgAllowedUser.username) == uname,
                )
            )
        ).scalar_one_or_none()
        if existing_u:
            if tg_id and not existing_u.telegram_user_id:
                existing_u.telegram_user_id = tg_id
            if display_name and not existing_u.display_name:
                existing_u.display_name = display_name
            await db.commit()
            await db.refresh(existing_u)
            return _serialize_allowed_user(existing_u)

    rec = TgAllowedUser(
        account_id=None,
        telegram_user_id=tg_id,
        username=uname,
        display_name=(display_name or None),
    )
    db.add(rec)
    await db.commit()
    await db.refresh(rec)
    return _serialize_allowed_user(rec)


async def delete_allowed_user(db: AsyncSession, allowed_id: int) -> None:
    rec = (
        await db.execute(
            select(TgAllowedUser).where(
                TgAllowedUser.id == allowed_id,
                TgAllowedUser.account_id.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not rec:
        raise HTTPException(status_code=404, detail="Allowed user not found")
    await db.delete(rec)
    await db.commit()


# =====================================================================
# Topics CRUD / Approve / Reject
# =====================================================================

def _serialize_topic(t: TgTopic) -> Dict[str, Any]:
    return {
        "id": t.id,
        "accountId": t.account_id,
        "chatId": t.chat_id,
        "chatTitle": t.chat_title,
        "threadId": t.thread_id,
        "topicName": t.topic_name,
        "status": t.status,
        "isActive": bool(t.is_active),
        "requestedByTgId": t.requested_by_tg_id,
        "requestedByUsername": t.requested_by_username,
        "requestedByName": t.requested_by_name,
        "createdAt": t.created_at.isoformat() if t.created_at else None,
        "updatedAt": t.updated_at.isoformat() if t.updated_at else None,
    }


async def list_topics(db: AsyncSession, account_id: int) -> List[Dict[str, Any]]:
    rows = (
        await db.execute(
            select(TgTopic)
            .where(TgTopic.account_id == account_id)
            .order_by(TgTopic.status.asc(), TgTopic.updated_at.desc())
        )
    ).scalars().all()
    return [_serialize_topic(r) for r in rows]


async def _find_topic(
    db: AsyncSession, account_id: int, chat_id: str, thread_id: Optional[int]
) -> Optional[TgTopic]:
    conds = [TgTopic.account_id == account_id, TgTopic.chat_id == str(chat_id)]
    if thread_id is None:
        conds.append(TgTopic.thread_id.is_(None))
    else:
        conds.append(TgTopic.thread_id == int(thread_id))
    return (await db.execute(select(TgTopic).where(*conds))).scalar_one_or_none()


async def create_topic_manual(
    db: AsyncSession,
    account_id: int,
    chat_id: str,
    chat_title: Optional[str],
    thread_id: Optional[int],
    topic_name: str,
    is_active: bool = True,
) -> Dict[str, Any]:
    cid = str(chat_id).strip()
    if not cid:
        raise HTTPException(status_code=400, detail="chat_id обязателен")
    existing = await _find_topic(db, account_id, cid, thread_id)
    now = datetime.now(timezone.utc)
    if existing:
        existing.topic_name = topic_name.strip() or existing.topic_name
        if chat_title is not None:
            existing.chat_title = chat_title.strip() or None
        existing.status = "active"
        existing.is_active = bool(is_active)
        existing.updated_at = now
        await db.commit()
        await db.refresh(existing)
        return _serialize_topic(existing)

    rec = TgTopic(
        account_id=account_id,
        chat_id=cid,
        chat_title=(chat_title.strip() if chat_title else None),
        thread_id=(int(thread_id) if thread_id is not None else None),
        topic_name=topic_name.strip() or ("General" if thread_id is None else f"Topic #{thread_id}"),
        status="active",
        is_active=bool(is_active),
        created_at=now,
        updated_at=now,
    )
    db.add(rec)
    await db.commit()
    await db.refresh(rec)
    return _serialize_topic(rec)


async def update_topic(
    db: AsyncSession,
    account_id: int,
    topic_id: int,
    *,
    topic_name: Optional[str] = None,
    chat_title: Optional[str] = None,
    is_active: Optional[bool] = None,
) -> Dict[str, Any]:
    rec = (
        await db.execute(
            select(TgTopic).where(TgTopic.id == topic_id, TgTopic.account_id == account_id)
        )
    ).scalar_one_or_none()
    if not rec:
        raise HTTPException(status_code=404, detail="Topic not found")
    if topic_name is not None and topic_name.strip():
        rec.topic_name = topic_name.strip()
    if chat_title is not None:
        rec.chat_title = chat_title.strip() or None
    if is_active is not None:
        rec.is_active = bool(is_active)
    rec.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(rec)
    return _serialize_topic(rec)


async def approve_topic(db: AsyncSession, account_id: int, topic_id: int) -> Dict[str, Any]:
    rec = (
        await db.execute(
            select(TgTopic).where(TgTopic.id == topic_id, TgTopic.account_id == account_id)
        )
    ).scalar_one_or_none()
    if not rec:
        raise HTTPException(status_code=404, detail="Topic not found")

    rec.status = "active"
    rec.is_active = True
    rec.updated_at = datetime.now(timezone.utc)

    # Do NOT auto-insert requester into the global allowlist; only approve this specific topic.
    await db.commit()
    await db.refresh(rec)
    return _serialize_topic(rec)


async def delete_topic(db: AsyncSession, account_id: int, topic_id: int) -> None:
    rec = (
        await db.execute(
            select(TgTopic).where(TgTopic.id == topic_id, TgTopic.account_id == account_id)
        )
    ).scalar_one_or_none()
    if not rec:
        raise HTTPException(status_code=404, detail="Topic not found")
    await db.delete(rec)
    await db.commit()


# =====================================================================
# Telegram getUpdates Processor
# =====================================================================

async def _is_sender_allowed(
    db: AsyncSession,
    tg_user_id: Optional[str],
    username: Optional[str],
) -> bool:
    checks = []
    if tg_user_id:
        checks.append(TgAllowedUser.telegram_user_id == tg_user_id)
    uname = _normalize_username(username)
    if uname:
        checks.append(func.lower(TgAllowedUser.username) == uname)
    if not checks:
        return False
    row = (
        await db.execute(
            select(TgAllowedUser.id).where(
                TgAllowedUser.account_id.is_(None),
                or_(*checks),
            ).limit(1)
        )
    ).scalar_one_or_none()
    return row is not None


async def _trim_pending_topics(db: AsyncSession, account_id: int) -> None:
    rows = (
        await db.execute(
            select(TgTopic.id)
            .where(TgTopic.account_id == account_id, TgTopic.status == "pending")
            .order_by(TgTopic.updated_at.desc(), TgTopic.id.desc())
        )
    ).scalars().all()
    if len(rows) > MAX_PENDING_TOPICS_PER_ACCOUNT:
        to_del = rows[MAX_PENDING_TOPICS_PER_ACCOUNT:]
        await db.execute(delete(TgTopic).where(TgTopic.id.in_(to_del)))


async def poll_telegram_updates(db: AsyncSession, *, force: bool = False) -> Dict[str, Any]:
    cfg = await get_or_create_global_config(db)
    if not cfg.encrypted_token:
        return {"ok": False, "processed": 0, "reason": "no_token"}
    if not cfg.is_active and not force:
        return {"ok": False, "processed": 0, "reason": "inactive"}

    token = _safe_decrypt(cfg.encrypted_token)
    if not token:
        cfg.last_error = "Failed to decrypt bot token"
        await db.commit()
        return {"ok": False, "processed": 0, "reason": "decrypt_failed"}

    offset = int(cfg.last_update_id or 0) + 1 if int(cfg.last_update_id or 0) > 0 else None
    try:
        updates = await tg_client.get_updates(token, offset=offset, timeout=0)
    except tg_client.TelegramApiError as exc:
        cfg.last_error = str(exc)
        cfg.last_polled_at = datetime.now(timezone.utc)
        await db.commit()
        return {"ok": False, "processed": 0, "reason": str(exc)}

    # Load connect_code -> (account_id, language) map
    accounts = (await db.execute(select(Account.id, Account.telegram_bots_settings))).all()
    code_map: Dict[str, Tuple[int, str]] = {}
    for acc_id, raw_cfg in accounts:
        acfg = parse_json_dict(raw_cfg)
        c = (acfg.get("connect_code") or "").strip().lower()
        if c:
            code_map[c] = (acc_id, "uz" if acfg.get("language") == "uz" else "ru")

    bot_uname = (cfg.bot_username or "").strip().lower()
    max_uid = int(cfg.last_update_id or 0)
    connected = 0
    pending_added = 0
    confirmed_topics: set[Tuple[int, str, Optional[int]]] = set()

    for upd in updates:
        uid = int(upd.get("update_id") or 0)
        if uid > max_uid:
            max_uid = uid

        msg = upd.get("message")
        if not isinstance(msg, dict):
            continue
        sender = msg.get("from") or {}
        if sender.get("is_bot"):
            continue

        text = (msg.get("text") or "").strip()
        if not text.startswith("/start"):
            continue

        m = _START_CMD_RE.match(text)
        if not m:
            continue
        target_bot = (m.group(1) or "").strip().lower()
        if target_bot and bot_uname and target_bot != bot_uname:
            continue

        code = (m.group(2) or "").strip().lower()
        chat = msg.get("chat") or {}
        chat_id = str(chat.get("id") or "").strip()
        if not chat_id:
            continue
        thread_id_raw = msg.get("message_thread_id")
        thread_id = int(thread_id_raw) if thread_id_raw is not None else None

        # Bare /start without code
        if not code:
            try:
                await tg_client.send_message(
                    token,
                    chat_id,
                    "Отправьте команду /start <код> из настроек CRM для подключения топика.",
                    message_thread_id=thread_id,
                )
            except Exception:
                pass
            continue

        matched = code_map.get(code)
        if not matched:
            # Unknown code: stay silent
            continue

        account_id, acc_lang = matched
        chat_title = chat.get("title") or chat.get("username") or chat.get("first_name") or None
        reply_to = msg.get("reply_to_message") or {}
        topic_created = reply_to.get("forum_topic_created") or {}
        created_topic_name = topic_created.get("name")

        sender_id_str = str(sender["id"]) if sender.get("id") is not None else None
        sender_username = _normalize_username(sender.get("username"))
        first_name = (sender.get("first_name") or "").strip()
        last_name = (sender.get("last_name") or "").strip()
        sender_name = f"{first_name} {last_name}".strip() or sender_username or sender_id_str or "Unknown"

        existing = await _find_topic(db, account_id, chat_id, thread_id)
        if created_topic_name:
            resolved_name = created_topic_name
        elif thread_id is None:
            resolved_name = "General"
        elif existing and existing.topic_name:
            resolved_name = existing.topic_name
        else:
            resolved_name = f"Topic #{thread_id}"

        now = datetime.now(timezone.utc)
        allowed = await _is_sender_allowed(db, sender_id_str, sender_username)

        if allowed:
            topic_key = (account_id, chat_id, thread_id)
            if existing:
                existing.chat_title = chat_title or existing.chat_title
                existing.topic_name = resolved_name
                existing.status = "active"
                existing.is_active = True
                existing.updated_at = now
                await db.flush()
            else:
                db.add(
                    TgTopic(
                        account_id=account_id,
                        chat_id=chat_id,
                        chat_title=chat_title,
                        thread_id=thread_id,
                        topic_name=resolved_name,
                        status="active",
                        is_active=True,
                        requested_by_tg_id=sender_id_str,
                        requested_by_username=sender_username,
                        requested_by_name=sender_name,
                        created_at=now,
                        updated_at=now,
                    )
                )
                # CRITICAL: AsyncSessionLocal has autoflush=False, so flush immediately
                # to prevent duplicate INSERTs when the same topic appears twice in one batch.
                await db.flush()
            if topic_key not in confirmed_topics:
                confirmed_topics.add(topic_key)
                connected += 1
                confirm_txt = "✅ Mavzu ulandi" if acc_lang == "uz" else "✅ Топик подключён"
                try:
                    await tg_client.send_message(token, chat_id, confirm_txt, message_thread_id=thread_id)
                except Exception as exc:
                    logger.warning(f"Failed sending confirmation to {chat_id}/{thread_id}: {exc}")
        else:
            # Unauthorized sender: store pending (cap 20) and stay silent
            if existing and existing.status == "active":
                continue
            if existing:
                existing.chat_title = chat_title or existing.chat_title
                existing.topic_name = resolved_name
                existing.requested_by_tg_id = sender_id_str
                existing.requested_by_username = sender_username
                existing.requested_by_name = sender_name
                existing.updated_at = now
            else:
                db.add(
                    TgTopic(
                        account_id=account_id,
                        chat_id=chat_id,
                        chat_title=chat_title,
                        thread_id=thread_id,
                        topic_name=resolved_name,
                        status="pending",
                        is_active=False,
                        requested_by_tg_id=sender_id_str,
                        requested_by_username=sender_username,
                        requested_by_name=sender_name,
                        created_at=now,
                        updated_at=now,
                    )
                )
            await db.flush()
            await _trim_pending_topics(db, account_id)
            pending_added += 1

    cfg.last_update_id = max_uid
    cfg.last_polled_at = datetime.now(timezone.utc)
    cfg.last_error = None
    await db.commit()
    return {
        "ok": True,
        "processed": len(updates),
        "connected": connected,
        "pendingAdded": pending_added,
    }


# =====================================================================
# Schedules CRUD & Effective Resolution
# =====================================================================

def _serialize_schedule(s: Optional[TgReportSchedule]) -> Optional[Dict[str, Any]]:
    if s is None:
        return None
    return {
        "id": s.id,
        "accountId": s.account_id,
        "amoUserId": s.amo_user_id,
        "topicId": s.topic_id,
        "sendTime": s.send_time,
        "daysOfWeek": list(s.days_of_week) if s.days_of_week is not None else None,
        "isEnabled": bool(s.is_enabled),
        "timezone": s.timezone or DEFAULT_TZ,
        "updatedAt": s.updated_at.isoformat() if s.updated_at else None,
    }


def resolve_effective_schedule(
    global_row: Optional[TgReportSchedule],
    mgr_row: Optional[TgReportSchedule],
) -> Dict[str, Any]:
    """
    Returns effective schedule dict for a manager:
    - Individual row with is_enabled == False -> paused/skipped.
    - Individual row with is_enabled == True -> coalesce (topic_id, send_time, days_of_week, timezone) with global.
    - No individual row -> active whenever global topic_id, send_time, and days_of_week are all configured.
    """
    g_topic = global_row.topic_id if global_row else None
    g_time = global_row.send_time if global_row else None
    g_days = list(global_row.days_of_week) if (global_row and global_row.days_of_week) else None
    g_tz = (global_row.timezone if global_row and global_row.timezone else DEFAULT_TZ)

    if mgr_row is not None:
        if not mgr_row.is_enabled:
            return {
                "isOverridden": True,
                "isActive": False,
                "paused": True,
                "topicId": mgr_row.topic_id if mgr_row.topic_id is not None else g_topic,
                "sendTime": mgr_row.send_time or g_time,
                "daysOfWeek": list(mgr_row.days_of_week) if mgr_row.days_of_week else (g_days or []),
                "timezone": mgr_row.timezone or g_tz,
            }
        eff_topic = mgr_row.topic_id if mgr_row.topic_id is not None else g_topic
        eff_time = mgr_row.send_time or g_time
        eff_days = list(mgr_row.days_of_week) if mgr_row.days_of_week else (g_days or [])
        eff_tz = mgr_row.timezone or g_tz
        active = bool(eff_topic and eff_time and eff_days)
        return {
            "isOverridden": True,
            "isActive": active,
            "paused": False,
            "topicId": eff_topic,
            "sendTime": eff_time,
            "daysOfWeek": eff_days,
            "timezone": eff_tz,
        }

    active = bool(g_topic and g_time and g_days)
    return {
        "isOverridden": False,
        "isActive": active,
        "paused": False,
        "topicId": g_topic,
        "sendTime": g_time,
        "daysOfWeek": g_days or [],
        "timezone": g_tz,
    }


async def get_schedules_overview(db: AsyncSession, account_id: int) -> Dict[str, Any]:
    sched_rows = (
        await db.execute(select(TgReportSchedule).where(TgReportSchedule.account_id == account_id))
    ).scalars().all()
    global_row = next((s for s in sched_rows if s.amo_user_id is None), None)
    mgr_map = {s.amo_user_id: s for s in sched_rows if s.amo_user_id is not None}

    topics = (
        await db.execute(
            select(TgTopic).where(TgTopic.account_id == account_id, TgTopic.status == "active")
        )
    ).scalars().all()
    topic_name_map = {t.id: t.topic_name for t in topics}

    managers = (
        await db.execute(
            select(AmoUser)
            .where(AmoUser.account_id == account_id, AmoUser.is_archived == False)
            .order_by(AmoUser.name.asc())
        )
    ).scalars().all()

    items: List[Dict[str, Any]] = []
    for m in managers:
        mr = mgr_map.get(m.id)
        eff = resolve_effective_schedule(global_row, mr)
        eff_tid = eff["topicId"]
        items.append(
            {
                "amoUserId": m.id,
                "managerName": m.name,
                "email": m.email,
                "override": _serialize_schedule(mr),
                "effective": {
                    **eff,
                    "topicName": topic_name_map.get(eff_tid) if eff_tid else None,
                },
            }
        )

    return {
        "global": _serialize_schedule(global_row) or {
            "id": None,
            "accountId": account_id,
            "amoUserId": None,
            "topicId": None,
            "sendTime": "20:00",
            "daysOfWeek": [1, 2, 3, 4, 5, 6],
            "isEnabled": True,
            "timezone": DEFAULT_TZ,
            "updatedAt": None,
        },
        "managers": items,
    }


async def upsert_global_schedule(
    db: AsyncSession, account_id: int, dto_dict: Dict[str, Any]
) -> Dict[str, Any]:
    row = (
        await db.execute(
            select(TgReportSchedule).where(
                TgReportSchedule.account_id == account_id,
                TgReportSchedule.amo_user_id.is_(None),
            )
        )
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if row is None:
        row = TgReportSchedule(
            account_id=account_id,
            amo_user_id=None,
            timezone=DEFAULT_TZ,
            is_enabled=True,
            days_of_week=[1, 2, 3, 4, 5, 6],
            send_time="20:00",
            created_at=now,
            updated_at=now,
        )
        db.add(row)

    if "topicId" in dto_dict:
        row.topic_id = dto_dict["topicId"]
    if "sendTime" in dto_dict and dto_dict["sendTime"] is not None:
        row.send_time = dto_dict["sendTime"]
    if "daysOfWeek" in dto_dict and dto_dict["daysOfWeek"] is not None:
        row.days_of_week = dto_dict["daysOfWeek"]
        flag_modified(row, "days_of_week")
    row.is_enabled = True
    if "timezone" in dto_dict and dto_dict["timezone"]:
        row.timezone = dto_dict["timezone"].strip()
    row.updated_at = now
    await db.commit()
    await db.refresh(row)
    return _serialize_schedule(row)  # type: ignore[return-value]


async def upsert_manager_schedule(
    db: AsyncSession, account_id: int, amo_user_id: int, dto_dict: Dict[str, Any]
) -> Dict[str, Any]:
    row = (
        await db.execute(
            select(TgReportSchedule).where(
                TgReportSchedule.account_id == account_id,
                TgReportSchedule.amo_user_id == amo_user_id,
            )
        )
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if row is None:
        row = TgReportSchedule(
            account_id=account_id,
            amo_user_id=amo_user_id,
            is_enabled=True,
            timezone=DEFAULT_TZ,
            created_at=now,
            updated_at=now,
        )
        db.add(row)

    if "topicId" in dto_dict:
        row.topic_id = dto_dict["topicId"]
    if "sendTime" in dto_dict:
        row.send_time = dto_dict["sendTime"]
    if "daysOfWeek" in dto_dict:
        row.days_of_week = dto_dict["daysOfWeek"]
        flag_modified(row, "days_of_week")
    if "isEnabled" in dto_dict and dto_dict["isEnabled"] is not None:
        row.is_enabled = bool(dto_dict["isEnabled"])
    if "timezone" in dto_dict and dto_dict["timezone"]:
        row.timezone = dto_dict["timezone"].strip()
    row.updated_at = now
    await db.commit()
    await db.refresh(row)
    return _serialize_schedule(row)  # type: ignore[return-value]


async def delete_manager_schedule(db: AsyncSession, account_id: int, amo_user_id: int) -> None:
    row = (
        await db.execute(
            select(TgReportSchedule).where(
                TgReportSchedule.account_id == account_id,
                TgReportSchedule.amo_user_id == amo_user_id,
            )
        )
    ).scalar_one_or_none()
    if row:
        await db.delete(row)
        await db.commit()


# =====================================================================
# Delivery Logs
# =====================================================================

async def list_delivery_logs(db: AsyncSession, account_id: int, limit: int = 100) -> List[Dict[str, Any]]:
    rows = (
        await db.execute(
            select(TgDeliveryLog)
            .where(TgDeliveryLog.account_id == account_id)
            .order_by(TgDeliveryLog.created_at.desc())
            .limit(max(1, min(300, limit)))
        )
    ).scalars().all()
    return [
        {
            "id": r.id,
            "accountId": r.account_id,
            "amoUserId": r.amo_user_id,
            "managerName": r.manager_name,
            "topicId": r.topic_id,
            "topicName": r.topic_name,
            "reportDate": r.report_date,
            "triggerSource": r.trigger_source,
            "status": r.status,
            "cardsCount": int(r.cards_count or 0),
            "errorMessage": r.error_message,
            "createdAt": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


async def _should_skip_auto_delivery(
    db: AsyncSession, account_id: int, amo_user_id: int, report_date: str
) -> bool:
    logs = (
        await db.execute(
            select(TgDeliveryLog.status, TgDeliveryLog.created_at).where(
                TgDeliveryLog.account_id == account_id,
                TgDeliveryLog.amo_user_id == amo_user_id,
                TgDeliveryLog.report_date == report_date,
                TgDeliveryLog.trigger_source == "auto",
            )
        )
    ).all()
    if not logs:
        return False
    if any(s == "sent" for s, _ in logs):
        return True
    failed_times = [dt for s, dt in logs if s == "failed" and dt is not None]
    if len(failed_times) >= MAX_AUTO_RETRIES:
        return True
    cooldown_cutoff = datetime.now(timezone.utc) - timedelta(minutes=RETRY_COOLDOWN_MINUTES)
    for ft in failed_times:
        ft_utc = ft if ft.tzinfo is not None else ft.replace(tzinfo=timezone.utc)
        if ft_utc >= cooldown_cutoff:
            return True
    return False


# =====================================================================
# Rendering & Sending Orchestration
# =====================================================================

def _format_speech_caption_line(speech_metrics: Any, lang: str) -> Optional[str]:
    """Formats a compact RU/UZ speech metrics caption line, skipping null values."""
    if not isinstance(speech_metrics, dict):
        return None
    sample_count = int(speech_metrics.get("sampleCount") or 0)
    if sample_count <= 0:
        return None

    is_uz = lang == "uz"
    parts: List[str] = []

    talk_mgr = speech_metrics.get("avgTalkRatioManager")
    talk_cli = speech_metrics.get("avgTalkRatioClient")
    if talk_mgr is not None and talk_cli is not None:
        m_pct = int(round(float(talk_mgr) * 100))
        c_pct = int(round(float(talk_cli) * 100))
        parts.append(f"M {m_pct}% / K {c_pct}%" if is_uz else f"М {m_pct}% / К {c_pct}%")
    elif talk_mgr is not None:
        m_pct = int(round(float(talk_mgr) * 100))
        parts.append(f"M {m_pct}%" if is_uz else f"М {m_pct}%")
    elif talk_cli is not None:
        c_pct = int(round(float(talk_cli) * 100))
        parts.append(f"K {c_pct}%" if is_uz else f"К {c_pct}%")

    silence = speech_metrics.get("avgSilenceRatio")
    if silence is not None:
        s_pct = int(round(float(silence) * 100))
        parts.append(f"sukut {s_pct}%" if is_uz else f"тишина {s_pct}%")

    overlaps = speech_metrics.get("avgOverlapCount")
    if overlaps is not None:
        ov_val = float(overlaps)
        parts.append(f"bo'lish {ov_val:.1f}" if is_uz else f"перебив. {ov_val:.1f}")

    if not parts:
        return None
    prefix = f"Nutq (n={sample_count}): " if is_uz else f"Речь (n={sample_count}): "
    return prefix + " · ".join(parts)


async def _send_cards_to_topic(
    token: str,
    topic: TgTopic,
    cards: List[Tuple[str, bytes, str]],
    caption: Optional[str],
) -> None:
    if len(cards) == 1:
        fname, data, mime = cards[0]
        await tg_client.send_photo(
            token,
            topic.chat_id,
            data,
            fname,
            mime_type=mime,
            caption=caption,
            message_thread_id=topic.thread_id,
        )
    else:
        await tg_client.send_media_group(
            token,
            topic.chat_id,
            cards,
            caption=caption,
            message_thread_id=topic.thread_id,
        )


async def send_manager_report_and_log(
    db: AsyncSession,
    *,
    token: str,
    account_id: int,
    account_name: str,
    tg_settings: Dict[str, Any],
    mgr_data: Dict[str, Any],
    qc_available: bool,
    anomaly_available: bool,
    topic: TgTopic,
    report_date: str,
    trigger_source: str = "test",
) -> Dict[str, Any]:
    lang = "uz" if tg_settings.get("language") == "uz" else "ru"
    period_label = format_period_label(report_date, lang)
    mgr_id = int(mgr_data["managerId"])
    mgr_name = mgr_data.get("managerName") or f"#{mgr_id}"

    try:
        cards = await asyncio.to_thread(
            build_manager_report_cards,
            mgr_data,
            settings=tg_settings,
            qc_available=qc_available,
            anomaly_available=anomaly_available,
            brand_name=account_name or "CRM Analytics",
            period_label=period_label,
        )
        if not cards:
            log_row = TgDeliveryLog(
                account_id=account_id,
                amo_user_id=mgr_id,
                manager_name=mgr_name,
                topic_id=topic.id,
                topic_name=topic.topic_name,
                report_date=report_date,
                trigger_source=trigger_source,
                status="skipped",
                cards_count=0,
                error_message="No enabled card sections",
            )
            db.add(log_row)
            await db.commit()
            return {"ok": False, "status": "skipped", "cardsCount": 0, "error": "Нет включённых секций для карточек"}

        caption = f"{mgr_name} · {period_label}"
        speech_line = _format_speech_caption_line((mgr_data.get("calls") or {}).get("speechMetrics"), lang)
        if speech_line:
            caption = f"{caption}\n{speech_line}"
        await _send_cards_to_topic(token, topic, cards, caption)
        log_row = TgDeliveryLog(
            account_id=account_id,
            amo_user_id=mgr_id,
            manager_name=mgr_name,
            topic_id=topic.id,
            topic_name=topic.topic_name,
            report_date=report_date,
            trigger_source=trigger_source,
            status="sent",
            cards_count=len(cards),
        )
        db.add(log_row)
        await db.commit()
        return {"ok": True, "status": "sent", "cardsCount": len(cards)}
    except Exception as exc:
        err_msg = str(exc)[:500]
        logger.warning(f"Telegram send failed acc={account_id} mgr={mgr_id}: {err_msg}")
        log_row = TgDeliveryLog(
            account_id=account_id,
            amo_user_id=mgr_id,
            manager_name=mgr_name,
            topic_id=topic.id,
            topic_name=topic.topic_name,
            report_date=report_date,
            trigger_source=trigger_source,
            status="failed",
            cards_count=0,
            error_message=err_msg,
        )
        db.add(log_row)
        await db.commit()
        return {"ok": False, "status": "failed", "cardsCount": 0, "error": err_msg}


async def send_test_report(
    db: AsyncSession,
    account_id: int,
    amo_user_id: int,
    topic_id: Optional[int] = None,
    report_date: Optional[str] = None,
) -> Dict[str, Any]:
    gcfg = await get_or_create_global_config(db)
    token = _safe_decrypt(gcfg.encrypted_token)
    if not token:
        raise HTTPException(status_code=400, detail="Глобальный Telegram-бот не настроен (нет токена)")

    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")
    tg_settings = default_tg_settings(acc.telegram_bots_settings)

    # Resolve effective schedule (target topic & timezone)
    sched_rows = (
        await db.execute(select(TgReportSchedule).where(TgReportSchedule.account_id == account_id))
    ).scalars().all()
    g_row = next((s for s in sched_rows if s.amo_user_id is None), None)
    m_row = next((s for s in sched_rows if s.amo_user_id == amo_user_id), None)
    eff = resolve_effective_schedule(g_row, m_row)

    target_topic_id = topic_id if topic_id is not None else eff.get("topicId")
    if not target_topic_id:
        raise HTTPException(status_code=400, detail="Не выбран топик для отправки")

    topic = (
        await db.execute(
            select(TgTopic).where(
                TgTopic.id == target_topic_id,
                TgTopic.account_id == account_id,
                TgTopic.status == "active",
            )
        )
    ).scalar_one_or_none()
    if not topic:
        raise HTTPException(status_code=404, detail="Активный топик не найден")

    tz_name = eff.get("timezone") or DEFAULT_TZ
    rdate = report_date or datetime.now(_safe_zoneinfo(tz_name)).strftime("%Y-%m-%d")
    d_from_utc, d_to_utc = get_day_bounds_utc(rdate, tz_name)

    report = await fetch_managers_report_data(
        db, account_id, d_from_utc, d_to_utc, manager_ids=[amo_user_id]
    )
    mgr_data = next((m for m in report["managers"] if m["managerId"] == amo_user_id), None)
    if not mgr_data:
        raise HTTPException(status_code=404, detail="Активный менеджер не найден")

    return await send_manager_report_and_log(
        db,
        token=token,
        account_id=account_id,
        account_name=report["accountName"] or acc.subdomain,
        tg_settings=tg_settings,
        mgr_data=mgr_data,
        qc_available=report["qcAvailable"],
        anomaly_available=report["anomalyAvailable"],
        topic=topic,
        report_date=rdate,
        trigger_source="test",
    )


async def process_due_schedules(db: AsyncSession) -> int:
    """
    Evaluates all enabled accounts' schedules against current time in schedule timezone (default Asia/Tashkent).
    Batches fetch_managers_report_data() once per account per tick when >= 1 manager is due.
    """
    gcfg = await get_or_create_global_config(db)
    if not gcfg.is_active or not gcfg.encrypted_token:
        return 0
    token = _safe_decrypt(gcfg.encrypted_token)
    if not token:
        return 0

    now_utc = datetime.now(timezone.utc)
    accounts = (await db.execute(select(Account))).scalars().all()
    sent_count = 0

    for acc in accounts:
        tg_enabled, _ = parse_module_settings(acc.telegram_bots_settings)
        if not tg_enabled:
            continue
        tg_settings = default_tg_settings(acc.telegram_bots_settings)

        sched_rows = (
            await db.execute(select(TgReportSchedule).where(TgReportSchedule.account_id == acc.id))
        ).scalars().all()
        if not sched_rows:
            continue
        global_row = next((s for s in sched_rows if s.amo_user_id is None), None)
        mgr_sched_map = {s.amo_user_id: s for s in sched_rows if s.amo_user_id is not None}

        managers = (
            await db.execute(
                select(AmoUser).where(AmoUser.account_id == acc.id, AmoUser.is_archived == False)
            )
        ).scalars().all()
        if not managers:
            continue

        topics = (
            await db.execute(
                select(TgTopic).where(
                    TgTopic.account_id == acc.id,
                    TgTopic.status == "active",
                    TgTopic.is_active == True,
                )
            )
        ).scalars().all()
        topic_map = {t.id: t for t in topics}
        if not topic_map:
            continue

        # Collect due managers grouped by report_date (in case overrides use different tz)
        due_by_date: Dict[Tuple[str, str], List[Tuple[AmoUser, TgTopic]]] = {}
        for m in managers:
            eff = resolve_effective_schedule(global_row, mgr_sched_map.get(m.id))
            if not eff["isActive"]:
                continue
            topic = topic_map.get(eff["topicId"])
            if not topic:
                continue
            tz_name = eff["timezone"] or DEFAULT_TZ
            now_local = now_utc.astimezone(_safe_zoneinfo(tz_name))
            iso_day = now_local.isoweekday()  # Mon=1..Sun=7
            if iso_day not in eff["daysOfWeek"]:
                continue
            send_time_str = eff["sendTime"]
            if not send_time_str or ":" not in send_time_str:
                continue
            try:
                hh, mm = (int(p) for p in send_time_str.split(":")[:2])
            except Exception:
                continue
            cur_minutes = now_local.hour * 60 + now_local.minute
            target_minutes = hh * 60 + mm
            # Trigger window: at or after scheduled time on the same day (idempotency prevents duplicates)
            if cur_minutes < target_minutes:
                continue
            rdate = now_local.strftime("%Y-%m-%d")
            if await _should_skip_auto_delivery(db, acc.id, m.id, rdate):
                continue
            due_by_date.setdefault((rdate, tz_name), []).append((m, topic))

        for (rdate, tz_name), due_items in due_by_date.items():
            d_from_utc, d_to_utc = get_day_bounds_utc(rdate, tz_name)
            report = await fetch_managers_report_data(db, acc.id, d_from_utc, d_to_utc)
            mgr_data_map = {m["managerId"]: m for m in report["managers"]}
            for m, topic in due_items:
                mdata = mgr_data_map.get(m.id)
                if not mdata:
                    continue
                res = await send_manager_report_and_log(
                    db,
                    token=token,
                    account_id=acc.id,
                    account_name=report["accountName"] or acc.subdomain,
                    tg_settings=tg_settings,
                    mgr_data=mdata,
                    qc_available=report["qcAvailable"],
                    anomaly_available=report["anomalyAvailable"],
                    topic=topic,
                    report_date=rdate,
                    trigger_source="auto",
                )
                if res.get("ok"):
                    sent_count += 1

    if sent_count > 0:
        logger.info("[TelegramBots] Auto-sent %d report(s)", sent_count)
    return sent_count


async def run_worker_tick() -> None:
    async with AsyncSessionLocal() as db:
        try:
            await poll_telegram_updates(db, force=False)
        except Exception as exc:
            logger.warning(f"TG getUpdates tick error: {exc}")
        try:
            await process_due_schedules(db)
        except Exception as exc:
            logger.warning(f"TG schedule tick error: {exc}")
