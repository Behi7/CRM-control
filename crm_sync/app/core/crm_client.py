import asyncio
import http.cookiejar
import socket
import time
import re
import httpx
from typing import Optional, Dict, Any, Tuple
from app.config import settings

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

_SAFE_SUBDOMAIN_RE = re.compile(r'^[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?$')
_ALLOWED_BASE_DOMAINS = {"amocrm.ru", "amocrm.com", "kommo.com"}


class _NoOpCookieJar(http.cookiejar.CookieJar):
    """Disables cookie storage and forwarding so session_id from one *.amocrm.ru subdomain never leaks to another."""

    def extract_cookies(self, response, request):
        return None

    def add_cookie_header(self, request):
        return None


class CrmClient:
    def __init__(self, rps: int = 5):
        self.rps = rps
        self._rate_lock = asyncio.Lock()
        self._next_allowed_time: Dict[str, float] = {}
        self._min_interval = 1.0 / max(1, rps)
        self._client: Optional[httpx.AsyncClient] = None
        self._client_lock = asyncio.Lock()

    async def _rate_limit(self, key: str):
        async with self._rate_lock:
            now = time.monotonic()
            wait_until = max(self._next_allowed_time.get(key, 0.0), now)
            self._next_allowed_time[key] = wait_until + self._min_interval
            delay = wait_until - now
        if delay > 0:
            await asyncio.sleep(delay)

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            async with self._client_lock:
                if self._client is None or self._client.is_closed:
                    self._client = httpx.AsyncClient(
                        timeout=httpx.Timeout(30.0, connect=8.0),
                        cookies=_NoOpCookieJar(),
                        limits=httpx.Limits(max_connections=100, max_keepalive_connections=40),
                    )
        return self._client

    async def close(self):
        async with self._client_lock:
            if self._client and not self._client.is_closed:
                await self._client.aclose()
                self._client = None

    async def request(
        self,
        subdomain: str,
        base_domain: str,
        token: str,
        method: str,
        path: str,
        params: Optional[Dict[str, Any]] = None,
        json_data: Optional[Dict[str, Any]] = None,
        max_retries: int = 3,
    ) -> Tuple[int, Any]:
        if not subdomain or not _SAFE_SUBDOMAIN_RE.match(subdomain):
            raise ValueError(f"Invalid or unsafe subdomain: {subdomain!r}")
        if not base_domain or base_domain not in _ALLOWED_BASE_DOMAINS:
            raise ValueError(f"Disallowed or unsafe base_domain: {base_domain!r}")

        url = f"https://{subdomain}.{base_domain}{path}"
        headers = {
            "Authorization": f"Bearer {token}",
            "User-Agent": "AmoCrm-Analytics-Sync/2.0",
            "Content-Type": "application/json",
        }

        client = await self._get_client()
        rate_key = f"{subdomain}.{base_domain}"

        for attempt in range(max_retries):
            await self._rate_limit(rate_key)
            try:
                resp = await client.request(
                    method=method,
                    url=url,
                    headers=headers,
                    params=params,
                    json=json_data,
                )

                if resp.status_code == 429:
                    if attempt < max_retries - 1:
                        retry_after_hdr = resp.headers.get("Retry-After")
                        try:
                            wait_sec = float(retry_after_hdr) if retry_after_hdr else 2.0 * (attempt + 1)
                        except Exception:
                            wait_sec = 2.0 * (attempt + 1)
                        await asyncio.sleep(max(wait_sec, 1.5 * (attempt + 1)))
                        continue
                    else:
                        return 429, {"error": "Rate limit exceeded"}

                if resp.status_code in (502, 503, 504):
                    if attempt < max_retries - 1:
                        await asyncio.sleep(1.5 * (attempt + 1))
                        continue

                if resp.status_code == 401 and attempt < max_retries - 1:
                    # Transient gateway throttling spike protection
                    await asyncio.sleep(2.0 * (attempt + 1))
                    continue

                if resp.status_code == 204:
                    return 204, None

                data = None
                if resp.status_code < 400:
                    try:
                        data = resp.json()
                    except Exception:
                        data = resp.text
                else:
                    try:
                        data = resp.json()
                    except Exception:
                        data = resp.text

                return resp.status_code, data

            except (httpx.TimeoutException, httpx.NetworkError) as e:
                if attempt == max_retries - 1:
                    return 504, {"error": str(e)}
                await asyncio.sleep(1.5 * (attempt + 1))
            except Exception as e:
                return 500, {"error": str(e)}

        return 500, {"error": "Max retries exceeded"}

crm_client = CrmClient(rps=settings.AMO_CRM_RATE_LIMIT_RPS)
