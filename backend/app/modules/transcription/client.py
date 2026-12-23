import asyncio
import base64
import json
import logging
import re
import struct
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

import httpx

from app.core.ai_limiter import acquire_gemini_slot
from app.core.audio_fetch import download_audio_safe, validate_gemini_model_name
from app.modules.transcription.metrics import parse_offset_seconds

logger = logging.getLogger("TranscriptionClient")

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
GEMINI_DECISIONS_URL = "https://generativelanguage.googleapis.com/v1beta/decisions"
MAX_AUDIO_BYTES = 15 * 1024 * 1024
MAX_RETRIES = 3

_http_client_lock = asyncio.Lock()
_audio_client: Optional[httpx.AsyncClient] = None
_gemini_client: Optional[httpx.AsyncClient] = None

_EXT_MIME_MAP = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".flac": "audio/flac",
    ".webm": "audio/webm",
}

_FLASH_VERBATIM_PROMPT = (
    "Transcribe this phone call audio STRICTLY VERBATIM in its exact original spoken language(s) "
    "(Russian, Uzbek, or mixed code-switching). Do NOT translate, summarize, paraphrase, or censor.\n"
    "Identify speaker roles as one of: 'ivr' (automated greeting/robot), 'manager' (company representative), "
    "'client' (caller/customer).\n"
    "Return ONLY valid JSON matching this schema:\n"
    '{"language": "ru-RU or uz-UZ", "segments": ['
    '{"speaker": "ivr|manager|client", "start": 0.0, "end": 3.5, "text": "exact spoken text"}'
    "]}"
)


async def _get_audio_client() -> httpx.AsyncClient:
    global _audio_client
    if _audio_client is None or _audio_client.is_closed:
        async with _http_client_lock:
            if _audio_client is None or _audio_client.is_closed:
                _audio_client = httpx.AsyncClient(
                    timeout=httpx.Timeout(60.0, connect=15.0),
                    follow_redirects=False,
                    limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                )
    return _audio_client


async def _get_gemini_client() -> httpx.AsyncClient:
    global _gemini_client
    if _gemini_client is None or _gemini_client.is_closed:
        async with _http_client_lock:
            if _gemini_client is None or _gemini_client.is_closed:
                _gemini_client = httpx.AsyncClient(
                    timeout=httpx.Timeout(120.0, connect=15.0),
                    limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                )
    return _gemini_client


async def close_transcription_http_client() -> None:
    global _audio_client, _gemini_client
    async with _http_client_lock:
        if _audio_client is not None and not _audio_client.is_closed:
            await _audio_client.aclose()
        _audio_client = None
        if _gemini_client is not None and not _gemini_client.is_closed:
            await _gemini_client.aclose()
        _gemini_client = None


def normalize_gemini_model(name: Optional[str], default: str = "gemini-transcribe-1") -> str:
    """Normalizes and validates model names: strips 'models/' prefix, corrects common typos, validates charset."""
    s = str(name or "").strip()
    if s.lower().startswith("models/"):
        s = s[7:].strip()
    s = re.sub(r"\bgemin-", "gemini-", s, flags=re.IGNORECASE)
    s = re.sub(r"flesh", "flash", s, flags=re.IGNORECASE)
    return validate_gemini_model_name(s, default=default)


def detect_audio_mime(data: bytes, content_type: Optional[str], url: str) -> str:
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "audio/wav"
    if data[:3] == b"ID3":
        return "audio/mpeg"
    if len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0:
        return "audio/mpeg"
    if data[:4] == b"OggS":
        return "audio/ogg"
    if data[:4] == b"fLaC":
        return "audio/flac"
    if len(data) >= 8 and data[4:8] == b"ftyp":
        return "audio/mp4"
    if data[:4] == b"\x1aE\xdf\xa3":
        return "audio/webm"

    ct = (content_type or "").split(";")[0].strip().lower()
    if ct.startswith("audio/"):
        return "audio/mpeg" if ct == "audio/mp3" else ct

    path = urlparse(url).path.lower()
    for ext, mime in _EXT_MIME_MAP.items():
        if path.endswith(ext):
            return mime
    return "audio/mpeg"


async def fetch_audio_bytes(url: str, max_bytes: int = MAX_AUDIO_BYTES) -> Tuple[bytes, str]:
    """Downloads audio bytes safely with SSRF checks, redirect validation, size cap, and magic-byte MIME detection."""
    client = await _get_audio_client()
    data, mime = await download_audio_safe(client, url, max_bytes=max_bytes)
    if mime == "audio/mp3":
        mime = "audio/mpeg"
    return data, mime


