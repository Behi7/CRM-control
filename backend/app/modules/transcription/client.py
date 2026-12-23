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
from app.modules.transcription.metrics import parse_offset_seconds

logger = logging.getLogger("TranscriptionClient")

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
MAX_AUDIO_BYTES = 15 * 1024 * 1024
MAX_RETRIES = 3

_http_client: Optional[httpx.AsyncClient] = None

_MP3_BITRATES = {
    (3, 3): [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0],  # V1 L1
    (3, 2): [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0],     # V1 L2
    (3, 1): [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],      # V1 L3
    (2, 3): [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0],     # V2/2.5 L1
    (2, 2): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],          # V2/2.5 L2
    (2, 1): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],          # V2/2.5 L3
}
_MP3_SAMPLE_RATES = {
    3: [44100, 48000, 32000, 0],  # MPEG1
    2: [22050, 24000, 16000, 0],  # MPEG2
    0: [11025, 12000, 8000, 0],   # MPEG2.5
}
_MP3_SAMPLES_PER_FRAME = {
    (3, 3): 384, (3, 2): 1152, (3, 1): 1152,
    (2, 3): 384, (2, 2): 1152, (2, 1): 576,
    (0, 3): 384, (0, 2): 1152, (0, 1): 576,
}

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


def _get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(120.0, connect=15.0),
            follow_redirects=True,
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
    return _http_client


async def close_transcription_http_client() -> None:
    global _http_client
    if _http_client is not None and not _http_client.is_closed:
        await _http_client.aclose()
    _http_client = None


def normalize_gemini_model(name: Optional[str], default: str = "gemini-transcribe-1") -> str:
    """Normalizes model names: strips 'models/' prefix and corrects common typos."""
    s = str(name or "").strip()
    if s.lower().startswith("models/"):
        s = s[7:].strip()
    s = re.sub(r"\bgemin-", "gemini-", s, flags=re.IGNORECASE)
    s = re.sub(r"flesh", "flash", s, flags=re.IGNORECASE)
    return s or default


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
    """Downloads audio bytes safely with a strict size cap and magic-byte MIME detection."""
    client = _get_http_client()
    chunks: List[bytes] = []
    total = 0
    content_type = ""
    async with client.stream("GET", url, timeout=60.0) as resp:
        resp.raise_for_status()
        content_type = resp.headers.get("content-type", "")
        cl = resp.headers.get("content-length")
        if cl and cl.isdigit() and int(cl) > max_bytes:
            raise ValueError(f"Audio size {int(cl)} exceeds max limit {max_bytes} bytes")
        async for chunk in resp.aiter_bytes(chunk_size=65536):
            total += len(chunk)
            if total > max_bytes:
                raise ValueError(f"Audio stream exceeds max limit {max_bytes} bytes")
            chunks.append(chunk)

    data = b"".join(chunks)
    if not data:
        raise ValueError("Downloaded audio is empty")

    head = data[:64].lstrip().lower()
    if head.startswith(b"<!doctype") or head.startswith(b"<html") or head.startswith(b"{"):
        raise ValueError("Recording URL returned non-audio HTML/JSON payload")

    return data, detect_audio_mime(data, content_type, url)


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
    n = len(data)
    if n < 4:
        return None
    offset = 0
    if data[:3] == b"ID3" and n >= 10:
        tag_size = (
            ((data[6] & 0x7F) << 21)
            | ((data[7] & 0x7F) << 14)
            | ((data[8] & 0x7F) << 7)
            | (data[9] & 0x7F)
        )
        offset = min(n, 10 + tag_size)

    end = n - 128 if (n >= 128 and data[-128:-125] == b"TAG") else n
    audio_bytes = max(0, end - offset)
    if audio_bytes <= 0:
        return None

    limit = min(end - 4, offset + 16384)
    pos = offset
    while pos <= limit:
        if data[pos] == 0xFF and (data[pos + 1] & 0xE0) == 0xE0:
            b1, b2, b3 = data[pos + 1], data[pos + 2], data[pos + 3]
            ver = (b1 >> 3) & 0x03
            layer = (b1 >> 1) & 0x03
            br_idx = (b2 >> 4) & 0x0F
            sr_idx = (b2 >> 2) & 0x03
            ch_mode = (b3 >> 6) & 0x03
            if ver != 1 and layer != 0 and br_idx not in (0, 15) and sr_idx != 3:
                ver_key = 3 if ver == 3 else 2
                bitrate_kbps = _MP3_BITRATES.get((ver_key, layer), [0] * 16)[br_idx]
                sample_rate = _MP3_SAMPLE_RATES.get(ver, [0] * 4)[sr_idx]
                if bitrate_kbps > 0 and sample_rate > 0:
                    # Check Xing/Info VBR header
                    side_info = (32 if ch_mode != 3 else 17) if ver == 3 else (17 if ch_mode != 3 else 9)
                    x_pos = pos + 4 + side_info
                    if x_pos + 12 <= end and data[x_pos:x_pos + 4] in (b"Xing", b"Info"):
                        flags = struct.unpack_from(">I", data, x_pos + 4)[0]
                        if (flags & 0x01) and x_pos + 12 <= end:
                            frames = struct.unpack_from(">I", data, x_pos + 8)[0]
                            spf = _MP3_SAMPLES_PER_FRAME.get((ver, layer), 1152)
                            if frames > 0:
                                return round(frames * spf / sample_rate, 3)
                    return round((audio_bytes * 8.0) / (bitrate_kbps * 1000.0), 3)
        pos += 1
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
    client = _get_http_client()
    last_err: Optional[Exception] = None
    for attempt in range(MAX_RETRIES):
        await acquire_gemini_slot()
        try:
            resp = await client.post(
                url,
                params={"key": api_key},
                headers={"Content-Type": "application/json"},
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
