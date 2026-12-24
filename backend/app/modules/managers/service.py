import collections
import json
import math
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any, Tuple
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, case, and_, or_, desc, text, true, column
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy import Text

from app.core.module_access import (
    parse_module_settings,
    parse_qc_settings,
    resolve_module_access,
)
from app.models import (
    Account,
    AmoUser,
    Pipeline,
    Stage,
    Lead,
    LeadTag,
    LeadTask,
    LeadStageSkip,
    QcSettings,
    QcRule,
    QcCallEvaluation,
    DealAnomalyAudit,
)
from app.modules.transcription.service import (
    fetch_aggregated_speech_metrics_by_manager,
    fetch_transcript_meta_by_call_ids,
)


def check_account_access(user: dict, account_id: int) -> None:
    if user.get("role") != "admin" and user.get("accountId") != account_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")


def parse_ids_list(raw: Optional[str]) -> List[int]:
    if not raw:
        return []
    return [int(x.strip()) for x in raw.split(",") if x.strip().isdigit()]


def parse_date_param(d_str: Optional[str], is_end: bool = False) -> Optional[datetime]:
    if not d_str or not d_str.strip():
        return None
    d_clean = d_str.strip()
    try:
        if "T" in d_clean:
            dt = datetime.fromisoformat(d_clean.replace("Z", "+00:00"))
        else:
            time_part = "23:59:59.999999+00:00" if is_end else "00:00:00+00:00"
            dt = datetime.fromisoformat(f"{d_clean}T{time_part}")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _parse_json_dict(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _parse_statuses(deal_status: Optional[str]) -> List[str]:
    if not deal_status or deal_status == "all":
        return []
    return [s.strip() for s in deal_status.split(",") if s.strip() in ("open", "won", "lost")]


def _build_lead_crm_url(acc: Account, external_id: Optional[str]) -> Optional[str]:
    if not external_id:
        return None
    return f"https://{acc.subdomain}.{acc.base_domain}/leads/detail/{external_id}"


def _build_manager_call_item(
    row: Any,
    acc: Account,
    manager_name: Optional[str],
    qc_available: bool,
    transcript_meta: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    tm = transcript_meta or {}
    row_tr_id = getattr(row, "transcript_id", None)
    return {
        "id": row.id,
        "leadId": row.lead_id,
        "leadName": row.lead_name,
        "pipelineName": row.pipeline_name,
        "managerName": manager_name,
        "phone": row.phone,
        "callDirection": row.call_direction,
        "callDate": row.call_date,
        "durationSeconds": int(row.duration_seconds or 0),
        "recordingUrl": row.recording_url,
        "status": row.status,
        "skipReason": row.skip_reason if qc_available else None,
        "overallScore": row.overall_score if qc_available else None,
        "errorsList": row.errors_list if qc_available else None,
        "bottleneck": row.bottleneck if qc_available else None,
        "summary": row.summary if qc_available else None,
        "crmUrl": _build_lead_crm_url(acc, row.lead_external_id),
        "transcriptId": row_tr_id or tm.get("transcriptId"),
        "speechMetrics": tm.get("speechMetrics"),
    }


async def _resolve_module_availability(
    db: AsyncSession,
    acc: Account,
    role: Optional[str],
) -> Tuple[bool, int, bool, int]:
    """Определяет доступность и эффективный уровень видимости (1..3) модулей КК и Аномальных сделок."""
    qc_settings = (
        await db.execute(select(QcSettings).where(QcSettings.account_id == acc.id))
    ).scalar_one_or_none()

    qc_enabled, qc_raw_vis = parse_qc_settings(qc_settings)
    qc_available, qc_visibility = resolve_module_access(
        role, bool(acc.ai_enabled), qc_enabled, qc_raw_vis, requires_ai=True
    )

    anom_enabled, anom_raw_vis = parse_module_settings(acc.anomaly_settings)
    anomaly_available, anomaly_visibility = resolve_module_access(
        role, bool(acc.ai_enabled), anom_enabled, anom_raw_vis, requires_ai=True
    )
    return qc_available, qc_visibility, anomaly_available, anomaly_visibility


def _build_lead_conditions(
    account_id: int,
    manager_ids: List[int],
    pipeline_id: Optional[int],
    statuses: List[str],
    tag_ids: List[int],
    d_from: Optional[datetime],
    d_to: Optional[datetime],
) -> List[Any]:
    conds: List[Any] = [
        Lead.account_id == account_id,
        Lead.responsible_user_id.in_(manager_ids),
    ]
    if pipeline_id:
        conds.append(Lead.pipeline_id == pipeline_id)
    if statuses:
        conds.append(Lead.status.in_(statuses))
    if tag_ids:
        conds.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(tag_ids))))
    if d_from:
        conds.append(Lead.crm_created_at >= d_from)
    if d_to:
        conds.append(Lead.crm_created_at <= d_to)
    return conds


def _build_task_conditions(
    account_id: int,
    manager_ids: List[int],
    pipeline_id: Optional[int],
    statuses: List[str],
    tag_ids: List[int],
    d_from: Optional[datetime],
    d_to: Optional[datetime],
) -> List[Any]:
    conds: List[Any] = [
        LeadTask.account_id == account_id,
        LeadTask.responsible_user_id.in_(manager_ids),
    ]
    if d_from:
        conds.append(LeadTask.task_created_at >= d_from)
    if d_to:
        conds.append(LeadTask.task_created_at <= d_to)
    if pipeline_id:
        conds.append(Lead.pipeline_id == pipeline_id)
    if statuses:
        conds.append(Lead.status.in_(statuses))
    if tag_ids:
        conds.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(tag_ids))))
    return conds


def _build_call_conditions(
    account_id: int,
    manager_ids: List[int],
    pipeline_id: Optional[int],
    statuses: List[str],
    tag_ids: List[int],
    d_from: Optional[datetime],
    d_to: Optional[datetime],
) -> List[Any]:
    conds: List[Any] = [
        QcCallEvaluation.account_id == account_id,
        QcCallEvaluation.amo_user_id.in_(manager_ids),
    ]
    if pipeline_id:
        conds.append(or_(QcCallEvaluation.pipeline_id == pipeline_id, Lead.pipeline_id == pipeline_id))
    if statuses:
        conds.append(Lead.status.in_(statuses))
    if tag_ids:
        conds.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(tag_ids))))
    if d_from:
        conds.append(QcCallEvaluation.call_date >= d_from)
    if d_to:
        conds.append(QcCallEvaluation.call_date <= d_to)
    return conds


