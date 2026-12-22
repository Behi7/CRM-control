import pytest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, AsyncMock
from sqlalchemy import select
from app.models import Account, Pipeline, Stage, Lead, AmoUser, QcSettings, QcCallEvaluation
from app.sync.calls_sync import run_calls_sync

async def test_run_calls_sync_disabled_qc(db_session, sample_account):
    now = datetime.now(timezone.utc)
    qc = QcSettings(account_id=sample_account.id, is_enabled=False, last_call_synced_at=now - timedelta(minutes=10))
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    db_session.add(qc)
    await db_session.commit()

    notes_data = {
        "_embedded": {
            "notes": [
                {
                    "id": 9901,
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 65, "link": "https://rec.mp3", "call_status": 4},
                }
            ]
        }
    }

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (200, notes_data)
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

        call = (await db_session.execute(
            select(QcCallEvaluation).where(
                QcCallEvaluation.account_id == sample_account.id,
                QcCallEvaluation.external_call_id == "9901",
            )
        )).scalar_one()
        # crm_sync is purely transport; saves calls as raw without business logic
        assert call.status == "raw"
        assert call.call_status == 4

async def test_run_calls_sync_missing_qc_settings(db_session, sample_account):
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    await db_session.commit()

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (204, None)
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

        qc = (await db_session.execute(
            select(QcSettings).where(QcSettings.account_id == sample_account.id)
        )).scalar_one_or_none()
        assert qc is not None

async def test_run_calls_sync_baseline_initialization(db_session, sample_account):
    qc = QcSettings(account_id=sample_account.id, is_enabled=True, last_call_synced_at=None)
    db_session.add(qc)
    await db_session.commit()

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (204, None)
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

        await db_session.refresh(qc)
        assert qc.last_call_synced_at is not None

async def test_run_calls_sync_success_pending_call(db_session, sample_account):
    now = datetime.now(timezone.utc)
    qc = QcSettings(
        account_id=sample_account.id,
        is_enabled=True,
        min_duration_sec=20,
        max_duration_sec=600,
        last_call_synced_at=now - timedelta(minutes=10),
    )
    pipe = Pipeline(account_id=sample_account.id, external_id="10", name="Sales")
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    db_session.add_all([qc, pipe])
    await db_session.commit()
    await db_session.refresh(pipe)

    lead = Lead(
        account_id=sample_account.id,
        external_id="lead_call_1",
        pipeline_id=pipe.id,
        crm_created_at=now,
    )
    user = AmoUser(account_id=sample_account.id, external_id="user_call_1", name="Manager")
    db_session.add_all([lead, user])
    await db_session.commit()

    notes_data = {
        "_embedded": {
            "notes": [
                {
                    "id": 9901,
                    "entity_id": "lead_call_1",
                    "note_type": "call_in",
                    "responsible_user_id": "user_call_1",
                    "created_at": int(now.timestamp()),
                    "params": {
                        "duration": 65,
                        "phone": "+79991112233",
                        "link": "https://storage.example.com/records/9901.mp3",
                        "call_status": 4,  # answered
                    },
                }
            ]
        }
    }

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (200, notes_data)

        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

        call = (await db_session.execute(
            select(QcCallEvaluation).where(
                QcCallEvaluation.account_id == sample_account.id,
                QcCallEvaluation.external_call_id == "9901",
            )
        )).scalar_one()
        assert call.status == "raw"
        assert call.call_status == 4
        assert call.duration_seconds == 65
        assert call.phone == "+79991112233"
        assert call.recording_url == "https://storage.example.com/records/9901.mp3"
        assert call.lead_id == lead.id
        assert call.pipeline_id == pipe.id
        assert call.amo_user_id == user.id

