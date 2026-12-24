import React, { useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  TrendingUp,
  XCircle,
  Receipt,
  Clock,
  ListChecks,
  AlertTriangle,
  AlertOctagon,
  CheckSquare,
  FileCheck2,
  Headphones,
  Hexagon,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneCall,
  PhoneMissed,
  Timer,
  ShieldAlert,
  DollarSign,
  GitCommitHorizontal,
  Lock,
} from 'lucide-react';
import {
  ManagerOverviewItem,
  fmtMoney,
  fmtCount,
  fmtDuration,
  fmtAvgCall,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import ManagerCallsRadarModal from './ManagerCallsRadarModal';
import QcSoftUpsellBanner from './QcSoftUpsellBanner';
import type { ExportPreset } from '../utils/export/types';

interface ManagerProfileKpisProps {
  manager: ManagerOverviewItem;
  allManagers?: ManagerOverviewItem[];
  qcAvailable: boolean;
  qcVisibility?: number;
  anomalyAvailable: boolean;
  anomalyVisibility?: number;
  onOpenQc?: () => void;
  onExportManager?: (managerId: number, preset?: ExportPreset) => void;
}

interface MetricCellProps {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  tooltip: string;
  valueClassName?: string;
}

function MetricCell({
  icon,
  label,
  value,
  tooltip,
  valueClassName = 'text-slate-900 dark:text-slate-100',
}: MetricCellProps) {
  return (
    <div title={tooltip} className="py-1.5">
      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <span className="shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className={`text-lg font-semibold tabular-nums mt-1 truncate ${valueClassName}`}>
        {value}
      </div>
    </div>
  );
}

export default function ManagerProfileKpis({
  manager: m,
  allManagers,
  qcAvailable,
  qcVisibility,
  anomalyAvailable,
  anomalyVisibility,
  onOpenQc,
  onExportManager,
}: ManagerProfileKpisProps) {
  const { lang, t } = useLanguage();
  const [radarOpen, setRadarOpen] = useState(false);
  const effQcVis = qcVisibility ?? (qcAvailable ? 3 : 1);
  const effAnomalyVis = anomalyVisibility ?? (anomalyAvailable ? 3 : 1);

  const totalDeals = Math.max(m.totalLeads, 1);
  const wonShare = Math.round((m.wonLeads / totalDeals) * 100);
  const openShare = Math.round((m.openLeads / totalDeals) * 100);
  const lostShare = Math.max(0, 100 - wonShare - openShare);

  const openTot = Math.max(m.openLeads, 1);
  const healthyPct = m.openLeads > 0 ? Math.round((m.healthyLeads / openTot) * 100) : 100;
  const noTaskPct = m.openLeads > 0 ? Math.round((m.noTaskLeads / openTot) * 100) : 0;
  const overduePct = m.openLeads > 0 ? Math.max(0, 100 - healthyPct - noTaskPct) : 0;

  const qcScore = m.calls.avgScore;
  const qcBadgeClass =
    qcScore >= 75
      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/60'
      : qcScore >= 50
      ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-800/60'
      : qcScore > 0
      ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-800/60'
      : 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';

  const answeredCalls = m.calls.answeredCalls ?? Math.max(0, m.calls.totalCalls - m.calls.missedCalls);
  const answerRate = m.calls.totalCalls > 0 ? Math.round((answeredCalls / m.calls.totalCalls) * 100) : 0;
  const missedShare = m.calls.totalCalls > 0 ? Math.max(0, 100 - answerRate) : 0;
  const answeredAvgSec = m.calls.answeredAvgDurationSec ?? m.calls.avgDurationSec;

  const dirTotal = Math.max(m.calls.inboundCalls + m.calls.outboundCalls, m.calls.totalCalls, 0);
  const inShare = dirTotal > 0 ? Math.round((m.calls.inboundCalls / dirTotal) * 100) : 0;
  const outShare = dirTotal > 0 ? Math.max(0, 100 - inShare) : 0;

  const mediumScoreCalls =
    m.calls.mediumScoreCalls ??
    Math.max(0, m.calls.analyzedCalls - m.calls.highScoreCalls - m.calls.lowScoreCalls);
  const analyzedTot = Math.max(m.calls.analyzedCalls, 1);
  const highShare = m.calls.analyzedCalls > 0 ? Math.round((m.calls.highScoreCalls / analyzedTot) * 100) : 0;
  const mediumShare = m.calls.analyzedCalls > 0 ? Math.round((mediumScoreCalls / analyzedTot) * 100) : 0;
  const lowShare = m.calls.analyzedCalls > 0 ? Math.max(0, 100 - highShare - mediumShare) : 0;

  const hasRules = (m.calls.rulesCompliance?.length ?? 0) > 0;

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Sales & Funnel */}
        <div className="ui-card p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <Briefcase size={16} className="text-slate-500 dark:text-slate-400" />
              <span>{t('mgr_sec_sales')}</span>
            </span>
            <span className="px-2.5 py-0.5 rounded-md text-xs font-medium tabular-nums bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
              {t('mgr_col_conversion')} {m.winRate}%
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                {t('total_count_label')}{' '}
                <strong className="font-medium text-slate-800 dark:text-slate-200">
                  {fmtCount(m.totalLeads)} {t('unit_pcs')}
                </strong>
              </span>
              <span>
                {t('mgr_closed_count')}{' '}
                <strong className="font-medium text-slate-800 dark:text-slate-200">
                  {fmtCount(m.closedLeads)} {t('unit_pcs')}
                </strong>
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
              {m.totalLeads > 0 && (
                <>
                  <div
                    style={{ width: `${wonShare}%` }}
                    title={`${t('status_won')}: ${m.wonLeads} (${wonShare}%)`}
                    className="bg-emerald-500 h-full"
                  />
                  <div
                    style={{ width: `${openShare}%` }}
                    title={`${t('col_open')}: ${m.openLeads} (${openShare}%)`}
                    className="bg-blue-500 h-full"
                  />
                  <div
                    style={{ width: `${lostShare}%` }}
                    title={`${t('col_lost')}: ${m.lostLeads} (${lostShare}%)`}
                    className="bg-rose-400 h-full"
                  />
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-x-4 gap-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <MetricCell
              icon={<TrendingUp size={13} className="text-emerald-500" />}
              label={t('mgr_col_revenue')}
              value={fmtMoney(m.revenue)}
              valueClassName="text-emerald-600 dark:text-emerald-400"
              tooltip={t('mgr_tip_revenue')}
            />
            <MetricCell
              icon={<CheckCircle2 size={13} className="text-emerald-500" />}
              label={t('col_won')}
              value={`${fmtCount(m.wonLeads)} ${t('unit_pcs')}`}
              valueClassName="text-emerald-600 dark:text-emerald-400"
              tooltip={t('mgr_tip_won')}
            />
            <MetricCell
              icon={<Briefcase size={13} className="text-blue-500" />}
              label={t('col_open')}
              value={`${fmtCount(m.openLeads)} ${t('unit_pcs')}`}
              valueClassName="text-blue-600 dark:text-blue-400"
              tooltip={t('mgr_tip_open', { value: fmtMoney(m.openValue) })}
            />
            <MetricCell
              icon={<XCircle size={13} className="text-rose-500" />}
              label={t('col_lost')}
              value={`${fmtCount(m.lostLeads)} ${t('unit_pcs')}`}
              valueClassName="text-rose-600 dark:text-rose-400"
              tooltip={t('mgr_tip_lost')}
            />
            <MetricCell
              icon={<Receipt size={13} className="text-indigo-500" />}
              label={t('mgr_col_avg_check')}
              value={fmtMoney(m.avgCheck)}
              tooltip={t('mgr_tip_avg_check')}
            />
            <MetricCell
              icon={<Clock size={13} className="text-slate-400" />}
              label={t('mgr_cycle_label')}
              value={`${m.avgCycleDays} ${t('kpi_days_short')}`}
              tooltip={t('mgr_tip_cycle')}
            />
          </div>
        </div>

        {/* 2. Tasks & Discipline (no staleLeads duplicate here) */}
        <div className="ui-card p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <ListChecks size={16} className="text-slate-500 dark:text-slate-400" />
              <span>{t('mgr_sec_tasks')}</span>
            </span>
            <span className="px-2.5 py-0.5 rounded-md text-xs font-medium tabular-nums bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
              {t('mgr_norm_label')} {healthyPct}%
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{t('mgr_open_health')}</span>
              <span>
                {fmtCount(m.openLeads)} {t('unit_pcs')}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
              <div
                style={{ width: `${healthyPct}%` }}
                title={`${t('mgr_norm_label')}: ${m.healthyLeads} (${healthyPct}%)`}
                className="bg-emerald-500 h-full"
              />
              <div
                style={{ width: `${noTaskPct}%` }}
                title={`${t('mgr_col_no_task')}: ${m.noTaskLeads} (${noTaskPct}%)`}
                className="bg-orange-500 h-full"
              />
              <div
                style={{ width: `${overduePct}%` }}
                title={`${t('mgr_col_overdue')}: ${m.overdueTasksLeads} (${overduePct}%)`}
                className="bg-rose-500 h-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <MetricCell
              icon={<AlertTriangle size={13} className="text-orange-500" />}
              label={t('mgr_col_no_task')}
              value={`${fmtCount(m.noTaskLeads)} ${t('unit_pcs')}`}
              valueClassName={
                m.noTaskLeads > 0
                  ? 'text-orange-600 dark:text-orange-400'
                  : 'text-slate-900 dark:text-slate-100'
              }
              tooltip={t('mgr_tip_no_task')}
            />
            <MetricCell
              icon={<AlertOctagon size={13} className="text-rose-500" />}
              label={t('mgr_col_overdue')}
              value={`${fmtCount(m.overdueTasksLeads)} ${t('unit_pcs')}`}
              valueClassName={
                m.overdueTasksLeads > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-slate-100'
              }
              tooltip={t('mgr_tip_overdue')}
            />
            <MetricCell
              icon={<CheckSquare size={13} className="text-emerald-500" />}
              label={t('mgr_tasks_done')}
              value={`${fmtCount(m.tasksCompleted)} ${t('unit_pcs')}`}
              valueClassName="text-emerald-600 dark:text-emerald-400"
              tooltip={t('mgr_tip_tasks_done')}
            />
            <MetricCell
              icon={<ListChecks size={13} className="text-blue-500" />}
              label={t('mgr_tasks_total')}
              value={`${fmtCount(m.tasksTotal)} ${t('unit_pcs')}`}
              tooltip={t('mgr_tip_tasks_total')}
            />
            <MetricCell
              icon={<FileCheck2 size={13} className="text-indigo-500" />}
              label={t('mgr_fields_fill')}
              value={`${m.fieldsFillPercent}%`}
              valueClassName="text-indigo-600 dark:text-indigo-400"
              tooltip={t('mgr_tip_fields')}
            />
          </div>
        </div>

        {/* 3. Calls */}
        <div className="ui-card p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <Headphones size={16} className="text-slate-500 dark:text-slate-400" />
              <span>{t('mgr_sec_calls')}</span>
            </span>
            {qcAvailable ? (
              <div className="flex items-center gap-1.5">
                <span className={`px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums border ${qcBadgeClass}`}>
                  {qcScore > 0 ? `${qcScore} / 100` : '—'}
                </span>
                {hasRules && (
                  <button
                    type="button"
                    onClick={() => setRadarOpen(true)}
                    title={t('qc_radar_btn')}
                    aria-label={t('qc_radar_btn')}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white hover:bg-slate-50 text-slate-600 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-300 transition-colors cursor-pointer"
                  >
                    <Hexagon size={14} />
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs text-slate-400 font-medium">
                {t('mgr_telephony')}
              </span>
            )}
          </div>

          {/* 2 compact thin bars side by side */}
          <div className="grid grid-cols-2 gap-4">
            <div
              className="space-y-1.5"
              title={`${t('mgr_inbound')} / ${t('mgr_outbound')}: ${inShare}% / ${outShare}%`}
            >
              <div className="flex items-center justify-between gap-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="truncate">
                  {t('mgr_inbound')}{' '}
                  <strong className="font-medium text-blue-600 dark:text-blue-400">{inShare}%</strong>
                </span>
                <span className="truncate">
                  {t('mgr_outbound')}{' '}
                  <strong className="font-medium text-indigo-600 dark:text-indigo-400">{outShare}%</strong>
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                {dirTotal > 0 && (
                  <>
                    <div style={{ width: `${inShare}%` }} className="bg-blue-500 h-full" />
                    <div style={{ width: `${outShare}%` }} className="bg-indigo-500 h-full" />
                  </>
                )}
              </div>
            </div>

            <div
              className="space-y-1.5"
              title={`${t('mgr_answered')} / ${t('mgr_missed')}: ${answerRate}% / ${missedShare}%`}
            >
              <div className="flex items-center justify-between gap-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="truncate">
                  {t('mgr_answered')}{' '}
                  <strong className="font-medium text-emerald-600 dark:text-emerald-400">{answerRate}%</strong>
                </span>
                <span className="truncate">
                  {t('mgr_missed')}{' '}
                  <strong className="font-medium text-rose-500 dark:text-rose-400">{missedShare}%</strong>
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                {m.calls.totalCalls > 0 && (
                  <>
                    <div style={{ width: `${answerRate}%` }} className="bg-emerald-500 h-full" />
                    <div style={{ width: `${missedShare}%` }} className="bg-rose-400 dark:bg-rose-500/80 h-full" />
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 6 telephony metrics */}
          <div className="grid grid-cols-3 gap-x-4 gap-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <MetricCell
              icon={<PhoneIncoming size={13} className="text-blue-500" />}
              label={t('mgr_inbound')}
              value={`${fmtCount(m.calls.inboundCalls)} ${t('unit_pcs')}`}
              valueClassName="text-blue-600 dark:text-blue-400"
              tooltip={t('mgr_tip_inbound', { pct: inShare })}
            />
            <MetricCell
              icon={<PhoneOutgoing size={13} className="text-indigo-500" />}
              label={t('mgr_outbound')}
              value={`${fmtCount(m.calls.outboundCalls)} ${t('unit_pcs')}`}
              valueClassName="text-indigo-600 dark:text-indigo-400"
              tooltip={t('mgr_tip_outbound', { pct: outShare })}
            />
            <MetricCell
              icon={<PhoneCall size={13} className="text-emerald-500" />}
              label={t('mgr_answered')}
              value={`${fmtCount(answeredCalls)} ${t('unit_pcs')}`}
              valueClassName="text-emerald-600 dark:text-emerald-400"
              tooltip={t('mgr_tip_answered', { pct: answerRate, total: m.calls.totalCalls })}
            />
            <MetricCell
              icon={<PhoneMissed size={13} className="text-rose-500" />}
              label={t('mgr_missed')}
              value={`${fmtCount(m.calls.missedCalls)} ${t('unit_pcs')}`}
              valueClassName={
                m.calls.missedCalls > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-slate-100'
              }
              tooltip={t('mgr_tip_missed')}
            />
            <MetricCell
              icon={<Clock size={13} className="text-slate-400" />}
              label={t('qc_metric_line_time')}
              value={fmtDuration(m.calls.totalDurationSec, lang)}
              tooltip={t('mgr_tip_line_time')}
            />
            <MetricCell
              icon={<Timer size={13} className="text-slate-400" />}
              label={t('mgr_avg_talk')}
              value={fmtAvgCall(answeredAvgSec)}
              tooltip={t('mgr_tip_avg_talk')}
            />
          </div>

          {(m.calls.speechMetrics?.sampleCount ?? 0) > 0 && (() => {
            const sm = m.calls.speechMetrics!;
            const isUz = lang === 'uz';
            const toPct = (v?: number | null) =>
              v == null || Number.isNaN(v)
                ? null
                : Math.max(0, Math.min(100, Math.round(v <= 1 ? v * 100 : v)));
            const mgrPct = toPct(sm.avgTalkRatioManager);
            const cliPct = toPct(sm.avgTalkRatioClient);
            const silPct = toPct(sm.avgSilenceRatio);
            const tot = (mgrPct ?? 0) + (cliPct ?? 0);
            const mgrBar = tot > 0 ? Math.round(((mgrPct ?? 0) / tot) * 100) : 50;
            const cliBar = tot > 0 ? 100 - mgrBar : 50;

            return (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-16 h-1.5 rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800 shrink-0">
                      <div className="h-full bg-indigo-500" style={{ width: `${mgrBar}%` }} />
                      <div className="h-full bg-emerald-500" style={{ width: `${cliBar}%` }} />
                    </div>
                    <span className="truncate">
                      {isUz ? 'M' : 'М'} {mgrPct != null ? `${mgrPct}%` : '—'} ·{' '}
                      {isUz ? 'C' : 'К'} {cliPct != null ? `${cliPct}%` : '—'}
                    </span>
                  </div>
                  <span className="text-slate-400 shrink-0">
                    n={sm.sampleCount}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {isUz ? 'Jimlik' : 'Тишина'}: {silPct != null ? `${silPct}%` : '—'}
                  </span>
                  {sm.avgPauseCount != null && (
                    <span>
                      {isUz ? 'Pauzalar' : 'Паузы'}: {sm.avgPauseCount.toFixed(1)}
                      {sm.avgMaxPauseSec != null ? ` (${isUz ? 'maks.' : 'макс.'} ${sm.avgMaxPauseSec.toFixed(1)}s)` : ''}
                    </span>
                  )}
                  {sm.avgOverlapCount != null && (
                    <span className={sm.avgOverlapCount > 0 ? 'text-amber-700 dark:text-amber-400' : ''}>
                      {isUz ? "Bo'lishlar" : 'Перебивания'}: {sm.avgOverlapCount.toFixed(1)}
                    </span>
                  )}
                  {sm.avgWpsManager != null && (
                    <span>
                      {isUz ? 'Tezlik' : 'Темп'}: {sm.avgWpsManager.toFixed(1)} {isUz ? "so'z/s" : 'сл/с'}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

          {(qcAvailable || effQcVis === 2) && (
            <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800/80">
              {qcAvailable ? (
                <div className="space-y-3">
                  <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                    {m.calls.analyzedCalls > 0 && (
                      <>
                        <div
                          style={{ width: `${highShare}%` }}
                          title={`${t('qc_score_high')}: ${m.calls.highScoreCalls} (${highShare}%)`}
                          className="bg-emerald-500 h-full"
                        />
                        <div
                          style={{ width: `${mediumShare}%` }}
                          title={`${t('qc_score_med')}: ${mediumScoreCalls} (${mediumShare}%)`}
                          className="bg-amber-400 h-full"
                        />
                        <div
                          style={{ width: `${lowShare}%` }}
                          title={`${t('qc_score_low')}: ${m.calls.lowScoreCalls} (${lowShare}%)`}
                          className="bg-rose-500 h-full"
                        />
                      </>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                    <div title={t('mgr_tip_compliance')}>
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        {t('qc_compliance_short')}
                      </span>
                      <span className="font-semibold text-base tabular-nums text-emerald-600 dark:text-emerald-400">
                        {m.calls.compliancePercent}%
                      </span>
                    </div>
                    <div title={t('mgr_tip_evaluated')}>
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        {t('mgr_evaluated')}
                      </span>
                      <span className="font-semibold text-base tabular-nums text-indigo-600 dark:text-indigo-400">
                        {fmtCount(m.calls.analyzedCalls)} {t('unit_pcs')}
                      </span>
                    </div>
                    <div title={t('mgr_tip_low_calls')}>
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        {t('mgr_errors_label')}
                      </span>
                      <span
                        className={`font-semibold text-base tabular-nums ${
                          m.calls.lowScoreCalls > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {fmtCount(m.calls.lowScoreCalls)} {t('unit_pcs')}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <QcSoftUpsellBanner compact onOpenQc={onOpenQc} />
              )}
            </div>
          )}
        </div>

        {/* 4. Risks & Anomalies (no lostLeads duplicate here) */}
        <div className="ui-card p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert size={16} className="text-slate-500 dark:text-slate-400" />
              <span>{t('mgr_sec_risks')}</span>
            </span>
          </div>

          <div className="grid grid-cols-3 gap-x-4 gap-y-2 pt-1">
            <MetricCell
              icon={<DollarSign size={13} className="text-rose-500" />}
              label={t('mgr_lost_value')}
              value={fmtMoney(m.lostValue)}
              valueClassName={
                m.lostValue > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-slate-100'
              }
              tooltip={t('mgr_tip_lost_val')}
            />
            <MetricCell
              icon={<GitCommitHorizontal size={13} className="text-amber-500" />}
              label={t('mgr_skips')}
              value={`${fmtCount(m.stageSkipsCount)} ${t('mgr_times_short')}`}
              valueClassName={
                m.stageSkipsCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-900 dark:text-slate-100'
              }
              tooltip={t('mgr_tip_skips')}
            />
            <MetricCell
              icon={<Clock size={13} className="text-amber-500" />}
              label={t('mgr_stale')}
              value={`${fmtCount(m.staleLeads)} ${t('unit_pcs')}`}
              valueClassName={
                m.staleLeads > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-900 dark:text-slate-100'
              }
              tooltip={t('mgr_tip_stale')}
            />
          </div>

          {((anomalyAvailable && m.anomalies) || (!anomalyAvailable && effAnomalyVis === 2)) && (
            <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800/80">
              {anomalyAvailable && m.anomalies ? (
                <div className="grid grid-cols-3 gap-4">
                  <div title={t('mgr_tip_anom_cnt')}>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">
                      {t('mgr_anomalous')}
                    </span>
                    <span
                      className={`font-semibold text-base tabular-nums ${
                        m.anomalies.anomalyDealsCount > 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {fmtCount(m.anomalies.anomalyDealsCount)} {t('unit_pcs')}
                    </span>
                  </div>
                  <div title={t('mgr_tip_anom_fault')}>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">
                      {t('mgr_by_fault')}
                    </span>
                    <span
                      className={`font-semibold text-base tabular-nums ${
                        m.anomalies.managerFaultCount > 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {fmtCount(m.anomalies.managerFaultCount)} {t('unit_pcs')}
                    </span>
                  </div>
                  <div title={t('mgr_tip_anom_val')}>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">
                      {t('mgr_disputed')}
                    </span>
                    <span className="font-semibold text-base tabular-nums text-rose-600 dark:text-rose-400 truncate block">
                      {fmtMoney(m.anomalies.anomalyLostValue)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                  <Lock size={14} className="shrink-0 text-slate-400" />
                  <span>{t('mgr_anomaly_upsell')}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {qcAvailable && radarOpen && (
        <ManagerCallsRadarModal
          managers={allManagers && allManagers.length > 0 ? allManagers : [m]}
          activeManagerId={m.managerId}
          onClose={() => setRadarOpen(false)}
          onExportManager={
            onExportManager
              ? (id, preset) => {
                  setRadarOpen(false);
                  onExportManager(id, preset);
                }
              : undefined
          }
        />
      )}
    </>
  );
}