async def get_managers_overview(
    db: AsyncSession,
    account_id: int,
    user: dict,
    pipeline_id: Optional[int] = None,
    managers: Optional[str] = None,
    tags: Optional[str] = None,
    deal_status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> Dict[str, Any]:
    """Агрегирует 360° профиль всех менеджеров аккаунта напрямую из БД."""
    check_account_access(user, account_id)

    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    qc_available, qc_visibility, anomaly_available, anomaly_visibility = await _resolve_module_availability(
        db, acc, user.get("role")
    )

    m_ids = parse_ids_list(managers)
    t_ids = parse_ids_list(tags)
    statuses = _parse_statuses(deal_status)
    d_from = parse_date_param(date_from, is_end=False)
    d_to = parse_date_param(date_to, is_end=True)

    # 1. Список активных менеджеров AmoCRM аккаунта
    users_stmt = select(AmoUser).where(AmoUser.account_id == account_id, AmoUser.is_archived == False)
    if m_ids:
        users_stmt = users_stmt.where(AmoUser.id.in_(m_ids))
    users_stmt = users_stmt.order_by(AmoUser.name.asc())
    amo_users = (await db.execute(users_stmt)).scalars().all()

    if not amo_users:
        return {
            "accountId": account_id,
            "accountName": acc.subdomain,
            "qcAvailable": qc_available,
            "qcVisibility": qc_visibility,
            "anomalyAvailable": anomaly_available,
            "anomalyVisibility": anomaly_visibility,
            "summary": {
                "managersCount": 0,
                "totalLeads": 0,
                "wonLeads": 0,
                "openLeads": 0,
                "lostLeads": 0,
                "totalRevenue": 0.0,
                "totalOpenValue": 0.0,
                "noTaskLeads": 0,
                "overdueTasksLeads": 0,
                "totalCalls": 0,
                "avgQcScore": 0.0,
                "totalAnomalies": 0,
            },
            "managers": [],
        }

    target_mgr_ids = [u.id for u in amo_users]

    # Общие условия фильтрации по сделкам
    lead_conditions = _build_lead_conditions(
        account_id, target_mgr_ids, pipeline_id, statuses, t_ids, d_from, d_to
    )

    stale_cutoff = datetime.now(timezone.utc) - timedelta(days=14)
    has_custom_fields = case(
        (
            func.jsonb_typeof(Lead.custom_fields) == "array",
            case((func.jsonb_array_length(Lead.custom_fields) > 0, 1)),
        )
    )

    # 2. Агрегация по сделкам (Leads)
    leads_stmt = (
        select(
            Lead.responsible_user_id,
            func.count(Lead.id).label("total_leads"),
            func.count(case((Lead.status == "open", 1))).label("open_leads"),
            func.count(case((Lead.status == "won", 1))).label("won_leads"),
            func.count(case((Lead.status == "lost", 1))).label("lost_leads"),
            func.coalesce(func.sum(case((Lead.status == "won", Lead.price), else_=0)), 0).label("revenue"),
            func.coalesce(func.sum(case((Lead.status == "open", Lead.price), else_=0)), 0).label("open_value"),
            func.coalesce(func.sum(case((Lead.status == "lost", Lead.price), else_=0)), 0).label("lost_value"),
            func.coalesce(
                func.avg(case((and_(Lead.status == "won", Lead.price > 0), Lead.price))),
                0,
            ).label("avg_check"),
            func.coalesce(
                func.avg(
                    case(
                        (
                            and_(
                                Lead.status == "won",
                                Lead.crm_closed_at.isnot(None),
                                Lead.crm_closed_at >= Lead.crm_created_at,
                            ),
                            func.extract("epoch", Lead.crm_closed_at - Lead.crm_created_at) / 86400.0,
                        )
                    )
                ),
                0,
            ).label("avg_cycle_days"),
            func.count(
                case(
                    (
                        and_(
                            Lead.status == "open",
                            Lead.closest_task_at.isnot(None),
                            Lead.closest_task_at < func.now(),
                        ),
                        1,
                    )
                )
            ).label("overdue_tasks_leads"),
            func.count(case((and_(Lead.status == "open", Lead.closest_task_at.is_(None)), 1))).label("no_task_leads"),
            func.count(case((and_(Lead.status == "open", Lead.updated_at < stale_cutoff), 1))).label("stale_leads"),
            func.count(has_custom_fields).label("filled_leads"),
        )
        .where(*lead_conditions)
        .group_by(Lead.responsible_user_id)
    )
    leads_map = {r.responsible_user_id: r for r in (await db.execute(leads_stmt)).all()}

    # 3. Топ-3 причины отказа по каждому менеджеру
    loss_reason_expr = func.coalesce(func.nullif(func.trim(Lead.loss_reason_name), ""), "Причина не указана")
    loss_stmt = (
        select(
            Lead.responsible_user_id,
            loss_reason_expr.label("reason"),
            func.count(Lead.id).label("cnt"),
            func.coalesce(func.sum(Lead.price), 0).label("lost_val"),
        )
        .where(*lead_conditions, Lead.status == "lost")
        .group_by(Lead.responsible_user_id, loss_reason_expr)
        .order_by(Lead.responsible_user_id, desc("cnt"), desc("lost_val"))
    )
    losses_map: Dict[int, List[Dict[str, Any]]] = {}
    for r in (await db.execute(loss_stmt)).all():
        bucket = losses_map.setdefault(r.responsible_user_id, [])
        if len(bucket) < 3:
            bucket.append(
                {
                    "reason": r.reason,
                    "count": int(r.cnt or 0),
                    "lostValue": float(r.lost_val or 0),
                }
            )

    # 4. Задачи (LeadTask)
    task_conditions = _build_task_conditions(
        account_id, target_mgr_ids, pipeline_id, statuses, t_ids, d_from, d_to
    )

    tasks_stmt = select(
        LeadTask.responsible_user_id,
        func.count(LeadTask.id).label("tasks_total"),
        func.count(case((LeadTask.is_completed == True, 1))).label("tasks_completed"),
        func.count(
            case(
                (
                    and_(
                        LeadTask.is_completed == False,
                        LeadTask.complete_till.isnot(None),
                        LeadTask.complete_till < func.now(),
                    ),
                    1,
                )
            )
        ).label("tasks_overdue"),
    ).select_from(LeadTask)
    if pipeline_id or statuses or t_ids:
        tasks_stmt = tasks_stmt.join(Lead, LeadTask.lead_id == Lead.id)
    tasks_stmt = tasks_stmt.where(*task_conditions).group_by(LeadTask.responsible_user_id)
    tasks_map = {r.responsible_user_id: r for r in (await db.execute(tasks_stmt)).all()}

    # 5. Пропуски этапов (LeadStageSkip)
    skips_stmt = (
        select(
            Lead.responsible_user_id,
            func.count(LeadStageSkip.id).label("skips_count"),
        )
        .select_from(LeadStageSkip)
        .join(Lead, LeadStageSkip.lead_id == Lead.id)
        .where(LeadStageSkip.account_id == account_id, *lead_conditions)
        .group_by(Lead.responsible_user_id)
    )
    skips_map = {r.responsible_user_id: int(r.skips_count or 0) for r in (await db.execute(skips_stmt)).all()}

    # 6. Звонки (базовые метаданные всегда + ИИ-оценка при qc_available)
    call_conditions = _build_call_conditions(
        account_id, target_mgr_ids, pipeline_id, statuses, t_ids, d_from, d_to
    )

    calls_stmt = (
        select(
            QcCallEvaluation.amo_user_id,
            func.count(QcCallEvaluation.id).label("total_calls"),
            func.count(case((QcCallEvaluation.call_direction == "in", 1))).label("inbound_calls"),
            func.count(case((QcCallEvaluation.call_direction == "out", 1))).label("outbound_calls"),
            func.count(case((QcCallEvaluation.status == "skipped_not_answered", 1))).label("missed_calls"),
            func.count(
                case(
                    (
                        and_(
                            QcCallEvaluation.status != "skipped_not_answered",
                            QcCallEvaluation.duration_seconds > 0,
                        ),
                        1,
                    )
                )
            ).label("answered_calls"),
            func.coalesce(func.sum(QcCallEvaluation.duration_seconds), 0).label("total_duration_sec"),
            func.coalesce(func.avg(QcCallEvaluation.duration_seconds), 0).label("avg_duration_sec"),
            func.coalesce(
                func.avg(
                    case(
                        (
                            and_(
                                QcCallEvaluation.status != "skipped_not_answered",
                                QcCallEvaluation.duration_seconds > 0,
                            ),
                            QcCallEvaluation.duration_seconds,
                        )
                    )
                ),
                0,
            ).label("answered_avg_duration_sec"),
            func.count(case((QcCallEvaluation.status == "completed", 1))).label("analyzed_calls"),
            func.coalesce(func.avg(case((QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score))), 0).label("avg_score"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score < 50), 1))).label("low_score_calls"),
            func.count(
                case(
                    (
                        and_(
                            QcCallEvaluation.status == "completed",
                            QcCallEvaluation.overall_score >= 50,
                            QcCallEvaluation.overall_score < 75,
                        ),
                        1,
                    )
                )
            ).label("medium_score_calls"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score >= 75), 1))).label("high_score_calls"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*call_conditions)
        .group_by(QcCallEvaluation.amo_user_id)
    )
    calls_map = {r.amo_user_id: r for r in (await db.execute(calls_stmt)).all()}
    speech_by_mgr, _ = await fetch_aggregated_speech_metrics_by_manager(
        db, call_conditions, include_overall=False
    )

    # Разбивка по правилам КК и топ-3 ошибок (только если КК доступен)
    mgr_rules_map: Dict[int, List[Dict[str, Any]]] = {}
    top_mistakes_map: Dict[int, List[Dict[str, Any]]] = {}
    if qc_available:
        rules_stmt = select(QcRule.id, QcRule.title).where(
            QcRule.account_id == account_id,
            QcRule.is_active == True,
        )
        if pipeline_id:
            rules_stmt = rules_stmt.where(or_(QcRule.pipeline_id == pipeline_id, QcRule.pipeline_id.is_(None)))
        rules_stmt = rules_stmt.order_by(QcRule.sort_order.asc(), QcRule.id.asc())
        rules_meta = (await db.execute(rules_stmt)).all()
        rule_order = {r.id: i for i, r in enumerate(rules_meta)}
        rule_titles = {r.id: r.title for r in rules_meta if r.title}
        active_rule_ids = set(rule_order.keys())

        # SQL-агрегация rules_breakdown в PostgreSQL (без выгрузки всех JSONB в Python)
        rb_src = (
            select(
                QcCallEvaluation.amo_user_id.label("amo_user_id"),
                QcCallEvaluation.rules_breakdown.label("rules_breakdown"),
            )
            .select_from(QcCallEvaluation)
            .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
            .where(
                *call_conditions,
                QcCallEvaluation.status == "completed",
                QcCallEvaluation.amo_user_id.isnot(None),
                QcCallEvaluation.rules_breakdown.isnot(None),
                func.jsonb_typeof(QcCallEvaluation.rules_breakdown) == "array",
            )
            .subquery("rb_src")
        )
        rb_elem = func.jsonb_array_elements(rb_src.c.rules_breakdown).table_valued(column("value", JSONB)).alias("rb_elem")
        rb_raw_id = rb_elem.c.value["rule_id"].astext
        rb_raw_title = func.btrim(func.coalesce(rb_elem.c.value["rule_title"].astext, ""))
        rb_raw_passed = func.lower(func.btrim(func.coalesce(rb_elem.c.value["passed"].astext, "")))
        rb_raw_status = func.lower(func.btrim(func.coalesce(rb_elem.c.value["status"].astext, "")))
        rb_stmt = (
            select(
                rb_src.c.amo_user_id,
                rb_raw_id.label("raw_id"),
                rb_raw_title.label("raw_title"),
                func.count().label("total_cnt"),
                func.count(case((rb_raw_passed.in_(("true", "1", "yes")), 1))).label("passed_cnt"),
            )
            .select_from(rb_src.join(rb_elem, true()))
            .where(
                func.jsonb_typeof(rb_elem.c.value) == "object",
                rb_raw_passed.in_(("true", "1", "yes", "false", "0", "no")),
                rb_raw_status != "na",
            )
            .group_by(rb_src.c.amo_user_id, rb_raw_id, rb_raw_title)
        )
        agg_rules: Dict[int, Dict[str, Dict[str, Any]]] = {}
        for uid, raw_id, raw_title, total_cnt, passed_cnt in (await db.execute(rb_stmt)).all():
            if not uid:
                continue
            parsed_id: Optional[int] = int(raw_id) if (raw_id and raw_id.isdigit() and int(raw_id) > 0) else None
            title_clean = str(raw_title or "").strip()

            if active_rule_ids:
                if parsed_id is None or parsed_id not in active_rule_ids:
                    continue
                key = f"id:{parsed_id}"
                title = rule_titles.get(parsed_id) or title_clean or f"Правило #{parsed_id}"
                sort_idx = rule_order[parsed_id]
            else:
                if not title_clean:
                    continue
                key = f"title:{title_clean.lower()}"
                title = title_clean
                bucket_tmp = agg_rules.setdefault(uid, {})
                sort_idx = 100000 + len(bucket_tmp)

            bucket = agg_rules.setdefault(uid, {})
            entry = bucket.setdefault(
                key,
                {"ruleId": parsed_id, "ruleTitle": title, "passed": 0, "total": 0, "sortIdx": sort_idx},
            )
            entry["total"] += int(total_cnt or 0)
            entry["passed"] += int(passed_cnt or 0)

        for uid, bucket in agg_rules.items():
            sorted_vals = sorted(bucket.values(), key=lambda x: (x["sortIdx"], x["ruleTitle"].lower()))
            mgr_rules_map[uid] = [
                {
                    "ruleId": v["ruleId"],
                    "ruleTitle": v["ruleTitle"],
                    "passedCount": v["passed"],
                    "totalCount": v["total"],
                    "compliancePercent": round((v["passed"] / v["total"]) * 100, 1) if v["total"] > 0 else 0.0,
                }
                for v in sorted_vals
            ]

        # SQL-агрегация топ-3 ошибок в PostgreSQL (без выгрузки всех errors_list в Python)
        err_src = (
            select(
                QcCallEvaluation.amo_user_id.label("amo_user_id"),
                QcCallEvaluation.errors_list.label("errors_list"),
            )
            .select_from(QcCallEvaluation)
            .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
            .where(
                *call_conditions,
                QcCallEvaluation.status == "completed",
                QcCallEvaluation.amo_user_id.isnot(None),
                QcCallEvaluation.errors_list.isnot(None),
                func.jsonb_typeof(QcCallEvaluation.errors_list) == "array",
            )
            .subquery("err_src")
        )
        err_elem = func.jsonb_array_elements_text(err_src.c.errors_list).table_valued(column("value", Text)).alias("err_elem")
        err_txt = func.btrim(err_elem.c.value)
        err_counts = (
            select(
                err_src.c.amo_user_id.label("amo_user_id"),
                err_txt.label("mistake"),
                func.count().label("cnt"),
            )
            .select_from(err_src.join(err_elem, true()))
            .where(err_elem.c.value.isnot(None), err_txt != "")
            .group_by(err_src.c.amo_user_id, err_txt)
            .subquery("err_counts")
        )
        err_ranked = (
            select(
                err_counts.c.amo_user_id,
                err_counts.c.mistake,
                err_counts.c.cnt,
                func.row_number().over(
                    partition_by=err_counts.c.amo_user_id,
                    order_by=(err_counts.c.cnt.desc(), err_counts.c.mistake.asc()),
                ).label("rn"),
            )
            .subquery("err_ranked")
        )
        err_stmt = (
            select(err_ranked.c.amo_user_id, err_ranked.c.mistake, err_ranked.c.cnt)
            .where(err_ranked.c.rn <= 3)
            .order_by(err_ranked.c.amo_user_id.asc(), err_ranked.c.rn.asc())
        )
        for uid, mistake, cnt in (await db.execute(err_stmt)).all():
            top_mistakes_map.setdefault(uid, []).append({"mistake": mistake, "count": int(cnt or 0)})

    # 7. Аномальные сделки (только если модуль Аномальные сделки доступен)
    anomaly_map: Dict[int, Any] = {}
    if anomaly_available:
        anom_stmt = (
            select(
                Lead.responsible_user_id,
                func.count(case((DealAnomalyAudit.anomaly_level.in_(["critical", "warning"]), 1))).label("anomaly_count"),
                func.count(case((DealAnomalyAudit.anomaly_level == "critical", 1))).label("critical_count"),
                func.count(case((DealAnomalyAudit.anomaly_level == "warning", 1))).label("warning_count"),
                func.coalesce(
                    func.sum(
                        case(
                            (DealAnomalyAudit.anomaly_level.in_(["critical", "warning"]), Lead.price),
                            else_=0,
                        )
                    ),
                    0,
                ).label("anomaly_lost_value"),
                func.count(
                    case(
                        (
                            and_(
                                DealAnomalyAudit.anomaly_level.in_(["critical", "warning"]),
                                DealAnomalyAudit.manager_fault != "none",
                            ),
                            1,
                        )
                    )
                ).label("manager_fault_count"),
            )
            .select_from(DealAnomalyAudit)
            .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
            .where(DealAnomalyAudit.account_id == account_id, *lead_conditions)
            .group_by(Lead.responsible_user_id)
        )
        anomaly_map = {r.responsible_user_id: r for r in (await db.execute(anom_stmt)).all()}

    # 8. Сборка итогового списка менеджеров и командной сводки
    total_dept_revenue = sum(float(leads_map[u.id].revenue or 0) for u in amo_users if u.id in leads_map)
    items: List[Dict[str, Any]] = []

    sum_leads = 0
    sum_won = 0
    sum_open = 0
    sum_lost = 0
    sum_open_val = 0.0
    sum_no_task = 0
    sum_overdue = 0
    sum_calls = 0
    sum_analyzed = 0
    sum_weighted_score = 0.0
    sum_anomalies = 0

    for u in amo_users:
        lr = leads_map.get(u.id)
        tr = tasks_map.get(u.id)
        cr = calls_map.get(u.id)
        ar = anomaly_map.get(u.id) if anomaly_available else None

        tot_l = int(lr.total_leads or 0) if lr else 0
        open_l = int(lr.open_leads or 0) if lr else 0
        won_l = int(lr.won_leads or 0) if lr else 0
        lost_l = int(lr.lost_leads or 0) if lr else 0
        closed_l = won_l + lost_l
        rev = float(lr.revenue or 0) if lr else 0.0
        open_v = float(lr.open_value or 0) if lr else 0.0
        lost_v = float(lr.lost_value or 0) if lr else 0.0
        no_task = int(lr.no_task_leads or 0) if lr else 0
        overdue_l = int(lr.overdue_tasks_leads or 0) if lr else 0
        healthy_l = max(0, open_l - no_task - overdue_l)
        stale_l = int(lr.stale_leads or 0) if lr else 0
        filled_l = int(lr.filled_leads or 0) if lr else 0

        tot_c = int(cr.total_calls or 0) if cr else 0
        analyzed_c = int(cr.analyzed_calls or 0) if (cr and qc_available) else 0
        avg_sc = round(float(cr.avg_score or 0), 1) if (cr and qc_available) else 0.0
        high_c = int(cr.high_score_calls or 0) if (cr and qc_available) else 0
        medium_c = int(cr.medium_score_calls or 0) if (cr and qc_available) else 0
        low_c = int(cr.low_score_calls or 0) if (cr and qc_available) else 0

        calls_dto: Dict[str, Any] = {
            "totalCalls": tot_c,
            "inboundCalls": int(cr.inbound_calls or 0) if cr else 0,
            "outboundCalls": int(cr.outbound_calls or 0) if cr else 0,
            "missedCalls": int(cr.missed_calls or 0) if cr else 0,
            "answeredCalls": int(cr.answered_calls or 0) if cr else 0,
            "totalDurationSec": int(cr.total_duration_sec or 0) if cr else 0,
            "avgDurationSec": int(cr.avg_duration_sec or 0) if cr else 0,
            "answeredAvgDurationSec": int(cr.answered_avg_duration_sec or 0) if cr else 0,
            "analyzedCalls": analyzed_c,
            "avgScore": avg_sc,
            "lowScoreCalls": low_c,
            "mediumScoreCalls": medium_c,
            "highScoreCalls": high_c,
            "compliancePercent": round((high_c / analyzed_c) * 100, 1) if analyzed_c > 0 else 0.0,
            "rulesCompliance": mgr_rules_map.get(u.id, []) if qc_available else [],
            "topMistakes": top_mistakes_map.get(u.id, []) if qc_available else [],
            "speechMetrics": speech_by_mgr.get(u.id),
        }

        anomalies_dto: Optional[Dict[str, Any]] = None
        if anomaly_available:
            anom_cnt = int(ar.anomaly_count or 0) if ar else 0
            anomalies_dto = {
                "anomalyDealsCount": anom_cnt,
                "criticalCount": int(ar.critical_count or 0) if ar else 0,
                "warningCount": int(ar.warning_count or 0) if ar else 0,
                "anomalyLostValue": float(ar.anomaly_lost_value or 0) if ar else 0.0,
                "managerFaultCount": int(ar.manager_fault_count or 0) if ar else 0,
            }
            sum_anomalies += anom_cnt

        sum_leads += tot_l
        sum_won += won_l
        sum_open += open_l
        sum_lost += lost_l
        sum_open_val += open_v
        sum_no_task += no_task
        sum_overdue += overdue_l
        sum_calls += tot_c
        sum_analyzed += analyzed_c
        sum_weighted_score += avg_sc * analyzed_c

        items.append(
            {
                "managerId": u.id,
                "managerName": u.name,
                "email": u.email,
                "totalLeads": tot_l,
                "openLeads": open_l,
                "closedLeads": closed_l,
                "wonLeads": won_l,
                "lostLeads": lost_l,
                "winRate": round((won_l / closed_l) * 100, 1) if closed_l > 0 else 0.0,
                "revenue": rev,
                "revenueSharePercent": round((rev / total_dept_revenue) * 100, 1) if total_dept_revenue > 0 else 0.0,
                "openValue": open_v,
                "lostValue": lost_v,
                "avgCheck": round(float(lr.avg_check or 0), 2) if lr else 0.0,
                "avgCycleDays": round(float(lr.avg_cycle_days or 0), 1) if lr else 0.0,
                "topLossReasons": losses_map.get(u.id, []),
                "healthyLeads": healthy_l,
                "noTaskLeads": no_task,
                "overdueTasksLeads": overdue_l,
                "staleLeads": stale_l,
                "tasksTotal": int(tr.tasks_total or 0) if tr else 0,
                "tasksCompleted": int(tr.tasks_completed or 0) if tr else 0,
                "tasksOverdue": int(tr.tasks_overdue or 0) if tr else 0,
                "stageSkipsCount": skips_map.get(u.id, 0),
                "fieldsFillPercent": round((filled_l / tot_l) * 100, 1) if tot_l > 0 else 0.0,
                "calls": calls_dto,
                "anomalies": anomalies_dto,
            }
        )

    # Сортируем: по выручке, успешным сделкам, общему числу сделок, звонкам
    items.sort(key=lambda m: (-m["revenue"], -m["wonLeads"], -m["totalLeads"], -m["calls"]["totalCalls"], m["managerName"]))

    return {
        "accountId": account_id,
        "accountName": acc.subdomain,
        "qcAvailable": qc_available,
        "qcVisibility": qc_visibility,
        "anomalyAvailable": anomaly_available,
        "anomalyVisibility": anomaly_visibility,
        "summary": {
            "managersCount": len(items),
            "totalLeads": sum_leads,
            "wonLeads": sum_won,
            "openLeads": sum_open,
            "lostLeads": sum_lost,
            "totalRevenue": total_dept_revenue,
            "totalOpenValue": sum_open_val,
            "noTaskLeads": sum_no_task,
            "overdueTasksLeads": sum_overdue,
            "totalCalls": sum_calls,
            "avgQcScore": round(sum_weighted_score / sum_analyzed, 1) if sum_analyzed > 0 else 0.0,
            "totalAnomalies": sum_anomalies,
        },
        "managers": items,
    }


