import asyncio
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx
from sqlalchemy import desc, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.ai_limiter import acquire_gemini_slot
from app.core.audio_fetch import validate_gemini_model_name
from app.core.database import AsyncSessionLocal
from app.core.openai_client import (
    DEFAULT_OPENAI_MODEL,
    normalize_ai_provider,
    normalize_openai_model,
    openai_chat_json,
    parse_json_object,
)
from app.core.security import decrypt_token
from app.models import (
    Account,
    AmoUser,
    CallPin,
    Lead,
    LeadTag,
    QcCallEvaluation,
    QcSettings,
    SemanticClusterSnapshot,
)

logger = logging.getLogger("SemanticClusters")

ALLOWED_SOURCE_TYPES: Tuple[str, ...] = (
    "qc_bottleneck",
    "call_pins_objections",
    "call_pins_request",
)
ALLOWED_PERIOD_DAYS: Tuple[int, ...] = (7, 30, 90)
ALLOWED_TREE_SCHEDULES: Tuple[str, ...] = ("manual", "1d", "7d", "30d")
_LEGACY_TREE_SCHEDULE_MAP: Dict[str, str] = {
    "daily": "1d",
    "weekly": "7d",
    "monthly": "30d",
}
DEFAULT_TREE_PERIOD_DAYS = 30
DEFAULT_TREE_SCHEDULE = "7d"
INCREMENTAL_MAX_EXISTING_PAIRS = 40
INCREMENTAL_MAX_DYNAMIC_PAIRS = 60
MAX_TOPIC_TITLE_LEN = 80
ALLOWED_DEAL_STATUSES: Tuple[str, ...] = ("open", "won", "lost")
ALL_TIME_LOOKBACK_DAYS = 3650
LOW_SAMPLE_THRESHOLD = 30
MAX_ITEMS_PER_BUILD = 2000
MAX_EXAMPLES_PER_SUB = 30
SINGLE_PASS_MAX_ITEMS = 250
PASS1_SAMPLE_SIZE = 250
PASS2_BATCH_SIZE = 200
MAX_ITEM_TEXT_FOR_LLM = 300
DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"

_GEMINI_TRANSIENT_STATUSES = {429, 500, 502, 503, 504}
_GEMINI_429_BACKOFF = (5.0, 15.0, 30.0, 60.0)
_EMPTY_PLACEHOLDERS = {
    "",
    "-",
    "—",
    "–",
    "null",
    "none",
    "n/a",
    "na",
    "нет",
    "нет данных",
    "не указано",
    "ma'lumot yo'q",
    "yo'q",
}
_OTHER_TITLE_HINTS = {"other", "прочее", "другое", "boshqalar", "boshqa"}
_SAFE_KEY_RE = re.compile(r"[^a-zA-Z0-9_]+")


class SemanticClusterError(ValueError):
    """Validation or precondition error mapped to HTTP 400 in routers."""


def normalize_source_type(raw: str) -> str:
    val = str(raw or "").strip().lower()
    if val not in ALLOWED_SOURCE_TYPES:
        raise SemanticClusterError(
            f"Unsupported sourceType '{raw}'. Allowed: {', '.join(ALLOWED_SOURCE_TYPES)}"
        )
    return val


def normalize_period_days(raw: Optional[int]) -> Optional[int]:
    if raw is None:
        return None
    try:
        days = int(raw)
    except (TypeError, ValueError) as e:
        raise SemanticClusterError("periodDays must be one of 7, 30, 90") from e
    if days not in ALLOWED_PERIOD_DAYS:
        raise SemanticClusterError("periodDays must be one of 7, 30, 90")
    return days


def _parse_iso_datetime(raw: Optional[str], *, is_end: bool = False) -> Optional[datetime]:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    try:
        if "T" in s:
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        else:
            time_part = "23:59:59.999999+00:00" if is_end else "00:00:00+00:00"
            dt = datetime.fromisoformat(f"{s}T{time_part}")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        return dt
    except Exception as e:
        raise SemanticClusterError(f"Invalid date format '{raw}'. Expected YYYY-MM-DD or ISO datetime.") from e


def _normalize_int_list(raw: Optional[List[int]]) -> List[int]:
    if not raw:
        return []
    result: set[int] = set()
    for item in raw:
        if isinstance(item, bool):
            continue
        try:
            val = int(item)
        except (TypeError, ValueError):
            continue
        if val > 0:
            result.add(val)
    return sorted(result)


def _normalize_deal_statuses(raw: Optional[str]) -> List[str]:
    if not raw:
        return []
    cleaned = str(raw).strip().lower()
    if not cleaned or cleaned == "all":
        return []
    statuses = sorted({s.strip() for s in cleaned.split(",") if s.strip() in ALLOWED_DEAL_STATUSES})
    return statuses


def _resolve_period_window(
    *,
    period_days: Optional[int],
    date_from: Optional[str],
    date_to: Optional[str],
    now_utc: datetime,
) -> Dict[str, Any]:
    parsed_from = _parse_iso_datetime(date_from, is_end=False)
    parsed_to = _parse_iso_datetime(date_to, is_end=True)

    if parsed_from is not None and parsed_to is not None and parsed_from > parsed_to:
        raise SemanticClusterError("dateFrom cannot be after dateTo")

    if parsed_from is not None or parsed_to is not None:
        store_to = parsed_to if parsed_to is not None else now_utc
        store_from = (
            parsed_from
            if parsed_from is not None
            else min(now_utc, store_to) - timedelta(days=ALL_TIME_LOOKBACK_DAYS)
        )
        span_days = max(1, (store_to.date() - store_from.date()).days + 1)
        return {
            "filterMode": "dates",
            "parsedFrom": parsed_from,
            "parsedTo": parsed_to,
            "storeFrom": store_from,
            "storeTo": store_to,
            "storePeriodDays": span_days,
        }

    norm_days = normalize_period_days(period_days)
    if norm_days is not None:
        store_from = now_utc - timedelta(days=norm_days)
        return {
            "filterMode": "period",
            "parsedFrom": store_from,
            "parsedTo": None,
            "storeFrom": store_from,
            "storeTo": now_utc,
            "storePeriodDays": norm_days,
        }

    return {
        "filterMode": "all",
        "parsedFrom": None,
        "parsedTo": None,
        "storeFrom": now_utc - timedelta(days=ALL_TIME_LOOKBACK_DAYS),
        "storeTo": now_utc,
        "storePeriodDays": 0,
    }


def normalize_lang(raw: Optional[str]) -> str:
    val = str(raw or "ru").strip().lower()
    return "uz" if val.startswith("uz") else "ru"


def _other_label(lang: str) -> str:
    return "Boshqalar" if lang == "uz" else "Прочее"


def _norm_title(title: str) -> str:
    return " ".join(str(title or "").strip().lower().split())


def _is_other_title(title: str) -> bool:
    return _norm_title(title) in _OTHER_TITLE_HINTS


def _sanitize_key(raw: Any, fallback: str) -> str:
    cleaned = _SAFE_KEY_RE.sub("_", str(raw or "").strip().lower()).strip("_")
    if not cleaned or cleaned == "other":
        return fallback
    return cleaned[:48]


def _clean_text_value(raw: Any) -> str:
    if raw is None:
        return ""
    if isinstance(raw, list):
        parts = [_clean_text_value(x) for x in raw]
        return "; ".join(p for p in parts if p)
    if isinstance(raw, dict):
        # Handle nested value wrappers gracefully if ever encountered
        for k in ("value", "text", "label"):
            if k in raw:
                return _clean_text_value(raw[k])
        return ""
    text = " ".join(str(raw).strip().split())
    if text.lower() in _EMPTY_PLACEHOLDERS:
        return ""
    return text


def _extract_field_from_pin_fields(fields: Any, target_key: str) -> str:
    target = target_key.lower()
    if isinstance(fields, dict):
        if target_key in fields:
            return _clean_text_value(fields.get(target_key))
        for k, v in fields.items():
            if str(k).strip().lower() == target:
                return _clean_text_value(v)
        return ""
    if isinstance(fields, list):
        for entry in fields:
            if not isinstance(entry, dict):
                continue
            ek = str(entry.get("key") or entry.get("name") or "").strip().lower()
            if ek == target:
                return _clean_text_value(entry.get("value"))
    return ""


def _extract_pin_text(pin_data: Any, source_type: str) -> str:
    if not isinstance(pin_data, dict):
        return ""
    fields = pin_data.get("fields", {})
    if source_type == "call_pins_objections":
        text = _extract_field_from_pin_fields(fields, "objections")
        if not text:
            text = _extract_field_from_pin_fields(fields, "skip_reason")
        if not text:
            text = _clean_text_value(pin_data.get("skip_reason"))
        return text
    if source_type == "call_pins_request":
        return _extract_field_from_pin_fields(fields, "request")
    return ""


def _source_topic_description(source_type: str, lang: str) -> str:
    if source_type == "qc_bottleneck":
        return (
            "sotuv qo'ng'iroqlaridagi asosiy muammolar / zaif joylar (bottleneck)"
            if lang == "uz"
            else "главные узкие места и ошибки менеджеров в звонках (bottleneck)"
        )
    if source_type == "call_pins_objections":
        return (
            "mijozlarning e'tirozlari va rad etish sabablari"
            if lang == "uz"
            else "возражения клиентов и причины отказа"
        )
    return (
        "mijozlarning so'rovlari va ehtiyojlari"
        if lang == "uz"
        else "запросы и потребности клиентов"
    )


def normalize_tree_schedule(raw: Optional[str]) -> Optional[str]:
    if raw is None:
        return None
    val = str(raw).strip().lower()
    if val in _LEGACY_TREE_SCHEDULE_MAP:
        return _LEGACY_TREE_SCHEDULE_MAP[val]
    if val in ALLOWED_TREE_SCHEDULES:
        return val
    return None


def parse_qc_tree_settings(qc: Optional[QcSettings]) -> Dict[str, Any]:
    raw = qc.tree_settings if (qc and isinstance(qc.tree_settings, dict)) else {}
    is_enabled = bool(raw.get("is_enabled", False))
    ai_provider = normalize_ai_provider(raw.get("ai_provider"))
    ai_model = str(raw.get("ai_model") or "").strip() or None

    raw_period = raw.get("period_days", DEFAULT_TREE_PERIOD_DAYS)
    try:
        period_days = int(raw_period) if not isinstance(raw_period, bool) else DEFAULT_TREE_PERIOD_DAYS
    except (TypeError, ValueError):
        period_days = DEFAULT_TREE_PERIOD_DAYS
    if period_days not in ALLOWED_PERIOD_DAYS:
        period_days = DEFAULT_TREE_PERIOD_DAYS

    schedule = normalize_tree_schedule(raw.get("schedule")) or DEFAULT_TREE_SCHEDULE
    language = normalize_lang(raw.get("language"))
    last_run_at = str(raw.get("last_run_at") or "").strip() or None

    return {
        "is_enabled": is_enabled,
        "ai_provider": ai_provider,
        "ai_model": ai_model,
        "period_days": period_days,
        "schedule": schedule,
        "language": language,
        "last_run_at": last_run_at,
    }


