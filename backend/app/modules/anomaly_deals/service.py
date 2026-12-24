import asyncio
import json
import logging
import os
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone, timedelta
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, and_, or_, desc, update, case, exists, text
from sqlalchemy.dialects.postgresql import insert

from app.config import settings
from app.core.database import AsyncSessionLocal
from app.models import (
    Account, Lead, Pipeline, Stage, AmoUser, Tag, LeadTag,
    LeadStageHistory, LeadStageSkip, QcCallEvaluation, DealAnomalyAudit, LeadTask,
    QcSettings, CallSyncState
)
from app.core.security import decrypt_token
from app.modules.anomaly_deals.schemas import (
    AnomalyStatsDto, AnomalyManagerStatDto, AnomalyDealListItemDto, AnomalyDealListResponseDto,
    DealForensicDetailDto, TimelineStageDto, CallEvaluationSummaryDto, LeadTaskSummaryDto
)
from app.modules.anomaly_deals.engine import (
    calculate_stage_benchmarks, audit_lead_math, generate_ai_forensic_verdict
)
from app.modules.transcription.service import fetch_transcript_meta_by_call_ids

logger = logging.getLogger("AnomalyService")

ANOMALY_QC_WAIT_MAX_HOURS = max(1, int(os.getenv("ANOMALY_QC_WAIT_MAX_HOURS", "6")))


def parse_date_param(d_str: Optional[str], is_end: bool = False) -> Optional[datetime]:
    if not d_str:
        return None
    d_clean = d_str.strip()
    if not d_clean:
        return None
    try:
        if "T" in d_clean:
            dt = datetime.fromisoformat(d_clean.replace("Z", "+00:00"))
        else:
            time_part = "23:59:59+00:00" if is_end else "00:00:00+00:00"
            dt = datetime.fromisoformat(f"{d_clean}T{time_part}")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def parse_ids_list(ids_str: Optional[str]) -> List[int]:
    if not ids_str:
        return []
    res = []
    for x in ids_str.split(","):
        x = x.strip()
        if x.isdigit():
            res.append(int(x))
    return res


