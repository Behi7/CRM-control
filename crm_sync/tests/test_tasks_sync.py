import pytest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, AsyncMock
from sqlalchemy import select
from app.models import Account, Lead, AmoUser, LeadTask
from app.sync.tasks_sync import run_tasks_sync, reconcile_open_tasks


async def test_run_tasks_sync_success(db_session, sample_account):
    now = datetime.now(timezone.utc)
    lead = Lead(
        account_id=sample_account.id,
        external_id="lead_task_1",
        name="Сделка с задачей",
        crm_created_at=now,
    )
    user = AmoUser(account_id=sample_account.id, external_id="u_task_1", name="Ответственный")
    db_session.add_all([lead, user])
    await db_session.commit()
    await db_session.refresh(lead)
    await db_session.refresh(user)

    tasks_data = {
        "_embedded": {
            "tasks": [
                {
                    "id": 88001,
                    "entity_type": "leads",
                    "entity_id": "lead_task_1",
                    "responsible_user_id": "u_task_1",
                    "task_type_id": 1,
                    "text": "Перезвонить клиенту в 15:00",
                    "is_completed": True,
                    "created_at": int((now - timedelta(hours=2)).timestamp()),
                    "complete_till": int((now + timedelta(hours=1)).timestamp()),
                    "updated_at": int(now.timestamp()),
                }
            ]
        }
    }

    with patch("app.sync.tasks_sync.crm_client.request", new_callable=AsyncMock) as mock_req, \
         patch("app.sync.tasks_sync.reconcile_open_tasks", new_callable=AsyncMock, return_value=True) as mock_rec:
        mock_req.return_value = (200, tasks_data)

        ok = await run_tasks_sync(db_session, sample_account.id)
        assert ok is True
        mock_rec.assert_awaited_once_with(db_session, sample_account.id)

        task = (await db_session.execute(
            select(LeadTask).where(
                LeadTask.account_id == sample_account.id,
                LeadTask.external_task_id == "88001",
            )
        )).scalar_one()

        assert task.lead_id == lead.id
        assert task.responsible_user_id == user.id
        assert task.text == "Перезвонить клиенту в 15:00"
        assert task.is_completed is True
        assert task.complete_till is not None
        assert task.task_closed_at is not None

        # Check cursor updated in anomaly_settings
        await db_session.refresh(sample_account)
        assert sample_account.anomaly_settings.get("last_tasks_synced_at") is not None


async def test_run_tasks_sync_with_existing_cursor(db_session, sample_account):
    now = datetime.now(timezone.utc)
    sample_account.anomaly_settings = {
        "last_tasks_synced_at": (now - timedelta(hours=1)).isoformat()
    }
    await db_session.commit()

    with patch("app.sync.tasks_sync.crm_client.request", new_callable=AsyncMock) as mock_req, \
         patch("app.sync.tasks_sync.reconcile_open_tasks", new_callable=AsyncMock, return_value=True):
        mock_req.return_value = (204, None)

        ok = await run_tasks_sync(db_session, sample_account.id)
        assert ok is True
        # Check that filter[updated_at][from] was passed
        params = mock_req.call_args.kwargs["params"]
        assert "filter[updated_at][from]" in params


async def test_run_tasks_sync_invalid_cursor_handled_gracefully(db_session, sample_account):
    sample_account.anomaly_settings = {
        "last_tasks_synced_at": "not-a-valid-iso-date"
    }
    await db_session.commit()

    with patch("app.sync.tasks_sync.crm_client.request", new_callable=AsyncMock) as mock_req, \
         patch("app.sync.tasks_sync.reconcile_open_tasks", new_callable=AsyncMock, return_value=True):
        mock_req.return_value = (204, None)
        ok = await run_tasks_sync(db_session, sample_account.id)
        assert ok is True


