import asyncio
import ipaddress
import re
import socket
from typing import Optional
from urllib.parse import urljoin, urlsplit

import httpx

DEFAULT_MAX_AUDIO_BYTES = 15 * 1024 * 1024
DEFAULT_MAX_REDIRECTS = 5
_REDIRECT_STATUSES = {301, 302, 303, 307, 308}
_NON_AUDIO_MAGIC_PREFIXES = (b"<!doctype", b"<html", b"<?xml", b"{", b"[")
_GEMINI_MODEL_RE = re.compile(r"^[a-zA-Z0-9._-]+$")

_EXT_MIME_MAP = {
    ".mp3": "audio/mp3",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".flac": "audio/flac",
    ".webm": "audio/webm",
}


def _is_disallowed_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Returns True if the IP (or its IPv4-mapped IPv4 address) is non-public/unsafe."""
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        if _is_disallowed_ip(ip_obj.ipv4_mapped):
            return True
    return bool(
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def _is_disallowed_hostname(hostname: str) -> bool:
    host = hostname.rstrip(".").lower()
    if not host:
        return True
    if host == "localhost" or host.endswith(".localhost"):
        return True
    if host.endswith(".local") or host.endswith(".internal"):
        return True
    return False


async def validate_external_https_url(url: str) -> str:
    """Validates that a URL is an external HTTPS URL and does not resolve to private/internal IPs."""
    clean = (url or "").strip()
    if not clean:
        raise ValueError("Audio URL is empty")

    parsed = urlsplit(clean)
    if parsed.scheme.lower() != "https":
        raise ValueError(f"Audio URL scheme must be https, got {parsed.scheme!r}")

    if parsed.username is not None or parsed.password is not None:
        raise ValueError("Audio URL must not contain embedded credentials")

    hostname = (parsed.hostname or "").strip()
    if not hostname:
        raise ValueError("Audio URL is missing hostname")

    if _is_disallowed_hostname(hostname):
        raise ValueError(f"Audio URL hostname is blocked: {hostname!r}")

    port = parsed.port  # validates numeric port range (raises ValueError if invalid)

    literal_ip: Optional[ipaddress.IPv4Address | ipaddress.IPv6Address] = None
    try:
        literal_ip = ipaddress.ip_address(hostname)
    except ValueError:
        literal_ip = None

    if literal_ip is not None:
        if _is_disallowed_ip(literal_ip):
            raise ValueError(f"Audio URL IP address is blocked: {literal_ip}")
        return clean

    loop = asyncio.get_running_loop()
    try:
        addrinfo = await loop.getaddrinfo(hostname, port or 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise ValueError(f"Failed to resolve audio URL host {hostname!r}: {exc}") from exc

    if not addrinfo:
        raise ValueError(f"No DNS records found for audio URL host {hostname!r}")

    for entry in addrinfo:
        sockaddr = entry[4]
        if not sockaddr:
            continue
        ip_str = sockaddr[0]
        try:
            ip_obj = ipaddress.ip_address(ip_str)
        except ValueError:
            raise ValueError(f"Invalid resolved IP address {ip_str!r} for host {hostname!r}")
        if _is_disallowed_ip(ip_obj):
            raise ValueError(f"Audio URL host {hostname!r} resolved to blocked IP {ip_obj}")

    return clean


def _detect_audio_mime(data: bytes, content_type: str, url: str) -> str:
    """Detects audio MIME type by magic bytes, falling back to Content-Type and URL extension."""
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "audio/wav"
    if data[:3] == b"ID3" or (len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0):
        return "audio/mp3"
    if data[:4] == b"OggS":
        return "audio/ogg"
    if len(data) >= 8 and data[4:8] == b"ftyp":
        return "audio/mp4"

    ct = (content_type or "").split(";", 1)[0].strip().lower()
    if "wav" in ct:
        return "audio/wav"
    if "mpeg" in ct or "mp3" in ct:
        return "audio/mp3"
    if "ogg" in ct or "opus" in ct:
        return "audio/ogg"
    if "m4a" in ct or "mp4" in ct:
        return "audio/mp4"
    if "flac" in ct:
        return "audio/flac"
    if "webm" in ct:
        return "audio/webm"

    clean_path = urlsplit(url).path.lower()
    for ext, mime in _EXT_MIME_MAP.items():
        if clean_path.endswith(ext):
            return mime

    return "audio/mp3"


def _validate_content_type(content_type: str) -> None:
    media_type = (content_type or "").split(";", 1)[0].strip().lower()
    if not media_type:
        return
    if media_type.startswith("text/") or any(tok in media_type for tok in ("html", "json", "xml")):
        raise ValueError(f"Recording URL returned non-audio Content-Type: {media_type}")


async def download_audio_safe(
    client: httpx.AsyncClient,
    url: str,
    *,
    max_bytes: int = DEFAULT_MAX_AUDIO_BYTES,
    max_redirects: int = DEFAULT_MAX_REDIRECTS,
    headers: dict[str, str] | None = None,
) -> tuple[bytes, str]:
    """Safely downloads external HTTPS audio with SSRF checks on every redirect hop, size caps, and payload checks."""
    current_url = url
    seen_urls: set[str] = set()

    for hop in range(max_redirects + 1):
        current_url = await validate_external_https_url(current_url)
        if current_url in seen_urls:
            raise ValueError("Redirect loop detected while fetching audio")
        seen_urls.add(current_url)

        async with client.stream("GET", current_url, headers=headers, follow_redirects=False) as resp:
            if resp.status_code in _REDIRECT_STATUSES:
                location = (resp.headers.get("location") or "").strip()
                if not location:
                    raise ValueError(f"Audio redirect HTTP {resp.status_code} missing Location header")
                if hop >= max_redirects:
                    raise ValueError(f"Too many redirects (>{max_redirects}) while fetching audio")
                current_url = urljoin(current_url, location)
                continue

            if resp.status_code != 200:
                raise RuntimeError(f"Audio fetch HTTP {resp.status_code}")

            content_len = resp.headers.get("content-length")
            if content_len and content_len.isdigit() and int(content_len) > max_bytes:
                raise ValueError(f"Audio exceeds max size: {int(content_len)} > {max_bytes} bytes")

            content_type = resp.headers.get("content-type", "")
            _validate_content_type(content_type)

            chunks: list[bytes] = []
            downloaded = 0
            async for chunk in resp.aiter_bytes(chunk_size=65536):
                downloaded += len(chunk)
                if downloaded > max_bytes:
                    raise ValueError(f"Audio stream exceeded max size limit {max_bytes} bytes")
                chunks.append(chunk)

            data = b"".join(chunks)
            if len(data) < 12:
                raise ValueError("Audio file is empty or too short")

            head = data[:64].lstrip().lower()
            if head.startswith(_NON_AUDIO_MAGIC_PREFIXES):
                raise ValueError("Recording URL returned non-audio payload")

            return data, _detect_audio_mime(data, content_type, current_url)

    raise ValueError(f"Too many redirects (>{max_redirects}) while fetching audio")


def validate_gemini_model_name(model_name: str | None, default: str = "gemini-2.5-flash") -> str:
    """Normalizes and validates a Gemini model identifier against a strict safe charset."""
    clean = str(model_name or "").strip() or default
    if clean.lower().startswith("models/"):
        clean = clean[7:].strip()
    if clean.lower().startswith("gemin-"):
        clean = "gemini-" + clean[6:]
    if not clean:
        clean = default
    if not _GEMINI_MODEL_RE.match(clean):
        raise ValueError(f"Invalid Gemini model name: {model_name!r}")
    return clean
