import asyncio
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, AsyncMock, MagicMock
import pytest
from app.models import Account
from app.core.security import encrypt_token
import app.worker as worker_module
from app.worker import (
    AccountLockRegistry,
    _should_retry_backfill,
    _drain_or_cancel_tasks,
    _advisory_lock_heartbeat,
    _run_delta_account,
    get_active_accounts,
    run_pipelines_pass,
    main,
    CRM_SYNC_WORKER_ADVISORY_LOCK_ID,
)


async def test_account_lock_registry():
    reg = AccountLockRegistry()
    assert await reg.try_claim(1) is True
    assert await reg.try_claim(1) is False
    assert await reg.try_claim(2) is True

    await reg.release(1)
    assert await reg.try_claim(1) is True
    # Releasing an unclaimed id is a safe no-op
    await reg.release(999)


def test_should_retry_backfill():
    now = datetime.now(timezone.utc)
    assert _should_retry_backfill("pending", None) is True
    assert _should_retry_backfill("in_progress", None) is True
    assert _should_retry_backfill("done", None) is False
    assert _should_retry_backfill("error", None) is True

    with patch.object(worker_module.settings, "STALE_THRESHOLD_MINUTES", 30):
        assert _should_retry_backfill("error", now - timedelta(minutes=45)) is True
        assert _should_retry_backfill("error", now - timedelta(minutes=5)) is False
        # Naive datetime is treated as UTC
        naive_old = (now - timedelta(minutes=45)).replace(tzinfo=None)
        assert _should_retry_backfill("error", naive_old) is True


async def test_get_active_accounts_filters_and_orders_by_staleness(db_session, sample_account):
    now = datetime.now(timezone.utc)
    # sample_account has last_synced_at=None -> should appear after older? Actually NULLS FIRST
    sample_account.last_synced_at = now - timedelta(minutes=10)

    acc_oldest = Account(
        subdomain="oldest-sub",
        status="connected",
        sync_status="active",
        token_status="active",
        backfill_status="done",
        last_synced_at=now - timedelta(hours=2),
    )
    acc_never = Account(
        subdomain="never-synced-sub",
        status="connected",
        sync_status="active",
        token_status="active",
        backfill_status="done",
        last_synced_at=None,
    )
    acc_inactive = Account(
        subdomain="inactive-sub",
        status="disconnected",
        sync_status="active",
        token_status="active",
    )
    acc_stopped = Account(
        subdomain="stopped-sub",
        status="connected",
        sync_status="stopped",
        token_status="active",
    )
    acc_expired = Account(
        subdomain="expired-sub",
        status="connected",
        sync_status="active",
        token_status="expired",
    )
    db_session.add_all([acc_oldest, acc_never, acc_inactive, acc_stopped, acc_expired])
    await db_session.commit()

    accounts = await get_active_accounts()
    ids = [a["id"] for a in accounts]
    assert ids == [acc_never.id, acc_oldest.id, sample_account.id]
    assert acc_inactive.id not in ids
    assert acc_stopped.id not in ids
    assert acc_expired.id not in ids


async def test_get_active_accounts_backfill_status_filter(db_session, sample_account):
    acc_pending = Account(
        subdomain="pending-sub",
        status="connected",
        sync_status="active",
        token_status="active",
        backfill_status="pending",
    )
    db_session.add(acc_pending)
    await db_session.commit()

    done_only = await get_active_accounts(backfill_statuses=("done",))
    assert [a["id"] for a in done_only] == [sample_account.id]

    pending_only = await get_active_accounts(backfill_statuses=("pending", "error"))
    assert [a["id"] for a in pending_only] == [acc_pending.id]


async def test_run_pipelines_pass_success_and_skips(db_session, sample_account):
    acc_expired = Account(
        subdomain="pipe-expired",
        encrypted_token=encrypt_token("tok-exp"),
        status="connected",
        sync_status="active",
        token_status="expired",
    )
    acc_stopped = Account(
        subdomain="pipe-stopped",
        encrypted_token=encrypt_token("tok-stop"),
        status="connected",
        sync_status="stopped",
        token_status="active",
    )
    db_session.add_all([acc_expired, acc_stopped])
    await db_session.commit()

    stop_event = asyncio.Event()
    registry = AccountLockRegistry()
    last_pipeline_synced: dict[int, float] = {}

    with patch("app.worker.sync_pipelines_and_stages", new_callable=AsyncMock) as mock_pipe_sync:
        mock_pipe_sync.return_value = True
        await run_pipelines_pass(stop_event, registry, last_pipeline_synced)

        assert mock_pipe_sync.call_count == 1
        assert mock_pipe_sync.call_args.args[1] == sample_account.id
        assert sample_account.id in last_pipeline_synced


async def test_run_pipelines_pass_skips_when_token_expired_or_stopped_on_recheck(db_session, sample_account):
    acc_stopped = Account(
        subdomain="pipe-stop-recheck",
        encrypted_token=encrypt_token("tok-stop"),
        status="connected",
        sync_status="stopped",
        token_status="active",
    )
    acc_expired = Account(
        subdomain="pipe-exp-recheck",
        encrypted_token=encrypt_token("tok-exp"),
        status="connected",
        sync_status="active",
        token_status="expired",
    )
    db_session.add_all([acc_stopped, acc_expired])
    await db_session.commit()

    stop_event = asyncio.Event()
    registry = AccountLockRegistry()
    last_pipeline_synced: dict[int, float] = {}

    # Return stopped and expired accounts from get_active_accounts to verify per-account guard
    forced_accounts = [
        {"id": acc_stopped.id, "subdomain": acc_stopped.subdomain, "base_domain": "amocrm.ru"},
        {"id": acc_expired.id, "subdomain": acc_expired.subdomain, "base_domain": "amocrm.ru"},
    ]
    with patch("app.worker.get_active_accounts", new_callable=AsyncMock, return_value=forced_accounts), \
         patch("app.worker.sync_pipelines_and_stages", new_callable=AsyncMock) as mock_pipe_sync:
        await run_pipelines_pass(stop_event, registry, last_pipeline_synced)
        assert not mock_pipe_sync.called
        assert acc_stopped.id in last_pipeline_synced
        assert acc_expired.id in last_pipeline_synced


