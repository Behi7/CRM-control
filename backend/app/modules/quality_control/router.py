from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, delete, func, desc, and_, or_, case
from sqlalchemy.orm import selectinload

from app.core.database import AsyncSessionLocal
from app.core.security import get_current_user
from app.models import (
    Account, Lead, Pipeline, AmoUser, Tag, LeadTag,
    QcSettings, QcRule, QcCallEvaluation
)
from app.modules.quality_control.schemas import (
    QcSettingsDto, UpdateQcSettingsDto,
    QcRuleDto, CreateQcRuleDto, UpdateQcRuleDto,
    CallEvaluationItemDto, CallEvaluationDetailDto,
    QcStatsDto
)

router = APIRouter(prefix="", tags=["Quality Control"])

async def get_db():
    async with AsyncSessionLocal() as session:
        yield session

def check_account_access(user: dict, account_id: int):
    if user.get("role") != "admin" and user.get("accountId") != account_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")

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

# ==========================================
# 1. SETTINGS
# ==========================================

@router.get("/accounts/{account_id}/qc/settings", response_model=QcSettingsDto)
async def get_qc_settings(
    account_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    res = await db.execute(stmt)
    qc = res.scalar_one_or_none()

    if not qc:
        qc = QcSettings(
            account_id=account_id,
            is_enabled=False,
            ai_model="gemini-2.5-flash",
            min_duration_sec=20,
            max_duration_sec=600,
        )
        db.add(qc)
        await db.commit()
        await db.refresh(qc)

    return QcSettingsDto(
        accountId=qc.account_id,
        isEnabled=qc.is_enabled,
        aiModel=qc.ai_model,
        minDurationSec=qc.min_duration_sec,
        maxDurationSec=qc.max_duration_sec,
        systemPrompt=qc.system_prompt,
        disabledPipelineIds=qc.disabled_pipeline_ids or [],
        lastCallSyncedAt=qc.last_call_synced_at,
        activatedAt=qc.activated_at,
    )

@router.patch("/accounts/{account_id}/qc/settings", response_model=QcSettingsDto)
async def update_qc_settings(
    account_id: int,
    dto: UpdateQcSettingsDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    res = await db.execute(stmt)
    qc = res.scalar_one_or_none()

    if not qc:
        qc = QcSettings(account_id=account_id)
        db.add(qc)

    if dto.isEnabled is not None:
        if dto.isEnabled and not qc.is_enabled:
            now_utc = datetime.now(timezone.utc)
            qc.activated_at = now_utc
            # Мгновенно переводим все звонки, накопившиеся во время паузы КК, в статус skipped_qc_disabled
            skip_stmt = (
                update(QcCallEvaluation)
                .where(
                    QcCallEvaluation.account_id == account_id,
                    QcCallEvaluation.status == "pending",
                    QcCallEvaluation.call_date < now_utc
                )
                .values(
                    status="skipped_qc_disabled",
                    skip_reason="Звонок совершен до активации контроля качества"
                )
            )
            await db.execute(skip_stmt)
        qc.is_enabled = dto.isEnabled
    if dto.aiModel is not None:
        qc.ai_model = dto.aiModel.strip()
    if dto.minDurationSec is not None:
        qc.min_duration_sec = max(5, dto.minDurationSec)
    if dto.maxDurationSec is not None:
        qc.max_duration_sec = max(qc.min_duration_sec + 10, dto.maxDurationSec)
    if dto.systemPrompt is not None:
        qc.system_prompt = dto.systemPrompt.strip() if dto.systemPrompt else None
    if dto.disabledPipelineIds is not None:
        qc.disabled_pipeline_ids = dto.disabledPipelineIds

    qc.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(qc)

    return QcSettingsDto(
        accountId=qc.account_id,
        isEnabled=qc.is_enabled,
        aiModel=qc.ai_model,
        minDurationSec=qc.min_duration_sec,
        maxDurationSec=qc.max_duration_sec,
        systemPrompt=qc.system_prompt,
        disabledPipelineIds=qc.disabled_pipeline_ids or [],
        lastCallSyncedAt=qc.last_call_synced_at,
        activatedAt=qc.activated_at,
    )

# ==========================================
# 2. RULES (ЗАКОНЫ ПРОВЕРКИ)
# ==========================================

@router.get("/accounts/{account_id}/qc/rules", response_model=List[QcRuleDto])
async def list_qc_rules(
    account_id: int,
    pipeline_id: Optional[int] = Query(default=None),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    stmt = select(QcRule).where(QcRule.account_id == account_id)
    if pipeline_id is not None:
        stmt = stmt.where(or_(QcRule.pipeline_id == pipeline_id, QcRule.pipeline_id.is_(None)))
    stmt = stmt.order_by(QcRule.sort_order.asc(), QcRule.id.asc())

    res = await db.execute(stmt)
    rules = res.scalars().all()

    return [
        QcRuleDto(
            id=r.id,
            accountId=r.account_id,
            pipelineId=r.pipeline_id,
            title=r.title,
            description=r.description,
            penaltyPoints=r.penalty_points,
            sortOrder=r.sort_order,
            isActive=r.is_active,
            createdAt=r.created_at,
            updatedAt=r.updated_at,
        )
        for r in rules
    ]

@router.post("/accounts/{account_id}/qc/rules", response_model=QcRuleDto)
async def create_qc_rule(
    account_id: int,
    dto: CreateQcRuleDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    if not dto.title.strip():
        raise HTTPException(status_code=400, detail="Название правила не может быть пустым")

    rule = QcRule(
        account_id=account_id,
        pipeline_id=dto.pipelineId,
        title=dto.title.strip(),
        description=dto.description.strip() if dto.description else None,
        penalty_points=dto.penaltyPoints,
        sort_order=dto.sortOrder,
        is_active=dto.isActive,
    )
    db.add(rule)
    await db.commit()
    await db.refresh(rule)

    return QcRuleDto(
        id=rule.id,
        accountId=rule.account_id,
        pipelineId=rule.pipeline_id,
        title=rule.title,
        description=rule.description,
        penaltyPoints=rule.penalty_points,
        sortOrder=rule.sort_order,
        isActive=rule.is_active,
        createdAt=rule.created_at,
        updatedAt=rule.updated_at,
    )

UNIVERSAL_DEFAULT_RULES_UZ = [
    {
        "title": "Mijoz bilan salomlashish va tanishish",
        "description": "Menejer o'z ismini va kompaniya nomini aytdimi. Agar aytmagan bo'lsa — qoida buzilgan deb hisoblansin.",
        "penalty_points": 10
    },
    {
        "title": "Mijoz ehtiyojini aniqlash",
        "description": "Mijoz ehtiyoji, qiziqishi va og'riqli nuqtalarini aniqlash uchun ochiq savollar berdimi.",
        "penalty_points": 15
    },
    {
        "title": "Mahsulot yoki xizmat taqdimoti",
        "description": "Mijoz ehtiyojiga moslab mahsulot/xizmatning asosiy foydali tomonlari va yechimini tushuntirdimi.",
        "penalty_points": 15
    },
    {
        "title": "Narx yoki narxlar oralig'ini aytish",
        "description": "Mijoz narx so'raganda aniq narx yoki vilkani aytdimi. Javobdan qochish — qoida buzilishi.",
        "penalty_points": 20
    },
    {
        "title": "Mijoz so'zini bo'lmaslik",
        "description": "Mijoz gapirayotganda uning so'zini qo'pollik bilan bo'lmasdan oxirigacha eshitdimi.",
        "penalty_points": 15
    },
    {
        "title": "Keyingi qadamni belgilash",
        "description": "Suhbat oxirida keyingi muloqotning aniq kuni va vaqti kelishildimi.",
        "penalty_points": 25
    },
]

UNIVERSAL_DEFAULT_RULES_RU = [
    {
        "title": "Поздоровался и представился",
        "description": "Проверить, назвал ли менеджер имя и компанию. Если не назвал — считать нарушением.",
        "penalty_points": 10
    },
    {
        "title": "Выявил потребности клиента",
        "description": "Задал ли менеджер открытые вопросы для выявления болей и потребностей клиента.",
        "penalty_points": 15
    },
    {
        "title": "Презентация решения под запрос",
        "description": "Презентовал ли менеджер продукт/услугу через выгоды для конкретной ситуации клиента.",
        "penalty_points": 15
    },
    {
        "title": "Озвучил стоимость или вилку цен",
        "description": "Четко ли ответил по цене при вопросе клиента. Уход от ответа — считать нарушением.",
        "penalty_points": 20
    },
    {
        "title": "Не перебивал клиента",
        "description": "Внимательно ли выслушал клиента, не перебивая его речь.",
        "penalty_points": 15
    },
    {
        "title": "Зафиксировал следующий шаг",
        "description": "Договорился ли менеджер о конкретной дате и времени следующего звонка/действия.",
        "penalty_points": 25
    },
]

@router.post("/accounts/{account_id}/qc/rules/default", response_model=List[QcRuleDto])
async def seed_default_qc_rules(
    account_id: int,
    pipeline_id: Optional[int] = Query(default=None),
    lang: str = Query(default="uz"),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)

    sort_stmt = select(func.coalesce(func.max(QcRule.sort_order), 0)).where(
        QcRule.account_id == account_id
    )
    if pipeline_id is not None:
        sort_stmt = sort_stmt.where(QcRule.pipeline_id == pipeline_id)
    else:
        sort_stmt = sort_stmt.where(QcRule.pipeline_id.is_(None))
    max_order = (await db.execute(sort_stmt)).scalar() or 0

    defaults = UNIVERSAL_DEFAULT_RULES_UZ if lang == "uz" else UNIVERSAL_DEFAULT_RULES_RU

    created_rules = []
    for item in defaults:
        max_order += 1
        rule = QcRule(
            account_id=account_id,
            pipeline_id=pipeline_id,
            title=item["title"],
            description=item["description"],
            penalty_points=item["penalty_points"],
            sort_order=max_order,
            is_active=True,
        )
        db.add(rule)
        created_rules.append(rule)

    await db.commit()
    for r in created_rules:
        await db.refresh(r)

    return [
        QcRuleDto(
            id=r.id,
            accountId=r.account_id,
            pipelineId=r.pipeline_id,
            title=r.title,
            description=r.description,
            penaltyPoints=r.penalty_points,
            sortOrder=r.sort_order,
            isActive=r.is_active,
            createdAt=r.created_at,
            updatedAt=r.updated_at,
        )
        for r in created_rules
    ]

@router.patch("/accounts/{account_id}/qc/rules/{rule_id}", response_model=QcRuleDto)
async def update_qc_rule(
    account_id: int,
    rule_id: int,
    dto: UpdateQcRuleDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    stmt = select(QcRule).where(QcRule.id == rule_id, QcRule.account_id == account_id)
    res = await db.execute(stmt)
    rule = res.scalar_one_or_none()

    if not rule:
        raise HTTPException(status_code=404, detail="Правило не найдено")

    if dto.title is not None:
        rule.title = dto.title.strip()
    if dto.description is not None:
        rule.description = dto.description.strip() if dto.description else None
    if dto.penaltyPoints is not None:
        rule.penalty_points = dto.penaltyPoints
    if dto.sortOrder is not None:
        rule.sort_order = dto.sortOrder
    if dto.isActive is not None:
        rule.is_active = dto.isActive

    rule.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(rule)

    return QcRuleDto(
        id=rule.id,
        accountId=rule.account_id,
        pipelineId=rule.pipeline_id,
        title=rule.title,
        description=rule.description,
        penaltyPoints=rule.penalty_points,
        sortOrder=rule.sort_order,
        isActive=rule.is_active,
        createdAt=rule.created_at,
        updatedAt=rule.updated_at,
    )

@router.delete("/accounts/{account_id}/qc/rules/{rule_id}")
async def delete_qc_rule(
    account_id: int,
    rule_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    stmt = select(QcRule).where(QcRule.id == rule_id, QcRule.account_id == account_id)
    res = await db.execute(stmt)
    rule = res.scalar_one_or_none()

    if not rule:
        raise HTTPException(status_code=404, detail="Правило не найдено")

    await db.delete(rule)
    await db.commit()
    return {"ok": True}

# ==========================================
# 3. CALLS FEED & EVALUATIONS
# ==========================================

@router.get("/accounts/{account_id}/qc/calls")
async def list_qc_calls(
    account_id: int,
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    scoreFilter: Optional[str] = Query(default=None),
    managerId: Optional[int] = Query(default=None),
    managers: Optional[str] = Query(default=None),
    pipelineId: Optional[int] = Query(default=None),
    status: Optional[str] = Query(default=None),
    dealStatus: Optional[str] = Query(default=None),
    tags: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)

    # Свежие звонки автоматически квалифицируются фоновым воркером qc_background_worker

    # Base query joined with Lead, Pipeline, AmoUser
    stmt = (
        select(
            QcCallEvaluation,
            Lead.name.label("lead_name"),
            Pipeline.name.label("pipeline_name"),
            AmoUser.name.label("manager_name"),
        )
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(Pipeline, QcCallEvaluation.pipeline_id == Pipeline.id)
        .outerjoin(AmoUser, QcCallEvaluation.amo_user_id == AmoUser.id)
        .where(QcCallEvaluation.account_id == account_id)
    )

    count_stmt = (
        select(func.count(QcCallEvaluation.id))
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(QcCallEvaluation.account_id == account_id)
    )

    # Filters
    if scoreFilter == "low":
        stmt = stmt.where(QcCallEvaluation.overall_score < 50)
        count_stmt = count_stmt.where(QcCallEvaluation.overall_score < 50)
    elif scoreFilter == "med":
        stmt = stmt.where(and_(QcCallEvaluation.overall_score >= 50, QcCallEvaluation.overall_score < 75))
        count_stmt = count_stmt.where(and_(QcCallEvaluation.overall_score >= 50, QcCallEvaluation.overall_score < 75))
    elif scoreFilter == "high":
        stmt = stmt.where(QcCallEvaluation.overall_score >= 75)
        count_stmt = count_stmt.where(QcCallEvaluation.overall_score >= 75)

    m_ids = parse_ids_list(managers)
    if m_ids:
        stmt = stmt.where(QcCallEvaluation.amo_user_id.in_(m_ids))
        count_stmt = count_stmt.where(QcCallEvaluation.amo_user_id.in_(m_ids))
    elif managerId:
        stmt = stmt.where(QcCallEvaluation.amo_user_id == managerId)
        count_stmt = count_stmt.where(QcCallEvaluation.amo_user_id == managerId)

    if pipelineId:
        p_cond = or_(QcCallEvaluation.pipeline_id == pipelineId, Lead.pipeline_id == pipelineId)
        stmt = stmt.where(p_cond)
        count_stmt = count_stmt.where(p_cond)

    if status and status != "all":
        stmt = stmt.where(QcCallEvaluation.status == status)
        count_stmt = count_stmt.where(QcCallEvaluation.status == status)

    if dealStatus and dealStatus != "all":
        statuses = [s.strip() for s in dealStatus.split(",") if s.strip() in ("open", "won", "lost")]
        if statuses:
            stmt = stmt.where(Lead.status.in_(statuses))
            count_stmt = count_stmt.where(Lead.status.in_(statuses))

    t_ids = parse_ids_list(tags)
    if t_ids:
        tag_subq = select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))
        stmt = stmt.where(Lead.id.in_(tag_subq))
        count_stmt = count_stmt.where(Lead.id.in_(tag_subq))

    if search and search.strip():
        s_term = f"%{search.strip()}%"
        stmt = stmt.where(or_(QcCallEvaluation.phone.ilike(s_term), Lead.name.ilike(s_term)))
        count_stmt = count_stmt.where(or_(QcCallEvaluation.phone.ilike(s_term), Lead.name.ilike(s_term)))

    d_from = parse_date_param(dateFrom, is_end=False)
    if d_from:
        stmt = stmt.where(QcCallEvaluation.call_date >= d_from)
        count_stmt = count_stmt.where(QcCallEvaluation.call_date >= d_from)

    d_to = parse_date_param(dateTo, is_end=True)
    if d_to:
        stmt = stmt.where(QcCallEvaluation.call_date <= d_to)
        count_stmt = count_stmt.where(QcCallEvaluation.call_date <= d_to)

    total = (await db.execute(count_stmt)).scalar() or 0

    stmt = stmt.order_by(QcCallEvaluation.call_date.desc()).offset((page - 1) * limit).limit(limit)
    res = await db.execute(stmt)
    rows = res.all()

    items = []
    for call, lead_name, pipeline_name, manager_name in rows:
        items.append(
            CallEvaluationItemDto(
                id=call.id,
                externalCallId=call.external_call_id,
                leadId=call.lead_id,
                leadName=lead_name,
                pipelineId=call.pipeline_id,
                pipelineName=pipeline_name,
                managerId=call.amo_user_id,
                managerName=manager_name,
                phone=call.phone,
                callDirection=call.call_direction,
                callDate=call.call_date,
                durationSeconds=call.duration_seconds,
                recordingUrl=call.recording_url,
                status=call.status,
                skipReason=call.skip_reason,
                overallScore=call.overall_score,
                rulesBreakdown=call.rules_breakdown,
                errorsList=call.errors_list,
                bottleneck=call.bottleneck,
                summary=call.summary,
                anomalyPoints=call.anomaly_points,
            )
        )

    return {
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
    }

@router.get("/accounts/{account_id}/qc/calls/{call_id}", response_model=CallEvaluationDetailDto)
async def get_qc_call_detail(
    account_id: int,
    call_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    stmt = (
        select(
            QcCallEvaluation,
            Lead.name.label("lead_name"),
            Pipeline.name.label("pipeline_name"),
            AmoUser.name.label("manager_name"),
        )
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(Pipeline, QcCallEvaluation.pipeline_id == Pipeline.id)
        .outerjoin(AmoUser, QcCallEvaluation.amo_user_id == AmoUser.id)
        .where(QcCallEvaluation.id == call_id, QcCallEvaluation.account_id == account_id)
    )
    res = await db.execute(stmt)
    row = res.first()

    if not row:
        raise HTTPException(status_code=404, detail="Запись звонка не найдена")

    call, lead_name, pipeline_name, manager_name = row

    return CallEvaluationDetailDto(
        id=call.id,
        externalCallId=call.external_call_id,
        leadId=call.lead_id,
        leadName=lead_name,
        pipelineId=call.pipeline_id,
        pipelineName=pipeline_name,
        managerId=call.amo_user_id,
        managerName=manager_name,
        phone=call.phone,
        callDirection=call.call_direction,
        callDate=call.call_date,
        durationSeconds=call.duration_seconds,
        recordingUrl=call.recording_url,
        status=call.status,
        skipReason=call.skip_reason,
        overallScore=call.overall_score,
        rulesBreakdown=call.rules_breakdown,
        errorsList=call.errors_list,
        bottleneck=call.bottleneck,
        summary=call.summary,
        transcript=call.transcript,
        recommendation=call.recommendation,
        anomalyPoints=call.anomaly_points,
    )

# ==========================================
# ==========================================
# 4. STATS & KPIS
# ==========================================

@router.get("/accounts/{account_id}/qc/stats", response_model=QcStatsDto)
async def get_qc_stats(
    account_id: int,
    pipeline_id: Optional[int] = Query(default=None),
    pipelineId: Optional[int] = Query(default=None),
    managers: Optional[str] = Query(default=None),
    tags: Optional[str] = Query(default=None),
    dealStatus: Optional[str] = Query(default=None),
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)

    eff_pipeline_id = pipeline_id or pipelineId
    m_ids = parse_ids_list(managers)
    t_ids = parse_ids_list(tags)
    statuses = [s.strip() for s in dealStatus.split(",") if s.strip() in ("won", "lost", "open")] if (dealStatus and dealStatus != "all") else []
    d_from = parse_date_param(dateFrom, is_end=False)
    d_to = parse_date_param(dateTo, is_end=True)

    base_conditions = [QcCallEvaluation.account_id == account_id]
    if eff_pipeline_id:
        base_conditions.append(or_(QcCallEvaluation.pipeline_id == eff_pipeline_id, Lead.pipeline_id == eff_pipeline_id))
    if m_ids:
        base_conditions.append(QcCallEvaluation.amo_user_id.in_(m_ids))
    if statuses:
        base_conditions.append(Lead.status.in_(statuses))
    if t_ids:
        base_conditions.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))))
    if d_from:
        base_conditions.append(QcCallEvaluation.call_date >= d_from)
    if d_to:
        base_conditions.append(QcCallEvaluation.call_date <= d_to)

    # 1. Единый агрегированный SQL-запрос статистики вместо 4 раздельных
    stats_stmt = (
        select(
            func.count(QcCallEvaluation.id).label("total_calls"),
            func.count(case((QcCallEvaluation.status == "completed", 1))).label("analyzed_calls"),
            func.coalesce(func.avg(case((QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score))), 0).label("avg_score"),
            func.coalesce(func.sum(case((QcCallEvaluation.status == "completed", QcCallEvaluation.anomaly_points))), 0).label("total_anomalies"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score < 50), 1))).label("low_score_calls"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score >= 75), 1))).label("high_score_calls"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*base_conditions)
    )
    s_row = (await db.execute(stats_stmt)).first()
    total_calls = s_row.total_calls or 0
    analyzed_calls = s_row.analyzed_calls or 0
    avg_score = float(s_row.avg_score or 0)
    total_anomalies = int(s_row.total_anomalies or 0)
    low_score_calls = s_row.low_score_calls or 0
    high_score_calls = s_row.high_score_calls or 0

    # 2. Top mistakes
    mistakes_stmt = (
        select(QcCallEvaluation.errors_list)
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*base_conditions, QcCallEvaluation.status == "completed", QcCallEvaluation.errors_list.isnot(None))
        .order_by(QcCallEvaluation.call_date.desc())
        .limit(100)
    )
    m_res = await db.execute(mistakes_stmt)
    m_rows = m_res.scalars().all()

    from collections import Counter
    mistakes_counter = Counter()
    for err_list in m_rows:
        if isinstance(err_list, list):
            for err in err_list:
                if isinstance(err, str) and err.strip():
                    mistakes_counter[err.strip()] += 1

    top_mistakes = [
        {"mistake": m, "count": cnt}
        for m, cnt in mistakes_counter.most_common(5)
    ]

    # 4. Manager-by-manager stats
    mgr_stmt = (
        select(
            QcCallEvaluation.amo_user_id,
            func.coalesce(AmoUser.name, "Не назначен").label("manager_name"),
            func.count(QcCallEvaluation.id).label("total_calls"),
            func.count(case((QcCallEvaluation.status == "completed", 1))).label("analyzed_calls"),
            func.coalesce(func.sum(QcCallEvaluation.duration_seconds), 0).label("total_duration_sec"),
            func.coalesce(func.avg(QcCallEvaluation.duration_seconds), 0).label("avg_duration_sec"),
            func.coalesce(func.avg(case((QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score))), 0).label("avg_score"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score < 50), 1))).label("low_score_calls"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score >= 75), 1))).label("high_score_calls"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(AmoUser, QcCallEvaluation.amo_user_id == AmoUser.id)
        .where(*base_conditions)
        .group_by(QcCallEvaluation.amo_user_id, AmoUser.name)
        .order_by(func.count(QcCallEvaluation.id).desc())
    )
    mgr_res = await db.execute(mgr_stmt)

    # 5. Per-manager compliance by each active rule (for Radar / Spider chart)
    rules_meta_rows = []
    if eff_pipeline_id:
        p_rules_stmt = (
            select(QcRule.id, QcRule.title)
            .where(
                QcRule.account_id == account_id,
                QcRule.pipeline_id == eff_pipeline_id,
                QcRule.is_active == True,
            )
            .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
        )
        rules_meta_rows = (await db.execute(p_rules_stmt)).all()
        if not rules_meta_rows:
            g_rules_stmt = (
                select(QcRule.id, QcRule.title)
                .where(
                    QcRule.account_id == account_id,
                    QcRule.pipeline_id.is_(None),
                    QcRule.is_active == True,
                )
                .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
            )
            rules_meta_rows = (await db.execute(g_rules_stmt)).all()
    else:
        all_rules_stmt = (
            select(QcRule.id, QcRule.title)
            .where(QcRule.account_id == account_id, QcRule.is_active == True)
            .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
        )
        rules_meta_rows = (await db.execute(all_rules_stmt)).all()

    rule_order_map: Dict[int, int] = {}
    rule_title_map: Dict[int, str] = {}
    for idx, (r_id, r_title) in enumerate(rules_meta_rows):
        rule_order_map[r_id] = idx
        if r_title:
            rule_title_map[r_id] = r_title
    active_rule_ids = set(rule_order_map.keys())
    has_db_rules = len(active_rule_ids) > 0

    rb_stmt = (
        select(QcCallEvaluation.amo_user_id, QcCallEvaluation.rules_breakdown)
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(
            *base_conditions,
            QcCallEvaluation.status == "completed",
            QcCallEvaluation.rules_breakdown.isnot(None),
        )
    )
    rb_rows = (await db.execute(rb_stmt)).all()

    # mgr_rules_agg[amo_user_id][rule_key] = {...}
    mgr_rules_agg: Dict[Optional[int], Dict[str, Dict[str, Any]]] = {}
    for amo_uid, breakdown in rb_rows:
        if not isinstance(breakdown, list):
            continue
        mgr_bucket = mgr_rules_agg.setdefault(amo_uid, {})
        for item in breakdown:
            if not isinstance(item, dict):
                continue
            raw_title = str(item.get("rule_title") or "").strip()
            raw_id = item.get("rule_id")
            parsed_id: Optional[int] = None
            if isinstance(raw_id, int) and raw_id > 0:
                parsed_id = raw_id
            elif isinstance(raw_id, str) and raw_id.isdigit() and int(raw_id) > 0:
                parsed_id = int(raw_id)

            if has_db_rules:
                if parsed_id is None or parsed_id not in active_rule_ids:
                    continue
                rule_key = f"id:{parsed_id}"
                canonical_title = rule_title_map.get(parsed_id) or raw_title or f"Правило #{parsed_id}"
                sort_idx = rule_order_map[parsed_id]
            else:
                if not raw_title:
                    continue
                rule_key = f"title:{raw_title.lower()}"
                canonical_title = raw_title
                sort_idx = 200_000 + len(mgr_bucket)

            entry = mgr_bucket.get(rule_key)
            if entry is None:
                entry = {
                    "ruleId": parsed_id,
                    "ruleTitle": canonical_title,
                    "passed": 0,
                    "total": 0,
                    "sortIdx": sort_idx,
                }
                mgr_bucket[rule_key] = entry

            raw_passed = item.get("passed")
            is_passed = raw_passed is True or str(raw_passed).strip().lower() in ("true", "1", "yes")
            entry["total"] += 1
            if is_passed:
                entry["passed"] += 1

    from app.modules.quality_control.service import fetch_managers_crm_stats

    mgr_rows = mgr_res.all()
    mgr_ids = [r.amo_user_id for r in mgr_rows if r.amo_user_id is not None]
    crm_stats_by_mgr = await fetch_managers_crm_stats(
        session=db,
        account_id=account_id,
        manager_ids=mgr_ids,
        eff_pipeline_id=eff_pipeline_id,
        statuses=statuses,
        tag_ids=t_ids,
        d_from=d_from,
        d_to=d_to,
    )

    managers_stats = []
    for row in mgr_rows:
        m_total = row.total_calls or 0
        m_analyzed = row.analyzed_calls or 0
        m_high = row.high_score_calls or 0
        comp_pct = round((m_high / m_analyzed * 100), 1) if m_analyzed > 0 else 0.0

        mgr_bucket = mgr_rules_agg.get(row.amo_user_id, {})
        sorted_rules = sorted(
            mgr_bucket.values(),
            key=lambda x: (x["sortIdx"], x["ruleTitle"].lower())
        )
        rules_compliance = [
            {
                "ruleId": r["ruleId"],
                "ruleTitle": r["ruleTitle"],
                "passedCount": r["passed"],
                "totalCount": r["total"],
                "compliancePercent": round((r["passed"] / r["total"]) * 100, 1) if r["total"] > 0 else 0.0,
            }
            for r in sorted_rules
        ]

        managers_stats.append({
            "managerId": row.amo_user_id,
            "managerName": row.manager_name or "Не назначен",
            "totalCalls": m_total,
            "analyzedCalls": m_analyzed,
            "totalDurationSec": int(row.total_duration_sec or 0),
            "avgDurationSec": int(row.avg_duration_sec or 0),
            "avgScore": round(float(row.avg_score or 0), 1),
            "lowScoreCalls": row.low_score_calls or 0,
            "highScoreCalls": m_high,
            "compliancePercent": comp_pct,
            "rulesCompliance": rules_compliance,
            "crmStats": crm_stats_by_mgr.get(row.amo_user_id) if row.amo_user_id is not None else None,
        })

    return QcStatsDto(
        totalCalls=total_calls,
        analyzedCalls=analyzed_calls or 0,
        avgScore=round(float(avg_score or 0), 1),
        totalAnomalies=total_anomalies,
        lowScoreCalls=low_score_calls,
        highScoreCalls=high_score_calls,
        topMistakes=top_mistakes,
        managersStats=managers_stats,
    )


