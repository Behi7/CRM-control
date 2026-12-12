from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db, sync_engine
from app.core.security import get_current_user, decrypt_token
from app.core.module_access import (
    parse_json_dict,
    parse_module_settings,
    resolve_module_access,
    require_module_access_sync,
)
from app.models import Account
from app.modules.ai_chat.agent import (
    DEFAULT_CHAT_MODEL,
    normalize_thinking_level,
    run_ai_agent,
)

router = APIRouter(tags=["AI Chat & Predictions"])

class AiChatBody(BaseModel):
    message: str
    pipelineId: Optional[int] = None
    filters: Optional[dict] = None
    biData: Optional[dict] = None
    biSelectedBlocks: Optional[list[str]] = None
    stagePipelineChoice: Optional[Any] = None
    history: Optional[list[dict]] = None
    lang: Optional[str] = "ru"
    pageContext: Optional[Dict[str, Any]] = None

def check_account_access(user: dict, account_id: int):
    if user.get("role") != "admin" and user.get("accountId") != account_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")

@router.get("/accounts/{account_id}/ai-status")
@router.get("/accounts/{account_id}/ai/status")
def get_ai_status(account_id: int, user: dict = Depends(get_current_user)):
    check_account_access(user, account_id)
    with sync_engine.connect() as conn:
        acc = conn.execute(
            text("SELECT ai_enabled, ai_model, ai_encrypted_token, chat_settings FROM accounts WHERE id = :id"),
            {"id": account_id}
        ).mappings().first()
        if not acc:
            raise HTTPException(status_code=404, detail="Account not found")

        chat_cfg = parse_json_dict(acc.get("chat_settings"))
        chat_model = chat_cfg.get("ai_model") or acc["ai_model"] or DEFAULT_CHAT_MODEL
        thinking_level = normalize_thinking_level(chat_cfg.get("thinking_level"))
        chat_enabled, chat_raw_vis = parse_module_settings(chat_cfg)
        available, chat_visibility = resolve_module_access(
            user.get("role"),
            bool(acc["ai_enabled"]),
            chat_enabled,
            chat_raw_vis,
            requires_ai=True,
        )

        return {
            "enabled": bool(available and acc["ai_encrypted_token"]),
            "visibility": chat_visibility,
            "configured": bool(acc["ai_encrypted_token"]),
            "model": chat_model,
            "thinkingLevel": thinking_level,
        }

