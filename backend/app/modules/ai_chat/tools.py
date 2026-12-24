import asyncio
from datetime import datetime
from typing import Any, Dict, List, Optional
from sqlalchemy import desc, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import sync_engine
from app.core.module_access import (
    parse_module_settings,
    parse_qc_settings,
    resolve_module_access,
)
from app.models import Account, CallPin, CallTranscript, LeadTask, QcCallEvaluation, QcSettings
from app.modules.analytics.bi import get_detailed_analytics
from app.modules.analytics.stages import (
    get_all_pipelines_stages_stats,
    get_lead_history,
    get_managers,
    get_pipelines,
    get_stages_stats,
    get_tags,
    search_leads,
)
from app.modules.anomaly_deals.service import (
    get_anomaly_deals_list,
    get_anomaly_stats,
    get_deal_forensic_detail,
)
from app.modules.managers.service import get_manager_detail, get_managers_overview
from app.modules.quality_control.service import (
    fetch_qc_call_detail,
    fetch_qc_calls,
    fetch_qc_stats,
)
from app.modules.transcription.service import get_transcript_detail, list_transcripts


MAX_LIST_ITEMS = 15

TOOL_MODULE_REQUIREMENTS: Dict[str, Optional[str]] = {
    "get_reference_data": None,
    "get_sales_analytics": None,
    "get_stage_analytics": None,
    "get_managers_overview": None,
    "get_manager_detail": None,
    "search_leads": None,
    "get_lead_detail": None,
    "get_qc_stats_and_calls": "qc",
    "get_qc_call_detail": "qc",
    "get_anomaly_deals": "anomaly",
    "get_deal_forensic": "anomaly",
    "get_predictions": "predictions",
    "search_transcripts": "transcription",
    "get_call_transcript": "transcription",
    "get_call_pins": "call_pins",
}

TOOL_BADGE_KEYS: Dict[str, str] = {
    "get_reference_data": "reference_data",
    "get_sales_analytics": "sales_analytics",
    "get_stage_analytics": "stage_analytics",
    "get_managers_overview": "managers_overview",
    "get_manager_detail": "manager_detail",
    "search_leads": "search_leads",
    "get_lead_detail": "lead_detail",
    "get_qc_stats_and_calls": "qc_calls",
    "get_qc_call_detail": "qc_call_detail",
    "get_anomaly_deals": "anomaly_deals",
    "get_deal_forensic": "deal_forensic",
    "get_predictions": "predictions",
    "search_transcripts": "transcripts",
    "get_call_transcript": "call_transcript",
    "get_call_pins": "call_pins",
}


def _to_csv(ids: Optional[List[int]]) -> Optional[str]:
    if not ids:
        return None
    clean = [str(int(x)) for x in ids if x is not None]
    return ",".join(clean) if clean else None


def _to_int_list(ids: Optional[List[int]]) -> List[int]:
    if not ids:
        return []
    return [int(x) for x in ids if x is not None]


def _cap_limit(val: Optional[int], default: int = 10) -> int:
    if val is None:
        return default
    try:
        return max(1, min(MAX_LIST_ITEMS, int(val)))
    except (TypeError, ValueError):
        return default


def _iso(val: Any) -> Any:
    if isinstance(val, datetime):
        return val.isoformat()
    return val


async def get_account_ai_capabilities(
    db: AsyncSession,
    account_id: int,
    role: Optional[str],
) -> Dict[str, bool]:
    """Computes effective module availability flags for the user in this account."""
    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        return {
            "qc": False,
            "anomaly": False,
            "predictions": False,
            "chat": False,
            "crm_nodes": False,
            "transcription": False,
            "call_pins": False,
        }

    qc_obj = (
        await db.execute(select(QcSettings).where(QcSettings.account_id == account_id))
    ).scalar_one_or_none()

    qc_en, qc_vis = parse_qc_settings(qc_obj)
    anom_en, anom_vis = parse_module_settings(acc.anomaly_settings)
    pred_en, pred_vis = parse_module_settings(acc.predictions_settings)
    chat_en, chat_vis = parse_module_settings(acc.chat_settings)
    nodes_en, nodes_vis = parse_module_settings(acc.crm_nodes_settings)
    tr_en, tr_vis = parse_module_settings(acc.transcription_settings)
    pins_en, pins_vis = parse_module_settings(acc.call_pins_settings)

    ai_on = bool(acc.ai_enabled)
    return {
        "qc": resolve_module_access(role, ai_on, qc_en, qc_vis, requires_ai=True)[0],
        "anomaly": resolve_module_access(role, ai_on, anom_en, anom_vis, requires_ai=True)[0],
        "predictions": resolve_module_access(role, ai_on, pred_en, pred_vis, requires_ai=True)[0],
        "chat": resolve_module_access(role, ai_on, chat_en, chat_vis, requires_ai=True)[0],
        "crm_nodes": resolve_module_access(role, ai_on, nodes_en, nodes_vis, requires_ai=False)[0],
        "transcription": resolve_module_access(role, ai_on, tr_en, tr_vis, requires_ai=True)[0],
        "call_pins": resolve_module_access(role, ai_on, pins_en, pins_vis, requires_ai=True)[0],
    }