def _wav_duration_seconds(data: bytes) -> Optional[float]:
    if len(data) < 44 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return None
    pos = 12
    byte_rate = 0
    data_size = 0
    n = len(data)
    while pos + 8 <= n:
        chunk_id = data[pos:pos + 4]
        chunk_size = struct.unpack_from("<I", data, pos + 4)[0]
        payload = pos + 8
        if chunk_id == b"fmt " and chunk_size >= 16 and payload + 12 <= n:
            byte_rate = struct.unpack_from("<I", data, payload + 8)[0]
        elif chunk_id == b"data":
            data_size = min(chunk_size, max(0, n - payload))
            if byte_rate > 0:
                return round(data_size / byte_rate, 3)
        pos = payload + chunk_size + (chunk_size & 1)
    if byte_rate > 0 and data_size > 0:
        return round(data_size / byte_rate, 3)
    return None


def _mp3_duration_seconds(data: bytes) -> Optional[float]:
    total_len = len(data)
    if total_len < 4:
        return None

    end = total_len - 128 if (total_len >= 128 and data[-128:-125] == b"TAG") else total_len
    offset = 0
    if data.startswith(b"ID3") and total_len >= 10:
        tag_size = (
            ((data[6] & 0x7F) << 21)
            | ((data[7] & 0x7F) << 14)
            | ((data[8] & 0x7F) << 7)
            | (data[9] & 0x7F)
        )
        offset = min(10 + tag_size, end)

    if end - offset < 4:
        return None

    bitrate_v1_l3 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
    bitrate_v2_l3 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0)
    sample_rates = {
        3: (44100, 48000, 32000, 0),  # MPEG-1
        2: (22050, 24000, 16000, 0),  # MPEG-2
        0: (11025, 12000, 8000, 0),   # MPEG-2.5
    }

    def _parse_mp3_header(pos: int):
        if pos + 4 > end:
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

    while offset + 4 <= end and frames < 200000:
        parsed = _parse_mp3_header(offset)
        if parsed is not None:
            sr, spf, frame_len, side_info = parsed
            # Confirm next valid header on frame 0 to guard against false sync
            if frames == 0 and offset + frame_len + 4 <= end:
                if _parse_mp3_header(offset + frame_len) is None:
                    offset += 1
                    continue

            if frames == 0 and offset + 4 + side_info + 12 <= end:
                xing_offset = offset + 4 + side_info
                marker = data[xing_offset:xing_offset + 4]
                if marker in (b"Xing", b"Info"):
                    flags = int.from_bytes(data[xing_offset + 4:xing_offset + 8], "big")
                    if flags & 0x01:
                        xing_frames = int.from_bytes(data[xing_offset + 8:xing_offset + 12], "big")
                        if xing_frames > 0:
                            return round((xing_frames * spf) / sr, 3)

            if offset + frame_len <= end:
                total_duration += spf / sr
                frames += 1
                offset += frame_len
                continue
        offset += 1

    if frames > 0 and total_duration > 0:
        return round(total_duration, 3)

    return None


def get_audio_duration_seconds(data: bytes, mime: str) -> Optional[float]:
    """Pure-Python audio duration parser for WAV and MP3 payloads."""
    try:
        m = (mime or "").lower()
        if "wav" in m or (len(data) >= 12 and data[:4] == b"RIFF"):
            return _wav_duration_seconds(data)
        if "mpeg" in m or "mp3" in m:
            return _mp3_duration_seconds(data)
        return _wav_duration_seconds(data) or _mp3_duration_seconds(data)
    except Exception:
        return None


