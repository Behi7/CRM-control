from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from sqlalchemy import select

import app.fast_bridge as fb
from app.core.database import AsyncSessionLocal as TestAsyncSessionLocal
from app.models import (
    CallPin,
    CrmOutbox,
    CrmWebhookEvent,
    Lead,
    LeadTask,
    QcCallEvaluation,
)


def test_parse_bracket_form_nested_lists_and_flat():
    pairs = [
        ("flat_key", "flat_val"),
        ("leads[status][0][id]", "101"),
        ("leads[status][0][status_id]", "142"),
        ("tags[][id]", "1"),
        ("tags[][name]", "VIP"),
        ("tags[][id]", "2"),
        ("tags[][name]", "New"),
        ("ids[]", "10"),
        ("ids[]", "20"),
    ]
    parsed = fb.parse_bracket_form(pairs)
    assert parsed["flat_key"] == "flat_val"
    assert parsed["leads"]["status"]["0"] == {"id": "101", "status_id": "142"}
    assert parsed["tags"] == [{"id": "1", "name": "VIP"}, {"id": "2", "name": "New"}]
    assert parsed["ids"] == ["10", "20"]


def test_extract_webhook_events_flat_and_nested_notes():
    # Flat leads[note] without element_id/entity_id must NOT fall back lead_id to note_id
    flat_body = {
        "leads": {
            "note": [
                {"id": "555", "note_type": "call_in"},
            ]
        }
    }
    flat_events = fb.extract_webhook_events(flat_body)
    assert len(flat_events) == 1
    assert flat_events[0]["event_type"] == "note_lead"
    assert flat_events[0]["external_entity_id"] == "555"
    assert flat_events[0]["external_lead_id"] is None

    # Nested leads[note] with {"id": wrapper_lead_id, "note": {...}} uses wrapper id as lead_id
    nested_body = {
        "leads": {
            "note": [
                {"id": "999", "note": {"id": "556", "note_type": "call_out"}},
            ]
        }
    }
    nested_events = fb.extract_webhook_events(nested_body)
    assert len(nested_events) == 1
    assert nested_events[0]["external_entity_id"] == "556"
    assert nested_events[0]["external_lead_id"] == "999"


def test_extract_webhook_events_tasks_add_update_delete():
    body = {
        "task": {
            "add": [{"id": "10", "element_id": "100", "last_modified": "1700000001"}],
            "update": [
                {"id": "11", "element_id": "101", "updated_at": "1700000002"},
                {"id": "12", "element_id": "102"},
            ],
            "delete": [{"id": "13", "element_id": "103"}],
        }
    }
    events = fb.extract_webhook_events(body)
    by_entity = {e["external_entity_id"]: e for e in events}

    assert by_entity["10"]["event_type"] == "task"
    assert by_entity["10"]["dedup_key"] == "task:add:10:1700000001"
    assert by_entity["10"]["payload"]["action"] == "add"

    assert by_entity["11"]["event_type"] == "task"
    assert by_entity["11"]["dedup_key"] == "task:update:11:1700000002"
    assert by_entity["11"]["payload"]["action"] == "update"

    assert by_entity["12"]["event_type"] == "task"
    assert by_entity["12"]["dedup_key"] == "task:update:12"
    assert not by_entity["12"]["dedup_key"].endswith(":")

    assert by_entity["13"]["event_type"] == "task_delete"
    assert by_entity["13"]["dedup_key"] == "task:delete:13"


async def test_receive_amocrm_webhook_non_ascii_secret_returns_403(db_session, sample_account):
    sample_account.call_pins_settings = {"webhook_secret": "ascii-secret-123"}
    await db_session.commit()

    mock_request = MagicMock()
    mock_request.headers = {}

    with patch.object(fb, "AsyncSessionLocal", TestAsyncSessionLocal):
        with pytest.raises(HTTPException) as exc_info:
            await fb.receive_amocrm_webhook(sample_account.id, "секрет-🔥", mock_request)
    assert exc_info.value.status_code in (401, 403)


