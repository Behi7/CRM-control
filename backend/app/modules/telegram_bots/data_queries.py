"""
Self-contained PostgreSQL queries for the Telegram Bots reporting module.

Strictly queries SQLAlchemy ORM models directly — does NOT import or call
any other feature module under app.modules.*.
"""
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import Text, and_, case, column, desc, func, or_, select, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.module_access import (
    parse_module_settings,
    parse_qc_settings,
    resolve_module_access,
)
from app.models.models import (
    Account,
    AmoUser,
    DealAnomalyAudit,
    Lead,
    LeadStageSkip,
    LeadTask,
    QcCallEvaluation,
    QcRule,
    QcSettings,
)
from app.modules.transcription.service import fetch_aggregated_speech_metrics_by_manager


async def _resolve_account_capabilities(
    db: AsyncSession,
    acc: Account,
) -> Tuple[bool, bool]:
    """
    Checks account's real QC and Anomaly module availability using viewer role,
    matching the exact client-visible enablement rules.
    """
    qc_settings = (
        await db.execute(select(QcSettings).where(QcSettings.account_id == acc.id))
    ).scalar_one_or_none()
    qc_enabled, qc_raw_vis = parse_qc_settings(qc_settings)
    qc_available, _ = resolve_module_access(
        "viewer", bool(acc.ai_enabled), qc_enabled, qc_raw_vis, requires_ai=True
    )

    anom_enabled, anom_raw_vis = parse_module_settings(acc.anomaly_settings)
    anomaly_available, _ = resolve_module_access(
        "viewer", bool(acc.ai_enabled), anom_enabled, anom_raw_vis, requires_ai=True
    )
    return qc_available, anomaly_available


