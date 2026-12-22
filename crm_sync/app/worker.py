import asyncio
import logging
import os
import signal
import time
from datetime import datetime, timezone
from typing import Optional
from sqlalchemy import select, update, text
from app.core.database import AsyncSessionLocal, async_engine
from app.models import Account
from app.sync.pipeline_sync import sync_pipelines_and_stages
from app.sync.delta_sync import run_delta_sync
from app.sync.backfill_sync import run_backfill
from app.sync.calls_sync import run_calls_sync
from app.sync.tasks_sync import run_tasks_sync
from app.sync.event_sync import cleanup_old_events
from app.core.crm_client import crm_client
from app.core.security import decrypt_token
from app.config import settings

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [%(name)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("CrmSyncWorker")

SYNC_DELTA_CONCURRENCY = max(1, int(os.getenv("SYNC_DELTA_CONCURRENCY", "4")))
SYNC_BACKFILL_CONCURRENCY = max(1, int(os.getenv("SYNC_BACKFILL_CONCURRENCY", "3")))
DELTA_POLL_SECONDS = max(5, int(os.getenv("DELTA_POLL_SECONDS", "15")))
BACKFILL_POLL_SECONDS = max(5, int(os.getenv("BACKFILL_POLL_SECONDS", "20")))
MAINTENANCE_POLL_SECONDS = 60
PIPELINE_SYNC_INTERVAL_SECONDS = 3600
PIPELINE_RETRY_ON_ERROR_SECONDS = 600
DELTA_RETRY_ON_ERROR_SECONDS = 120
CLEANUP_INTERVAL_SECONDS = 86400
CRM_SYNC_WORKER_ADVISORY_LOCK_ID = 742010  # Distinct from backend (742001-742004)
ADVISORY_LOCK_RETRY_SECONDS = 15
ADVISORY_LOCK_HEARTBEAT_SECONDS = 20
GRACEFUL_SHUTDOWN_DRAIN_SECONDS = 15.0
LANE_DRAIN_SECONDS = 12.0


class AccountLockRegistry:
    """Prevents the same account from being processed concurrently across lanes."""

    def __init__(self):
        self._active: set[int] = set()
        self._guard = asyncio.Lock()

    async def try_claim(self, account_id: int) -> bool:
        async with self._guard:
            if account_id in self._active:
                return False
            self._active.add(account_id)
            return True

    async def release(self, account_id: int) -> None:
        async with self._guard:
            self._active.discard(account_id)


async def _sleep_or_stop(stop_event: asyncio.Event, seconds: float) -> None:
    try:
        await asyncio.wait_for(stop_event.wait(), timeout=seconds)
    except asyncio.TimeoutError:
        pass


async def _cancel_tasks(tasks: set[asyncio.Task]) -> None:
    if not tasks:
        return
    for t in tasks:
        t.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    tasks.clear()


async def _drain_or_cancel_tasks(
    tasks: set[asyncio.Task],
    timeout: float = LANE_DRAIN_SECONDS,
) -> None:
    pending = {t for t in tasks if not t.done()}
    if not pending:
        tasks.clear()
        return
    _, still_pending = await asyncio.wait(pending, timeout=timeout)
    if still_pending:
        for t in still_pending:
            t.cancel()
        await asyncio.gather(*still_pending, return_exceptions=True)
    tasks.clear()


async def _is_token_expired(account_id: int) -> bool:
    async with AsyncSessionLocal() as session:
        token_status = (
            await session.execute(
                select(Account.token_status).where(Account.id == account_id)
            )
        ).scalar_one_or_none()
    return token_status == "expired"


async def get_active_accounts(backfill_statuses: Optional[tuple[str, ...]] = None) -> list[dict]:
    """Возвращает скалярные DTO активных аккаунтов во избежание проблем с detached ORM объектами."""
    async with AsyncSessionLocal() as session:
        stmt = select(
            Account.id,
            Account.subdomain,
            Account.base_domain,
            Account.backfill_status,
            Account.backfill_error,
            Account.backfill_error_at,
            Account.last_synced_at,
        ).where(
            Account.status == "connected",
            Account.sync_status == "active",
            Account.token_status != "expired",
        )
        if backfill_statuses is not None:
            stmt = stmt.where(Account.backfill_status.in_(backfill_statuses))
        stmt = stmt.order_by(Account.last_synced_at.asc().nullsfirst(), Account.id.asc())
        res = await session.execute(stmt)
        return [
            {
                "id": row.id,
                "subdomain": row.subdomain,
                "base_domain": row.base_domain,
                "backfill_status": row.backfill_status,
                "backfill_error": row.backfill_error,
                "backfill_error_at": row.backfill_error_at,
                "last_synced_at": row.last_synced_at,
            }
            for row in res.all()
        ]


def _should_retry_backfill(backfill_status: str, backfill_error_at: Optional[datetime]) -> bool:
    if backfill_status in ("pending", "in_progress"):
        return True
    if backfill_status == "error":
        if not backfill_error_at:
            return True
        err_time = backfill_error_at
        if err_time.tzinfo is None:
            err_time = err_time.replace(tzinfo=timezone.utc)
        elapsed = (datetime.now(timezone.utc) - err_time).total_seconds()
        return elapsed >= settings.STALE_THRESHOLD_MINUTES * 60
    return False


async def _run_delta_account(
    acc_id: int,
    subdomain: str,
    sem: asyncio.Semaphore,
    registry: AccountLockRegistry,
    last_attempt: dict[int, float],
) -> None:
    interval_sec = settings.SYNC_INTERVAL_MINUTES * 60
    all_ok = False
    try:
        async with sem:
            async with AsyncSessionLocal() as session:
                acc_fresh = (
                    await session.execute(select(Account).where(Account.id == acc_id))
                ).scalar_one_or_none()
                if (
                    not acc_fresh
                    or acc_fresh.status != "connected"
                    or acc_fresh.sync_status != "active"
                    or acc_fresh.backfill_status != "done"
                    or acc_fresh.token_status == "expired"
                ):
                    all_ok = True
                    return
                had_partial_error = bool(
                    acc_fresh.backfill_error and acc_fresh.backfill_error.startswith("Partial backfill:")
                )

            # Isolated AsyncSession per step so a rollback/failure in one cannot affect the next
            async with AsyncSessionLocal() as delta_session:
                delta_ok = await run_delta_sync(delta_session, acc_id)

            if not delta_ok and await _is_token_expired(acc_id):
                logger.warning(
                    f"Delta lane: account #{acc_id} ({subdomain}) token expired during delta sync; "
                    "skipping calls and tasks sync."
                )
                return

            async with AsyncSessionLocal() as calls_session:
                calls_ok = await run_calls_sync(calls_session, acc_id)

            if not calls_ok and await _is_token_expired(acc_id):
                logger.warning(
                    f"Delta lane: account #{acc_id} ({subdomain}) token expired during calls sync; "
                    "skipping tasks sync."
                )
                return

            async with AsyncSessionLocal() as tasks_session:
                tasks_ok = await run_tasks_sync(tasks_session, acc_id)

            all_ok = bool(delta_ok and calls_ok and tasks_ok)

            if had_partial_error and all_ok:
                async with AsyncSessionLocal() as clear_session:
                    await clear_session.execute(
                        update(Account)
                        .where(Account.id == acc_id)
                        .values(backfill_error=None, backfill_error_at=None)
                    )
                    await clear_session.commit()
    except asyncio.CancelledError:
        raise
    except Exception as e:
        logger.error(f"Delta lane error for account #{acc_id} ({subdomain}): {e}", exc_info=True)
    finally:
        now_mono = time.monotonic()
        if all_ok or interval_sec <= DELTA_RETRY_ON_ERROR_SECONDS:
            last_attempt[acc_id] = now_mono
        else:
            # Schedule shorter retry cooldown (2m) when delta/calls/tasks failed
            last_attempt[acc_id] = now_mono - (interval_sec - DELTA_RETRY_ON_ERROR_SECONDS)
        await registry.release(acc_id)


async def delta_loop(
    stop_event: asyncio.Event,
    registry: AccountLockRegistry,
) -> None:
    sem = asyncio.Semaphore(SYNC_DELTA_CONCURRENCY)
    last_attempt: dict[int, float] = {}
    inflight: set[asyncio.Task] = set()
    interval_sec = settings.SYNC_INTERVAL_MINUTES * 60

    logger.info(
        f"Delta lane started (concurrency={SYNC_DELTA_CONCURRENCY}, "
        f"poll={DELTA_POLL_SECONDS}s, account_interval={settings.SYNC_INTERVAL_MINUTES}m)."
    )
    try:
        while not stop_event.is_set():
            inflight = {t for t in inflight if not t.done()}
            if len(inflight) < SYNC_DELTA_CONCURRENCY:
                try:
                    accounts = await get_active_accounts(backfill_statuses=("done",))
                    active_ids = {a["id"] for a in accounts}
                    for stale_id in [k for k in last_attempt if k not in active_ids]:
                        last_attempt.pop(stale_id, None)
                    now_mono = time.monotonic()
                    now_utc = datetime.now(timezone.utc)
                    min_utc = datetime.min.replace(tzinfo=timezone.utc)

                    def _delta_sort_key(a: dict) -> tuple:
                        ls = a["last_synced_at"]
                        if ls is not None and ls.tzinfo is None:
                            ls = ls.replace(tzinfo=timezone.utc)
                        return (last_attempt.get(a["id"], float("-inf")), ls or min_utc, a["id"])

                    accounts_sorted = sorted(accounts, key=_delta_sort_key)

                    for acc_info in accounts_sorted:
                        if stop_event.is_set() or len(inflight) >= SYNC_DELTA_CONCURRENCY:
                            break
                        acc_id = acc_info["id"]
                        subdomain = acc_info["subdomain"]

                        # Immediate retry if backfill marked calls/tasks partial
                        is_partial_backfill = bool(
                            acc_info["backfill_error"]
                            and acc_info["backfill_error"].startswith("Partial backfill:")
                        )

                        last_mono = last_attempt.get(acc_id)
                        if last_mono is not None:
                            if (now_mono - last_mono) < interval_sec:
                                continue
                        elif not is_partial_backfill:
                            last_synced_at = acc_info["last_synced_at"]
                            if last_synced_at is not None:
                                if last_synced_at.tzinfo is None:
                                    last_synced_at = last_synced_at.replace(tzinfo=timezone.utc)
                                age_sec = (now_utc - last_synced_at).total_seconds()
                                if age_sec < interval_sec:
                                    last_attempt[acc_id] = now_mono - max(0.0, age_sec)
                                    continue

                        if not await registry.try_claim(acc_id):
                            continue
                        try:
                            task = asyncio.create_task(
                                _run_delta_account(acc_id, subdomain, sem, registry, last_attempt),
                                name=f"delta_acc_{acc_id}",
                            )
                            inflight.add(task)
                        except Exception:
                            await registry.release(acc_id)
                            raise
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    logger.error(f"Unexpected error in delta lane scheduler: {e}", exc_info=True)

            await _sleep_or_stop(stop_event, DELTA_POLL_SECONDS)
    finally:
        await _drain_or_cancel_tasks(inflight, timeout=LANE_DRAIN_SECONDS)
        logger.info("Delta lane stopped.")


async def _run_backfill_account(
    acc_id: int,
    subdomain: str,
    sem: asyncio.Semaphore,
    registry: AccountLockRegistry,
) -> None:
    try:
        async with sem:
            async with AsyncSessionLocal() as session:
                acc_fresh = (
                    await session.execute(select(Account).where(Account.id == acc_id))
                ).scalar_one_or_none()
                if (
                    not acc_fresh
                    or acc_fresh.status != "connected"
                    or acc_fresh.sync_status != "active"
                    or acc_fresh.token_status == "expired"
                ):
                    return
                if not _should_retry_backfill(acc_fresh.backfill_status, acc_fresh.backfill_error_at):
                    return

                logger.info(
                    f"Backfill lane: Account #{acc_id} ({subdomain}) "
                    f"starting backfill (status={acc_fresh.backfill_status})..."
                )
                await run_backfill(session, acc_id)
    except asyncio.CancelledError:
        raise
    except Exception as e:
        logger.error(f"Backfill lane error for account #{acc_id} ({subdomain}): {e}", exc_info=True)
    finally:
        await registry.release(acc_id)


async def backfill_loop(
    stop_event: asyncio.Event,
    registry: AccountLockRegistry,
) -> None:
    sem = asyncio.Semaphore(SYNC_BACKFILL_CONCURRENCY)
    inflight: set[asyncio.Task] = set()

    logger.info(
        f"Backfill lane started (concurrency={SYNC_BACKFILL_CONCURRENCY}, poll={BACKFILL_POLL_SECONDS}s)."
    )
    try:
        while not stop_event.is_set():
            inflight = {t for t in inflight if not t.done()}
            if len(inflight) < SYNC_BACKFILL_CONCURRENCY:
                try:
                    accounts = await get_active_accounts(
                        backfill_statuses=("pending", "in_progress", "error")
                    )
                    min_utc = datetime.min.replace(tzinfo=timezone.utc)

                    def _backfill_sort_key(a: dict) -> tuple:
                        err_at = a["backfill_error_at"]
                        if err_at is not None and err_at.tzinfo is None:
                            err_at = err_at.replace(tzinfo=timezone.utc)
                        return (err_at or min_utc, a["id"])

                    for acc_info in sorted(accounts, key=_backfill_sort_key):
                        if stop_event.is_set() or len(inflight) >= SYNC_BACKFILL_CONCURRENCY:
                            break
                        acc_id = acc_info["id"]
                        subdomain = acc_info["subdomain"]

                        if not _should_retry_backfill(
                            acc_info["backfill_status"], acc_info["backfill_error_at"]
                        ):
                            continue

                        if not await registry.try_claim(acc_id):
                            continue
                        try:
                            task = asyncio.create_task(
                                _run_backfill_account(acc_id, subdomain, sem, registry),
                                name=f"backfill_acc_{acc_id}",
                            )
                            inflight.add(task)
                        except Exception:
                            await registry.release(acc_id)
                            raise
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    logger.error(f"Unexpected error in backfill lane scheduler: {e}", exc_info=True)

            await _sleep_or_stop(stop_event, BACKFILL_POLL_SECONDS)
    finally:
        await _drain_or_cancel_tasks(inflight, timeout=LANE_DRAIN_SECONDS)
        logger.info("Backfill lane stopped.")


async def run_pipelines_pass(
    stop_event: asyncio.Event,
    registry: AccountLockRegistry,
    last_pipeline_synced: dict[int, float],
) -> None:
    try:
        accounts = await get_active_accounts()
        active_ids = {a["id"] for a in accounts}
        for stale_id in [k for k in last_pipeline_synced if k not in active_ids]:
            last_pipeline_synced.pop(stale_id, None)
        now_mono = time.monotonic()
        due_accounts = [
            a for a in accounts
            if a["id"] not in last_pipeline_synced
            or (now_mono - last_pipeline_synced[a["id"]]) >= PIPELINE_SYNC_INTERVAL_SECONDS
        ]
        if not due_accounts:
            return

        logger.info(f"Running pipeline & user definitions sync for {len(due_accounts)} due accounts...")
        for acc_info in due_accounts:
            if stop_event.is_set():
                break
            acc_id = acc_info["id"]
            if not await registry.try_claim(acc_id):
                # Account busy in delta/backfill lane; retry on next maintenance tick
                continue
            try:
                async with AsyncSessionLocal() as session:
                    acc_fresh = (
                        await session.execute(select(Account).where(Account.id == acc_id))
                    ).scalar_one_or_none()
                    if (
                        not acc_fresh
                        or not acc_fresh.encrypted_token
                        or acc_fresh.status != "connected"
                        or acc_fresh.sync_status != "active"
                        or acc_fresh.token_status == "expired"
                    ):
                        last_pipeline_synced[acc_id] = time.monotonic()
                        continue

                    token = decrypt_token(acc_fresh.encrypted_token)
                    pipe_ok = await sync_pipelines_and_stages(
                        session,
                        acc_fresh.id,
                        acc_fresh.subdomain,
                        acc_fresh.base_domain,
                        token,
                    )
                    now_done = time.monotonic()
                    if pipe_ok:
                        last_pipeline_synced[acc_id] = now_done
                    else:
                        last_pipeline_synced[acc_id] = now_done - (
                            PIPELINE_SYNC_INTERVAL_SECONDS - PIPELINE_RETRY_ON_ERROR_SECONDS
                        )
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"Error syncing pipelines for account #{acc_id}: {e}")
                last_pipeline_synced[acc_id] = time.monotonic() - (
                    PIPELINE_SYNC_INTERVAL_SECONDS - PIPELINE_RETRY_ON_ERROR_SECONDS
                )
            finally:
                await registry.release(acc_id)
    except asyncio.CancelledError:
        raise
    except Exception as e:
        logger.error(f"Error during run_pipelines_pass: {e}")


