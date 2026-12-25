import asyncio
import base64
from collections import Counter
import json
import logging
import re
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List, Tuple
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, or_, and_, func, case, text, true, column
from sqlalchemy.dialects.postgresql import JSONB
import asyncpg
import httpx

from app.config import settings
from app.core.ai_limiter import acquire_gemini_slot
from app.core.audio_fetch import download_audio_safe, validate_gemini_model_name
from app.core.cache import cache_get_json, cache_set_json
from app.core.database import AsyncSessionLocal
from app.core.openai_client import (
    normalize_ai_provider,
    normalize_openai_model,
    openai_chat_json,
)
from app.models import (
    Account, Lead, Pipeline, AmoUser, LeadTag,
    QcSettings, QcRule, QcCallEvaluation, CallTranscript,
)
from app.core.security import decrypt_token
from app.modules.quality_control.schemas import (
    CallEvaluationItemDto,
    CallEvaluationDetailDto,
    QcStatsDto,
)
from app.modules.transcription.service import (
    fetch_aggregated_speech_metrics_by_manager,
    fetch_transcript_meta_by_call_ids,
)
from app.modules.transcription.settings import parse_transcription_settings

logger = logging.getLogger("QCService")

MAX_AUDIO_BYTES = 15 * 1024 * 1024  # 15 MB limit (Gemini inlineData max is 20MB)
MAX_ATTEMPTS = 3
STALE_PROCESSING_MINUTES = 15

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


def _apply_qc_failure(call_eval: QcCallEvaluation, err_msg: str, *, retryable: bool, force: bool) -> None:
    """Applies retry backoff or terminal error state to a QcCallEvaluation row."""
    now_ts = datetime.now(timezone.utc)
    truncated = err_msg[:1000]
    attempts = call_eval.attempts or 0
    if retryable and attempts < MAX_ATTEMPTS and not force:
        delay_sec = 60 * (3 ** max(attempts - 1, 0))
        call_eval.status = "pending"
        call_eval.next_retry_at = now_ts + timedelta(seconds=delay_sec)
        call_eval.error_message = truncated
        call_eval.processing_started_at = None
        call_eval.updated_at = now_ts
        logger.warning(
            f"QC call #{call_eval.id} transient error (attempt {attempts}/{MAX_ATTEMPTS}, retry in {delay_sec}s): {truncated}"
        )
    else:
        call_eval.status = "error"
        call_eval.error_message = truncated
        call_eval.skip_reason = truncated
        call_eval.processing_started_at = None
        call_eval.next_retry_at = None
        call_eval.updated_at = now_ts

_http_client_lock = asyncio.Lock()
_audio_http_client: Optional[httpx.AsyncClient] = None
_gemini_http_client: Optional[httpx.AsyncClient] = None


async def _get_audio_http_client() -> httpx.AsyncClient:
    global _audio_http_client
    if _audio_http_client is None or _audio_http_client.is_closed:
        async with _http_client_lock:
            if _audio_http_client is None or _audio_http_client.is_closed:
                _audio_http_client = httpx.AsyncClient(
                    timeout=httpx.Timeout(30.0, connect=10.0),
                    follow_redirects=False,
                    limits=httpx.Limits(max_connections=30, max_keepalive_connections=15),
                )
    return _audio_http_client


async def _get_gemini_http_client() -> httpx.AsyncClient:
    global _gemini_http_client
    if _gemini_http_client is None or _gemini_http_client.is_closed:
        async with _http_client_lock:
            if _gemini_http_client is None or _gemini_http_client.is_closed:
                _gemini_http_client = httpx.AsyncClient(
                    timeout=httpx.Timeout(90.0, connect=10.0),
                    limits=httpx.Limits(max_connections=30, max_keepalive_connections=15),
                )
    return _gemini_http_client


async def close_qc_http_client() -> None:
    """Gracefully closes pooled HTTP clients used by the QC module."""
    global _audio_http_client, _gemini_http_client
    async with _http_client_lock:
        if _audio_http_client is not None and not _audio_http_client.is_closed:
            await _audio_http_client.aclose()
        _audio_http_client = None
        if _gemini_http_client is not None and not _gemini_http_client.is_closed:
            await _gemini_http_client.aclose()
        _gemini_http_client = None

CALL_STATUS_DESCRIPTIONS = {
    1: "Оставлено сообщение на автоответчик",
    2: "Перезвонить позже",
    3: "Нет на месте",
    5: "Неверный номер",
    6: "Не дозвонился / абонент не ответил",
    7: "Номер занят",
}

DEFAULT_RULES_FALLBACK = [
    {"id": -1, "title": "Mijoz bilan salomlashish va tanishish", "description": "Menejer o'z ismini va kompaniya nomini aytdimi", "penalty": 10},
    {"id": -2, "title": "Mijoz ehtiyojini aniqlash", "description": "Mijoz ehtiyoji va og'riqli nuqtalarini aniqlash uchun savollar berdimi", "penalty": 15},
    {"id": -3, "title": "Narx yoki narxlar oralig'ini aytish", "description": "Mijoz narx so'raganda aniq narx yoki vilkani aytdimi", "penalty": 20},
    {"id": -4, "title": "Mijoz so'zini bo'lmaslik", "description": "Mijoz fikrini oxirigacha diqqat bilan eshitdimi", "penalty": 15},
    {"id": -5, "title": "Keyingi qadamni belgilash", "description": "Keyingi muloqot vaqti yoki aniq kelishuvni qayd etdimi", "penalty": 25},
]


async def get_active_rules(session: AsyncSession, account_id: int, pipeline_id: Optional[int]) -> List[Dict[str, Any]]:
    """Возвращает активные правила регламента (приоритет: воронка -> общие правила аккаунта -> fallback)."""
    if pipeline_id:
        p_stmt = (
            select(QcRule)
            .where(QcRule.account_id == account_id, QcRule.pipeline_id == pipeline_id, QcRule.is_active == True)
            .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
        )
        p_res = await session.execute(p_stmt)
        pipe_rules = p_res.scalars().all()
        if pipe_rules:
            return [{"id": r.id, "title": r.title, "description": r.description, "penalty": r.penalty_points} for r in pipe_rules]

    g_stmt = (
        select(QcRule)
        .where(QcRule.account_id == account_id, QcRule.pipeline_id.is_(None), QcRule.is_active == True)
        .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
    )
    g_res = await session.execute(g_stmt)
    global_rules = g_res.scalars().all()
    if global_rules:
        return [{"id": r.id, "title": r.title, "description": r.description, "penalty": r.penalty_points} for r in global_rules]

    return [dict(r) for r in DEFAULT_RULES_FALLBACK]


async def _fetch_audio_bytes_or_raise(url: str, max_bytes: int = MAX_AUDIO_BYTES) -> Tuple[bytes, str]:
    """Скачивает аудиопоток безопасно с защитой от SSRF, редиректов, OOM и валидацией сигнатур (Magic Bytes)."""
    client = await _get_audio_http_client()
    return await download_audio_safe(client, url, max_bytes=max_bytes)


async def fetch_audio_bytes(url: str, max_bytes: int = MAX_AUDIO_BYTES) -> Tuple[Optional[bytes], str]:
    """Скачивает аудиопоток с защитой от OOM и валидацией сигнатур (Magic Bytes)."""
    try:
        return await _fetch_audio_bytes_or_raise(url, max_bytes=max_bytes)
    except Exception as e:
        logger.warning(f"Failed to fetch audio from {url}: {e}")
        return None, "audio/mp3"


