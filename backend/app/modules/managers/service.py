import json
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, case, and_, or_, desc

from app.models import (
    Account,
    AmoUser,
    Lead,
    LeadTag,
    LeadTask,
    LeadStageSkip,
    QcSettings,
    QcRule,
    QcCallEvaluation,
    DealAnomalyAudit,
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

    role = user.get("role")
    qc_settings = (
        await db.execute(select(QcSettings).where(QcSettings.account_id == account_id))
    ).scalar_one_or_none()

    qc_enabled = bool(qc_settings and qc_settings.is_enabled)
    qc_vis = int(qc_settings.visibility_level or (3 if qc_enabled else 1)) if qc_settings else 1
    qc_available = bool(qc_enabled and (role == "admin" or qc_vis == 3))

    anom_cfg = _parse_json_dict(acc.anomaly_settings)
    anom_enabled = bool(anom_cfg.get("is_enabled", True))
    anom_vis = int(anom_cfg.get("visibility_level", 3 if anom_enabled else 1))
    anomaly_available = bool(anom_enabled and (role == "admin" or anom_vis == 3))

    m_ids = parse_ids_list(managers)
    t_ids = parse_ids_list(tags)
    statuses = (
        [s.strip() for s in deal_status.split(",") if s.strip() in ("open", "won", "lost")]
        if (deal_status and deal_status != "all")
        else []
    )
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
            "anomalyAvailable": anomaly_available,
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
    lead_conditions = [
        Lead.account_id == account_id,
        Lead.responsible_user_id.in_(target_mgr_ids),
    ]
    if pipeline_id:
        lead_conditions.append(Lead.pipeline_id == pipeline_id)
    if statuses:
        lead_conditions.append(Lead.status.in_(statuses))
    if t_ids:
        lead_conditions.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))))
    if d_from:
        lead_conditions.append(Lead.crm_created_at >= d_from)
    if d_to:
        lead_conditions.append(Lead.crm_created_at <= d_to)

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
    task_conditions = [
        LeadTask.account_id == account_id,
        LeadTask.responsible_user_id.in_(target_mgr_ids),
    ]
    if d_from:
        task_conditions.append(LeadTask.task_created_at >= d_from)
    if d_to:
        task_conditions.append(LeadTask.task_created_at <= d_to)
    if pipeline_id:
        task_conditions.append(Lead.pipeline_id == pipeline_id)
    if statuses:
        task_conditions.append(Lead.status.in_(statuses))
    if t_ids:
        task_conditions.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))))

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
    call_conditions = [
        QcCallEvaluation.account_id == account_id,
        QcCallEvaluation.amo_user_id.in_(target_mgr_ids),
    ]
    if pipeline_id:
        call_conditions.append(or_(QcCallEvaluation.pipeline_id == pipeline_id, Lead.pipeline_id == pipeline_id))
    if statuses:
        call_conditions.append(Lead.status.in_(statuses))
    if t_ids:
        call_conditions.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(t_ids))))
    if d_from:
        call_conditions.append(QcCallEvaluation.call_date >= d_from)
    if d_to:
        call_conditions.append(QcCallEvaluation.call_date <= d_to)

    calls_stmt = (
        select(
            QcCallEvaluation.amo_user_id,
            func.count(QcCallEvaluation.id).label("total_calls"),
            func.count(case((QcCallEvaluation.call_direction == "in", 1))).label("inbound_calls"),
            func.count(case((QcCallEvaluation.call_direction == "out", 1))).label("outbound_calls"),
            func.count(case((QcCallEvaluation.status == "skipped_not_answered", 1))).label("missed_calls"),
            func.coalesce(func.sum(QcCallEvaluation.duration_seconds), 0).label("total_duration_sec"),
            func.coalesce(func.avg(QcCallEvaluation.duration_seconds), 0).label("avg_duration_sec"),
            func.count(case((QcCallEvaluation.status == "completed", 1))).label("analyzed_calls"),
            func.coalesce(func.avg(case((QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score))), 0).label("avg_score"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score < 50), 1))).label("low_score_calls"),
            func.count(case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score >= 75), 1))).label("high_score_calls"),
        )
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .where(*call_conditions)
        .group_by(QcCallEvaluation.amo_user_id)
    )
    calls_map = {r.amo_user_id: r for r in (await db.execute(calls_stmt)).all()}

    # Разбивка по правилам КК (только если КК доступен)
    mgr_rules_map: Dict[int, List[Dict[str, Any]]] = {}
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

        rb_stmt = (
            select(QcCallEvaluation.amo_user_id, QcCallEvaluation.rules_breakdown)
            .select_from(QcCallEvaluation)
            .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
            .where(*call_conditions, QcCallEvaluation.status == "completed", QcCallEvaluation.rules_breakdown.isnot(None))
        )
        agg_rules: Dict[int, Dict[str, Dict[str, Any]]] = {}
        for uid, breakdown in (await db.execute(rb_stmt)).all():
            if not uid or not isinstance(breakdown, list):
                continue
            bucket = agg_rules.setdefault(uid, {})
            for item in breakdown:
                if not isinstance(item, dict):
                    continue
                raw_id = item.get("rule_id")
                parsed_id: Optional[int] = int(raw_id) if (isinstance(raw_id, int) or (isinstance(raw_id, str) and raw_id.isdigit())) and int(raw_id) > 0 else None
                raw_title = str(item.get("rule_title") or "").strip()

                if active_rule_ids:
                    if parsed_id is None or parsed_id not in active_rule_ids:
                        continue
                    key = f"id:{parsed_id}"
                    title = rule_titles.get(parsed_id) or raw_title or f"Правило #{parsed_id}"
                    sort_idx = rule_order[parsed_id]
                else:
                    if not raw_title:
                        continue
                    key = f"title:{raw_title.lower()}"
                    title = raw_title
                    sort_idx = 100000 + len(bucket)

                entry = bucket.setdefault(
                    key,
                    {"ruleId": parsed_id, "ruleTitle": title, "passed": 0, "total": 0, "sortIdx": sort_idx},
                )
                raw_passed = item.get("passed")
                is_passed = raw_passed is True or str(raw_passed).strip().lower() in ("true", "1", "yes")
                entry["total"] += 1
                if is_passed:
                    entry["passed"] += 1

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
        low_c = int(cr.low_score_calls or 0) if (cr and qc_available) else 0

        calls_dto: Dict[str, Any] = {
            "totalCalls": tot_c,
            "inboundCalls": int(cr.inbound_calls or 0) if cr else 0,
            "outboundCalls": int(cr.outbound_calls or 0) if cr else 0,
            "missedCalls": int(cr.missed_calls or 0) if cr else 0,
            "totalDurationSec": int(cr.total_duration_sec or 0) if cr else 0,
            "avgDurationSec": int(cr.avg_duration_sec or 0) if cr else 0,
            "analyzedCalls": analyzed_c,
            "avgScore": avg_sc,
            "lowScoreCalls": low_c,
            "highScoreCalls": high_c,
            "compliancePercent": round((high_c / analyzed_c) * 100, 1) if analyzed_c > 0 else 0.0,
            "rulesCompliance": mgr_rules_map.get(u.id, []) if qc_available else [],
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
        "anomalyAvailable": anomaly_available,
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