# ==========================================
# 6. ON-DEMAND ANALYSIS & SCORE RECALCULATION
# ==========================================

@router.post("/accounts/{account_id}/qc/calls/{call_id}/analyze")
async def trigger_call_analysis(
    account_id: int,
    call_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)

    # Защита от BOLA/IDOR: проверка принадлежности звонка аккаунту
    call_stmt = select(QcCallEvaluation).where(
        QcCallEvaluation.id == call_id,
        QcCallEvaluation.account_id == account_id
    )
    call = (await db.execute(call_stmt)).scalar_one_or_none()
    if not call:
        raise HTTPException(status_code=404, detail="Запись звонка не найдена в данном аккаунте")

    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    acc_stmt = select(Account).where(Account.id == account_id)
    acc = (await db.execute(acc_stmt)).scalar_one_or_none()
    if not acc or not acc.ai_enabled or not qc or not qc.is_enabled:
        raise HTTPException(status_code=403, detail="Модуль Контроль качества отключен")

    from app.modules.quality_control.service import process_call_evaluation
    ok = await process_call_evaluation(db, call_id, force=True, expected_account_id=account_id)
    if not ok:
        raise HTTPException(status_code=400, detail="Не удалось проанализировать звонок (проверьте наличие аудио и настройки ИИ)")
    return {"ok": True, "message": "Звонок успешно проанализирован"}