async def test_process_inbound_task_delete_no_http_call(db_session, sample_account):
    now = datetime.now(timezone.utc)
    task_row = LeadTask(
        account_id=sample_account.id,
        external_task_id="77001",
        is_completed=False,
        task_created_at=now,
    )
    ev = CrmWebhookEvent(
        account_id=sample_account.id,
        source="amocrm",
        event_type="task_delete",
        external_entity_id="77001",
        payload={"id": "77001"},
        status="processing",
        attempts=1,
        max_attempts=5,
        created_at=now,
    )
    db_session.add_all([task_row, ev])
    await db_session.commit()

    with patch.object(fb, "AsyncSessionLocal", TestAsyncSessionLocal), \
         patch.object(fb.crm_client, "request", new_callable=AsyncMock) as mock_req:
        await fb._process_inbound_event(ev.id)
        assert not mock_req.called

    assert (await db_session.execute(
        select(LeadTask).where(LeadTask.account_id == sample_account.id, LeadTask.external_task_id == "77001")
    )).scalar_one_or_none() is None
    await db_session.refresh(ev)
    assert ev.status == "processed"


async def test_process_inbound_task_upsert_delete_and_non_lead_ignored(db_session, sample_account):
    now = datetime.now(timezone.utc).replace(microsecond=0)
    lead = Lead(
        account_id=sample_account.id,
        external_id="lead_fb_1",
        crm_created_at=now,
    )
    db_session.add(lead)
    await db_session.commit()
    await db_session.refresh(lead)

    # 1. 200 lead task -> upserts
    ev_upsert = CrmWebhookEvent(
        account_id=sample_account.id,
        event_type="task",
        external_entity_id="88001",
        payload={"id": "88001"},
        status="processing",
        attempts=1,
        max_attempts=5,
        created_at=now,
    )
    db_session.add(ev_upsert)
    await db_session.commit()

    task_resp = {
        "id": 88001,
        "entity_type": "leads",
        "entity_id": "lead_fb_1",
        "text": "Call back",
        "is_completed": False,
        "created_at": int(now.timestamp()),
        "updated_at": int(now.timestamp()),
    }
    with patch.object(fb, "AsyncSessionLocal", TestAsyncSessionLocal), \
         patch.object(fb.crm_client, "request", new_callable=AsyncMock, return_value=(200, task_resp)):
        await fb._process_inbound_event(ev_upsert.id)

    t_row = (await db_session.execute(
        select(LeadTask).where(LeadTask.account_id == sample_account.id, LeadTask.external_task_id == "88001")
    )).scalar_one()
    assert t_row.lead_id == lead.id
    assert t_row.text == "Call back"

    # 2. 404 -> deletes local task
    ev_404 = CrmWebhookEvent(
        account_id=sample_account.id,
        event_type="task",
        external_entity_id="88001",
        payload={"id": "88001"},
        status="processing",
        attempts=1,
        max_attempts=5,
        created_at=now,
    )
    db_session.add(ev_404)
    await db_session.commit()

    with patch.object(fb, "AsyncSessionLocal", TestAsyncSessionLocal), \
         patch.object(fb.crm_client, "request", new_callable=AsyncMock, return_value=(404, None)):
        await fb._process_inbound_event(ev_404.id)

    assert (await db_session.execute(
        select(LeadTask).where(LeadTask.account_id == sample_account.id, LeadTask.external_task_id == "88001")
    )).scalar_one_or_none() is None

    # 3. 200 non-lead task -> ignored, no row created
    ev_contact = CrmWebhookEvent(
        account_id=sample_account.id,
        event_type="task",
        external_entity_id="88002",
        payload={"id": "88002"},
        status="processing",
        attempts=1,
        max_attempts=5,
        created_at=now,
    )
    db_session.add(ev_contact)
    await db_session.commit()

    with patch.object(fb, "AsyncSessionLocal", TestAsyncSessionLocal), \
         patch.object(
             fb.crm_client,
             "request",
             new_callable=AsyncMock,
             return_value=(200, {"id": 88002, "entity_type": "contacts", "entity_id": 55}),
         ):
        await fb._process_inbound_event(ev_contact.id)

    assert (await db_session.execute(
        select(LeadTask).where(LeadTask.account_id == sample_account.id, LeadTask.external_task_id == "88002")
    )).scalar_one_or_none() is None
    await db_session.refresh(ev_contact)
    assert ev_contact.status == "processed"