async def test_run_tasks_sync_ignores_non_lead_entity_types(db_session, sample_account):
    now = datetime.now(timezone.utc)
    tasks_data = {
        "_embedded": {
            "tasks": [
                {
                    "id": 91001,
                    "entity_type": "contacts",
                    "entity_id": 123,
                    "text": "Contact task",
                    "is_completed": False,
                    "created_at": int(now.timestamp()),
                    "updated_at": int(now.timestamp()),
                },
                {
                    "id": 91002,
                    "entity_type": "companies",
                    "entity_id": 456,
                    "text": "Company task",
                    "is_completed": False,
                    "created_at": int(now.timestamp()),
                    "updated_at": int(now.timestamp()),
                },
                {
                    "id": 91003,
                    "entity_type": "leads",
                    "entity_id": 789,
                    "text": "Lead task",
                    "is_completed": False,
                    "created_at": int(now.timestamp()),
                    "updated_at": int(now.timestamp()),
                },
            ]
        }
    }

    with patch("app.sync.tasks_sync.crm_client.request", new_callable=AsyncMock, return_value=(200, tasks_data)), \
         patch("app.sync.tasks_sync.reconcile_open_tasks", new_callable=AsyncMock, return_value=True):
        ok = await run_tasks_sync(db_session, sample_account.id)
        assert ok is True

    rows = (await db_session.execute(
        select(LeadTask).where(LeadTask.account_id == sample_account.id)
    )).scalars().all()
    assert [r.external_task_id for r in rows] == ["91003"]


async def test_run_tasks_sync_updated_at_staleness_guard(db_session, sample_account):
    now = datetime.now(timezone.utc).replace(microsecond=0)
    closed_at = now - timedelta(minutes=5)
    stale_ts = int((now - timedelta(minutes=30)).timestamp())

    existing_task = LeadTask(
        account_id=sample_account.id,
        external_task_id="92001",
        lead_external_id="lead_1",
        text="Completed version",
        is_completed=True,
        task_created_at=now - timedelta(hours=2),
        task_closed_at=closed_at,
        created_at=now - timedelta(hours=2),
        updated_at=closed_at,
    )
    db_session.add(existing_task)
    await db_session.commit()

    stale_payload = {
        "_embedded": {
            "tasks": [
                {
                    "id": 92001,
                    "entity_type": "leads",
                    "entity_id": "lead_1",
                    "text": "Stale open replay",
                    "is_completed": False,
                    "created_at": int((now - timedelta(hours=2)).timestamp()),
                    "updated_at": stale_ts,
                }
            ]
        }
    }

    with patch("app.sync.tasks_sync.crm_client.request", new_callable=AsyncMock, return_value=(200, stale_payload)), \
         patch("app.sync.tasks_sync.reconcile_open_tasks", new_callable=AsyncMock, return_value=True):
        ok = await run_tasks_sync(db_session, sample_account.id)
        assert ok is True

    await db_session.refresh(existing_task)
    assert existing_task.is_completed is True
    assert existing_task.task_closed_at == closed_at
    assert existing_task.text == "Completed version"


async def test_run_tasks_sync_skip_if_not_connected(db_session, sample_account):
    sample_account.status = "disconnected"
    await db_session.commit()

    ok = await run_tasks_sync(db_session, sample_account.id)
    assert ok is False


async def test_run_tasks_sync_skip_if_stopped(db_session, sample_account):
    sample_account.sync_status = "stopped"
    await db_session.commit()

    ok = await run_tasks_sync(db_session, sample_account.id)
    assert ok is False


async def test_run_tasks_sync_bad_token(db_session, sample_account):
    sample_account.encrypted_token = "invalid-token"
    await db_session.commit()

    ok = await run_tasks_sync(db_session, sample_account.id)
    assert ok is False


async def test_run_tasks_sync_api_failure_skips_reconcile(db_session, sample_account):
    with patch("app.sync.tasks_sync.crm_client.request", new_callable=AsyncMock, return_value=(500, {"error": "Server error"})), \
         patch("app.sync.tasks_sync.reconcile_open_tasks", new_callable=AsyncMock) as mock_rec:
        ok = await run_tasks_sync(db_session, sample_account.id)
        assert ok is False
        assert not mock_rec.called