def _parse_audio_duration_cpu(data: bytes, mime_type: str = "") -> float:
    """CPU-интенсивный расчет длительности MP3 / WAV. Вызывается через asyncio.to_thread."""
    if not data or len(data) < 12:
        return 0.0

    total_len = len(data)

    # 1. WAV / RIFF
    if data.startswith(b"RIFF") and total_len > 16 and data[8:12] == b"WAVE":
        offset = 12
        byte_rate = 0
        data_size = 0
        while offset + 8 <= total_len:
            chunk_id = data[offset:offset+4]
            chunk_size = int.from_bytes(data[offset+4:offset+8], "little")
            if chunk_id == b"fmt " and chunk_size >= 16:
                byte_rate = int.from_bytes(data[offset+16:offset+20], "little")
            elif chunk_id == b"data":
                data_size = min(chunk_size, total_len - (offset + 8))
                break
            # Word-alignment padding в RIFF WAV
            offset += 8 + chunk_size + (chunk_size % 2)
        if byte_rate > 0 and data_size > 0:
            return float(data_size) / float(byte_rate)

    # 2. MP3 (MPEG-1, MPEG-2, MPEG-2.5 Layer III + Xing/Info header)
    offset = 0
    if data.startswith(b"ID3") and total_len > 10:
        tag_size = ((data[6] & 0x7F) << 21) | ((data[7] & 0x7F) << 14) | ((data[8] & 0x7F) << 7) | (data[9] & 0x7F)
        offset = min(10 + tag_size, total_len)

    bitrate_v1_l3 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
    bitrate_v2_l3 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0)
    sample_rates = {
        3: (44100, 48000, 32000, 0),  # MPEG-1
        2: (22050, 24000, 16000, 0),  # MPEG-2
        0: (11025, 12000, 8000, 0),   # MPEG-2.5
    }

    def _parse_mp3_header(pos: int):
        if pos + 4 > total_len:
            return None
        b1, b2, b3, b4 = data[pos], data[pos + 1], data[pos + 2], data[pos + 3]
        if b1 != 0xFF or (b2 & 0xE0) != 0xE0:
            return None
        version_bits = (b2 >> 3) & 0x03
        layer_bits = (b2 >> 1) & 0x03
        bitrate_idx = (b3 >> 4) & 0x0F
        sr_idx = (b3 >> 2) & 0x03
        padding = (b3 >> 1) & 0x01
        channel_mode = (b4 >> 6) & 0x03

        if version_bits not in sample_rates or layer_bits != 1:
            return None
        if bitrate_idx in (0, 15) or sr_idx == 3:
            return None

        sr = sample_rates[version_bits][sr_idx]
        if sr <= 0:
            return None

        if version_bits == 3:
            br = bitrate_v1_l3[bitrate_idx] * 1000
            spf = 1152
            frame_len = (144 * br // sr) + padding
            side_info = 17 if channel_mode == 3 else 32
        else:
            br = bitrate_v2_l3[bitrate_idx] * 1000
            spf = 576
            frame_len = (72 * br // sr) + padding
            side_info = 9 if channel_mode == 3 else 17

        if frame_len <= 0:
            return None
        return sr, spf, frame_len, side_info

    frames = 0
    total_duration = 0.0

    while offset + 4 <= total_len and frames < 200000:
        parsed = _parse_mp3_header(offset)
        if parsed is not None:
            sr, spf, frame_len, side_info = parsed
            # Для первого фрейма подтверждаем наличие следующего валидного заголовка (защита от ложного sync)
            if frames == 0 and offset + frame_len + 4 <= total_len:
                if _parse_mp3_header(offset + frame_len) is None:
                    offset += 1
                    continue

            if frames == 0 and offset + 4 + side_info + 12 <= total_len:
                xing_offset = offset + 4 + side_info
                marker = data[xing_offset:xing_offset + 4]
                if marker in (b"Xing", b"Info"):
                    flags = int.from_bytes(data[xing_offset + 4:xing_offset + 8], "big")
                    if flags & 0x01:
                        xing_frames = int.from_bytes(data[xing_offset + 8:xing_offset + 12], "big")
                        if xing_frames > 0:
                            return (xing_frames * spf) / sr

            if offset + frame_len <= total_len:
                total_duration += spf / sr
                frames += 1
                offset += frame_len
                continue
        offset += 1

    if frames > 0 and total_duration > 0:
        return total_duration

    return 0.0


async def get_audio_duration_seconds(data: bytes, mime_type: str = "") -> float:
    """Асинхронный замер длительности в фоновом тредпуле без блокировки Event Loop."""
    return await asyncio.to_thread(_parse_audio_duration_cpu, data, mime_type)


def _parse_gemini_json_response(data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Извлекает и парсит JSON из не-thought текстовых блоков ответа Gemini."""
    candidates = data.get("candidates") or []
    if not candidates:
        logger.warning(f"Gemini returned no candidates: promptFeedback={data.get('promptFeedback')}")
        return None

    candidate = candidates[0]
    finish_reason = candidate.get("finishReason")
    parts = candidate.get("content", {}).get("parts") or []
    text_chunks = [
        p["text"]
        for p in parts
        if not p.get("thought") and isinstance(p.get("text"), str) and p["text"].strip()
    ]
    raw_text = "\n".join(text_chunks).strip()
    if not raw_text:
        logger.warning(
            f"Gemini returned empty non-thought text (finishReason={finish_reason}, parts={len(parts)})"
        )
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
        logger.warning(f"Gemini invalid JSON (finishReason={finish_reason}): {cleaned[:200]}")
        raise


def _format_transcript_timestamp(val: Any) -> Optional[str]:
    """Formats numeric or protobuf-style offset values into MM:SS."""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        sec = int(max(0.0, float(val)))
        mm, ss = divmod(sec, 60)
        return f"{mm:02d}:{ss:02d}"
    s = str(val).strip().lower()
    if not s:
        return None
    if s.endswith("s"):
        s = s[:-1].strip()
    if ":" in s:
        parts = s.split(":")
        try:
            total = 0.0
            for p in parts:
                total = total * 60.0 + float(p)
            sec = int(max(0.0, total))
            mm, ss = divmod(sec, 60)
            return f"{mm:02d}:{ss:02d}"
        except ValueError:
            return None
    try:
        sec = int(max(0.0, float(s)))
        mm, ss = divmod(sec, 60)
        return f"{mm:02d}:{ss:02d}"
    except ValueError:
        return None


def _format_transcript_for_llm(
    segments: Any,
    speaker_map: Any,
    raw_text: Optional[str],
) -> str:
    """Formats speaker-labeled transcript segments (with speaker_map & timestamps), falling back to raw_text."""
    smap: Dict[str, str] = {}
    if isinstance(speaker_map, dict):
        for k, v in speaker_map.items():
            label = str(v or "").strip()
            if label:
                smap[str(k)] = label

    lines: List[str] = []
    if isinstance(segments, list):
        for seg in segments:
            if not isinstance(seg, dict):
                continue
            seg_text = str(seg.get("text") or "").strip()
            if not seg_text:
                continue
            raw_spk = seg.get("speakerRaw") if seg.get("speakerRaw") is not None else seg.get("speaker")
            role_label = smap.get(str(raw_spk)) if raw_spk is not None else None
            if not role_label:
                role_label = str(seg.get("role") or raw_spk or "speaker").strip()
            raw_ts = seg.get("startSec") if seg.get("startSec") is not None else seg.get("start")
            ts = _format_transcript_timestamp(raw_ts)
            if ts:
                lines.append(f"[{ts}] {role_label}: {seg_text}")
            else:
                lines.append(f"{role_label}: {seg_text}")

    if lines:
        return "\n".join(lines)
    return (raw_text or "").strip()


def _normalize_qc_gemini_model(model_name: Optional[str]) -> str:
    return validate_gemini_model_name(model_name, default="gemini-2.0-flash")


def _build_qc_system_instruction(
    rules: List[Dict[str, Any]],
    custom_prompt: Optional[str] = None,
    company_context: Optional[str] = None,
    is_transcript: bool = False,
) -> str:
    rules_formatted = "\n".join([
        f"- Law #{r.get('id') if r.get('id') is not None else (i+1)}: \"{r['title']}\"\n"
        f"  Verification criteria: {r.get('description') or r['title']}."
        for i, r in enumerate(rules)
    ])

    base_instruction = (
        custom_prompt.strip()
        if (custom_prompt and custom_prompt.strip())
        else """You are a fast, objective Quality Control checklist evaluator for sales calls.
Your mission is to listen to the call audio or read its transcript and evaluate compliance for each provided law strictly against its verification criteria.

EVALUATION INSTRUCTIONS:
For each law in the provided list:
- passed: true if the manager complied with the criteria, false if violated, or null if NOT APPLICABLE (the rule's situation did not arise in the call, e.g. objection handling when the client had no objections).
- status: "passed" | "failed" | "na" (must match passed: true->"passed", false->"failed", null->"na").
- timestamp: exact "MM:SS" of the occurrence (or null).
- details: a short factual quote or note from the dialogue explaining the result.

CRITICAL ACCURACY:
- Do NOT invent extra requirements. If the manager satisfied the core criterion, mark passed: true.
- Only mark passed: false if the manager clearly failed, avoided answering, or violated the criterion.
- Use passed: null / status: "na" ONLY when the rule's situation genuinely did not occur during the call."""
    )

    if is_transcript:
        base_instruction = re.sub(
            r"listen to the call audio(?:\s+or\s+read\s+its\s+transcript)?",
            "read the call transcript",
            base_instruction,
            flags=re.IGNORECASE,
        )
        base_instruction = (
            f"{base_instruction}\n\n"
            "Note: You are evaluating a speaker-labeled text transcript (not audio). "
            "Judge strictly by the dialogue text."
        )

    company_section = f"\nCompany Context:\n{company_context.strip()}\n" if (company_context and company_context.strip()) else ""

    return f"""{base_instruction}
{company_section}
Laws to verify:
{rules_formatted}

Return response STRICTLY in JSON format following this schema (respond in the same language as your instructions/rules):
{{
  "summary": "Brief 1-3 sentence summary of the call outcome",
  "bottleneck": "Main problem/missed opportunity in the call, or null if none",
  "recommendation": "Concrete 1-2 sentence coaching tip for the manager, or null if none",
  "rules_evaluation": [
    {{
      "rule_id": 1,
      "passed": true,
      "status": "passed",
      "timestamp": "00:04",
      "details": "..."
    }}
  ]
}}
"""


async def _post_qc_gemini_or_raise(
    payload: Dict[str, Any],
    api_key: str,
    model_name: str,
    max_retries: int = 3,
) -> Optional[Dict[str, Any]]:
    clean_model = _normalize_qc_gemini_model(model_name)
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
    }

    client = await _get_gemini_http_client()
    last_err = ""
    for attempt in range(1, max_retries + 1):
        try:
            await acquire_gemini_slot()
            resp = await client.post(url, headers=headers, json=payload)

            # Rate Limit (429) или Overloaded (503) -> exponential backoff
            if resp.status_code in (429, 503):
                last_err = f"Gemini HTTP {resp.status_code}: {resp.text[:300]}"
                if attempt < max_retries:
                    wait_sec = attempt * 3
                    logger.warning(f"Gemini API {resp.status_code}. Retrying in {wait_sec}s (attempt {attempt}/{max_retries})...")
                    await asyncio.sleep(wait_sec)
                    continue
                raise RuntimeError(last_err)

            if resp.status_code != 200:
                last_err = f"Gemini HTTP {resp.status_code}: {resp.text[:300]}"
                logger.error(f"Gemini API error: {resp.status_code} {resp.text}")
                raise RuntimeError(last_err)

            data = resp.json()
            return _parse_gemini_json_response(data)

        except RuntimeError:
            raise
        except Exception as e:
            last_err = str(e)
            logger.error(f"Gemini attempt {attempt} error: {e}", exc_info=True)
            if attempt < max_retries:
                await asyncio.sleep(attempt * 2)
                continue
            raise RuntimeError(f"Gemini request failed: {last_err}") from e

    raise RuntimeError(last_err or "Gemini request exhausted retries")


async def _evaluate_call_with_gemini_or_raise(
    audio_bytes: bytes,
    mime_type: str,
    rules: List[Dict[str, Any]],
    api_key: str,
    model_name: str,
    custom_prompt: Optional[str] = None,
    company_context: Optional[str] = None,
    max_retries: int = 3,
) -> Optional[Dict[str, Any]]:
    """Отправляет аудио в Gemini API с защитой от Rate Limit (429/503), x-goog-api-key и чисткой JSON."""
    b64_data = base64.b64encode(audio_bytes).decode("utf-8")
    clean_model = _normalize_qc_gemini_model(model_name)

    # Нормализуем mime-тип для Gemini API
    gemini_mime = mime_type
    if gemini_mime == "audio/m4a":
        gemini_mime = "audio/mp4"

    system_instruction = _build_qc_system_instruction(
        rules=rules,
        custom_prompt=custom_prompt,
        company_context=company_context,
    )

    generation_config: Dict[str, Any] = {
        "temperature": 0.1,
        "responseMimeType": "application/json",
    }
    if clean_model.startswith(("gemini-3.8-", "gemini-4-")):
        generation_config["thinkingConfig"] = {"thinkingLevel": "low"}

    payload = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "inlineData": {
                            "mimeType": gemini_mime,
                            "data": b64_data,
                        }
                    },
                    {
                        "text": "Listen to this call recording and evaluate it strictly against the provided laws. Return response strictly in JSON."
                    }
                ]
            }
        ],
        "generationConfig": generation_config,
    }

    return await _post_qc_gemini_or_raise(
        payload=payload,
        api_key=api_key,
        model_name=clean_model,
        max_retries=max_retries,
    )