async def test_run_calls_sync_filter_reasons(db_session, sample_account):
    now = datetime.now(timezone.utc)
    pipe_disabled = Pipeline(account_id=sample_account.id, external_id="999", name="Disabled Pipe")
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    db_session.add(pipe_disabled)
    await db_session.commit()
    await db_session.refresh(pipe_disabled)

    qc = QcSettings(
        account_id=sample_account.id,
        is_enabled=True,
        min_duration_sec=20,
        max_duration_sec=300,
        disabled_pipeline_ids=[pipe_disabled.id],
        last_call_synced_at=now - timedelta(minutes=10),
    )
    db_session.add(qc)
    await db_session.commit()

    lead_disabled = Lead(
        account_id=sample_account.id,
        external_id="lead_dis",
        pipeline_id=pipe_disabled.id,
        crm_created_at=now,
    )
    db_session.add(lead_disabled)
    await db_session.commit()

    notes_data = {
        "_embedded": {
            "notes": [
                # 1. Disabled pipeline
                {
                    "id": 1001,
                    "entity_id": "lead_dis",
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 60, "link": "https://rec.mp3", "call_status": 4},
                },
                # 2. Not answered (call_status = 6)
                {
                    "id": 1002,
                    "note_type": "call_out",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 0, "link": "https://rec.mp3", "call_status": 6},
                },
                # 3. Too short duration (10s < 20s)
                {
                    "id": 1003,
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 10, "link": "https://rec.mp3", "call_status": 4},
                },
                # 4. Too long duration (400s > 300s)
                {
                    "id": 1004,
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 400, "link": "https://rec.mp3", "call_status": 4},
                },
                # 5. Missing audio link
                {
                    "id": 1005,
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 50, "link": None, "call_status": 4},
                },
            ]
        }
    }

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (200, notes_data)

        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

        c1 = (await db_session.execute(select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "1001"))).scalar_one()
        assert c1.status == "raw"
        assert c1.call_status == 4

        c2 = (await db_session.execute(select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "1002"))).scalar_one()
        assert c2.status == "raw"
        assert c2.call_status == 6

        c3 = (await db_session.execute(select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "1003"))).scalar_one()
        assert c3.status == "raw"
        assert c3.call_status == 4

        c4 = (await db_session.execute(select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "1004"))).scalar_one()
        assert c4.status == "raw"
        assert c4.call_status == 4

        c5 = (await db_session.execute(select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "1005"))).scalar_one()
        assert c5.status == "raw"
        assert c5.recording_url is None

async def test_run_calls_sync_deduplication(db_session, sample_account):
    now = datetime.now(timezone.utc)
    qc = QcSettings(account_id=sample_account.id, is_enabled=True, last_call_synced_at=now - timedelta(minutes=5))
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    existing_call = QcCallEvaluation(
        account_id=sample_account.id,
        external_call_id="call_dup_1",
        call_direction="in",
        call_date=now,
        duration_seconds=50,
        status="pending",
    )
    db_session.add_all([qc, existing_call])
    await db_session.commit()

    notes_data = {
        "_embedded": {
            "notes": [
                {
                    "id": "call_dup_1",
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 50, "link": "https://rec.mp3", "call_status": 4},
                }
            ]
        }
    }

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (200, notes_data)
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

        all_calls = (await db_session.execute(
            select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "call_dup_1")
        )).scalars().all()
        assert len(all_calls) == 1

async def test_run_calls_sync_raw_transport_and_bad_call_status(db_session, sample_account):
    now = datetime.now(timezone.utc)
    qc = QcSettings(account_id=sample_account.id, is_enabled=True, last_call_synced_at=now - timedelta(minutes=5))
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    db_session.add(qc)
    await db_session.commit()

    notes_data = {
        "_embedded": {
            "notes": [
                # 1. non call (ignored by calls_sync)
                {"id": 5001, "note_type": "common", "created_at": int(now.timestamp())},
                # 2. old call prior to window (dumb courier saves as raw without qualifying)
                {
                    "id": 5002,
                    "note_type": "call_in",
                    "created_at": int((now - timedelta(days=5)).timestamp()),
                    "params": {"duration": 60, "link": "https://rec.mp3", "call_status": 4},
                },
                # 3. invalid call status string (e.g. "abc")
                {
                    "id": 5003,
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 60, "link": "https://rec.mp3", "call_status": "abc"},
                },
            ]
        }
    }

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (200, notes_data)
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

        c5001 = (await db_session.execute(
            select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "5001")
        )).scalar_one_or_none()
        assert c5001 is None

        c5002 = (await db_session.execute(
            select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "5002")
        )).scalar_one()
        assert c5002.status == "raw"
        assert c5002.skip_reason is None

        c5003 = (await db_session.execute(
            select(QcCallEvaluation).where(QcCallEvaluation.external_call_id == "5003")
        )).scalar_one()
        assert c5003.status == "raw"
        assert c5003.skip_reason is None
        assert c5003.call_status is None


async def test_run_calls_sync_notes_api_non_200(db_session, sample_account):
    now = datetime.now(timezone.utc)
    qc = QcSettings(account_id=sample_account.id, is_enabled=True, last_call_synced_at=now - timedelta(minutes=5))
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    db_session.add(qc)
    await db_session.commit()

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (500, {"error": "API error"})
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is False