async def get_anomaly_stats(
    session: AsyncSession,
    account_id: int,
    pipeline_id: Optional[int] = None,
    managers: Optional[str] = None,
    manager_id: Optional[int] = None,
    tags: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> AnomalyStatsDto:
    """Возвращает сводные KPI потерь и сливов для РОПа с учетом фильтров."""
    m_ids = parse_ids_list(managers)
    if not m_ids and manager_id:
        m_ids = [manager_id]
    t_ids = parse_ids_list(tags)
    d_from = parse_date_param(date_from, is_end=False)
    d_to = parse_date_param(date_to, is_end=True)

    lead_filters = [Lead.account_id == account_id, Lead.status == "lost"]
    audit_filters = [DealAnomalyAudit.account_id == account_id]

    if pipeline_id:
        lead_filters.append(Lead.pipeline_id == pipeline_id)
        audit_filters.append(DealAnomalyAudit.pipeline_id == pipeline_id)

    if m_ids:
        lead_filters.append(Lead.responsible_user_id.in_(m_ids))
        audit_filters.append(DealAnomalyAudit.responsible_user_id.in_(m_ids))

    if t_ids:
        tag_subq = select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))
        lead_filters.append(Lead.id.in_(tag_subq))
        audit_filters.append(DealAnomalyAudit.lead_id.in_(tag_subq))

    if d_from:
        lead_filters.append(func.coalesce(Lead.crm_closed_at, Lead.crm_created_at) >= d_from)
        audit_filters.append(func.coalesce(Lead.crm_closed_at, DealAnomalyAudit.created_at) >= d_from)
    if d_to:
        lead_filters.append(func.coalesce(Lead.crm_closed_at, Lead.crm_created_at) <= d_to)
        audit_filters.append(func.coalesce(Lead.crm_closed_at, DealAnomalyAudit.created_at) <= d_to)

    # 1. Общее количество закрытых в отказ сделок
    lost_count_stmt = select(func.count(Lead.id)).where(and_(*lead_filters))
    total_lost = (await session.execute(lost_count_stmt)).scalar() or 0

    # 2. Количество проаудированных
    audits_count_stmt = (
        select(func.count(DealAnomalyAudit.id))
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(and_(*audit_filters))
    )
    total_audited = (await session.execute(audits_count_stmt)).scalar() or 0

    # 3. Критические сливы
    crit_stmt = (
        select(
            func.count(DealAnomalyAudit.id),
            func.coalesce(func.sum(Lead.price), 0)
        )
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(
            and_(
                *audit_filters,
                DealAnomalyAudit.anomaly_level == "critical"
            )
        )
    )
    crit_res = (await session.execute(crit_stmt)).one_or_none()
    crit_count = crit_res[0] if crit_res else 0
    crit_budget = float(crit_res[1]) if crit_res else 0.0

    crit_pct = round((crit_count / total_audited * 100), 1) if total_audited > 0 else 0.0

    # Честные счетчики обоснованных отказов (fair) и нарушений (warning)
    levels_stmt = (
        select(
            func.count(case((DealAnomalyAudit.anomaly_level == "fair", 1))).label("fair_cnt"),
            func.count(case((DealAnomalyAudit.anomaly_level == "warning", 1))).label("warn_cnt"),
        )
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(and_(*audit_filters))
    )
    levels_res = (await session.execute(levels_stmt)).one_or_none()
    fair_count = levels_res[0] if levels_res else 0
    warning_count = levels_res[1] if levels_res else 0

    # 4. Топ заявленных причин (отмазки менеджеров)
    stated_reasons_stmt = (
        select(
            func.coalesce(DealAnomalyAudit.stated_loss_reason, "Не указана").label("reason"),
            func.count(DealAnomalyAudit.id).label("cnt"),
            func.coalesce(func.sum(Lead.price), 0).label("budget")
        )
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(and_(*audit_filters))
        .group_by("reason")
        .order_by(desc("cnt"))
        .limit(5)
    )
    stated_rows = (await session.execute(stated_reasons_stmt)).all()
    top_stated = [
        {"reason": r[0], "count": r[1], "budget": float(r[2])}
        for r in stated_rows
    ]

    # 5. Топ реальных причин (выявленных ИИ/алгоритмом)
    real_reasons_stmt = (
        select(
            func.coalesce(DealAnomalyAudit.real_loss_reason, "Не определена").label("reason"),
            func.count(DealAnomalyAudit.id).label("cnt"),
            func.coalesce(func.sum(Lead.price), 0).label("budget")
        )
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(
            and_(
                *audit_filters,
                DealAnomalyAudit.anomaly_level.in_(["critical", "warning"])
            )
        )
        .group_by("reason")
        .order_by(desc("cnt"))
        .limit(5)
    )
    real_rows = (await session.execute(real_reasons_stmt)).all()
    top_real = [
        {"reason": r[0], "count": r[1], "budget": float(r[2])}
        for r in real_rows
    ]

    # 6. Топ менеджеров по слитому бюджету
    managers_stmt = (
        select(
            AmoUser.name,
            func.count(DealAnomalyAudit.id).label("crit_count"),
            func.coalesce(func.sum(Lead.price), 0).label("lost_budget")
        )
        .join(DealAnomalyAudit, DealAnomalyAudit.responsible_user_id == AmoUser.id)
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(
            and_(
                *audit_filters,
                DealAnomalyAudit.anomaly_level == "critical"
            )
        )
        .group_by(AmoUser.id, AmoUser.name)
        .order_by(desc("lost_budget"))
        .limit(5)
    )
    mgr_rows = (await session.execute(managers_stmt)).all()
    top_managers = [
        {"name": r[0], "criticalCount": r[1], "lostBudget": float(r[2])}
        for r in mgr_rows
    ]

    # 7. Детальная статистика по каждому менеджеру (для карточек в стиле Контроля Качества)
    lost_by_mgr_stmt = (
        select(Lead.responsible_user_id, func.count(Lead.id))
        .where(and_(*lead_filters))
        .group_by(Lead.responsible_user_id)
    )
    lost_by_mgr = dict((await session.execute(lost_by_mgr_stmt)).all())

    top_factors_stmt = (
        select(
            DealAnomalyAudit.responsible_user_id,
            func.coalesce(DealAnomalyAudit.real_loss_reason, "Нарушение регламента").label("reason"),
            func.count(DealAnomalyAudit.id).label("cnt")
        )
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(
            and_(
                *audit_filters,
                DealAnomalyAudit.anomaly_level.in_(["critical", "warning"])
            )
        )
        .group_by(DealAnomalyAudit.responsible_user_id, "reason")
        .order_by(DealAnomalyAudit.responsible_user_id, desc("cnt"))
    )
    factor_rows = (await session.execute(top_factors_stmt)).all()
    top_factor_by_mgr: Dict[Optional[int], str] = {}
    for r in factor_rows:
        if r.responsible_user_id not in top_factor_by_mgr:
            top_factor_by_mgr[r.responsible_user_id] = r.reason

    mgr_stats_stmt = (
        select(
            DealAnomalyAudit.responsible_user_id,
            func.coalesce(AmoUser.name, "Не назначен").label("manager_name"),
            func.count(DealAnomalyAudit.id).label("audited_count"),
            func.count(case((DealAnomalyAudit.anomaly_level == "critical", 1))).label("crit_count"),
            func.count(case((DealAnomalyAudit.anomaly_level == "warning", 1))).label("warn_count"),
            func.count(case((DealAnomalyAudit.anomaly_level == "fair", 1))).label("fair_count"),
            func.coalesce(func.sum(case((DealAnomalyAudit.anomaly_level == "critical", Lead.price), else_=0)), 0).label("lost_budget"),
            func.coalesce(func.avg(DealAnomalyAudit.anomaly_score), 0).label("avg_score")
        )
        .select_from(DealAnomalyAudit)
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .outerjoin(AmoUser, DealAnomalyAudit.responsible_user_id == AmoUser.id)
        .where(and_(*audit_filters))
        .group_by(DealAnomalyAudit.responsible_user_id, AmoUser.name)
        .order_by(desc("lost_budget"), desc("crit_count"))
    )
    mgr_stats_res = await session.execute(mgr_stats_stmt)
    managers_stats = []
    for row in mgr_stats_res.all():
        audited = row.audited_count or 0
        crit = row.crit_count or 0
        fair = row.fair_count or 0
        warn = row.warn_count or 0
        comp_pct = round((fair / audited * 100), 1) if audited > 0 else 0.0

        top_f = top_factor_by_mgr.get(
            row.responsible_user_id,
            "Обоснованный отказ" if fair > 0 else "—"
        )

        managers_stats.append(AnomalyManagerStatDto(
            managerId=row.responsible_user_id,
            managerName=row.manager_name or "Не назначен",
            totalLost=lost_by_mgr.get(row.responsible_user_id, audited),
            auditedCount=audited,
            criticalCount=crit,
            warningCount=warn,
            fairCount=fair,
            lostBudget=float(row.lost_budget or 0),
            avgScore=round(float(row.avg_score or 0), 1),
            compliancePercent=comp_pct,
            topFactor=top_f
        ))

    return AnomalyStatsDto(
        totalLostLeads=total_lost,
        totalAudited=total_audited,
        criticalSlippedLeads=crit_count,
        criticalLostBudget=crit_budget,
        criticalPercent=crit_pct,
        fairCount=fair_count,
        warningCount=warning_count,
        topStatedReasons=top_stated,
        topRealReasons=top_real,
        topSlipManagers=top_managers,
        managersStats=managers_stats,
    )


