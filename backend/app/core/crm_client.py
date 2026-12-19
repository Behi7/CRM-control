import asyncio
import http.cookiejar
import socket
from typing import Any, Dict, Optional
import httpx
from fastapi import HTTPException

# AmoCRM cluster routing fix:
# cfa.trunk.amocrm.ru (Selectel Russia 95.213.161.42, 95.213.201.60) drops HTTPS port 443
# connections originating from foreign/cloud data centers (e.g. Oracle Cloud Frankfurt).
# cfb.trunk.amocrm.ru (88.212.250.100, 23.111.41.254) is AmoCRM's official global Anycast
# proxy that serves *.amocrm.ru with valid wildcard SSL and instant response (~0.1s).
_BLOCKED_AMOCRM_IPS = {"95.213.161.42", "95.213.201.60"}
_AMOCRM_FALLBACK_IP = "88.212.250.100"

_orig_getaddrinfo = socket.getaddrinfo

def _amocrm_safe_getaddrinfo(host, port, *args, **kwargs):
    res = _orig_getaddrinfo(host, port, *args, **kwargs)
    new_res = []
    for r in res:
        family, socktype, proto, canonname, sockaddr = r
        if isinstance(sockaddr, tuple) and len(sockaddr) >= 2 and sockaddr[0] in _BLOCKED_AMOCRM_IPS:
            new_sockaddr = (_AMOCRM_FALLBACK_IP, sockaddr[1]) + sockaddr[2:]
            new_res.append((family, socktype, proto, canonname, new_sockaddr))
        else:
            new_res.append(r)
    return new_res

if socket.getaddrinfo is not _amocrm_safe_getaddrinfo:
    socket.getaddrinfo = _amocrm_safe_getaddrinfo

try:
    from anyio._backends._asyncio import AsyncIOBackend
    _orig_anyio_gai = AsyncIOBackend.getaddrinfo

    @classmethod
    async def _safe_anyio_gai(cls, host, port, *args, **kwargs):
        res = await _orig_anyio_gai(host, port, *args, **kwargs)
        new_res = []
        for r in res:
            af, st, pr, cn, sa = r
            if isinstance(sa, tuple) and len(sa) >= 2 and sa[0] in _BLOCKED_AMOCRM_IPS:
                new_sa = (_AMOCRM_FALLBACK_IP, sa[1]) + sa[2:]
                new_res.append((af, st, pr, cn, new_sa))
            else:
                new_res.append(r)
        return new_res

    AsyncIOBackend.getaddrinfo = _safe_anyio_gai
except Exception:
    pass


class _NoOpCookieJar(http.cookiejar.CookieJar):
    """Prevents session cookies from leaking between different *.amocrm.ru subdomains."""

    def extract_cookies(self, response, request):
        return None

    def add_cookie_header(self, request):
        return None


class CrmClient:
    _client: Optional[httpx.AsyncClient] = None
    _client_lock = asyncio.Lock()

    @classmethod
    async def _get_client(cls) -> httpx.AsyncClient:
        if cls._client is None or cls._client.is_closed:
            async with cls._client_lock:
                if cls._client is None or cls._client.is_closed:
                    cls._client = httpx.AsyncClient(
                        timeout=httpx.Timeout(30.0, connect=8.0),
                        cookies=_NoOpCookieJar(),
                        limits=httpx.Limits(max_connections=40, max_keepalive_connections=20),
                    )
        return cls._client

    @classmethod
    async def close(cls) -> None:
        async with cls._client_lock:
            if cls._client is not None and not cls._client.is_closed:
                await cls._client.aclose()
            cls._client = None

    @staticmethod
    def build_base_url(subdomain: str, base_domain: str) -> str:
        return f"https://{subdomain.strip().lower()}.{base_domain.strip().lower()}"

    @classmethod
    async def request(
        cls,
        subdomain: str,
        base_domain: str,
        token: str,
        method: str,
        path: str,
        params: Optional[Dict[str, Any]] = None,
        json_body: Optional[Any] = None,
        timeout: float = 30.0,
        retries: int = 3,
    ) -> httpx.Response:
        url = cls.build_base_url(subdomain, base_domain) + path
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "AmoCRM-Analytics-Python/1.0",
        }

        client = await cls._get_client()
        last_exc: Optional[Exception] = None
        for attempt in range(retries):
            try:
                resp = await client.request(
                    method, url, headers=headers, params=params, json=json_body, timeout=timeout
                )
                if resp.status_code == 429:
                    retry_after = int(resp.headers.get("Retry-After", "1"))
                    await asyncio.sleep(min(retry_after, 5))
                    continue
                return resp
            except Exception as e:
                last_exc = e
                await asyncio.sleep(0.5 * (2 ** attempt))

        raise HTTPException(status_code=502, detail=f"Failed to communicate with amoCRM: {str(last_exc)}")


async def close_crm_http_client() -> None:
    """Gracefully closes the pooled backend CRM HTTP client."""
    await CrmClient.close()