async def maintenance_loop(
    stop_event: asyncio.Event,
    registry: AccountLockRegistry,
) -> None:
    last_pipeline_synced: dict[int, float] = {}

    logger.info("Maintenance lane started (pipelines every 60m).")
    try:
        while not stop_event.is_set():
            try:
                await run_pipelines_pass(stop_event, registry, last_pipeline_synced)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"Unexpected error in maintenance lane: {e}", exc_info=True)

            await _sleep_or_stop(stop_event, MAINTENANCE_POLL_SECONDS)
    finally:
        logger.info("Maintenance lane stopped.")


async def cleanup_loop(stop_event: asyncio.Event) -> None:
    last_cleanup_mono: Optional[float] = None
    logger.info("Cleanup lane started (event cleanup every 24h).")
    try:
        while not stop_event.is_set():
            now_mono = time.monotonic()
            if last_cleanup_mono is None or (now_mono - last_cleanup_mono) >= CLEANUP_INTERVAL_SECONDS:
                try:
                    async with AsyncSessionLocal() as session:
                        await cleanup_old_events(session, retention_days=30)
                    last_cleanup_mono = time.monotonic()
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    logger.error(f"Error during scheduled cleanup of old events: {e}")

            await _sleep_or_stop(stop_event, MAINTENANCE_POLL_SECONDS)
    finally:
        logger.info("Cleanup lane stopped.")


