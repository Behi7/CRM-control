import asyncio
import base64
import json
import logging
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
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
    Lead,
    QcCallEvaluation,
)

logger = logging.getLogger("CallPinsService")

MAX_AUDIO_BYTES = 15 * 1024 * 1024  # 15 MB limit for Gemini inlineData
MAX_ATTEMPTS = 3
STALE_PROCESSING_MINUTES = 10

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

MEANINGFULNESS CHECK ("is_meaningful"):
- Set false ONLY for voicemail, robocall, wrong number, silence, dropped call, or pure "busy, call back later" with zero substantive info.
- Set true whenever there is a real conversation about a product, service, pricing, issue, order, appointment, or agreement.
{company_block}{extra_block}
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
  ]
}}"""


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
    max_retries: int = 3,
) -> Dict[str, Any]:
    gemini_mime = "audio/mp4" if mime_type == "audio/m4a" else mime_type
    b64 = base64.b64encode(audio_bytes).decode("utf-8")

    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"inlineData": {"mimeType": gemini_mime, "data": b64}},
                    {"text": "Listen to this call recording and extract the structured AI Call Pin JSON strictly following the system instructions."},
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
    max_retries: int = 3,
) -> Dict[str, Any]:
    transcript_system_prompt = _build_transcript_system_prompt(system_prompt)
    user_text = (
        "Read this call transcript carefully and extract the structured "
        "AI Call Pin JSON strictly following the system instructions.\n\n"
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
    max_retries: int = 3,
) -> Dict[str, Any]:
    transcript_system_prompt = _build_transcript_system_prompt(system_prompt)
    user_text = (
        "Read this call transcript carefully and extract the structured "
        "AI Call Pin JSON strictly following the system instructions.\n\n"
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


async def serialize_pins_batch(session: AsyncSession, pins: List[CallPin]) -> List[Dict[str, Any]]:
    if not pins:
        return []

    lead_ids = {p.lead_id for p in pins if p.lead_id}
    outbox_ids = {p.outbox_id for p in pins if p.outbox_id}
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
    system_prompt = _build_pin_prompt(
        template_fields=template_fields,
        output_language=output_language,
        custom_prompt=cfg.get("system_prompt"),
        company_context=account.ai_company_context,
    )

    try:
        if input_source == "transcript":
            if ai_provider == "openai":
                parsed = await _call_openai_transcript(
                    api_key=api_key,
                    model_name=model_name,
                    system_prompt=system_prompt,
                    transcript_text=transcript_text or "",
                )
            else:
                parsed = await _call_gemini_transcript(
                    api_key=api_key,
                    model_name=model_name,
                    system_prompt=system_prompt,
                    transcript_text=transcript_text or "",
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
            )
            pin.source_mode = "audio"
            pin.transcript_id = None

        # Normalize persisted language field
        resolved_lang = _resolve_note_language(parsed, output_language)
        parsed["language"] = resolved_lang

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
            if acc_input_source != "transcript" and disabled_pipes:
                filters.append(
                    (QcCallEvaluation.pipeline_id.is_(None))
                    | (QcCallEvaluation.pipeline_id.notin_(disabled_pipes))
                )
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
        await session.commit()
        return int(res_sent.rowcount or 0) + int(res_err.rowcount or 0)


async def call_pins_background_worker() -> None:
    """Independent background worker generating AI Call Pins from raw call recordings."""
    wakeup = asyncio.Event()
    listener_task = asyncio.create_task(_listen_call_pins_loop(wakeup), name="call_pins_listen")
    sem = asyncio.Semaphore(2)
    logger.info("CallPins Background Worker started in Backend.")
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
                cand_ids = await _find_candidate_call_ids(limit=6)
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
