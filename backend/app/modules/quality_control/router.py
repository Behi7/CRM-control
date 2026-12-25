from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, delete, func, desc, and_, or_, case
from sqlalchemy.orm import selectinload

from app.core.cache import cache_delete_prefix
from app.core.database import AsyncSessionLocal
from app.core.openai_client import normalize_ai_provider
from app.core.security import get_current_user
from app.core.module_access import require_module_access_async
from app.models import (
    Account, Lead, Pipeline, AmoUser, Tag, LeadTag,
    QcSettings, QcRule, QcCallEvaluation
)
from app.modules.quality_control.schemas import (
    QcSettingsDto, UpdateQcSettingsDto,
    QcRuleDto, CreateQcRuleDto, UpdateQcRuleDto,
    CallEvaluationItemDto, CallEvaluationDetailDto,
    QcStatsDto, BuildSemanticTreeDto,
)
from app.core.semantic_clusters import (
    SemanticClusterError,
    build_semantic_tree,
    get_latest_semantic_tree,
    parse_qc_tree_settings,
)
from app.modules.quality_control.service import (
    fetch_qc_calls,
    fetch_qc_call_detail,
    fetch_qc_stats,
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
    await require_module_access_async(db, account_id, user, "qc")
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

    tree_cfg = parse_qc_tree_settings(qc)
    return QcSettingsDto(
        accountId=qc.account_id,
        isEnabled=qc.is_enabled,
        aiModel=qc.ai_model or "",
        aiProvider=normalize_ai_provider(qc.ai_provider),
        minDurationSec=qc.min_duration_sec,
        maxDurationSec=qc.max_duration_sec,
        systemPrompt=qc.system_prompt,
        disabledPipelineIds=qc.disabled_pipeline_ids or [],
        inputSource=(qc.input_source or "audio"),
        treeEnabled=tree_cfg["is_enabled"],
        treeAiProvider=tree_cfg["ai_provider"],
        treeAiModel=tree_cfg["ai_model"] or "",
        treePeriodDays=tree_cfg["period_days"],
        treeSchedule=tree_cfg["schedule"],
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
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can update QC settings")
    await require_module_access_async(db, account_id, user, "qc")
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
        qc.max_duration_sec = max((qc.min_duration_sec or 20) + 10, dto.maxDurationSec)
    if dto.systemPrompt is not None:
        qc.system_prompt = dto.systemPrompt.strip() if dto.systemPrompt else None
    if dto.disabledPipelineIds is not None:
        qc.disabled_pipeline_ids = dto.disabledPipelineIds
    acc = None
    if dto.inputSource is not None:
        normalized_input_source = dto.inputSource.strip().lower()
        if normalized_input_source not in ("audio", "transcript"):
            raise HTTPException(
                status_code=400,
                detail="inputSource must be 'audio' or 'transcript'",
            )
        if normalized_input_source == "transcript":
            acc = (
                await db.execute(select(Account).where(Account.id == account_id))
            ).scalar_one_or_none()
            if not acc or not (acc.transcription_settings or {}).get("is_enabled"):
                raise HTTPException(
                    status_code=400,
                    detail="Transcription module must be enabled before switching input_source to 'transcript'",
                )
        qc.input_source = normalized_input_source

    effective_input_source = (qc.input_source or "audio").strip().lower()
    if dto.aiProvider is not None:
        normalized_provider = dto.aiProvider.strip().lower()
        if normalized_provider not in ("gemini", "openai"):
            raise HTTPException(
                status_code=400,
                detail="aiProvider must be 'gemini' or 'openai'",
            )
        if normalized_provider == "openai":
            if effective_input_source != "transcript":
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI (GPT) provider is supported only in 'transcript' mode",
                )
            if acc is None:
                acc = (
                    await db.execute(select(Account).where(Account.id == account_id))
                ).scalar_one_or_none()
            if not acc or not acc.openai_encrypted_token:
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI API key must be configured first",
                )
        qc.ai_provider = normalized_provider
    elif dto.inputSource is not None and effective_input_source == "audio":
        qc.ai_provider = "gemini"

    qc.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(qc)

    tree_cfg = parse_qc_tree_settings(qc)
    return QcSettingsDto(
        accountId=qc.account_id,
        isEnabled=qc.is_enabled,
        aiModel=qc.ai_model or "",
        aiProvider=normalize_ai_provider(qc.ai_provider),
        minDurationSec=qc.min_duration_sec,
        maxDurationSec=qc.max_duration_sec,
        systemPrompt=qc.system_prompt,
        disabledPipelineIds=qc.disabled_pipeline_ids or [],
        inputSource=(qc.input_source or "audio"),
        treeEnabled=tree_cfg["is_enabled"],
        treeAiProvider=tree_cfg["ai_provider"],
        treeAiModel=tree_cfg["ai_model"] or "",
        treePeriodDays=tree_cfg["period_days"],
        treeSchedule=tree_cfg["schedule"],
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
    await require_module_access_async(db, account_id, user, "qc")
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
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can create QC rules")
    await require_module_access_async(db, account_id, user, "qc")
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
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can seed default QC rules")
    await require_module_access_async(db, account_id, user, "qc")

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
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can update QC rules")
    await require_module_access_async(db, account_id, user, "qc")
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
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can delete QC rules")
    await require_module_access_async(db, account_id, user, "qc")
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
    await require_module_access_async(db, account_id, user, "qc")

    # Свежие звонки автоматически квалифицируются фоновым воркером qc_background_worker
    return await fetch_qc_calls(
        db,
        account_id,
        page=page,
        limit=limit,
        score_filter=scoreFilter,
        manager_id=managerId,
        managers=managers,
        pipeline_id=pipelineId,
        status=status,
        deal_status=dealStatus,
        tags=tags,
        search=search,
        date_from=dateFrom,
        date_to=dateTo,
    )

@router.get("/accounts/{account_id}/qc/calls/{call_id}", response_model=CallEvaluationDetailDto)
async def get_qc_call_detail(
    account_id: int,
    call_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "qc")
    detail = await fetch_qc_call_detail(db, account_id, call_id)
    if not detail:
        raise HTTPException(status_code=404, detail="Запись звонка не найдена")
    return detail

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
    await require_module_access_async(db, account_id, user, "qc")

    return await fetch_qc_stats(
        db,
        account_id,
        pipeline_id=pipeline_id or pipelineId,
        managers=managers,
        tags=tags,
        deal_status=dealStatus,
        date_from=dateFrom,
        date_to=dateTo,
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
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can trigger QC call analysis")
    await require_module_access_async(db, account_id, user, "qc")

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
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can recalculate QC scores")
    await require_module_access_async(db, account_id, user, "qc")
    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    acc_stmt = select(Account).where(Account.id == account_id)
    acc = (await db.execute(acc_stmt)).scalar_one_or_none()
    if not acc or not acc.ai_enabled or not qc or not qc.is_enabled:
        raise HTTPException(status_code=403, detail="Модуль Контроль качества отключен")
    from app.modules.quality_control.service import (
        build_errors_list_from_breakdown,
        calculate_score_and_anomalies,
        get_active_rules,
    )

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
        c.errors_list = build_errors_list_from_breakdown(enriched)
        updated += 1

    await db.commit()
    await cache_delete_prefix(f"qc_stats:{account_id}:")
    return {"ok": True, "updatedCount": updated}


# ==========================================
# 7. SEMANTIC CLUSTERING TREE
# ==========================================

@router.get("/accounts/{account_id}/qc/semantic-tree")
async def get_qc_semantic_tree(
    account_id: int,
    periodDays: Optional[int] = Query(default=None),
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    pipelineId: Optional[int] = Query(default=None),
    managers: Optional[str] = Query(default=None),
    dealStatus: Optional[str] = Query(default=None),
    tags: Optional[str] = Query(default=None),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "qc")
    try:
        return await get_latest_semantic_tree(
            db,
            account_id=account_id,
            source_type="qc_bottleneck",
            period_days=periodDays,
            date_from=dateFrom,
            date_to=dateTo,
            pipeline_id=pipelineId,
            manager_ids=parse_ids_list(managers) or None,
            deal_status=dealStatus,
            tag_ids=parse_ids_list(tags) or None,
        )
    except SemanticClusterError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/accounts/{account_id}/qc/semantic-tree/build")
async def build_qc_semantic_tree(
    account_id: int,
    dto: BuildSemanticTreeDto = BuildSemanticTreeDto(),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can build semantic tree")
    await require_module_access_async(db, account_id, user, "qc")
    try:
        effective_period_days = dto.periodDays
        has_dates = bool((dto.dateFrom or "").strip()) or bool((dto.dateTo or "").strip())
        if effective_period_days is None and not has_dates:
            qc = (
                await db.execute(select(QcSettings).where(QcSettings.account_id == account_id))
            ).scalar_one_or_none()
            tree_cfg = parse_qc_tree_settings(qc)
            effective_period_days = tree_cfg["period_days"]
        return await build_semantic_tree(
            db,
            account_id=account_id,
            source_type="qc_bottleneck",
            period_days=effective_period_days,
            date_from=dto.dateFrom,
            date_to=dto.dateTo,
            pipeline_id=dto.pipelineId,
            manager_ids=dto.managers,
            deal_status=dto.dealStatus,
            tag_ids=dto.tags,
            provider=dto.provider,
            lang=dto.lang,
        )
    except SemanticClusterError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))