DEFAULT_TAB_PAGE_LIMIT = 25
VALID_MANAGER_TABS = ("attention", "tasks", "closed", "calls", "anomalies")


async def _load_manager_context(
    db: AsyncSession,
    account_id: int,
    manager_id: int,
    user: dict,
    pipeline_id: Optional[int],
    tags: Optional[str],
    deal_status: Optional[str],
    date_from: Optional[str],
    date_to: Optional[str],
) -> Dict[str, Any]:
    check_account_access(user, account_id)

    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    amo_user = (
        await db.execute(
            select(AmoUser).where(AmoUser.id == manager_id, AmoUser.account_id == account_id)
        )
    ).scalar_one_or_none()
    if not amo_user:
        raise HTTPException(status_code=404, detail="Manager not found")

    qc_available, qc_visibility, anomaly_available, anomaly_visibility = await _resolve_module_availability(
        db, acc, user.get("role")
    )

    t_ids = parse_ids_list(tags)
    statuses = _parse_statuses(deal_status)
    d_from = parse_date_param(date_from, is_end=False)
    d_to = parse_date_param(date_to, is_end=True)
    target_mgr_ids = [manager_id]

    return {
        "acc": acc,
        "amo_user": amo_user,
        "qc_available": qc_available,
        "qc_visibility": qc_visibility,
        "anomaly_available": anomaly_available,
        "anomaly_visibility": anomaly_visibility,
        "t_ids": t_ids,
        "statuses": statuses,
        "d_from": d_from,
        "d_to": d_to,
        "lead_conditions": _build_lead_conditions(
            account_id, target_mgr_ids, pipeline_id, statuses, t_ids, d_from, d_to
        ),
        "task_conditions": _build_task_conditions(
            account_id, target_mgr_ids, pipeline_id, statuses, t_ids, d_from, d_to
        ),
        "call_conditions": _build_call_conditions(
            account_id, target_mgr_ids, pipeline_id, statuses, t_ids, d_from, d_to
        ),
    }