async def test_run_pipelines_pass_exception_handled(db_session, sample_account):
    stop_event = asyncio.Event()
    registry = AccountLockRegistry()
    last_pipeline_synced: dict[int, float] = {}

    with patch("app.worker.sync_pipelines_and_stages", side_effect=RuntimeError("Sync fail")):
        await run_pipelines_pass(stop_event, registry, last_pipeline_synced)
        assert sample_account.id in last_pipeline_synced


async def test_run_delta_account_short_circuits_on_expired_token(db_session, sample_account):
    sem = asyncio.Semaphore(2)
    registry = AccountLockRegistry()
    await registry.try_claim(sample_account.id)
    last_attempt: dict[int, float] = {}

    with patch("app.worker.run_delta_sync", new_callable=AsyncMock, return_value=False) as mock_delta, \
         patch("app.worker._is_token_expired", new_callable=AsyncMock, return_value=True) as mock_exp, \
         patch("app.worker.run_calls_sync", new_callable=AsyncMock) as mock_calls, \
         patch("app.worker.run_tasks_sync", new_callable=AsyncMock) as mock_tasks:
        await _run_delta_account(sample_account.id, sample_account.subdomain, sem, registry, last_attempt)

        mock_delta.assert_awaited_once()
        mock_exp.assert_awaited_once_with(sample_account.id)
        assert not mock_calls.called
        assert not mock_tasks.called
        assert sample_account.id in last_attempt
        # Lock must be released in finally
        assert await registry.try_claim(sample_account.id) is True


async def test_run_delta_account_skips_expired_before_running(db_session, sample_account):
    sample_account.token_status = "expired"
    await db_session.commit()

    sem = asyncio.Semaphore(2)
    registry = AccountLockRegistry()
    await registry.try_claim(sample_account.id)
    last_attempt: dict[int, float] = {}

    with patch("app.worker.run_delta_sync", new_callable=AsyncMock) as mock_delta, \
         patch("app.worker.run_calls_sync", new_callable=AsyncMock) as mock_calls, \
         patch("app.worker.run_tasks_sync", new_callable=AsyncMock) as mock_tasks:
        await _run_delta_account(sample_account.id, sample_account.subdomain, sem, registry, last_attempt)
        assert not mock_delta.called
        assert not mock_calls.called
        assert not mock_tasks.called
        assert await registry.try_claim(sample_account.id) is True


async def test_drain_or_cancel_tasks():
    async def fast_task():
        await asyncio.sleep(0.01)
        return "done"

    async def slow_task():
        await asyncio.sleep(5)

    t_fast = asyncio.create_task(fast_task())
    t_slow = asyncio.create_task(slow_task())
    tasks = {t_fast, t_slow}

    await _drain_or_cancel_tasks(tasks, timeout=0.05)
    assert tasks == set()
    assert t_fast.done() and not t_fast.cancelled()
    assert t_slow.done() and t_slow.cancelled()


async def test_advisory_lock_heartbeat_lost_triggers_shutdown():
    stop_event = asyncio.Event()
    lock_lost_event = asyncio.Event()

    res_select1 = MagicMock()
    res_lock = MagicMock()
    res_lock.scalar.return_value = None  # Lock lost

    ac_conn = AsyncMock()
    ac_conn.execute.side_effect = [res_select1, res_lock]

    with patch("app.worker.ADVISORY_LOCK_HEARTBEAT_SECONDS", 0.01):
        await _advisory_lock_heartbeat(ac_conn, stop_event, lock_lost_event)

    assert lock_lost_event.is_set()
    assert stop_event.is_set()
    # Verify pg_locks query received expected split 64-bit lock ID params
    lock_call = ac_conn.execute.call_args_list[1]
    assert lock_call.args[1] == {
        "classid": (CRM_SYNC_WORKER_ADVISORY_LOCK_ID >> 32) & 0xFFFFFFFF,
        "objid": CRM_SYNC_WORKER_ADVISORY_LOCK_ID & 0xFFFFFFFF,
    }


async def test_advisory_lock_heartbeat_error_triggers_shutdown():
    stop_event = asyncio.Event()
    lock_lost_event = asyncio.Event()

    ac_conn = AsyncMock()
    ac_conn.execute.side_effect = RuntimeError("DB connection dropped")

    with patch("app.worker.ADVISORY_LOCK_HEARTBEAT_SECONDS", 0.01):
        await _advisory_lock_heartbeat(ac_conn, stop_event, lock_lost_event)

    assert lock_lost_event.is_set()
    assert stop_event.is_set()


def test_main_entrypoint():
    def fake_asyncio_run(coro):
        coro.close()

    with patch("asyncio.run", side_effect=fake_asyncio_run) as mock_asyncio_run:
        main()
        assert mock_asyncio_run.called


def test_top_level_worker_import():
    import worker
    assert hasattr(worker, "main")