async def _resolve_account_and_ai_config(
    db: AsyncSession,
    *,
    account_id: int,
    source_type: str,
    requested_provider: Optional[str] = None,
) -> Dict[str, Any]:
    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise SemanticClusterError("Аккаунт не найден")

    qc: Optional[QcSettings] = None
    tree_cfg: Optional[Dict[str, Any]] = None
    if source_type == "qc_bottleneck":
        qc = (
            await db.execute(select(QcSettings).where(QcSettings.account_id == account_id))
        ).scalar_one_or_none()
        tree_cfg = parse_qc_tree_settings(qc)
        mod_provider = tree_cfg["ai_provider"]
        mod_model = tree_cfg["ai_model"] or ""
        qc_fallback_provider = normalize_ai_provider(qc.ai_provider if qc else None)
        qc_fallback_model = str(qc.ai_model or "").strip() if qc else ""
        tree_enabled = bool(tree_cfg["is_enabled"])
    else:
        cp_cfg = acc.call_pins_settings if isinstance(acc.call_pins_settings, dict) else {}
        mod_provider = normalize_ai_provider(cp_cfg.get("ai_provider"))
        mod_model = str(cp_cfg.get("ai_model") or "").strip()
        qc_fallback_provider = mod_provider
        qc_fallback_model = ""
        tree_enabled = True

    has_openai_key = bool((acc.openai_encrypted_token or "").strip())
    has_gemini_key = bool((acc.ai_encrypted_token or "").strip())

    if mod_provider == "openai" and has_openai_key:
        recommended_provider = "openai"
    elif mod_provider == "gemini" and has_gemini_key:
        recommended_provider = "gemini"
    elif has_gemini_key:
        recommended_provider = "gemini"
    elif has_openai_key:
        recommended_provider = "openai"
    else:
        recommended_provider = "gemini"

    req_clean = str(requested_provider or "").strip().lower()
    if req_clean:
        if req_clean not in ("openai", "gemini"):
            raise SemanticClusterError("provider must be 'openai' or 'gemini'")
        provider = req_clean
    else:
        provider = recommended_provider

    if provider == "openai":
        if source_type == "qc_bottleneck":
            if mod_provider == "openai" and mod_model:
                raw_model = mod_model
            elif qc_fallback_provider == "openai" and qc_fallback_model:
                raw_model = qc_fallback_model
            else:
                raw_model = DEFAULT_OPENAI_MODEL
        else:
            raw_model = mod_model if (mod_provider == "openai" and mod_model) else DEFAULT_OPENAI_MODEL
        ai_model = normalize_openai_model(raw_model, default=DEFAULT_OPENAI_MODEL)
    else:
        if source_type == "qc_bottleneck":
            if mod_provider == "gemini" and mod_model:
                raw_model = mod_model
            elif qc_fallback_provider == "gemini" and qc_fallback_model:
                raw_model = qc_fallback_model
            else:
                raw_model = str(acc.ai_model or "").strip()
        else:
            raw_model = (
                mod_model
                if (mod_provider == "gemini" and mod_model)
                else str(acc.ai_model or "").strip()
            )
        ai_model = validate_gemini_model_name(raw_model, default=DEFAULT_GEMINI_MODEL)

    return {
        "account": acc,
        "qc": qc,
        "hasOpenaiKey": has_openai_key,
        "hasGeminiKey": has_gemini_key,
        "recommendedProvider": recommended_provider,
        "provider": provider,
        "aiModel": ai_model,
        "treeEnabled": tree_enabled,
        "treeLanguage": tree_cfg["language"] if tree_cfg else "ru",
        "lastRunAt": tree_cfg["last_run_at"] if tree_cfg else None,
    }


def _resolve_and_decrypt_api_key(cfg: Dict[str, Any]) -> str:
    chosen_provider: str = cfg["provider"]
    acc: Account = cfg["account"]
    try:
        if chosen_provider == "openai":
            if not cfg["hasOpenaiKey"]:
                raise SemanticClusterError("OpenAI API ключ не настроен для этого аккаунта")
            api_key = decrypt_token(acc.openai_encrypted_token)
        else:
            if not cfg["hasGeminiKey"]:
                raise SemanticClusterError("Gemini API ключ не настроен для этого аккаунта")
            api_key = decrypt_token(acc.ai_encrypted_token)
    except SemanticClusterError:
        raise
    except Exception as e:
        raise SemanticClusterError(
            f"Не удалось расшифровать API ключ для провайдера '{chosen_provider}': {e}"
        ) from e

    if not api_key or not api_key.strip():
        raise SemanticClusterError(
            f"Не удалось расшифровать API ключ для провайдера '{chosen_provider}'"
        )
    return api_key


def _build_qc_filter_conditions(
    *,
    account_id: int,
    date_from: Optional[datetime],
    date_to: Optional[datetime],
    pipeline_id: Optional[int],
    manager_ids: List[int],
    deal_statuses: List[str],
    tag_ids: List[int],
) -> List[Any]:
    conds: List[Any] = [
        QcCallEvaluation.account_id == account_id,
        QcCallEvaluation.status == "completed",
        QcCallEvaluation.bottleneck.is_not(None),
        func.btrim(QcCallEvaluation.bottleneck) != "",
    ]
    if date_from is not None:
        conds.append(QcCallEvaluation.call_date >= date_from)
    if date_to is not None:
        conds.append(QcCallEvaluation.call_date <= date_to)
    if pipeline_id is not None:
        conds.append(or_(QcCallEvaluation.pipeline_id == pipeline_id, Lead.pipeline_id == pipeline_id))
    if manager_ids:
        conds.append(QcCallEvaluation.amo_user_id.in_(manager_ids))
    if deal_statuses:
        conds.append(Lead.status.in_(deal_statuses))
    if tag_ids:
        conds.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(tag_ids))))
    return conds


def _build_call_pin_filter_conditions(
    *,
    account_id: int,
    date_from: Optional[datetime],
    date_to: Optional[datetime],
    pipeline_id: Optional[int],
    manager_ids: List[int],
    deal_statuses: List[str],
    tag_ids: List[int],
) -> List[Any]:
    pin_dt = func.coalesce(QcCallEvaluation.call_date, CallPin.created_at)
    conds: List[Any] = [
        CallPin.account_id == account_id,
        CallPin.status == "completed",
        CallPin.pin_data.is_not(None),
    ]
    if date_from is not None:
        conds.append(pin_dt >= date_from)
    if date_to is not None:
        conds.append(pin_dt <= date_to)
    if pipeline_id is not None:
        conds.append(or_(QcCallEvaluation.pipeline_id == pipeline_id, Lead.pipeline_id == pipeline_id))
    if manager_ids:
        conds.append(func.coalesce(QcCallEvaluation.amo_user_id, Lead.responsible_user_id).in_(manager_ids))
    if deal_statuses:
        conds.append(Lead.status.in_(deal_statuses))
    if tag_ids:
        conds.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(tag_ids))))
    return conds