async def _post_gemini_with_retries(url: str, api_key: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    client = await _get_gemini_client()
    last_err: Optional[Exception] = None
    for attempt in range(MAX_RETRIES):
        await acquire_gemini_slot()
        try:
            resp = await client.post(
                url,
                headers={
                    "Content-Type": "application/json",
                    "x-goog-api-key": api_key,
                },
                json=payload,
                timeout=120.0,
            )
            if resp.status_code in (429, 503) and attempt + 1 < MAX_RETRIES:
                retry_after = resp.headers.get("retry-after", "")
                delay = float(retry_after) if retry_after.isdigit() else float(2 ** (attempt + 1))
                logger.warning(f"Gemini HTTP {resp.status_code}; retrying in {delay:.1f}s (attempt {attempt + 1})")
                await asyncio.sleep(min(delay, 20.0))
                continue
            if resp.status_code >= 400:
                body_preview = resp.text[:400]
                raise RuntimeError(f"Gemini API HTTP {resp.status_code}: {body_preview}")
            return resp.json()
        except (httpx.TimeoutException, httpx.TransportError) as e:
            last_err = e
            if attempt + 1 < MAX_RETRIES:
                delay = float(2 ** (attempt + 1))
                logger.warning(f"Gemini transport error: {e}; retrying in {delay:.1f}s")
                await asyncio.sleep(delay)
                continue
            raise RuntimeError(f"Gemini transport error after {MAX_RETRIES} attempts: {e}") from e
    raise RuntimeError(str(last_err or "Gemini request failed"))


async def transcribe_with_gemini_transcribe(
    *,
    api_key: str,
    model: str,
    audio_bytes: bytes,
    mime: str,
    mode: str = "VERBATIM",
    language_codes: Optional[List[str]] = None,
    custom_vocabulary: Optional[List[str]] = None,
    diarization: bool = True,
) -> Tuple[List[Dict[str, Any]], Optional[str], str]:
    """Calls Gemini dedicated transcription model and returns (raw_segments, detected_language, model_used)."""
    clean_model = normalize_gemini_model(model, "gemini-transcribe-1")
    langs = language_codes or ["ru-RU", "uz-UZ"]
    norm_mode = "SMART" if str(mode or "").upper() == "SMART" else "VERBATIM"

    audio_cfg: Dict[str, Any] = {
        "mode": norm_mode,
        "languageCodes": langs,
    }
    if custom_vocabulary:
        audio_cfg["customVocabulary"] = custom_vocabulary[:1000]
    if norm_mode == "VERBATIM":
        audio_cfg["wordTimestamp"] = True
        if diarization:
            audio_cfg["diarization"] = True

    payload = {
        "contents": [{
            "role": "user",
            "parts": [{
                "inlineData": {
                    "mimeType": mime,
                    "data": base64.b64encode(audio_bytes).decode("ascii"),
                }
            }],
        }],
        "generationConfig": {"audioTranscriptionConfig": audio_cfg},
    }

    url = f"{GEMINI_API_BASE}/{clean_model}:generateContent"
    data = await _post_gemini_with_retries(url, api_key, payload)

    candidates = data.get("candidates") or []
    parts = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []

    raw_segments: List[Dict[str, Any]] = []
    lang_counts: Dict[str, int] = {}

    for part in parts:
        tx = part.get("audioTranscription")
        if isinstance(tx, dict):
            text_val = str(tx.get("text") or "").strip()
            if not text_val:
                continue
            spk_raw = str(tx.get("speakerLabel") or "spk:0")
            lang = str(tx.get("languageCode") or "").strip()
            if lang:
                lang_counts[lang] = lang_counts.get(lang, 0) + 1

            words_out: List[Dict[str, Any]] = []
            for w in tx.get("words") or []:
                if not isinstance(w, dict):
                    continue
                w_text = str(w.get("word") or "").strip()
                if not w_text:
                    continue
                words_out.append({
                    "word": w_text,
                    "startSec": round(parse_offset_seconds(w.get("startOffset")), 3),
                    "endSec": round(parse_offset_seconds(w.get("endOffset")), 3),
                })

            start_sec = words_out[0]["startSec"] if words_out else parse_offset_seconds(tx.get("startOffset"))
            end_sec = words_out[-1]["endSec"] if words_out else parse_offset_seconds(tx.get("endOffset"))
            raw_segments.append({
                "speakerRaw": spk_raw,
                "startSec": round(start_sec, 3),
                "endSec": round(max(start_sec, end_sec), 3),
                "text": text_val,
                "words": words_out,
            })
        elif isinstance(part.get("text"), str) and part["text"].strip():
            raw_segments.append({
                "speakerRaw": "spk:0",
                "startSec": 0.0,
                "endSec": 0.0,
                "text": part["text"].strip(),
                "words": [],
            })

    detected_lang = max(lang_counts, key=lang_counts.get) if lang_counts else None
    return raw_segments, detected_lang, clean_model


def _strip_json_fences(raw_text: str) -> str:
    s = (raw_text or "").strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s, flags=re.IGNORECASE)
        s = re.sub(r"\s*```$", "", s)
    return s.strip()