async def test_process_inbound_call_note_updates_recording_url_without_changing_domain_status(
    db_session, sample_account
):
    now = datetime.now(timezone.utc)
    lead = Lead(account_id=sample_account.id, external_id="99100", crm_created_at=now)
    call_row = QcCallEvaluation(
        account_id=sample_account.id,
        external_call_id="99200",
        call_direction="in",
        call_date=now,
        duration_seconds=45,
        recording_url=None,
        status="skipped_no_audio",
        skip_reason="no_recording",
    )
    ev = CrmWebhookEvent(
        account_id=sample_account.id,
        event_type="note_lead",
        external_entity_id="99200",
        external_lead_id="99100",
        payload={"id": "99200", "note_type": "call_in"},
        status="processing",
        attempts=1,
        max_attempts=5,
        created_at=now,
    )
    db_session.add_all([lead, call_row, ev])
    await db_session.commit()

    note_resp = {
        "id": 99200,
        "entity_id": 99100,
        "note_type": "call_in",
        "created_at": int(now.timestamp()),
        "params": {
            "duration": 45,
            "phone": "+79990001122",
            "link": "https://cdn.example.com/call_99200.mp3",
            "call_status": 4,
        },
    }

    with patch.object(fb, "AsyncSessionLocal", TestAsyncSessionLocal), \
         patch.object(fb.crm_client, "request", new_callable=AsyncMock, return_value=(200, note_resp)):
        await fb._process_inbound_event(ev.id)

    await db_session.refresh(call_row)
    await db_session.refresh(ev)
    assert call_row.recording_url == "https://cdn.example.com/call_99200.mp3"
    assert call_row.status == "skipped_no_audio"
    assert call_row.skip_reason == "no_recording"
    assert ev.status == "processed"


async def test_process_outbox_add_lead_note_does_not_touch_call_pin(db_session, sample_account):
    now = datetime.now(timezone.utc)
    pin = CallPin(
        account_id=sample_account.id,
        external_call_id="pin_call_1",
        status="queued",
        external_note_id=None,
    )
    db_session.add(pin)
    await db_session.commit()
    await db_session.refresh(pin)

    outbox = CrmOutbox(
        account_id=sample_account.id,
        action_type="add_lead_note",
        target_entity="leads",
        target_external_id="12345",
        idempotency_key="idem-note-1",
        payload={"text": "Summary note"},
        source_module="call_pins",
        source_ref_id=pin.id,
        status="processing",
        attempts=1,
        max_attempts=5,
        created_at=now,
        updated_at=now,
    )
    db_session.add(outbox)
    await db_session.commit()
    await db_session.refresh(outbox)

    amo_resp = {"_embedded": {"notes": [{"id": 777888}]}}
    with patch.object(fb, "AsyncSessionLocal", TestAsyncSessionLocal), \
         patch.object(fb.crm_client, "request", new_callable=AsyncMock, return_value=(200, amo_resp)):
        await fb._process_outbox_item(outbox.id)

    await db_session.refresh(outbox)
    await db_session.refresh(pin)
    assert outbox.status == "sent"
    assert outbox.external_result_id == "777888"
    assert pin.external_note_id is None
    assert pin.status == "queued"