async def get_anomaly_deals_list(
    session: AsyncSession,
    account_id: int,
    pipeline_id: Optional[int] = None,
    responsible_user_id: Optional[int] = None,
    managers: Optional[str] = None,
    tags: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    anomaly_level: Optional[str] = None,
    manager_fault: Optional[str] = None,
    is_reviewed: Optional[bool] = None,
    min_price: Optional[float] = None,
    search: Optional[str] = None,
    sort_by: Optional[str] = "newest",
    page: int = 1,
    page_size: int = 20,
) -> AnomalyDealListResponseDto:
    """Пагинированный список аномальных сделок с фильтрацией и поиском."""
    filters = [DealAnomalyAudit.account_id == account_id]

    if pipeline_id:
        filters.append(DealAnomalyAudit.pipeline_id == pipeline_id)

    m_ids = parse_ids_list(managers)
    if not m_ids and responsible_user_id:
        m_ids = [responsible_user_id]
    if m_ids:
        filters.append(DealAnomalyAudit.responsible_user_id.in_(m_ids))

    t_ids = parse_ids_list(tags)
    if t_ids:
        tag_subq = select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))
        filters.append(Lead.id.in_(tag_subq))

    d_from = parse_date_param(date_from, is_end=False)
    if d_from:
        filters.append(func.coalesce(Lead.crm_closed_at, DealAnomalyAudit.created_at) >= d_from)

    d_to = parse_date_param(date_to, is_end=True)
    if d_to:
        filters.append(func.coalesce(Lead.crm_closed_at, DealAnomalyAudit.created_at) <= d_to)

    if anomaly_level:
        filters.append(DealAnomalyAudit.anomaly_level == anomaly_level)
    if manager_fault:
        filters.append(DealAnomalyAudit.manager_fault == manager_fault)
    if is_reviewed is not None:
        filters.append(DealAnomalyAudit.is_reviewed == is_reviewed)
    if min_price:
        filters.append(Lead.price >= min_price)
    if search and search.strip():
        q = search.strip()
        search_terms = [
            Lead.name.ilike(f"%{q}%"),
            Lead.external_id.ilike(f"%{q}%"),
            AmoUser.name.ilike(f"%{q}%"),
            DealAnomalyAudit.stated_loss_reason.ilike(f"%{q}%"),
            DealAnomalyAudit.real_loss_reason.ilike(f"%{q}%"),
        ]
        if q.isdigit():
            search_terms.append(DealAnomalyAudit.lead_id == int(q))
        filters.append(or_(*search_terms))

    # Общее число
    count_stmt = (
        select(func.count(DealAnomalyAudit.id))
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .outerjoin(AmoUser, DealAnomalyAudit.responsible_user_id == AmoUser.id)
        .where(and_(*filters))
    )
    total = (await session.execute(count_stmt)).scalar() or 0

    # Данные
    offset = (page - 1) * page_size
    stmt = (
        select(
            DealAnomalyAudit,
            Lead.name.label("lead_name"),
            Lead.external_id.label("lead_external_id"),
            Lead.price.label("lead_price"),
            Lead.crm_closed_at.label("lead_closed_at"),
            Pipeline.name.label("pipeline_name"),
            AmoUser.name.label("manager_name")
        )
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .outerjoin(Pipeline, DealAnomalyAudit.pipeline_id == Pipeline.id)
        .outerjoin(AmoUser, DealAnomalyAudit.responsible_user_id == AmoUser.id)
        .where(and_(*filters))
        .order_by(
            *(
                [desc(DealAnomalyAudit.anomaly_score), desc(Lead.price), desc(DealAnomalyAudit.id)]
                if sort_by == "score"
                else (
                    [desc(Lead.price), desc(DealAnomalyAudit.anomaly_score), desc(DealAnomalyAudit.id)]
                    if sort_by == "price"
                    else [
                        desc(func.coalesce(DealAnomalyAudit.updated_at, DealAnomalyAudit.created_at)),
                        desc(DealAnomalyAudit.id)
                    ]
                )
            )
        )
        .offset(offset)
        .limit(page_size)
    )

    rows = (await session.execute(stmt)).all()
    items = []

    for r in rows:
        audit = r[0]
        lead_name = r[1] or f"Сделка #{audit.lead_id}"
        ext_id = r[2] or str(audit.lead_id)
        price = float(r[3] or 0)
        closed_at = r[4].isoformat() if r[4] else None
        p_name = r[5]
        mgr_name = r[6]

        breakdown = audit.score_breakdown or {}
        key_factor = breakdown.get("key_factor") or audit.real_loss_reason or "Требует проверки РОПа"
        audited_dt = audit.updated_at or audit.created_at

        items.append(
            AnomalyDealListItemDto(
                id=audit.id,
                leadId=audit.lead_id,
                leadExternalId=ext_id,
                leadName=lead_name,
                price=price,
                pipelineId=audit.pipeline_id,
                pipelineName=p_name,
                responsibleUserId=audit.responsible_user_id,
                responsibleUserName=mgr_name,
                closedAt=closed_at,
                statedLossReason=audit.stated_loss_reason,
                realLossReason=audit.real_loss_reason,
                anomalyScore=audit.anomaly_score,
                anomalyLevel=audit.anomaly_level,
                managerFault=audit.manager_fault,
                keyFactor=key_factor,
                hasAiVerdict=bool(audit.ai_verdict),
                isReviewed=audit.is_reviewed,
                auditedAt=audited_dt.isoformat() if audited_dt else None,
            )
        )

    total_pages = max(1, (total + page_size - 1) // page_size)

    return AnomalyDealListResponseDto(
        items=items,
        total=total,
        page=page,
        pageSize=page_size,
        totalPages=total_pages,
    )


async def reanalyze_single_deal(
    session: AsyncSession,
    account_id: int,
    lead_id: int,
) -> Optional[DealForensicDetailDto]:
    """Принудительный пересчет аудита для конкретной сделки."""
    lead_stmt = select(Lead).where(Lead.account_id == account_id, Lead.id == lead_id)
    lead_obj = (await session.execute(lead_stmt)).scalar_one_or_none()
    if not lead_obj:
        return None
    acc_stmt = select(Account).where(Account.id == account_id)
    acc_obj = (await session.execute(acc_stmt)).scalar_one_or_none()
    api_k = decrypt_token(acc_obj.ai_encrypted_token) if acc_obj and acc_obj.ai_encrypted_token else None
    await run_single_deal_audit(
        session=session,
        account_id=account_id,
        lead=lead_obj,
        api_key=api_k,
        model_name=(acc_obj.anomaly_settings or {}).get("ai_model") or acc_obj.ai_model if acc_obj else "gemini-3.5-flash",
        company_context=acc_obj.ai_company_context if acc_obj else None,
        anomaly_settings=acc_obj.anomaly_settings if acc_obj else None,
        force_ai=True,
    )
    return await get_deal_forensic_detail(session, account_id, lead_id)


async def get_deal_forensic_detail(
    session: AsyncSession,
    account_id: int,
    lead_id: int,
) -> Optional[DealForensicDetailDto]:
    """Возвращает полное досье расследования по конкретной сделке."""
    # Проверяем наличие аудита
    stmt = (
        select(
            DealAnomalyAudit,
            Lead,
            Pipeline.name.label("pipeline_name"),
            AmoUser.name.label("manager_name")
        )
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .outerjoin(Pipeline, DealAnomalyAudit.pipeline_id == Pipeline.id)
        .outerjoin(AmoUser, DealAnomalyAudit.responsible_user_id == AmoUser.id)
        .where(
            DealAnomalyAudit.account_id == account_id,
            DealAnomalyAudit.lead_id == lead_id
        )
    )
    row = (await session.execute(stmt)).first()

    # Если сделка еще не аудировалась — аудируем ее на лету с глубоким вердиктом ИИ!
    if not row:
        lead_stmt = select(Lead).where(Lead.account_id == account_id, Lead.id == lead_id)
        lead_obj = (await session.execute(lead_stmt)).scalar_one_or_none()
        if not lead_obj:
            return None
        acc_stmt = select(Account).where(Account.id == account_id)
        acc_obj = (await session.execute(acc_stmt)).scalar_one_or_none()
        api_k = decrypt_token(acc_obj.ai_encrypted_token) if acc_obj and acc_obj.ai_encrypted_token else None
        await run_single_deal_audit(
            session=session,
            account_id=account_id,
            lead=lead_obj,
            api_key=api_k,
            model_name=(acc_obj.anomaly_settings or {}).get("ai_model") or acc_obj.ai_model if acc_obj else "gemini-3.5-flash",
            company_context=acc_obj.ai_company_context if acc_obj else None,
            anomaly_settings=acc_obj.anomaly_settings if acc_obj else None,
            force_ai=True,
        )
        row = (await session.execute(stmt)).first()
        if not row:
            return None

    audit, lead, pipeline_name, manager_name = row[0], row[1], row[2], row[3]

    # Загружаем этапы и историю
    sh_stmt = (
        select(LeadStageHistory, Stage.name, Stage.sort_order)
        .join(Stage, LeadStageHistory.stage_id == Stage.id)
        .where(LeadStageHistory.lead_id == lead_id)
        .order_by(LeadStageHistory.entered_at.asc())
    )
    sh_rows = (await session.execute(sh_stmt)).all()

    # Загружаем бенчмарки этапов воронки
    benchmarks = await get_pipeline_stage_benchmarks(session, account_id, lead.pipeline_id)

    stages_timeline = []
    for sh, s_name, s_order in sh_rows:
        dur_hrs = round((sh.duration_seconds or 0) / 3600.0, 1)
        bench_hrs = benchmarks.get(sh.stage_id, 24.0)
        is_stag = dur_hrs > 2 * bench_hrs and dur_hrs >= 24
        stages_timeline.append(
            TimelineStageDto(
                stageId=sh.stage_id,
                stageName=s_name,
                sortOrder=s_order or 0,
                durationHours=dur_hrs,
                benchmarkHours=bench_hrs,
                isStagnant=is_stag,
                isSkipped=False,
                enteredAt=sh.entered_at.isoformat() if sh.entered_at else "",
                exitedAt=sh.exited_at.isoformat() if sh.exited_at else None,
            )
        )

    # Загружаем звонки из Quality Control (только из локальной БД)
    calls_stmt = (
        select(QcCallEvaluation)
        .where(QcCallEvaluation.account_id == account_id, QcCallEvaluation.lead_id == lead_id)
        .order_by(QcCallEvaluation.call_date.asc())
    )
    calls_rows = (await session.execute(calls_stmt)).scalars().all()
    tr_meta_map = await fetch_transcript_meta_by_call_ids(
        session, [(c.id, c.account_id, c.external_call_id) for c in calls_rows]
    )

    calls_summary = [
        CallEvaluationSummaryDto(
            id=c.id,
            externalCallId=c.external_call_id,
            callDate=c.call_date.isoformat(),
            durationSeconds=c.duration_seconds,
            qcScore=c.overall_score,
            errorsList=c.errors_list if isinstance(c.errors_list, list) else None,
            bottleneck=c.bottleneck,
            summary=c.summary,
            transcriptId=c.transcript_id or (tr_meta_map.get(c.id) or {}).get("transcriptId"),
            speechMetrics=(tr_meta_map.get(c.id) or {}).get("speechMetrics"),
        )
        for c in calls_rows
    ]

    # Загружаем задачи
    tasks_stmt = (
        select(LeadTask)
        .where(LeadTask.account_id == account_id, LeadTask.lead_id == lead_id)
        .order_by(LeadTask.task_created_at.asc())
    )
    tasks_rows = (await session.execute(tasks_stmt)).scalars().all()
    tasks_summary = [
        LeadTaskSummaryDto(
            id=t.id,
            externalTaskId=t.external_task_id,
            text=t.text,
            isCompleted=t.is_completed,
            taskCreatedAt=t.task_created_at.isoformat() if t.task_created_at else "",
            completeTill=t.complete_till.isoformat() if t.complete_till else None,
            taskClosedAt=t.task_closed_at.isoformat() if t.task_closed_at else None,
        )
        for t in tasks_rows
    ]

    return DealForensicDetailDto(
        auditId=audit.id,
        leadId=lead.id,
        leadExternalId=lead.external_id,
        leadName=lead.name or f"Сделка #{lead.id}",
        price=float(lead.price or 0),
        pipelineId=lead.pipeline_id,
        pipelineName=pipeline_name,
        responsibleUserId=lead.responsible_user_id,
        responsibleUserName=manager_name,
        crmCreatedAt=lead.crm_created_at.isoformat() if lead.crm_created_at else "",
        crmClosedAt=lead.crm_closed_at.isoformat() if lead.crm_closed_at else None,
        statedLossReason=audit.stated_loss_reason,
        realLossReason=audit.real_loss_reason,
        anomalyScore=audit.anomaly_score,
        anomalyLevel=audit.anomaly_level,
        managerFault=audit.manager_fault,
        pivotPoint=audit.pivot_point,
        forensicSummary=audit.forensic_summary,
        ropRecommendation=audit.rop_recommendation,
        scoreBreakdown=audit.score_breakdown,
        stagesTimeline=stages_timeline,
        calls=calls_summary,
        tasks=tasks_summary,
        isReviewed=audit.is_reviewed,
        auditedAt=audit.created_at.isoformat() if audit.created_at else None,
    )


async def get_pipeline_stage_benchmarks(
    session: AsyncSession,
    account_id: int,
    pipeline_id: Optional[int]
) -> Dict[int, float]:
    """Возвращает медианное время прохождения этапов для успешных сделок."""
    if not pipeline_id:
        return {}

    won_history_stmt = (
        select(LeadStageHistory)
        .join(Lead, LeadStageHistory.lead_id == Lead.id)
        .where(
            Lead.account_id == account_id,
            Lead.pipeline_id == pipeline_id,
            Lead.status == "won"
        )
    )
    won_hist = (await session.execute(won_history_stmt)).scalars().all()
    return calculate_stage_benchmarks(won_hist)


def extract_loss_reason(lead: Lead, loss_field_id: Optional[str | int] = None) -> Optional[str]:
    """Извлекает причину отказа из настроенного кастомного поля amoCRM или системного поля."""
    # 1. Сначала проверяем настроенное кастомное поле (по external_id)
    if loss_field_id and lead.custom_fields and isinstance(lead.custom_fields, list):
        target_id_str = str(loss_field_id).strip()
        for cf in lead.custom_fields:
            if isinstance(cf, dict) and str(cf.get("id")) == target_id_str:
                vals = cf.get("values")
                if vals and isinstance(vals, list) and len(vals) > 0:
                    v = vals[0]
                    if isinstance(v, dict):
                        val_str = str(v.get("value") or v.get("name") or "").strip()
                    else:
                        val_str = str(v).strip()
                    if val_str:
                        return val_str

    # 2. Если значение не найдено, пробуем автопоиск по названию поля (rad, sabab, отказ, причина)
    if lead.custom_fields and isinstance(lead.custom_fields, list):
        for cf in lead.custom_fields:
            if isinstance(cf, dict):
                cname = (cf.get("name") or "").lower()
                if any(k in cname for k in ["rad", "sabab", "отказ", "причин"]):
                    vals = cf.get("values")
                    if vals and isinstance(vals, list) and len(vals) > 0:
                        v = vals[0]
                        val_str = str(v.get("value") or v.get("name") or "") if isinstance(v, dict) else str(v)
                        if val_str.strip():
                            return val_str.strip()

    # 3. Резервный вариант — стандартное поле amoCRM loss_reason_name
    if lead.loss_reason_name and lead.loss_reason_name.strip():
        return lead.loss_reason_name.strip()

    return None


def is_reason_ignored(stated_reason: Optional[str], ignored_reasons: Optional[List[str]]) -> bool:
    """Проверяет, входит ли указанная причина отказа в список исключенных (дубли, тесты, нецелевые)."""
    if not stated_reason or not ignored_reasons:
        return False
    norm_stated = stated_reason.strip().lower()
    for ign in ignored_reasons:
        if ign and ign.strip().lower() == norm_stated:
            return True
    return False


async def run_single_deal_audit(
    session: AsyncSession,
    account_id: int,
    lead: Lead,
    benchmarks: Optional[Dict[int, float]] = None,
    api_key: Optional[str] = None,
    model_name: Optional[str] = "gemini-3.5-flash",
    company_context: Optional[str] = None,
    anomaly_settings: Optional[Dict[str, Any]] = None,
    force_ai: bool = False,
) -> DealAnomalyAudit:
    """Аудирует одну сделку (математический скоринг + вердикт ИИ)."""
    if anomaly_settings is None:
        acc_stmt = select(Account.anomaly_settings).where(Account.id == account_id)
        anomaly_settings = (await session.execute(acc_stmt)).scalar_one_or_none() or {}

    loss_field_id = anomaly_settings.get("loss_reason_field_id")
    ignored_reasons = anomaly_settings.get("ignored_reasons", [])

    stated_reason = extract_loss_reason(lead, loss_field_id)

    # Защита от дублей и технических отказов:
    # Если причина отказа входит в черный список (Dubl, sifatsiz, xodim и т.д.) —
    # мгновенно признаем сделку штатной (0 баллов), не штрафуем менеджера и не тратим токены ИИ!
    if is_reason_ignored(stated_reason, ignored_reasons):
        final_score = 0
        final_level = "fair"
        manager_guilt = "none"
        real_reason = f"Технический отказ ({stated_reason})"
        pivot = "Технический отказ / Нецелевой лид"
        summary = (
            f"Сделка закрыта с причиной отказа «{stated_reason}». "
            f"Данная причина исключена в настройках аккаунта как технический отказ/дубль. "
            f"Нарушений регламента со стороны менеджера нет."
        )
        rop_rec = "Действий РОПа не требуется. Технический отказ / дубль."
        breakdown = {
            "technical_ignored": True,
            "stated_reason": stated_reason,
            "anomaly_score": 0,
            "time_penalty": 0,
            "calls_penalty": 0,
            "skips_penalty": 0,
            "tasks_penalty": 0,
            "neglect_penalty": 0,
            "speed_penalty": 0,
        }
        verdict = {
            "real_loss_reason": real_reason,
            "manager_guilt": "none",
            "pivot_point": pivot,
            "forensic_summary": summary,
            "rop_recommendation": rop_rec,
            "score_adjustment": 0,
            "technical_ignored": True,
        }

        stmt = insert(DealAnomalyAudit).values(
            account_id=account_id,
            lead_id=lead.id,
            pipeline_id=lead.pipeline_id,
            responsible_user_id=lead.responsible_user_id,
            anomaly_score=final_score,
            anomaly_level=final_level,
            manager_fault=manager_guilt,
            stated_loss_reason=stated_reason,
            real_loss_reason=real_reason,
            pivot_point=pivot,
            forensic_summary=summary,
            rop_recommendation=rop_rec,
            score_breakdown=breakdown,
            ai_verdict=verdict,
            is_reviewed=False,
            updated_at=datetime.now(timezone.utc),
        ).on_conflict_do_update(
            index_elements=["lead_id"],
            set_={
                "anomaly_score": final_score,
                "anomaly_level": final_level,
                "manager_fault": manager_guilt,
                "stated_loss_reason": stated_reason,
                "real_loss_reason": real_reason,
                "pivot_point": pivot,
                "forensic_summary": summary,
                "rop_recommendation": rop_rec,
                "score_breakdown": breakdown,
                "ai_verdict": verdict,
                "updated_at": datetime.now(timezone.utc),
            }
        ).returning(DealAnomalyAudit)

        res = await session.execute(stmt)
        await session.commit()
        return res.scalar_one()

    if benchmarks is None:
        benchmarks = await get_pipeline_stage_benchmarks(session, account_id, lead.pipeline_id)

    # Загружаем этапы
    sh_stmt = select(LeadStageHistory).where(LeadStageHistory.lead_id == lead.id).order_by(LeadStageHistory.entered_at.asc())
    stage_history = (await session.execute(sh_stmt)).scalars().all()

    # Загружаем названия этапов и их порядок
    stages_stmt = select(Stage.id, Stage.name, Stage.sort_order).where(Stage.pipeline_id == lead.pipeline_id) if lead.pipeline_id else None
    stage_names = {}
    stage_sorts = {}
    if stages_stmt is not None:
        for s_id, s_name, s_sort in (await session.execute(stages_stmt)).all():
            stage_names[s_id] = s_name
            stage_sorts[s_id] = s_sort if s_sort is not None else 0

    # Загружаем пропуски из БД или вычисляем динамически из истории переходов этапов
    skips_stmt = select(LeadStageSkip).where(LeadStageSkip.lead_id == lead.id)
    skips = list((await session.execute(skips_stmt)).scalars().all())
    if not skips and len(stage_history) > 1 and stage_sorts:
        for i in range(len(stage_history) - 1):
            p_id = stage_history[i].stage_id
            c_id = stage_history[i + 1].stage_id
            if p_id in stage_sorts and c_id in stage_sorts:
                diff = stage_sorts[c_id] - stage_sorts[p_id]
                if abs(diff) > 1:
                    lo, hi = min(stage_sorts[p_id], stage_sorts[c_id]), max(stage_sorts[p_id], stage_sorts[c_id])
                    for sid, ssort in stage_sorts.items():
                        if lo < ssort < hi:
                            skips.append({
                                "from_stage_id": p_id,
                                "to_stage_id": c_id,
                                "skipped_stage_id": sid,
                                "direction": "forward" if diff > 0 else "backward",
                            })

    # Загружаем звонки (только из локальной БД)
    calls_stmt = select(QcCallEvaluation).where(QcCallEvaluation.account_id == account_id, QcCallEvaluation.lead_id == lead.id)
    calls = (await session.execute(calls_stmt)).scalars().all()
    tr_meta_map = await fetch_transcript_meta_by_call_ids(
        session, [(c.id, c.account_id, c.external_call_id) for c in calls]
    )
    speech_metrics_map: Dict[int, Dict[str, Any]] = {
        cid: m["speechMetrics"]
        for cid, m in tr_meta_map.items()
        if isinstance(m.get("speechMetrics"), dict)
    }

    # Загружаем задачи по сделке
    tasks_stmt = (
        select(LeadTask)
        .where(LeadTask.account_id == account_id, LeadTask.lead_id == lead.id)
        .order_by(LeadTask.task_created_at.asc())
    )
    tasks = (await session.execute(tasks_stmt)).scalars().all()

    # Математический аудит с правилом усилий и дисциплиной задач
    audit_math = audit_lead_math(
        lead=lead,
        stage_history=stage_history,
        skips=skips,
        calls=calls,
        stage_benchmarks=benchmarks,
        stage_names=stage_names,
        tasks=tasks,
        speech_metrics_map=speech_metrics_map,
    )

    # AI-аудит через Gemini:
    # К ИИ отправляем сделки с реальными нарушениями (anomaly_score >= 40) или по принудительному пересчету РОПа (force_ai).
    # Сделки с легкими нарушениями или чистые (< 40) оформляются фактологически без траты токенов и лимитов API.
    effective_api_key = api_key if (audit_math["anomaly_score"] >= 40 or force_ai) else None

    def _compact_sm(sm: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not isinstance(sm, dict):
            return None
        out_sm: Dict[str, Any] = {
            "silenceRatio": sm.get("silenceRatio"),
            "pauseCount": sm.get("pauseCount"),
            "maxPauseSec": sm.get("maxPauseSec"),
        }
        if not sm.get("diarizationSkipped"):
            out_sm["talkRatioManager"] = sm.get("talkRatioManager")
            out_sm["talkRatioClient"] = sm.get("talkRatioClient")
            out_sm["overlapCount"] = sm.get("overlapCount")
        return {k: v for k, v in out_sm.items() if v is not None} or None

    # Извлекаем содержательные инсайты из Контроля Качества (QC) и речевых метрик
    qc_insights = []
    for c in calls:
        compact_sm = _compact_sm(speech_metrics_map.get(c.id))
        if c.summary or c.bottleneck or c.errors_list:
            item: Dict[str, Any] = {
                "date": c.call_date.strftime("%Y-%m-%d %H:%M") if c.call_date else "",
                "duration_sec": c.duration_seconds,
            }
            if c.summary:
                item["summary"] = c.summary
            if c.bottleneck:
                item["bottleneck"] = c.bottleneck
            if c.errors_list:
                item["errors"] = c.errors_list
            if compact_sm:
                item["speech_metrics"] = compact_sm
            qc_insights.append(item)
        elif c.duration_seconds and c.duration_seconds >= 30:
            item = {
                "date": c.call_date.strftime("%Y-%m-%d %H:%M") if c.call_date else "",
                "duration_sec": c.duration_seconds,
                "status": "Разговор состоялся, но не анализировался нейросетью в КК",
            }
            if compact_sm:
                item["speech_metrics"] = compact_sm
            qc_insights.append(item)
        if len(qc_insights) >= 5:
            break

    custom_system_prompt = (anomaly_settings or {}).get("system_prompt")

    verdict = await generate_ai_forensic_verdict(
        stated_reason=stated_reason,
        audit_math=audit_math,
        qc_insights=qc_insights,
        api_key=effective_api_key,
        model_name=model_name,
        company_context=company_context,
        custom_system_prompt=custom_system_prompt,
    )

    # Детерминированная математика Python (корректировка балла по степени вины менеджера):
    # Списание или начисление баллов разрешено ТОЛЬКО после реального аудита ИИ!
    # Если вердикт вынесен fallback-эвристикой (ИИ не запускался) — никаких корректировок, остается честный математический скор!
    is_ai = verdict.get("is_ai", False)
    ai_fault = verdict.get("manager_guilt") or audit_math.get("manager_fault", "medium")

    if is_ai and ai_fault == "none":
        # Реальный ИИ детально изучил диалоги и подтвердил, что вины менеджера нет (клиент отказался сам)
        score_adjustment = -25
    elif is_ai and ai_fault == "high":
        # Реальный ИИ подтвердил грубый слив или халатность менеджера
        score_adjustment = 20
    else:
        # Без вердикта ИИ (fallback) или средняя степень — никаких списаний, остается честный математический скор
        score_adjustment = 0

    verdict["score_adjustment"] = score_adjustment
    final_score = max(0, min(100, audit_math["anomaly_score"] + score_adjustment))
    if final_score >= 80:
        final_level = "critical"
    elif final_score >= 50:
        final_level = "warning"
    else:
        final_level = "fair"

    # Сохраняем/обновляем в БД
    stmt = insert(DealAnomalyAudit).values(
        account_id=account_id,
        lead_id=lead.id,
        pipeline_id=lead.pipeline_id,
        responsible_user_id=lead.responsible_user_id,
        anomaly_score=final_score,
        anomaly_level=final_level,
        manager_fault=verdict.get("manager_guilt") or audit_math["manager_fault"],
        stated_loss_reason=stated_reason,
        real_loss_reason=verdict.get("real_loss_reason"),
        pivot_point=verdict.get("pivot_point"),
        forensic_summary=verdict.get("forensic_summary"),
        rop_recommendation=verdict.get("rop_recommendation"),
        score_breakdown=audit_math["breakdown"],
        ai_verdict=verdict,
        is_reviewed=False,
        updated_at=datetime.now(timezone.utc),
    ).on_conflict_do_update(
        index_elements=["lead_id"],
        set_={
            "anomaly_score": final_score,
            "anomaly_level": final_level,
            "manager_fault": verdict.get("manager_guilt") or audit_math["manager_fault"],
            "stated_loss_reason": stated_reason,
            "real_loss_reason": verdict.get("real_loss_reason"),
            "pivot_point": verdict.get("pivot_point"),
            "forensic_summary": verdict.get("forensic_summary"),
            "rop_recommendation": verdict.get("rop_recommendation"),
            "score_breakdown": audit_math["breakdown"],
            "ai_verdict": verdict,
            "updated_at": datetime.now(timezone.utc),
        }
    ).returning(DealAnomalyAudit)

    res = await session.execute(stmt)
    await session.commit()
    return res.scalar_one()


async def run_batch_audit(
    session: AsyncSession,
    account_id: int,
    pipeline_id: Optional[int] = None,
    limit: int = 25,
    force_reanalyze: bool = False,
) -> int:
    """Пакетный запуск аудита по закрытым в отказ сделкам (строго после бэкфила и вне периода 'Стоп')."""
    acc_stmt = select(Account).where(Account.id == account_id)
    acc = (await session.execute(acc_stmt)).scalar_one_or_none()
    if not acc:
        return 0

    # 0. Гейткипер включения модуля:
    anomaly_cfg = dict(acc.anomaly_settings or {})
    if not acc.ai_enabled or not anomaly_cfg.get("is_enabled", False):
        return 0

    # 1. Гейткипер админки: не запускаем, если интеграция выключена или на паузе ("Стоп")
    if acc.status != "connected" or acc.sync_status != "active":
        logger.info(f"Account #{account_id}: Anomaly audit skipped (sync_status={acc.sync_status}, status={acc.status})")
        return 0

    # 2. Гейткипер бэкфила: не трогаем данные, пока идет первичная историческая синхронизация
    if acc.backfill_status not in ("done", "completed"):
        logger.info(f"Account #{account_id}: Anomaly audit skipped because backfill is not completed ({acc.backfill_status})")
        return 0

    # 3. Вотермарка синхронизации звонков (Data Watermark):
    # Модуль берет сделку на аудит только тогда, когда воркер подтвердил выгрузку звонков в БД!
    qc_stmt = select(QcSettings.last_call_synced_at, QcSettings.is_enabled).where(QcSettings.account_id == account_id)
    qc_row = (await session.execute(qc_stmt)).first()
    sync_stmt = select(CallSyncState.last_call_synced_at).where(CallSyncState.account_id == account_id)
    css_last_synced_at = (await session.execute(sync_stmt)).scalar_one_or_none()
    last_call_synced_at = css_last_synced_at if css_last_synced_at is not None else (qc_row[0] if qc_row else None)
    qc_is_enabled = bool(qc_row[1]) if qc_row else False
    if not last_call_synced_at:
        logger.info(f"Account #{account_id}: Anomaly audit waiting for initial calls sync watermark.")
        return 0

    now_utc = datetime.now(timezone.utc)
    anomaly_cfg = dict(acc.anomaly_settings or {})
    cursor_str = anomaly_cfg.get("last_anomaly_audited_at")

    if not cursor_str:
        # Первичная инициализация курсора сразу после бэкфила или после нажатия "Старт" в админке.
        # Фиксируем точку отсчета на текущее время. Старый архив и период "Стоп" полностью отсекаются!
        await session.execute(
            text(
                "UPDATE accounts "
                "SET anomaly_settings = COALESCE(anomaly_settings, '{}'::jsonb) || CAST(:patch AS jsonb) "
                "WHERE id = :account_id"
            ),
            {"patch": json.dumps({"last_anomaly_audited_at": now_utc.isoformat()}), "account_id": account_id},
        )
        await session.commit()
        logger.info(f"Account #{account_id}: Anomaly baseline cursor initialized to {now_utc.isoformat()}. Past archive and stop-period skipped.")
        return 0

    try:
        cursor_dt = datetime.fromisoformat(cursor_str)
        if cursor_dt.tzinfo is None:
            cursor_dt = cursor_dt.replace(tzinfo=timezone.utc)
    except Exception as e:
        logger.warning(f"Account #{account_id}: invalid cursor '{cursor_str}', resetting to now. Error: {e}")
        cursor_dt = now_utc
        await session.execute(
            text(
                "UPDATE accounts "
                "SET anomaly_settings = COALESCE(anomaly_settings, '{}'::jsonb) || CAST(:patch AS jsonb) "
                "WHERE id = :account_id"
            ),
            {"patch": json.dumps({"last_anomaly_audited_at": now_utc.isoformat()}), "account_id": account_id},
        )
        await session.commit()
        return 0

    # Если курсор времени уже догнал вотермарку звонков — новых готовых сделок быть не может, ждем следующего прогона воркера
    if cursor_dt >= last_call_synced_at:
        return 0

    api_key = decrypt_token(acc.ai_encrypted_token) if acc.ai_encrypted_token else None
    model_name = (anomaly_cfg.get("ai_model") if anomaly_cfg else None) or acc.ai_model or "gemini-3.5-flash"
    company_context = acc.ai_company_context

    # 4. Ищем сделки со статусом lost:
    # - Закрытые ПОСЛЕ курсора (строго после нажатия "Старт", отсекаем период "Стоп")
    # - И закрытые ДО вотермарки синхронизации звонков (все звонки на момент закрытия 100% в БД!)
    query = select(Lead).where(
        Lead.account_id == account_id,
        Lead.status == "lost",
        Lead.crm_closed_at >= cursor_dt,
        Lead.crm_closed_at <= last_call_synced_at
    )
    if pipeline_id:
        query = query.where(Lead.pipeline_id == pipeline_id)

    if not force_reanalyze:
        # Исключаем уже проаудированные через NOT EXISTS (использует idx_deal_anomaly_audits_acc_lead)
        already_audited = exists(
            select(1).where(
                DealAnomalyAudit.account_id == account_id,
                DealAnomalyAudit.lead_id == Lead.id,
            )
        )
        query = query.where(~already_audited)

    # Сортируем последовательно от более старых к новым в пределах подтвержденного окна
    query = query.order_by(Lead.crm_closed_at.asc(), Lead.id.asc()).limit(limit)
    leads = (await session.execute(query)).scalars().all()

    if not leads:
        # Все сделки в подтвержденном окне проаудированы — продвигаем курсор ровно до вотермарки звонков
        await session.execute(
            text(
                "UPDATE accounts "
                "SET anomaly_settings = COALESCE(anomaly_settings, '{}'::jsonb) || CAST(:patch AS jsonb) "
                "WHERE id = :account_id"
            ),
            {"patch": json.dumps({"last_anomaly_audited_at": last_call_synced_at.isoformat()}), "account_id": account_id},
        )
        await session.commit()
        return 0

    benchmarks_cache: Dict[int, Dict[int, float]] = {}
    processed_count = 0
    earliest_pending_qc_time: Optional[datetime] = None
    latest_processed_closed_at: Optional[datetime] = None

    for lead in leads:
        # 5. Защита синхронизации с контролем качества (QC Dependency Guard):
        # Если QC включен для аккаунта и у сделки есть звонки в статусах 'raw', 'pending' или 'processing',
        # пропускаем сделку и ждем QC (но не дольше ANOMALY_QC_WAIT_MAX_HOURS часов).
        if qc_is_enabled:
            blocking_qc_stmt = select(
                func.count(QcCallEvaluation.id),
                func.min(func.coalesce(QcCallEvaluation.processing_started_at, QcCallEvaluation.created_at)),
            ).where(
                QcCallEvaluation.account_id == account_id,
                QcCallEvaluation.lead_id == lead.id,
                QcCallEvaluation.status.in_(("pending", "raw", "processing")),
            )
            blocking_qc_count, oldest_blocking_at = (await session.execute(blocking_qc_stmt)).one()
            if blocking_qc_count and blocking_qc_count > 0:
                if oldest_blocking_at is not None and oldest_blocking_at.tzinfo is None:
                    oldest_blocking_at = oldest_blocking_at.replace(tzinfo=timezone.utc)
                wait_cutoff = now_utc - timedelta(hours=ANOMALY_QC_WAIT_MAX_HOURS)
                if oldest_blocking_at is None or oldest_blocking_at >= wait_cutoff:
                    logger.info(
                        f"Lead #{lead.id} has {blocking_qc_count} blocking QC call(s) "
                        f"(raw/pending/processing). Waiting for QC worker before anomaly audit."
                    )
                    if lead.crm_closed_at:
                        if earliest_pending_qc_time is None or lead.crm_closed_at < earliest_pending_qc_time:
                            earliest_pending_qc_time = lead.crm_closed_at
                    continue
                logger.warning(
                    f"Lead #{lead.id} has {blocking_qc_count} QC call(s) stuck since "
                    f"{oldest_blocking_at.isoformat()} (> {ANOMALY_QC_WAIT_MAX_HOURS}h cap). "
                    "Proceeding with anomaly audit using available data."
                )

        p_id = lead.pipeline_id or 0
        if p_id not in benchmarks_cache:
            benchmarks_cache[p_id] = await get_pipeline_stage_benchmarks(session, account_id, lead.pipeline_id)

        await run_single_deal_audit(
            session=session,
            account_id=account_id,
            lead=lead,
            benchmarks=benchmarks_cache[p_id],
            api_key=api_key,
            model_name=model_name,
            company_context=company_context,
            anomaly_settings=acc.anomaly_settings,
            force_ai=False,
        )
        processed_count += 1
        if lead.crm_closed_at:
            if latest_processed_closed_at is None or lead.crm_closed_at > latest_processed_closed_at:
                latest_processed_closed_at = lead.crm_closed_at

    # Продвижение курсора:
    # Если какие-то сделки ждали QC, курсор ставим на время самой ранней ожидающей сделки, чтобы не потерять её.
    # Иначе сдвигаем курсор до времени закрытия последней обработанной сделки (или до last_call_synced_at)
    new_cursor_iso: Optional[str] = None
    if earliest_pending_qc_time:
        new_cursor_iso = earliest_pending_qc_time.isoformat()
    elif latest_processed_closed_at:
        new_cursor_iso = latest_processed_closed_at.isoformat()
    elif processed_count == 0:
        new_cursor_iso = last_call_synced_at.isoformat()

    if new_cursor_iso is not None:
        await session.execute(
            text(
                "UPDATE accounts "
                "SET anomaly_settings = COALESCE(anomaly_settings, '{}'::jsonb) || CAST(:patch AS jsonb) "
                "WHERE id = :account_id"
            ),
            {"patch": json.dumps({"last_anomaly_audited_at": new_cursor_iso}), "account_id": account_id},
        )
        await session.commit()

    return processed_count


async def anomaly_background_worker():
    """Фоновый воркер бэкенда для параллельного аудита аномалий по активным клиентам."""
    concurrency = max(1, settings.ANOMALY_WORKER_CONCURRENCY)
    sem = asyncio.Semaphore(concurrency)
    logger.info(
        f"🚀 Anomaly Deals Background Worker started in Backend "
        f"(concurrency={concurrency}, qc_wait_cap={ANOMALY_QC_WAIT_MAX_HOURS}h)."
    )

    async def _audit_account(acc_id: int) -> None:
        async with sem:
            try:
                async with AsyncSessionLocal() as acc_session:
                    processed = await run_batch_audit(acc_session, acc_id, limit=10)
                    if processed > 0:
                        logger.info(f"Anomaly Worker: Account #{acc_id} audited {processed} deal(s).")
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"Anomaly Worker error for account #{acc_id}: {e}", exc_info=True)

    while True:
        try:
            async with AsyncSessionLocal() as session:
                acc_stmt = select(Account.id).where(
                    Account.status == "connected",
                    Account.sync_status == "active",
                    Account.backfill_status.in_(["done", "completed"]),
                )
                acc_ids = list((await session.execute(acc_stmt)).scalars().all())

            if acc_ids:
                await asyncio.gather(*(_audit_account(aid) for aid in acc_ids))
        except asyncio.CancelledError:
            logger.info("Anomaly Deals Background Worker stopped.")
            break
        except Exception as e:
            logger.error(f"Anomaly Deals Background Worker iteration error: {e}", exc_info=True)

        await asyncio.sleep(30)


async def set_audit_reviewed(
    session: AsyncSession,
    account_id: int,
    lead_id: int,
    is_reviewed: bool = True
) -> bool:
    """Отмечает сделку как разобранную РОПом."""
    stmt = (
        update(DealAnomalyAudit)
        .where(
            DealAnomalyAudit.account_id == account_id,
            DealAnomalyAudit.lead_id == lead_id
        )
        .values(is_reviewed=is_reviewed, updated_at=datetime.now(timezone.utc))
    )
    res = await session.execute(stmt)
    await session.commit()
    return res.rowcount > 0