def _common_filter_properties() -> Dict[str, Any]:
    return {
        "pipeline_id": {"type": "INTEGER", "description": "Optional internal pipeline ID"},
        "manager_ids": {
            "type": "ARRAY",
            "items": {"type": "INTEGER"},
            "description": "Optional list of internal manager IDs",
        },
        "tag_ids": {
            "type": "ARRAY",
            "items": {"type": "INTEGER"},
            "description": "Optional list of internal tag IDs",
        },
        "date_from": {"type": "STRING", "description": "Optional start date YYYY-MM-DD"},
        "date_to": {"type": "STRING", "description": "Optional end date YYYY-MM-DD"},
    }


def get_tool_declarations(capabilities: Dict[str, bool]) -> List[Dict[str, Any]]:
    """Builds Gemini functionDeclarations filtered by module availability."""
    common_props = _common_filter_properties()

    declarations: List[Dict[str, Any]] = [
        {
            "name": "get_reference_data",
            "description": "Fetch active pipelines (with stage IDs and names), active sales managers (IDs and names), and active tags for the account. Call this first when you need IDs for names.",
            "parameters": {"type": "OBJECT", "properties": {}},
        },
        {
            "name": "get_sales_analytics",
            "description": "Fetch core sales BI metrics: revenue, won/lost/open lead counts, win rate, average check, top UTM/lead sources, top loss reasons, repeat-customer LTV, and top at-risk open deals.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    **common_props,
                    "status": {
                        "type": "STRING",
                        "description": "Lead status filter: all, open, won, or lost",
                    },
                    "sources": {
                        "type": "STRING",
                        "description": "Optional comma-separated source names",
                    },
                },
            },
        },
        {
            "name": "get_stage_analytics",
            "description": "Fetch stage-by-stage funnel duration, active leads count, passed leads count, stage skips, and won/lost cycle time stats. Omit pipeline_id to inspect all active pipelines.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    **common_props,
                    "status": {
                        "type": "STRING",
                        "description": "Lead status filter: all, open, won, or lost",
                    },
                },
            },
        },
        {
            "name": "get_managers_overview",
            "description": "Fetch team-wide 360-degree manager performance summary: revenue, win rate, deal counts, task discipline (no-task, overdue, stale leads), stage skips, calls telemetry, and available QC/anomaly summaries.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    **common_props,
                    "deal_status": {
                        "type": "STRING",
                        "description": "Lead status filter: all, open, won, or lost",
                    },
                },
            },
        },
        {
            "name": "get_manager_detail",
            "description": "Fetch deep 360-degree profile for one specific manager: timeseries dynamics, list totals, top attention deals, closed deals, tasks, recent calls, and anomalies (if enabled).",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "manager_id": {"type": "INTEGER", "description": "Required internal manager ID"},
                    "pipeline_id": {"type": "INTEGER", "description": "Optional internal pipeline ID"},
                    "tag_ids": common_props["tag_ids"],
                    "deal_status": {"type": "STRING", "description": "Lead status filter: all, open, won, or lost"},
                    "date_from": common_props["date_from"],
                    "date_to": common_props["date_to"],
                },
                "required": ["manager_id"],
            },
        },
        {
            "name": "search_leads",
            "description": "Search CRM leads/deals by name or external AmoCRM ID with optional status, manager, tag, and date filters.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "query": {"type": "STRING", "description": "Optional lead name or external ID substring"},
                    "status": {"type": "STRING", "description": "Optional status: open, won, or lost"},
                    "manager_ids": common_props["manager_ids"],
                    "tag_ids": common_props["tag_ids"],
                    "date_from": common_props["date_from"],
                    "date_to": common_props["date_to"],
                    "limit": {"type": "INTEGER", "description": "Max items to return (1..15, default 10)"},
                },
            },
        },
        {
            "name": "get_lead_detail",
            "description": "Fetch full timeline for a specific lead: metadata, tags, stage transition history, stage skips, and recent CRM tasks.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "lead_id": {"type": "INTEGER", "description": "Required internal lead ID"},
                },
                "required": ["lead_id"],
            },
        },
    ]

    if capabilities.get("qc"):
        declarations.extend([
            {
                "name": "get_qc_stats_and_calls",
                "description": "Fetch AI Quality Control (QC) call audit KPIs, top script violations, per-manager compliance stats, and recent evaluated call records.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        **common_props,
                        "deal_status": {"type": "STRING", "description": "Lead status filter: all, open, won, or lost"},
                        "score_filter": {"type": "STRING", "description": "Score bucket: all, low, med, or high"},
                        "status": {"type": "STRING", "description": "Call evaluation status: all, completed, pending, or failed"},
                        "search": {"type": "STRING", "description": "Optional phone or lead name query"},
                        "limit": {"type": "INTEGER", "description": "Max calls to return (1..15, default 10)"},
                    },
                },
            },
            {
                "name": "get_qc_call_detail",
                "description": "Fetch detailed AI Quality Control breakdown for one call: rule-by-rule evaluation, timestamps, errors, recommendation, and transcript.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "call_id": {"type": "INTEGER", "description": "Required internal call evaluation ID"},
                    },
                    "required": ["call_id"],
                },
            },
        ])

    if capabilities.get("anomaly"):
        declarations.extend([
            {
                "name": "get_anomaly_deals",
                "description": "Fetch lost-deal anomaly audit KPIs, stated vs real loss reasons, manager fault breakdown, and anomalous deal list.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        **common_props,
                        "level": {"type": "STRING", "description": "Anomaly severity: critical, warning, or fair"},
                        "fault": {"type": "STRING", "description": "Manager fault: none, medium, or high"},
                        "is_reviewed": {"type": "BOOLEAN", "description": "Filter by reviewed status"},
                        "search": {"type": "STRING", "description": "Optional lead name or external ID query"},
                        "sort_by": {"type": "STRING", "description": "Sort order: newest, score, or price"},
                        "limit": {"type": "INTEGER", "description": "Max deals to return (1..15, default 10)"},
                    },
                },
            },
            {
                "name": "get_deal_forensic",
                "description": "Fetch full forensic dossier for a lost deal: stated vs real loss reason, pivot point, rescue advice, task idle metrics, stage skips, and call evaluations.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "lead_id": {"type": "INTEGER", "description": "Required internal lead ID"},
                    },
                    "required": ["lead_id"],
                },
            },
        ])

    if capabilities.get("predictions"):
        declarations.append({
            "name": "get_predictions",
            "description": "Fetch predictive sales revenue forecasts, historical win rate, open pipeline potential, and high churn-risk open deals.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "pipeline_id": {"type": "INTEGER", "description": "Optional internal pipeline ID"},
                    "period": {"type": "STRING", "description": "Forecast horizon: month, quarter, or year"},
                },
            },
        })

    if capabilities.get("transcription"):
        declarations.extend([
            {
                "name": "search_transcripts",
                "description": "Search call transcripts by keyword/phrase, phone, manager, direction, language, dictionary tag ID, or date range. Returns preview text, speech metrics, and matched dictionary tags.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "search": {"type": "STRING", "description": "Optional text/phrase/phone/external call ID query"},
                        "status": {"type": "STRING", "description": "Optional transcript status: completed, pending, failed, skipped"},
                        "amo_user_id": {"type": "INTEGER", "description": "Optional internal manager (AmoUser) ID"},
                        "direction": {"type": "STRING", "description": "Optional direction: in or out"},
                        "detected_language": {"type": "STRING", "description": "Optional language code prefix (e.g. ru, uz)"},
                        "tag_id": {"type": "INTEGER", "description": "Optional dictionary speech tag ID"},
                        "date_from": common_props["date_from"],
                        "date_to": common_props["date_to"],
                        "limit": {"type": "INTEGER", "description": "Max items to return (1..15, default 10)"},
                    },
                },
            },
            {
                "name": "get_call_transcript",
                "description": "Fetch full call transcript text (truncated to ~5000 chars), speech metrics, speaker map, detected language, and matched dictionary tags by transcript_id or call_id.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "transcript_id": {"type": "INTEGER", "description": "Internal transcript ID"},
                        "call_id": {"type": "INTEGER", "description": "Internal QC call evaluation ID (used if transcript_id omitted)"},
                    },
                },
            },
        ])

    if capabilities.get("call_pins"):
        declarations.append({
            "name": "get_call_pins",
            "description": "Fetch structured AI call summaries (call pins) filtered by lead_id, call_id, status, or text search.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "lead_id": {"type": "INTEGER", "description": "Optional internal lead ID"},
                    "call_id": {"type": "INTEGER", "description": "Optional internal QC call evaluation ID"},
                    "status": {"type": "STRING", "description": "Optional status: completed, skipped, pending, error"},
                    "search": {"type": "STRING", "description": "Optional search text in title/note/IDs"},
                    "limit": {"type": "INTEGER", "description": "Max items to return (1..15, default 10)"},
                },
            },
        })

    return declarations


