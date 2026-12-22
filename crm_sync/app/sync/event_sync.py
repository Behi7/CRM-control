import logging
import math
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, delete, or_, and_, func
from sqlalchemy.dialects.postgresql import insert
from app.models import (
    Lead, Pipeline, Stage, AmoUser, Tag, LeadTag,
    LeadStageHistory, LeadStageSkip, ProcessedCrmEvent,
    CrmWebhookEvent, CrmOutbox, CallPin,
)
from app.core.crm_client import crm_client

logger = logging.getLogger("EventSync")


def _safe_int(val: Any) -> Optional[int]:
    if val is None or val == "" or isinstance(val, bool):
        return None
    try:
        return int(val)
    except (ValueError, TypeError, OverflowError):
        return None


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "" or isinstance(val, bool):
        return None
    try:
        num = float(val)
        return num if math.isfinite(num) else None
    except (ValueError, TypeError, OverflowError):
        return None


def _safe_utc_dt(ts: Any, fallback: Optional[datetime] = None) -> Optional[datetime]:
    if ts is None or ts == "" or isinstance(ts, bool):
        return fallback
    try:
        num = float(ts)
        if not math.isfinite(num) or num <= 0:
            return fallback
        return datetime.fromtimestamp(num, tz=timezone.utc)
    except (ValueError, TypeError, OverflowError, OSError):
        return fallback


class SyncContext:
    def __init__(self):
        self.pipeline_map: Dict[str, int] = {}
        self.stage_map: Dict[tuple, int] = {}
        self.stage_objects: Dict[int, Any] = {}
        self.amo_user_map: Dict[str, int] = {}
        self.tag_map: Dict[str, int] = {}

async def build_sync_context(session: AsyncSession, account_id: int) -> SyncContext:
    ctx = SyncContext()

    # Pipelines and stages
    pipes_stmt = select(Pipeline).where(Pipeline.account_id == account_id)
    pipes_res = await session.execute(pipes_stmt)
    pipelines = pipes_res.scalars().all()

    pipe_ids = [p.id for p in pipelines]
    for p in pipelines:
        ctx.pipeline_map[p.external_id] = p.id

    if pipe_ids:
        stages_stmt = select(Stage).where(Stage.pipeline_id.in_(pipe_ids))
        stages_res = await session.execute(stages_stmt)
        stages = stages_res.scalars().all()

        for s in stages:
            ctx.stage_map[(s.pipeline_id, str(s.external_id))] = s.id
            ctx.stage_objects[s.id] = {
                "id": s.id,
                "pipeline_id": s.pipeline_id,
                "external_id": s.external_id,
                "sort_order": s.sort_order if s.sort_order is not None else 0,
                "name": s.name,
            }

    # Amo users
    users_stmt = select(AmoUser).where(AmoUser.account_id == account_id)
    users_res = await session.execute(users_stmt)
    for u in users_res.scalars().all():
        ctx.amo_user_map[u.external_id] = u.id

    # Tags
    tags_stmt = select(Tag).where(Tag.account_id == account_id)
    tags_res = await session.execute(tags_stmt)
    for t in tags_res.scalars().all():
        ctx.tag_map[t.external_id] = t.id

    return ctx


def extract_status_info(v: Any) -> Optional[Dict[str, int]]:
    if not v:
        return None
    if isinstance(v, str):
        try:
            import json
            return extract_status_info(json.loads(v))
        except Exception:
            return None
    if isinstance(v, list):
        for item in v:
            res = extract_status_info(item)
            if res:
                return res
        return None
    if not isinstance(v, dict):
        return None

    def _to_int(val: Any) -> Optional[int]:
        if val is None or val == "":
            return None
        try:
            return int(val)
        except (ValueError, TypeError):
            return None

    lead_status = v.get("lead_status")
    if isinstance(lead_status, dict) and lead_status.get("id") is not None:
        st_id = _to_int(lead_status["id"])
        if st_id is not None:
            p_id = _to_int(lead_status.get("pipeline_id"))
            return {"status_id": st_id, "pipeline_id": p_id}

    if v.get("status_id") is not None:
        st_id = _to_int(v["status_id"])
        if st_id is not None:
            p_id = _to_int(v.get("pipeline_id"))
            return {"status_id": st_id, "pipeline_id": p_id}

    if v.get("statusId") is not None:
        st_id = _to_int(v["statusId"])
        if st_id is not None:
            p_id = _to_int(v.get("pipelineId"))
            return {"status_id": st_id, "pipeline_id": p_id}

    if v.get("pipeline_id") is not None and v.get("id") is not None:
        st_id = _to_int(v["id"])
        p_id = _to_int(v["pipeline_id"])
        if st_id is not None and p_id is not None:
            return {"status_id": st_id, "pipeline_id": p_id}

    if v.get("value") is not None:
        return extract_status_info(v["value"])

    return None


async def upsert_lead(
    session: AsyncSession,
    account_id: int,
    amo: Dict[str, Any],
    ctx: Optional[SyncContext] = None,
    raise_on_error: bool = False,
) -> Optional[Lead]:
    try:
        async with session.begin_nested():
            return await _upsert_lead_impl(session, account_id, amo, ctx)
    except Exception as e:
        amo_id_log = amo.get("id") if isinstance(amo, dict) else None
        logger.error(f"Error upserting lead {amo_id_log} for account {account_id}: {e}", exc_info=True)
        if raise_on_error:
            raise
        return None