async def _fetch_attention_deals(
    db: AsyncSession,
    acc: Account,
    lead_conditions: List[Any],
    now_utc: datetime,
    stale_cutoff: datetime,
    page: int = 1,
    limit: int = DEFAULT_TAB_PAGE_LIMIT,
) -> Tuple[int, List[Dict[str, Any]]]:
    where_conds = [
        *lead_conditions,
        Lead.status == "open",
        or_(
            Lead.closest_task_at.is_(None),
            Lead.closest_task_at < func.now(),
            Lead.updated_at < stale_cutoff,
        ),
    ]
    total = int((await db.execute(select(func.count(Lead.id)).where(*where_conds))).scalar() or 0)
    offset = (page - 1) * limit
    stmt = (
        select(
            Lead.id,
            Lead.external_id,
            Lead.name,
            Lead.price,
            Lead.closest_task_at,
            Lead.updated_at,
            Pipeline.name.label("pipeline_name"),
            Stage.name.label("stage_name"),
        )
        .select_from(Lead)
        .outerjoin(Pipeline, Lead.pipeline_id == Pipeline.id)
        .outerjoin(Stage, Lead.current_stage_id == Stage.id)
        .where(*where_conds)
        .order_by(Lead.price.desc().nullslast(), Lead.updated_at.asc())
        .limit(limit)
        .offset(offset)
    )
    items: List[Dict[str, Any]] = []
    for row in (await db.execute(stmt)).all():
        closest_at = _ensure_utc(row.closest_task_at)
        updated_at = _ensure_utc(row.updated_at) or now_utc
        if closest_at is None:
            risk_type = "no_task"
        elif closest_at < now_utc:
            risk_type = "overdue_task"
        else:
            risk_type = "stale_deal"
        idle_days = round(max(0.0, (now_utc - updated_at).total_seconds() / 86400.0), 1)
        items.append(
            {
                "id": row.id,
                "externalId": row.external_id,
                "name": row.name or f"Сделка #{row.external_id}",
                "price": float(row.price or 0),
                "pipelineName": row.pipeline_name,
                "stageName": row.stage_name,
                "riskType": risk_type,
                "idleDays": idle_days,
                "closestTaskAt": row.closest_task_at,
                "crmUrl": _build_lead_crm_url(acc, row.external_id) or "",
            }
        )
    return total, items