async def _evaluate_call_transcript_with_gemini_or_raise(
    api_key: str,
    model_name: str,
    transcript_text: str,
    rules: List[Dict[str, Any]],
    system_prompt: Optional[str] = None,
    duration_sec: Optional[float] = None,
    company_context: Optional[str] = None,
    max_retries: int = 3,
) -> Optional[Dict[str, Any]]:
    """Evaluates a call transcript via Gemini API using the same QC rules, prompt, and JSON schema."""
    clean_model = _normalize_qc_gemini_model(model_name)
    system_instruction = _build_qc_system_instruction(
        rules=rules,
        custom_prompt=system_prompt,
        company_context=company_context,
        is_transcript=True,
    )

    generation_config: Dict[str, Any] = {
        "temperature": 0.1,
        "responseMimeType": "application/json",
    }
    if clean_model.startswith(("gemini-3.8-", "gemini-4-")):
        generation_config["thinkingConfig"] = {"thinkingLevel": "low"}

    dur_hint = f" (duration: {int(round(duration_sec))}s)" if (duration_sec and duration_sec > 0) else ""
    user_text = (
        f"Read the following call transcript{dur_hint} and evaluate it strictly against the provided laws. "
        "Return response strictly in JSON.\n\n"
        f"TRANSCRIPT:\n{transcript_text}"
    )

    payload = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [
            {
                "role": "user",
                "parts": [{"text": user_text}],
            }
        ],
        "generationConfig": generation_config,
    }

    return await _post_qc_gemini_or_raise(
        payload=payload,
        api_key=api_key,
        model_name=clean_model,
        max_retries=max_retries,
    )


async def _evaluate_call_transcript_with_openai_or_raise(
    api_key: str,
    model_name: str,
    transcript_text: str,
    rules: List[Dict[str, Any]],
    system_prompt: Optional[str] = None,
    duration_sec: Optional[float] = None,
    company_context: Optional[str] = None,
    max_retries: int = 3,
) -> Optional[Dict[str, Any]]:
    """Evaluates a call transcript via OpenAI Chat Completions using the same QC rules, prompt, and JSON schema."""
    clean_model = normalize_openai_model(model_name)
    system_instruction = _build_qc_system_instruction(
        rules=rules,
        custom_prompt=system_prompt,
        company_context=company_context,
        is_transcript=True,
    )

    dur_hint = f" (duration: {int(round(duration_sec))}s)" if (duration_sec and duration_sec > 0) else ""
    user_text = (
        f"Read the following call transcript{dur_hint} and evaluate it strictly against the provided laws. "
        "Return response strictly in JSON.\n\n"
        f"TRANSCRIPT:\n{transcript_text}"
    )

    return await openai_chat_json(
        api_key=api_key,
        model_name=clean_model,
        system_prompt=system_instruction,
        user_text=user_text,
        temperature=0.1,
        reasoning_effort="low",
        max_retries=max_retries,
    )


async def evaluate_call_with_gemini(
    audio_bytes: bytes,
    mime_type: str,
    rules: List[Dict[str, Any]],
    api_key: str,
    model_name: str,
    custom_prompt: Optional[str] = None,
    company_context: Optional[str] = None,
    max_retries: int = 3,
) -> Optional[Dict[str, Any]]:
    """Отправляет аудио в Gemini API (backwards-compatible wrapper returning None on failure)."""
    try:
        return await _evaluate_call_with_gemini_or_raise(
            audio_bytes=audio_bytes,
            mime_type=mime_type,
            rules=rules,
            api_key=api_key,
            model_name=model_name,
            custom_prompt=custom_prompt,
            company_context=company_context,
            max_retries=max_retries,
        )
    except Exception as e:
        logger.error(f"Gemini evaluation failed: {e}")
        return None


def _clean_optional_ai_text(val: Any, max_len: int = 2000) -> Optional[str]:
    if val is None or isinstance(val, bool):
        return None
    s = str(val).strip()
    if not s or s.lower() in ("null", "none", "n/a", "na", "-"):
        return None
    return s[:max_len]


def build_errors_list_from_breakdown(enriched_breakdown: List[Dict[str, Any]]) -> List[str]:
    errors_list: List[str] = []
    for r in enriched_breakdown or []:
        if r.get("passed") is False:
            ts = f"[{r.get('timestamp')}] " if r.get("timestamp") else ""
            title = r.get("rule_title") or f"Qoida #{r.get('rule_id')}"
            details = r.get("details")
            errors_list.append(f"{ts}{title}: {details}" if details else f"{ts}{title}")
    return errors_list


def calculate_score_and_anomalies(
    rules_evaluation: List[Dict[str, Any]],
    active_rules: List[Dict[str, Any]]
) -> Tuple[int, int, List[Dict[str, Any]]]:
    """
    Математически строгий расчёт оценки (0-100%) на стороне Python.
    Исключает галлюцинации баллов и дублирование правил.
    Правила со статусом N/A ('na' / passed=None) исключаются из знаменателя и штрафов.
    """
    rules_map: Dict[Any, Dict[str, Any]] = {}
    for i, r in enumerate(active_rules):
        eff_id = r.get("id") if r.get("id") is not None else -(i + 1)
        rules_map[eff_id] = r

    eval_by_id: Dict[Any, Dict[str, Any]] = {}
    eval_by_index: List[Dict[str, Any]] = []
    for ev in rules_evaluation:
        rid = ev.get("rule_id")
        if rid is not None:
            eval_by_id[rid] = ev
            try:
                eval_by_id[int(rid)] = ev
            except (ValueError, TypeError):
                pass
        eval_by_index.append(ev)

    total_weight = 0
    earned_weight = 0
    anomaly_points = 0
    enriched_breakdown = []

    for i, (eff_id, rule) in enumerate(rules_map.items()):
        penalty = int(rule.get("penalty") or rule.get("penalty_points") or 10)

        # Сопоставляем ответ нейросети
        eval_item = eval_by_id.get(eff_id) or (eval_by_index[i] if i < len(eval_by_index) else None)

        if eval_item is None:
            # Отсутствующий ответ по правилу не считается N/A — фиксируем как невыполненное
            is_na = False
            is_passed: Optional[bool] = False
        else:
            raw_status = str(eval_item.get("status") or "").strip().lower()
            raw_passed = eval_item.get("passed")
            raw_passed_str = str(raw_passed).strip().lower() if raw_passed is not None else ""
            is_na = (
                raw_status in ("na", "n/a", "not_applicable")
                or ("passed" in eval_item and raw_passed is None)
                or raw_passed_str in ("na", "n/a", "null", "none", "not_applicable")
            )
            if is_na:
                is_passed = None
            else:
                is_passed = raw_passed is True or raw_passed_str in ("true", "1", "yes")

        if is_na:
            status_val = "na"
        elif is_passed:
            status_val = "passed"
            total_weight += penalty
            earned_weight += penalty
        else:
            status_val = "failed"
            total_weight += penalty
            anomaly_points += penalty

        enriched_breakdown.append({
            "rule_id": eff_id,
            "rule_title": rule.get("title", ""),
            "passed": is_passed,
            "status": status_val,
            "penalty": penalty,
            "timestamp": eval_item.get("timestamp") if eval_item else None,
            "details": eval_item.get("details") if eval_item else "Qoida tekshirilmadi",
        })

    score = int(round((earned_weight / total_weight) * 100)) if total_weight > 0 else 100
    score = max(0, min(100, score))

    if score < 50:
        anomaly_points += 25

    return score, anomaly_points, enriched_breakdown


