import asyncio
import base64
import json
import logging
import math
import os
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import asyncpg
import httpx
from fastapi import HTTPException
from sqlalchemy import and_, func, not_, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.config import settings
from app.core.ai_limiter import acquire_gemini_slot
from app.core.audio_fetch import download_audio_safe, validate_gemini_model_name
from app.core.database import AsyncSessionLocal
from app.core.openai_client import (
    normalize_ai_provider,
    normalize_openai_model,
    openai_chat_json,
)
from app.core.security import decrypt_token
from app.models import (
    Account,
    AmoUser,
    CallPin,
    CallTranscript,
    CrmOutbox,
    CustomFieldDefinition,
    Lead,
    QcCallEvaluation,
)

logger = logging.getLogger("CallPinsService")

MAX_AUDIO_BYTES = 15 * 1024 * 1024  # 15 MB limit for Gemini inlineData
MAX_ATTEMPTS = 3
STALE_PROCESSING_MINUTES = 10
CALL_PINS_WORKER_CONCURRENCY = max(1, int(os.getenv("CALL_PINS_WORKER_CONCURRENCY", "4")))

_RETRYABLE_STATUS_RE = re.compile(r"\b(?:429|500|502|503|504)\b")
_RETRYABLE_KEYWORDS = (
    "timeout",
    "timed out",
    "connection",
    "connecterror",
    "readerror",
    "network",
    "temporarily unavailable",
    "overloaded",
    "rate limit",
    "rate_limit",
    "resource exhausted",
    "resource_exhausted",
)


def _is_retryable_error(err: Exception | str) -> bool:
    """Returns True for transient HTTP/network/rate-limit errors safe to retry."""
    if isinstance(err, ValueError):
        return False
    msg = str(err or "").lower()
    if not msg:
        return False
    if _RETRYABLE_STATUS_RE.search(msg):
        return True
    return any(k in msg for k in _RETRYABLE_KEYWORDS)

VALID_OUTPUT_LANGUAGES = {"auto", "ru", "uz"}
VALID_INPUT_SOURCES = {"audio", "transcript"}

SUPPORTED_LEAD_CUSTOM_FIELD_TYPES: Tuple[str, ...] = (
    "text",
    "textarea",
    "url",
    "numeric",
    "checkbox",
    "date",
    "date_time",
    "select",
    "multiselect",
)

VALID_LEAD_FIELD_POLICIES = {"fill_if_empty", "overwrite", "append"}
VALID_SYSTEM_LEAD_FIELDS = {"name", "price"}

_EMPTY_PLACEHOLDERS = {
    "не указано",
    "неизвестно",
    "нет данных",
    "нет информации",
    "отсутствует",
    "n/a",
    "na",
    "null",
    "none",
    "-",
    "—",
    "ko'rsatilmagan",
    "noma'lum",
    "yo'q",
}

_BOOL_TRUE_VALUES = {"true", "1", "yes", "да", "ha"}
_BOOL_FALSE_VALUES = {"false", "0", "no", "нет", "yo'q"}

NICHE_PRESETS: List[Dict[str, Any]] = [
    {
        "key": "universal",
        "nameRu": "Универсальный",
        "nameUz": "Universal",
        "descriptionRu": "Подходит для любых продаж: запрос, бюджет, возражения, договорённости и следующий шаг.",
        "descriptionUz": "Har qanday savdo uchun mos: so'rov, byudjet, e'tirozlar, kelishuvlar va keyingi qadam.",
        "fields": [
            {"key": "request", "label": "Запрос / потребность", "labelUz": "So'rov / ehtiyoj", "instruction": "What product, service, or problem the client is asking about."},
            {"key": "budget_terms", "label": "Бюджет / условия", "labelUz": "Byudjet / shartlar", "instruction": "Mentioned budget, price quotes, discounts, payment terms, or currency."},
            {"key": "objections", "label": "Возражения", "labelUz": "E'tirozlar", "instruction": "Client doubts, price concerns, delays, competitor mentions, or blockers."},
            {"key": "agreements", "label": "Договорённости", "labelUz": "Kelishuvlar", "instruction": "Concrete commitments agreed upon by manager and client."},
            {"key": "next_step", "label": "Следующий шаг", "labelUz": "Keyingi qadam", "instruction": "Specific follow-up action to move the deal forward."},
            {"key": "next_step_date", "label": "Дата / срок", "labelUz": "Sana / muddat", "instruction": "Exact date, time, or deadline mentioned for the next step or callback."},
        ],
    },
    {
        "key": "real_estate",
        "nameRu": "Недвижимость",
        "nameUz": "Ko'chmas mulk",
        "descriptionRu": "Для застройщиков и агентств: тип объекта, район, бюджет/рассрочка, показ.",
        "descriptionUz": "Quruvchi va agentliklar uchun: obyekt turi, hudud, byudjet/bo'lib to'lash, ko'rik.",
        "fields": [
            {"key": "request", "label": "Объект / запрос", "labelUz": "Obyekt / so'rov", "instruction": "Property type, room count, area (sqm), residential complex, or buy/rent intent."},
            {"key": "location", "label": "Район / локация", "labelUz": "Tuman / lokatsiya", "instruction": "Preferred district, city area, metro proximity, or floor preference."},
            {"key": "budget_terms", "label": "Бюджет / оплата", "labelUz": "Byudjet / to'lov", "instruction": "Budget, down payment, installment plan, mortgage, or currency."},
            {"key": "objections", "label": "Возражения", "labelUz": "E'tirozlar", "instruction": "Concerns about price, completion date, layout, documents, or location."},
            {"key": "agreements", "label": "Договорённости", "labelUz": "Kelishuvlar", "instruction": "Brochure/floorplan sent, viewing confirmed, or reservation discussed."},
            {"key": "next_step", "label": "Следующий шаг", "labelUz": "Keyingi qadam", "instruction": "Viewing, office visit, or follow-up call."},
            {"key": "next_step_date", "label": "Дата / срок", "labelUz": "Sana / muddat", "instruction": "Exact viewing or callback date and time."},
        ],
    },
    {
        "key": "auto",
        "nameRu": "Автобизнес",
        "nameUz": "Avtobiznes",
        "descriptionRu": "Для автосалонов и сервисов: модель, комплектация, трейд-ин/кредит, тест-драйв.",
        "descriptionUz": "Avtosalon va servislar uchun: model, komplektatsiya, trade-in/kredit, test-drayv.",
        "fields": [
            {"key": "request", "label": "Авто / запрос", "labelUz": "Avto / so'rov", "instruction": "Brand, model, year, trim, color, new/used, or service issue."},
            {"key": "budget_terms", "label": "Бюджет / оплата", "labelUz": "Byudjet / to'lov", "instruction": "Price, credit/leasing terms, trade-in car details, or down payment."},
            {"key": "objections", "label": "Возражения", "labelUz": "E'tirozlar", "instruction": "Delivery wait time, price, color availability, or credit rate concerns."},
            {"key": "agreements", "label": "Договорённости", "labelUz": "Kelishuvlar", "instruction": "Confirmed quote, reservation, test-drive, or trade-in appraisal."},
            {"key": "next_step", "label": "Следующий шаг", "labelUz": "Keyingi qadam", "instruction": "Visit showroom, send offer, or schedule service."},
            {"key": "next_step_date", "label": "Дата / срок", "labelUz": "Sana / muddat", "instruction": "Exact visit, test-drive, or callback date/time."},
        ],
    },
    {
        "key": "medical",
        "nameRu": "Медицина / клиника",
        "nameUz": "Tibbiyot / klinika",
        "descriptionRu": "Для клиник и стоматологий: жалоба/услуга, врач, стоимость, дата записи.",
        "descriptionUz": "Klinika va stomatologiyalar uchun: shikoyat/xizmat, shifokor, narx, qabul sanasi.",
        "fields": [
            {"key": "request", "label": "Услуга / симптом", "labelUz": "Xizmat / shikoyat", "instruction": "Medical specialty, procedure, diagnosis, or complaint described by patient."},
            {"key": "doctor_branch", "label": "Врач / филиал", "labelUz": "Shifokor / filial", "instruction": "Requested doctor name, department, or clinic branch."},
            {"key": "budget_terms", "label": "Стоимость / условия", "labelUz": "Narx / shartlar", "instruction": "Quoted consultation/procedure price, package, or insurance."},
            {"key": "objections", "label": "Возражения / вопросы", "labelUz": "E'tirozlar / savollar", "instruction": "Pain fears, price concerns, schedule conflicts, or preparation questions."},
            {"key": "agreements", "label": "Договорённости", "labelUz": "Kelishuvlar", "instruction": "Appointment booked, documents/prep instructions to send, or family confirmation."},
            {"key": "next_step", "label": "Следующий шаг", "labelUz": "Keyingi qadam", "instruction": "Confirm visit, call back after thinking, or send clinic address."},
            {"key": "next_step_date", "label": "Дата записи / срок", "labelUz": "Qabul sanasi / muddat", "instruction": "Exact appointment or callback date and time."},
        ],
    },
    {
        "key": "b2b",
        "nameRu": "B2B / услуги",
        "nameUz": "B2B / xizmatlar",
        "descriptionRu": "Для агентств, IT и опта: задача бизнеса, ЛПР, бюджет, КП и сроки.",
        "descriptionUz": "Agentlik, IT va ulgurji savdo uchun: biznes vazifa, qaror qabul qiluvchi, byudjet, KP va muddat.",
        "fields": [
            {"key": "request", "label": "Задача / проект", "labelUz": "Vazifa / loyiha", "instruction": "Business need, scope, volume, current solution, or technical requirements."},
            {"key": "decision_maker", "label": "ЛПР / компания", "labelUz": "Qaror qabul qiluvchi / kompaniya", "instruction": "Company name, industry, caller role, and who makes the final buying decision."},
            {"key": "budget_terms", "label": "Бюджет / условия", "labelUz": "Byudjet / shartlar", "instruction": "Budget range, contract terms, pricing model, VAT, or timeline expectations."},
            {"key": "objections", "label": "Возражения", "labelUz": "E'tirozlar", "instruction": "Existing vendor, budget approval delay, ROI doubts, or timeline mismatch."},
            {"key": "agreements", "label": "Договорённости", "labelUz": "Kelishuvlar", "instruction": "Commercial proposal, demo, brief, or NDA to exchange."},
            {"key": "next_step", "label": "Следующий шаг", "labelUz": "Keyingi qadam", "instruction": "Send proposal, hold discovery/demo meeting, or reconnect with decision maker."},
            {"key": "next_step_date", "label": "Дата / срок", "labelUz": "Sana / muddat", "instruction": "Exact meeting, proposal deadline, or follow-up date."},
        ],
    },
]

DEFAULT_TEMPLATE_FIELDS: List[Dict[str, str]] = [
    {"key": f["key"], "label": f["label"], "instruction": f["instruction"]}
    for f in NICHE_PRESETS[0]["fields"]
]

_PRESET_LABEL_PAIRS: Dict[Tuple[str, str], Dict[str, str]] = {}
for _preset in NICHE_PRESETS:
    for _f in _preset["fields"]:
        _pair = {"ru": _f["label"], "uz": _f["labelUz"]}
        _PRESET_LABEL_PAIRS.setdefault((_f["key"], _f["label"].strip().lower()), _pair)
        _PRESET_LABEL_PAIRS.setdefault((_f["key"], _f["labelUz"].strip().lower()), _pair)

_CANONICAL_LABEL_PAIRS: List[Tuple[str, str, str]] = [
    ("request", "Запрос клиента", "Mijoz so'rovi"),
    ("budget", "Бюджет", "Byudjet"),
    ("objections", "Возражения", "E'tirozlar"),
    ("timeline", "Сроки / дедлайн", "Muddatlar"),
    ("next_step", "Следующий шаг", "Keyingi qadam"),
    ("agreements", "Договорённости", "Kelishuvlar"),
    ("decision_maker", "ЛПР", "Qaror qabul qiluvchi"),
    ("competitors", "Конкуренты", "Raqobatchilar"),
    ("pain_points", "Боли и задачи", "Muammolar va vazifalar"),
]
for _key, _label_ru, _label_uz in _CANONICAL_LABEL_PAIRS:
    _pair = {"ru": _label_ru, "uz": _label_uz}
    _PRESET_LABEL_PAIRS.setdefault((_key, _label_ru.strip().lower()), _pair)
    _PRESET_LABEL_PAIRS.setdefault((_key, _label_uz.strip().lower()), _pair)

_FIELD_SYMBOLS: Dict[str, str] = {
    "request": "▸",
    "budget_terms": "▸",
    "objections": "!",
    "agreements": "✓",
    "next_step": "→",
    "next_step_date": "•",
}