def _sync_get_reference_data(account_id: int, user: dict) -> Dict[str, Any]:
    pipes = get_pipelines(account_id, user).get("items", [])
    managers = get_managers(account_id, user).get("items", [])
    tags = get_tags(account_id, user).get("items", [])

    with sync_engine.connect() as conn:
        stage_rows = conn.execute(
            text("""
                SELECT s.id, s.pipeline_id, s.name, s.external_id, s.sort_order
                FROM stages s
                JOIN pipelines p ON p.id = s.pipeline_id
                WHERE p.account_id = :acc_id AND p.is_archived = false AND s.is_archived = false
                ORDER BY s.pipeline_id ASC, s.sort_order ASC, s.id ASC
            """),
            {"acc_id": account_id},
        ).mappings().all()

    stages_by_pipe: Dict[int, List[Dict[str, Any]]] = {}
    for st in stage_rows:
        stages_by_pipe.setdefault(st["pipeline_id"], []).append({
            "id": st["id"],
            "name": st["name"],
            "external_id": st["external_id"],
        })

    return {
        "status": "ok",
        "pipelines": [
            {
                "id": p["id"],
                "name": p["name"],
                "stages": stages_by_pipe.get(p["id"], []),
            }
            for p in pipes
        ],
        "managers": [{"id": m["id"], "name": m["name"]} for m in managers],
        "tags": [{"id": t["id"], "name": t["name"]} for t in tags[:50]],
    }