async def process_call_evaluation(
    session: AsyncSession,
    eval_id: int,
    force: bool = False,
    expected_account_id: Optional[int] = None,
    claimed: bool = False,
) -> bool:
    """Обрабатывает один звонок с защитой от BOLA, переводом в processing и retry-логикой."""
    now_utc = datetime.now(timezone.utc)
    stmt = select(QcCallEvaluation).where(QcCallEvaluation.id == eval_id)
    if expected_account_id is not None:
        stmt = stmt.where(QcCallEvaluation.account_id == expected_account_id)

    res = await session.execute(stmt)
    call_eval = res.scalar_one_or_none()
    if not call_eval:
        return False

    # Concurrency guard: never run concurrently over a fresh 'processing' row unless already claimed by caller
    if not claimed and call_eval.status == "processing":
        started_at = call_eval.processing_started_at
        if started_at is not None and started_at.tzinfo is None:
            started_at = started_at.replace(tzinfo=timezone.utc)
        if started_at is not None and (now_utc - started_at) < timedelta(minutes=STALE_PROCESSING_MINUTES):
            logger.warning(f"QC call #{eval_id} is already processing (started_at={started_at}); skipping concurrent run.")
            return False

    account_id = call_eval.account_id
    acc = (await session.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        logger.warning(f"Account #{account_id} not found, skipping evaluation of call #{eval_id}")
        return False

    qc_settings = (await session.execute(select(QcSettings).where(QcSettings.account_id == account_id))).scalar_one_or_none()
    if not qc_settings or not qc_settings.is_enabled:
        if call_eval.status == "processing":
            call_eval.status = "skipped_qc_disabled"
            call_eval.skip_reason = "Контроль качества отключен"
            call_eval.processing_started_at = None
            call_eval.next_retry_at = None
            call_eval.updated_at = now_utc
            await session.commit()
        return False

    input_source = (qc_settings.input_source or "audio").strip().lower()
    if input_source not in ("audio", "transcript"):
        input_source = "audio"

    qc_provider = (
        normalize_ai_provider(getattr(qc_settings, "ai_provider", "gemini"))
        if input_source == "transcript"
        else "gemini"
    )
    if qc_provider == "openai" and not acc.openai_encrypted_token:
        logger.warning(f"Account #{account_id}: no OpenAI token, skipping evaluation of call #{eval_id}")
        if call_eval.status == "processing":
            call_eval.status = "error"
            call_eval.error_message = "Не настроен API-ключ OpenAI"
            call_eval.skip_reason = "Не настроен API-ключ OpenAI"
            call_eval.processing_started_at = None
            call_eval.next_retry_at = None
            call_eval.updated_at = now_utc
            await session.commit()
        return False
    if qc_provider != "openai" and not acc.ai_encrypted_token:
        logger.warning(f"Account #{account_id}: no Gemini token, skipping evaluation of call #{eval_id}")
        if call_eval.status == "processing":
            call_eval.status = "error"
            call_eval.error_message = "Не настроен API-ключ Gemini"
            call_eval.skip_reason = "Не настроен API-ключ Gemini"
            call_eval.processing_started_at = None
            call_eval.next_retry_at = None
            call_eval.updated_at = now_utc
            await session.commit()
        return False

    if input_source == "audio" and not (call_eval.recording_url or "").strip():
        if call_eval.status == "processing":
            call_eval.status = "skipped_no_audio"
            call_eval.skip_reason = "Нет ссылки на аудиозапись"
            call_eval.processing_started_at = None
            call_eval.next_retry_at = None
            call_eval.updated_at = now_utc
            await session.commit()
        return False

    if not force:
        # Проверяем, не был ли звонок совершен до активации КК
        if qc_settings.activated_at and call_eval.call_date:
            if call_eval.call_date < qc_settings.activated_at:
                call_eval.status = "skipped_qc_disabled"
                call_eval.skip_reason = "Звонок совершен до активации контроля качества"
                call_eval.processing_started_at = None
                call_eval.next_retry_at = None
                call_eval.updated_at = now_utc
                await session.commit()
                return True

        if input_source != "transcript":
            disabled_pipelines = set(qc_settings.disabled_pipeline_ids or [])
            if disabled_pipelines:
                if not call_eval.pipeline_id and call_eval.lead_id:
                    lead_row = (await session.execute(
                        select(Lead.pipeline_id).where(Lead.id == call_eval.lead_id)
                    )).first()
                    if lead_row and lead_row[0]:
                        call_eval.pipeline_id = lead_row[0]

                if call_eval.pipeline_id in disabled_pipelines or not call_eval.pipeline_id:
                    call_eval.status = "skipped_pipeline"
                    call_eval.skip_reason = "Анализ отключён для данной воронки"
                    call_eval.processing_started_at = None
                    call_eval.next_retry_at = None
                    call_eval.updated_at = now_utc
                    await session.commit()
                    return True

            min_dur = 20 if qc_settings.min_duration_sec is None else qc_settings.min_duration_sec
            max_dur = 600 if qc_settings.max_duration_sec is None else qc_settings.max_duration_sec
            dur = call_eval.duration_seconds or 0
            if dur > 0 and (dur < min_dur or dur > max_dur):
                call_eval.status = "skipped_duration"
                call_eval.skip_reason = f"Длительность {dur} сек вне диапазона ({min_dur}-{max_dur} сек)"
                call_eval.processing_started_at = None
                call_eval.next_retry_at = None
                call_eval.updated_at = now_utc
                await session.commit()
                return True

    transcript_id_val: Optional[int] = None
    source_mode_val = "audio"

    if input_source == "transcript":
        ct = (
            await session.execute(
                select(CallTranscript).where(
                    CallTranscript.account_id == account_id,
                    CallTranscript.external_call_id == call_eval.external_call_id,
                )
            )
        ).scalar_one_or_none()
        if ct is None and call_eval.id is not None:
            ct = (
                await session.execute(
                    select(CallTranscript).where(CallTranscript.call_id == call_eval.id)
                )
            ).scalar_one_or_none()

        if ct is None or ct.status in ("pending", "processing"):
            wait_ts = datetime.now(timezone.utc)
            call_eval.status = "pending"
            call_eval.processing_started_at = None
            call_eval.next_retry_at = wait_ts + timedelta(seconds=30)
            call_eval.updated_at = wait_ts
            await session.commit()
            return False

        if ct.status in ("failed", "skipped"):
            skip_ts = datetime.now(timezone.utc)
            reason_suffix = (ct.skip_reason or ct.error_message or "").strip()
            call_eval.status = "skipped_no_transcript"
            call_eval.source_mode = "transcript"
            call_eval.transcript_id = ct.id
            call_eval.skip_reason = f"transcript_{ct.status}: {reason_suffix}"[:1000]
            call_eval.error_message = ct.error_message
            call_eval.processing_started_at = None
            call_eval.next_retry_at = None
            call_eval.updated_at = skip_ts
            await session.commit()
            return False

        transcript_text = _format_transcript_for_llm(ct.segments, ct.speaker_map, ct.raw_text)
        if not transcript_text:
            skip_ts = datetime.now(timezone.utc)
            call_eval.status = "skipped_no_transcript"
            call_eval.source_mode = "transcript"
            call_eval.transcript_id = ct.id
            call_eval.skip_reason = "transcript_completed_empty"
            call_eval.processing_started_at = None
            call_eval.next_retry_at = None
            call_eval.updated_at = skip_ts
            await session.commit()
            return False

        if ct.audio_duration_sec is not None and ct.audio_duration_sec > 0:
            call_eval.measured_duration_sec = int(round(ct.audio_duration_sec))

        eff_dur = ct.audio_duration_sec or call_eval.duration_seconds or 0

        # Блокировка от состояния гонки: переводим в processing и инкрементируем attempts (если не захвачено claim_pending_calls)
        if not claimed:
            stale_threshold = now_utc - timedelta(minutes=STALE_PROCESSING_MINUTES)
            claim_res = await session.execute(
                update(QcCallEvaluation)
                .where(
                    QcCallEvaluation.id == eval_id,
                    or_(
                        QcCallEvaluation.status != "processing",
                        QcCallEvaluation.processing_started_at.is_(None),
                        QcCallEvaluation.processing_started_at < stale_threshold,
                    ),
                )
                .values(
                    status="processing",
                    attempts=func.coalesce(QcCallEvaluation.attempts, 0) + 1,
                    processing_started_at=now_utc,
                    next_retry_at=None,
                    updated_at=now_utc,
                )
            )
            if (claim_res.rowcount or 0) == 0:
                await session.rollback()
                logger.warning(f"QC call #{eval_id} could not be claimed (already processing).")
                return False
            await session.commit()
            await session.refresh(call_eval)
            if ct.audio_duration_sec is not None and ct.audio_duration_sec > 0:
                call_eval.measured_duration_sec = int(round(ct.audio_duration_sec))

        rules = await get_active_rules(session, account_id, call_eval.pipeline_id)
        source_mode_val = "transcript"
        transcript_id_val = ct.id

        try:
            if qc_provider == "openai":
                openai_key = decrypt_token(acc.openai_encrypted_token)
                openai_model = normalize_openai_model(qc_settings.ai_model)
                analysis = await _evaluate_call_transcript_with_openai_or_raise(
                    api_key=openai_key,
                    model_name=openai_model,
                    transcript_text=transcript_text,
                    rules=rules,
                    system_prompt=qc_settings.system_prompt,
                    duration_sec=eff_dur,
                    company_context=acc.ai_company_context,
                )
            else:
                gemini_key = decrypt_token(acc.ai_encrypted_token)
                analysis = await _evaluate_call_transcript_with_gemini_or_raise(
                    api_key=gemini_key,
                    model_name=qc_settings.ai_model or acc.ai_model or "gemini-2.0-flash",
                    transcript_text=transcript_text,
                    rules=rules,
                    system_prompt=qc_settings.system_prompt,
                    duration_sec=eff_dur,
                    company_context=acc.ai_company_context,
                )
        except Exception as e:
            _apply_qc_failure(
                call_eval,
                f"Ошибка ответа нейросети при анализе: {e}",
                retryable=_is_retryable_error(e),
                force=force,
            )
            await session.commit()
            return False
    else:
        # Блокировка от состояния гонки: переводим в processing и инкрементируем attempts (если не захвачено claim_pending_calls)
        if not claimed:
            stale_threshold = now_utc - timedelta(minutes=STALE_PROCESSING_MINUTES)
            claim_res = await session.execute(
                update(QcCallEvaluation)
                .where(
                    QcCallEvaluation.id == eval_id,
                    or_(
                        QcCallEvaluation.status != "processing",
                        QcCallEvaluation.processing_started_at.is_(None),
                        QcCallEvaluation.processing_started_at < stale_threshold,
                    ),
                )
                .values(
                    status="processing",
                    attempts=func.coalesce(QcCallEvaluation.attempts, 0) + 1,
                    processing_started_at=now_utc,
                    next_retry_at=None,
                    updated_at=now_utc,
                )
            )
            if (claim_res.rowcount or 0) == 0:
                await session.rollback()
                logger.warning(f"QC call #{eval_id} could not be claimed (already processing).")
                return False
            await session.commit()
            await session.refresh(call_eval)

        gemini_key = decrypt_token(acc.ai_encrypted_token)
        rules = await get_active_rules(session, account_id, call_eval.pipeline_id)

        # Скачивание аудиозаписи
        try:
            audio_bytes, mime_type = await _fetch_audio_bytes_or_raise(call_eval.recording_url.strip())
        except Exception as e:
            _apply_qc_failure(
                call_eval,
                f"Ошибка скачивания аудио: {e}",
                retryable=_is_retryable_error(e),
                force=force,
            )
            await session.commit()
            return False

        # Замер реальной длительности через тредпул (не мутируем исходный duration_seconds из CRM)
        actual_duration = await get_audio_duration_seconds(audio_bytes, mime_type)
        measured_dur = int(round(actual_duration)) if actual_duration > 0 else None
        if measured_dur is not None:
            call_eval.measured_duration_sec = measured_dur

        # Проверка фактической длительности звука
        if not force:
            min_dur = 20 if qc_settings.min_duration_sec is None else qc_settings.min_duration_sec
            max_dur = 600 if qc_settings.max_duration_sec is None else qc_settings.max_duration_sec
            eff_dur = measured_dur or call_eval.duration_seconds or 0
            if eff_dur < min_dur or eff_dur > max_dur:
                call_eval.status = "skipped_duration"
                call_eval.skip_reason = f"Реальная длительность {eff_dur} сек вне диапазона ({min_dur}-{max_dur} сек)"
                call_eval.processing_started_at = None
                call_eval.next_retry_at = None
                call_eval.updated_at = datetime.now(timezone.utc)
                await session.commit()
                return True

        # Анализ в Gemini с retry logic
        try:
            analysis = await _evaluate_call_with_gemini_or_raise(
                audio_bytes=audio_bytes,
                mime_type=mime_type,
                rules=rules,
                api_key=gemini_key,
                model_name=qc_settings.ai_model or acc.ai_model or "gemini-2.0-flash",
                custom_prompt=qc_settings.system_prompt,
                company_context=acc.ai_company_context,
            )
        except Exception as e:
            _apply_qc_failure(
                call_eval,
                f"Ошибка ответа нейросети при анализе: {e}",
                retryable=_is_retryable_error(e),
                force=force,
            )
            await session.commit()
            return False

    if not analysis:
        _apply_qc_failure(
            call_eval,
            "Ошибка ответа нейросети при анализе (пустой ответ или фильтр безопасности)",
            retryable=False,
            force=force,
        )
        await session.commit()
        return False

    # Математический расчет оценки
    rules_eval = analysis.get("rules_evaluation") or []
    score, anomaly_points, enriched_breakdown = calculate_score_and_anomalies(rules_eval, rules)

    # Формирование списка ошибок (N/A исключается: passed is False)
    errors_list = build_errors_list_from_breakdown(enriched_breakdown)

    # Сохранение результатов
    call_eval.status = "completed"
    call_eval.source_mode = source_mode_val
    call_eval.transcript_id = transcript_id_val
    call_eval.overall_score = score
    call_eval.rules_breakdown = enriched_breakdown
    call_eval.errors_list = errors_list
    call_eval.summary = _clean_optional_ai_text(analysis.get("summary"))
    call_eval.bottleneck = _clean_optional_ai_text(analysis.get("bottleneck"))
    call_eval.recommendation = _clean_optional_ai_text(analysis.get("recommendation"))
    call_eval.anomaly_points = anomaly_points
    call_eval.error_message = None
    call_eval.skip_reason = None
    call_eval.processing_started_at = None
    call_eval.next_retry_at = None
    call_eval.updated_at = datetime.now(timezone.utc)

    await session.commit()
    logger.info(f"Successfully evaluated call #{call_eval.id} (score={score}%, source_mode={source_mode_val})")
    return True


async def qualify_raw_calls(session: AsyncSession, account_id: Optional[int] = None, batch_size: int = 500) -> int:
    """
    Квалифицирует сырые звонки из crm_sync (status='raw') и звонки с поздно пришедшими метаданными
    (skipped_no_audio, skipped_pipeline, skipped_not_answered), с устранением N+1 запросов.
    """
    pipeline_not_disabled_sql = text("""
        NOT EXISTS (
            SELECT 1
            FROM qc_settings qs
            WHERE qs.account_id = qc_call_evaluations.account_id
              AND (
                  (CASE WHEN jsonb_typeof(qs.disabled_pipeline_ids) = 'array' THEN qs.disabled_pipeline_ids ELSE '[]'::jsonb END)
                      @> to_jsonb(qc_call_evaluations.pipeline_id)
                  OR (CASE WHEN jsonb_typeof(qs.disabled_pipeline_ids) = 'array' THEN qs.disabled_pipeline_ids ELSE '[]'::jsonb END)
                      @> to_jsonb(qc_call_evaluations.pipeline_id::text)
              )
        )
    """)

    stmt = select(QcCallEvaluation).where(
        or_(
            QcCallEvaluation.status == "raw",
            and_(
                QcCallEvaluation.status == "skipped_no_audio",
                QcCallEvaluation.recording_url.is_not(None),
                func.btrim(QcCallEvaluation.recording_url) != "",
            ),
            and_(
                QcCallEvaluation.status == "skipped_pipeline",
                QcCallEvaluation.pipeline_id.is_not(None),
                pipeline_not_disabled_sql,
            ),
            and_(
                QcCallEvaluation.status == "skipped_not_answered",
                QcCallEvaluation.duration_seconds > 0,
                or_(QcCallEvaluation.call_status == 4, QcCallEvaluation.call_status.is_(None)),
            ),
        )
    )
    if account_id is not None:
        stmt = stmt.where(QcCallEvaluation.account_id == account_id)
    stmt = stmt.order_by(QcCallEvaluation.id.asc()).limit(batch_size)

    raw_calls = (await session.execute(stmt)).scalars().all()
    if not raw_calls:
        return 0

    now_utc = datetime.now(timezone.utc)

    # 1. Батчевая предзагрузка настроек QcSettings (устранение N+1)
    acc_ids = {c.account_id for c in raw_calls}
    qc_rows = (await session.execute(
        select(QcSettings).where(QcSettings.account_id.in_(acc_ids))
    )).scalars().all()
    qc_settings_cache = {q.account_id: q for q in qc_rows}

    # 1b. Для аккаунтов в transcript-режиме предзагружаем transcription_settings и уже существующие транскрипты
    transcript_acc_ids = {
        acc_id
        for acc_id, q in qc_settings_cache.items()
        if (q.input_source or "audio").strip().lower() == "transcript"
    }
    tr_settings_cache: Dict[int, Dict[str, Any]] = {}
    existing_tr_keys: set[Tuple[int, str]] = set()
    if transcript_acc_ids:
        tr_acc_rows = (
            await session.execute(
                select(Account.id, Account.transcription_settings).where(
                    Account.id.in_(transcript_acc_ids)
                )
            )
        ).all()
        tr_settings_cache = {
            row[0]: parse_transcription_settings(row[1]) for row in tr_acc_rows
        }
        tr_ext_ids = {
            c.external_call_id
            for c in raw_calls
            if c.account_id in transcript_acc_ids and c.external_call_id
        }
        if tr_ext_ids:
            tr_rows = (
                await session.execute(
                    select(CallTranscript.account_id, CallTranscript.external_call_id).where(
                        CallTranscript.account_id.in_(transcript_acc_ids),
                        CallTranscript.external_call_id.in_(tr_ext_ids),
                    )
                )
            ).all()
            existing_tr_keys = {(row[0], row[1]) for row in tr_rows}

    # 2. Батчевая предзагрузка pipeline_id для сделок без воронки (устранение N+1)
    missing_lead_ids = {c.lead_id for c in raw_calls if not c.pipeline_id and c.lead_id}
    lead_pipe_map: Dict[int, Optional[int]] = {}
    if missing_lead_ids:
        lead_rows = (await session.execute(
            select(Lead.id, Lead.pipeline_id).where(Lead.id.in_(missing_lead_ids))
        )).all()
        lead_pipe_map = {row[0]: row[1] for row in lead_rows}

    qualified_count = 0

    for call in raw_calls:
        qc_set = qc_settings_cache.get(call.account_id)
        is_transcript_mode = bool(
            qc_set and (qc_set.input_source or "audio").strip().lower() == "transcript"
        )
        tr_cfg = tr_settings_cache.get(call.account_id) if is_transcript_mode else None
        has_transcript = (
            (call.account_id, call.external_call_id) in existing_tr_keys
            if is_transcript_mode
            else False
        )

        # 1. Проверка ответа телефонии
        if call.call_status is not None and call.call_status != 4:
            call.status = "skipped_not_answered"
            call.skip_reason = CALL_STATUS_DESCRIPTIONS.get(call.call_status, f"код статуса {call.call_status}")
            call.processing_started_at = None
            call.next_retry_at = None
            call.updated_at = now_utc
            qualified_count += 1
            continue
        if call.duration_seconds is not None and call.duration_seconds <= 0:
            call.status = "skipped_not_answered"
            call.skip_reason = "Длительность звонка 0 сек (недозвон)"
            call.processing_started_at = None
            call.next_retry_at = None
            call.updated_at = now_utc
            qualified_count += 1
            continue

        # 2. Проверка ссылки на аудиозапись (в transcript-режиме пропускаем только если транскрипта ещё нет)
        if not (call.recording_url or "").strip() and not (is_transcript_mode and has_transcript):
            call.status = "skipped_no_audio"
            call.skip_reason = "Нет ссылки на аудиозапись"
            call.processing_started_at = None
            call.next_retry_at = None
            call.updated_at = now_utc
            qualified_count += 1
            continue

        # 3. Проверка активности модуля контроля качества
        if not qc_set or not qc_set.is_enabled:
            call.status = "skipped_qc_disabled"
            call.skip_reason = "Контроль качества отключен"
            call.processing_started_at = None
            call.next_retry_at = None
            call.updated_at = now_utc
            qualified_count += 1
            continue

        # 4. Проверка даты активации КК / транскрибации или архивности (НИКОГДА не падаем на updated_at)
        act_time = qc_set.activated_at
        if act_time and call.call_date < act_time:
            call.status = "skipped_historical"
            call.skip_reason = "Архивный звонок (до активации КК)"
            call.processing_started_at = None
            call.next_retry_at = None
            call.updated_at = now_utc
            qualified_count += 1
            continue
        elif not act_time and call.call_date < (now_utc - timedelta(days=2)):
            call.status = "skipped_historical"
            call.skip_reason = "Архивный звонок (старше 2 дней)"
            call.processing_started_at = None
            call.next_retry_at = None
            call.updated_at = now_utc
            qualified_count += 1
            continue

        if is_transcript_mode and tr_cfg and not has_transcript:
            tr_act_dt = tr_cfg.get("activated_at_dt")
            if tr_act_dt and call.call_date < tr_act_dt:
                call.status = "skipped_historical"
                call.skip_reason = "Архивный звонок (до активации транскрибации)"
                call.processing_started_at = None
                call.next_retry_at = None
                call.updated_at = now_utc
                qualified_count += 1
                continue

        # 5. Исключенные воронки
        if not call.pipeline_id and call.lead_id:
            call.pipeline_id = lead_pipe_map.get(call.lead_id)

        if is_transcript_mode:
            if tr_cfg and not has_transcript:
                tr_disabled_pipes = set(tr_cfg.get("disabled_pipeline_ids") or [])
                if tr_disabled_pipes and call.pipeline_id in tr_disabled_pipes:
                    call.status = "skipped_pipeline"
                    call.skip_reason = "Транскрибация отключена для данной воронки"
                    call.processing_started_at = None
                    call.next_retry_at = None
                    call.updated_at = now_utc
                    qualified_count += 1
                    continue

                tr_min_dur = int(tr_cfg.get("min_duration_sec") or 0)
                tr_max_dur = int(tr_cfg.get("max_duration_sec") or 14400)
                dur = call.duration_seconds or 0
                if dur < tr_min_dur or dur > tr_max_dur:
                    call.status = "skipped_duration"
                    call.skip_reason = "Вне диапазона длительности транскрибации"
                    call.processing_started_at = None
                    call.next_retry_at = None
                    call.updated_at = now_utc
                    qualified_count += 1
                    continue
        else:
            disabled_pipes = set(qc_set.disabled_pipeline_ids or [])
            if disabled_pipes:
                if call.pipeline_id in disabled_pipes or not call.pipeline_id:
                    call.status = "skipped_pipeline"
                    call.skip_reason = "Анализ отключён для данной воронки"
                    call.processing_started_at = None
                    call.next_retry_at = None
                    call.updated_at = now_utc
                    qualified_count += 1
                    continue

            # 6. Пороги длительности звонка
            min_dur = 20 if qc_set.min_duration_sec is None else qc_set.min_duration_sec
            max_dur = 600 if qc_set.max_duration_sec is None else qc_set.max_duration_sec
            dur = call.duration_seconds or 0
            if dur < min_dur or dur > max_dur:
                call.status = "skipped_duration"
                call.skip_reason = "Вне диапазона автоматического анализа"
                call.processing_started_at = None
                call.next_retry_at = None
                call.updated_at = now_utc
                qualified_count += 1
                continue

        call.status = "pending"
        call.skip_reason = None
        call.processing_started_at = None
        call.next_retry_at = None
        call.updated_at = now_utc
        qualified_count += 1

    await session.commit()
    return qualified_count


async def recover_stale_processing_calls(session: AsyncSession, stale_minutes: int = STALE_PROCESSING_MINUTES) -> int:
    """Возвращает зависшие в 'processing' звонки в 'pending' (или 'error' при исчерпании attempts)."""
    now_utc = datetime.now(timezone.utc)
    stale_threshold = now_utc - timedelta(minutes=stale_minutes)
    stale_cond = and_(
        QcCallEvaluation.status == "processing",
        func.coalesce(QcCallEvaluation.processing_started_at, QcCallEvaluation.created_at) < stale_threshold,
    )
    retry_res = await session.execute(
        update(QcCallEvaluation)
        .where(stale_cond, func.coalesce(QcCallEvaluation.attempts, 0) < MAX_ATTEMPTS)
        .values(
            status="pending",
            processing_started_at=None,
            next_retry_at=None,
            updated_at=now_utc,
        )
    )
    fail_res = await session.execute(
        update(QcCallEvaluation)
        .where(stale_cond, func.coalesce(QcCallEvaluation.attempts, 0) >= MAX_ATTEMPTS)
        .values(
            status="error",
            processing_started_at=None,
            next_retry_at=None,
            error_message="Exceeded max processing attempts",
            skip_reason="max_attempts_exceeded",
            updated_at=now_utc,
        )
    )
    recovered = int(retry_res.rowcount or 0)
    failed = int(fail_res.rowcount or 0)
    if recovered > 0 or failed > 0:
        await session.commit()
        if recovered > 0:
            logger.warning(f"Recovered {recovered} stale 'processing' QC call(s) back to 'pending'.")
        if failed > 0:
            logger.warning(f"Marked {failed} stale 'processing' QC call(s) as 'error' (max attempts exceeded).")
    return recovered + failed


async def claim_pending_calls(session: AsyncSession, limit: int) -> List[int]:
    """
    Атомарно выбирает звонки в статусе 'pending' честным round-robin по аккаунтам
    (FOR UPDATE SKIP LOCKED) и сразу переводит их в 'processing'.
    """
    await recover_stale_processing_calls(session, stale_minutes=STALE_PROCESSING_MINUTES)

    claim_sql = text("""
        WITH ranked AS (
            SELECT q.id,
                   ROW_NUMBER() OVER (PARTITION BY q.account_id ORDER BY q.id ASC) AS rn
            FROM qc_call_evaluations q
            JOIN qc_settings qs ON qs.account_id = q.account_id
            JOIN accounts a ON a.id = q.account_id
            WHERE q.status = 'pending'
              AND (q.next_retry_at IS NULL OR q.next_retry_at <= NOW())
              AND qs.is_enabled = TRUE
              AND a.ai_enabled = TRUE
              AND a.status = 'connected'
              AND a.sync_status = 'active'
              AND (
                  COALESCE(qs.input_source, 'audio') <> 'transcript'
                  OR EXISTS (
                      SELECT 1
                      FROM call_transcripts ct
                      WHERE ct.account_id = q.account_id
                        AND ct.external_call_id = q.external_call_id
                        AND ct.status IN ('completed', 'failed', 'skipped')
                  )
              )
        ),
        picked AS (
            SELECT q.id
            FROM qc_call_evaluations q
            JOIN ranked r ON r.id = q.id
            ORDER BY r.rn ASC, q.id ASC
            LIMIT :limit
            FOR UPDATE OF q SKIP LOCKED
        )
        UPDATE qc_call_evaluations q
        SET status = 'processing',
            attempts = COALESCE(q.attempts, 0) + 1,
            processing_started_at = NOW(),
            next_retry_at = NULL,
            updated_at = NOW()
        FROM picked p
        WHERE q.id = p.id
          AND q.status = 'pending'
        RETURNING q.id
    """)
    res = await session.execute(claim_sql, {"limit": max(1, limit)})
    claimed_ids = list(res.scalars().all())
    await session.commit()
    return claimed_ids


async def _evaluate_claimed_calls(claimed_ids: List[int], concurrency: int) -> int:
    """Параллельно обрабатывает захваченные звонки с изолированной AsyncSession на каждый звонок."""
    if not claimed_ids:
        return 0

    sem = asyncio.Semaphore(max(1, concurrency))

    async def _eval_one(call_id: int) -> bool:
        async with sem:
            try:
                async with AsyncSessionLocal() as call_session:
                    return await process_call_evaluation(call_session, call_id, claimed=True)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"Error evaluating pending call #{call_id}: {e}", exc_info=True)
                try:
                    async with AsyncSessionLocal() as err_session:
                        err_txt = f"Внутренняя ошибка: {str(e)[:200]}"
                        await err_session.execute(
                            update(QcCallEvaluation)
                            .where(
                                QcCallEvaluation.id == call_id,
                                QcCallEvaluation.status == "processing",
                            )
                            .values(
                                status="error",
                                error_message=err_txt,
                                skip_reason=err_txt,
                                processing_started_at=None,
                                next_retry_at=None,
                                updated_at=datetime.now(timezone.utc),
                            )
                        )
                        await err_session.commit()
                except Exception:
                    pass
                return False

    results = await asyncio.gather(*(_eval_one(cid) for cid in claimed_ids))
    return sum(1 for ok in results if ok)


