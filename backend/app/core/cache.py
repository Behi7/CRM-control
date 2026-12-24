import asyncio
import json
import logging
import time
from collections import OrderedDict
from typing import Any, Optional

from app.config import settings

logger = logging.getLogger("Cache")

_MAX_MEMORY_ENTRIES = 256
_memory_cache: "OrderedDict[str, tuple[float, Any]]" = OrderedDict()
_memory_lock = asyncio.Lock()

_redis_client = None
_redis_init_attempted = False
_redis_lock = asyncio.Lock()


async def _get_redis():
    global _redis_client, _redis_init_attempted
    if _redis_client is not None:
        return _redis_client
    async with _redis_lock:
        if _redis_client is not None:
            return _redis_client
        if _redis_init_attempted:
            return None
        _redis_init_attempted = True
        try:
            import redis.asyncio as aioredis
            _redis_client = aioredis.from_url(
                settings.REDIS_URL,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            return _redis_client
        except Exception as e:
            logger.warning(f"Redis cache unavailable, falling back to bounded memory cache: {e}")
            return None


async def cache_get_json(key: str) -> Optional[Any]:
    client = await _get_redis()
    if client is not None:
        try:
            raw = await client.get(key)
            if raw is not None:
                return json.loads(raw)
            return None
        except Exception as e:
            logger.debug(f"Redis GET failed for {key}, trying memory cache: {e}")

    async with _memory_lock:
        item = _memory_cache.get(key)
        if item is None:
            return None
        expires_at, value = item
        if time.monotonic() >= expires_at:
            _memory_cache.pop(key, None)
            return None
        _memory_cache.move_to_end(key)
        return value


async def cache_set_json(key: str, value: Any, ttl_seconds: int = 60) -> None:
    if ttl_seconds <= 0:
        return
    client = await _get_redis()
    if client is not None:
        try:
            await client.set(key, json.dumps(value, ensure_ascii=False), ex=ttl_seconds)
            return
        except Exception as e:
            logger.debug(f"Redis SET failed for {key}, storing in memory cache: {e}")

    expires_at = time.monotonic() + ttl_seconds
    async with _memory_lock:
        _memory_cache[key] = (expires_at, value)
        _memory_cache.move_to_end(key)
        while len(_memory_cache) > _MAX_MEMORY_ENTRIES:
            _memory_cache.popitem(last=False)


async def cache_delete_prefix(prefix: str) -> int:
    """Deletes cached keys starting with prefix from Redis and bounded memory cache."""
    deleted = 0
    client = await _get_redis()
    if client is not None:
        try:
            pattern = f"{prefix}*"
            keys: list[str] = []
            async for key in client.scan_iter(match=pattern, count=100):
                keys.append(key)
                if len(keys) >= 200:
                    deleted += int(await client.delete(*keys) or 0)
                    keys.clear()
            if keys:
                deleted += int(await client.delete(*keys) or 0)
        except Exception as e:
            logger.debug(f"Redis DELETE prefix failed for {prefix}: {e}")

    async with _memory_lock:
        to_remove = [k for k in _memory_cache if k.startswith(prefix)]
        for k in to_remove:
            _memory_cache.pop(k, None)
            deleted += 1
    return deleted


async def close_redis_cache() -> None:
    global _redis_client, _redis_init_attempted
    async with _redis_lock:
        if _redis_client is not None:
            try:
                await _redis_client.aclose()
            except Exception:
                pass
            _redis_client = None
        _redis_init_attempted = False