async def _advisory_lock_heartbeat(
    ac_conn,
    stop_event: asyncio.Event,
    lock_lost_event: asyncio.Event,
) -> None:
    classid = (CRM_SYNC_WORKER_ADVISORY_LOCK_ID >> 32) & 0xFFFFFFFF
    objid = CRM_SYNC_WORKER_ADVISORY_LOCK_ID & 0xFFFFFFFF
    try:
        while not stop_event.is_set():
            await _sleep_or_stop(stop_event, ADVISORY_LOCK_HEARTBEAT_SECONDS)
            if stop_event.is_set():
                break
            try:
                await ac_conn.execute(text("SELECT 1"))
                held = (
                    await ac_conn.execute(
                        text(
                            "SELECT 1 FROM pg_locks "
                            "WHERE locktype = 'advisory' "
                            "AND classid = :classid "
                            "AND objid = :objid "
                            "AND objsubid = 1 "
                            "AND granted = true "
                            "AND pid = pg_backend_pid() "
                            "LIMIT 1"
                        ),
                        {"classid": classid, "objid": objid},
                    )
                ).scalar()
                if not held:
                    logger.critical(
                        f"Lost PostgreSQL advisory lock {CRM_SYNC_WORKER_ADVISORY_LOCK_ID}! "
                        "Initiating shutdown to prevent split-brain."
                    )
                    lock_lost_event.set()
                    stop_event.set()
                    return
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.critical(
                    f"Advisory lock heartbeat failed for lock {CRM_SYNC_WORKER_ADVISORY_LOCK_ID}: {e}. "
                    "Initiating shutdown to prevent split-brain."
                )
                lock_lost_event.set()
                stop_event.set()
                return
    except asyncio.CancelledError:
        raise