async def _fetch_qc_bottleneck_items(
    db: AsyncSession,
    *,
    account_id: int,
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    pipeline_id: Optional[int] = None,
    manager_ids: Optional[List[int]] = None,
    deal_statuses: Optional[List[str]] = None,
    tag_ids: Optional[List[int]] = None,
    limit: int = MAX_ITEMS_PER_BUILD,
) -> List[Dict[str, Any]]:
    conds = _build_qc_filter_conditions(
        account_id=account_id,
        date_from=date_from,
        date_to=date_to,
        pipeline_id=pipeline_id,
        manager_ids=manager_ids or [],
        deal_statuses=deal_statuses or [],
        tag_ids=tag_ids or [],
    )
    stmt = (
        select(QcCallEvaluation, AmoUser.name.label("manager_name"))
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(AmoUser, QcCallEvaluation.amo_user_id == AmoUser.id)
        .where(*conds)
        .order_by(desc(QcCallEvaluation.call_date), desc(QcCallEvaluation.id))
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()
    items: List[Dict[str, Any]] = []
    for ev, manager_name in rows:
        txt = (ev.bottleneck or "").strip()
        if not txt:
            continue
        items.append(
            {
                "itemId": int(ev.id),
                "callId": int(ev.id),
                "leadId": int(ev.lead_id) if ev.lead_id is not None else None,
                "managerName": str(manager_name).strip() if manager_name else None,
                "callDate": ev.call_date.isoformat() if ev.call_date else None,
                "text": txt,
                "score": int(ev.overall_score) if ev.overall_score is not None else None,
            }
        )
    return items


async def _fetch_call_pin_items(
    db: AsyncSession,
    *,
    account_id: int,
    source_type: str,
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    pipeline_id: Optional[int] = None,
    manager_ids: Optional[List[int]] = None,
    deal_statuses: Optional[List[str]] = None,
    tag_ids: Optional[List[int]] = None,
    limit: int = MAX_ITEMS_PER_BUILD,
) -> List[Dict[str, Any]]:
    conds = _build_call_pin_filter_conditions(
        account_id=account_id,
        date_from=date_from,
        date_to=date_to,
        pipeline_id=pipeline_id,
        manager_ids=manager_ids or [],
        deal_statuses=deal_statuses or [],
        tag_ids=tag_ids or [],
    )
    pin_dt = func.coalesce(QcCallEvaluation.call_date, CallPin.created_at)
    stmt = (
        select(
            CallPin,
            AmoUser.name.label("manager_name"),
            pin_dt.label("effective_date"),
        )
        .outerjoin(QcCallEvaluation, CallPin.call_id == QcCallEvaluation.id)
        .outerjoin(Lead, CallPin.lead_id == Lead.id)
        .outerjoin(
            AmoUser,
            AmoUser.id == func.coalesce(QcCallEvaluation.amo_user_id, Lead.responsible_user_id),
        )
        .where(*conds)
        .order_by(desc(pin_dt), desc(CallPin.id))
        .limit(limit * 4)
    )
    rows = (await db.execute(stmt)).all()
    items: List[Dict[str, Any]] = []
    for pin, manager_name, effective_date in rows:
        txt = _extract_pin_text(pin.pin_data, source_type)
        if not txt:
            continue
        items.append(
            {
                "itemId": int(pin.id),
                "callId": int(pin.call_id) if pin.call_id is not None else None,
                "leadId": int(pin.lead_id) if pin.lead_id is not None else None,
                "managerName": str(manager_name).strip() if manager_name else None,
                "callDate": effective_date.isoformat() if effective_date else None,
                "text": txt,
                "score": None,
            }
        )
        if len(items) >= limit:
            break
    return items


async def _fetch_items(
    db: AsyncSession,
    *,
    account_id: int,
    source_type: str,
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    pipeline_id: Optional[int] = None,
    manager_ids: Optional[List[int]] = None,
    deal_statuses: Optional[List[str]] = None,
    tag_ids: Optional[List[int]] = None,
    limit: int = MAX_ITEMS_PER_BUILD,
) -> List[Dict[str, Any]]:
    if source_type == "qc_bottleneck":
        return await _fetch_qc_bottleneck_items(
            db,
            account_id=account_id,
            date_from=date_from,
            date_to=date_to,
            pipeline_id=pipeline_id,
            manager_ids=manager_ids,
            deal_statuses=deal_statuses,
            tag_ids=tag_ids,
            limit=limit,
        )
    return await _fetch_call_pin_items(
        db,
        account_id=account_id,
        source_type=source_type,
        date_from=date_from,
        date_to=date_to,
        pipeline_id=pipeline_id,
        manager_ids=manager_ids,
        deal_statuses=deal_statuses,
        tag_ids=tag_ids,
        limit=limit,
    )


async def _count_current_samples(
    db: AsyncSession,
    *,
    account_id: int,
    source_type: str,
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    pipeline_id: Optional[int] = None,
    manager_ids: Optional[List[int]] = None,
    deal_statuses: Optional[List[str]] = None,
    tag_ids: Optional[List[int]] = None,
) -> int:
    if source_type == "qc_bottleneck":
        conds = _build_qc_filter_conditions(
            account_id=account_id,
            date_from=date_from,
            date_to=date_to,
            pipeline_id=pipeline_id,
            manager_ids=manager_ids or [],
            deal_statuses=deal_statuses or [],
            tag_ids=tag_ids or [],
        )
        stmt = (
            select(func.count(QcCallEvaluation.id))
            .select_from(QcCallEvaluation)
            .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
            .where(*conds)
        )
        cnt = int((await db.execute(stmt)).scalar() or 0)
        return min(cnt, MAX_ITEMS_PER_BUILD)

    conds = _build_call_pin_filter_conditions(
        account_id=account_id,
        date_from=date_from,
        date_to=date_to,
        pipeline_id=pipeline_id,
        manager_ids=manager_ids or [],
        deal_statuses=deal_statuses or [],
        tag_ids=tag_ids or [],
    )
    pin_dt = func.coalesce(QcCallEvaluation.call_date, CallPin.created_at)
    stmt = (
        select(CallPin.pin_data)
        .select_from(CallPin)
        .outerjoin(QcCallEvaluation, CallPin.call_id == QcCallEvaluation.id)
        .outerjoin(Lead, CallPin.lead_id == Lead.id)
        .where(*conds)
        .order_by(desc(pin_dt), desc(CallPin.id))
        .limit(MAX_ITEMS_PER_BUILD * 4)
    )
    rows = (await db.execute(stmt)).scalars().all()
    count = 0
    for pin_data in rows:
        if _extract_pin_text(pin_data, source_type):
            count += 1
            if count >= MAX_ITEMS_PER_BUILD:
                break
    return count


async def _get_latest_snapshot(
    db: AsyncSession,
    *,
    account_id: int,
    source_type: str,
    window: Dict[str, Any],
) -> Optional[SemanticClusterSnapshot]:
    conds: List[Any] = [
        SemanticClusterSnapshot.account_id == account_id,
        SemanticClusterSnapshot.source_type == source_type,
    ]
    if window["filterMode"] == "dates":
        if window["parsedFrom"] is not None:
            conds.append(SemanticClusterSnapshot.period_from == window["parsedFrom"])
        if window["parsedTo"] is not None:
            conds.append(SemanticClusterSnapshot.period_to == window["parsedTo"])
    elif window["filterMode"] == "period":
        conds.append(SemanticClusterSnapshot.period_days == window["storePeriodDays"])

    stmt = (
        select(SemanticClusterSnapshot)
        .where(*conds)
        .order_by(desc(SemanticClusterSnapshot.created_at), desc(SemanticClusterSnapshot.id))
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


def _serialize_snapshot(snap: Optional[SemanticClusterSnapshot]) -> Optional[Dict[str, Any]]:
    if not snap:
        return None
    tree = snap.tree_json if isinstance(snap.tree_json, dict) else {}
    return {
        "id": int(snap.id),
        "accountId": int(snap.account_id),
        "sourceType": snap.source_type,
        "periodDays": int(snap.period_days),
        "periodFrom": snap.period_from.isoformat() if snap.period_from else None,
        "periodTo": snap.period_to.isoformat() if snap.period_to else None,
        "provider": snap.provider,
        "aiModel": snap.ai_model,
        "sampleCount": int(snap.sample_count or 0),
        "lowSampleWarning": int(snap.sample_count or 0) < LOW_SAMPLE_THRESHOLD,
        "lang": tree.get("lang", "ru"),
        "categories": tree.get("categories") or [],
        "createdAt": snap.created_at.isoformat() if snap.created_at else None,
    }


def _extract_gemini_text(data: Dict[str, Any]) -> str:
    candidates = data.get("candidates") or []
    if not candidates:
        raise RuntimeError(
            f"Gemini returned no candidates (promptFeedback={data.get('promptFeedback')})"
        )
    parts = (candidates[0].get("content") or {}).get("parts") or []
    chunks = [
        p["text"]
        for p in parts
        if not p.get("thought") and isinstance(p.get("text"), str) and p["text"].strip()
    ]
    raw_text = "\n".join(chunks).strip()
    if not raw_text:
        finish_reason = candidates[0].get("finishReason")
        raise RuntimeError(f"Gemini returned empty text (finishReason={finish_reason})")
    return raw_text


def _parse_retry_after_seconds(resp: httpx.Response) -> Optional[float]:
    raw = resp.headers.get("retry-after")
    if not raw:
        return None
    try:
        val = float(raw.strip())
        return min(max(val, 1.0), 60.0)
    except (ValueError, TypeError):
        return None


async def _gemini_chat_json(
    *,
    api_key: str,
    model_name: str,
    system_prompt: str,
    user_text: str,
    max_retries: int = 5,
    timeout_sec: float = 90.0,
) -> Dict[str, Any]:
    clean_model = validate_gemini_model_name(model_name, default=DEFAULT_GEMINI_MODEL)
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
    }

    generation_config: Dict[str, Any] = {
        "temperature": 0.1,
        "responseMimeType": "application/json",
    }
    if clean_model.startswith(("gemini-3.8-", "gemini-4-")):
        generation_config["thinkingConfig"] = {"thinkingLevel": "low"}

    payload: Dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_text}]}],
        "generationConfig": generation_config,
    }

    last_err = ""
    async with httpx.AsyncClient(timeout=timeout_sec) as client:
        for attempt in range(max_retries):
            await acquire_gemini_slot()
            try:
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code == 200:
                    raw_text = _extract_gemini_text(resp.json())
                    return parse_json_object(raw_text)

                last_err = f"Gemini HTTP {resp.status_code}: {resp.text[:400]}"
                if resp.status_code in _GEMINI_TRANSIENT_STATUSES and attempt < max_retries - 1:
                    if resp.status_code == 429:
                        scheduled = _GEMINI_429_BACKOFF[min(attempt, len(_GEMINI_429_BACKOFF) - 1)]
                        retry_after = _parse_retry_after_seconds(resp)
                        delay = (
                            min(max(retry_after, scheduled), 60.0)
                            if retry_after is not None
                            else scheduled
                        )
                        logger.warning(
                            "Semantic tree Gemini 429, sleeping %.1fs (attempt %d/%d)",
                            delay,
                            attempt + 1,
                            max_retries,
                        )
                    else:
                        delay = 2.0 * (attempt + 1)
                    await asyncio.sleep(delay)
                    continue
                raise RuntimeError(last_err)
            except RuntimeError:
                raise
            except (httpx.TimeoutException, httpx.TransportError) as e:
                last_err = f"Gemini request error: {e}"
                if attempt < max_retries - 1:
                    await asyncio.sleep(2.0 * (attempt + 1))
                    continue
                raise RuntimeError(last_err) from e
            except Exception as e:
                last_err = str(e)
                if attempt < max_retries - 1:
                    await asyncio.sleep(2.0 * (attempt + 1))
                    continue
                raise RuntimeError(f"Gemini request failed: {last_err}") from e

    raise RuntimeError(last_err or "Gemini request exhausted retries")


async def _call_llm_json(
    *,
    provider: str,
    api_key: str,
    model_name: str,
    system_prompt: str,
    user_text: str,
) -> Dict[str, Any]:
    if provider == "openai":
        return await openai_chat_json(
            api_key=api_key,
            model_name=model_name,
            system_prompt=system_prompt,
            user_text=user_text,
            temperature=0.1,
            reasoning_effort="low",
            max_completion_tokens=8192,
            timeout_sec=120.0,
        )
    return await _gemini_chat_json(
        api_key=api_key,
        model_name=model_name,
        system_prompt=system_prompt,
        user_text=user_text,
        timeout_sec=120.0,
    )


def _format_prev_titles_hint(prev_tree: Optional[Dict[str, Any]]) -> str:
    if not isinstance(prev_tree, dict):
        return ""
    prev_cats = prev_tree.get("categories") or []
    lines: List[str] = []
    for cat in prev_cats:
        if not isinstance(cat, dict) or cat.get("isOther"):
            continue
        title = str(cat.get("title") or "").strip()
        if not title:
            continue
        subs = [
            str(s.get("title") or "").strip()
            for s in (cat.get("subcategories") or [])
            if isinstance(s, dict) and not s.get("isOther") and str(s.get("title") or "").strip()
        ]
        if subs:
            lines.append(f"- {title}: {', '.join(subs)}")
        else:
            lines.append(f"- {title}")
    if not lines:
        return ""
    return (
        "\nPREVIOUS SNAPSHOT TAXONOMY (soft naming hint — reuse exact matching titles when the theme is the same so trends stay comparable, but freely add/remove/rename if the data genuinely changed):\n"
        + "\n".join(lines)
        + "\n"
    )


def _format_items_for_prompt(items: List[Dict[str, Any]]) -> str:
    payload = [
        {"id": it["itemId"], "text": str(it["text"])[:MAX_ITEM_TEXT_FOR_LLM]}
        for it in items
    ]
    return json.dumps(payload, ensure_ascii=False)


def _sample_evenly(items: List[Dict[str, Any]], max_n: int = PASS1_SAMPLE_SIZE) -> List[Dict[str, Any]]:
    n = len(items)
    if n <= max_n:
        return list(items)
    step = n / max_n
    indices = []
    seen = set()
    for i in range(max_n):
        idx = min(n - 1, int(i * step))
        if idx not in seen:
            seen.add(idx)
            indices.append(idx)
    return [items[i] for i in indices]


def _lang_instruction(lang: str) -> str:
    if lang == "uz":
        return (
            "Write ALL category and subcategory titles strictly in Uzbek Latin alphabet "
            "(O'zbek tili lotin alifbosida). Do NOT use Cyrillic."
        )
    return "Write ALL category and subcategory titles strictly in Russian."


def _coerce_item_id(raw: Any) -> Optional[int]:
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw
    try:
        s = str(raw).strip()
        if s.isdigit():
            return int(s)
    except Exception:
        return None
    return None