async def _fetch_closed_deals(
    db: AsyncSession,
    acc: Account,
    lead_conditions: List[Any],
    page: int = 1,
    limit: int = DEFAULT_TAB_PAGE_LIMIT,
) -> Tuple[int, List[Dict[str, Any]]]:
    where_conds = [*lead_conditions, Lead.status.in_(["won", "lost"])]
    total = int((await db.execute(select(func.count(Lead.id)).where(*where_conds))).scalar() or 0)
    offset = (page - 1) * limit
    stmt = (
        select(
            Lead.id,
            Lead.external_id,
            Lead.name,
            Lead.status,
            Lead.price,
            Lead.loss_reason_name,
            Lead.crm_created_at,
            Lead.crm_closed_at,
            Lead.updated_at,
        )
        .where(*where_conds)
        .order_by(func.coalesce(Lead.crm_closed_at, Lead.updated_at).desc())
        .limit(limit)
        .offset(offset)
    )
    items: List[Dict[str, Any]] = []
    for row in (await db.execute(stmt)).all():
        created_at = _ensure_utc(row.crm_created_at)
        closed_at = _ensure_utc(row.crm_closed_at)
        cycle_days = 0.0
        if created_at and closed_at and closed_at >= created_at:
            cycle_days = round((closed_at - created_at).total_seconds() / 86400.0, 1)
        loss_reason = (row.loss_reason_name or "").strip() or None
        items.append(
            {
                "id": row.id,
                "externalId": row.external_id,
                "name": row.name or f"Сделка #{row.external_id}",
                "status": row.status,
                "price": float(row.price or 0),
                "lossReason": loss_reason,
                "cycleDays": cycle_days,
                "closedAt": row.crm_closed_at or row.updated_at,
                "crmUrl": _build_lead_crm_url(acc, row.external_id) or "",
            }
        )
    return total, items