async def test_reconcile_open_tasks_deletes_only_missing_on_200(db_session, sample_account):
    now = datetime.now(timezone.utc)
    t_keep = LeadTask(
        account_id=sample_account.id, external_task_id="1001", is_completed=False, task_created_at=now
    )
    t_del = LeadTask(
        account_id=sample_account.id, external_task_id="1002", is_completed=False, task_created_at=now
    )
    t_done = LeadTask(
        account_id=sample_account.id, external_task_id="1003", is_completed=True, task_created_at=now
    )
    db_session.add_all([t_keep, t_del, t_done])
    await db_session.commit()

    fake_client = AsyncMock()
    fake_client.request.return_value = (200, {"_embedded": {"tasks": [{"id": 1001}]}})

    ok = await reconcile_open_tasks(db_session, sample_account.id, client=fake_client)
    assert ok is True

    remaining = (await db_session.execute(
        select(LeadTask.external_task_id).where(LeadTask.account_id == sample_account.id)
    )).scalars().all()
    assert set(remaining) == {"1001", "1003"}

    await db_session.refresh(sample_account)
    assert sample_account.anomaly_settings.get("last_tasks_reconciled_at") is not None
    assert sample_account.anomaly_settings.get("last_tasks_reconciled_id") == 0


async def test_reconcile_open_tasks_deletes_batch_on_204(db_session, sample_account):
    now = datetime.now(timezone.utc)
    t1 = LeadTask(account_id=sample_account.id, external_task_id="2001", is_completed=False, task_created_at=now)
    t2 = LeadTask(account_id=sample_account.id, external_task_id="2002", is_completed=False, task_created_at=now)
    db_session.add_all([t1, t2])
    await db_session.commit()

    fake_client = AsyncMock()
    fake_client.request.return_value = (204, None)

    ok = await reconcile_open_tasks(db_session, sample_account.id, client=fake_client)
    assert ok is True

    remaining = (await db_session.execute(
        select(LeadTask).where(LeadTask.account_id == sample_account.id)
    )).scalars().all()
    assert remaining == []


@pytest.mark.parametrize(
    "status_code,payload",
    [
        (401, {"error": "unauthorized"}),
        (500, {"error": "server error"}),
        (200, "not-a-dict"),
        (200, {"_embedded": {}}),
        (200, {"_embedded": {"tasks": [{"id": i} for i in range(250)]}}),
    ],
)
async def test_reconcile_open_tasks_never_deletes_on_error_or_malformed_or_truncated(
    db_session, sample_account, status_code, payload
):
    now = datetime.now(timezone.utc)
    t1 = LeadTask(account_id=sample_account.id, external_task_id="3001", is_completed=False, task_created_at=now)
    db_session.add(t1)
    await db_session.commit()

    fake_client = AsyncMock()
    fake_client.request.return_value = (status_code, payload)

    ok = await reconcile_open_tasks(db_session, sample_account.id, client=fake_client)
    if status_code == 200 and isinstance(payload, dict) and isinstance(payload.get("_embedded", {}).get("tasks"), list):
        # >=250 truncated page skips deletions and continues safely
        assert ok is True
    else:
        assert ok is False

    remaining = (await db_session.execute(
        select(LeadTask.external_task_id).where(LeadTask.account_id == sample_account.id)
    )).scalars().all()
    assert remaining == ["3001"]

    await db_session.refresh(sample_account)
    if status_code == 401:
        assert sample_account.token_status == "expired"
    else:
        assert sample_account.token_status != "expired"


async def test_reconcile_open_tasks_respects_6h_throttle(db_session, sample_account):
    now = datetime.now(timezone.utc)
    sample_account.anomaly_settings = {
        "last_tasks_reconciled_at": (now - timedelta(hours=2)).isoformat(),
        "last_tasks_reconciled_id": 0,
    }
    t1 = LeadTask(account_id=sample_account.id, external_task_id="4001", is_completed=False, task_created_at=now)
    db_session.add(t1)
    await db_session.commit()

    fake_client = AsyncMock()
    ok = await reconcile_open_tasks(db_session, sample_account.id, client=fake_client)
    assert ok is True
    assert not fake_client.request.called