async def process_pending_calls(session: AsyncSession, limit: Optional[int] = None) -> int:
    """Выбирает звонки в статусе 'pending' (fair round-robin) и обрабатывает их параллельно."""
    concurrency = max(1, settings.QC_WORKER_CONCURRENCY)
    batch_limit = limit if limit is not None else max(concurrency * 2, 4)
    claimed_ids = await claim_pending_calls(session, limit=batch_limit)
    if not claimed_ids:
        return 0
    return await _evaluate_claimed_calls(claimed_ids, concurrency=concurrency)


def _normalize_asyncpg_dsn() -> str:
    dsn = settings.DATABASE_URL
    if dsn.startswith("postgresql+asyncpg://"):
        return dsn.replace("postgresql+asyncpg://", "postgresql://", 1)
    return dsn


async def _listen_transcript_ready_loop(wakeup: asyncio.Event) -> None:
    dsn = _normalize_asyncpg_dsn()
    while True:
        conn: Optional[asyncpg.Connection] = None
        try:
            conn = await asyncpg.connect(dsn=dsn)

            def _cb(_connection, _pid, _channel, _payload):
                wakeup.set()

            await conn.add_listener("call_transcript_ready", _cb)
            logger.info("QC LISTEN active on 'call_transcript_ready'")
            while True:
                await asyncio.sleep(30.0)
                await conn.execute("SELECT 1")
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.warning(f"QC LISTEN error: {e}; reconnecting in 3s")
            await asyncio.sleep(3.0)
        finally:
            if conn is not None:
                try:
                    await conn.close()
                except Exception:
                    pass