def _sync_get_sales_analytics(account_id: int, user: dict, args: Dict[str, Any]) -> Dict[str, Any]:
    res = get_detailed_analytics(
        account_id=account_id,
        pipeline_id=args.get("pipeline_id"),
        date_from=args.get("date_from"),
        date_to=args.get("date_to"),
        status=args.get("status"),
        manager_ids=_to_csv(args.get("manager_ids")),
        tag_ids=_to_csv(args.get("tag_ids")),
        sources=args.get("sources"),
        user=user,
    )
    mkt = res.get("marketing") or {}
    losses = res.get("lossesAndLtv") or {}
    return {
        "status": "ok",
        "kpis": res.get("kpis"),
        "top_sources": (mkt.get("utmSources") or [])[:10],
        "top_tags": (mkt.get("tagsBreakdown") or [])[:10],
        "top_loss_reasons": (losses.get("lossReasons") or [])[:10],
        "ltv": losses.get("ltv"),
        "top_risk_deals": [
            {
                "id": rd.get("id"),
                "external_id": rd.get("externalId"),
                "name": rd.get("name"),
                "price": rd.get("price"),
                "stage_name": rd.get("stageName"),
                "manager_name": rd.get("managerName"),
                "idle_days": rd.get("idleDays"),
                "risk_type": rd.get("riskType"),
            }
            for rd in (losses.get("riskDeals") or [])[:12]
        ],
    }


def _sync_get_stage_analytics(account_id: int, user: dict, args: Dict[str, Any]) -> Dict[str, Any]:
    pipe_id = args.get("pipeline_id")
    t_ids = _to_int_list(args.get("tag_ids"))
    m_ids = _to_int_list(args.get("manager_ids"))
    status = args.get("status")
    d_from = args.get("date_from")
    d_to = args.get("date_to")

    if pipe_id:
        res = get_stages_stats(int(pipe_id), t_ids, status, m_ids, d_from, d_to, user)
        return {
            "status": "ok",
            "mode": "single_pipeline",
            "pipeline_id": int(pipe_id),
            "won_stats": res.get("wonStats"),
            "lost_stats": res.get("lostStats"),
            "stages": [
                {
                    "stage_id": s.get("stageId"),
                    "external_id": s.get("externalId"),
                    "name": s.get("name"),
                    "avg_seconds": s.get("avgSecondsActual"),
                    "passed_leads": s.get("leadsCount"),
                    "active_leads": s.get("activeLeadsCount"),
                    "skips_count": s.get("skipsCount"),
                }
                for s in (res.get("items") or [])
            ],
        }

    all_res = get_all_pipelines_stages_stats(account_id, t_ids, status, m_ids, d_from, d_to, user)
    return {
        "status": "ok",
        "mode": "all_pipelines",
        "pipelines": [
            {
                "pipeline_id": p.get("pipelineId"),
                "pipeline_name": p.get("pipelineName"),
                "total_passed_leads": p.get("totalPassedLeads"),
                "total_active_leads": p.get("totalActiveLeads"),
                "won_stats": p.get("wonStats"),
                "lost_stats": p.get("lostStats"),
                "stages": [
                    {
                        "stage_id": s.get("stageId"),
                        "external_id": s.get("externalId"),
                        "name": s.get("name"),
                        "avg_seconds": s.get("avgSecondsActual"),
                        "passed_leads": s.get("leadsCount"),
                        "active_leads": s.get("activeLeadsCount"),
                        "skips_count": s.get("skipsCount"),
                    }
                    for s in (p.get("items") or [])
                ],
            }
            for p in (all_res.get("pipelines") or [])[:10]
        ],
    }


def _sync_search_leads(account_id: int, user: dict, args: Dict[str, Any]) -> Dict[str, Any]:
    limit = _cap_limit(args.get("limit"), default=10)
    res = search_leads(
        account_id=account_id,
        q=str(args.get("query") or ""),
        page=1,
        per_page=limit,
        manager_ids=_to_int_list(args.get("manager_ids")),
        tag_ids=_to_int_list(args.get("tag_ids")),
        status=args.get("status"),
        date_from=args.get("date_from"),
        date_to=args.get("date_to"),
        user=user,
    )
    items = res.get("items") or []
    return {
        "status": "ok",
        "total": res.get("total", len(items)),
        "leads": [
            {
                "id": l.get("id"),
                "external_id": l.get("externalId"),
                "name": l.get("name"),
                "status": l.get("status"),
                "price": l.get("price"),
                "pipeline_name": l.get("pipelineName"),
                "stage_name": l.get("stageName"),
                "manager_name": l.get("managerName"),
                "created_at": _iso(l.get("createdAt")),
            }
            for l in items[:limit]
        ],
    }