async def test_run_calls_sync_backfills_recording_url_without_changing_domain_status(db_session, sample_account):
    now = datetime.now(timezone.utc)
    qc = QcSettings(account_id=sample_account.id, is_enabled=True, last_call_synced_at=now - timedelta(minutes=5))
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    c_skipped = QcCallEvaluation(
        account_id=sample_account.id,
        external_call_id="bf_skipped",
        call_direction="in",
        call_date=now,
        duration_seconds=45,
        recording_url=None,
        status="skipped_no_audio",
        skip_reason="no_recording",
    )
    c_processing = QcCallEvaluation(
        account_id=sample_account.id,
        external_call_id="bf_processing",
        call_direction="out",
        call_date=now,
        duration_seconds=60,
        recording_url="   ",
        status="processing",
        skip_reason=None,
    )
    c_completed = QcCallEvaluation(
        account_id=sample_account.id,
        external_call_id="bf_completed",
        call_direction="in",
        call_date=now,
        duration_seconds=90,
        recording_url=None,
        status="completed",
        skip_reason=None,
    )
    db_session.add_all([qc, c_skipped, c_processing, c_completed])
    await db_session.commit()

    notes_data = {
        "_embedded": {
            "notes": [
                {
                    "id": "bf_skipped",
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 45, "link": "https://cdn.example.com/1.mp3", "call_status": 4},
                },
                {
                    "id": "bf_processing",
                    "note_type": "call_out",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 60, "link": "https://cdn.example.com/2.mp3", "call_status": 4},
                },
                {
                    "id": "bf_completed",
                    "note_type": "call_in",
                    "created_at": int(now.timestamp()),
                    "params": {"duration": 90, "link": "https://cdn.example.com/3.mp3", "call_status": 4},
                },
            ]
        }
    }

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (200, notes_data)
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

    await db_session.refresh(c_skipped)
    await db_session.refresh(c_processing)
    await db_session.refresh(c_completed)

    assert c_skipped.recording_url == "https://cdn.example.com/1.mp3"
    assert c_skipped.status == "skipped_no_audio"
    assert c_skipped.skip_reason == "no_recording"

    assert c_processing.recording_url == "https://cdn.example.com/2.mp3"
    assert c_processing.status == "processing"
    assert c_processing.skip_reason is None

    assert c_completed.recording_url == "https://cdn.example.com/3.mp3"
    assert c_completed.status == "completed"
    assert c_completed.skip_reason is None


async def test_run_calls_sync_uses_note_type_array_param(db_session, sample_account):
    now = datetime.now(timezone.utc)
    qc = QcSettings(account_id=sample_account.id, is_enabled=True, last_call_synced_at=now - timedelta(minutes=10))
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    db_session.add(qc)
    await db_session.commit()

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (204, None)
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True
        params = mock_req.call_args.kwargs.get("params") or {}
        assert params.get("filter[note_type][]") == ["call_in", "call_out"]
        assert "filter[note_type]" not in params


async def test_run_calls_sync_qc_settings_on_conflict_safe(db_session, sample_account):
    # Pre-create QcSettings so ON CONFLICT DO NOTHING path is exercised cleanly
    qc = QcSettings(account_id=sample_account.id, is_enabled=True)
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    db_session.add(qc)
    await db_session.commit()

    with patch("app.sync.calls_sync.crm_client.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = (204, None)
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is True

    rows = (await db_session.execute(
        select(QcSettings).where(QcSettings.account_id == sample_account.id)
    )).scalars().all()
    assert len(rows) == 1


async def test_run_calls_sync_incremental_max_pages_advances_cursor(db_session, sample_account):
    now = datetime.now(timezone.utc)
    old_cursor = now - timedelta(hours=2)
    qc = QcSettings(account_id=sample_account.id, is_enabled=True, last_call_synced_at=old_cursor)
    sample_account.anomaly_settings = {"calls_backfill_done": True}
    db_session.add(qc)
    await db_session.commit()

    note_ts = int((now - timedelta(minutes=30)).timestamp())
    page_call_count = {"n": 0}

    async def mock_request(*args, **kwargs):
        page_call_count["n"] += 1
        base = page_call_count["n"] * 1000
        # Return full 250-item pages with advancing unique IDs until MAX_CALL_PAGES (50) is exceeded
        return 200, {
            "_embedded": {
                "notes": [
                    {
                        "id": base + i,
                        "note_type": "call_in",
                        "created_at": note_ts,
                        "updated_at": note_ts + page_call_count["n"],
                        "params": {"duration": 30, "link": "https://rec.mp3", "call_status": 4},
                    }
                    for i in range(250)
                ]
            }
        }

    with patch("app.sync.calls_sync.crm_client.request", side_effect=mock_request):
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is False

    await db_session.refresh(qc)
    assert qc.last_call_synced_at is not None
    assert qc.last_call_synced_at > old_cursor

async def test_run_calls_sync_general_exception(db_session, sample_account):
    qc = QcSettings(account_id=sample_account.id, is_enabled=True, last_call_synced_at=datetime.now(timezone.utc))
    db_session.add(qc)
    await db_session.commit()

    with patch("app.sync.calls_sync.decrypt_token", side_effect=RuntimeError("Token error")):
        ok = await run_calls_sync(db_session, sample_account.id)
        assert ok is False