async def fetch_managers_report_data(
    db: AsyncSession,
    account_id: int,
    d_from_utc: datetime,
    d_to_utc: datetime,
    manager_ids: Optional[List[int]] = None,
) -> Dict[str, Any]:
    """
    Loads CRM, call, task, loss reason, QC, and anomaly metrics directly from Postgres
    for all active non-archived managers of an account within [d_from_utc, d_to_utc].
    Also computes team-average QC rule compliance percentages across all active managers.
    """
    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        return {
            "accountId": account_id,
            "accountName": "",
            "qcAvailable": False,
            "anomalyAvailable": False,
            "teamRulesAvg": {},
            "managers": [],
        }

    qc_available, anomaly_available = await _resolve_account_capabilities(db, acc)

    # Active non-archived managers (load all active managers so team average QC overlay is accurate)
    all_users_stmt = (
        select(AmoUser)
        .where(AmoUser.account_id == account_id, AmoUser.is_archived == False)
        .order_by(AmoUser.name.asc())
    )
    all_amo_users = (await db.execute(all_users_stmt)).scalars().all()
    if not all_amo_users:
        return {
            "accountId": account_id,
            "accountName": acc.subdomain,
            "qcAvailable": qc_available,
            "anomalyAvailable": anomaly_available,
            "teamRulesAvg": {},
            "managers": [],
        }

    all_mgr_ids = [u.id for u in all_amo_users]
    filter_ids = set(manager_ids) if manager_ids else None
    target_users = [u for u in all_amo_users if filter_ids is None or u.id in filter_ids]
    target_mgr_ids = [u.id for u in target_users]

    if not target_mgr_ids:
        return {
            "accountId": account_id,
            "accountName": acc.subdomain,
            "qcAvailable": qc_available,
            "anomalyAvailable": anomaly_available,
            "teamRulesAvg": {},
            "managers": [],
        }

    created_conditions = [
        Lead.account_id == account_id,
        Lead.responsible_user_id.in_(target_mgr_ids),
        Lead.status != "gone",
        Lead.crm_created_at >= d_from_utc,
        Lead.crm_created_at <= d_to_utc,
    ]
    open_snapshot_conditions = [
        Lead.account_id == account_id,
        Lead.responsible_user_id.in_(target_mgr_ids),
        Lead.status == "open",
    ]
    closed_ts_expr = func.coalesce(Lead.crm_closed_at, Lead.updated_at)
    closed_conditions = [
        Lead.account_id == account_id,
        Lead.responsible_user_id.in_(target_mgr_ids),
        Lead.status.in_(("won", "lost")),
        closed_ts_expr >= d_from_utc,
        closed_ts_expr <= d_to_utc,
    ]

    stale_cutoff = datetime.now(timezone.utc) - timedelta(days=14)
    has_custom_fields = case(
        (
            func.jsonb_typeof(Lead.custom_fields) == "array",
            case((func.jsonb_array_length(Lead.custom_fields) > 0, 1)),
        )
    )

    # 1a. Deals created on report_date (excluding deleted)
    created_stmt = (
        select(
            Lead.responsible_user_id,
            func.count(Lead.id).label("total_leads"),
            func.count(has_custom_fields).label("filled_leads"),
        )
        .where(*created_conditions)
        .group_by(Lead.responsible_user_id)
    )
    created_map = {r.responsible_user_id: r for r in (await db.execute(created_stmt)).all()}

    # 1b. Current snapshot of ALL open deals right now (no date filter)
    open_snapshot_stmt = (
        select(
            Lead.responsible_user_id,
            func.count(Lead.id).label("open_leads"),
            func.coalesce(func.sum(Lead.price), 0).label("open_value"),
            func.count(
                case(
                    (
                        and_(
                            Lead.closest_task_at.isnot(None),
                            Lead.closest_task_at < func.now(),
                        ),
                        1,
                    )
                )
            ).label("overdue_tasks_leads"),
            func.count(case((Lead.closest_task_at.is_(None), 1))).label("no_task_leads"),
            func.count(case((Lead.updated_at < stale_cutoff, 1))).label("stale_leads"),
        )
        .where(*open_snapshot_conditions)
        .group_by(Lead.responsible_user_id)
    )
    open_snapshot_map = {r.responsible_user_id: r for r in (await db.execute(open_snapshot_stmt)).all()}

    # 1c. Deals closed on report_date
    closed_stmt = (
        select(
            Lead.responsible_user_id,
            func.count(case((Lead.status == "won", 1))).label("won_leads"),
            func.count(case((Lead.status == "lost", 1))).label("lost_leads"),
            func.coalesce(func.sum(case((Lead.status == "won", Lead.price), else_=0)), 0).label("revenue"),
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
        )
        .where(*closed_conditions)
        .group_by(Lead.responsible_user_id)
    )
    closed_map = {r.responsible_user_id: r for r in (await db.execute(closed_stmt)).all()}

    # 2. Loss reasons (keep up to 10 per manager for loss reasons card + overflow count)
    loss_reason_expr = func.coalesce(func.nullif(func.trim(Lead.loss_reason_name), ""), "Причина не указана")
    loss_stmt = (
        select(
            Lead.responsible_user_id,
            loss_reason_expr.label("reason"),
            func.count(Lead.id).label("cnt"),
            func.coalesce(func.sum(Lead.price), 0).label("lost_val"),
        )
        .where(*closed_conditions, Lead.status == "lost")
        .group_by(Lead.responsible_user_id, loss_reason_expr)
        .order_by(Lead.responsible_user_id, desc("cnt"), desc("lost_val"))
    )
    losses_map: Dict[int, List[Dict[str, Any]]] = {}
    for r in (await db.execute(loss_stmt)).all():
        bucket = losses_map.setdefault(r.responsible_user_id, [])
        if len(bucket) < 10:
            bucket.append(
                {
                    "reason": r.reason,
                    "count": int(r.cnt or 0),
                    "lostValue": float(r.lost_val or 0),
                }
            )

    # 3. Tasks (LeadTask)
    tasks_stmt = (
        select(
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
        )
        .where(
            LeadTask.account_id == account_id,
            LeadTask.responsible_user_id.in_(target_mgr_ids),
            LeadTask.task_created_at >= d_from_utc,
            LeadTask.task_created_at <= d_to_utc,
        )
        .group_by(LeadTask.responsible_user_id)
    )
    tasks_map = {r.responsible_user_id: r for r in (await db.execute(tasks_stmt)).all()}

    # 4. Stage skips (LeadStageSkip)
    skips_stmt = (
        select(
            Lead.responsible_user_id,
            func.count(LeadStageSkip.id).label("skips_count"),
        )
        .select_from(LeadStageSkip)
        .join(Lead, LeadStageSkip.lead_id == Lead.id)
        .where(
            LeadStageSkip.account_id == account_id,
            Lead.account_id == account_id,
            Lead.responsible_user_id.in_(target_mgr_ids),
            LeadStageSkip.transition_at >= d_from_utc,
            LeadStageSkip.transition_at <= d_to_utc,
        )
        .group_by(Lead.responsible_user_id)
    )
    skips_map = {r.responsible_user_id: int(r.skips_count or 0) for r in (await db.execute(skips_stmt)).all()}

    # 5. Calls (QcCallEvaluation)
    call_conditions = [
        QcCallEvaluation.account_id == account_id,
        QcCallEvaluation.amo_user_id.in_(target_mgr_ids),
        QcCallEvaluation.call_date >= d_from_utc,
        QcCallEvaluation.call_date <= d_to_utc,
    ]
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
            func.coalesce(
                func.avg(case((QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score))),
                0,
            ).label("avg_score"),
            func.count(
                case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score < 50), 1))
            ).label("low_score_calls"),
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
            func.count(
                case((and_(QcCallEvaluation.status == "completed", QcCallEvaluation.overall_score >= 75), 1))
            ).label("high_score_calls"),
        )
        .where(*call_conditions)
        .group_by(QcCallEvaluation.amo_user_id)
    )
    calls_map = {r.amo_user_id: r for r in (await db.execute(calls_stmt)).all()}
    speech_by_mgr, _ = await fetch_aggregated_speech_metrics_by_manager(
        db, call_conditions, include_overall=False
    )

    # 6. QC rules compliance + team average + top mistakes
    mgr_rules_map: Dict[int, List[Dict[str, Any]]] = {}
    top_mistakes_map: Dict[int, List[Dict[str, Any]]] = {}
    team_rules_avg: Dict[str, float] = {}

    if qc_available:
        rules_stmt = (
            select(QcRule.id, QcRule.title)
            .where(QcRule.account_id == account_id, QcRule.is_active == True)
            .order_by(QcRule.sort_order.asc(), QcRule.id.asc())
        )
        rules_meta = (await db.execute(rules_stmt)).all()
        rule_order = {r.id: i for i, r in enumerate(rules_meta)}
        rule_titles = {r.id: r.title for r in rules_meta if r.title}
        active_rule_ids = set(rule_order.keys())

        rb_src = (
            select(
                QcCallEvaluation.amo_user_id.label("amo_user_id"),
                QcCallEvaluation.rules_breakdown.label("rules_breakdown"),
            )
            .where(
                QcCallEvaluation.account_id == account_id,
                QcCallEvaluation.amo_user_id.in_(all_mgr_ids),
                QcCallEvaluation.call_date >= d_from_utc,
                QcCallEvaluation.call_date <= d_to_utc,
                QcCallEvaluation.status == "completed",
                QcCallEvaluation.amo_user_id.isnot(None),
                QcCallEvaluation.rules_breakdown.isnot(None),
                func.jsonb_typeof(QcCallEvaluation.rules_breakdown) == "array",
            )
            .subquery("rb_src")
        )
        rb_elem = (
            func.jsonb_array_elements(rb_src.c.rules_breakdown)
            .table_valued(column("value", JSONB))
            .alias("rb_elem")
        )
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
        team_totals: Dict[str, List[int]] = {}  # key -> [passed, total]

        for uid, raw_id, raw_title, total_cnt, passed_cnt in (await db.execute(rb_stmt)).all():
            if not uid:
                continue
            parsed_id: Optional[int] = (
                int(raw_id) if (raw_id and str(raw_id).isdigit() and int(raw_id) > 0) else None
            )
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

            t_acc = team_totals.setdefault(key, [0, 0])
            t_acc[0] += int(passed_cnt or 0)
            t_acc[1] += int(total_cnt or 0)

            if filter_ids is None or uid in filter_ids:
                bucket = agg_rules.setdefault(uid, {})
                entry = bucket.setdefault(
                    key,
                    {
                        "key": key,
                        "ruleId": parsed_id,
                        "ruleTitle": title,
                        "passed": 0,
                        "total": 0,
                        "sortIdx": sort_idx,
                    },
                )
                entry["total"] += int(total_cnt or 0)
                entry["passed"] += int(passed_cnt or 0)

        for key, (p_sum, t_sum) in team_totals.items():
            if t_sum > 0:
                team_rules_avg[key] = round((p_sum / t_sum) * 100, 1)

        for uid, bucket in agg_rules.items():
            sorted_vals = sorted(bucket.values(), key=lambda x: (x["sortIdx"], x["ruleTitle"].lower()))
            mgr_rules_map[uid] = [
                {
                    "key": v["key"],
                    "ruleId": v["ruleId"],
                    "ruleTitle": v["ruleTitle"],
                    "passedCount": v["passed"],
                    "totalCount": v["total"],
                    "compliancePercent": round((v["passed"] / v["total"]) * 100, 1) if v["total"] > 0 else 0.0,
                    "teamAvgPercent": team_rules_avg.get(v["key"]),
                }
                for v in sorted_vals
            ]

        # Top mistakes (up to 10 per manager for continuation pages)
        err_src = (
            select(
                QcCallEvaluation.amo_user_id.label("amo_user_id"),
                QcCallEvaluation.errors_list.label("errors_list"),
            )
            .where(
                *call_conditions,
                QcCallEvaluation.status == "completed",
                QcCallEvaluation.amo_user_id.isnot(None),
                QcCallEvaluation.errors_list.isnot(None),
                func.jsonb_typeof(QcCallEvaluation.errors_list) == "array",
            )
            .subquery("err_src")
        )
        err_elem = (
            func.jsonb_array_elements_text(err_src.c.errors_list)
            .table_valued(column("value", Text))
            .alias("err_elem")
        )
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
                func.row_number()
                .over(
                    partition_by=err_counts.c.amo_user_id,
                    order_by=(err_counts.c.cnt.desc(), err_counts.c.mistake.asc()),
                )
                .label("rn"),
            )
            .subquery("err_ranked")
        )
        err_stmt = (
            select(err_ranked.c.amo_user_id, err_ranked.c.mistake, err_ranked.c.cnt)
            .where(err_ranked.c.rn <= 10)
            .order_by(err_ranked.c.amo_user_id.asc(), err_ranked.c.rn.asc())
        )
        for uid, mistake, cnt in (await db.execute(err_stmt)).all():
            top_mistakes_map.setdefault(uid, []).append({"mistake": mistake, "count": int(cnt or 0)})

    # 7. Anomaly deals
    anomaly_map: Dict[int, Any] = {}
    if anomaly_available:
        anom_ts_expr = func.coalesce(Lead.crm_closed_at, DealAnomalyAudit.created_at)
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
            .where(
                DealAnomalyAudit.account_id == account_id,
                Lead.account_id == account_id,
                Lead.responsible_user_id.in_(target_mgr_ids),
                anom_ts_expr >= d_from_utc,
                anom_ts_expr <= d_to_utc,
            )
            .group_by(Lead.responsible_user_id)
        )
        anomaly_map = {r.responsible_user_id: r for r in (await db.execute(anom_stmt)).all()}

    # 8. Assemble items
    has_team_avg = len(all_amo_users) > 1 and bool(team_rules_avg)
    managers_out: List[Dict[str, Any]] = []
    for u in target_users:
        cr_l = created_map.get(u.id)
        op_l = open_snapshot_map.get(u.id)
        cl_l = closed_map.get(u.id)
        tr = tasks_map.get(u.id)
        cr = calls_map.get(u.id)
        ar = anomaly_map.get(u.id) if anomaly_available else None

        tot_l = int(cr_l.total_leads or 0) if cr_l else 0
        filled_l = int(cr_l.filled_leads or 0) if cr_l else 0
        open_l = int(op_l.open_leads or 0) if op_l else 0
        open_v = float(op_l.open_value or 0) if op_l else 0.0
        no_task = int(op_l.no_task_leads or 0) if op_l else 0
        overdue_l = int(op_l.overdue_tasks_leads or 0) if op_l else 0
        stale_l = int(op_l.stale_leads or 0) if op_l else 0
        won_l = int(cl_l.won_leads or 0) if cl_l else 0
        lost_l = int(cl_l.lost_leads or 0) if cl_l else 0
        closed_l = won_l + lost_l
        rev = float(cl_l.revenue or 0) if cl_l else 0.0
        lost_v = float(cl_l.lost_value or 0) if cl_l else 0.0
        avg_check = round(float(cl_l.avg_check or 0), 2) if cl_l else 0.0
        avg_cycle_days = round(float(cl_l.avg_cycle_days or 0), 1) if cl_l else 0.0

        tot_c = int(cr.total_calls or 0) if cr else 0
        analyzed_c = int(cr.analyzed_calls or 0) if (cr and qc_available) else 0
        avg_sc = round(float(cr.avg_score or 0), 1) if (cr and qc_available) else 0.0
        high_c = int(cr.high_score_calls or 0) if (cr and qc_available) else 0
        low_c = int(cr.low_score_calls or 0) if (cr and qc_available) else 0

        anomalies_dto: Optional[Dict[str, Any]] = None
        if anomaly_available:
            anomalies_dto = {
                "anomalyDealsCount": int(ar.anomaly_count or 0) if ar else 0,
                "criticalCount": int(ar.critical_count or 0) if ar else 0,
                "warningCount": int(ar.warning_count or 0) if ar else 0,
                "anomalyLostValue": float(ar.anomaly_lost_value or 0) if ar else 0.0,
                "managerFaultCount": int(ar.manager_fault_count or 0) if ar else 0,
            }

        mgr_calls_dict: Dict[str, Any] = {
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
            "highScoreCalls": high_c,
            "compliancePercent": round((high_c / analyzed_c) * 100, 1) if analyzed_c > 0 else 0.0,
            "rulesCompliance": mgr_rules_map.get(u.id, []) if qc_available else [],
            "topMistakes": top_mistakes_map.get(u.id, []) if qc_available else [],
        }
        mgr_sm = speech_by_mgr.get(u.id)
        if mgr_sm and int(mgr_sm.get("sampleCount") or 0) > 0:
            mgr_calls_dict["speechMetrics"] = mgr_sm

        managers_out.append(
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
                "openValue": open_v,
                "lostValue": lost_v,
                "avgCheck": avg_check,
                "avgCycleDays": avg_cycle_days,
                "topLossReasons": losses_map.get(u.id, []),
                "noTaskLeads": no_task,
                "overdueTasksLeads": overdue_l,
                "staleLeads": stale_l,
                "tasksTotal": int(tr.tasks_total or 0) if tr else 0,
                "tasksCompleted": int(tr.tasks_completed or 0) if tr else 0,
                "tasksOverdue": int(tr.tasks_overdue or 0) if tr else 0,
                "stageSkipsCount": skips_map.get(u.id, 0),
                "fieldsFillPercent": round((filled_l / tot_l) * 100, 1) if tot_l > 0 else 0.0,
                "calls": mgr_calls_dict,
                "anomalies": anomalies_dto,
                "hasTeamAvg": has_team_avg,
            }
        )

    return {
        "accountId": account_id,
        "accountName": acc.subdomain,
        "qcAvailable": qc_available,
        "anomalyAvailable": anomaly_available,
        "teamRulesAvg": team_rules_avg,
        "managers": managers_out,
    }