async def transcribe_with_flash(
    *,
    api_key: str,
    model: str,
    audio_bytes: bytes,
    mime: str,
    language_codes: Optional[List[str]] = None,
    custom_vocabulary: Optional[List[str]] = None,
) -> Tuple[List[Dict[str, Any]], Optional[str], str]:
    """Transcribes audio via Gemini Flash model with strict verbatim JSON output."""
    clean_model = normalize_gemini_model(model, "gemini-3.8-flash")
    prompt = _FLASH_VERBATIM_PROMPT
    if language_codes:
        prompt += f"\nExpected languages: {', '.join(language_codes)}."
    if custom_vocabulary:
        prompt += f"\nDomain vocabulary hints (spelling): {', '.join(custom_vocabulary[:200])}."

    gen_cfg: Dict[str, Any] = {
        "responseMimeType": "application/json",
        "temperature": 0.0,
    }
    if clean_model.startswith("gemini-3.8-") or clean_model.startswith("gemini-4-"):
        gen_cfg["thinkingConfig"] = {"thinkingLevel": "low"}

    payload = {
        "contents": [{
            "role": "user",
            "parts": [
                {"text": prompt},
                {
                    "inlineData": {
                        "mimeType": mime,
                        "data": base64.b64encode(audio_bytes).decode("ascii"),
                    }
                },
            ],
        }],
        "generationConfig": gen_cfg,
    }

    url = f"{GEMINI_API_BASE}/{clean_model}:generateContent"
    data = await _post_gemini_with_retries(url, api_key, payload)

    candidates = data.get("candidates") or []
    parts = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []
    text_out = "".join(str(p.get("text") or "") for p in parts if not p.get("thought"))
    parsed = json.loads(_strip_json_fences(text_out))
    if not isinstance(parsed, dict):
        raise ValueError("Gemini Flash transcription returned non-object JSON payload")

    detected_lang = str(parsed.get("language") or "").strip() or None
    raw_segments: List[Dict[str, Any]] = []
    for seg in parsed.get("segments") or []:
        if not isinstance(seg, dict):
            continue
        txt = str(seg.get("text") or "").strip()
        if not txt:
            continue
        spk = str(seg.get("speaker") or "client").strip().lower()
        role = spk if spk in ("ivr", "manager", "client") else None
        start_s = parse_offset_seconds(seg.get("start"))
        end_s = max(start_s, parse_offset_seconds(seg.get("end")))
        raw_segments.append({
            "speakerRaw": f"role:{role}" if role else spk,
            "role": role,
            "startSec": round(start_s, 3),
            "endSec": round(end_s, 3),
            "text": txt,
            "words": [],
        })

    return raw_segments, detected_lang, clean_model


async def identify_manager_speaker_with_decision2(
    segments: List[Dict[str, Any]],
    api_key: str,
    call_direction: Optional[str] = None,
    model: str = "gemini-decision-2",
) -> Optional[str]:
    """
    Uses gemini-decision-2 to semantically identify which raw speaker label is the company's
    sales manager/representative. Returns None on insufficient speakers or any API/parse error.
    """
    ordered_speakers: List[str] = []
    lines: List[str] = []
    total_chars = 0

    for seg in segments:
        if str(seg.get("role") or "") == "ivr":
            continue
        spk = str(seg.get("speakerRaw") or "").strip()
        txt = str(seg.get("text") or "").strip()
        if not spk or not txt:
            continue
        if spk not in ordered_speakers:
            ordered_speakers.append(spk)
        if len(lines) < 35 and total_chars < 6000:
            start = int(max(0.0, parse_offset_seconds(seg.get("startSec"))))
            mm, ss = divmod(start, 60)
            line = f"[{mm:02d}:{ss:02d}] {spk}: {txt}"
            if total_chars + len(line) > 6000:
                remaining = max(0, 6000 - total_chars)
                if remaining > 20:
                    lines.append(line[:remaining])
                    total_chars = 6000
                continue
            lines.append(line)
            total_chars += len(line) + 1

    if len(ordered_speakers) < 2 or not lines:
        return None

    clean_model = normalize_gemini_model(model, "gemini-decision-2")
    dir_label = (call_direction or "unknown").strip().lower() or "unknown"
    criteria = {
        spk: f"Speaker label {spk} is the sales manager/company representative."
        for spk in ordered_speakers
    }
    payload = {
        "model": clean_model,
        "input": f"Call direction: {dir_label}\nTranscript:\n" + "\n".join(lines),
        "questions": {
            "manager_speaker": {
                "type": "choice",
                "instructions": (
                    "Which speaker label is the company's sales manager or representative "
                    "(the one offering products/tours/prices, explaining conditions, handling "
                    "objections, asking qualifying questions, or proposing next steps)?"
                ),
                "criteria": criteria,
            }
        },
    }

    try:
        await acquire_gemini_slot()
        client = await _get_gemini_client()
        resp = await client.post(
            GEMINI_DECISIONS_URL,
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": api_key,
            },
            json=payload,
            timeout=15.0,
        )
        if resp.status_code >= 400:
            logger.warning(f"Decision-2 HTTP {resp.status_code}: {resp.text[:300]}")
            return None
        data = resp.json()
        ans = ((data.get("answers") or {}).get("manager_speaker")) or {}
        choice = str(ans.get("choice") or "").strip()
        confidence = float(ans.get("confidence", 0.0))
        if choice in ordered_speakers and confidence >= 0.55:
            logger.info(
                f"Decision-2 selected manager speaker={choice} (confidence={confidence:.2f}, dir={dir_label})"
            )
            return choice
        logger.info(
            f"Decision-2 low confidence or invalid choice: choice={choice!r}, confidence={confidence:.2f}"
        )
        return None
    except Exception as exc:
        logger.warning(f"Decision-2 speaker identification fallback to heuristic: {exc}")
        return None