def _finalize_tree(
    *,
    buckets: List[Dict[str, Any]],
    other_items: List[Dict[str, Any]],
    total_count: int,
    lang: str,
    prev_tree: Optional[Dict[str, Any]],
    assignments_out: Optional[Dict[int, Tuple[str, str]]] = None,
) -> Dict[str, Any]:
    prev_cats_map: Dict[str, Dict[str, Any]] = {}
    if isinstance(prev_tree, dict):
        for pc in prev_tree.get("categories") or []:
            if isinstance(pc, dict) and pc.get("title"):
                prev_cats_map[_norm_title(pc["title"])] = pc

    other_title = _other_label(lang)
    categories_out: List[Dict[str, Any]] = []

    for cat in buckets:
        cat_title = str(cat["title"]).strip()
        prev_cat = prev_cats_map.get(_norm_title(cat_title))
        prev_subs_map: Dict[str, Dict[str, Any]] = {}
        if prev_cat:
            for ps in prev_cat.get("subcategories") or []:
                if isinstance(ps, dict) and ps.get("title"):
                    prev_subs_map[_norm_title(ps["title"])] = ps

        subs_out: List[Dict[str, Any]] = []
        cat_total = 0
        for sub in cat["subcategories"]:
            sub_items: List[Dict[str, Any]] = sub["items"]
            if not sub_items:
                continue
            sub_count = len(sub_items)
            sub_pct = round(sub_count * 100.0 / total_count, 1) if total_count > 0 else 0.0
            sub_title = str(sub["title"]).strip()
            if assignments_out is not None:
                for it in sub_items:
                    assignments_out[int(it["itemId"])] = (cat_title, sub_title)
            prev_sub = prev_subs_map.get(_norm_title(sub_title))
            sub_delta = (
                round(sub_pct - float(prev_sub.get("percent", 0.0)), 1)
                if prev_sub is not None
                else None
            )
            cat_total += sub_count
            subs_out.append(
                {
                    "key": sub["key"],
                    "title": sub_title,
                    "count": sub_count,
                    "percent": sub_pct,
                    "deltaPercent": sub_delta,
                    "isOther": False,
                    "examples": sub_items[:MAX_EXAMPLES_PER_SUB],
                }
            )

        if not subs_out:
            continue
        subs_out.sort(key=lambda s: (bool(s["isOther"]), -s["count"], s["title"].lower()))
        cat_pct = round(cat_total * 100.0 / total_count, 1) if total_count > 0 else 0.0
        cat_delta = (
            round(cat_pct - float(prev_cat.get("percent", 0.0)), 1)
            if prev_cat is not None
            else None
        )
        categories_out.append(
            {
                "key": cat["key"],
                "title": cat_title,
                "count": cat_total,
                "percent": cat_pct,
                "deltaPercent": cat_delta,
                "isOther": False,
                "subcategories": subs_out,
            }
        )

    if other_items:
        if assignments_out is not None:
            for it in other_items:
                assignments_out[int(it["itemId"])] = (other_title, other_title)
        other_count = len(other_items)
        other_pct = round(other_count * 100.0 / total_count, 1) if total_count > 0 else 0.0
        prev_other = prev_cats_map.get(_norm_title(other_title))
        other_delta = (
            round(other_pct - float(prev_other.get("percent", 0.0)), 1)
            if prev_other is not None
            else None
        )
        categories_out.append(
            {
                "key": "other",
                "title": other_title,
                "count": other_count,
                "percent": other_pct,
                "deltaPercent": other_delta,
                "isOther": True,
                "subcategories": [
                    {
                        "key": "other",
                        "title": other_title,
                        "count": other_count,
                        "percent": other_pct,
                        "deltaPercent": other_delta,
                        "isOther": True,
                        "examples": other_items[:MAX_EXAMPLES_PER_SUB],
                    }
                ],
            }
        )

    categories_out.sort(key=lambda c: (bool(c["isOther"]), -c["count"], c["title"].lower()))
    return {"lang": lang, "categories": categories_out}


async def _run_single_pass(
    *,
    items: List[Dict[str, Any]],
    source_type: str,
    lang: str,
    prev_tree: Optional[Dict[str, Any]],
    provider: str,
    api_key: str,
    ai_model: str,
    assignments_out: Optional[Dict[int, Tuple[str, str]]] = None,
) -> Dict[str, Any]:
    topic = _source_topic_description(source_type, lang)
    prev_hint = _format_prev_titles_hint(prev_tree)
    cat_range = "2-5" if len(items) < 15 else "5-8"

    system_prompt = f"""You are a senior sales analytics taxonomist.
Cluster the given short items ({topic}) into a clean two-level semantic tree.

RULES:
- {_lang_instruction(lang)}
- Create {cat_range} clear, mutually distinct Level-1 categories, each with 2-4 concise Level-2 subcategories (fewer subcategories only if a theme has very few items).
- Titles must be short, actionable, business-clear (2-6 words).
- Assign EVERY item id to EXACTLY ONE subcategory. Do NOT invent ids and do NOT duplicate ids.
- Items that genuinely do not fit any main theme may be omitted or placed under a category titled "{_other_label(lang)}".
{prev_hint}
Return STRICT JSON ONLY with this schema:
{{
  "categories": [
    {{
      "title": "Level-1 category title",
      "subcategories": [
        {{
          "title": "Level-2 subcategory title",
          "item_ids": [1, 2, 3]
        }}
      ]
    }}
  ]
}}"""

    user_text = f"Items ({len(items)} total):\n{_format_items_for_prompt(items)}"
    result = await _call_llm_json(
        provider=provider,
        api_key=api_key,
        model_name=ai_model,
        system_prompt=system_prompt,
        user_text=user_text,
    )

    valid_by_id = {it["itemId"]: it for it in items}
    seen_ids: set[int] = set()
    other_items: List[Dict[str, Any]] = []
    buckets: List[Dict[str, Any]] = []

    raw_cats = result.get("categories") if isinstance(result, dict) else []
    if not isinstance(raw_cats, list):
        raw_cats = []

    for c_idx, raw_cat in enumerate(raw_cats, start=1):
        if not isinstance(raw_cat, dict):
            continue
        c_title = str(raw_cat.get("title") or "").strip()
        raw_subs = raw_cat.get("subcategories") or []
        if not isinstance(raw_subs, list):
            raw_subs = []

        if not c_title or _is_other_title(c_title):
            for raw_sub in raw_subs:
                if not isinstance(raw_sub, dict):
                    continue
                for rid in raw_sub.get("item_ids") or []:
                    iid = _coerce_item_id(rid)
                    if iid is not None and iid in valid_by_id and iid not in seen_ids:
                        seen_ids.add(iid)
                        other_items.append(valid_by_id[iid])
            continue

        cat_key = f"c{c_idx}"
        sub_buckets: List[Dict[str, Any]] = []
        for s_idx, raw_sub in enumerate(raw_subs, start=1):
            if not isinstance(raw_sub, dict):
                continue
            s_title = str(raw_sub.get("title") or "").strip()
            assigned: List[Dict[str, Any]] = []
            for rid in raw_sub.get("item_ids") or []:
                iid = _coerce_item_id(rid)
                if iid is None or iid not in valid_by_id or iid in seen_ids:
                    continue
                seen_ids.add(iid)
                assigned.append(valid_by_id[iid])
            if not assigned:
                continue
            if not s_title or _is_other_title(s_title):
                other_items.extend(assigned)
                continue
            sub_buckets.append(
                {
                    "key": f"{cat_key}_s{s_idx}",
                    "title": s_title,
                    "items": assigned,
                }
            )
        if sub_buckets:
            buckets.append({"key": cat_key, "title": c_title, "subcategories": sub_buckets})

    # Strict accounting: any item missed by the LLM goes to "other"
    for it in items:
        if it["itemId"] not in seen_ids:
            other_items.append(it)

    return _finalize_tree(
        buckets=buckets,
        other_items=other_items,
        total_count=len(items),
        lang=lang,
        prev_tree=prev_tree,
        assignments_out=assignments_out,
    )


async def _build_two_pass_skeleton(
    *,
    items: List[Dict[str, Any]],
    source_type: str,
    lang: str,
    prev_tree: Optional[Dict[str, Any]],
    provider: str,
    api_key: str,
    ai_model: str,
) -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]], Dict[str, Tuple[str, str]], List[str]]:
    topic = _source_topic_description(source_type, lang)
    prev_hint = _format_prev_titles_hint(prev_tree)
    sample = _sample_evenly(items, PASS1_SAMPLE_SIZE)

    p1_system = f"""You are a senior sales analytics taxonomist.
Analyze the sample of items ({topic}) and design a clean, stable two-level semantic taxonomy skeleton.

RULES:
- {_lang_instruction(lang)}
- Create 5-8 mutually distinct Level-1 categories, each with 2-4 Level-2 subcategories.
- Titles must be short, actionable, business-clear (2-6 words).
- Do NOT include an "Other"/"Прочее"/"Boshqalar" category (it is added automatically later).
- Use unique short snake_case keys (e.g. "c1", "c1_s1").
{prev_hint}
Return STRICT JSON ONLY with this schema:
{{
  "categories": [
    {{
      "key": "c1",
      "title": "Level-1 category title",
      "subcategories": [
        {{"key": "c1_s1", "title": "Level-2 subcategory title"}}
      ]
    }}
  ]
}}"""

    p1_user = f"Sample ({len(sample)} of {len(items)} total items):\n{_format_items_for_prompt(sample)}"
    p1_res = await _call_llm_json(
        provider=provider,
        api_key=api_key,
        model_name=ai_model,
        system_prompt=p1_system,
        user_text=p1_user,
    )

    buckets: List[Dict[str, Any]] = []
    used_cat_keys: set[str] = set()
    used_sub_keys: set[str] = set()
    sub_bucket_by_key: Dict[str, Dict[str, Any]] = {}
    pair_by_sub_key: Dict[str, Tuple[str, str]] = {}
    taxonomy_lines: List[str] = []

    raw_cats = p1_res.get("categories") if isinstance(p1_res, dict) else []
    if not isinstance(raw_cats, list):
        raw_cats = []

    for c_idx, raw_cat in enumerate(raw_cats, start=1):
        if not isinstance(raw_cat, dict):
            continue
        c_title = str(raw_cat.get("title") or "").strip()
        if not c_title or _is_other_title(c_title):
            continue
        c_key = _sanitize_key(raw_cat.get("key"), f"c{c_idx}")
        while c_key in used_cat_keys:
            c_key = f"{c_key}_{c_idx}"
        used_cat_keys.add(c_key)

        sub_buckets: List[Dict[str, Any]] = []
        raw_subs = raw_cat.get("subcategories") or []
        if not isinstance(raw_subs, list):
            raw_subs = []
        for s_idx, raw_sub in enumerate(raw_subs, start=1):
            if not isinstance(raw_sub, dict):
                continue
            s_title = str(raw_sub.get("title") or "").strip()
            if not s_title or _is_other_title(s_title):
                continue
            s_key = _sanitize_key(raw_sub.get("key"), f"{c_key}_s{s_idx}")
            while s_key in used_sub_keys:
                s_key = f"{s_key}_{s_idx}"
            used_sub_keys.add(s_key)
            sb = {"key": s_key, "title": s_title, "items": []}
            sub_buckets.append(sb)
            sub_bucket_by_key[s_key] = sb
            pair_by_sub_key[s_key] = (
                _clean_topic_label(c_title),
                _clean_topic_label(s_title) or _clean_topic_label(c_title),
            )
            taxonomy_lines.append(f'- "{s_key}": {c_title} > {s_title}')

        if sub_buckets:
            buckets.append({"key": c_key, "title": c_title, "subcategories": sub_buckets})

    if not sub_bucket_by_key:
        raise RuntimeError("LLM returned an empty taxonomy skeleton")

    return buckets, sub_bucket_by_key, pair_by_sub_key, taxonomy_lines


