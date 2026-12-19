import json
import logging
from typing import Any, Dict, List, Optional, Tuple
import httpx

logger = logging.getLogger("TelegramBotClient")

TG_API_BASE = "https://api.telegram.org"

_http_client: Optional[httpx.AsyncClient] = None


def _get_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(connect=10.0, read=25.0, write=25.0, pool=10.0)
        )
    return _http_client


async def close_tg_http_client() -> None:
    global _http_client
    if _http_client is not None and not _http_client.is_closed:
        await _http_client.aclose()
    _http_client = None


class TelegramApiError(Exception):
    def __init__(self, message: str, error_code: Optional[int] = None):
        super().__init__(message)
        self.error_code = error_code


async def _call_tg(
    token: str,
    method: str,
    *,
    json_payload: Optional[Dict[str, Any]] = None,
    data: Optional[Dict[str, Any]] = None,
    files: Optional[Dict[str, Any]] = None,
    timeout: float = 25.0,
) -> Any:
    url = f"{TG_API_BASE}/bot{token}/{method}"
    client = _get_client()
    try:
        resp = await client.post(
            url,
            json=json_payload,
            data=data,
            files=files,
            timeout=timeout,
        )
    except httpx.RequestError as exc:
        raise TelegramApiError(f"Network error calling Telegram {method}: {exc}") from exc

    try:
        body = resp.json()
    except Exception:
        raise TelegramApiError(
            f"Invalid JSON from Telegram {method}: HTTP {resp.status_code}",
            error_code=resp.status_code,
        )

    if not body.get("ok"):
        desc = body.get("description") or f"HTTP {resp.status_code}"
        code = body.get("error_code") or resp.status_code
        raise TelegramApiError(desc, error_code=code)
    return body.get("result")


async def get_me(token: str) -> Dict[str, Any]:
    return await _call_tg(token, "getMe", timeout=12.0)


async def get_updates(
    token: str,
    offset: Optional[int] = None,
    timeout: int = 0,
    allowed_updates: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    payload: Dict[str, Any] = {"timeout": timeout, "limit": 100}
    if offset is not None:
        payload["offset"] = offset
    if allowed_updates is not None:
        payload["allowed_updates"] = allowed_updates
    else:
        payload["allowed_updates"] = ["message"]
    result = await _call_tg(token, "getUpdates", json_payload=payload, timeout=max(15.0, timeout + 10.0))
    return result if isinstance(result, list) else []


async def send_message(
    token: str,
    chat_id: str | int,
    text: str,
    message_thread_id: Optional[int] = None,
    parse_mode: Optional[str] = None,
) -> Dict[str, Any]:
    payload: Dict[str, Any] = {"chat_id": chat_id, "text": text}
    if message_thread_id is not None:
        payload["message_thread_id"] = int(message_thread_id)
    if parse_mode:
        payload["parse_mode"] = parse_mode
    return await _call_tg(token, "sendMessage", json_payload=payload, timeout=15.0)


async def send_photo(
    token: str,
    chat_id: str | int,
    image_bytes: bytes,
    filename: str,
    mime_type: str = "image/png",
    caption: Optional[str] = None,
    message_thread_id: Optional[int] = None,
) -> Dict[str, Any]:
    data: Dict[str, Any] = {"chat_id": str(chat_id)}
    if caption:
        data["caption"] = caption[:1024]
    if message_thread_id is not None:
        data["message_thread_id"] = str(int(message_thread_id))
    files = {"photo": (filename, image_bytes, mime_type)}
    return await _call_tg(token, "sendPhoto", data=data, files=files, timeout=30.0)


async def send_media_group(
    token: str,
    chat_id: str | int,
    media_items: List[Tuple[str, bytes, str]],
    caption: Optional[str] = None,
    message_thread_id: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """
    Sends 2..10 images in one Telegram album (sendMediaGroup).
    Each item in media_items is (filename, image_bytes, mime_type).
    """
    if not media_items:
        return []
    items = media_items[:10]
    media_meta: List[Dict[str, Any]] = []
    files: Dict[str, Tuple[str, bytes, str]] = {}
    for idx, (fname, img_bytes, mime) in enumerate(items):
        attach_key = f"file{idx}"
        entry: Dict[str, Any] = {
            "type": "photo",
            "media": f"attach://{attach_key}",
        }
        if idx == 0 and caption:
            entry["caption"] = caption[:1024]
        media_meta.append(entry)
        files[attach_key] = (fname, img_bytes, mime)

    data: Dict[str, Any] = {
        "chat_id": str(chat_id),
        "media": json.dumps(media_meta, ensure_ascii=False),
    }
    if message_thread_id is not None:
        data["message_thread_id"] = str(int(message_thread_id))

    result = await _call_tg(token, "sendMediaGroup", data=data, files=files, timeout=45.0)
    return result if isinstance(result, list) else []
