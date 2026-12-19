import asyncio
import logging
from app.modules.telegram_bots.service import run_worker_tick

logger = logging.getLogger("TelegramBotsWorker")

POLL_INTERVAL_SECONDS = 30


async def tg_bot_background_worker() -> None:
    print("[TelegramBots] Background worker started.")
    try:
        while True:
            try:
                await run_worker_tick()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning(f"TG bot background loop error: {exc}")
            await asyncio.sleep(POLL_INTERVAL_SECONDS)
    except asyncio.CancelledError:
        print("[TelegramBots] Background worker stopped.")
        raise