def _build_two_pass_p2_prompt(taxonomy_lines: List[str], lang: str) -> str:
    taxonomy_block = "\n".join(taxonomy_lines)
    return f"""You are a precise text classifier.
Assign EVERY item to the single best matching subcategory key from the fixed taxonomy below, or "other" if none clearly fits.

TAXONOMY (sub_key: Category > Subcategory):
{taxonomy_block}
- "other": {_other_label(lang)}

RULES:
- Assign every provided item id exactly once.
- Use ONLY keys listed above or "other".
Return STRICT JSON ONLY:
{{"assignments": [{{"id": 123, "sub_key": "c1_s1"}}]}}"""


async def _run_two_pass(
    *,
    items: List[Dict[str, Any]],
    source_type: str,
    lang: str,
    prev_tree: Optional[Dict[str, Any]],
    provider: str,
    api_key: str,
    ai_model: str,
    assignments_out: Optional[Dict[int, Tuple[str, str]]] = None,
) -> Dict[str, Any]:
    buckets, sub_bucket_by_key, _, taxonomy_lines = await _build_two_pass_skeleton(
        items=items,
        source_type=source_type,
        lang=lang,
        prev_tree=prev_tree,
        provider=provider,
        api_key=api_key,
        ai_model=ai_model,
    )
    p2_system = _build_two_pass_p2_prompt(taxonomy_lines, lang)

    batches = [
        items[i : i + PASS2_BATCH_SIZE]
        for i in range(0, len(items), PASS2_BATCH_SIZE)
    ]

    sem = asyncio.Semaphore(3 if provider == "openai" else 2)

    async def _classify_batch(batch: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        async with sem:
            u_text = f"Items ({len(batch)}):\n{_format_items_for_prompt(batch)}"
            res = await _call_llm_json(
                provider=provider,
                api_key=api_key,
                model_name=ai_model,
                system_prompt=p2_system,
                user_text=u_text,
            )
            raw_a = res.get("assignments") if isinstance(res, dict) else []
            return raw_a if isinstance(raw_a, list) else []

    batch_results = await asyncio.gather(*[_classify_batch(b) for b in batches])

    valid_by_id = {it["itemId"]: it for it in items}
    seen_ids: set[int] = set()
    other_items: List[Dict[str, Any]] = []

    for assignments in batch_results:
        for row in assignments:
            if not isinstance(row, dict):
                continue
            iid = _coerce_item_id(row.get("id"))
            if iid is None or iid not in valid_by_id or iid in seen_ids:
                continue
            seen_ids.add(iid)
            sub_key = str(row.get("sub_key") or "").strip().lower()
            target_sb = sub_bucket_by_key.get(sub_key)
            if target_sb is not None:
                target_sb["items"].append(valid_by_id[iid])
            else:
                other_items.append(valid_by_id[iid])

    for it in items:
        if it["itemId"] not in seen_ids:
            other_items.append(it)

    return _finalize_tree(
        buckets=buckets,
        other_items=other_items,
        total_count=len(items),
        lang=lang,
        prev_tree=prev_tree,
        assignments_out=assignments_out,
    )


def _clean_topic_label(raw: Any) -> str:
    txt = " ".join(str(raw or "").strip().split())
    return txt[:MAX_TOPIC_TITLE_LEN]


def _build_incremental_prompt(
    existing_pairs: List[Tuple[str, str]],
    lang: str,
) -> Tuple[str, Dict[str, Tuple[str, str]]]:
    other_lbl = _other_label(lang)
    pair_by_code: Dict[str, Tuple[str, str]] = {}
    taxonomy_lines: List[str] = []
    for idx, (l1, l2) in enumerate(existing_pairs, start=1):
        code = f"t{idx}"
        pair_by_code[code] = (l1, l2)
        taxonomy_lines.append(f'- "{code}": {l1} > {l2}')

    taxonomy_block = "\n".join(taxonomy_lines)
    system_prompt = f"""You are a precise sales analytics classifier.
Assign EVERY item (call bottleneck) to the single best matching existing topic code below.

EXISTING TAXONOMY (code: L1 > L2):
{taxonomy_block}
- "other": {other_lbl}

RULES:
- {_lang_instruction(lang)}
- Prefer existing codes whenever an item reasonably matches.
- Use "new" with concise new "l1" and "l2" titles (2-5 words each) ONLY if an item clearly represents a recurring distinct business issue that does NOT fit any existing code.
- Use "other" for vague, noise, or one-off unclassifiable items.
- Assign every provided item id EXACTLY once. Do NOT invent ids.

Return STRICT JSON ONLY:
{{
  "assignments": [
    {{"id": 123, "code": "t1"}},
    {{"id": 124, "code": "new", "l1": "New L1", "l2": "New L2"}},
    {{"id": 125, "code": "other"}}
  ]
}}"""
    return system_prompt, pair_by_code


def _parse_incremental_batch_assignments(
    raw_assignments: List[Dict[str, Any]],
    batch: List[Dict[str, Any]],
    pair_by_code: Dict[str, Tuple[str, str]],
    other_lbl: str,
) -> Tuple[Dict[int, Tuple[str, str]], List[Tuple[str, str]]]:
    valid_ids = {int(it["itemId"]) for it in batch}
    batch_map: Dict[int, Tuple[str, str]] = {}
    new_pairs: List[Tuple[str, str]] = []

    for row in raw_assignments:
        if not isinstance(row, dict):
            continue
        iid = _coerce_item_id(row.get("id"))
        if iid is None or iid not in valid_ids or iid in batch_map:
            continue
        code = str(row.get("code") or "").strip().lower()
        if code in pair_by_code:
            batch_map[iid] = pair_by_code[code]
        elif code == "new":
            l1 = _clean_topic_label(row.get("l1"))
            l2 = _clean_topic_label(row.get("l2"))
            if l1 and not _is_other_title(l1):
                if not l2 or _is_other_title(l2):
                    l2 = l1
                pair = (l1, l2)
                batch_map[iid] = pair
                new_pairs.append(pair)
            else:
                batch_map[iid] = (other_lbl, other_lbl)
        else:
            batch_map[iid] = (other_lbl, other_lbl)

    for iid in valid_ids:
        if iid not in batch_map:
            batch_map[iid] = (other_lbl, other_lbl)

    return batch_map, new_pairs


async def _bulk_save_qc_topics(
    db: AsyncSession,
    *,
    account_id: int,
    assignments_map: Dict[int, Tuple[str, str]],
) -> int:
    if not assignments_map:
        return 0
    grouped_ids: Dict[Tuple[str, str], List[int]] = {}
    for iid, pair in assignments_map.items():
        grouped_ids.setdefault(pair, []).append(iid)

    for (l1_val, l2_val), id_list in grouped_ids.items():
        for i in range(0, len(id_list), 500):
            chunk = id_list[i : i + 500]
            await db.execute(
                update(QcCallEvaluation)
                .where(
                    QcCallEvaluation.account_id == account_id,
                    QcCallEvaluation.id.in_(chunk),
                )
                .values(topic_l1=l1_val, topic_l2=l2_val)
            )
    await db.commit()
    return len(assignments_map)


def _format_partial_error(saved_count: int, total_items: int, exc: Exception) -> str:
    raw = " ".join(str(exc or "").strip().split())
    if "429" in raw or "resource_exhausted" in raw.lower() or "rate limit" in raw.lower():
        short_err = "429: превышен лимит запросов"
    else:
        short_err = raw[:140] or exc.__class__.__name__
    return (
        f"Размечено {saved_count} из {total_items} записей: ошибка API ({short_err}). "
        "Готовые записи сохранены — повторите позже."
    )


async def _fetch_qc_topic_percentages(
    db: AsyncSession,
    *,
    account_id: int,
    date_from: Optional[datetime],
    date_to: Optional[datetime],
    pipeline_id: Optional[int],
    manager_ids: List[int],
    deal_statuses: List[str],
    tag_ids: List[int],
) -> Tuple[int, Dict[str, float], Dict[Tuple[str, str], float]]:
    conds = _build_qc_filter_conditions(
        account_id=account_id,
        date_from=date_from,
        date_to=date_to,
        pipeline_id=pipeline_id,
        manager_ids=manager_ids,
        deal_statuses=deal_statuses,
        tag_ids=tag_ids,
    )
    conds.extend(
        [
            QcCallEvaluation.topic_l1.is_not(None),
            func.btrim(QcCallEvaluation.topic_l1) != "",
        ]
    )
    stmt = (
        select(
            QcCallEvaluation.topic_l1,
            QcCallEvaluation.topic_l2,
            func.count(QcCallEvaluation.id).label("cnt"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*conds)
        .group_by(QcCallEvaluation.topic_l1, QcCallEvaluation.topic_l2)
    )
    rows = (await db.execute(stmt)).all()
    total = 0
    l1_counts: Dict[str, int] = {}
    l2_counts: Dict[Tuple[str, str], int] = {}
    for raw_l1, raw_l2, cnt_raw in rows:
        cnt = int(cnt_raw or 0)
        if cnt <= 0:
            continue
        l1_disp = str(raw_l1 or "").strip()
        if not l1_disp:
            continue
        l2_disp = str(raw_l2 or "").strip() or l1_disp
        nl1 = _norm_title(l1_disp)
        nl2 = _norm_title(l2_disp)
        total += cnt
        l1_counts[nl1] = l1_counts.get(nl1, 0) + cnt
        l2_counts[(nl1, nl2)] = l2_counts.get((nl1, nl2), 0) + cnt

    if total <= 0:
        return 0, {}, {}
    l1_pcts = {k: v * 100.0 / total for k, v in l1_counts.items()}
    l2_pcts = {k: v * 100.0 / total for k, v in l2_counts.items()}
    return total, l1_pcts, l2_pcts


async def _aggregate_qc_topics_from_db(
    db: AsyncSession,
    *,
    account_id: int,
    date_from: Optional[datetime],
    date_to: Optional[datetime],
    pipeline_id: Optional[int],
    manager_ids: List[int],
    deal_statuses: List[str],
    tag_ids: List[int],
    cfg: Dict[str, Any],
) -> Dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    last_run_at: Optional[str] = cfg.get("lastRunAt")

    base_conds = _build_qc_filter_conditions(
        account_id=account_id,
        date_from=date_from,
        date_to=date_to,
        pipeline_id=pipeline_id,
        manager_ids=manager_ids,
        deal_statuses=deal_statuses,
        tag_ids=tag_ids,
    )
    base_conds.extend(
        [
            QcCallEvaluation.topic_l1.is_not(None),
            func.btrim(QcCallEvaluation.topic_l1) != "",
        ]
    )

    grp_stmt = (
        select(
            QcCallEvaluation.topic_l1,
            QcCallEvaluation.topic_l2,
            func.count(QcCallEvaluation.id).label("cnt"),
            func.min(QcCallEvaluation.call_date).label("min_dt"),
            func.max(QcCallEvaluation.call_date).label("max_dt"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*base_conds)
        .group_by(QcCallEvaluation.topic_l1, QcCallEvaluation.topic_l2)
    )
    rows = (await db.execute(grp_stmt)).all()

    total_matching = 0
    min_call_dt: Optional[datetime] = None
    max_call_dt: Optional[datetime] = None

    # Structure: norm_l1 -> {"title_counts": {str: int}, "count": int, "subs": {norm_l2: {"title_counts": {str: int}, "count": int}}}
    l1_agg: Dict[str, Dict[str, Any]] = {}
    for raw_l1, raw_l2, cnt_raw, r_min, r_max in rows:
        cnt = int(cnt_raw or 0)
        if cnt <= 0:
            continue
        l1_disp = str(raw_l1 or "").strip()
        if not l1_disp:
            continue
        l2_disp = str(raw_l2 or "").strip() or l1_disp
        nl1 = _norm_title(l1_disp)
        nl2 = _norm_title(l2_disp)

        total_matching += cnt
        if r_min is not None and (min_call_dt is None or r_min < min_call_dt):
            min_call_dt = r_min
        if r_max is not None and (max_call_dt is None or r_max > max_call_dt):
            max_call_dt = r_max

        cat_node = l1_agg.setdefault(
            nl1,
            {"title_counts": {}, "count": 0, "subs": {}},
        )
        cat_node["count"] += cnt
        cat_node["title_counts"][l1_disp] = cat_node["title_counts"].get(l1_disp, 0) + cnt

        sub_node = cat_node["subs"].setdefault(
            nl2,
            {"title_counts": {}, "count": 0},
        )
        sub_node["count"] += cnt
        sub_node["title_counts"][l2_disp] = sub_node["title_counts"].get(l2_disp, 0) + cnt

    # Global queue counts (not restricted by active FilterBar filters)
    queue_stmt = select(
        func.count(QcCallEvaluation.id)
        .filter(
            QcCallEvaluation.bottleneck.is_not(None),
            func.btrim(QcCallEvaluation.bottleneck) != "",
            QcCallEvaluation.topic_l1.is_(None),
        )
        .label("unclassified_count"),
        func.count(QcCallEvaluation.id)
        .filter(QcCallEvaluation.topic_l1.is_not(None))
        .label("classified_count"),
    ).where(
        QcCallEvaluation.account_id == account_id,
        QcCallEvaluation.status == "completed",
    )
    q_row = (await db.execute(queue_stmt)).one()
    unclassified_count = int(q_row[0] or 0)
    total_classified_count = int(q_row[1] or 0)

    if total_matching == 0:
        return {
            "snapshot": None,
            "hasOpenaiKey": cfg["hasOpenaiKey"],
            "hasGeminiKey": cfg["hasGeminiKey"],
            "hasAnyKey": bool(cfg["hasOpenaiKey"] or cfg["hasGeminiKey"]),
            "currentSampleCount": 0,
            "recommendedProvider": cfg["recommendedProvider"],
            "treeEnabled": bool(cfg["treeEnabled"]),
            "treeLanguage": cfg.get("treeLanguage", "ru"),
            "partialError": None,
            "unclassifiedCount": unclassified_count,
            "totalClassifiedCount": total_classified_count,
            "lastRunAt": last_run_at,
        }

    # Exact deltaPercent when BOTH dateFrom and dateTo are provided
    has_prev_window = False
    prev_l1_pcts: Dict[str, float] = {}
    prev_l2_pcts: Dict[Tuple[str, str], float] = {}
    if date_from is not None and date_to is not None:
        span = date_to - date_from
        prev_from = date_from - span
        prev_to = date_from - timedelta(microseconds=1)
        prev_total, prev_l1_pcts, prev_l2_pcts = await _fetch_qc_topic_percentages(
            db,
            account_id=account_id,
            date_from=prev_from,
            date_to=prev_to,
            pipeline_id=pipeline_id,
            manager_ids=manager_ids,
            deal_statuses=deal_statuses,
            tag_ids=tag_ids,
        )
        has_prev_window = prev_total > 0

    # Load up to MAX_EXAMPLES_PER_SUB most recent real examples per L2 node in one SQL query
    norm_l1_sql = func.lower(func.btrim(QcCallEvaluation.topic_l1))
    norm_l2_sql = func.lower(
        func.btrim(
            func.coalesce(
                func.nullif(func.btrim(QcCallEvaluation.topic_l2), ""),
                QcCallEvaluation.topic_l1,
            )
        )
    )
    ranked_subq = (
        select(
            QcCallEvaluation.id.label("ev_id"),
            QcCallEvaluation.lead_id.label("lead_id"),
            AmoUser.name.label("manager_name"),
            QcCallEvaluation.call_date.label("call_date"),
            QcCallEvaluation.bottleneck.label("bottleneck"),
            QcCallEvaluation.overall_score.label("overall_score"),
            QcCallEvaluation.topic_l1.label("topic_l1"),
            QcCallEvaluation.topic_l2.label("topic_l2"),
            func.row_number()
            .over(
                partition_by=(norm_l1_sql, norm_l2_sql),
                order_by=(desc(QcCallEvaluation.call_date), desc(QcCallEvaluation.id)),
            )
            .label("rn"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(AmoUser, QcCallEvaluation.amo_user_id == AmoUser.id)
        .where(*base_conds)
        .subquery()
    )
    ex_stmt = (
        select(
            ranked_subq.c.ev_id,
            ranked_subq.c.lead_id,
            ranked_subq.c.manager_name,
            ranked_subq.c.call_date,
            ranked_subq.c.bottleneck,
            ranked_subq.c.overall_score,
            ranked_subq.c.topic_l1,
            ranked_subq.c.topic_l2,
        )
        .where(ranked_subq.c.rn <= MAX_EXAMPLES_PER_SUB)
        .order_by(desc(ranked_subq.c.call_date), desc(ranked_subq.c.ev_id))
    )
    ex_rows = (await db.execute(ex_stmt)).all()

    examples_by_pair: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
    for ev_id, lead_id, manager_name, call_date, bottleneck, overall_score, raw_l1, raw_l2 in ex_rows:
        l1_disp = str(raw_l1 or "").strip()
        if not l1_disp:
            continue
        l2_disp = str(raw_l2 or "").strip() or l1_disp
        pair_key = (_norm_title(l1_disp), _norm_title(l2_disp))
        bucket = examples_by_pair.setdefault(pair_key, [])
        if len(bucket) >= MAX_EXAMPLES_PER_SUB:
            continue
        bucket.append(
            {
                "itemId": int(ev_id),
                "callId": int(ev_id),
                "leadId": int(lead_id) if lead_id is not None else None,
                "managerName": str(manager_name).strip() if manager_name else None,
                "callDate": call_date.isoformat() if call_date else None,
                "text": str(bottleneck or "").strip(),
                "score": int(overall_score) if overall_score is not None else None,
            }
        )

    categories_out: List[Dict[str, Any]] = []
    for c_idx, (nl1, cat_node) in enumerate(
        sorted(
            l1_agg.items(),
            key=lambda kv: (
                _is_other_title(max(kv[1]["title_counts"].items(), key=lambda tc: tc[1])[0]),
                -kv[1]["count"],
                kv[0],
            ),
        ),
        start=1,
    ):
        cat_title = max(cat_node["title_counts"].items(), key=lambda tc: tc[1])[0]
        cat_is_other = _is_other_title(cat_title)
        cat_count = int(cat_node["count"])
        cat_pct = round(cat_count * 100.0 / total_matching, 1)
        cat_delta = (
            round(cat_pct - prev_l1_pcts.get(nl1, 0.0), 1)
            if has_prev_window
            else None
        )
        cat_key = "other" if cat_is_other else f"c{c_idx}"

        subs_out: List[Dict[str, Any]] = []
        for s_idx, (nl2, sub_node) in enumerate(
            sorted(
                cat_node["subs"].items(),
                key=lambda kv: (
                    _is_other_title(max(kv[1]["title_counts"].items(), key=lambda tc: tc[1])[0]),
                    -kv[1]["count"],
                    kv[0],
                ),
            ),
            start=1,
        ):
            sub_title = max(sub_node["title_counts"].items(), key=lambda tc: tc[1])[0]
            sub_is_other = cat_is_other or _is_other_title(sub_title)
            sub_count = int(sub_node["count"])
            sub_pct = round(sub_count * 100.0 / total_matching, 1)
            sub_delta = (
                round(sub_pct - prev_l2_pcts.get((nl1, nl2), 0.0), 1)
                if has_prev_window
                else None
            )
            sub_key = "other" if sub_is_other else f"{cat_key}_s{s_idx}"
            subs_out.append(
                {
                    "key": sub_key,
                    "title": sub_title,
                    "count": sub_count,
                    "percent": sub_pct,
                    "deltaPercent": sub_delta,
                    "isOther": sub_is_other,
                    "examples": examples_by_pair.get((nl1, nl2), [])[:MAX_EXAMPLES_PER_SUB],
                }
            )

        categories_out.append(
            {
                "key": cat_key,
                "title": cat_title,
                "count": cat_count,
                "percent": cat_pct,
                "deltaPercent": cat_delta,
                "isOther": cat_is_other,
                "subcategories": subs_out,
            }
        )

    snap_from = date_from if date_from is not None else min_call_dt
    snap_to = date_to if date_to is not None else max_call_dt

    snapshot = {
        "id": 0,
        "accountId": int(account_id),
        "sourceType": "qc_bottleneck",
        "periodDays": 0,
        "periodFrom": snap_from.isoformat() if snap_from else None,
        "periodTo": snap_to.isoformat() if snap_to else None,
        "provider": cfg["provider"],
        "aiModel": cfg["aiModel"],
        "sampleCount": total_matching,
        "lowSampleWarning": False,
        "lang": cfg.get("treeLanguage", "ru"),
        "categories": categories_out,
        "createdAt": last_run_at or now_utc.isoformat(),
    }

    return {
        "snapshot": snapshot,
        "hasOpenaiKey": cfg["hasOpenaiKey"],
        "hasGeminiKey": cfg["hasGeminiKey"],
        "hasAnyKey": bool(cfg["hasOpenaiKey"] or cfg["hasGeminiKey"]),
        "currentSampleCount": total_matching,
        "recommendedProvider": cfg["recommendedProvider"],
        "treeEnabled": bool(cfg["treeEnabled"]),
        "treeLanguage": cfg.get("treeLanguage", "ru"),
        "partialError": None,
        "unclassifiedCount": unclassified_count,
        "totalClassifiedCount": total_classified_count,
        "lastRunAt": last_run_at,
    }


async def classify_qc_topics(
    db: AsyncSession,
    *,
    account_id: int,
    mode: str = "incremental",
    provider: Optional[str] = None,
    lang: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    pipeline_id: Optional[int] = None,
    manager_ids: Optional[List[int]] = None,
    deal_status: Optional[str] = None,
    tag_ids: Optional[List[int]] = None,
) -> Dict[str, Any]:
    norm_mode = str(mode or "incremental").strip().lower()
    if norm_mode not in ("incremental", "rebuild"):
        raise SemanticClusterError("mode must be 'incremental' or 'rebuild'")
    now_utc = datetime.now(timezone.utc)

    cfg = await _resolve_account_and_ai_config(
        db,
        account_id=account_id,
        source_type="qc_bottleneck",
        requested_provider=provider,
    )
    tree_language = cfg.get("treeLanguage", "ru")
    norm_lang = normalize_lang(lang) if lang is not None else tree_language
    chosen_provider: str = cfg["provider"]
    ai_model: str = cfg["aiModel"]
    api_key = _resolve_and_decrypt_api_key(cfg)
    other_lbl = _other_label(norm_lang)
    batch_gap_sec = 1.5 if chosen_provider == "gemini" else 0.3

    conds: List[Any] = [
        QcCallEvaluation.account_id == account_id,
        QcCallEvaluation.status == "completed",
        QcCallEvaluation.bottleneck.is_not(None),
        func.btrim(QcCallEvaluation.bottleneck) != "",
    ]
    if norm_mode == "incremental":
        conds.append(QcCallEvaluation.topic_l1.is_(None))

    stmt = (
        select(QcCallEvaluation.id, QcCallEvaluation.bottleneck)
        .where(*conds)
        .order_by(desc(QcCallEvaluation.call_date), desc(QcCallEvaluation.id))
        .limit(MAX_ITEMS_PER_BUILD)
    )
    rows = (await db.execute(stmt)).all()
    items = [
        {"itemId": int(ev_id), "text": str(bottleneck).strip()}
        for ev_id, bottleneck in rows
        if bottleneck and str(bottleneck).strip()
    ]

    if not items:
        res = await get_latest_semantic_tree(
            db,
            account_id=account_id,
            source_type="qc_bottleneck",
            date_from=date_from,
            date_to=date_to,
            pipeline_id=pipeline_id,
            manager_ids=manager_ids,
            deal_status=deal_status,
            tag_ids=tag_ids,
        )
        res["newlyClassified"] = 0
        res["partialError"] = None
        res["treeLanguage"] = tree_language
        return res

    total_items = len(items)
    saved_count = 0
    partial_error: Optional[str] = None
    distinct_pairs: set[Tuple[str, str]] = set()

    async def _run_two_pass_sequential(clear_before_first_commit: bool) -> None:
        nonlocal saved_count, partial_error
        _, _, pair_by_sub_key, taxonomy_lines = await _build_two_pass_skeleton(
            items=items,
            source_type="qc_bottleneck",
            lang=norm_lang,
            prev_tree=None,
            provider=chosen_provider,
            api_key=api_key,
            ai_model=ai_model,
        )
        p2_system = _build_two_pass_p2_prompt(taxonomy_lines, norm_lang)
        batches = [
            items[i : i + PASS2_BATCH_SIZE]
            for i in range(0, len(items), PASS2_BATCH_SIZE)
        ]

        if clear_before_first_commit:
            await db.execute(
                update(QcCallEvaluation)
                .where(
                    QcCallEvaluation.account_id == account_id,
                    QcCallEvaluation.topic_l1.is_not(None),
                )
                .values(topic_l1=None, topic_l2=None)
            )

        for batch_idx, batch in enumerate(batches):
            if batch_idx > 0:
                await asyncio.sleep(batch_gap_sec)
            try:
                u_text = f"Items ({len(batch)}):\n{_format_items_for_prompt(batch)}"
                llm_res = await _call_llm_json(
                    provider=chosen_provider,
                    api_key=api_key,
                    model_name=ai_model,
                    system_prompt=p2_system,
                    user_text=u_text,
                )
                raw_a = llm_res.get("assignments") if isinstance(llm_res, dict) else []
                if not isinstance(raw_a, list):
                    raw_a = []
                valid_ids = {int(it["itemId"]) for it in batch}
                batch_map: Dict[int, Tuple[str, str]] = {}
                for row in raw_a:
                    if not isinstance(row, dict):
                        continue
                    iid = _coerce_item_id(row.get("id"))
                    if iid is None or iid not in valid_ids or iid in batch_map:
                        continue
                    sub_key = str(row.get("sub_key") or "").strip().lower()
                    batch_map[iid] = pair_by_sub_key.get(sub_key, (other_lbl, other_lbl))
                for iid in valid_ids:
                    if iid not in batch_map:
                        batch_map[iid] = (other_lbl, other_lbl)

                distinct_pairs.update(batch_map.values())
                saved_count += await _bulk_save_qc_topics(
                    db,
                    account_id=account_id,
                    assignments_map=batch_map,
                )
            except Exception as e:
                logger.warning(
                    "QC semantic tree batch %d/%d failed account=%d mode=%s saved=%d/%d: %s",
                    batch_idx + 1,
                    len(batches),
                    account_id,
                    norm_mode,
                    saved_count,
                    total_items,
                    e,
                )
                if saved_count > 0:
                    partial_error = _format_partial_error(saved_count, total_items, e)
                    break
                if clear_before_first_commit:
                    await db.rollback()
                if isinstance(e, RuntimeError):
                    raise
                raise RuntimeError(str(e)) from e

    if norm_mode == "incremental":
        existing_stmt = (
            select(
                QcCallEvaluation.topic_l1,
                QcCallEvaluation.topic_l2,
                func.count(QcCallEvaluation.id).label("cnt"),
            )
            .where(
                QcCallEvaluation.account_id == account_id,
                QcCallEvaluation.status == "completed",
                QcCallEvaluation.topic_l1.is_not(None),
                func.btrim(QcCallEvaluation.topic_l1) != "",
            )
            .group_by(QcCallEvaluation.topic_l1, QcCallEvaluation.topic_l2)
            .order_by(desc("cnt"))
            .limit(INCREMENTAL_MAX_EXISTING_PAIRS)
        )
        existing_rows = (await db.execute(existing_stmt)).all()
        seen_pairs: set[Tuple[str, str]] = set()
        existing_pairs: List[Tuple[str, str]] = []
        for raw_l1, raw_l2, _ in existing_rows:
            l1 = _clean_topic_label(raw_l1)
            if not l1 or _is_other_title(l1):
                continue
            l2 = _clean_topic_label(raw_l2) or l1
            if _is_other_title(l2):
                continue
            key = (_norm_title(l1), _norm_title(l2))
            if key in seen_pairs:
                continue
            seen_pairs.add(key)
            existing_pairs.append((l1, l2))

        if existing_pairs:
            batches = [
                items[i : i + PASS2_BATCH_SIZE]
                for i in range(0, len(items), PASS2_BATCH_SIZE)
            ]
            for batch_idx, batch in enumerate(batches):
                if batch_idx > 0:
                    await asyncio.sleep(batch_gap_sec)
                try:
                    sys_prompt, pair_by_code = _build_incremental_prompt(
                        existing_pairs, norm_lang
                    )
                    u_text = f"Items ({len(batch)}):\n{_format_items_for_prompt(batch)}"
                    llm_res = await _call_llm_json(
                        provider=chosen_provider,
                        api_key=api_key,
                        model_name=ai_model,
                        system_prompt=sys_prompt,
                        user_text=u_text,
                    )
                    raw_a = llm_res.get("assignments") if isinstance(llm_res, dict) else []
                    if not isinstance(raw_a, list):
                        raw_a = []
                    batch_map, new_pairs = _parse_incremental_batch_assignments(
                        raw_a, batch, pair_by_code, other_lbl
                    )
                    distinct_pairs.update(batch_map.values())
                    saved_count += await _bulk_save_qc_topics(
                        db,
                        account_id=account_id,
                        assignments_map=batch_map,
                    )
                    for np_l1, np_l2 in new_pairs:
                        if len(existing_pairs) >= INCREMENTAL_MAX_DYNAMIC_PAIRS:
                            break
                        norm_key = (_norm_title(np_l1), _norm_title(np_l2))
                        if norm_key not in seen_pairs:
                            seen_pairs.add(norm_key)
                            existing_pairs.append((np_l1, np_l2))
                except Exception as e:
                    logger.warning(
                        "QC incremental batch %d/%d failed account=%d saved=%d/%d: %s",
                        batch_idx + 1,
                        len(batches),
                        account_id,
                        saved_count,
                        total_items,
                        e,
                    )
                    if saved_count > 0:
                        partial_error = _format_partial_error(saved_count, total_items, e)
                        break
                    if isinstance(e, RuntimeError):
                        raise
                    raise RuntimeError(str(e)) from e
        elif len(items) <= SINGLE_PASS_MAX_ITEMS:
            batch_map: Dict[int, Tuple[str, str]] = {}
            await _run_single_pass(
                items=items,
                source_type="qc_bottleneck",
                lang=norm_lang,
                prev_tree=None,
                provider=chosen_provider,
                api_key=api_key,
                ai_model=ai_model,
                assignments_out=batch_map,
            )
            for it in items:
                iid = int(it["itemId"])
                if iid not in batch_map:
                    batch_map[iid] = (other_lbl, other_lbl)
            distinct_pairs.update(batch_map.values())
            saved_count = await _bulk_save_qc_topics(
                db,
                account_id=account_id,
                assignments_map=batch_map,
            )
        else:
            await _run_two_pass_sequential(clear_before_first_commit=False)
    else:
        # Rebuild mode: clear old DB labels ONLY after LLM succeeds (or Pass 1 skeleton succeeds)
        if len(items) <= SINGLE_PASS_MAX_ITEMS:
            batch_map = {}
            await _run_single_pass(
                items=items,
                source_type="qc_bottleneck",
                lang=norm_lang,
                prev_tree=None,
                provider=chosen_provider,
                api_key=api_key,
                ai_model=ai_model,
                assignments_out=batch_map,
            )
            for it in items:
                iid = int(it["itemId"])
                if iid not in batch_map:
                    batch_map[iid] = (other_lbl, other_lbl)
            await db.execute(
                update(QcCallEvaluation)
                .where(
                    QcCallEvaluation.account_id == account_id,
                    QcCallEvaluation.topic_l1.is_not(None),
                )
                .values(topic_l1=None, topic_l2=None)
            )
            distinct_pairs.update(batch_map.values())
            saved_count = await _bulk_save_qc_topics(
                db,
                account_id=account_id,
                assignments_map=batch_map,
            )
        else:
            await _run_two_pass_sequential(clear_before_first_commit=True)

    # Re-fetch QcSettings after per-batch commits to avoid expired ORM attribute access
    qc = (
        await db.execute(select(QcSettings).where(QcSettings.account_id == account_id))
    ).scalar_one_or_none()
    if qc is None:
        qc = QcSettings(account_id=account_id)
        db.add(qc)
    cur_tree = dict(qc.tree_settings) if isinstance(qc.tree_settings, dict) else {}
    cur_tree["last_run_at"] = now_utc.isoformat()
    qc.tree_settings = cur_tree
    flag_modified(qc, "tree_settings")
    await db.commit()

    logger.info(
        f"Classified QC topics account={account_id} mode={norm_mode} lang={norm_lang} "
        f"provider={chosen_provider} model={ai_model} "
        f"saved={saved_count}/{total_items} distinct_pairs={len(distinct_pairs)} "
        f"partial={bool(partial_error)}"
    )

    res = await get_latest_semantic_tree(
        db,
        account_id=account_id,
        source_type="qc_bottleneck",
        date_from=date_from,
        date_to=date_to,
        pipeline_id=pipeline_id,
        manager_ids=manager_ids,
        deal_status=deal_status,
        tag_ids=tag_ids,
    )
    res["newlyClassified"] = saved_count
    res["partialError"] = partial_error
    res["treeLanguage"] = tree_language
    return res


async def get_latest_semantic_tree(
    db: AsyncSession,
    *,
    account_id: int,
    source_type: str,
    period_days: Optional[int] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    pipeline_id: Optional[int] = None,
    manager_ids: Optional[List[int]] = None,
    deal_status: Optional[str] = None,
    tag_ids: Optional[List[int]] = None,
) -> Dict[str, Any]:
    norm_source = normalize_source_type(source_type)
    norm_managers = _normalize_int_list(manager_ids)
    norm_statuses = _normalize_deal_statuses(deal_status)
    norm_tags = _normalize_int_list(tag_ids)

    cfg = await _resolve_account_and_ai_config(
        db,
        account_id=account_id,
        source_type=norm_source,
    )

    if norm_source == "qc_bottleneck":
        parsed_from = _parse_iso_datetime(date_from, is_end=False)
        parsed_to = _parse_iso_datetime(date_to, is_end=True)
        if parsed_from is not None and parsed_to is not None and parsed_from > parsed_to:
            raise SemanticClusterError("dateFrom cannot be after dateTo")
        return await _aggregate_qc_topics_from_db(
            db,
            account_id=account_id,
            date_from=parsed_from,
            date_to=parsed_to,
            pipeline_id=pipeline_id,
            manager_ids=norm_managers,
            deal_statuses=norm_statuses,
            tag_ids=norm_tags,
            cfg=cfg,
        )

    now_utc = datetime.now(timezone.utc)
    window = _resolve_period_window(
        period_days=period_days,
        date_from=date_from,
        date_to=date_to,
        now_utc=now_utc,
    )
    snap = await _get_latest_snapshot(
        db,
        account_id=account_id,
        source_type=norm_source,
        window=window,
    )
    current_sample_count = await _count_current_samples(
        db,
        account_id=account_id,
        source_type=norm_source,
        date_from=window["parsedFrom"],
        date_to=window["parsedTo"],
        pipeline_id=pipeline_id,
        manager_ids=norm_managers,
        deal_statuses=norm_statuses,
        tag_ids=norm_tags,
    )

    return {
        "snapshot": _serialize_snapshot(snap),
        "hasOpenaiKey": cfg["hasOpenaiKey"],
        "hasGeminiKey": cfg["hasGeminiKey"],
        "hasAnyKey": bool(cfg["hasOpenaiKey"] or cfg["hasGeminiKey"]),
        "currentSampleCount": current_sample_count,
        "recommendedProvider": cfg["recommendedProvider"],
        "treeEnabled": bool(cfg["treeEnabled"]),
    }


async def build_semantic_tree(
    db: AsyncSession,
    *,
    account_id: int,
    source_type: str,
    period_days: Optional[int] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    pipeline_id: Optional[int] = None,
    manager_ids: Optional[List[int]] = None,
    deal_status: Optional[str] = None,
    tag_ids: Optional[List[int]] = None,
    provider: Optional[str] = None,
    lang: Optional[str] = None,
    mode: Optional[str] = "incremental",
) -> Dict[str, Any]:
    norm_source = normalize_source_type(source_type)
    if norm_source == "qc_bottleneck":
        return await classify_qc_topics(
            db,
            account_id=account_id,
            mode=mode or "incremental",
            provider=provider,
            lang=lang,
            date_from=date_from,
            date_to=date_to,
            pipeline_id=pipeline_id,
            manager_ids=manager_ids,
            deal_status=deal_status,
            tag_ids=tag_ids,
        )

    norm_lang = normalize_lang(lang)
    now_utc = datetime.now(timezone.utc)
    window = _resolve_period_window(
        period_days=period_days,
        date_from=date_from,
        date_to=date_to,
        now_utc=now_utc,
    )
    norm_managers = _normalize_int_list(manager_ids)
    norm_statuses = _normalize_deal_statuses(deal_status)
    norm_tags = _normalize_int_list(tag_ids)

    cfg = await _resolve_account_and_ai_config(
        db,
        account_id=account_id,
        source_type=norm_source,
        requested_provider=provider,
    )
    chosen_provider: str = cfg["provider"]
    ai_model: str = cfg["aiModel"]
    api_key = _resolve_and_decrypt_api_key(cfg)

    items = await _fetch_items(
        db,
        account_id=account_id,
        source_type=norm_source,
        date_from=window["parsedFrom"],
        date_to=window["parsedTo"],
        pipeline_id=pipeline_id,
        manager_ids=norm_managers,
        deal_statuses=norm_statuses,
        tag_ids=norm_tags,
        limit=MAX_ITEMS_PER_BUILD,
    )
    if not items:
        raise SemanticClusterError("Нет данных за выбранный период для построения дерева")

    prev_snap = await _get_latest_snapshot(
        db,
        account_id=account_id,
        source_type=norm_source,
        window=window,
    )
    prev_tree = prev_snap.tree_json if (prev_snap and isinstance(prev_snap.tree_json, dict)) else None

    if len(items) <= SINGLE_PASS_MAX_ITEMS:
        tree_json = await _run_single_pass(
            items=items,
            source_type=norm_source,
            lang=norm_lang,
            prev_tree=prev_tree,
            provider=chosen_provider,
            api_key=api_key,
            ai_model=ai_model,
        )
    else:
        tree_json = await _run_two_pass(
            items=items,
            source_type=norm_source,
            lang=norm_lang,
            prev_tree=prev_tree,
            provider=chosen_provider,
            api_key=api_key,
            ai_model=ai_model,
        )

    snap = SemanticClusterSnapshot(
        account_id=account_id,
        source_type=norm_source,
        period_days=window["storePeriodDays"],
        period_from=window["storeFrom"],
        period_to=window["storeTo"],
        provider=chosen_provider,
        ai_model=ai_model,
        sample_count=len(items),
        tree_json=tree_json,
        created_at=now_utc,
    )
    db.add(snap)
    await db.commit()
    await db.refresh(snap)

    logger.info(
        f"Built semantic cluster tree account={account_id} source={norm_source} "
        f"mode={window['filterMode']} period={window['storePeriodDays']}d "
        f"pipeline={pipeline_id} managers={len(norm_managers)} statuses={norm_statuses} tags={len(norm_tags)} "
        f"provider={chosen_provider} model={ai_model} "
        f"samples={len(items)} cats={len(tree_json.get('categories') or [])}"
    )

    return {
        "snapshot": _serialize_snapshot(snap),
        "hasOpenaiKey": cfg["hasOpenaiKey"],
        "hasGeminiKey": cfg["hasGeminiKey"],
        "hasAnyKey": bool(cfg["hasOpenaiKey"] or cfg["hasGeminiKey"]),
        "currentSampleCount": len(items),
        "recommendedProvider": cfg["recommendedProvider"],
        "treeEnabled": bool(cfg["treeEnabled"]),
    }


async def run_scheduled_semantic_trees_tick() -> int:
    """Incrementally classify due QC semantic topics with zero-waste checks."""
    interval_map = {
        "1d": timedelta(days=1),
        "7d": timedelta(days=7),
        "30d": timedelta(days=30),
    }
    accepted_schedules = ("1d", "7d", "30d", "daily", "weekly", "monthly")

    async with AsyncSessionLocal() as db:
        rows = (
            await db.execute(
                select(QcSettings, Account)
                .join(Account, QcSettings.account_id == Account.id)
                .where(
                    QcSettings.tree_settings["is_enabled"].astext == "true",
                    QcSettings.tree_settings["schedule"].astext.in_(accepted_schedules),
                )
            )
        ).all()

    if not rows:
        return 0

    rebuilt = 0
    for qc, acc in rows:
        acc_id = int(acc.id)
        try:
            tree_cfg = parse_qc_tree_settings(qc)
            schedule = tree_cfg["schedule"]
            if not tree_cfg["is_enabled"] or schedule not in interval_map:
                continue

            interval = interval_map[schedule]
            now_utc = datetime.now(timezone.utc)

            last_run_dt: Optional[datetime] = None
            raw_last_run = tree_cfg.get("last_run_at")
            if raw_last_run:
                try:
                    last_run_dt = _parse_iso_datetime(raw_last_run)
                except SemanticClusterError:
                    last_run_dt = None

            async with AsyncSessionLocal() as acc_db:
                if last_run_dt is None:
                    fallback_dt = (
                        await acc_db.execute(
                            select(func.max(func.coalesce(QcCallEvaluation.updated_at, QcCallEvaluation.call_date)))
                            .where(
                                QcCallEvaluation.account_id == acc_id,
                                QcCallEvaluation.status == "completed",
                                QcCallEvaluation.topic_l1.is_not(None),
                            )
                        )
                    ).scalar_one_or_none()
                    if fallback_dt is None:
                        fallback_dt = (
                            await acc_db.execute(
                                select(func.max(SemanticClusterSnapshot.created_at))
                                .where(
                                    SemanticClusterSnapshot.account_id == acc_id,
                                    SemanticClusterSnapshot.source_type == "qc_bottleneck",
                                )
                            )
                        ).scalar_one_or_none()
                    if fallback_dt is not None:
                        last_run_dt = (
                            fallback_dt
                            if fallback_dt.tzinfo is not None
                            else fallback_dt.replace(tzinfo=timezone.utc)
                        )

                if last_run_dt is not None and (now_utc - last_run_dt) < interval:
                    logger.debug(
                        f"Scheduled tree skip account={acc_id} schedule={schedule}: interval not reached"
                    )
                    continue

                unclassified_count = int(
                    (
                        await acc_db.execute(
                            select(func.count(QcCallEvaluation.id)).where(
                                QcCallEvaluation.account_id == acc_id,
                                QcCallEvaluation.status == "completed",
                                QcCallEvaluation.bottleneck.is_not(None),
                                func.btrim(QcCallEvaluation.bottleneck) != "",
                                QcCallEvaluation.topic_l1.is_(None),
                            )
                        )
                    ).scalar()
                    or 0
                )
                if unclassified_count == 0:
                    logger.debug(
                        f"Scheduled tree skip account={acc_id} schedule={schedule}: no unclassified calls"
                    )
                    continue

                await classify_qc_topics(
                    acc_db,
                    account_id=acc_id,
                    mode="incremental",
                    provider=tree_cfg["ai_provider"],
                    lang=tree_cfg["language"],
                )
                rebuilt += 1
                logger.info(
                    f"Scheduled semantic topics classified account={acc_id} "
                    f"schedule={schedule} provider={tree_cfg['ai_provider']} pending={unclassified_count}"
                )
        except Exception as e:
            logger.warning(f"Scheduled semantic tree failed account={acc_id}: {e}")

    return rebuilt


async def semantic_tree_scheduler_loop(interval_seconds: int = 1800) -> None:
    """Background loop that periodically triggers scheduled QC semantic tree rebuilds."""
    try:
        await asyncio.sleep(90)
        while True:
            try:
                rebuilt = await run_scheduled_semantic_trees_tick()
                if rebuilt:
                    logger.info(f"Semantic tree scheduler tick rebuilt {rebuilt} tree(s).")
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.exception(f"Semantic tree scheduler tick error: {e}")
            await asyncio.sleep(interval_seconds)
    except asyncio.CancelledError:
        logger.info("Semantic tree scheduler loop cancelled.")
        raise