async def _upsert_lead_impl(
    session: AsyncSession,
    account_id: int,
    amo: Dict[str, Any],
    ctx: Optional[SyncContext] = None,
) -> Optional[Lead]:
    try:
        if not isinstance(amo, dict):
            logger.warning(f"Skipping non-dict lead payload for account {account_id}")
            return None
        amo_id_int = _safe_int(amo.get("id"))
        if amo_id_int is None:
            logger.warning(f"Skipping lead with invalid id {amo.get('id')!r} for account {account_id}")
            return None
        amo_id = str(amo_id_int)
        pipe_ext = str(amo.get("pipeline_id", ""))
        stage_ext = str(amo.get("status_id", ""))

        pipeline_id = ctx.pipeline_map.get(pipe_ext) if ctx else None
        if not pipeline_id and pipe_ext:
            stmt = select(Pipeline).where(Pipeline.account_id == account_id, Pipeline.external_id == pipe_ext)
            p_res = await session.execute(stmt)
            p_obj = p_res.scalar_one_or_none()
            if p_obj:
                pipeline_id = p_obj.id
                if ctx:
                    ctx.pipeline_map[pipe_ext] = pipeline_id

        stage_id = ctx.stage_map.get((pipeline_id, stage_ext)) if (ctx and pipeline_id and stage_ext) else None
        if not stage_id and stage_ext and pipeline_id:
            st_stmt = select(Stage).where(Stage.pipeline_id == pipeline_id, Stage.external_id == stage_ext)
            st_res = await session.execute(st_stmt)
            st_obj = st_res.scalar_one_or_none()
            if st_obj:
                stage_id = st_obj.id
                if ctx:
                    ctx.stage_map[(pipeline_id, stage_ext)] = stage_id
                    ctx.stage_objects[stage_id] = {
                        "id": st_obj.id,
                        "pipeline_id": st_obj.pipeline_id,
                        "external_id": st_obj.external_id,
                        "sort_order": st_obj.sort_order if st_obj.sort_order is not None else 0,
                        "name": st_obj.name,
                    }

        status = "open"
        closed_at = None
        status_num = _safe_int(amo.get("status_id"))
        if status_num == 142:
            status = "won"
            closed_at = _safe_utc_dt(amo.get("closed_at"), fallback=None)
            stage_id = None
        elif status_num == 143:
            status = "lost"
            closed_at = _safe_utc_dt(amo.get("closed_at"), fallback=None)
            stage_id = None

        # Responsible User
        responsible_user_id = None
        resp_user_ext = str(amo.get("responsible_user_id")) if amo.get("responsible_user_id") else None
        if resp_user_ext:
            if ctx and resp_user_ext in ctx.amo_user_map:
                responsible_user_id = ctx.amo_user_map[resp_user_ext]
            else:
                amo_user_stmt = insert(AmoUser).values(
                    account_id=account_id,
                    external_id=resp_user_ext,
                    name=f"Менеджер {resp_user_ext}",
                    is_archived=False,
                ).on_conflict_do_nothing(
                    index_elements=["account_id", "external_id"],
                ).returning(AmoUser.id)
                u_res = await session.execute(amo_user_stmt)
                responsible_user_id = u_res.scalar_one_or_none()
                if responsible_user_id is None:
                    responsible_user_id = (
                        await session.execute(
                            select(AmoUser.id).where(
                                AmoUser.account_id == account_id,
                                AmoUser.external_id == resp_user_ext,
                            )
                        )
                    ).scalar_one()
                if ctx:
                    ctx.amo_user_map[resp_user_ext] = responsible_user_id

        # Loss reason
        loss_reason_id = str(amo.get("loss_reason_id")) if amo.get("loss_reason_id") else None
        loss_reason_name = None
        raw_embedded = amo.get("_embedded")
        embedded = raw_embedded if isinstance(raw_embedded, dict) else {}
        loss_reason_embedded = embedded.get("loss_reason")
        if isinstance(loss_reason_embedded, list) and loss_reason_embedded:
            loss_reason_name = loss_reason_embedded[0].get("name") if isinstance(loss_reason_embedded[0], dict) else None
        elif isinstance(loss_reason_embedded, dict):
            loss_reason_name = loss_reason_embedded.get("name")

        # Source / Contacts
        embedded_source = embedded.get("source")
        source_external_id = str(amo.get("source_id")) if amo.get("source_id") is not None else None
        if not source_external_id and embedded_source and isinstance(embedded_source, dict) and embedded_source.get("id"):
            source_external_id = str(embedded_source.get("id"))
        source_name = embedded_source.get("name") if isinstance(embedded_source, dict) else None

        raw_contacts = embedded.get("contacts")
        contacts = raw_contacts if isinstance(raw_contacts, list) else []
        main_contact = next((c for c in contacts if isinstance(c, dict) and c.get("is_main")), None) or (contacts[0] if (contacts and isinstance(contacts[0], dict)) else None)
        main_contact_id = str(main_contact["id"]) if main_contact and main_contact.get("id") else None

        closest_task_at = _safe_utc_dt(amo.get("closest_task_at"), fallback=None)

        price_num = _safe_float(amo.get("price"))

        # Custom fields & UTM
        custom_fields = None
        utm_source = None
        utm_medium = None
        utm_campaign = None
        utm_content = None
        utm_term = None

        cf_values = amo.get("custom_fields_values") or []
        if isinstance(cf_values, list) and cf_values:
            custom_fields = [
                {
                    "id": cf.get("field_id"),
                    "name": cf.get("field_name"),
                    "code": cf.get("field_code"),
                    "type": cf.get("field_type"),
                    "values": [v.get("value") for v in (cf.get("values") or []) if isinstance(v, dict)],
                }
                for cf in cf_values if isinstance(cf, dict)
            ]

            for cf in cf_values:
                if not isinstance(cf, dict):
                    continue
                key = (cf.get("field_code") or cf.get("field_name") or "").strip().upper()
                vals = cf.get("values") or []
                val = str(vals[0].get("value")).strip() if vals and isinstance(vals[0], dict) and vals[0].get("value") is not None else None
                if not val:
                    continue
                if key in ("UTM_SOURCE", "ИСТОЧНИК", "SOURCE"):
                    utm_source = utm_source or val
                elif key == "UTM_MEDIUM":
                    utm_medium = utm_medium or val
                elif key == "UTM_CAMPAIGN":
                    utm_campaign = utm_campaign or val
                elif key == "UTM_CONTENT":
                    utm_content = utm_content or val
                elif key == "UTM_TERM":
                    utm_term = utm_term or val

        crm_created_at = _safe_utc_dt(amo.get("created_at"), fallback=datetime.now(timezone.utc))
        crm_updated_at = _safe_utc_dt(amo.get("updated_at"), fallback=crm_created_at)

        lead_insert_stmt = insert(Lead).values(
            account_id=account_id,
            external_id=amo_id,
            name=amo.get("name"),
            pipeline_id=pipeline_id,
            current_stage_id=stage_id,
            responsible_user_id=responsible_user_id,
            status=status,
            price=price_num,
            crm_created_at=crm_created_at,
            crm_closed_at=closed_at,
            closest_task_at=closest_task_at,
            custom_fields=custom_fields,
            utm_source=utm_source,
            utm_medium=utm_medium,
            utm_campaign=utm_campaign,
            utm_content=utm_content,
            utm_term=utm_term,
            loss_reason_id=loss_reason_id,
            loss_reason_name=loss_reason_name,
            main_contact_id=main_contact_id,
            source_external_id=source_external_id,
            source_name=source_name,
            updated_at=crm_updated_at,
        )
        lead_insert_stmt = lead_insert_stmt.on_conflict_do_update(
            index_elements=["account_id", "external_id"],
            set_={
                "name": amo.get("name"),
                "pipeline_id": pipeline_id,
                "current_stage_id": stage_id,
                "responsible_user_id": responsible_user_id,
                "status": status,
                "price": price_num,
                "crm_closed_at": closed_at,
                "closest_task_at": closest_task_at,
                "custom_fields": custom_fields,
                "utm_source": func.coalesce(lead_insert_stmt.excluded.utm_source, Lead.utm_source),
                "utm_medium": func.coalesce(lead_insert_stmt.excluded.utm_medium, Lead.utm_medium),
                "utm_campaign": func.coalesce(lead_insert_stmt.excluded.utm_campaign, Lead.utm_campaign),
                "utm_content": func.coalesce(lead_insert_stmt.excluded.utm_content, Lead.utm_content),
                "utm_term": func.coalesce(lead_insert_stmt.excluded.utm_term, Lead.utm_term),
                "loss_reason_id": func.coalesce(lead_insert_stmt.excluded.loss_reason_id, Lead.loss_reason_id),
                "loss_reason_name": func.coalesce(lead_insert_stmt.excluded.loss_reason_name, Lead.loss_reason_name),
                "main_contact_id": func.coalesce(lead_insert_stmt.excluded.main_contact_id, Lead.main_contact_id),
                "source_external_id": func.coalesce(lead_insert_stmt.excluded.source_external_id, Lead.source_external_id),
                "source_name": func.coalesce(lead_insert_stmt.excluded.source_name, Lead.source_name),
                "updated_at": crm_updated_at,
            },
            where=or_(
                Lead.updated_at.is_(None),
                Lead.updated_at < lead_insert_stmt.excluded.updated_at,
                and_(
                    Lead.updated_at == lead_insert_stmt.excluded.updated_at,
                    Lead.status.notin_(("gone", "won", "lost")),
                ),
                and_(
                    Lead.updated_at == lead_insert_stmt.excluded.updated_at,
                    Lead.status.in_(("won", "lost")),
                    lead_insert_stmt.excluded.status.in_(("won", "lost")),
                ),
            ),
        ).returning(Lead.id)

        res = await session.execute(lead_insert_stmt)
        lead_id = res.scalar_one_or_none()
        if lead_id is None:
            # Conflict skipped because existing DB row has a newer updated_at;
            # skip deleting/rewriting lead_tags and return existing lead.
            return (
                await session.execute(
                    select(Lead).where(Lead.account_id == account_id, Lead.external_id == amo_id)
                )
            ).scalar_one_or_none()

        lead = (
            await session.execute(
                select(Lead).where(Lead.id == lead_id).execution_options(populate_existing=True)
            )
        ).scalar_one()

        # Tags
        raw_tags = embedded.get("tags")
        tags_data = raw_tags if isinstance(raw_tags, list) else []
        tag_ids = []
        for t in tags_data:
            if not isinstance(t, dict):
                continue
            t_id_int = _safe_int(t.get("id"))
            if t_id_int is None:
                continue
            t_ext = str(t_id_int)
            t_name = t.get("name") or f"Тег {t_ext}"
            t_id = ctx.tag_map.get(t_ext) if ctx else None
            if not t_id:
                t_stmt = insert(Tag).values(
                    account_id=account_id,
                    external_id=t_ext,
                    name=t_name,
                    is_archived=False,
                ).on_conflict_do_update(
                    index_elements=["account_id", "external_id"],
                    set_={"name": t_name, "is_archived": False},
                ).returning(Tag.id)
                t_res = await session.execute(t_stmt)
                t_id = t_res.scalar_one()
                if ctx:
                    ctx.tag_map[t_ext] = t_id
            tag_ids.append(t_id)

        # Diff-update lead_tags (skip DB writes when unchanged)
        desired_tag_ids = set(tag_ids)
        existing_tag_ids = set(
            (await session.execute(select(LeadTag.tag_id).where(LeadTag.lead_id == lead.id))).scalars().all()
        )
        to_remove = existing_tag_ids - desired_tag_ids
        to_add = desired_tag_ids - existing_tag_ids
        if to_remove:
            await session.execute(
                delete(LeadTag).where(LeadTag.lead_id == lead.id, LeadTag.tag_id.in_(to_remove))
            )
        if to_add:
            for tid in to_add:
                await session.execute(
                    insert(LeadTag).values(lead_id=lead.id, tag_id=tid).on_conflict_do_nothing()
                )

        return lead

    except Exception:
        raise