@router.post("/accounts/{account_id}/ai-chat")
@router.post("/accounts/{account_id}/ai/chat")
async def chat_ai(
    account_id: int,
    body: AiChatBody,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    check_account_access(user, account_id)
    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    chat_cfg = parse_json_dict(acc.chat_settings)
    chat_enabled, chat_raw_vis = parse_module_settings(chat_cfg)
    available, _ = resolve_module_access(
        user.get("role"),
        bool(acc.ai_enabled),
        chat_enabled,
        chat_raw_vis,
        requires_ai=True,
    )
    if user.get("role") != "admin" and not available:
        raise HTTPException(status_code=403, detail="Модуль ИИ Чат отключен")
    if not acc.ai_encrypted_token:
        raise HTTPException(status_code=400, detail="Gemini API key is missing")

    api_key = decrypt_token(acc.ai_encrypted_token)
    model_name = chat_cfg.get("ai_model") or acc.ai_model or DEFAULT_CHAT_MODEL
    thinking_level = normalize_thinking_level(chat_cfg.get("thinking_level"))

    page_context: Dict[str, Any] = dict(body.pageContext or {})
    if body.pipelineId and "pipeline_id" not in page_context:
        page_context["pipeline_id"] = body.pipelineId
    if body.filters and "filters" not in page_context:
        page_context["filters"] = body.filters

    return await run_ai_agent(
        db=db,
        account_id=account_id,
        user=user,
        api_key=api_key,
        model_name=model_name,
        thinking_level=thinking_level,
        company_context=acc.ai_company_context or "",
        custom_prompt=chat_cfg.get("system_prompt"),
        message=body.message,
        history=body.history,
        page_context=page_context or None,
        fallback_lang=body.lang or "ru",
    )

@router.get("/summary/{account_id}")
def get_account_summary(account_id: int, user: dict = Depends(get_current_user)):
    check_account_access(user, account_id)
    with sync_engine.connect() as conn:
        require_module_access_sync(conn, account_id, user, "predictions")
        managers_count = conn.execute(
            text("SELECT COUNT(*) FROM amo_users WHERE account_id = :acc_id AND is_archived = false"),
            {"acc_id": account_id},
        ).scalar()

    return {
        "module": "03_python_analytics",
        "accountId": account_id,
        "activeManagersInDb": managers_count or 0,
    }


@router.get("/forecasts/{account_id}")
def get_forecasts(
    account_id: int,
    pipeline_id: Optional[int] = Query(default=None),
    period: Optional[str] = Query(default="month"),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    with sync_engine.connect() as conn:
        require_module_access_sync(conn, account_id, user, "predictions")
        pipe_where = "AND pipeline_id = :p_id" if pipeline_id else ""
        params: dict[str, Any] = {"acc_id": account_id}
        if pipeline_id:
            params["p_id"] = pipeline_id

        # Stats on closed leads
        closed_stats = conn.execute(
            text(f"""
                SELECT 
                    COUNT(*) FILTER (WHERE status = 'won')::int AS won_cnt,
                    COUNT(*) FILTER (WHERE status = 'lost')::int AS lost_cnt,
                    COALESCE(SUM(price) FILTER (WHERE status = 'won'), 0)::float AS won_sum,
                    COALESCE(AVG(price) FILTER (WHERE status = 'won'), 0)::float AS avg_check,
                    COALESCE(SUM(price) FILTER (WHERE status = 'open'), 0)::float AS open_sum,
                    COUNT(*) FILTER (WHERE status = 'open')::int AS open_cnt
                FROM leads
                WHERE account_id = :acc_id AND status <> 'gone' {pipe_where}
            """),
            params
        ).mappings().first()

        won_cnt = closed_stats["won_cnt"] if closed_stats else 0
        lost_cnt = closed_stats["lost_cnt"] if closed_stats else 0
        total_closed = won_cnt + lost_cnt
        win_rate = (won_cnt / total_closed) if total_closed > 0 else 0.3
        open_sum = closed_stats["open_sum"] if closed_stats else 0.0
        avg_check = closed_stats["avg_check"] if closed_stats else 0.0
        predicted_won_leads = int(round((closed_stats["open_cnt"] if closed_stats else 0) * win_rate))
        predicted_revenue = round(open_sum * win_rate, 2)

        return {
            "accountId": account_id,
            "period": period,
            "pipelineId": pipeline_id,
            "historicalWinRate": round(win_rate * 100, 1),
            "openPipelineValue": open_sum,
            "predictedRevenue": predicted_revenue,
            "predictedWonLeads": predicted_won_leads,
            "avgCheck": round(avg_check, 2),
            "confidenceScore": 85 if total_closed > 50 else 60,
        }


@router.get("/churn-risk/{account_id}")
def get_churn_risk(account_id: int, user: dict = Depends(get_current_user)):
    check_account_access(user, account_id)
    with sync_engine.connect() as conn:
        require_module_access_sync(conn, account_id, user, "predictions")
        risky_leads = conn.execute(
            text("""
                SELECT 
                    l.id, l.external_id AS "externalId", l.name, l.price::float,
                    l.crm_created_at AS "createdAt",
                    au.name AS "managerName"
                FROM leads l
                LEFT JOIN amo_users au ON au.id = l.responsible_user_id
                WHERE l.account_id = :acc_id 
                  AND l.status = 'open'
                  AND l.crm_created_at < (NOW() - INTERVAL '14 days')
                ORDER BY l.price DESC NULLS LAST
                LIMIT 20
            """),
            {"acc_id": account_id}
        ).mappings().all()

        return {
            "accountId": account_id,
            "riskCount": len(risky_leads),
            "highRiskLeads": [dict(r) for r in risky_leads],
        }