async def _fetch_tasks(
    db: AsyncSession,
    acc: Account,
    task_conditions: List[Any],
    pipeline_id: Optional[int],
    statuses: List[str],
    t_ids: List[int],
    now_utc: datetime,
    page: int = 1,
    limit: int = DEFAULT_TAB_PAGE_LIMIT,
) -> Tuple[int, List[Dict[str, Any]]]:
    join_inner = bool(pipeline_id or statuses or t_ids)
    count_stmt = select(func.count(LeadTask.id)).select_from(LeadTask)
    if join_inner:
        count_stmt = count_stmt.join(Lead, LeadTask.lead_id == Lead.id)
    total = int((await db.execute(count_stmt.where(*task_conditions))).scalar() or 0)

    offset = (page - 1) * limit
    stmt = (
        select(
            LeadTask.id,
            LeadTask.lead_id,
            LeadTask.lead_external_id,
            LeadTask.text,
            LeadTask.is_completed,
            LeadTask.complete_till,
            Lead.external_id.label("joined_lead_external_id"),
            Lead.name.label("lead_name"),
        )
        .select_from(LeadTask)
    )
    if join_inner:
        stmt = stmt.join(Lead, LeadTask.lead_id == Lead.id)
    else:
        stmt = stmt.outerjoin(Lead, LeadTask.lead_id == Lead.id)
    stmt = (
        stmt.where(*task_conditions)
        .order_by(LeadTask.is_completed.asc(), LeadTask.complete_till.asc().nullslast())
        .limit(limit)
        .offset(offset)
    )
    items: List[Dict[str, Any]] = []
    for row in (await db.execute(stmt)).all():
        complete_till = _ensure_utc(row.complete_till)
        is_completed = bool(row.is_completed)
        is_overdue = bool(not is_completed and complete_till is not None and complete_till < now_utc)
        eff_ext_id = row.joined_lead_external_id or row.lead_external_id
        items.append(
            {
                "id": row.id,
                "leadId": row.lead_id,
                "leadExternalId": eff_ext_id,
                "leadName": row.lead_name,
                "text": row.text or "",
                "isCompleted": is_completed,
                "isOverdue": is_overdue,
                "completeTill": row.complete_till,
                "crmUrl": _build_lead_crm_url(acc, eff_ext_id),
            }
        )
    return total, items