async def process_status_changed(
    session: AsyncSession,
    account_id: int,
    subdomain: str,
    base_domain: str,
    token: str,
    event: Dict[str, Any],
    ctx: SyncContext,
):
    ev_id = str(event.get("id", ""))
    lead_ext = str(event.get("entity_id", ""))
    try:
        # Step 1: Check if lead exists in DB
        lead_stmt = select(Lead).where(Lead.account_id == account_id, Lead.external_id == lead_ext)
        lead = (await session.execute(lead_stmt)).scalar_one_or_none()

        # Step 2: If lead not in DB, fetch from AmoCRM API
        fetched_lead_data = None
        if not lead:
            status, data = await crm_client.request(
                subdomain=subdomain,
                base_domain=base_domain,
                token=token,
                method="GET",
                path=f"/api/v4/leads/{event['entity_id']}",
                params={"with": "tags,contacts,loss_reason,source_id,source"},
            )
            if status == 200 and data:
                fetched_lead_data = data
            elif status != 404 and status != 204:
                # Transient network or server error: do not reserve dedup, postpone event for next sync pass
                logger.warning(
                    f"Transient error fetching lead {lead_ext} for event {ev_id}: status={status}. "
                    "Postponing event for next sync pass."
                )
                return

        # Step 3: Atomic dedup reservation (prevents TOCTOU race conditions)
        dedup_stmt = (
            insert(ProcessedCrmEvent)
            .values(
                account_id=account_id,
                external_event_id=ev_id,
                lead_external_id=lead_ext,
                result="processing",
            )
            .on_conflict_do_nothing()
        )
        async with session.begin_nested():
            dedup_res = await session.execute(dedup_stmt)

        if dedup_res.rowcount == 0:
            # Already processed or currently processing
            return

        # Step 4: If lead was missing, upsert it now (propagate DB/upsert errors so dedup marker is cleaned up)
        if not lead and fetched_lead_data:
            lead = await upsert_lead(session, account_id, fetched_lead_data, ctx, raise_on_error=True)

        if not lead:
            await session.execute(
                update(ProcessedCrmEvent)
                .where(
                    ProcessedCrmEvent.account_id == account_id,
                    ProcessedCrmEvent.external_event_id == ev_id,
                )
                .values(result="skipped_unknown_lead")
            )
            return

        # Step 5: Pure DB writes for stage change and history wrapped inside savepoint
        async with session.begin_nested():
            await _process_status_changed_impl(session, account_id, event, lead, ctx)

    except Exception as e:
        logger.error(f"Error processing status change for event {ev_id} (lead {lead_ext}): {e}", exc_info=True)
        # Do NOT permanently dead-letter transient exceptions: remove the 'processing' marker
        # so the event can be retried on the next delta sync.
        try:
            async with session.begin_nested():
                await session.execute(
                    delete(ProcessedCrmEvent).where(
                        ProcessedCrmEvent.account_id == account_id,
                        ProcessedCrmEvent.external_event_id == ev_id,
                        ProcessedCrmEvent.result == "processing",
                    )
                )
        except Exception:
            pass