async def qc_background_worker():
    """Фоновый воркер бэкенда для параллельной и честной обработки очереди звонков."""
    concurrency = max(1, settings.QC_WORKER_CONCURRENCY)
    batch_limit = max(concurrency * 2, 4)
    wakeup = asyncio.Event()
    listener_task = asyncio.create_task(_listen_transcript_ready_loop(wakeup), name="qc_transcript_listen")
    logger.info(
        f"🚀 QC Background Worker started in Backend "
        f"(concurrency={concurrency}, batch_limit={batch_limit})."
    )
    try:
        while True:
            wakeup.clear()
            sleep_sec = 10
            try:
                async with AsyncSessionLocal() as q_session:
                    qualified = await qualify_raw_calls(q_session, batch_size=500)
                    if qualified > 0:
                        logger.info(f"QC Worker qualified {qualified} raw calls.")

                async with AsyncSessionLocal() as c_session:
                    claimed_ids = await claim_pending_calls(c_session, limit=batch_limit)

                if claimed_ids:
                    processed = await _evaluate_claimed_calls(claimed_ids, concurrency=concurrency)
                    if processed > 0:
                        logger.info(f"QC Worker processed {processed}/{len(claimed_ids)} pending calls.")
                    if len(claimed_ids) >= batch_limit:
                        # Backlog exists — continue immediately after a short pause
                        sleep_sec = 1
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"QC Background Worker iteration error: {e}", exc_info=True)

            try:
                await asyncio.wait_for(wakeup.wait(), timeout=sleep_sec)
            except asyncio.TimeoutError:
                pass
    finally:
        listener_task.cancel()
        await asyncio.gather(listener_task, return_exceptions=True)
        logger.info("QC Background Worker stopped.")