_LOCALIZED_UI: Dict[str, Dict[str, str]] = {
    "ru": {
        "tag": "[Итог звонка]",
        "in": "Входящий",
        "out": "Исходящий",
        "unknown": "Звонок",
        "extra": "Дополнительно",
        "footer": "Сформировано автоматически (Итоги звонков)",
    },
    "uz": {
        "tag": "[Qo'ng'iroq xulosasi]",
        "in": "Kiruvchi",
        "out": "Chiquvchi",
        "unknown": "Qo'ng'iroq",
        "extra": "Qo'shimcha",
        "footer": "Avtomatik shakllantirildi (Qo'ng'iroq xulosalari)",
    },
}

_http_lock = asyncio.Lock()
_audio_client: Optional[httpx.AsyncClient] = None
_gemini_client: Optional[httpx.AsyncClient] = None


async def _get_audio_client() -> httpx.AsyncClient:
    global _audio_client
    if _audio_client is None or _audio_client.is_closed:
        async with _http_lock:
            if _audio_client is None or _audio_client.is_closed:
                _audio_client = httpx.AsyncClient(
                    timeout=httpx.Timeout(30.0, connect=10.0),
                    follow_redirects=False,
                    limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                )
    return _audio_client


async def _get_gemini_client() -> httpx.AsyncClient:
    global _gemini_client
    if _gemini_client is None or _gemini_client.is_closed:
        async with _http_lock:
            if _gemini_client is None or _gemini_client.is_closed:
                _gemini_client = httpx.AsyncClient(
                    timeout=httpx.Timeout(90.0, connect=10.0),
                    limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                )
    return _gemini_client


async def close_call_pins_http_client() -> None:
    """Gracefully closes HTTP clients owned by the call_pins module."""
    global _audio_client, _gemini_client
    async with _http_lock:
        if _audio_client is not None and not _audio_client.is_closed:
            await _audio_client.aclose()
        _audio_client = None
        if _gemini_client is not None and not _gemini_client.is_closed:
            await _gemini_client.aclose()
        _gemini_client = None


async def _download_audio(url: str, max_bytes: int = MAX_AUDIO_BYTES) -> Tuple[bytes, str]:
    """Downloads call audio safely with SSRF checks, redirect validation, size guard, and magic-byte MIME detection."""
    client = await _get_audio_client()
    return await download_audio_safe(client, url, max_bytes=max_bytes)


