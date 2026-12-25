import asyncio
import json
import logging
import re
from typing import Any, Dict, Optional, Tuple

import httpx

logger = logging.getLogger("OpenAIClient")

OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions"
DEFAULT_OPENAI_MODEL = "gpt-6-luna"

_TRANSIENT_STATUS_CODES = {429, 500, 502, 503, 504}
_OPENAI_429_BACKOFF = (5.0, 15.0, 30.0)
_CODE_FENCE_RE = re.compile(r"^\s*```(?:json)?\s*(.*?)\s*```\s*$", re.DOTALL | re.IGNORECASE)
_UNSUPPORTED_HINTS = (
    "unsupported",
    "not supported",
    "does not support",
    "unrecognized",
    "unknown parameter",
    "invalid value",
    "only the default",
)


def normalize_ai_provider(raw: Optional[str]) -> str:
    return "openai" if str(raw or "").strip().lower() == "openai" else "gemini"


def normalize_openai_model(model_name: Optional[str], default: str = DEFAULT_OPENAI_MODEL) -> str:
    cleaned = str(model_name or "").strip()
    return cleaned or default


def parse_json_object(raw_text: str) -> Dict[str, Any]:
    text = str(raw_text or "").strip()
    if not text:
        raise RuntimeError("OpenAI returned empty text content")

    fence_match = _CODE_FENCE_RE.match(text)
    if fence_match:
        text = fence_match.group(1).strip()

    parsed: Any = None
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start == -1 or end <= start:
            raise RuntimeError(f"OpenAI returned invalid JSON: {text[:300]}")
        try:
            parsed = json.loads(text[start : end + 1])
        except json.JSONDecodeError as e:
            raise RuntimeError(f"OpenAI returned malformed JSON object: {e}") from e

    if not isinstance(parsed, dict):
        raise RuntimeError("OpenAI JSON response must be an object")
    return parsed


def _extract_error_message(resp: httpx.Response) -> str:
    content_type = resp.headers.get("content-type", "")
    if "application/json" in content_type.lower():
        try:
            data = resp.json()
            err = data.get("error") if isinstance(data, dict) else None
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])
            if isinstance(err, str) and err.strip():
                return err.strip()
        except Exception:
            pass
    text = (resp.text or "").strip()
    return text[:400] if text else f"HTTP {resp.status_code}"


def _extract_retry_after(resp: httpx.Response, default_delay: float) -> float:
    raw = resp.headers.get("retry-after")
    if not raw:
        return default_delay
    try:
        val = float(raw.strip())
        return min(max(val, 1.0), 60.0)
    except (ValueError, TypeError):
        return default_delay


def _find_unsupported_field(err_msg: str, payload: Dict[str, Any], stripped: set[str]) -> Optional[str]:
    lower = err_msg.lower()
    if not any(hint in lower for hint in _UNSUPPORTED_HINTS):
        return None
    if (
        "reasoning_effort" not in stripped
        and "reasoning_effort" in payload
        and ("reasoning_effort" in lower or "reasoning effort" in lower)
    ):
        return "reasoning_effort"
    if (
        "temperature" not in stripped
        and "temperature" in payload
        and "temperature" in lower
    ):
        return "temperature"
    return None


def _extract_message_text(data: Dict[str, Any]) -> str:
    choices = data.get("choices") or []
    if not choices or not isinstance(choices[0], dict):
        raise RuntimeError("OpenAI response contains no choices")

    message = choices[0].get("message") or {}
    if not isinstance(message, dict):
        raise RuntimeError("OpenAI response choice has invalid message format")

    content = message.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
        return "".join(parts)
    if content is None:
        refusal = message.get("refusal")
        if refusal:
            raise RuntimeError(f"OpenAI refused request: {str(refusal)[:300]}")
        raise RuntimeError("OpenAI returned null message content")
    return str(content)