async def _fetch_calls(
    db: AsyncSession,
    acc: Account,
    manager_name: Optional[str],
    call_conditions: List[Any],
    qc_available: bool,
    page: int = 1,
    limit: int = DEFAULT_TAB_PAGE_LIMIT,
    score_filter: Optional[str] = None,
) -> Tuple[int, List[Dict[str, Any]]]:
    eff_conditions = list(call_conditions)
    if qc_available and score_filter in ("low", "medium", "high"):
        eff_conditions.append(QcCallEvaluation.status == "completed")
        eff_conditions.append(QcCallEvaluation.overall_score.isnot(None))
        if score_filter == "low":
            eff_conditions.append(QcCallEvaluation.overall_score < 50)
        elif score_filter == "medium":
            eff_conditions.append(QcCallEvaluation.overall_score >= 50)
            eff_conditions.append(QcCallEvaluation.overall_score < 75)
        else:
            eff_conditions.append(QcCallEvaluation.overall_score >= 75)

    count_stmt = (
        select(func.count(QcCallEvaluation.id))
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*eff_conditions)
    )
    total = int((await db.execute(count_stmt)).scalar() or 0)

    offset = (page - 1) * limit
    stmt = (
        select(
            QcCallEvaluation.id,
            QcCallEvaluation.account_id,
            QcCallEvaluation.external_call_id,
            QcCallEvaluation.transcript_id,
            QcCallEvaluation.lead_id,
            QcCallEvaluation.phone,
            QcCallEvaluation.call_direction,
            QcCallEvaluation.call_date,
            QcCallEvaluation.duration_seconds,
            QcCallEvaluation.recording_url,
            QcCallEvaluation.status,
            QcCallEvaluation.skip_reason,
            QcCallEvaluation.overall_score,
            QcCallEvaluation.errors_list,
            QcCallEvaluation.bottleneck,
            QcCallEvaluation.summary,
            Lead.external_id.label("lead_external_id"),
            Lead.name.label("lead_name"),
            Pipeline.name.label("pipeline_name"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(Pipeline, Pipeline.id == func.coalesce(QcCallEvaluation.pipeline_id, Lead.pipeline_id))
        .where(*eff_conditions)
        .order_by(QcCallEvaluation.call_date.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(stmt)).all()
    tr_meta_map = await fetch_transcript_meta_by_call_ids(
        db, [(r.id, r.account_id, r.external_call_id) for r in rows]
    )
    items = [
        _build_manager_call_item(row, acc, manager_name, qc_available, tr_meta_map.get(row.id))
        for row in rows
    ]
    return total, items


async def _fetch_anomalies(
    db: AsyncSession,
    acc: Account,
    account_id: int,
    lead_conditions: List[Any],
    anomaly_available: bool,
    page: int = 1,
    limit: int = DEFAULT_TAB_PAGE_LIMIT,
) -> Tuple[int, List[Dict[str, Any]]]:
    if not anomaly_available:
        return 0, []

    where_conds = [
        DealAnomalyAudit.account_id == account_id,
        *lead_conditions,
        DealAnomalyAudit.anomaly_level.in_(["critical", "warning"]),
    ]
    count_stmt = (
        select(func.count(DealAnomalyAudit.id))
        .select_from(DealAnomalyAudit)
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(*where_conds)
    )
    total = int((await db.execute(count_stmt)).scalar() or 0)

    offset = (page - 1) * limit
    stmt = (
        select(
            DealAnomalyAudit.id,
            DealAnomalyAudit.lead_id,
            DealAnomalyAudit.anomaly_level,
            DealAnomalyAudit.anomaly_score,
            DealAnomalyAudit.stated_loss_reason,
            DealAnomalyAudit.real_loss_reason,
            DealAnomalyAudit.manager_fault,
            DealAnomalyAudit.forensic_summary,
            Lead.external_id.label("lead_external_id"),
            Lead.name.label("lead_name"),
            Lead.price.label("price"),
        )
        .select_from(DealAnomalyAudit)
        .join(Lead, DealAnomalyAudit.lead_id == Lead.id)
        .where(*where_conds)
        .order_by(DealAnomalyAudit.anomaly_score.desc())
        .limit(limit)
        .offset(offset)
    )
    items: List[Dict[str, Any]] = []
    for row in (await db.execute(stmt)).all():
        items.append(
            {
                "id": row.id,
                "leadId": row.lead_id,
                "leadExternalId": row.lead_external_id,
                "leadName": row.lead_name or f"Сделка #{row.lead_external_id}",
                "price": float(row.price or 0),
                "anomalyLevel": row.anomaly_level,
                "anomalyScore": int(row.anomaly_score or 0),
                "statedLossReason": row.stated_loss_reason,
                "realLossReason": row.real_loss_reason,
                "managerFault": row.manager_fault or "none",
                "forensicSummary": row.forensic_summary,
                "crmUrl": _build_lead_crm_url(acc, row.lead_external_id) or "",
            }
        )
    return total, items


async def get_manager_detail(
    db: AsyncSession,
    account_id: int,
    manager_id: int,
    user: dict,
    pipeline_id: Optional[int] = None,
    tags: Optional[str] = None,
    deal_status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> Dict[str, Any]:
    """Возвращает детализацию по менеджеру: таймсерия, первые страницы списков и реальные счётчики вкладок."""
    ctx = await _load_manager_context(
        db, account_id, manager_id, user, pipeline_id, tags, deal_status, date_from, date_to
    )
    acc: Account = ctx["acc"]
    amo_user: AmoUser = ctx["amo_user"]
    qc_available: bool = ctx["qc_available"]
    qc_visibility: int = ctx["qc_visibility"]
    anomaly_available: bool = ctx["anomaly_available"]
    anomaly_visibility: int = ctx["anomaly_visibility"]
    t_ids: List[int] = ctx["t_ids"]
    statuses: List[str] = ctx["statuses"]
    d_from: Optional[datetime] = ctx["d_from"]
    d_to: Optional[datetime] = ctx["d_to"]
    lead_conditions: List[Any] = ctx["lead_conditions"]
    task_conditions: List[Any] = ctx["task_conditions"]
    call_conditions: List[Any] = ctx["call_conditions"]

    now_utc = datetime.now(timezone.utc)
    stale_cutoff = now_utc - timedelta(days=14)

    # 1. Динамика (Timeseries): по дням если <= 35 дней, иначе по месяцам
    is_daily = bool(d_from and d_to and (d_to - d_from).days <= 35)
    trunc_unit = "day" if is_daily else "month"
    date_fmt = "YYYY-MM-DD" if is_daily else "YYYY-MM"

    lead_period_expr = func.to_char(func.date_trunc(trunc_unit, Lead.crm_created_at), date_fmt)
    ts_leads_stmt = (
        select(
            lead_period_expr.label("period"),
            func.count(Lead.id).label("total_leads"),
            func.count(case((Lead.status == "won", 1))).label("won_leads"),
            func.count(case((Lead.status == "lost", 1))).label("lost_leads"),
            func.coalesce(func.sum(case((Lead.status == "won", Lead.price), else_=0)), 0).label("revenue"),
        )
        .where(*lead_conditions)
        .group_by(text("period"))
    )

    call_period_expr = func.to_char(func.date_trunc(trunc_unit, QcCallEvaluation.call_date), date_fmt)
    ts_calls_stmt = (
        select(
            call_period_expr.label("period"),
            func.count(QcCallEvaluation.id).label("calls_count"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*call_conditions)
        .group_by(text("period"))
    )

    ts_map: Dict[str, Dict[str, Any]] = {}
    for row in (await db.execute(ts_leads_stmt)).all():
        if not row.period:
            continue
        ts_map[row.period] = {
            "period": row.period,
            "totalLeads": int(row.total_leads or 0),
            "wonLeads": int(row.won_leads or 0),
            "lostLeads": int(row.lost_leads or 0),
            "revenue": float(row.revenue or 0),
            "callsCount": 0,
        }

    for row in (await db.execute(ts_calls_stmt)).all():
        if not row.period:
            continue
        bucket = ts_map.setdefault(
            row.period,
            {
                "period": row.period,
                "totalLeads": 0,
                "wonLeads": 0,
                "lostLeads": 0,
                "revenue": 0.0,
                "callsCount": 0,
            },
        )
        bucket["callsCount"] = int(row.calls_count or 0)

    timeseries = [ts_map[k] for k in sorted(ts_map.keys())]

    # 2–6. Первые страницы списков и реальные COUNT(*) для всех 5 вкладок
    attention_total, attention_deals = await _fetch_attention_deals(
        db, acc, lead_conditions, now_utc, stale_cutoff, page=1, limit=DEFAULT_TAB_PAGE_LIMIT
    )
    closed_total, closed_deals = await _fetch_closed_deals(
        db, acc, lead_conditions, page=1, limit=DEFAULT_TAB_PAGE_LIMIT
    )
    tasks_total, tasks = await _fetch_tasks(
        db, acc, task_conditions, pipeline_id, statuses, t_ids, now_utc, page=1, limit=DEFAULT_TAB_PAGE_LIMIT
    )
    calls_total, calls = await _fetch_calls(
        db, acc, amo_user.name, call_conditions, qc_available, page=1, limit=DEFAULT_TAB_PAGE_LIMIT
    )
    anomalies_total, anomalies = await _fetch_anomalies(
        db, acc, account_id, lead_conditions, anomaly_available, page=1, limit=DEFAULT_TAB_PAGE_LIMIT
    )

    return {
        "accountId": account_id,
        "managerId": manager_id,
        "qcAvailable": qc_available,
        "qcVisibility": qc_visibility,
        "anomalyAvailable": anomaly_available,
        "anomalyVisibility": anomaly_visibility,
        "timeseries": timeseries,
        "listTotals": {
            "attention": attention_total,
            "tasks": tasks_total,
            "closed": closed_total,
            "calls": calls_total,
            "anomalies": anomalies_total,
        },
        "attentionDeals": attention_deals,
        "closedDeals": closed_deals,
        "tasks": tasks,
        "calls": calls,
        "anomalies": anomalies,
    }


async def get_manager_tab_list(
    db: AsyncSession,
    account_id: int,
    manager_id: int,
    user: dict,
    tab: str,
    page: int = 1,
    limit: int = DEFAULT_TAB_PAGE_LIMIT,
    pipeline_id: Optional[int] = None,
    tags: Optional[str] = None,
    deal_status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    score_filter: Optional[str] = None,
) -> Dict[str, Any]:
    """Возвращает конкретную страницу одной из 5 вкладок профиля менеджера с учётом фильтров."""
    if tab not in VALID_MANAGER_TABS:
        raise HTTPException(status_code=400, detail="Invalid tab")

    ctx = await _load_manager_context(
        db, account_id, manager_id, user, pipeline_id, tags, deal_status, date_from, date_to
    )
    acc: Account = ctx["acc"]
    amo_user: AmoUser = ctx["amo_user"]
    qc_available: bool = ctx["qc_available"]
    anomaly_available: bool = ctx["anomaly_available"]
    t_ids: List[int] = ctx["t_ids"]
    statuses: List[str] = ctx["statuses"]
    lead_conditions: List[Any] = ctx["lead_conditions"]
    task_conditions: List[Any] = ctx["task_conditions"]
    call_conditions: List[Any] = ctx["call_conditions"]

    now_utc = datetime.now(timezone.utc)
    stale_cutoff = now_utc - timedelta(days=14)

    if tab == "attention":
        total, items = await _fetch_attention_deals(
            db, acc, lead_conditions, now_utc, stale_cutoff, page=page, limit=limit
        )
    elif tab == "closed":
        total, items = await _fetch_closed_deals(
            db, acc, lead_conditions, page=page, limit=limit
        )
    elif tab == "tasks":
        total, items = await _fetch_tasks(
            db, acc, task_conditions, pipeline_id, statuses, t_ids, now_utc, page=page, limit=limit
        )
    elif tab == "calls":
        total, items = await _fetch_calls(
            db,
            acc,
            amo_user.name,
            call_conditions,
            qc_available,
            page=page,
            limit=limit,
            score_filter=score_filter,
        )
    else:
        total, items = await _fetch_anomalies(
            db, acc, account_id, lead_conditions, anomaly_available, page=page, limit=limit
        )

    return {
        "tab": tab,
        "total": total,
        "page": page,
        "limit": limit,
        "pages": max(1, math.ceil(total / limit)),
        "items": items,
    }


async def get_manager_call_detail(
    db: AsyncSession,
    account_id: int,
    manager_id: int,
    call_id: int,
    user: dict,
) -> Dict[str, Any]:
    """Возвращает детальную карточку звонка менеджера."""
    check_account_access(user, account_id)

    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    amo_user = (
        await db.execute(
            select(AmoUser).where(AmoUser.id == manager_id, AmoUser.account_id == account_id)
        )
    ).scalar_one_or_none()
    if not amo_user:
        raise HTTPException(status_code=404, detail="Manager not found")

    qc_available, qc_visibility, _, _ = await _resolve_module_availability(db, acc, user.get("role"))

    stmt = (
        select(
            QcCallEvaluation.id,
            QcCallEvaluation.account_id,
            QcCallEvaluation.external_call_id,
            QcCallEvaluation.transcript_id,
            QcCallEvaluation.lead_id,
            QcCallEvaluation.phone,
            QcCallEvaluation.call_direction,
            QcCallEvaluation.call_date,
            QcCallEvaluation.duration_seconds,
            QcCallEvaluation.recording_url,
            QcCallEvaluation.status,
            QcCallEvaluation.skip_reason,
            QcCallEvaluation.overall_score,
            QcCallEvaluation.errors_list,
            QcCallEvaluation.bottleneck,
            QcCallEvaluation.summary,
            QcCallEvaluation.rules_breakdown,
            QcCallEvaluation.transcript,
            QcCallEvaluation.recommendation,
            Lead.external_id.label("lead_external_id"),
            Lead.name.label("lead_name"),
            Pipeline.name.label("pipeline_name"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .outerjoin(Pipeline, Pipeline.id == func.coalesce(QcCallEvaluation.pipeline_id, Lead.pipeline_id))
        .where(
            QcCallEvaluation.id == call_id,
            QcCallEvaluation.account_id == account_id,
            QcCallEvaluation.amo_user_id == manager_id,
        )
    )
    row = (await db.execute(stmt)).first()
    if not row:
        raise HTTPException(status_code=404, detail="Call not found")

    tr_meta_map = await fetch_transcript_meta_by_call_ids(
        db, [(row.id, row.account_id, row.external_call_id)]
    )
    detail = _build_manager_call_item(row, acc, amo_user.name, qc_available, tr_meta_map.get(row.id))
    detail.update(
        {
            "qcAvailable": qc_available,
            "qcVisibility": qc_visibility,
            "rulesBreakdown": row.rules_breakdown if qc_available else None,
            "transcript": row.transcript if qc_available else None,
            "recommendation": row.recommendation if qc_available else None,
        }
    )
    return detail