async def _process_status_changed_impl(
    session: AsyncSession,
    account_id: int,
    event: Dict[str, Any],
    lead: Lead,
    ctx: SyncContext,
):
    ev_id = str(event["id"])
    lead_ext = str(event["entity_id"])
    ts = _safe_utc_dt(event.get("created_at"), fallback=datetime.now(timezone.utc))

    status_info = extract_status_info(event.get("value_after"))
    status_after = status_info.get("status_id") if status_info else None
    new_pipeline_ext = str(status_info.get("pipeline_id")) if (status_info and status_info.get("pipeline_id")) else None

    target_pipeline_id = lead.pipeline_id
    if new_pipeline_ext:
        target_pipeline_id = ctx.pipeline_map.get(new_pipeline_ext)
        if not target_pipeline_id:
            p_stmt = select(Pipeline).where(Pipeline.account_id == account_id, Pipeline.external_id == new_pipeline_ext)
            p_obj = (await session.execute(p_stmt)).scalar_one_or_none()
            if p_obj:
                target_pipeline_id = p_obj.id
                ctx.pipeline_map[new_pipeline_ext] = target_pipeline_id

    result = "processed"

    # Terminal Won (142) or Lost (143)
    if status_after in (142, 143):
        spanning_hist = (await session.execute(
            select(LeadStageHistory)
            .where(
                LeadStageHistory.lead_id == lead.id,
                LeadStageHistory.entered_at <= ts,
                or_(LeadStageHistory.exited_at.is_(None), LeadStageHistory.exited_at > ts),
            )
            .order_by(LeadStageHistory.entered_at.desc())
            .limit(1)
        )).scalars().first()
        if spanning_hist:
            dur = max(0, int((ts - spanning_hist.entered_at).total_seconds()))
            await session.execute(
                update(LeadStageHistory)
                .where(LeadStageHistory.id == spanning_hist.id)
                .values(exited_at=ts, duration_seconds=dur)
            )

        term_status = "won" if status_after == 142 else "lost"
        if not lead.updated_at or ts > lead.updated_at or (ts == lead.updated_at and lead.status != "gone"):
            term_updates = {
                "status": term_status,
                "crm_closed_at": ts,
                "updated_at": ts,
                "current_stage_id": None,
            }
            if target_pipeline_id and target_pipeline_id != lead.pipeline_id:
                term_updates["pipeline_id"] = target_pipeline_id
                lead.pipeline_id = target_pipeline_id

            await session.execute(
                update(Lead)
                .where(Lead.id == lead.id)
                .values(**term_updates)
            )
            lead.status = term_status
            lead.crm_closed_at = ts
            lead.updated_at = ts
            lead.current_stage_id = None
        result = f"closed_{term_status}"

    else:
        # Regular stage - tenant- & pipeline-isolated stage lookup
        lookup_pipeline_id = target_pipeline_id or lead.pipeline_id
        stage_id = (
            ctx.stage_map.get((lookup_pipeline_id, str(status_after)))
            if (status_after and lookup_pipeline_id)
            else None
        )
        if not stage_id and status_after:
            st_stmt = (
                select(Stage)
                .join(Pipeline, Stage.pipeline_id == Pipeline.id)
                .where(
                    Pipeline.account_id == account_id,
                    Stage.external_id == str(status_after),
                )
            )
            if lookup_pipeline_id:
                st_stmt = st_stmt.where(Stage.pipeline_id == lookup_pipeline_id)

            st_obj = (await session.execute(st_stmt)).scalars().first()
            if st_obj:
                stage_id = st_obj.id
                ctx.stage_map[(st_obj.pipeline_id, str(status_after))] = stage_id
                ctx.stage_objects[stage_id] = {
                    "id": st_obj.id,
                    "pipeline_id": st_obj.pipeline_id,
                    "external_id": st_obj.external_id,
                    "sort_order": st_obj.sort_order if st_obj.sort_order is not None else 0,
                    "name": st_obj.name,
                }

        if not stage_id:
            await session.execute(
                update(ProcessedCrmEvent)
                .where(
                    ProcessedCrmEvent.account_id == account_id,
                    ProcessedCrmEvent.external_event_id == ev_id,
                )
                .values(result="skipped_unknown_stage")
            )
            return

        # Always look up neighboring intervals chronologically so out-of-order replays
        # never leave duplicate open intervals or reopen already-closed/deleted leads.
        next_hist = (await session.execute(
            select(LeadStageHistory)
            .where(LeadStageHistory.lead_id == lead.id, LeadStageHistory.entered_at > ts)
            .order_by(LeadStageHistory.entered_at.asc())
            .limit(1)
        )).scalars().first()
        prev_hist = (await session.execute(
            select(LeadStageHistory)
            .where(LeadStageHistory.lead_id == lead.id, LeadStageHistory.entered_at <= ts)
            .order_by(LeadStageHistory.entered_at.desc())
            .limit(1)
        )).scalars().first()

        if next_hist:
            # Out-of-order historical transition: bound exited_at by next_hist.entered_at
            if not prev_hist or prev_hist.stage_id != stage_id:
                if prev_hist and (prev_hist.exited_at is None or prev_hist.exited_at > ts):
                    dur_prev = max(0, int((ts - prev_hist.entered_at).total_seconds()))
                    await session.execute(
                        update(LeadStageHistory)
                        .where(LeadStageHistory.id == prev_hist.id)
                        .values(exited_at=ts, duration_seconds=dur_prev)
                    )
                dur_new = max(0, int((next_hist.entered_at - ts).total_seconds()))
                await session.execute(
                    insert(LeadStageHistory).values(
                        lead_id=lead.id,
                        stage_id=stage_id,
                        entered_at=ts,
                        exited_at=next_hist.entered_at,
                        duration_seconds=dur_new,
                        source_event_id=ev_id,
                    )
                )
        else:
            prev_was_open = bool(prev_hist and prev_hist.exited_at is None)
            if prev_hist and prev_hist.stage_id != stage_id:
                if prev_hist.exited_at is None or prev_hist.exited_at > ts:
                    dur = max(0, int((ts - prev_hist.entered_at).total_seconds()))
                    await session.execute(
                        update(LeadStageHistory)
                        .where(LeadStageHistory.id == prev_hist.id)
                        .values(exited_at=ts, duration_seconds=dur)
                    )

                # Check for skips only on normal forward open transitions
                if prev_was_open:
                    from_stage = ctx.stage_objects.get(prev_hist.stage_id)
                    to_stage = ctx.stage_objects.get(stage_id)

                    if from_stage and to_stage and from_stage["pipeline_id"] == to_stage["pipeline_id"]:
                        from_sort = from_stage.get("sort_order") if from_stage.get("sort_order") is not None else 0
                        to_sort = to_stage.get("sort_order") if to_stage.get("sort_order") is not None else 0
                        diff = to_sort - from_sort
                        if abs(diff) > 1:
                            dir_str = "forward" if diff > 0 else "backward"
                            lo = min(from_sort, to_sort)
                            hi = max(from_sort, to_sort)

                            # Intermediate stages
                            between_stmt = select(Stage).where(
                                Stage.pipeline_id == from_stage["pipeline_id"],
                                Stage.sort_order > lo,
                                Stage.sort_order < hi,
                                Stage.is_archived.is_(False),
                            )
                            between_stages = (await session.execute(between_stmt)).scalars().all()

                            for sk in between_stages:
                                skip_stmt = insert(LeadStageSkip).values(
                                    account_id=account_id,
                                    lead_id=lead.id,
                                    pipeline_id=from_stage["pipeline_id"],
                                    from_stage_id=from_stage["id"],
                                    to_stage_id=to_stage["id"],
                                    skipped_stage_id=sk.id,
                                    transition_at=ts,
                                    direction=dir_str,
                                    source_event_id=ev_id,
                                ).on_conflict_do_nothing()
                                await session.execute(skip_stmt)

            # Create new interval (closed if lead is already terminally closed/deleted at/after ts)
            if not prev_hist or prev_hist.stage_id != stage_id:
                await session.execute(
                    update(LeadStageHistory)
                    .where(
                        LeadStageHistory.lead_id == lead.id,
                        LeadStageHistory.exited_at.is_(None),
                        LeadStageHistory.entered_at <= ts,
                    )
                    .values(exited_at=ts, duration_seconds=0)
                )

                terminal_exit = None
                if lead.status in ("won", "lost") and lead.crm_closed_at and lead.crm_closed_at >= ts:
                    terminal_exit = lead.crm_closed_at
                elif lead.status == "gone" and lead.updated_at and lead.updated_at >= ts:
                    terminal_exit = lead.updated_at

                new_dur = max(0, int((terminal_exit - ts).total_seconds())) if terminal_exit is not None else None
                await session.execute(
                    insert(LeadStageHistory).values(
                        lead_id=lead.id,
                        stage_id=stage_id,
                        entered_at=ts,
                        exited_at=terminal_exit,
                        duration_seconds=new_dur,
                        source_event_id=ev_id,
                    )
                )

        # Update lead current status only if event is newer than current state in DB
        if (not lead.updated_at or ts >= lead.updated_at) and lead.status != "gone":
            updates = {"current_stage_id": stage_id, "updated_at": ts}
            if target_pipeline_id and target_pipeline_id != lead.pipeline_id:
                updates["pipeline_id"] = target_pipeline_id
                lead.pipeline_id = target_pipeline_id

            # Re-open deal ONLY if event timestamp is strictly later than closed timestamp:
            if lead.status in ("won", "lost") and (not lead.crm_closed_at or ts > lead.crm_closed_at):
                updates["status"] = "open"
                updates["crm_closed_at"] = None
                lead.status = "open"
                lead.crm_closed_at = None
            elif lead.status in ("won", "lost"):
                # Outdated event from the past: deal was closed later, preserve won/lost and keep current_stage_id None
                updates.pop("current_stage_id", None)

            if updates:
                await session.execute(update(Lead).where(Lead.id == lead.id).values(**updates))
                lead.updated_at = ts
                if "current_stage_id" in updates:
                    lead.current_stage_id = updates["current_stage_id"]

    # Update processed event from 'processing' to final result
    await session.execute(
        update(ProcessedCrmEvent)
        .where(
            ProcessedCrmEvent.account_id == account_id,
            ProcessedCrmEvent.external_event_id == ev_id,
        )
        .values(result=result)
    )