def _parse_json_response(data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Extracts and parses JSON object from non-thought Gemini output parts."""
    candidates = data.get("candidates") or []
    if not candidates:
        logger.warning(f"Gemini returned no candidates: promptFeedback={data.get('promptFeedback')}")
        return None

    candidate = candidates[0]
    finish_reason = candidate.get("finishReason")
    parts = candidate.get("content", {}).get("parts") or []
    chunks = [
        p["text"]
        for p in parts
        if not p.get("thought") and isinstance(p.get("text"), str) and p["text"].strip()
    ]
    raw_text = "\n".join(chunks).strip()
    if not raw_text:
        if finish_reason in ("SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST"):
            return None
        raise ValueError(f"Empty Gemini text response (finishReason={finish_reason})")

    cleaned = raw_text.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start != -1 and end > start:
            return json.loads(cleaned[start:end + 1])
        raise


def _normalize_sync_dsn() -> str:
    url = settings.DATABASE_URL
    if url.startswith("postgresql+asyncpg://"):
        return url.replace("postgresql+asyncpg://", "postgresql://", 1)
    return url


def normalize_output_language(raw: Any) -> str:
    val = str(raw or "auto").strip().lower()
    return val if val in VALID_OUTPUT_LANGUAGES else "auto"


def normalize_input_source(raw: Any) -> str:
    return "transcript" if str(raw or "audio").strip().lower() == "transcript" else "audio"


def _get_effective_model(account: Account, cfg: Dict[str, Any]) -> str:
    if (
        normalize_input_source(cfg.get("input_source")) == "transcript"
        and normalize_ai_provider(cfg.get("ai_provider")) == "openai"
    ):
        return normalize_openai_model(cfg.get("ai_model"))
    return (
        str(cfg.get("ai_model") or "").strip()
        or str(account.ai_model or "").strip()
        or "gemini-2.5-flash"
    )


def _get_template_fields(cfg: Dict[str, Any]) -> List[Dict[str, str]]:
    raw = cfg.get("template_fields")
    if isinstance(raw, list) and raw:
        cleaned = []
        for item in raw:
            if isinstance(item, dict) and item.get("key") and item.get("label"):
                entry = {
                    "key": str(item["key"]).strip(),
                    "label": str(item["label"]).strip(),
                    "instruction": str(item.get("instruction") or "").strip(),
                }
                cleaned.append(entry)
        if cleaned:
            return cleaned
    return [dict(f) for f in DEFAULT_TEMPLATE_FIELDS]


def get_lead_fields_config(cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Returns normalized snake_case lead_fields_config from acc.call_pins_settings."""
    raw = cfg.get("lead_fields_config") if isinstance(cfg, dict) else None
    if not isinstance(raw, dict):
        return {
            "enabled": False,
            "auto_apply": True,
            "only_meaningful": True,
            "disabled_pipeline_ids": [],
            "rules": [],
        }

    disabled_pipes: List[int] = []
    for x in (raw.get("disabled_pipeline_ids") or []):
        if isinstance(x, bool):
            continue
        s = str(x).strip()
        if s.isdigit():
            val = int(s)
            if val not in disabled_pipes:
                disabled_pipes.append(val)

    rules: List[Dict[str, Any]] = []
    raw_rules = raw.get("rules")
    if isinstance(raw_rules, list):
        for r in raw_rules:
            if not isinstance(r, dict):
                continue
            r_id = str(r.get("id") or "").strip()
            target_type = str(r.get("target_type") or "").strip().lower()
            if not r_id or target_type not in ("system", "custom"):
                continue
            system_field = str(r.get("system_field") or "").strip().lower() or None
            field_id: Optional[int] = None
            if r.get("field_id") is not None and not isinstance(r.get("field_id"), bool):
                s_fid = str(r.get("field_id")).strip()
                if s_fid.isdigit():
                    field_id = int(s_fid)
            field_type = str(r.get("field_type") or "text").strip().lower()
            policy = str(r.get("policy") or "fill_if_empty").strip().lower()
            if policy not in VALID_LEAD_FIELD_POLICIES:
                policy = "fill_if_empty"
            if policy == "append" and field_type not in ("text", "textarea"):
                policy = "fill_if_empty"
            sep_raw = r.get("append_separator")
            append_separator = str(sep_raw) if sep_raw is not None else "\n"
            rules.append(
                {
                    "id": r_id,
                    "enabled": bool(r.get("enabled", True)),
                    "target_type": target_type,
                    "system_field": system_field if target_type == "system" else None,
                    "field_id": field_id if target_type == "custom" else None,
                    "field_name": str(r.get("field_name") or "").strip()[:120],
                    "field_type": field_type,
                    "instruction": str(r.get("instruction") or "").strip()[:400],
                    "policy": policy,
                    "append_separator": append_separator[:20],
                }
            )

    return {
        "enabled": bool(raw.get("enabled", False)),
        "auto_apply": bool(raw.get("auto_apply", True)),
        "only_meaningful": bool(raw.get("only_meaningful", True)),
        "disabled_pipeline_ids": disabled_pipes,
        "rules": rules,
    }


def serialize_lead_fields_config(cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Converts normalized lead_fields_config (snake_case) to camelCase DTO dict."""
    norm = get_lead_fields_config(cfg)
    return {
        "enabled": norm["enabled"],
        "autoApply": norm["auto_apply"],
        "onlyMeaningful": norm["only_meaningful"],
        "disabledPipelineIds": list(norm["disabled_pipeline_ids"]),
        "rules": [
            {
                "id": r["id"],
                "enabled": r["enabled"],
                "targetType": r["target_type"],
                "systemField": r["system_field"],
                "fieldId": r["field_id"],
                "fieldName": r["field_name"],
                "fieldType": r["field_type"],
                "instruction": r["instruction"],
                "policy": r["policy"],
                "appendSeparator": r["append_separator"],
            }
            for r in norm["rules"]
        ],
    }


def _get_active_lead_field_rules(
    lead_fields_cfg: Dict[str, Any],
    lead_pipeline_id: Optional[int],
) -> List[Dict[str, Any]]:
    if not lead_fields_cfg.get("enabled"):
        return []
    disabled_pipes = lead_fields_cfg.get("disabled_pipeline_ids") or []
    if lead_pipeline_id is not None and lead_pipeline_id in disabled_pipes:
        return []
    return [r for r in (lead_fields_cfg.get("rules") or []) if r.get("enabled")]


async def _load_fresh_custom_fields_by_ext_id(
    session: AsyncSession,
    account_id: int,
    field_ids: List[int],
) -> Dict[int, CustomFieldDefinition]:
    if not field_ids:
        return {}
    ext_ids = [str(fid) for fid in set(field_ids)]
    rows = (
        await session.execute(
            select(CustomFieldDefinition)
            .where(
                CustomFieldDefinition.account_id == account_id,
                CustomFieldDefinition.external_id.in_(ext_ids),
            )
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    result: Dict[int, CustomFieldDefinition] = {}
    for cf in rows:
        if cf.external_id and str(cf.external_id).isdigit():
            result[int(cf.external_id)] = cf
    return result


def _is_placeholder_string(s: str) -> bool:
    return not s or s.lower() in _EMPTY_PLACEHOLDERS


def _extract_previous_lead_field_value(lead: Lead, rule: Dict[str, Any]) -> Tuple[Any, bool]:
    """Returns (previous_value, is_empty) from fresh Lead row.

    - For price: None or <= 0 is considered empty.
    - For numeric: 0 IS a filled value.
    - For checkbox: False/True IS a filled value; only None/""/[] is empty.
    """
    target_type = rule.get("target_type")
    if target_type == "system":
        sys_field = rule.get("system_field")
        if sys_field == "name":
            val = lead.name
            if val is None or str(val).strip() == "":
                return None, True
            return str(val).strip(), False
        if sys_field == "price":
            val = lead.price
            if val is None:
                return None, True
            try:
                num = float(val)
            except (TypeError, ValueError):
                return None, True
            if not math.isfinite(num) or num <= 0:
                return None, True
            return (int(num) if num.is_integer() else num), False
        return None, True

    field_id = rule.get("field_id")
    if field_id is None or not isinstance(lead.custom_fields, list):
        return None, True

    fid_str = str(field_id)
    for cf in lead.custom_fields:
        if not isinstance(cf, dict):
            continue
        if str(cf.get("id")) != fid_str:
            continue
        raw_vals = cf.get("values")
        if not isinstance(raw_vals, list) or not raw_vals:
            return None, True
        cleaned: List[Any] = []
        for item in raw_vals:
            v = item.get("value") if isinstance(item, dict) else item
            if v is None:
                continue
            if isinstance(v, bool):
                cleaned.append(v)
            elif isinstance(v, (int, float)):
                cleaned.append(v)
            elif str(v).strip() != "":
                cleaned.append(str(v).strip())
        if not cleaned:
            return None, True
        if rule.get("field_type") == "multiselect":
            return cleaned, False
        return cleaned[0], False

    return None, True


def _parse_positive_int_price(raw_value: Any) -> Optional[int]:
    if isinstance(raw_value, bool):
        return None
    if isinstance(raw_value, (int, float)):
        if not math.isfinite(raw_value):
            return None
        val = int(round(raw_value))
        return val if val > 0 else None
    if isinstance(raw_value, str):
        s = raw_value.strip()
        if _is_placeholder_string(s):
            return None
        # Keep digits, spaces, commas, dots, minus sign
        cleaned = re.sub(r"[^\d.,\-\s]", "", s).strip()
        if not cleaned or "-" in cleaned:
            return None
        # Remove spaces used as thousand separators
        cleaned = cleaned.replace(" ", "").replace("\u00a0", "")
        # Handle mixed/repeated separators
        if "," in cleaned and "." in cleaned:
            if cleaned.rfind(",") > cleaned.rfind("."):
                # 1.500,50 -> 1500.50
                cleaned = cleaned.replace(".", "").replace(",", ".")
            else:
                # 1,500.50 -> 1500.50
                cleaned = cleaned.replace(",", "")
        elif cleaned.count(",") > 1:
            cleaned = cleaned.replace(",", "")
        elif cleaned.count(".") > 1:
            cleaned = cleaned.replace(".", "")
        elif "," in cleaned:
            parts = cleaned.split(",")
            if len(parts) == 2 and len(parts[1]) == 3 and parts[0].isdigit():
                cleaned = parts[0] + parts[1]
            else:
                cleaned = cleaned.replace(",", ".")
        elif "." in cleaned:
            parts = cleaned.split(".")
            if len(parts) == 2 and len(parts[1]) == 3 and parts[0].isdigit() and len(parts[0]) >= 1:
                cleaned = parts[0] + parts[1]
        try:
            num = float(cleaned)
        except ValueError:
            return None
        if not math.isfinite(num):
            return None
        val = int(round(num))
        return val if val > 0 else None
    return None


def _parse_numeric_value(raw_value: Any) -> Optional[int | float]:
    if isinstance(raw_value, bool):
        return None
    if isinstance(raw_value, int):
        return raw_value
    if isinstance(raw_value, float):
        if not math.isfinite(raw_value):
            return None
        return int(raw_value) if raw_value.is_integer() else raw_value
    if isinstance(raw_value, str):
        s = raw_value.strip()
        if _is_placeholder_string(s):
            return None
        cleaned = s.replace(" ", "").replace("\u00a0", "").replace(",", ".")
        try:
            num = float(cleaned)
        except ValueError:
            return None
        if not math.isfinite(num):
            return None
        return int(num) if num.is_integer() else num
    return None


def _parse_date_to_timestamp(raw_value: Any, field_type: str, tz_name: Optional[str]) -> Tuple[Optional[int], Optional[str]]:
    if isinstance(raw_value, bool):
        return None, None
    tz: Any = timezone.utc
    if tz_name:
        try:
            tz = ZoneInfo(tz_name)
        except Exception:
            tz = timezone.utc

    dt: Optional[datetime] = None
    if isinstance(raw_value, (int, float)):
        if math.isfinite(raw_value) and raw_value > 0:
            try:
                dt = datetime.fromtimestamp(float(raw_value), tz=tz)
            except (OverflowError, OSError, ValueError):
                return None, None
    elif isinstance(raw_value, str):
        s = raw_value.strip()
        if _is_placeholder_string(s):
            return None, None
        try:
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        except ValueError:
            for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d", "%d.%m.%Y %H:%M", "%d.%m.%Y"):
                try:
                    dt = datetime.strptime(s, fmt)
                    break
                except ValueError:
                    continue
        if dt is not None and dt.tzinfo is None:
            dt = dt.replace(tzinfo=tz)

    if dt is None:
        return None, None

    ts = int(dt.timestamp())
    local_dt = dt.astimezone(tz)
    display = local_dt.strftime("%Y-%m-%d %H:%M") if field_type == "date_time" else local_dt.strftime("%Y-%m-%d")
    return ts, display


def _coerce_lead_field_value(
    raw_value: Any,
    *,
    target_type: str,
    system_field: Optional[str],
    field_type: str,
    enums: Optional[List[Dict[str, Any]]],
    tz_name: Optional[str],
) -> Tuple[bool, Any, Any, Optional[str]]:
    """Validates and coerces an LLM-extracted value into AmoCRM PATCH format.

    Returns (ok, amo_value, display_value, error_code).
    For system fields amo_value is scalar (str/int).
    For custom fields amo_value is the list for custom_fields_values[i]["values"].
    """
    if raw_value is None:
        return False, None, None, "not_mentioned_in_call"

    # Special handling for checkbox BEFORE empty-placeholder filter because "нет"/"yo'q" mean False
    if target_type == "custom" and field_type == "checkbox":
        if isinstance(raw_value, bool):
            return True, [{"value": raw_value}], raw_value, None
        if isinstance(raw_value, (int, float)):
            if not math.isfinite(raw_value):
                return False, None, None, "invalid_boolean"
            if raw_value == 1:
                return True, [{"value": True}], True, None
            if raw_value == 0:
                return True, [{"value": False}], False, None
            return False, None, None, "invalid_boolean"
        if isinstance(raw_value, str):
            low = raw_value.strip().lower()
            if not low:
                return False, None, None, "not_mentioned_in_call"
            if low in _BOOL_TRUE_VALUES:
                return True, [{"value": True}], True, None
            if low in _BOOL_FALSE_VALUES:
                return True, [{"value": False}], False, None
            if low in _EMPTY_PLACEHOLDERS:
                return False, None, None, "not_mentioned_in_call"
        return False, None, None, "invalid_boolean"

    if isinstance(raw_value, str) and _is_placeholder_string(raw_value.strip()):
        return False, None, None, "not_mentioned_in_call"
    if isinstance(raw_value, list):
        non_empty = [
            x for x in raw_value
            if x is not None and not (isinstance(x, str) and _is_placeholder_string(x.strip()))
        ]
        if not non_empty:
            return False, None, None, "not_mentioned_in_call"
        raw_value = non_empty

    if target_type == "system":
        if system_field == "name":
            if isinstance(raw_value, (dict, list, bool)):
                return False, None, None, "invalid_value"
            s = str(raw_value).strip()[:255]
            if _is_placeholder_string(s):
                return False, None, None, "not_mentioned_in_call"
            return True, s, s, None
        if system_field == "price":
            price_val = _parse_positive_int_price(raw_value)
            if price_val is None:
                return False, None, None, "invalid_price"
            return True, price_val, price_val, None
        return False, None, None, "unsupported_field_type"

    if field_type in ("text", "textarea"):
        if isinstance(raw_value, (dict, list, bool)):
            return False, None, None, "invalid_value"
        s = str(raw_value).strip()[:4000]
        if _is_placeholder_string(s):
            return False, None, None, "not_mentioned_in_call"
        return True, [{"value": s}], s, None

    if field_type == "url":
        if not isinstance(raw_value, str):
            return False, None, None, "invalid_url"
        s = raw_value.strip()
        if _is_placeholder_string(s):
            return False, None, None, "not_mentioned_in_call"
        parsed = urlparse(s)
        if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
            return False, None, None, "invalid_url"
        return True, [{"value": s}], s, None

    if field_type == "numeric":
        num = _parse_numeric_value(raw_value)
        if num is None:
            return False, None, None, "invalid_numeric"
        return True, [{"value": num}], num, None

    if field_type in ("date", "date_time"):
        ts, display = _parse_date_to_timestamp(raw_value, field_type, tz_name)
        if ts is None:
            return False, None, None, "invalid_date"
        return True, [{"value": ts}], display, None

    if field_type in ("select", "multiselect"):
        enum_map: Dict[str, Tuple[int, str]] = {}
        for e in (enums or []):
            if not isinstance(e, dict):
                continue
            eid = e.get("id")
            eval_str = e.get("value")
            if eid is None or eval_str is None:
                continue
            try:
                eid_int = int(eid)
            except (TypeError, ValueError):
                continue
            label_str = str(eval_str).strip()
            if label_str:
                enum_map[label_str.lower()] = (eid_int, label_str)

        if not enum_map:
            return False, None, None, "invalid_enum_value"

        if field_type == "select":
            candidate = raw_value[0] if isinstance(raw_value, list) and len(raw_value) == 1 else raw_value
            if isinstance(candidate, (dict, list, bool)):
                return False, None, None, "invalid_enum_value"
            key = str(candidate).strip().lower()
            if key in enum_map:
                eid_int, label_str = enum_map[key]
                return True, [{"enum_id": eid_int}], label_str, None
            return False, None, None, "invalid_enum_value"

        # multiselect
        candidates: List[str] = []
        if isinstance(raw_value, list):
            for x in raw_value:
                if isinstance(x, (dict, list, bool)):
                    continue
                sx = str(x).strip()
                if sx and not _is_placeholder_string(sx):
                    candidates.append(sx)
        elif isinstance(raw_value, str):
            whole = raw_value.strip()
            if whole.lower() in enum_map:
                candidates = [whole]
            else:
                candidates = [part.strip() for part in whole.split(",") if part.strip()]
        else:
            return False, None, None, "invalid_enum_value"

        matched: List[Tuple[int, str]] = []
        seen_ids: set[int] = set()
        for c in candidates:
            hit = enum_map.get(c.lower())
            if hit and hit[0] not in seen_ids:
                seen_ids.add(hit[0])
                matched.append(hit)
        if not matched:
            return False, None, None, "invalid_enum_value"
        return (
            True,
            [{"enum_id": eid} for eid, _ in matched],
            [lbl for _, lbl in matched],
            None,
        )

    return False, None, None, "unsupported_field_type"


def ensure_webhook_secret(account: Account, *, force_regenerate: bool = False) -> str:
    secret = str(account.webhook_secret or "").strip()
    if not secret or force_regenerate:
        secret = secrets.token_urlsafe(24)
        account.webhook_secret = secret
    cfg = account.call_pins_settings or {}
    if "webhook_secret" in cfg:
        cleaned = dict(cfg)
        cleaned.pop("webhook_secret", None)
        account.call_pins_settings = cleaned
        flag_modified(account, "call_pins_settings")
    return secret


def _format_duration_mmss(seconds: Optional[int]) -> str:
    sec = max(0, int(seconds or 0))
    m, s = divmod(sec, 60)
    return f"{m}:{s:02d}"


def _resolve_note_language(pin_data: Dict[str, Any], output_language: str) -> str:
    norm_out = normalize_output_language(output_language)
    if norm_out in ("ru", "uz"):
        return norm_out
    detected = str(pin_data.get("language") or "").strip().lower()
    if detected.startswith("uz"):
        return "uz"
    return "ru"


def _resolve_field_label(spec: Dict[str, str], lang: str) -> str:
    key = spec["key"]
    raw_label = str(spec.get("label") or key).strip()
    pair = _PRESET_LABEL_PAIRS.get((key, raw_label.lower()))
    if pair and lang in ("ru", "uz"):
        return pair[lang]
    return raw_label


def format_pin_note(
    pin_data: Dict[str, Any],
    call_meta: Dict[str, Any],
    template_fields: Optional[List[Dict[str, str]]] = None,
    output_language: str = "auto",
) -> str:
    """Formats AI call pin JSON into a crisp, localized BMP-safe plain-text note for AmoCRM."""
    fields_spec = template_fields or DEFAULT_TEMPLATE_FIELDS
    lang = _resolve_note_language(pin_data, output_language)
    ui = _LOCALIZED_UI[lang]

    title = str(pin_data.get("title") or ("Qo'ng'iroq natijasi" if lang == "uz" else "Итоги звонка")).strip()
    summary = str(pin_data.get("summary") or "").strip()
    fields = pin_data.get("fields") if isinstance(pin_data.get("fields"), dict) else {}
    custom_extracted = pin_data.get("custom_extracted") if isinstance(pin_data.get("custom_extracted"), list) else []

    direction = call_meta.get("direction")
    dir_label = ui["in"] if direction == "in" else (ui["out"] if direction == "out" else ui["unknown"])
    dur_str = _format_duration_mmss(call_meta.get("duration_seconds"))
    manager_name = str(call_meta.get("manager_name") or "").strip()
    call_date_str = str(call_meta.get("call_date_str") or "").strip()

    header_meta_parts = [dir_label, dur_str]
    if call_date_str:
        header_meta_parts.append(call_date_str)
    if manager_name:
        header_meta_parts.append(manager_name)

    lines = [
        f"▪ {ui['tag']} {title}",
        " | ".join(header_meta_parts),
        "────────────────────────",
    ]
    if summary:
        lines.append(summary)
        lines.append("")

    for spec in fields_spec:
        key = spec["key"]
        label = _resolve_field_label(spec, lang)
        val = str(fields.get(key) or "").strip()
        if not val or val.lower() in ("null", "none", "n/a", "нет данных", "ma'lumot yo'q", "-", "—"):
            continue
        symbol = _FIELD_SYMBOLS.get(key, "•")
        lines.append(f"{symbol} {label}: {val}")

    extra_lines: List[str] = []
    for item in custom_extracted:
        if not isinstance(item, dict):
            continue
        lbl = str(item.get("label") or "").strip()
        val = str(item.get("value") or "").strip()
        if lbl and val and val.lower() not in ("null", "none", "-", "—"):
            extra_lines.append(f"• {lbl}: {val}")
    if extra_lines:
        lines.append("")
        lines.append(f"{ui['extra']}:")
        lines.extend(extra_lines)

    lines.append("────────────────────────")
    lines.append(ui["footer"])
    return "\n".join(lines).strip()


def _build_pin_prompt(
    template_fields: List[Dict[str, str]],
    output_language: str,
    custom_prompt: Optional[str],
    company_context: Optional[str],
    lead_field_rules: Optional[List[Dict[str, Any]]] = None,
    custom_fields_map: Optional[Dict[int, CustomFieldDefinition]] = None,
) -> str:
    norm_lang = normalize_output_language(output_language)
    if norm_lang == "ru":
        lang_rule = (
            'OUTPUT LANGUAGE: Write ALL extracted text fields ("title", "summary", "fields" values, '
            '"custom_extracted" labels/values, and "skip_reason" if any) strictly in Russian. '
            'Set "language": "ru".'
        )
    elif norm_lang == "uz":
        lang_rule = (
            'OUTPUT LANGUAGE: Write ALL extracted text fields ("title", "summary", "fields" values, '
            '"custom_extracted" labels/values, and "skip_reason" if any) strictly in Uzbek using the Latin '
            'alphabet (O\'zbek tili lotin alifbosida). Do NOT use Cyrillic Uzbek. '
            'Set "language": "uz".'
        )
    else:
        lang_rule = (
            'OUTPUT LANGUAGE (AUTO): Detect the dominant language of the conversation ("ru" for Russian, '
            '"uz" for Uzbek). For mixed Uzbek-Russian (code-switching) calls, pick whichever language carries '
            'most of the dialogue. Write ALL extracted text fields in that single language — if Uzbek, use '
            'strictly Uzbek Latin script (O\'zbek lotin). Set "language" to "ru" or "uz".'
        )

    fields_lines = []
    for f in template_fields:
        hint = f.get("instruction") or f.get("label") or f["key"]
        fields_lines.append(
            f'    {json.dumps(f["key"], ensure_ascii=False)}: {json.dumps(hint, ensure_ascii=False)}'
        )
    fields_desc = ",\n".join(fields_lines)

    company_block = (
        f"\nCOMPANY CONTEXT:\n{company_context.strip()}\n"
        if company_context and company_context.strip()
        else ""
    )
    extra_block = (
        f"\nADDITIONAL COMPANY INSTRUCTIONS:\n{custom_prompt.strip()}\n"
        if custom_prompt and custom_prompt.strip()
        else ""
    )

    lead_fields_block = ""
    lead_fields_schema_part = ""
    if lead_field_rules:
        cf_map = custom_fields_map or {}
        rule_lines: List[str] = []
        schema_lines: List[str] = []
        for r in lead_field_rules:
            r_id = r["id"]
            label = r.get("field_name") or r.get("system_field") or r_id
            ftype = r.get("field_type") or "text"
            instruction = r.get("instruction") or ""
            target_type = r.get("target_type")
            extra_type_hint = ""
            if target_type == "system" and r.get("system_field") == "price":
                ftype = "price (positive integer)"
                extra_type_hint = " Return a plain positive number without currency symbols, or null if not stated."
            elif target_type == "custom" and r.get("field_id") is not None:
                cf = cf_map.get(int(r["field_id"]))
                if cf and not cf.is_archived:
                    ftype = cf.field_type
                    label = label or cf.name
                    if cf.field_type in ("select", "multiselect"):
                        enum_vals = [
                            str(e.get("value")).strip()
                            for e in (cf.enums or [])
                            if isinstance(e, dict) and e.get("value") is not None and str(e.get("value")).strip()
                        ]
                        if enum_vals:
                            allowed_json = json.dumps(enum_vals, ensure_ascii=False)
                            if cf.field_type == "select":
                                extra_type_hint = f" Return EXACTLY one string from {allowed_json}, or null if unclear."
                            else:
                                extra_type_hint = f" Return a JSON array of exact strings from {allowed_json}, or null if none apply."
                else:
                    # Skip archived/missing custom fields from prompt instructions
                    continue

            if ftype == "date":
                extra_type_hint = " Return ISO date YYYY-MM-DD anchored to the CALL CONTEXT date and timezone, or null."
            elif ftype == "date_time":
                extra_type_hint = " Return ISO datetime YYYY-MM-DD HH:MM anchored to the CALL CONTEXT date and timezone, or null."
            elif ftype == "checkbox":
                extra_type_hint = " Return boolean true or false, or null if not discussed."
            elif ftype == "numeric":
                extra_type_hint = " Return a JSON number, or null."
            elif ftype == "url":
                extra_type_hint = " Return a full http:// or https:// URL, or null."

            hint_text = f" — {instruction}" if instruction else ""
            rule_lines.append(
                f"- rule_id={json.dumps(r_id, ensure_ascii=False)}, label={json.dumps(label, ensure_ascii=False)}, type={ftype}{hint_text}{extra_type_hint}"
            )
            schema_lines.append(f'    {json.dumps(r_id, ensure_ascii=False)}: null')

        if rule_lines:
            lead_fields_block = (
                '\nLEAD CARD FIELDS TO EXTRACT ("lead_fields"):\n'
                "Extract ALL listed deal card fields directly from the call even if they might already be filled in the CRM. "
                "Return null for any field not explicitly mentioned in the call — NEVER guess, fabricate, or emit placeholders like \"не указано\", \"нет данных\", \"n/a\", \"-\".\n"
                + "\n".join(rule_lines)
                + "\n"
            )
            lead_fields_schema_part = ",\n  \"lead_fields\": {\n" + ",\n".join(schema_lines) + "\n  }"

    return f"""You are a precise CRM call-note extractor for sales teams.
Listen carefully to the call audio and produce a concise, structured summary card ("AI Call Pin") to be saved directly inside the CRM deal timeline.

MULTILINGUAL AUDIO HANDLING:
- Calls commonly happen in Uzbek, Russian, or mixed Uzbek-Russian (code-switching within the same sentence). Understand all three fluently.

{lang_rule}

STRICT ACCURACY & ANTI-HALLUCINATION RULES:
1. Extract ONLY facts explicitly spoken in the call. Never invent, guess, or embellish.
2. Preserve all exact numbers, prices, currencies, percentages, dates, times, addresses, product names, person names, and phone numbers faithfully.
3. If a field was not discussed in the call, set its value to null.
4. Keep every field crisp, factual, and scannable (no fluff, no markdown like **bold**, ###, or bullet asterisks).
5. Use "custom_extracted" ONLY for critical concrete facts that do not fit any configured field (max 3 items, otherwise []).
6. For date/date_time (and any date-like field such as next_step_date), ALWAYS resolve relative expressions ("tomorrow", "on Sunday", "in 2 days") and dates without a year ("29 December", "6 February") using the CALL CONTEXT call date/time and timezone; when no year is spoken, choose the nearest upcoming date on or after the call date (unless clearly referring to a past event).

MEANINGFULNESS CHECK ("is_meaningful"):
- Set false ONLY for voicemail, robocall, wrong number, silence, dropped call, or pure "busy, call back later" with zero substantive info.
- Set true whenever there is a real conversation about a product, service, pricing, issue, order, appointment, or agreement.
{company_block}{extra_block}{lead_fields_block}
RETURN STRICT JSON ONLY matching this exact schema:
{{
  "language": "ru",
  "is_meaningful": true,
  "skip_reason": null,
  "title": "Short factual headline (max 70 characters)",
  "summary": "1-2 concise sentences capturing the essence and outcome of the call",
  "fields": {{
{fields_desc}
  }},
  "custom_extracted": [
    {{"label": "Optional extra fact label", "value": "Exact value"}}
  ]{lead_fields_schema_part}
}}"""


def _build_call_context_block(
    call: QcCallEvaluation,
    account_tz_name: Optional[str],
) -> str:
    raw_tz = str(account_tz_name or "").strip()
    tz_label = "UTC"
    tz: Any = timezone.utc
    if raw_tz:
        try:
            tz = ZoneInfo(raw_tz)
            tz_label = raw_tz
        except Exception:
            tz = timezone.utc
            tz_label = "UTC"

    base_dt = call.call_date
    if base_dt is None:
        base_dt = datetime.now(timezone.utc)
    elif base_dt.tzinfo is None:
        base_dt = base_dt.replace(tzinfo=timezone.utc)

    local_dt = base_dt.astimezone(tz)
    dt_str = local_dt.strftime("%Y-%m-%d %H:%M")
    weekday = local_dt.strftime("%A")
    direction = str(call.call_direction or "").strip() or "unknown"
    duration_sec = int(call.duration_seconds or 0)

    return (
        'CALL CONTEXT (anchor all relative dates like "tomorrow", "Sunday", or day+month without a year to this timestamp):\n'
        f"- Call date/time: {dt_str} ({weekday}), timezone: {tz_label}\n"
        f"- Direction: {direction} | Duration: {duration_sec}s"
    )


def _format_transcript_for_llm(
    segments: Any,
    speaker_map: Any,
    raw_text: Optional[str],
) -> str:
    """Formats speaker-labeled transcript segments for LLM consumption, falling back to raw_text."""
    if isinstance(segments, list) and segments:
        smap = speaker_map if isinstance(speaker_map, dict) else {}
        lines: List[str] = []
        for seg in segments:
            if not isinstance(seg, dict):
                continue
            seg_text = str(seg.get("text") or "").strip()
            if not seg_text:
                continue
            raw_spk = seg.get("speakerRaw") or seg.get("speaker")
            mapped_role = smap.get(str(raw_spk)) if raw_spk is not None else None
            speaker_label = str(mapped_role or seg.get("role") or raw_spk or "speaker").strip()
            prefix = ""
            if seg.get("startSec") is not None:
                try:
                    start_sec = int(max(0.0, float(seg.get("startSec"))))
                    mm, ss = divmod(start_sec, 60)
                    prefix = f"[{mm:02d}:{ss:02d}] "
                except (TypeError, ValueError):
                    prefix = ""
            lines.append(f"{prefix}{speaker_label}: {seg_text}")
        if lines:
            return "\n".join(lines)
    return str(raw_text or "").strip()


async def _execute_gemini_request(
    *,
    api_key: str,
    model_name: str,
    payload: Dict[str, Any],
    max_retries: int = 3,
) -> Dict[str, Any]:
    clean_model = validate_gemini_model_name(model_name, default="gemini-2.5-flash")

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
    }

    client = await _get_gemini_client()
    last_err = ""
    for attempt in range(max_retries):
        await acquire_gemini_slot()
        try:
            resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code == 200:
                parsed = _parse_json_response(resp.json())
                if not parsed or not isinstance(parsed, dict):
                    raise ValueError("Gemini returned empty or invalid JSON object")
                return parsed

            body_preview = resp.text[:400]
            last_err = f"Gemini HTTP {resp.status_code}: {body_preview}"
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_retries - 1:
                await asyncio.sleep(2.0 * (attempt + 1))
                continue
            raise RuntimeError(last_err)
        except RuntimeError:
            raise
        except Exception as e:
            last_err = str(e)
            if attempt < max_retries - 1:
                await asyncio.sleep(2.0 * (attempt + 1))
                continue
            raise RuntimeError(f"Gemini request failed: {last_err}") from e

    raise RuntimeError(last_err or "Gemini request exhausted retries")


async def _call_gemini_audio(
    *,
    api_key: str,
    model_name: str,
    system_prompt: str,
    audio_bytes: bytes,
    mime_type: str = "audio/mp3",
    call_context: str = "",
    max_retries: int = 3,
) -> Dict[str, Any]:
    gemini_mime = "audio/mp4" if mime_type == "audio/m4a" else mime_type
    b64 = base64.b64encode(audio_bytes).decode("utf-8")
    ctx_block = f"{call_context.strip()}\n\n" if call_context and call_context.strip() else ""
    user_text = (
        f"{ctx_block}"
        "Listen to this call recording and extract the structured AI Call Pin JSON strictly following the system instructions."
    )

    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"inlineData": {"mimeType": gemini_mime, "data": b64}},
                    {"text": user_text},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    return await _execute_gemini_request(
        api_key=api_key,
        model_name=model_name,
        payload=payload,
        max_retries=max_retries,
    )


def _build_transcript_system_prompt(system_prompt: str) -> str:
    transcript_system_prompt = re.sub(
        r"listen\s+(?:carefully\s+)?to\s+the\s+call\s+audio",
        "read the call transcript carefully",
        system_prompt,
        flags=re.IGNORECASE,
    )
    return (
        f"{transcript_system_prompt}\n\n"
        "Note: You are evaluating a speaker-labeled text transcript (not audio). "
        "Extract facts strictly from the dialogue text."
    )


async def _call_gemini_transcript(
    *,
    api_key: str,
    model_name: str,
    system_prompt: str,
    transcript_text: str,
    call_context: str = "",
    max_retries: int = 3,
) -> Dict[str, Any]:
    transcript_system_prompt = _build_transcript_system_prompt(system_prompt)
    ctx_block = f"{call_context.strip()}\n\n" if call_context and call_context.strip() else ""
    user_text = (
        "Read this call transcript carefully and extract the structured "
        "AI Call Pin JSON strictly following the system instructions.\n\n"
        f"{ctx_block}"
        f"TRANSCRIPT:\n{transcript_text}"
    )

    payload = {
        "systemInstruction": {"parts": [{"text": transcript_system_prompt}]},
        "contents": [
            {
                "role": "user",
                "parts": [{"text": user_text}],
            }
        ],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    return await _execute_gemini_request(
        api_key=api_key,
        model_name=model_name,
        payload=payload,
        max_retries=max_retries,
    )


async def _call_openai_transcript(
    *,
    api_key: str,
    model_name: str,
    system_prompt: str,
    transcript_text: str,
    call_context: str = "",
    max_retries: int = 3,
) -> Dict[str, Any]:
    transcript_system_prompt = _build_transcript_system_prompt(system_prompt)
    ctx_block = f"{call_context.strip()}\n\n" if call_context and call_context.strip() else ""
    user_text = (
        "Read this call transcript carefully and extract the structured "
        "AI Call Pin JSON strictly following the system instructions.\n\n"
        f"{ctx_block}"
        f"TRANSCRIPT:\n{transcript_text}"
    )

    return await openai_chat_json(
        api_key=api_key,
        model_name=normalize_openai_model(model_name),
        system_prompt=transcript_system_prompt,
        user_text=user_text,
        temperature=0.1,
        reasoning_effort="low",
        max_retries=max_retries,
    )


async def _enqueue_pin_outbox(
    session: AsyncSession,
    pin: CallPin,
    lead: Lead,
    *,
    manual_suffix: Optional[str] = None,
) -> Optional[CrmOutbox]:
    if not lead or not lead.external_id or not pin.formatted_note:
        return None

    idem_key = f"call_pin:{pin.account_id}:{pin.external_call_id}"
    if manual_suffix:
        idem_key = f"{idem_key}:{manual_suffix}"

    now = datetime.now(timezone.utc)
    inserted_id = (
        await session.execute(
            pg_insert(CrmOutbox)
            .values(
                account_id=pin.account_id,
                action_type="add_lead_note",
                target_entity="leads",
                target_external_id=str(lead.external_id),
                lead_id=lead.id,
                idempotency_key=idem_key,
                payload={"text": pin.formatted_note},
                status="pending",
                attempts=0,
                max_attempts=5,
                source_module="call_pins",
                source_ref_id=pin.id,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing(index_elements=["idempotency_key"])
            .returning(CrmOutbox.id)
        )
    ).scalar_one_or_none()

    if inserted_id is not None:
        outbox = (
            await session.execute(select(CrmOutbox).where(CrmOutbox.id == inserted_id))
        ).scalar_one()
        pin.outbox_id = outbox.id
        pin.updated_at = now
        await session.execute(
            text("SELECT pg_notify('crm_outbox_new', :p)"),
            {"p": json.dumps({"outbox_id": outbox.id, "account_id": pin.account_id})},
        )
        return outbox

    existing = (
        await session.execute(
            select(CrmOutbox)
            .where(CrmOutbox.idempotency_key == idem_key)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if not existing:
        return None

    should_notify = False
    if existing.status == "failed" and manual_suffix is None:
        existing.status = "pending"
        existing.attempts = 0
        existing.next_retry_at = None
        existing.last_error = None
        existing.processing_started_at = None
        existing.payload = {"text": pin.formatted_note}
        existing.updated_at = now
        should_notify = True
    pin.outbox_id = existing.id
    if should_notify:
        await session.execute(
            text("SELECT pg_notify('crm_outbox_new', :p)"),
            {"p": json.dumps({"outbox_id": existing.id, "account_id": pin.account_id})},
        )
    return existing


async def _apply_lead_fields_and_enqueue(
    session: AsyncSession,
    account: Account,
    pin: CallPin,
    *,
    lead_id: Optional[int],
    is_meaningful: bool,
    is_manual: bool = False,
    force_overwrite: bool = False,
    manual_suffix: Optional[str] = None,
) -> Tuple[Optional[CrmOutbox], Optional[Dict[str, Any]]]:
    """Evaluates extracted lead_fields against fresh DB Lead/CustomFieldDefinition and enqueues PATCH outbox."""
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    cfg = dict(account.call_pins_settings or {})
    lf_cfg = get_lead_fields_config(cfg)

    def _finish_skip(reason: str, items: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
        data: Dict[str, Any] = {
            "status": "skipped",
            "error": reason,
            "is_manual": is_manual,
            "force_overwrite": force_overwrite,
            "items": items or [],
            "updated_at": now_iso,
        }
        pin.fields_update_data = data
        flag_modified(pin, "fields_update_data")
        pin.updated_at = now
        return data

    if not lf_cfg["enabled"]:
        if not is_manual:
            return None, None
        return None, _finish_skip("disabled")

    if not is_manual and not lf_cfg["auto_apply"]:
        return None, _finish_skip("auto_apply_disabled")

    if not lead_id:
        return None, _finish_skip("no_lead")

    # Always re-read fresh Lead state so concurrent crm_sync webhooks are respected
    lead = (
        await session.execute(
            select(Lead)
            .where(Lead.id == lead_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if not lead or not lead.external_id:
        return None, _finish_skip("no_lead")

    if lf_cfg["only_meaningful"] and not is_meaningful:
        return None, _finish_skip("not_meaningful")

    disabled_pipes = lf_cfg.get("disabled_pipeline_ids") or []
    if lead.pipeline_id is not None and lead.pipeline_id in disabled_pipes:
        return None, _finish_skip("pipeline_disabled")

    enabled_rules = [r for r in (lf_cfg.get("rules") or []) if r.get("enabled")]
    if not enabled_rules:
        if not is_manual:
            return None, None
        return None, _finish_skip("no_enabled_rules")

    custom_field_ids = [
        int(r["field_id"])
        for r in enabled_rules
        if r.get("target_type") == "custom" and r.get("field_id") is not None
    ]
    cf_map = await _load_fresh_custom_fields_by_ext_id(session, account.id, custom_field_ids)

    raw_lead_fields = (
        pin.pin_data.get("lead_fields")
        if isinstance(pin.pin_data, dict) and isinstance(pin.pin_data.get("lead_fields"), dict)
        else {}
    )
    tz_name = str(account.timezone or "").strip() or None

    patch_payload: Dict[str, Any] = {}
    custom_fields_values: List[Dict[str, Any]] = []
    result_items: List[Dict[str, Any]] = []
    queued_indices: List[int] = []

    for rule in enabled_rules:
        rule_id = rule["id"]
        target_type = rule["target_type"]
        sys_field = rule.get("system_field")
        field_id = rule.get("field_id")
        rule_field_name = rule.get("field_name") or ""
        rule_field_type = rule.get("field_type") or "text"
        effective_policy = "overwrite" if force_overwrite else str(rule.get("policy") or "fill_if_empty")
        raw_val = raw_lead_fields.get(rule_id)

        item: Dict[str, Any] = {
            "rule_id": rule_id,
            "target_type": target_type,
            "system_field": sys_field,
            "field_id": field_id,
            "field_name": rule_field_name,
            "field_type": rule_field_type,
            "policy": effective_policy,
            "status": "skipped",
            "reason": None,
            "previous_value": None,
            "extracted_value": raw_val,
            "final_value": None,
        }

        enums: Optional[List[Dict[str, Any]]] = None
        eff_field_type = rule_field_type
        if target_type == "custom":
            cf = cf_map.get(int(field_id)) if field_id is not None else None
            if not cf or cf.is_archived or cf.field_type not in SUPPORTED_LEAD_CUSTOM_FIELD_TYPES:
                item["status"] = "skipped"
                item["reason"] = "field_archived_or_unsupported"
                result_items.append(item)
                continue
            eff_field_type = cf.field_type
            item["field_type"] = eff_field_type
            if not item["field_name"]:
                item["field_name"] = cf.name
            enums = cf.enums if isinstance(cf.enums, list) else None
        elif sys_field not in VALID_SYSTEM_LEAD_FIELDS:
            item["status"] = "skipped"
            item["reason"] = "field_archived_or_unsupported"
            result_items.append(item)
            continue
        else:
            eff_field_type = "text" if sys_field == "name" else "numeric"
            if not item["field_name"]:
                item["field_name"] = "Название сделки" if sys_field == "name" else "Бюджет"

        prev_val, prev_empty = _extract_previous_lead_field_value(lead, {**rule, "field_type": eff_field_type})
        item["previous_value"] = prev_val

        ok, amo_val, display_val, err_code = _coerce_lead_field_value(
            raw_val,
            target_type=target_type,
            system_field=sys_field,
            field_type=eff_field_type,
            enums=enums,
            tz_name=tz_name,
        )
        if not ok:
            if err_code == "not_mentioned_in_call":
                item["status"] = "skipped"
                item["reason"] = "not_mentioned_in_call"
            else:
                item["status"] = "error"
                item["reason"] = err_code
            result_items.append(item)
            continue

        item["extracted_value"] = display_val

        if effective_policy == "append" and (target_type != "custom" or eff_field_type not in ("text", "textarea")):
            effective_policy = "fill_if_empty"
            item["policy"] = effective_policy

        if effective_policy == "fill_if_empty":
            if not prev_empty:
                item["status"] = "skipped"
                item["reason"] = "already_filled_in_crm"
                result_items.append(item)
                continue
            final_amo_val = amo_val
            final_display_val = display_val
        elif effective_policy == "append":
            coerced_str = str(display_val).strip()
            if not prev_empty:
                prev_str = str(prev_val).strip()
                if coerced_str.lower() in prev_str.lower():
                    item["status"] = "skipped"
                    item["reason"] = "already_contains_value"
                    result_items.append(item)
                    continue
                sep = str(rule.get("append_separator") if rule.get("append_separator") is not None else "\n")
                combined = f"{prev_str}{sep}{coerced_str}"[:4000]
                final_amo_val = [{"value": combined}]
                final_display_val = combined
            else:
                final_amo_val = amo_val
                final_display_val = coerced_str
        else:  # overwrite
            final_amo_val = amo_val
            final_display_val = display_val

        if target_type == "system":
            if sys_field == "name":
                patch_payload["name"] = final_amo_val
            elif sys_field == "price":
                patch_payload["price"] = final_amo_val
        else:
            custom_fields_values.append({"field_id": int(field_id), "values": final_amo_val})

        item["final_value"] = final_display_val
        item["status"] = "queued"
        queued_indices.append(len(result_items))
        result_items.append(item)

    if custom_fields_values:
        patch_payload["custom_fields_values"] = custom_fields_values

    if not patch_payload:
        data = {
            "status": "skipped",
            "error": None,
            "is_manual": is_manual,
            "force_overwrite": force_overwrite,
            "items": result_items,
            "updated_at": now_iso,
        }
        pin.fields_update_data = data
        flag_modified(pin, "fields_update_data")
        pin.updated_at = now
        return None, data

    idem_key = f"call_pin_fields:{account.id}:{pin.external_call_id}"
    if manual_suffix:
        idem_key = f"{idem_key}:{manual_suffix}"
    elif is_manual:
        idem_key = f"{idem_key}:manual:{int(time.time() * 1000)}"

    inserted_id = (
        await session.execute(
            pg_insert(CrmOutbox)
            .values(
                account_id=account.id,
                action_type="update_lead_fields",
                target_entity="leads",
                target_external_id=str(lead.external_id),
                lead_id=lead.id,
                idempotency_key=idem_key,
                payload=patch_payload,
                status="pending",
                attempts=0,
                max_attempts=5,
                source_module="call_pins_fields",
                source_ref_id=pin.id,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing(index_elements=["idempotency_key"])
            .returning(CrmOutbox.id)
        )
    ).scalar_one_or_none()

    outbox: Optional[CrmOutbox] = None
    should_notify = False
    if inserted_id is not None:
        outbox = (
            await session.execute(select(CrmOutbox).where(CrmOutbox.id == inserted_id))
        ).scalar_one()
        should_notify = True
    else:
        existing = (
            await session.execute(
                select(CrmOutbox)
                .where(CrmOutbox.idempotency_key == idem_key)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if existing:
            if existing.status == "failed" and not is_manual:
                existing.status = "pending"
                existing.attempts = 0
                existing.next_retry_at = None
                existing.last_error = None
                existing.processing_started_at = None
                existing.payload = patch_payload
                existing.updated_at = now
                should_notify = True
            outbox = existing

    if outbox is None:
        data = {
            "status": "failed",
            "error": "outbox_enqueue_failed",
            "is_manual": is_manual,
            "force_overwrite": force_overwrite,
            "items": result_items,
            "updated_at": now_iso,
        }
        pin.fields_update_data = data
        flag_modified(pin, "fields_update_data")
        pin.updated_at = now
        return None, data

    pin.fields_outbox_id = outbox.id
    if should_notify:
        await session.execute(
            text("SELECT pg_notify('crm_outbox_new', :p)"),
            {"p": json.dumps({"outbox_id": outbox.id, "account_id": account.id})},
        )

    outbox_top_status = "pending"
    if outbox.status == "sent":
        outbox_top_status = "sent"
        for idx in queued_indices:
            result_items[idx]["status"] = "sent"
    elif outbox.status in ("failed", "ambiguous"):
        outbox_top_status = "failed"
        for idx in queued_indices:
            result_items[idx]["status"] = "error"

    data = {
        "status": outbox_top_status,
        "error": outbox.last_error[:500] if (outbox_top_status == "failed" and outbox.last_error) else None,
        "is_manual": is_manual,
        "force_overwrite": force_overwrite,
        "items": result_items,
        "updated_at": now_iso,
    }
    pin.fields_update_data = data
    flag_modified(pin, "fields_update_data")
    pin.updated_at = now
    return outbox, data


async def push_pin_fields_to_crm(
    session: AsyncSession,
    account: Account,
    pin: CallPin,
    *,
    force_overwrite: bool = False,
) -> Dict[str, Any]:
    """Manually enqueues lead field updates from an existing CallPin without re-calling LLM."""
    if not isinstance(pin.pin_data, dict):
        raise HTTPException(status_code=400, detail="Call pin has no extracted data")

    outbox, fields_update_data = await _apply_lead_fields_and_enqueue(
        session,
        account,
        pin,
        lead_id=pin.lead_id,
        is_meaningful=bool(pin.is_meaningful),
        is_manual=True,
        force_overwrite=force_overwrite,
    )
    await session.commit()
    return {
        "ok": True,
        "pinId": pin.id,
        "outboxId": outbox.id if outbox else None,
        "outboxStatus": outbox.status if outbox else None,
        "fieldsUpdateData": fields_update_data,
    }


async def serialize_pins_batch(session: AsyncSession, pins: List[CallPin]) -> List[Dict[str, Any]]:
    if not pins:
        return []

    lead_ids = {p.lead_id for p in pins if p.lead_id}
    outbox_ids = {p.outbox_id for p in pins if p.outbox_id} | {
        p.fields_outbox_id for p in pins if p.fields_outbox_id
    }
    call_ids = {p.call_id for p in pins if p.call_id}

    lead_map: Dict[int, Optional[str]] = {}
    if lead_ids:
        lead_rows = (
            await session.execute(select(Lead.id, Lead.name).where(Lead.id.in_(lead_ids)))
        ).all()
        lead_map = {row[0]: row[1] for row in lead_rows}

    outbox_map: Dict[int, Tuple[Optional[str], Optional[str]]] = {}
    if outbox_ids:
        ob_rows = (
            await session.execute(
                select(CrmOutbox.id, CrmOutbox.status, CrmOutbox.external_result_id).where(
                    CrmOutbox.id.in_(outbox_ids)
                )
            )
        ).all()
        outbox_map = {row[0]: (row[1], row[2]) for row in ob_rows}

    call_map: Dict[int, Tuple[Optional[str], Optional[int], Optional[datetime], Optional[str]]] = {}
    if call_ids:
        c_rows = (
            await session.execute(
                select(
                    QcCallEvaluation.id,
                    QcCallEvaluation.call_direction,
                    QcCallEvaluation.duration_seconds,
                    QcCallEvaluation.call_date,
                    QcCallEvaluation.phone,
                ).where(QcCallEvaluation.id.in_(call_ids))
            )
        ).all()
        call_map = {row[0]: (row[1], row[2], row[3], row[4]) for row in c_rows}

    items: List[Dict[str, Any]] = []
    for pin in pins:
        lead_name = lead_map.get(pin.lead_id) if pin.lead_id else None

        outbox_status = None
        outbox_result_id = None
        if pin.outbox_id and pin.outbox_id in outbox_map:
            outbox_status, outbox_result_id = outbox_map[pin.outbox_id]
        elif pin.external_note_id:
            outbox_status = "sent"

        fields_outbox_status = None
        if pin.fields_outbox_id and pin.fields_outbox_id in outbox_map:
            fields_outbox_status = outbox_map[pin.fields_outbox_id][0]

        call_dir = None
        call_dur = None
        call_date_str = None
        phone = None
        if pin.call_id and pin.call_id in call_map:
            c_dir, c_dur, c_date, c_phone = call_map[pin.call_id]
            call_dir = c_dir
            call_dur = c_dur
            call_date_str = c_date.isoformat() if c_date else None
            phone = c_phone

        pin_lang = None
        if isinstance(pin.pin_data, dict):
            raw_l = str(pin.pin_data.get("language") or "").strip().lower()
            if raw_l.startswith("uz"):
                pin_lang = "uz"
            elif raw_l.startswith("ru"):
                pin_lang = "ru"

        items.append(
            {
                "id": pin.id,
                "accountId": pin.account_id,
                "callId": pin.call_id,
                "externalCallId": pin.external_call_id,
                "leadId": pin.lead_id,
                "leadExternalId": pin.lead_external_id,
                "leadName": lead_name,
                "outboxId": pin.outbox_id,
                "outboxStatus": outbox_status,
                "externalNoteId": pin.external_note_id or outbox_result_id,
                "fieldsOutboxId": pin.fields_outbox_id,
                "fieldsOutboxStatus": fields_outbox_status,
                "fieldsUpdateData": pin.fields_update_data,
                "status": pin.status,
                "skipReason": pin.skip_reason,
                "sourceMode": pin.source_mode,
                "transcriptId": pin.transcript_id,
                "language": pin_lang,
                "title": pin.title,
                "isMeaningful": pin.is_meaningful,
                "pinData": pin.pin_data,
                "formattedNote": pin.formatted_note,
                "aiModel": pin.ai_model,
                "errorMessage": pin.error_message,
                "callDirection": call_dir,
                "callDurationSec": call_dur,
                "callDate": call_date_str,
                "phone": phone,
                "createdAt": pin.created_at.isoformat() if pin.created_at else "",
                "updatedAt": pin.updated_at.isoformat() if pin.updated_at else "",
            }
        )
    return items


async def serialize_pin(session: AsyncSession, pin: CallPin) -> Dict[str, Any]:
    return (await serialize_pins_batch(session, [pin]))[0]


async def generate_pin_for_call(
    session: AsyncSession,
    call_id: int,
    *,
    account_id: Optional[int] = None,
    force: bool = False,
    auto_post_override: Optional[bool] = None,
) -> Tuple[CallPin, Optional[CrmOutbox]]:
    """Independently downloads call audio and generates an AI Call Pin via Gemini. No QC coupling."""
    stmt = select(QcCallEvaluation).where(QcCallEvaluation.id == call_id)
    if account_id is not None:
        stmt = stmt.where(QcCallEvaluation.account_id == account_id)
    call = (await session.execute(stmt)).scalar_one_or_none()
    if not call:
        raise HTTPException(status_code=404, detail="Call not found")

    account = (
        await session.execute(select(Account).where(Account.id == call.account_id))
    ).scalar_one_or_none()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")

    cfg = dict(account.call_pins_settings or {})
    input_source = normalize_input_source(cfg.get("input_source"))
    lead = None
    if call.lead_id:
        lead = (
            await session.execute(select(Lead).where(Lead.id == call.lead_id))
        ).scalar_one_or_none()

    now = datetime.now(timezone.utc)
    stale_threshold = now - timedelta(minutes=STALE_PROCESSING_MINUTES)

    # Race-free insert of CallPin row before atomic claim
    await session.execute(
        pg_insert(CallPin)
        .values(
            account_id=call.account_id,
            call_id=call.id,
            external_call_id=call.external_call_id,
            lead_id=lead.id if lead else None,
            lead_external_id=lead.external_id if lead else None,
            status="pending",
            attempts=0,
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_nothing(index_elements=["account_id", "external_call_id"])
    )
    await session.commit()

    existing_pin = (
        await session.execute(
            select(CallPin).where(
                CallPin.account_id == call.account_id,
                CallPin.external_call_id == call.external_call_id,
            )
        )
    ).scalar_one()

    if force:
        claim_where = and_(
            CallPin.id == existing_pin.id,
            or_(
                CallPin.status.in_(("pending", "skipped", "error", "completed")),
                and_(
                    CallPin.status == "processing",
                    or_(
                        CallPin.processing_started_at.is_(None),
                        CallPin.processing_started_at < stale_threshold,
                    ),
                ),
            ),
        )
    else:
        claim_where = and_(
            CallPin.id == existing_pin.id,
            CallPin.status == "pending",
            or_(
                CallPin.next_retry_at.is_(None),
                CallPin.next_retry_at <= now,
            ),
        )

    claim_res = await session.execute(
        update(CallPin)
        .where(claim_where)
        .values(
            status="processing",
            attempts=func.coalesce(CallPin.attempts, 0) + 1,
            processing_started_at=now,
            next_retry_at=None,
            skip_reason=None,
            error_message=None,
            lead_id=lead.id if lead else CallPin.lead_id,
            lead_external_id=lead.external_id if lead else CallPin.lead_external_id,
            call_id=call.id,
            updated_at=now,
        )
        .returning(CallPin.id)
    )
    claimed_id = claim_res.scalar_one_or_none()
    if claimed_id is None:
        await session.rollback()
        await session.refresh(existing_pin)
        outbox = None
        if existing_pin.outbox_id:
            outbox = (
                await session.execute(select(CrmOutbox).where(CrmOutbox.id == existing_pin.outbox_id))
            ).scalar_one_or_none()
        return existing_pin, outbox

    await session.commit()
    pin = (await session.execute(select(CallPin).where(CallPin.id == claimed_id))).scalar_one()

    transcript_id: Optional[int] = None
    transcript_text: Optional[str] = None
    if input_source == "transcript":
        ct = (
            await session.execute(
                select(CallTranscript)
                .where(
                    CallTranscript.account_id == call.account_id,
                    CallTranscript.external_call_id == call.external_call_id,
                )
                .order_by(CallTranscript.id.desc())
                .limit(1)
            )
        ).scalars().first()
        if ct is None:
            ct = (
                await session.execute(
                    select(CallTranscript)
                    .where(
                        CallTranscript.account_id == call.account_id,
                        CallTranscript.call_id == call.id,
                    )
                    .order_by(CallTranscript.id.desc())
                    .limit(1)
                )
            ).scalars().first()

        if ct is None or ct.status in ("pending", "processing"):
            now_wait = datetime.now(timezone.utc)
            pin.status = "pending"
            pin.attempts = max(0, (pin.attempts or 1) - 1)
            pin.processing_started_at = None
            pin.next_retry_at = now_wait + timedelta(seconds=30)
            pin.updated_at = now_wait
            await session.commit()
            return pin, None

        if ct.status in ("failed", "skipped"):
            now_skip = datetime.now(timezone.utc)
            pin.status = "skipped"
            pin.source_mode = "transcript"
            pin.transcript_id = ct.id
            pin.skip_reason = f"transcript_{ct.status}: {(ct.skip_reason or ct.error_message or '')}"[:1000]
            pin.error_message = ct.error_message
            pin.formatted_note = None
            pin.is_meaningful = False
            pin.processing_started_at = None
            pin.next_retry_at = None
            pin.updated_at = now_skip
            await session.commit()
            return pin, None

        transcript_text = _format_transcript_for_llm(ct.segments, ct.speaker_map, ct.raw_text)
        transcript_id = ct.id
        if not transcript_text:
            now_empty = datetime.now(timezone.utc)
            pin.status = "skipped"
            pin.source_mode = "transcript"
            pin.transcript_id = ct.id
            pin.skip_reason = "transcript_completed_empty"
            pin.error_message = None
            pin.formatted_note = None
            pin.is_meaningful = False
            pin.processing_started_at = None
            pin.next_retry_at = None
            pin.updated_at = now_empty
            await session.commit()
            return pin, None

    ai_provider = (
        normalize_ai_provider(cfg.get("ai_provider"))
        if input_source == "transcript"
        else "gemini"
    )
    encrypted_token = (
        account.openai_encrypted_token
        if ai_provider == "openai"
        else account.ai_encrypted_token
    )
    token_label = "OpenAI API" if ai_provider == "openai" else "AI"

    if not encrypted_token:
        pin.status = "error"
        pin.source_mode = input_source
        pin.transcript_id = transcript_id
        pin.error_message = f"{token_label} token not configured for account"
        pin.processing_started_at = None
        pin.next_retry_at = None
        pin.updated_at = datetime.now(timezone.utc)
        await session.commit()
        return pin, None

    try:
        api_key = decrypt_token(encrypted_token)
    except Exception as e:
        pin.status = "error"
        pin.source_mode = input_source
        pin.transcript_id = transcript_id
        pin.error_message = f"Failed to decrypt {token_label} token: {e}"[:1000]
        pin.processing_started_at = None
        pin.next_retry_at = None
        pin.updated_at = datetime.now(timezone.utc)
        await session.commit()
        return pin, None

    model_name = (
        normalize_openai_model(cfg.get("ai_model"))
        if ai_provider == "openai"
        else _get_effective_model(account, cfg)
    )
    output_language = normalize_output_language(cfg.get("output_language"))
    template_fields = _get_template_fields(cfg)
    lead_fields_cfg = get_lead_fields_config(cfg)
    active_lead_field_rules = _get_active_lead_field_rules(
        lead_fields_cfg,
        lead.pipeline_id if lead else call.pipeline_id,
    )
    prompt_custom_fields_map: Dict[int, CustomFieldDefinition] = {}
    if active_lead_field_rules:
        rule_fids = [
            int(r["field_id"])
            for r in active_lead_field_rules
            if r.get("target_type") == "custom" and r.get("field_id") is not None
        ]
        prompt_custom_fields_map = await _load_fresh_custom_fields_by_ext_id(
            session, account.id, rule_fids
        )
    system_prompt = _build_pin_prompt(
        template_fields=template_fields,
        output_language=output_language,
        custom_prompt=cfg.get("system_prompt"),
        company_context=account.ai_company_context,
        lead_field_rules=active_lead_field_rules,
        custom_fields_map=prompt_custom_fields_map,
    )
    call_context = _build_call_context_block(call, account.timezone)

    try:
        if input_source == "transcript":
            if ai_provider == "openai":
                parsed = await _call_openai_transcript(
                    api_key=api_key,
                    model_name=model_name,
                    system_prompt=system_prompt,
                    transcript_text=transcript_text or "",
                    call_context=call_context,
                )
            else:
                parsed = await _call_gemini_transcript(
                    api_key=api_key,
                    model_name=model_name,
                    system_prompt=system_prompt,
                    transcript_text=transcript_text or "",
                    call_context=call_context,
                )
            pin.source_mode = "transcript"
            pin.transcript_id = transcript_id
        else:
            if not call.recording_url or not call.recording_url.strip().startswith("http"):
                pin.status = "skipped"
                pin.source_mode = "audio"
                pin.skip_reason = "no_recording_url"
                pin.processing_started_at = None
                pin.next_retry_at = None
                pin.updated_at = datetime.now(timezone.utc)
                await session.commit()
                return pin, None

            audio_bytes, mime_type = await _download_audio(call.recording_url.strip())

            parsed = await _call_gemini_audio(
                api_key=api_key,
                model_name=model_name,
                system_prompt=system_prompt,
                audio_bytes=audio_bytes,
                mime_type=mime_type,
                call_context=call_context,
            )
            pin.source_mode = "audio"
            pin.transcript_id = None

        # Normalize persisted language field & lead_fields container
        resolved_lang = _resolve_note_language(parsed, output_language)
        parsed["language"] = resolved_lang
        if "lead_fields" in parsed and not isinstance(parsed.get("lead_fields"), dict):
            parsed["lead_fields"] = {}

        is_meaningful = bool(parsed.get("is_meaningful", True))
        pin.ai_model = model_name
        pin.is_meaningful = is_meaningful
        pin.title = str(parsed.get("title") or "").strip()[:200] or None
        pin.pin_data = parsed
        pin.processing_started_at = None
        pin.next_retry_at = None
        pin.updated_at = datetime.now(timezone.utc)

        if not is_meaningful:
            pin.status = "skipped"
            pin.skip_reason = str(parsed.get("skip_reason") or "not_meaningful").strip()[:200]
            pin.formatted_note = None
            if auto_post_override is not False:
                fields_manual_suffix = (
                    f"force:{int(time.time() * 1000)}:{uuid.uuid4().hex[:6]}"
                    if (force and pin.fields_outbox_id)
                    else None
                )
                try:
                    await _apply_lead_fields_and_enqueue(
                        session,
                        account,
                        pin,
                        lead_id=lead.id if lead else pin.lead_id,
                        is_meaningful=False,
                        is_manual=False,
                        manual_suffix=fields_manual_suffix,
                    )
                except Exception as lf_err:
                    logger.warning(f"Lead fields apply error for skipped pin #{pin.id}: {lf_err}")
                    pin.fields_update_data = {
                        "status": "failed",
                        "error": str(lf_err)[:500],
                        "is_manual": False,
                        "force_overwrite": False,
                        "items": [],
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                    flag_modified(pin, "fields_update_data")
            await session.commit()
            return pin, None

        manager_name = None
        if call.amo_user_id:
            manager_name = (
                await session.execute(select(AmoUser.name).where(AmoUser.id == call.amo_user_id))
            ).scalar_one_or_none()

        call_date_str = ""
        if call.call_date:
            call_dt = call.call_date if call.call_date.tzinfo else call.call_date.replace(tzinfo=timezone.utc)
            tz_name = str(account.timezone or "").strip()
            try:
                if tz_name:
                    call_date_str = call_dt.astimezone(ZoneInfo(tz_name)).strftime("%d.%m.%Y %H:%M")
                else:
                    call_date_str = call_dt.astimezone(timezone.utc).strftime("%d.%m.%Y %H:%M UTC")
            except Exception:
                call_date_str = call_dt.astimezone(timezone.utc).strftime("%d.%m.%Y %H:%M UTC")
        formatted_note = format_pin_note(
            parsed,
            {
                "direction": call.call_direction,
                "duration_seconds": call.duration_seconds,
                "manager_name": manager_name,
                "call_date_str": call_date_str,
            },
            template_fields=template_fields,
            output_language=output_language,
        )
        pin.formatted_note = formatted_note
        pin.status = "completed"
        pin.skip_reason = None
        pin.error_message = None

        # Enqueue update_lead_fields BEFORE add_lead_note so deal card updates first
        if auto_post_override is not False:
            fields_manual_suffix = (
                f"force:{int(time.time() * 1000)}:{uuid.uuid4().hex[:6]}"
                if (force and pin.fields_outbox_id)
                else None
            )
            try:
                await _apply_lead_fields_and_enqueue(
                    session,
                    account,
                    pin,
                    lead_id=lead.id if lead else pin.lead_id,
                    is_meaningful=True,
                    is_manual=False,
                    manual_suffix=fields_manual_suffix,
                )
            except Exception as lf_err:
                logger.warning(f"Lead fields apply error for pin #{pin.id}: {lf_err}")
                pin.fields_update_data = {
                    "status": "failed",
                    "error": str(lf_err)[:500],
                    "is_manual": False,
                    "force_overwrite": False,
                    "items": [],
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
                flag_modified(pin, "fields_update_data")

        auto_post = bool(cfg.get("auto_post_to_crm", True)) if auto_post_override is None else bool(auto_post_override)
        outbox = None
        if auto_post and lead and lead.external_id:
            manual_suffix = (
                f"force:{int(time.time() * 1000)}:{uuid.uuid4().hex[:6]}"
                if (force and pin.outbox_id)
                else None
            )
            if manual_suffix is not None:
                pin.external_note_id = None
            outbox = await _enqueue_pin_outbox(session, pin, lead, manual_suffix=manual_suffix)

        await session.commit()
        return pin, outbox

    except Exception as e:
        now_err = datetime.now(timezone.utc)
        err_msg = str(e)[:1000]
        pin_id_saved = pin.id
        attempts = pin.attempts or 0
        saved_model_name = model_name
        saved_input_source = input_source
        saved_transcript_id = transcript_id
        saved_call_id = call_id
        saved_force = force

        await session.rollback()
        err_pin = (
            await session.execute(select(CallPin).where(CallPin.id == pin_id_saved))
        ).scalar_one_or_none()
        if err_pin is None:
            return pin, None

        err_pin.ai_model = saved_model_name
        err_pin.source_mode = saved_input_source
        err_pin.transcript_id = saved_transcript_id
        err_pin.processing_started_at = None
        err_pin.updated_at = now_err
        if _is_retryable_error(e) and not saved_force and attempts < MAX_ATTEMPTS:
            delay_sec = 60 * (3 ** max(attempts - 1, 0))
            err_pin.status = "pending"
            err_pin.next_retry_at = now_err + timedelta(seconds=delay_sec)
            err_pin.error_message = err_msg
            logger.warning(
                f"Call pin transient error for call #{saved_call_id} "
                f"(attempt {attempts}/{MAX_ATTEMPTS}, retry in {delay_sec}s): {err_msg}"
            )
        else:
            err_pin.status = "error"
            err_pin.next_retry_at = None
            err_pin.error_message = err_msg
            logger.error(f"Call pin generation failed for call #{saved_call_id} (model={saved_model_name}): {err_msg}")
        await session.commit()
        return err_pin, None


async def push_pin_to_crm(
    session: AsyncSession,
    account_id: int,
    pin_id: int,
) -> Tuple[CallPin, CrmOutbox]:
    pin = (
        await session.execute(
            select(CallPin)
            .where(CallPin.id == pin_id, CallPin.account_id == account_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if not pin:
        raise HTTPException(status_code=404, detail="Call pin not found")
    if not pin.formatted_note:
        raise HTTPException(status_code=400, detail="Call pin has no formatted note to push")

    lead = None
    if pin.lead_id:
        lead = (
            await session.execute(select(Lead).where(Lead.id == pin.lead_id))
        ).scalar_one_or_none()
    if not lead or not lead.external_id:
        raise HTTPException(status_code=400, detail="Call pin is not linked to a synced CRM lead")

    manual_suffix = None
    if pin.outbox_id:
        prev_outbox = (
            await session.execute(
                select(CrmOutbox)
                .where(CrmOutbox.id == pin.outbox_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if prev_outbox and prev_outbox.status in ("failed", "retry"):
            prev_outbox.status = "pending"
            prev_outbox.attempts = 0
            prev_outbox.next_retry_at = None
            prev_outbox.last_error = None
            prev_outbox.processing_started_at = None
            prev_outbox.payload = {"text": pin.formatted_note}
            prev_outbox.updated_at = datetime.now(timezone.utc)
            await session.execute(
                text("SELECT pg_notify('crm_outbox_new', :p)"),
                {"p": json.dumps({"outbox_id": prev_outbox.id, "account_id": pin.account_id})},
            )
            await session.commit()
            return pin, prev_outbox
        if prev_outbox and prev_outbox.status in ("pending", "processing"):
            return pin, prev_outbox
        if prev_outbox and prev_outbox.status in ("sent", "ambiguous"):
            manual_suffix = f"manual:{int(time.time())}"

    outbox = await _enqueue_pin_outbox(session, pin, lead, manual_suffix=manual_suffix)
    if not outbox:
        raise HTTPException(status_code=500, detail="Failed to enqueue outbox action")
    await session.commit()
    return pin, outbox


async def recover_stale_processing_pins(
    session: AsyncSession,
    stale_minutes: int = STALE_PROCESSING_MINUTES,
) -> int:
    """Recovers stale 'processing' call_pins back to 'pending' or marks them 'error' after MAX_ATTEMPTS."""
    now_utc = datetime.now(timezone.utc)
    stale_threshold = now_utc - timedelta(minutes=stale_minutes)
    stale_cond = and_(
        CallPin.status == "processing",
        or_(
            CallPin.processing_started_at.is_(None),
            CallPin.processing_started_at < stale_threshold,
        ),
    )
    retry_res = await session.execute(
        update(CallPin)
        .where(stale_cond, func.coalesce(CallPin.attempts, 0) < MAX_ATTEMPTS)
        .values(
            status="pending",
            processing_started_at=None,
            next_retry_at=None,
            updated_at=now_utc,
        )
    )
    fail_res = await session.execute(
        update(CallPin)
        .where(stale_cond, func.coalesce(CallPin.attempts, 0) >= MAX_ATTEMPTS)
        .values(
            status="error",
            error_message="Exceeded max processing attempts",
            processing_started_at=None,
            next_retry_at=None,
            updated_at=now_utc,
        )
    )
    recovered = int(retry_res.rowcount or 0)
    failed = int(fail_res.rowcount or 0)
    if recovered > 0 or failed > 0:
        await session.commit()
        if recovered > 0:
            logger.warning(f"Recovered {recovered} stale 'processing' call pin(s) back to 'pending'.")
        if failed > 0:
            logger.warning(f"Marked {failed} stale 'processing' call pin(s) as 'error' (max attempts exceeded).")
    return recovered + failed


async def _find_candidate_call_ids(limit: int = 10) -> List[int]:
    async with AsyncSessionLocal() as session:
        # Re-queue skipped pins whose recording_url arrived later (audio-mode accounts only)
        requeue_res = await session.execute(
            text("""
                UPDATE call_pins cp
                SET status = 'pending',
                    skip_reason = NULL,
                    error_message = NULL,
                    processing_started_at = NULL,
                    next_retry_at = NULL,
                    updated_at = NOW()
                FROM qc_call_evaluations q
                JOIN accounts a ON a.id = q.account_id
                WHERE cp.call_id = q.id
                  AND cp.status = 'skipped'
                  AND cp.skip_reason = 'no_recording_url'
                  AND COALESCE(lower(btrim(a.call_pins_settings->>'input_source')), 'audio') <> 'transcript'
                  AND q.recording_url IS NOT NULL
                  AND btrim(q.recording_url) <> ''
                  AND btrim(q.recording_url) ILIKE 'http%'
            """)
        )
        requeue_tr_res = await session.execute(
            text("""
                UPDATE call_pins cp
                SET status = 'pending',
                    skip_reason = NULL,
                    error_message = NULL,
                    processing_started_at = NULL,
                    next_retry_at = NULL,
                    updated_at = NOW()
                FROM accounts a
                WHERE cp.account_id = a.id
                  AND cp.status = 'skipped'
                  AND cp.skip_reason LIKE 'transcript_%'
                  AND COALESCE(lower(btrim(a.call_pins_settings->>'input_source')), 'audio') = 'transcript'
                  AND EXISTS (
                      SELECT 1
                      FROM call_transcripts ct
                      WHERE ct.account_id = cp.account_id
                        AND ct.status = 'completed'
                        AND (
                            ct.external_call_id = cp.external_call_id
                            OR (cp.call_id IS NOT NULL AND ct.call_id = cp.call_id)
                        )
                  )
            """)
        )
        if (requeue_res.rowcount or 0) > 0 or (requeue_tr_res.rowcount or 0) > 0:
            await session.commit()

        accs = (
            await session.execute(
                select(Account).where(
                    Account.ai_enabled == True,
                    Account.status == "connected",
                    Account.sync_status == "active",
                )
            )
        ).scalars().all()

        enabled_accs: List[Tuple[Account, Dict[str, Any]]] = []
        for acc in accs:
            cfg = acc.call_pins_settings if isinstance(acc.call_pins_settings, dict) else {}
            if cfg.get("is_enabled", False):
                enabled_accs.append((acc, cfg))

        if not enabled_accs:
            return []

        audio_acc_ids = [
            acc.id for acc, cfg in enabled_accs
            if normalize_input_source(cfg.get("input_source")) == "audio"
        ]
        transcript_acc_ids = [
            acc.id for acc, cfg in enabled_accs
            if normalize_input_source(cfg.get("input_source")) == "transcript"
        ]
        candidate_ids: List[int] = []

        # 1. Existing retryable/pending call_pins (fair per-account round-robin FIFO)
        pending_acc_clauses = []
        if audio_acc_ids:
            pending_acc_clauses.append(CallPin.account_id.in_(audio_acc_ids))
        if transcript_acc_ids:
            transcript_ready_for_pin = (
                select(CallTranscript.id)
                .where(
                    CallTranscript.account_id == CallPin.account_id,
                    or_(
                        CallTranscript.external_call_id == CallPin.external_call_id,
                        and_(CallPin.call_id.is_not(None), CallTranscript.call_id == CallPin.call_id),
                    ),
                    CallTranscript.status.in_(("completed", "failed", "skipped")),
                )
                .exists()
            )
            pending_acc_clauses.append(
                and_(CallPin.account_id.in_(transcript_acc_ids), transcript_ready_for_pin)
            )

        pending_ranked = (
            select(
                CallPin.call_id.label("call_id"),
                CallPin.id.label("pin_id"),
                func.coalesce(QcCallEvaluation.call_date, CallPin.created_at).label("sort_dt"),
                func.row_number()
                .over(
                    partition_by=CallPin.account_id,
                    order_by=(func.coalesce(QcCallEvaluation.call_date, CallPin.created_at).asc(), CallPin.id.asc()),
                )
                .label("rn"),
            )
            .select_from(CallPin)
            .outerjoin(QcCallEvaluation, QcCallEvaluation.id == CallPin.call_id)
            .where(
                or_(*pending_acc_clauses),
                CallPin.call_id.is_not(None),
                CallPin.status == "pending",
                or_(CallPin.next_retry_at.is_(None), CallPin.next_retry_at <= func.now()),
            )
            .subquery("pending_ranked")
        )
        pending_ids = (
            await session.execute(
                select(pending_ranked.c.call_id)
                .order_by(pending_ranked.c.rn.asc(), pending_ranked.c.sort_dt.asc(), pending_ranked.c.pin_id.asc())
                .limit(limit)
            )
        ).scalars().all()
        candidate_ids.extend(int(cid) for cid in pending_ids if cid is not None)

        if len(candidate_ids) >= limit:
            return candidate_ids[:limit]

        # 2. Newly arrived eligible calls (fair per-account round-robin FIFO, strictly independent of QC status/settings)
        subq = select(CallPin.id).where(
            CallPin.account_id == QcCallEvaluation.account_id,
            CallPin.external_call_id == QcCallEvaluation.external_call_id,
        ).exists()

        account_clauses = []
        for acc, cfg in enabled_accs:
            min_dur = max(5, int(cfg.get("min_duration_sec") or 30))
            started_at_dt: Optional[datetime] = None
            raw_started = cfg.get("activated_at") or cfg.get("started_at")
            if isinstance(raw_started, str) and raw_started.strip():
                try:
                    started_at_dt = datetime.fromisoformat(raw_started.strip().replace("Z", "+00:00"))
                    if started_at_dt.tzinfo is None:
                        started_at_dt = started_at_dt.replace(tzinfo=timezone.utc)
                except Exception:
                    started_at_dt = None

            disabled_pipes = [
                int(x) for x in (cfg.get("disabled_pipeline_ids") or [])
                if str(x).isdigit()
            ]

            acc_input_source = normalize_input_source(cfg.get("input_source"))
            filters = [
                QcCallEvaluation.account_id == acc.id,
                QcCallEvaluation.lead_id.is_not(None),
                or_(
                    QcCallEvaluation.call_status == 4,
                    and_(QcCallEvaluation.call_status.is_(None), QcCallEvaluation.duration_seconds > 0),
                ),
            ]
            if acc_input_source == "transcript":
                transcript_ready_for_call = (
                    select(CallTranscript.id)
                    .where(
                        CallTranscript.account_id == QcCallEvaluation.account_id,
                        or_(
                            CallTranscript.external_call_id == QcCallEvaluation.external_call_id,
                            CallTranscript.call_id == QcCallEvaluation.id,
                        ),
                        CallTranscript.status.in_(("completed", "failed", "skipped")),
                    )
                    .exists()
                )
                filters.append(transcript_ready_for_call)
            else:
                filters.extend([
                    QcCallEvaluation.duration_seconds >= min_dur,
                    QcCallEvaluation.recording_url.is_not(None),
                    func.btrim(QcCallEvaluation.recording_url) != "",
                ])
            if started_at_dt is not None:
                filters.append(QcCallEvaluation.call_date >= started_at_dt)
            if disabled_pipes:
                eff_pipe = func.coalesce(Lead.pipeline_id, QcCallEvaluation.pipeline_id)
                filters.append(eff_pipe.is_(None) | eff_pipe.notin_(disabled_pipes))
            account_clauses.append(and_(*filters))

        remaining = limit - len(candidate_ids)
        ranked_new = (
            select(
                QcCallEvaluation.id.label("call_id"),
                QcCallEvaluation.call_date.label("call_date"),
                func.row_number()
                .over(
                    partition_by=QcCallEvaluation.account_id,
                    order_by=(QcCallEvaluation.call_date.asc(), QcCallEvaluation.id.asc()),
                )
                .label("rn"),
            )
            .select_from(QcCallEvaluation)
            .outerjoin(Lead, Lead.id == QcCallEvaluation.lead_id)
            .where(or_(*account_clauses), not_(subq))
            .subquery("ranked_new")
        )
        new_ids = (
            await session.execute(
                select(ranked_new.c.call_id)
                .order_by(ranked_new.c.rn.asc(), ranked_new.c.call_date.asc(), ranked_new.c.call_id.asc())
                .limit(remaining)
            )
        ).scalars().all()
        candidate_ids.extend(int(cid) for cid in new_ids)

        return candidate_ids


async def _listen_call_pins_loop(wakeup: asyncio.Event) -> None:
    dsn = _normalize_sync_dsn()
    while True:
        conn: Optional[asyncpg.Connection] = None
        try:
            conn = await asyncpg.connect(dsn=dsn)

            def _cb(_connection, _pid, _channel, _payload):
                wakeup.set()

            await conn.add_listener("call_ingested", _cb)
            await conn.add_listener("call_pin_candidate", _cb)
            await conn.add_listener("call_transcript_ready", _cb)
            logger.info("LISTEN active on 'call_ingested', 'call_pin_candidate', 'call_transcript_ready'")
            while True:
                await asyncio.sleep(30.0)
                await conn.execute("SELECT 1")
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.warning(f"CallPins LISTEN error: {e}; reconnecting in 3s")
            await asyncio.sleep(3.0)
        finally:
            if conn is not None:
                try:
                    await conn.close()
                except Exception:
                    pass


async def _process_one_candidate(call_id: int, sem: asyncio.Semaphore) -> None:
    async with sem:
        async with AsyncSessionLocal() as session:
            pin, outbox = await generate_pin_for_call(session, call_id)
            logger.info(
                f"CallPin worker processed call #{call_id}: status={pin.status} "
                f"mode={pin.source_mode} meaningful={pin.is_meaningful} "
                f"outbox_id={outbox.id if outbox else None}"
            )


async def _reconcile_pin_external_notes() -> int:
    async with AsyncSessionLocal() as session:
        res_sent = await session.execute(
            text("""
                UPDATE call_pins cp
                SET external_note_id = o.external_result_id,
                    error_message = CASE
                        WHEN cp.status = 'completed' AND cp.error_message LIKE 'CRM outbox %' THEN NULL
                        ELSE cp.error_message
                    END,
                    updated_at = NOW()
                FROM crm_outbox o
                WHERE cp.outbox_id = o.id
                  AND o.status = 'sent'
                  AND o.external_result_id IS NOT NULL
                  AND btrim(o.external_result_id) <> ''
                  AND (
                      cp.external_note_id IS DISTINCT FROM o.external_result_id
                      OR (cp.status = 'completed' AND cp.error_message LIKE 'CRM outbox %')
                  )
            """)
        )
        res_err = await session.execute(
            text("""
                UPDATE call_pins cp
                SET error_message = 'CRM outbox ' || o.status || ': ' || left(COALESCE(o.last_error, ''), 500),
                    updated_at = NOW()
                FROM crm_outbox o
                WHERE cp.outbox_id = o.id
                  AND o.status IN ('failed', 'ambiguous')
                  AND cp.external_note_id IS NULL
                  AND cp.error_message IS DISTINCT FROM (
                      'CRM outbox ' || o.status || ': ' || left(COALESCE(o.last_error, ''), 500)
                  )
            """)
        )

        # Reconcile fields_outbox_id status into fields_update_data JSONB
        fields_reconciled = 0
        f_rows = (
            await session.execute(
                select(CallPin, CrmOutbox.status, CrmOutbox.last_error)
                .join(CrmOutbox, CallPin.fields_outbox_id == CrmOutbox.id)
                .where(
                    CallPin.fields_outbox_id.is_not(None),
                    CrmOutbox.status.in_(("sent", "failed", "ambiguous")),
                )
            )
        ).all()
        now_iso = datetime.now(timezone.utc).isoformat()
        for cp, o_status, o_err in f_rows:
            cur_data = dict(cp.fields_update_data) if isinstance(cp.fields_update_data, dict) else {}
            cur_status = cur_data.get("status")
            if o_status == "sent":
                target_top = "sent"
                target_err = None
                target_item_status = "sent"
            else:
                target_top = "failed"
                target_err = str(o_err or "")[:500]
                target_item_status = "error"

            cur_items = cur_data.get("items") if isinstance(cur_data.get("items"), list) else []
            items_changed = False
            new_items = []
            for it in cur_items:
                if isinstance(it, dict) and it.get("status") == "queued":
                    new_it = dict(it)
                    new_it["status"] = target_item_status
                    new_items.append(new_it)
                    items_changed = True
                else:
                    new_items.append(it)

            if cur_status != target_top or cur_data.get("error") != target_err or items_changed:
                cur_data["status"] = target_top
                cur_data["error"] = target_err
                cur_data["items"] = new_items
                cur_data["updated_at"] = now_iso
                cp.fields_update_data = cur_data
                flag_modified(cp, "fields_update_data")
                cp.updated_at = datetime.now(timezone.utc)
                fields_reconciled += 1

        await session.commit()
        return int(res_sent.rowcount or 0) + int(res_err.rowcount or 0) + fields_reconciled


async def call_pins_background_worker() -> None:
    """Independent background worker generating AI Call Pins from raw call recordings."""
    wakeup = asyncio.Event()
    listener_task = asyncio.create_task(_listen_call_pins_loop(wakeup), name="call_pins_listen")
    sem = asyncio.Semaphore(CALL_PINS_WORKER_CONCURRENCY)
    logger.info(
        f"CallPins Background Worker started in Backend (concurrency={CALL_PINS_WORKER_CONCURRENCY})."
    )
    try:
        while True:
            wakeup.clear()
            try:
                async with AsyncSessionLocal() as r_session:
                    await recover_stale_processing_pins(r_session, stale_minutes=STALE_PROCESSING_MINUTES)
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.warning(f"CallPins stale recovery error: {e}")

            try:
                reconciled = await _reconcile_pin_external_notes()
                if reconciled > 0:
                    logger.info(f"CallPins reconciled external_note_id/outbox status for {reconciled} pin(s).")
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.warning(f"CallPins external_note_id reconcile error: {e}")

            try:
                cand_ids = await _find_candidate_call_ids(limit=max(6, CALL_PINS_WORKER_CONCURRENCY))
                if cand_ids:
                    results = await asyncio.gather(
                        *(_process_one_candidate(cid, sem) for cid in cand_ids),
                        return_exceptions=True,
                    )
                    for cid, res in zip(cand_ids, results):
                        if isinstance(res, Exception):
                            logger.error(f"CallPins worker task failed for call #{cid}: {res}", exc_info=res)
                    continue
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"CallPins worker error: {e}", exc_info=True)

            try:
                await asyncio.wait_for(wakeup.wait(), timeout=10.0)
            except asyncio.TimeoutError:
                pass
    finally:
        listener_task.cancel()
        await asyncio.gather(listener_task, return_exceptions=True)
        logger.info("CallPins Background Worker stopped.")