async def run_worker() -> None:
    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()

    def _request_shutdown(sig_name: str) -> None:
        if not stop_event.is_set():
            logger.info(f"Received signal {sig_name}, initiating graceful shutdown...")
            stop_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, _request_shutdown, sig.name)
        except NotImplementedError:
            signal.signal(sig, lambda s, f, name=sig.name: loop.call_soon_threadsafe(_request_shutdown, name))

    lock_conn = None
    ac_conn = None
    lock_acquired = False
    lock_lost_event = asyncio.Event()
    heartbeat_task: Optional[asyncio.Task] = None
    try:
        while not stop_event.is_set() and not lock_acquired:
            try:
                lock_conn = await async_engine.connect()
                ac_conn = await lock_conn.execution_options(isolation_level="AUTOCOMMIT")
                lock_acquired = bool(
                    (await ac_conn.execute(
                        text("SELECT pg_try_advisory_lock(:id)"),
                        {"id": CRM_SYNC_WORKER_ADVISORY_LOCK_ID},
                    )).scalar()
                )
                if not lock_acquired:
                    await lock_conn.close()
                    lock_conn = None
                    ac_conn = None
                    logger.warning(
                        f"Another crm_sync worker already holds advisory lock {CRM_SYNC_WORKER_ADVISORY_LOCK_ID}; "
                        f"retrying in {ADVISORY_LOCK_RETRY_SECONDS}s..."
                    )
                    await _sleep_or_stop(stop_event, ADVISORY_LOCK_RETRY_SECONDS)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"Error acquiring advisory lock {CRM_SYNC_WORKER_ADVISORY_LOCK_ID}: {e}")
                if lock_conn is not None:
                    try:
                        await lock_conn.close()
                    except Exception:
                        pass
                    lock_conn = None
                    ac_conn = None
                await _sleep_or_stop(stop_event, ADVISORY_LOCK_RETRY_SECONDS)

        if stop_event.is_set() or not lock_acquired:
            logger.info("Sync worker stopped before acquiring advisory lock.")
            return

        logger.info(
            "🚀 AmoCRM Python Sync Worker initialized and started "
            f"(lock={CRM_SYNC_WORKER_ADVISORY_LOCK_ID}, "
            f"delta_concurrency={SYNC_DELTA_CONCURRENCY}, backfill_concurrency={SYNC_BACKFILL_CONCURRENCY}, "
            f"interval={settings.SYNC_INTERVAL_MINUTES}m, overlap={settings.SYNC_OVERLAP_MINUTES}m, "
            f"rps={settings.AMO_CRM_RATE_LIMIT_RPS})."
        )

        registry = AccountLockRegistry()
        heartbeat_task = asyncio.create_task(
            _advisory_lock_heartbeat(ac_conn, stop_event, lock_lost_event),
            name="advisory_lock_heartbeat",
        )
        bg_tasks = [
            asyncio.create_task(backfill_loop(stop_event, registry), name="backfill_lane"),
            asyncio.create_task(delta_loop(stop_event, registry), name="delta_lane"),
            asyncio.create_task(maintenance_loop(stop_event, registry), name="maintenance_lane"),
            asyncio.create_task(cleanup_loop(stop_event), name="cleanup_lane"),
        ]

        try:
            await stop_event.wait()
        finally:
            pending_bg = {t for t in bg_tasks if not t.done()}
            if pending_bg:
                _, still_pending = await asyncio.wait(
                    pending_bg, timeout=GRACEFUL_SHUTDOWN_DRAIN_SECONDS
                )
                if still_pending:
                    logger.warning(
                        f"Graceful drain timeout ({GRACEFUL_SHUTDOWN_DRAIN_SECONDS}s) reached; "
                        f"cancelling {len(still_pending)} remaining lane task(s)..."
                    )
                    for task in still_pending:
                        task.cancel()
                    await asyncio.gather(*still_pending, return_exceptions=True)
            if heartbeat_task is not None and not heartbeat_task.done():
                heartbeat_task.cancel()
                await asyncio.gather(heartbeat_task, return_exceptions=True)
    finally:
        if heartbeat_task is not None and not heartbeat_task.done():
            heartbeat_task.cancel()
            await asyncio.gather(heartbeat_task, return_exceptions=True)
        if lock_acquired and not lock_lost_event.is_set() and ac_conn is not None:
            try:
                await asyncio.shield(
                    ac_conn.execute(
                        text("SELECT pg_advisory_unlock(:id)"),
                        {"id": CRM_SYNC_WORKER_ADVISORY_LOCK_ID},
                    )
                )
            except (Exception, asyncio.CancelledError):
                pass
        if lock_conn is not None:
            try:
                await lock_conn.close()
            except Exception:
                pass

        try:
            await crm_client.close()
        except Exception as e:
            logger.warning(f"Error closing crm_client: {e}")

        try:
            await async_engine.dispose()
        except Exception as e:
            logger.warning(f"Error disposing DB engine: {e}")

        logger.info("Sync worker stopped cleanly.")


def main() -> None:
    try:
        asyncio.run(run_worker())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