async def process_lead_deleted(session: AsyncSession, account_id: int, event: Dict[str, Any]):
    try:
        async with session.begin_nested():
            await _process_lead_deleted_impl(session, account_id, event)
    except Exception as e:
        logger.error(f"Error processing lead deleted for event {event.get('id')}: {e}", exc_info=True)


async def _process_lead_deleted_impl(session: AsyncSession, account_id: int, event: Dict[str, Any]):
    ev_id = str(event["id"])
    lead_ext = str(event["entity_id"])
    ts = _safe_utc_dt(event.get("created_at"), fallback=datetime.now(timezone.utc))

    # Atomic dedup reservation
    dedup_stmt = (
        insert(ProcessedCrmEvent)
        .values(
            account_id=account_id,
            external_event_id=ev_id,
            lead_external_id=lead_ext,
            result="processing",
        )
        .on_conflict_do_nothing()
    )
    dedup_res = await session.execute(dedup_stmt)
    if dedup_res.rowcount == 0:
        return

    lead_stmt = select(Lead).where(Lead.account_id == account_id, Lead.external_id == lead_ext)
    lead = (await session.execute(lead_stmt)).scalar_one_or_none()
    if not lead:
        await session.execute(
            update(ProcessedCrmEvent)
            .where(
                ProcessedCrmEvent.account_id == account_id,
                ProcessedCrmEvent.external_event_id == ev_id,
            )
            .values(result="deleted_unknown_lead")
        )
        return

    # Close spanning stage interval
    spanning_hist = (await session.execute(
        select(LeadStageHistory)
        .where(
            LeadStageHistory.lead_id == lead.id,
            LeadStageHistory.entered_at <= ts,
            or_(LeadStageHistory.exited_at.is_(None), LeadStageHistory.exited_at > ts),
        )
        .order_by(LeadStageHistory.entered_at.desc())
        .limit(1)
    )).scalars().first()
    if spanning_hist:
        dur = max(0, int((ts - spanning_hist.entered_at).total_seconds()))
        await session.execute(
            update(LeadStageHistory)
            .where(LeadStageHistory.id == spanning_hist.id)
            .values(exited_at=ts, duration_seconds=dur)
        )

    if lead.updated_at is None or ts >= lead.updated_at:
        await session.execute(
            update(Lead).where(Lead.id == lead.id).values(status="gone", updated_at=ts)
        )

    await session.execute(
        update(ProcessedCrmEvent)
        .where(
            ProcessedCrmEvent.account_id == account_id,
            ProcessedCrmEvent.external_event_id == ev_id,
        )
        .values(result="deleted")
    )