def parse_date_param(d_str: Optional[str], is_end: bool = False) -> Optional[datetime]:
    if not d_str:
        return None
    d_clean = d_str.strip()
    if not d_clean:
        return None
    try:
        if "T" in d_clean:
            dt = datetime.fromisoformat(d_clean.replace("Z", "+00:00"))
        else:
            time_part = "23:59:59+00:00" if is_end else "00:00:00+00:00"
            dt = datetime.fromisoformat(f"{d_clean}T{time_part}")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def parse_ids_list(ids_str: Optional[str]) -> List[int]:
    if not ids_str:
        return []
    res = []
    for x in ids_str.split(","):
        x = x.strip()
        if x.isdigit():
            res.append(int(x))
    return res


async def fetch_qc_calls(
    db: AsyncSession,
    account_id: int,
    *,
    page: int = 1,
    limit: int = 20,
    score_filter: Optional[str] = None,
    manager_id: Optional[int] = None,
    managers: Optional[str] = None,
    pipeline_id: Optional[int] = None,
    status: Optional[str] = None,
    deal_status: Optional[str] = None,
    tags: Optional[str] = None,
    search: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> Dict[str, Any]:
    """Read-only paginated QC call evaluations query."""
    stmt = (
        select(
            QcCallEvaluation,
            Lead.name.label("lead_name"),
            Pipeline.name.label("pipeline_name"),
            AmoUser.name.label("manager_name"),
        )
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(Pipeline, QcCallEvaluation.pipeline_id == Pipeline.id)
        .outerjoin(AmoUser, QcCallEvaluation.amo_user_id == AmoUser.id)
        .where(QcCallEvaluation.account_id == account_id)
    )

    count_stmt = (
        select(func.count(QcCallEvaluation.id))
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(QcCallEvaluation.account_id == account_id)
    )

    if score_filter == "low":
        stmt = stmt.where(QcCallEvaluation.overall_score < 50)
        count_stmt = count_stmt.where(QcCallEvaluation.overall_score < 50)
    elif score_filter == "med":
        stmt = stmt.where(and_(QcCallEvaluation.overall_score >= 50, QcCallEvaluation.overall_score < 75))
        count_stmt = count_stmt.where(and_(QcCallEvaluation.overall_score >= 50, QcCallEvaluation.overall_score < 75))
    elif score_filter == "high":
        stmt = stmt.where(QcCallEvaluation.overall_score >= 75)
        count_stmt = count_stmt.where(QcCallEvaluation.overall_score >= 75)

    m_ids = parse_ids_list(managers)
    if m_ids:
        stmt = stmt.where(QcCallEvaluation.amo_user_id.in_(m_ids))
        count_stmt = count_stmt.where(QcCallEvaluation.amo_user_id.in_(m_ids))
    elif manager_id:
        stmt = stmt.where(QcCallEvaluation.amo_user_id == manager_id)
        count_stmt = count_stmt.where(QcCallEvaluation.amo_user_id == manager_id)

    if pipeline_id:
        p_cond = or_(QcCallEvaluation.pipeline_id == pipeline_id, Lead.pipeline_id == pipeline_id)
        stmt = stmt.where(p_cond)
        count_stmt = count_stmt.where(p_cond)

    if status and status != "all":
        stmt = stmt.where(QcCallEvaluation.status == status)
        count_stmt = count_stmt.where(QcCallEvaluation.status == status)

    if deal_status and deal_status != "all":
        statuses = [s.strip() for s in deal_status.split(",") if s.strip() in ("open", "won", "lost")]
        if statuses:
            stmt = stmt.where(Lead.status.in_(statuses))
            count_stmt = count_stmt.where(Lead.status.in_(statuses))

    t_ids = parse_ids_list(tags)
    if t_ids:
        tag_subq = select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))
        stmt = stmt.where(Lead.id.in_(tag_subq))
        count_stmt = count_stmt.where(Lead.id.in_(tag_subq))

    if search and search.strip():
        s_term = f"%{search.strip()}%"
        stmt = stmt.where(or_(QcCallEvaluation.phone.ilike(s_term), Lead.name.ilike(s_term)))
        count_stmt = count_stmt.where(or_(QcCallEvaluation.phone.ilike(s_term), Lead.name.ilike(s_term)))

    d_from = parse_date_param(date_from, is_end=False)
    if d_from:
        stmt = stmt.where(QcCallEvaluation.call_date >= d_from)
        count_stmt = count_stmt.where(QcCallEvaluation.call_date >= d_from)

    d_to = parse_date_param(date_to, is_end=True)
    if d_to:
        stmt = stmt.where(QcCallEvaluation.call_date <= d_to)
        count_stmt = count_stmt.where(QcCallEvaluation.call_date <= d_to)

    total = (await db.execute(count_stmt)).scalar() or 0

    stmt = stmt.order_by(QcCallEvaluation.call_date.desc()).offset((page - 1) * limit).limit(limit)
    rows = (await db.execute(stmt)).all()

    call_refs = [(call.id, call.account_id, call.external_call_id) for call, _, _, _ in rows]
    tr_meta_map = await fetch_transcript_meta_by_call_ids(db, call_refs)

    items = []
    for call, lead_name, pipeline_name, manager_name in rows:
        tr_meta = tr_meta_map.get(call.id) or {}
        eff_tr_id = call.transcript_id or tr_meta.get("transcriptId")
        items.append(
            CallEvaluationItemDto(
                id=call.id,
                externalCallId=call.external_call_id,
                leadId=call.lead_id,
                leadName=lead_name,
                pipelineId=call.pipeline_id,
                pipelineName=pipeline_name,
                managerId=call.amo_user_id,
                managerName=manager_name,
                phone=call.phone,
                callDirection=call.call_direction,
                callDate=call.call_date,
                durationSeconds=call.duration_seconds,
                recordingUrl=call.recording_url,
                status=call.status,
                skipReason=call.skip_reason,
                overallScore=call.overall_score,
                rulesBreakdown=call.rules_breakdown,
                errorsList=call.errors_list,
                bottleneck=call.bottleneck,
                summary=call.summary,
                anomalyPoints=call.anomaly_points,
                sourceMode=call.source_mode or "audio",
                transcriptId=eff_tr_id,
                speechMetrics=tr_meta.get("speechMetrics"),
            )
        )

    return {
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
    }


async def fetch_qc_call_detail(
    db: AsyncSession,
    account_id: int,
    call_id: int,
) -> Optional[CallEvaluationDetailDto]:
    """Read-only single QC call evaluation detail."""
    stmt = (
        select(
            QcCallEvaluation,
            Lead.name.label("lead_name"),
            Pipeline.name.label("pipeline_name"),
            AmoUser.name.label("manager_name"),
        )
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(Pipeline, QcCallEvaluation.pipeline_id == Pipeline.id)
        .outerjoin(AmoUser, QcCallEvaluation.amo_user_id == AmoUser.id)
        .where(QcCallEvaluation.id == call_id, QcCallEvaluation.account_id == account_id)
    )
    row = (await db.execute(stmt)).first()
    if not row:
        return None

    call, lead_name, pipeline_name, manager_name = row
    tr_meta_map = await fetch_transcript_meta_by_call_ids(
        db, [(call.id, call.account_id, call.external_call_id)]
    )
    tr_meta = tr_meta_map.get(call.id) or {}
    eff_tr_id = call.transcript_id or tr_meta.get("transcriptId")
    return CallEvaluationDetailDto(
        id=call.id,
        externalCallId=call.external_call_id,
        leadId=call.lead_id,
        leadName=lead_name,
        pipelineId=call.pipeline_id,
        pipelineName=pipeline_name,
        managerId=call.amo_user_id,
        managerName=manager_name,
        phone=call.phone,
        callDirection=call.call_direction,
        callDate=call.call_date,
        durationSeconds=call.duration_seconds,
        recordingUrl=call.recording_url,
        status=call.status,
        skipReason=call.skip_reason,
        overallScore=call.overall_score,
        rulesBreakdown=call.rules_breakdown,
        errorsList=call.errors_list,
        bottleneck=call.bottleneck,
        summary=call.summary,
        transcript=call.transcript,
        recommendation=call.recommendation,
        anomalyPoints=call.anomaly_points,
        sourceMode=call.source_mode or "audio",
        transcriptId=eff_tr_id,
        speechMetrics=tr_meta.get("speechMetrics"),
    )


