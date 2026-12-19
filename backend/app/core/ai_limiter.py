import asyncio
import time
from typing import Optional
from app.config import settings

_gemini_lock = asyncio.Lock()
_next_allowed_time: float = 0.0


async def acquire_gemini_slot(min_interval: Optional[float] = None) -> None:
    """Lock-free-sleep global rate limiter for Gemini API requests across workers."""
    global _next_allowed_time
    interval = settings.GEMINI_MIN_INTERVAL_SECONDS if min_interval is None else min_interval
    interval = max(0.0, float(interval))
    if interval <= 0.0:
        return

    async with _gemini_lock:
        now = time.monotonic()
        wait_until = max(_next_allowed_time, now)
        _next_allowed_time = wait_until + interval
        delay = wait_until - now

    if delay > 0:
        await asyncio.sleep(delay)