@router.post("/accounts/{account_id}/qc/recalculate-scores")
async def recalculate_scores(
    account_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Пересчитывает оценки всех завершенных звонков по новой математической формуле процентов."""
    check_account_access(user, account_id)
    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    acc_stmt = select(Account).where(Account.id == account_id)
    acc = (await db.execute(acc_stmt)).scalar_one_or_none()
    if not acc or not acc.ai_enabled or not qc or not qc.is_enabled:
        raise HTTPException(status_code=403, detail="Модуль Контроль качества отключен")
    from app.modules.quality_control.service import calculate_score_and_anomalies, get_active_rules

    stmt = select(QcCallEvaluation).where(
        QcCallEvaluation.account_id == account_id,
        QcCallEvaluation.status == "completed",
        QcCallEvaluation.rules_breakdown.is_not(None),
    )
    res = await db.execute(stmt)
    calls = res.scalars().all()
    if not calls:
        return {"ok": True, "updatedCount": 0}

    # Кешируем правила для каждой уникальной воронки аккаунта (устранение N+1)
    rules_cache: Dict[Optional[int], List[Dict[str, Any]]] = {}
    unique_pipelines = {c.pipeline_id for c in calls}
    for p_id in unique_pipelines:
        rules_cache[p_id] = await get_active_rules(db, account_id, p_id)

    updated = 0
    for c in calls:
        active_r = rules_cache.get(c.pipeline_id) or []
        new_score, new_anomalies, enriched = calculate_score_and_anomalies(c.rules_breakdown or [], active_r)
        c.overall_score = new_score
        c.anomaly_points = new_anomalies
        c.rules_breakdown = enriched
        updated += 1

    await db.commit()
    return {"ok": True, "updatedCount": updated}