async def process_lead_restored(session: AsyncSession, account_id: int, event: Dict[str, Any]):
    try:
        async with session.begin_nested():
            await _process_lead_restored_impl(session, account_id, event)
    except Exception as e:
        logger.error(f"Error processing lead restored for event {event.get('id')}: {e}", exc_info=True)


async def _process_lead_restored_impl(session: AsyncSession, account_id: int, event: Dict[str, Any]):
    ev_id = str(event["id"])
    lead_ext = str(event["entity_id"])
    ts = _safe_utc_dt(event.get("created_at"), fallback=datetime.now(timezone.utc))

    # Atomic dedup reservation
    dedup_stmt = (
        insert(ProcessedCrmEvent)
        .values(
            account_id=account_id,
            external_event_id=ev_id,
            lead_external_id=lead_ext,
            result="processing",
        )
        .on_conflict_do_nothing()
    )
    dedup_res = await session.execute(dedup_stmt)
    if dedup_res.rowcount == 0:
        return

    lead_stmt = select(Lead).where(Lead.account_id == account_id, Lead.external_id == lead_ext)
    lead = (await session.execute(lead_stmt)).scalar_one_or_none()
    if not lead:
        await session.execute(
            update(ProcessedCrmEvent)
            .where(
                ProcessedCrmEvent.account_id == account_id,
                ProcessedCrmEvent.external_event_id == ev_id,
            )
            .values(result="restored_unknown_lead")
        )
        return

    # If lead was marked gone, restore to open and clear crm_closed_at (only if event is not stale)
    lead_status = lead.status
    lead_closed_at = lead.crm_closed_at
    lead_updated_at = lead.updated_at
    if lead.updated_at is None or ts >= lead.updated_at:
        updates = {"status": "open", "crm_closed_at": None, "updated_at": ts}
        await session.execute(
            update(Lead).where(Lead.id == lead.id).values(**updates)
        )
        lead_status = "open"
        lead_closed_at = None
        lead_updated_at = ts

    # If lead has current_stage_id, insert interval only if no spanning/open interval exists
    if lead.current_stage_id:
        spanning_hist = (await session.execute(
            select(LeadStageHistory)
            .where(
                LeadStageHistory.lead_id == lead.id,
                LeadStageHistory.entered_at <= ts,
                or_(LeadStageHistory.exited_at.is_(None), LeadStageHistory.exited_at > ts),
            )
            .limit(1)
        )).scalars().first()
        if not spanning_hist:
            next_hist = (await session.execute(
                select(LeadStageHistory)
                .where(LeadStageHistory.lead_id == lead.id, LeadStageHistory.entered_at > ts)
                .order_by(LeadStageHistory.entered_at.asc())
                .limit(1)
            )).scalars().first()
            if next_hist:
                exited_at = next_hist.entered_at
            elif lead_status in ("won", "lost") and lead_closed_at and lead_closed_at >= ts:
                exited_at = lead_closed_at
            elif lead_status == "gone" and lead_updated_at and lead_updated_at >= ts:
                exited_at = lead_updated_at
            else:
                exited_at = None
            dur = max(0, int((exited_at - ts).total_seconds())) if exited_at is not None else None
            await session.execute(
                insert(LeadStageHistory).values(
                    lead_id=lead.id,
                    stage_id=lead.current_stage_id,
                    entered_at=ts,
                    exited_at=exited_at,
                    duration_seconds=dur,
                    source_event_id=ev_id,
                )
            )

    await session.execute(
        update(ProcessedCrmEvent)
        .where(
            ProcessedCrmEvent.account_id == account_id,
            ProcessedCrmEvent.external_event_id == ev_id,
        )
        .values(result="restored")
    )