async def fetch_qc_stats(
    db: AsyncSession,
    account_id: int,
    *,
    pipeline_id: Optional[int] = None,
    managers: Optional[str] = None,
    tags: Optional[str] = None,
    deal_status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> QcStatsDto:
    """Read-only aggregated QC statistics and per-manager rule compliance."""
    cache_key = (
        f"qc_stats:{account_id}:{pipeline_id or 'all'}:{managers or ''}:"
        f"{tags or ''}:{deal_status or 'all'}:{date_from or ''}:{date_to or ''}"
    )
    cached = await cache_get_json(cache_key)
    if cached is not None:
        try:
            return QcStatsDto.model_validate(cached)
        except Exception:
            pass

    m_ids = parse_ids_list(managers)
    t_ids = parse_ids_list(tags)
    statuses = [s.strip() for s in deal_status.split(",") if s.strip() in ("won", "lost", "open")] if (deal_status and deal_status != "all") else []
    d_from = parse_date_param(date_from, is_end=False)
    d_to = parse_date_param(date_to, is_end=True)

    base_conditions = [QcCallEvaluation.account_id == account_id]
    if pipeline_id:
        base_conditions.append(or_(QcCallEvaluation.pipeline_id == pipeline_id, Lead.pipeline_id == pipeline_id))
    if m_ids:
        base_conditions.append(QcCallEvaluation.amo_user_id.in_(m_ids))
    if statuses:
        base_conditions.append(Lead.status.in_(statuses))
    if t_ids:
        base_conditions.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))))
    if d_from:
        base_conditions.append(QcCallEvaluation.call_date >= d_from)
    if d_to:
        base_conditions.append(QcCallEvaluation.call_date <= d_to)

    stats_stmt = (
        select(
            func.count(QcCallEvaluation.id).label("total_calls"),
            func.count(case((QcCallEvaluation.status == "completed", 1))).label("analyzed_calls"),
            func.coalesce(func.avg(case((QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score))), 0).label("avg_score"),
            func.coalesce(func.sum(case((QcCallEvaluation.status == "completed", QcCallEvaluation.anomaly_points))), 0).label("total_anomalies"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score < 50), 1))).label("low_score_calls"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score >= 75), 1))).label("high_score_calls"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*base_conditions)
    )
    s_row = (await db.execute(stats_stmt)).first()
    total_calls = s_row.total_calls or 0
    analyzed_calls = s_row.analyzed_calls or 0
    avg_score = float(s_row.avg_score or 0)
    total_anomalies = int(s_row.total_anomalies or 0)
    low_score_calls = s_row.low_score_calls or 0
    high_score_calls = s_row.high_score_calls or 0

    mistakes_stmt = (
        select(QcCallEvaluation.errors_list)
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*base_conditions, QcCallEvaluation.status == "completed", QcCallEvaluation.errors_list.isnot(None))
        .order_by(QcCallEvaluation.call_date.desc())
        .limit(100)
    )
    m_rows = (await db.execute(mistakes_stmt)).scalars().all()

    mistakes_counter = Counter()
    for err_list in m_rows:
        if isinstance(err_list, list):
            for err in err_list:
                if isinstance(err, str) and err.strip():
                    mistakes_counter[err.strip()] += 1

    top_mistakes = [{"mistake": m, "count": cnt} for m, cnt in mistakes_counter.most_common(5)]

    mgr_stmt = (
        select(
            QcCallEvaluation.amo_user_id,
            func.coalesce(AmoUser.name, "Не назначен").label("manager_name"),
            func.count(QcCallEvaluation.id).label("total_calls"),
            func.count(case((QcCallEvaluation.status == "completed", 1))).label("analyzed_calls"),
            func.coalesce(func.sum(QcCallEvaluation.duration_seconds), 0).label("total_duration_sec"),
            func.coalesce(func.avg(QcCallEvaluation.duration_seconds), 0).label("avg_duration_sec"),
            func.coalesce(func.avg(case((QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score))), 0).label("avg_score"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score < 50), 1))).label("low_score_calls"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score >= 75), 1))).label("high_score_calls"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(AmoUser, QcCallEvaluation.amo_user_id == AmoUser.id)
        .where(*base_conditions)
        .group_by(QcCallEvaluation.amo_user_id, AmoUser.name)
        .order_by(func.count(QcCallEvaluation.id).desc())
    )
    mgr_res = await db.execute(mgr_stmt)

    rules_meta_rows = []
    if pipeline_id:
        p_rules_stmt = (
            select(QcRule.id, QcRule.title)
            .where(QcRule.account_id == account_id, QcRule.pipeline_id == pipeline_id, QcRule.is_active == True)
            .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
        )
        rules_meta_rows = (await db.execute(p_rules_stmt)).all()
        if not rules_meta_rows:
            g_rules_stmt = (
                select(QcRule.id, QcRule.title)
                .where(QcRule.account_id == account_id, QcRule.pipeline_id.is_(None), QcRule.is_active == True)
                .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
            )
            rules_meta_rows = (await db.execute(g_rules_stmt)).all()
    else:
        all_rules_stmt = (
            select(QcRule.id, QcRule.title)
            .where(QcRule.account_id == account_id, QcRule.is_active == True)
            .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
        )
        rules_meta_rows = (await db.execute(all_rules_stmt)).all()

    rule_order_map: Dict[int, int] = {}
    rule_title_map: Dict[int, str] = {}
    for idx, (r_id, r_title) in enumerate(rules_meta_rows):
        rule_order_map[r_id] = idx
        if r_title:
            rule_title_map[r_id] = r_title
    active_rule_ids = set(rule_order_map.keys())
    has_db_rules = len(active_rule_ids) > 0

    # SQL-агрегация rules_breakdown в PostgreSQL (без выгрузки всех JSONB в Python)
    rb_src = (
        select(
            QcCallEvaluation.amo_user_id.label("amo_user_id"),
            QcCallEvaluation.rules_breakdown.label("rules_breakdown"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(
            *base_conditions,
            QcCallEvaluation.status == "completed",
            QcCallEvaluation.rules_breakdown.isnot(None),
            func.jsonb_typeof(QcCallEvaluation.rules_breakdown) == "array",
        )
        .subquery("qc_rb_src")
    )
    rb_elem = func.jsonb_array_elements(rb_src.c.rules_breakdown).table_valued(column("value", JSONB)).alias("qc_rb_elem")
    rb_raw_id = rb_elem.c.value["rule_id"].astext
    rb_raw_title = func.btrim(func.coalesce(rb_elem.c.value["rule_title"].astext, ""))
    rb_raw_passed = func.lower(func.btrim(func.coalesce(rb_elem.c.value["passed"].astext, "")))
    rb_raw_status = func.lower(func.btrim(func.coalesce(rb_elem.c.value["status"].astext, "")))
    rb_stmt = (
        select(
            rb_src.c.amo_user_id,
            rb_raw_id.label("raw_id"),
            rb_raw_title.label("raw_title"),
            func.count().label("total_cnt"),
            func.count(case((rb_raw_passed.in_(("true", "1", "yes")), 1))).label("passed_cnt"),
        )
        .select_from(rb_src.join(rb_elem, true()))
        .where(
            func.jsonb_typeof(rb_elem.c.value) == "object",
            rb_raw_passed.in_(("true", "1", "yes", "false", "0", "no")),
            rb_raw_status != "na",
        )
        .group_by(rb_src.c.amo_user_id, rb_raw_id, rb_raw_title)
    )
    rb_rows = (await db.execute(rb_stmt)).all()

    speech_by_mgr, overall_speech = await fetch_aggregated_speech_metrics_by_manager(
        db, base_conditions, include_overall=True
    )

    mgr_rules_agg: Dict[Optional[int], Dict[str, Dict[str, Any]]] = {}
    for amo_uid, raw_id, raw_title, total_cnt, passed_cnt in rb_rows:
        parsed_id: Optional[int] = int(raw_id) if (raw_id and raw_id.isdigit() and int(raw_id) > 0) else None
        title_clean = str(raw_title or "").strip()

        if has_db_rules:
            if parsed_id is None or parsed_id not in active_rule_ids:
                continue
            rule_key = f"id:{parsed_id}"
            canonical_title = rule_title_map.get(parsed_id) or title_clean or f"Правило #{parsed_id}"
            sort_idx = rule_order_map[parsed_id]
        else:
            if not title_clean:
                continue
            rule_key = f"title:{title_clean.lower()}"
            canonical_title = title_clean
            mgr_bucket_tmp = mgr_rules_agg.setdefault(amo_uid, {})
            sort_idx = 200_000 + len(mgr_bucket_tmp)

        mgr_bucket = mgr_rules_agg.setdefault(amo_uid, {})
        entry = mgr_bucket.get(rule_key)
        if entry is None:
            entry = {
                "ruleId": parsed_id,
                "ruleTitle": canonical_title,
                "passed": 0,
                "total": 0,
                "sortIdx": sort_idx,
            }
            mgr_bucket[rule_key] = entry

        entry["total"] += int(total_cnt or 0)
        entry["passed"] += int(passed_cnt or 0)

    managers_stats = []
    for row in mgr_res.all():
        m_total = row.total_calls or 0
        m_analyzed = row.analyzed_calls or 0
        m_high = row.high_score_calls or 0
        comp_pct = round((m_high / m_analyzed * 100), 1) if m_analyzed > 0 else 0.0

        mgr_bucket = mgr_rules_agg.get(row.amo_user_id, {})
        sorted_rules = sorted(mgr_bucket.values(), key=lambda x: (x["sortIdx"], x["ruleTitle"].lower()))
        rules_compliance = [
            {
                "ruleId": r["ruleId"],
                "ruleTitle": r["ruleTitle"],
                "passedCount": r["passed"],
                "totalCount": r["total"],
                "compliancePercent": round((r["passed"] / r["total"]) * 100, 1) if r["total"] > 0 else 0.0,
            }
            for r in sorted_rules
        ]

        managers_stats.append({
            "managerId": row.amo_user_id,
            "managerName": row.manager_name or "Не назначен",
            "totalCalls": m_total,
            "analyzedCalls": m_analyzed,
            "totalDurationSec": int(row.total_duration_sec or 0),
            "avgDurationSec": int(row.avg_duration_sec or 0),
            "avgScore": round(float(row.avg_score or 0), 1),
            "lowScoreCalls": row.low_score_calls or 0,
            "highScoreCalls": m_high,
            "compliancePercent": comp_pct,
            "rulesCompliance": rules_compliance,
            "speechMetrics": speech_by_mgr.get(row.amo_user_id),
        })

    dto = QcStatsDto(
        totalCalls=total_calls,
        analyzedCalls=analyzed_calls or 0,
        avgScore=round(float(avg_score or 0), 1),
        totalAnomalies=total_anomalies,
        lowScoreCalls=low_score_calls,
        highScoreCalls=high_score_calls,
        topMistakes=top_mistakes,
        managersStats=managers_stats,
        speechMetrics=overall_speech,
    )
    await cache_set_json(cache_key, dto.model_dump(mode="json"), ttl_seconds=60)
    return dto