async def openai_chat_json(
    *,
    api_key: str,
    model_name: str,
    system_prompt: str,
    user_text: str,
    temperature: float = 0.1,
    reasoning_effort: Optional[str] = "low",
    max_completion_tokens: int = 8192,
    max_retries: int = 4,
    timeout_sec: float = 90.0,
) -> Dict[str, Any]:
    clean_key = (api_key or "").strip()
    if not clean_key:
        raise RuntimeError("OpenAI API key is not configured")

    clean_model = normalize_openai_model(model_name)
    payload: Dict[str, Any] = {
        "model": clean_model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_text},
        ],
        "response_format": {"type": "json_object"},
        "max_completion_tokens": max_completion_tokens,
        "temperature": temperature,
    }
    if reasoning_effort is not None:
        payload["reasoning_effort"] = reasoning_effort

    headers = {
        "Authorization": f"Bearer {clean_key}",
        "Content-Type": "application/json",
    }

    stripped_fields: set[str] = set()
    attempt = 0
    last_err = ""

    async with httpx.AsyncClient(timeout=timeout_sec) as client:
        while True:
            try:
                resp = await client.post(
                    OPENAI_CHAT_COMPLETIONS_URL,
                    headers=headers,
                    json=payload,
                )
            except (httpx.TimeoutException, httpx.TransportError) as e:
                attempt += 1
                last_err = f"OpenAI request error: {e}"
                logger.warning(f"OpenAI transient error (model={clean_model}, attempt={attempt}/{max_retries}): {e}")
                if attempt <= max_retries:
                    await asyncio.sleep(min(2.0 * (2 ** (attempt - 1)), 20.0))
                    continue
                raise RuntimeError(last_err) from e

            if resp.status_code == 400:
                err_msg = _extract_error_message(resp)
                unsupported_field = _find_unsupported_field(err_msg, payload, stripped_fields)
                if unsupported_field is not None:
                    stripped_fields.add(unsupported_field)
                    payload.pop(unsupported_field, None)
                    logger.info(
                        f"OpenAI model '{clean_model}' rejected '{unsupported_field}'; retrying without it."
                    )
                    continue
                raise RuntimeError(f"OpenAI HTTP 400: {err_msg}")

            if resp.status_code in _TRANSIENT_STATUS_CODES:
                attempt += 1
                err_msg = _extract_error_message(resp)
                last_err = f"OpenAI HTTP {resp.status_code}: {err_msg}"
                if attempt <= max_retries:
                    if resp.status_code == 429:
                        scheduled = _OPENAI_429_BACKOFF[min(attempt - 1, len(_OPENAI_429_BACKOFF) - 1)]
                        delay = min(max(_extract_retry_after(resp, scheduled), scheduled), 60.0)
                    else:
                        default_delay = min(2.0 * (2 ** (attempt - 1)), 20.0)
                        delay = _extract_retry_after(resp, default_delay)
                    logger.warning(
                        f"OpenAI transient HTTP {resp.status_code} (model={clean_model}, "
                        f"attempt={attempt}/{max_retries}, retry in {delay:.1f}s): {err_msg}"
                    )
                    await asyncio.sleep(delay)
                    continue
                raise RuntimeError(last_err)

            if resp.status_code != 200:
                err_msg = _extract_error_message(resp)
                raise RuntimeError(f"OpenAI HTTP {resp.status_code}: {err_msg}")

            try:
                data = resp.json()
            except Exception as e:
                raise RuntimeError(f"OpenAI returned non-JSON HTTP response: {e}") from e

            raw_text = _extract_message_text(data)
            return parse_json_object(raw_text)


async def openai_test_connection(*, api_key: str, model_name: str) -> Tuple[bool, str]:
    clean_key = (api_key or "").strip()
    if not clean_key:
        return False, "Ошибка OpenAI API: API ключ не указан"

    clean_model = normalize_openai_model(model_name)
    payload: Dict[str, Any] = {
        "model": clean_model,
        "messages": [{"role": "user", "content": "Reply with one word OK."}],
        "max_completion_tokens": 64,
        "temperature": 0,
        "reasoning_effort": "low",
    }
    headers = {
        "Authorization": f"Bearer {clean_key}",
        "Content-Type": "application/json",
    }

    stripped_fields: set[str] = set()
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            while True:
                resp = await client.post(
                    OPENAI_CHAT_COMPLETIONS_URL,
                    headers=headers,
                    json=payload,
                )
                if resp.status_code == 400:
                    err_msg = _extract_error_message(resp)
                    unsupported_field = _find_unsupported_field(err_msg, payload, stripped_fields)
                    if unsupported_field is not None:
                        stripped_fields.add(unsupported_field)
                        payload.pop(unsupported_field, None)
                        continue
                    return False, f"Ошибка OpenAI API: {err_msg}"
                if resp.status_code != 200:
                    err_msg = _extract_error_message(resp)
                    return False, f"Ошибка OpenAI API: {err_msg}"
                return True, "Соединение с OpenAI успешно проверено!"
    except Exception as e:
        return False, f"Ошибка OpenAI API: {str(e)}"