async def create_fallback_interval(session: AsyncSession, lead_id: int):
    try:
        async with session.begin_nested():
            await _create_fallback_interval_impl(session, lead_id)
    except Exception as e:
        logger.warning(f"Fallback interval skipped for lead {lead_id}: {e}")


async def _create_fallback_interval_impl(session: AsyncSession, lead_id: int):
    lead = (await session.execute(select(Lead).where(Lead.id == lead_id))).scalar_one_or_none()
    if not lead or not lead.current_stage_id:
        return

    hist = (await session.execute(
        select(LeadStageHistory).where(LeadStageHistory.lead_id == lead_id)
    )).scalars().first()
    if hist:
        return

    closed = lead.crm_closed_at
    dur = max(0, int((closed - lead.crm_created_at).total_seconds())) if closed else None

    await session.execute(
        insert(LeadStageHistory).values(
            lead_id=lead_id,
            stage_id=lead.current_stage_id,
            entered_at=lead.crm_created_at,
            exited_at=closed,
            duration_seconds=dur,
        )
    )


async def cleanup_old_events(
    session: AsyncSession,
    retention_days: int = 30,
    account_id: Optional[int] = None,
    batch_size: int = 5000,
) -> int:
    """Удаляет старые записи из processed_crm_events батчами для предотвращения блокировок БД."""
    cutoff = datetime.now(timezone.utc) - timedelta(days=retention_days)
    total_deleted = 0

    while True:
        subq = (
            select(ProcessedCrmEvent.id)
            .where(ProcessedCrmEvent.created_at < cutoff)
        )
        if account_id is not None:
            subq = subq.where(ProcessedCrmEvent.account_id == account_id)
        subq = subq.order_by(ProcessedCrmEvent.created_at.asc()).limit(batch_size)

        stmt = delete(ProcessedCrmEvent).where(ProcessedCrmEvent.id.in_(subq))
        res = await session.execute(stmt)
        await session.commit()

        deleted = res.rowcount or 0
        total_deleted += deleted
        if deleted < batch_size:
            break

    if total_deleted > 0:
        logger.info(f"Cleaned up {total_deleted} old processed CRM events in batches (retention={retention_days}d)")

    # Prune completed webhook events (processed/ignored/failed) using sargable predicates
    webhook_deleted = 0
    while True:
        wh_subq = (
            select(CrmWebhookEvent.id)
            .where(
                CrmWebhookEvent.status.in_(("processed", "ignored", "failed")),
                or_(
                    CrmWebhookEvent.processed_at < cutoff,
                    and_(CrmWebhookEvent.processed_at.is_(None), CrmWebhookEvent.created_at < cutoff),
                ),
            )
        )
        if account_id is not None:
            wh_subq = wh_subq.where(CrmWebhookEvent.account_id == account_id)
        wh_subq = wh_subq.order_by(CrmWebhookEvent.id.asc()).limit(batch_size)

        res = await session.execute(delete(CrmWebhookEvent).where(CrmWebhookEvent.id.in_(wh_subq)))
        await session.commit()
        deleted = res.rowcount or 0
        webhook_deleted += deleted
        if deleted < batch_size:
            break

    if webhook_deleted > 0:
        logger.info(f"Cleaned up {webhook_deleted} old crm_webhook_events rows (retention={retention_days}d)")

    # Prune completed outbox rows (sent/failed) using sargable predicates.
    # Note: 'ambiguous' rows are intentionally retained for manual review.
    pending_pin_link = (
        select(CallPin.id)
        .where(
            CallPin.outbox_id == CrmOutbox.id,
            CallPin.external_note_id.is_(None),
            CrmOutbox.external_result_id.is_not(None),
        )
        .exists()
    )
    outbox_deleted = 0
    while True:
        ob_subq = (
            select(CrmOutbox.id)
            .where(
                CrmOutbox.status.in_(("sent", "failed")),
                ~pending_pin_link,
                or_(
                    CrmOutbox.updated_at < cutoff,
                    and_(CrmOutbox.updated_at.is_(None), CrmOutbox.created_at < cutoff),
                ),
            )
        )
        if account_id is not None:
            ob_subq = ob_subq.where(CrmOutbox.account_id == account_id)
        ob_subq = ob_subq.order_by(CrmOutbox.id.asc()).limit(batch_size)

        res = await session.execute(delete(CrmOutbox).where(CrmOutbox.id.in_(ob_subq)))
        await session.commit()
        deleted = res.rowcount or 0
        outbox_deleted += deleted
        if deleted < batch_size:
            break

    if outbox_deleted > 0:
        logger.info(f"Cleaned up {outbox_deleted} old crm_outbox rows (retention={retention_days}d)")

    return total_deleted

