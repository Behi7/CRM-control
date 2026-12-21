import asyncio
import http.cookiejar
import logging
import math
import socket
import time
import re
import httpx
from typing import Optional, Dict, Any, Tuple
from sqlalchemy import text
from app.config import settings

logger = logging.getLogger("CrmClient")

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
except Exception as _dns_patch_err:
    logging.getLogger("CrmClient").warning(f"Could not apply AnyIO DNS patch for AmoCRM routing: {_dns_patch_err}")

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

    async def _reserve_db_rate_slot(self, key: str) -> Optional[float]:
        """Atomically reserves the next allowed request slot in PostgreSQL across containers."""
        try:
            from app.core.database import AsyncSessionLocal
            interval = float(self._min_interval)
            async with AsyncSessionLocal() as session:
                res = await session.execute(
                    text("""
                        INSERT INTO crm_rate_limits (domain, next_allowed_at)
                        VALUES (:domain, NOW() + make_interval(secs => :interval))
                        ON CONFLICT (domain) DO UPDATE
                        SET next_allowed_at = GREATEST(NOW(), crm_rate_limits.next_allowed_at) + make_interval(secs => :interval)
                        RETURNING GREATEST(
                            0.0,
                            EXTRACT(EPOCH FROM (next_allowed_at - make_interval(secs => :interval) - NOW()))
                        )
                    """),
                    {"domain": key, "interval": interval},
                )
                wait_val = res.scalar_one_or_none()
                await session.commit()
            if wait_val is None:
                return 0.0
            return min(max(0.0, float(wait_val)), 10.0)
        except Exception as e:
            logger.debug(f"DB rate limiter unavailable for {key}, falling back to memory: {e}")
            return None

    async def _rate_limit(self, key: str):
        norm_key = (key or "").lower()
        db_delay = await self._reserve_db_rate_slot(norm_key)
        if db_delay is not None:
            if db_delay > 0:
                await asyncio.sleep(db_delay)
            return

        async with self._rate_lock:
            now = time.monotonic()
            if norm_key not in self._next_allowed_time and len(self._next_allowed_time) >= 500:
                oldest_key = min(self._next_allowed_time, key=self._next_allowed_time.get)
                self._next_allowed_time.pop(oldest_key, None)
            wait_until = max(self._next_allowed_time.get(norm_key, 0.0), now)
            self._next_allowed_time[norm_key] = wait_until + self._min_interval
            delay = wait_until - now
        if delay > 0:
            await asyncio.sleep(min(delay, 10.0))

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
        json_data: Optional[Any] = None,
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
        rate_key = f"{subdomain}.{base_domain}".lower()
        is_post = (method or "GET").upper() == "POST"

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
                        default_wait = 2.0 * (attempt + 1)
                        retry_after_hdr = resp.headers.get("Retry-After")
                        wait_sec = default_wait
                        if retry_after_hdr is not None:
                            try:
                                parsed_wait = float(retry_after_hdr)
                                if math.isfinite(parsed_wait) and parsed_wait >= 0:
                                    wait_sec = parsed_wait
                            except (ValueError, TypeError):
                                wait_sec = default_wait
                        await asyncio.sleep(min(max(wait_sec, 1.5 * (attempt + 1)), 15.0))
                        continue
                    else:
                        return 429, {"error": "Rate limit exceeded", "ambiguous_write": False}

                if resp.status_code == 503:
                    if attempt < max_retries - 1:
                        await asyncio.sleep(1.5 * (attempt + 1))
                        continue

                if resp.status_code in (502, 504) and not is_post:
                    if attempt < max_retries - 1:
                        await asyncio.sleep(1.5 * (attempt + 1))
                        continue

                if resp.status_code == 204:
                    return 204, None

                data = None
                try:
                    data = resp.json()
                except Exception:
                    data = resp.text

                # Do not retry/sleep on HTTP 401 — return immediately
                return resp.status_code, data

            except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout) as e:
                # Request never reached the server: safe to retry even for POST
                if attempt == max_retries - 1:
                    return 503, {"error": str(e), "ambiguous_write": False}
                await asyncio.sleep(1.5 * (attempt + 1))
            except (httpx.ReadTimeout, httpx.WriteTimeout, httpx.RemoteProtocolError, httpx.TimeoutException, httpx.NetworkError) as e:
                # Ambiguous outcome: request may have been received/applied by server
                if is_post or attempt == max_retries - 1:
                    return 504, {"error": str(e), "ambiguous_write": True}
                await asyncio.sleep(1.5 * (attempt + 1))
            except Exception as e:
                logger.exception(f"Unexpected error in CrmClient.request({method} {path}): {e}")
                return 500, {"error": str(e)}

        return 500, {"error": "Max retries exceeded"}

crm_client = CrmClient(rps=settings.AMO_CRM_RATE_LIMIT_RPS)