def _sync_get_predictions(account_id: int, args: Dict[str, Any]) -> Dict[str, Any]:
    pipe_id = args.get("pipeline_id")
    period = str(args.get("period") or "month")
    with sync_engine.connect() as conn:
        pipe_where = "AND pipeline_id = :p_id" if pipe_id else ""
        params: Dict[str, Any] = {"acc_id": account_id}
        if pipe_id:
            params["p_id"] = int(pipe_id)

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
            params,
        ).mappings().first()

        won_cnt = closed_stats["won_cnt"] if closed_stats else 0
        lost_cnt = closed_stats["lost_cnt"] if closed_stats else 0
        total_closed = won_cnt + lost_cnt
        win_rate = (won_cnt / total_closed) if total_closed > 0 else 0.3
        open_sum = float(closed_stats["open_sum"] if closed_stats else 0.0)
        avg_check = float(closed_stats["avg_check"] if closed_stats else 0.0)
        predicted_won = int(round((closed_stats["open_cnt"] if closed_stats else 0) * win_rate))
        predicted_revenue = round(open_sum * win_rate, 2)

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
                LIMIT 12
            """),
            {"acc_id": account_id},
        ).mappings().all()

    return {
        "status": "ok",
        "period": period,
        "pipeline_id": pipe_id,
        "historical_win_rate_pct": round(win_rate * 100, 1),
        "open_pipeline_value": open_sum,
        "predicted_revenue": predicted_revenue,
        "predicted_won_leads": predicted_won,
        "avg_check": round(avg_check, 2),
        "confidence_score": 85 if total_closed > 50 else 60,
        "high_risk_leads": [
            {
                "id": r["id"],
                "external_id": r["externalId"],
                "name": r["name"],
                "price": r["price"],
                "manager_name": r["managerName"],
                "created_at": _iso(r["createdAt"]),
            }
            for r in risky_leads
        ],
    }


def _compact_manager_overview(data: Dict[str, Any]) -> Dict[str, Any]:
    qc_ok = bool(data.get("qcAvailable"))
    anom_ok = bool(data.get("anomalyAvailable"))
    summary = dict(data.get("summary") or {})
    if not qc_ok:
        summary.pop("avgQcScore", None)
    if not anom_ok:
        summary.pop("totalAnomalies", None)

    managers_out = []
    for m in (data.get("managers") or [])[:25]:
        calls = dict(m.get("calls") or {})
        if not qc_ok:
            for k in (
                "analyzedCalls", "avgScore", "lowScoreCalls",
                "mediumScoreCalls", "highScoreCalls", "compliancePercent",
                "rulesCompliance", "topMistakes",
            ):
                calls.pop(k, None)
        item = {
            "manager_id": m.get("managerId"),
            "manager_name": m.get("managerName"),
            "total_leads": m.get("totalLeads"),
            "open_leads": m.get("openLeads"),
            "won_leads": m.get("wonLeads"),
            "lost_leads": m.get("lostLeads"),
            "win_rate": m.get("winRate"),
            "revenue": m.get("revenue"),
            "revenue_share_pct": m.get("revenueSharePercent"),
            "open_value": m.get("openValue"),
            "lost_value": m.get("lostValue"),
            "avg_check": m.get("avgCheck"),
            "avg_cycle_days": m.get("avgCycleDays"),
            "healthy_leads": m.get("healthyLeads"),
            "no_task_leads": m.get("noTaskLeads"),
            "overdue_tasks_leads": m.get("overdueTasksLeads"),
            "stale_leads": m.get("staleLeads"),
            "tasks_total": m.get("tasksTotal"),
            "tasks_completed": m.get("tasksCompleted"),
            "tasks_overdue": m.get("tasksOverdue"),
            "stage_skips_count": m.get("stageSkipsCount"),
            "fields_fill_pct": m.get("fieldsFillPercent"),
            "top_loss_reasons": (m.get("topLossReasons") or [])[:5],
            "calls": calls,
        }
        if anom_ok and m.get("anomalies") is not None:
            item["anomalies"] = m.get("anomalies")
        managers_out.append(item)

    return {
        "status": "ok",
        "qc_available": qc_ok,
        "anomaly_available": anom_ok,
        "summary": summary,
        "managers": managers_out,
    }


async def execute_tool(
    tool_name: str,
    args: Dict[str, Any],
    *,
    db: AsyncSession,
    account_id: int,
    user: dict,
    capabilities: Dict[str, bool],
) -> Dict[str, Any]:
    """Dispatches an internal AI tool call with strict permission and error handling."""
    required_module = TOOL_MODULE_REQUIREMENTS.get(tool_name)
    if tool_name not in TOOL_MODULE_REQUIREMENTS:
        return {"status": "error", "error": f"Unknown tool: {tool_name}"}
    if required_module and not capabilities.get(required_module):
        return {"status": "forbidden", "reason": "module_disabled", "module": required_module}

    args = args or {}
    try:
        if tool_name == "get_reference_data":
            return await asyncio.to_thread(_sync_get_reference_data, account_id, user)

        if tool_name == "get_sales_analytics":
            return await asyncio.to_thread(_sync_get_sales_analytics, account_id, user, args)

        if tool_name == "get_stage_analytics":
            return await asyncio.to_thread(_sync_get_stage_analytics, account_id, user, args)

        if tool_name == "get_managers_overview":
            raw = await get_managers_overview(
                db,
                account_id,
                user,
                pipeline_id=args.get("pipeline_id"),
                managers=_to_csv(args.get("manager_ids")),
                tags=_to_csv(args.get("tag_ids")),
                deal_status=args.get("deal_status"),
                date_from=args.get("date_from"),
                date_to=args.get("date_to"),
            )
            return _compact_manager_overview(raw)

        if tool_name == "get_manager_detail":
            mgr_id = int(args["manager_id"])
            raw = await get_manager_detail(
                db,
                account_id,
                mgr_id,
                user,
                pipeline_id=args.get("pipeline_id"),
                tags=_to_csv(args.get("tag_ids")),
                deal_status=args.get("deal_status"),
                date_from=args.get("date_from"),
                date_to=args.get("date_to"),
            )
            qc_ok = bool(raw.get("qcAvailable"))
            anom_ok = bool(raw.get("anomalyAvailable"))
            calls_out = []
            for c in (raw.get("calls") or [])[:10]:
                calls_out.append({
                    "id": c.get("id"),
                    "lead_id": c.get("leadId"),
                    "lead_name": c.get("leadName"),
                    "direction": c.get("callDirection"),
                    "call_date": _iso(c.get("callDate")),
                    "duration_sec": c.get("durationSeconds"),
                    "status": c.get("status"),
                    **({"score": c.get("overallScore"), "errors": c.get("errorsList"), "bottleneck": c.get("bottleneck")} if qc_ok else {}),
                })
            res_out: Dict[str, Any] = {
                "status": "ok",
                "manager_id": mgr_id,
                "qc_available": qc_ok,
                "anomaly_available": anom_ok,
                "list_totals": raw.get("listTotals"),
                "timeseries": (raw.get("timeseries") or [])[-12:],
                "attention_deals": (raw.get("attentionDeals") or [])[:10],
                "closed_deals": [
                    {**d, "closedAt": _iso(d.get("closedAt"))}
                    for d in (raw.get("closedDeals") or [])[:10]
                ],
                "tasks": [
                    {**tk, "completeTill": _iso(tk.get("completeTill"))}
                    for tk in (raw.get("tasks") or [])[:10]
                ],
                "calls": calls_out,
            }
            if anom_ok:
                res_out["anomalies"] = (raw.get("anomalies") or [])[:10]
            return res_out

        if tool_name == "search_leads":
            return await asyncio.to_thread(_sync_search_leads, account_id, user, args)

        if tool_name == "get_lead_detail":
            lead_id = int(args["lead_id"])
            hist = await asyncio.to_thread(get_lead_history, lead_id, user)
            task_rows = (
                await db.execute(
                    select(LeadTask)
                    .where(LeadTask.account_id == account_id, LeadTask.lead_id == lead_id)
                    .order_by(LeadTask.complete_till.desc().nullslast(), LeadTask.id.desc())
                    .limit(15)
                )
            ).scalars().all()
            return {
                "status": "ok",
                "lead": hist.get("lead"),
                "history": (hist.get("history") or [])[-20:],
                "skips": (hist.get("skips") or [])[:15],
                "tasks": [
                    {
                        "id": tk.id,
                        "text": tk.text,
                        "is_completed": tk.is_completed,
                        "complete_till": _iso(tk.complete_till),
                    }
                    for tk in task_rows
                ],
            }

        if tool_name == "get_qc_stats_and_calls":
            limit = _cap_limit(args.get("limit"), default=10)
            stats_dto = await fetch_qc_stats(
                db,
                account_id,
                pipeline_id=args.get("pipeline_id"),
                managers=_to_csv(args.get("manager_ids")),
                tags=_to_csv(args.get("tag_ids")),
                deal_status=args.get("deal_status"),
                date_from=args.get("date_from"),
                date_to=args.get("date_to"),
            )
            calls_res = await fetch_qc_calls(
                db,
                account_id,
                page=1,
                limit=limit,
                score_filter=args.get("score_filter"),
                managers=_to_csv(args.get("manager_ids")),
                pipeline_id=args.get("pipeline_id"),
                status=args.get("status"),
                deal_status=args.get("deal_status"),
                tags=_to_csv(args.get("tag_ids")),
                search=args.get("search"),
                date_from=args.get("date_from"),
                date_to=args.get("date_to"),
            )
            stats_dict = stats_dto.model_dump(mode="json")
            calls_out = []
            for item in calls_res.get("items") or []:
                c = item.model_dump(mode="json")
                calls_out.append({
                    "id": c.get("id"),
                    "lead_id": c.get("leadId"),
                    "lead_name": c.get("leadName"),
                    "pipeline_name": c.get("pipelineName"),
                    "manager_name": c.get("managerName"),
                    "direction": c.get("callDirection"),
                    "call_date": c.get("callDate"),
                    "duration_sec": c.get("durationSeconds"),
                    "status": c.get("status"),
                    "score": c.get("overallScore"),
                    "errors": c.get("errorsList"),
                    "bottleneck": c.get("bottleneck"),
                    "summary": c.get("summary"),
                })
            return {
                "status": "ok",
                "stats": {
                    "total_calls": stats_dict.get("totalCalls"),
                    "analyzed_calls": stats_dict.get("analyzedCalls"),
                    "avg_score": stats_dict.get("avgScore"),
                    "total_anomalies": stats_dict.get("totalAnomalies"),
                    "low_score_calls": stats_dict.get("lowScoreCalls"),
                    "high_score_calls": stats_dict.get("highScoreCalls"),
                    "top_mistakes": stats_dict.get("topMistakes"),
                    "managers_stats": (stats_dict.get("managersStats") or [])[:15],
                },
                "total_matching_calls": calls_res.get("total", 0),
                "calls": calls_out,
            }

        if tool_name == "get_qc_call_detail":
            call_id = int(args["call_id"])
            detail = await fetch_qc_call_detail(db, account_id, call_id)
            if not detail:
                return {"status": "not_found", "call_id": call_id}
            d = detail.model_dump(mode="json")
            transcript = d.get("transcript") or ""
            if len(transcript) > 3000:
                transcript = transcript[:3000] + "... [truncated]"
            return {
                "status": "ok",
                "call": {
                    "id": d.get("id"),
                    "lead_id": d.get("leadId"),
                    "lead_name": d.get("leadName"),
                    "pipeline_name": d.get("pipelineName"),
                    "manager_name": d.get("managerName"),
                    "direction": d.get("callDirection"),
                    "call_date": d.get("callDate"),
                    "duration_sec": d.get("durationSeconds"),
                    "status": d.get("status"),
                    "skip_reason": d.get("skipReason"),
                    "score": d.get("overallScore"),
                    "rules_breakdown": d.get("rulesBreakdown"),
                    "errors": d.get("errorsList"),
                    "bottleneck": d.get("bottleneck"),
                    "summary": d.get("summary"),
                    "recommendation": d.get("recommendation"),
                    "transcript_id": d.get("transcriptId"),
                    "speech_metrics": d.get("speechMetrics"),
                    "transcript": transcript or None,
                },
            }

        if tool_name == "get_anomaly_deals":
            limit = _cap_limit(args.get("limit"), default=10)
            stats_dto = await get_anomaly_stats(
                db,
                account_id,
                pipeline_id=args.get("pipeline_id"),
                managers=_to_csv(args.get("manager_ids")),
                tags=_to_csv(args.get("tag_ids")),
                date_from=args.get("date_from"),
                date_to=args.get("date_to"),
            )
            list_dto = await get_anomaly_deals_list(
                db,
                account_id,
                pipeline_id=args.get("pipeline_id"),
                managers=_to_csv(args.get("manager_ids")),
                tags=_to_csv(args.get("tag_ids")),
                date_from=args.get("date_from"),
                date_to=args.get("date_to"),
                anomaly_level=args.get("level"),
                manager_fault=args.get("fault"),
                is_reviewed=args.get("is_reviewed"),
                search=args.get("search"),
                sort_by=args.get("sort_by") or "newest",
                page=1,
                page_size=limit,
            )
            return {
                "status": "ok",
                "stats": stats_dto.model_dump(mode="json"),
                "total": list_dto.total,
                "deals": [item.model_dump(mode="json") for item in list_dto.items],
            }

        if tool_name == "get_deal_forensic":
            lead_id = int(args["lead_id"])
            detail = await get_deal_forensic_detail(db, account_id, lead_id)
            if not detail:
                return {"status": "not_found", "lead_id": lead_id}
            d = detail.model_dump(mode="json")
            d["calls"] = (d.get("calls") or [])[:10]
            d["eventsTimeline"] = (d.get("eventsTimeline") or [])[:20]
            d["stageSkips"] = (d.get("stageSkips") or [])[:15]
            return {"status": "ok", "forensic": d}

        if tool_name == "get_predictions":
            return await asyncio.to_thread(_sync_get_predictions, account_id, args)

        if tool_name == "search_transcripts":
            limit = _cap_limit(args.get("limit"), default=10)
            res = await list_transcripts(
                db,
                account_id=account_id,
                status=args.get("status"),
                search=args.get("search"),
                amo_user_id=args.get("amo_user_id"),
                date_from=args.get("date_from"),
                date_to=args.get("date_to"),
                direction=args.get("direction"),
                detected_language=args.get("detected_language"),
                tag_id=args.get("tag_id"),
                page=1,
                page_size=limit,
            )
            return {
                "status": "ok",
                "total": res.get("total", 0),
                "transcripts": [
                    {
                        "id": it.get("id"),
                        "call_id": it.get("callId"),
                        "external_call_id": it.get("externalCallId"),
                        "lead_id": it.get("leadId"),
                        "lead_name": it.get("leadName"),
                        "manager_name": it.get("managerName"),
                        "direction": it.get("callDirection"),
                        "call_date": it.get("callDate"),
                        "duration_sec": it.get("durationSeconds"),
                        "detected_language": it.get("detectedLanguage"),
                        "status": it.get("status"),
                        "preview": it.get("previewText"),
                        "speech_metrics": it.get("speechMetrics"),
                        "matched_tags": it.get("matchedTags") or [],
                    }
                    for it in (res.get("items") or [])[:limit]
                ],
            }

        if tool_name == "get_call_transcript":
            tr_id = args.get("transcript_id")
            c_id = args.get("call_id")
            if tr_id is None and c_id is None:
                return {"status": "error", "error": "transcript_id or call_id is required"}

            if tr_id is not None:
                target_tid = int(tr_id)
                owner_acc = (
                    await db.execute(
                        select(CallTranscript.account_id).where(CallTranscript.id == target_tid)
                    )
                ).scalar_one_or_none()
                if owner_acc is None or owner_acc != account_id:
                    return {"status": "not_found", "transcript_id": target_tid}
            else:
                target_tid = (
                    await db.execute(
                        select(CallTranscript.id)
                        .where(CallTranscript.account_id == account_id, CallTranscript.call_id == int(c_id))
                        .order_by(CallTranscript.id.desc())
                        .limit(1)
                    )
                ).scalar_one_or_none()
                if target_tid is None:
                    ext_call_id = (
                        await db.execute(
                            select(QcCallEvaluation.external_call_id).where(
                                QcCallEvaluation.id == int(c_id),
                                QcCallEvaluation.account_id == account_id,
                            )
                        )
                    ).scalar_one_or_none()
                    if ext_call_id:
                        target_tid = (
                            await db.execute(
                                select(CallTranscript.id)
                                .where(
                                    CallTranscript.account_id == account_id,
                                    CallTranscript.external_call_id == ext_call_id,
                                )
                                .order_by(CallTranscript.id.desc())
                                .limit(1)
                            )
                        ).scalar_one_or_none()
                if target_tid is None:
                    return {"status": "not_found", "call_id": int(c_id)}

            _, detail = await get_transcript_detail(db, int(target_tid))
            raw_text = detail.get("rawText") or ""
            if len(raw_text) > 5000:
                raw_text = raw_text[:5000] + "... [truncated]"
            return {
                "status": "ok",
                "transcript": {
                    "id": detail.get("id"),
                    "call_id": detail.get("callId"),
                    "external_call_id": detail.get("externalCallId"),
                    "lead_id": detail.get("leadId"),
                    "lead_name": detail.get("leadName"),
                    "manager_name": detail.get("managerName"),
                    "direction": detail.get("callDirection"),
                    "call_date": detail.get("callDate"),
                    "duration_sec": detail.get("durationSeconds"),
                    "detected_language": detail.get("detectedLanguage"),
                    "speaker_map": detail.get("speakerMap"),
                    "speech_metrics": detail.get("speechMetrics"),
                    "matched_tags": detail.get("matchedTags") or [],
                    "raw_text": raw_text or None,
                },
            }

        if tool_name == "get_call_pins":
            limit = _cap_limit(args.get("limit"), default=10)
            filters = [CallPin.account_id == account_id]
            if args.get("lead_id") is not None:
                filters.append(CallPin.lead_id == int(args["lead_id"]))
            if args.get("call_id") is not None:
                filters.append(CallPin.call_id == int(args["call_id"]))
            if args.get("status") and args.get("status") != "all":
                filters.append(CallPin.status == str(args["status"]).strip())
            if args.get("search") and str(args["search"]).strip():
                q = f"%{str(args['search']).strip()}%"
                filters.append(
                    or_(
                        CallPin.title.ilike(q),
                        CallPin.lead_external_id.ilike(q),
                        CallPin.external_call_id.ilike(q),
                        CallPin.formatted_note.ilike(q),
                    )
                )
            rows = (
                await db.execute(
                    select(CallPin)
                    .where(*filters)
                    .order_by(desc(CallPin.created_at), desc(CallPin.id))
                    .limit(limit)
                )
            ).scalars().all()
            return {
                "status": "ok",
                "count": len(rows),
                "pins": [
                    {
                        "id": p.id,
                        "call_id": p.call_id,
                        "lead_id": p.lead_id,
                        "external_call_id": p.external_call_id,
                        "status": p.status,
                        "skip_reason": p.skip_reason,
                        "title": p.title,
                        "is_meaningful": p.is_meaningful,
                        "pin_data": p.pin_data,
                        "formatted_note": (p.formatted_note[:1000] + "…") if (p.formatted_note and len(p.formatted_note) > 1000) else p.formatted_note,
                        "created_at": _iso(p.created_at),
                    }
                    for p in rows
                ],
            }

        return {"status": "error", "error": f"Unhandled tool: {tool_name}"}
    except Exception as exc:
        return {"status": "error", "tool": tool_name, "error": str(exc)}
