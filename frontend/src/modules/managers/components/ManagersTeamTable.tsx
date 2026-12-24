import { useState, useMemo, useEffect } from 'react';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  Download,
  User,
} from 'lucide-react';
import {
  ManagerOverviewItem,
  fmtMoney,
  fmtCount,
  fmtDuration,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';

type SortKey =
  | 'name'
  | 'revenue'
  | 'deals'
  | 'conversion'
  | 'avgCheck'
  | 'avgCycle'
  | 'noTask'
  | 'overdue'
  | 'calls'
  | 'qcScore'
  | 'anomalies';

interface ManagersTeamTableProps {
  managers: ManagerOverviewItem[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  onSelectManager: (managerId: number) => void;
  onExportManager?: (managerId: number) => void;
}

function getInitials(name: string): string {
  return (name || '')
    .split(/\s+/)
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export default function ManagersTeamTable({
  managers,
  qcAvailable,
  anomalyAvailable,
  onSelectManager,
  onExportManager,
}: ManagersTeamTableProps) {
  const { lang, t } = useLanguage();
  const [sortKey, setSortKey] = useState<SortKey>('revenue');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  useEffect(() => {
    if ((!qcAvailable && sortKey === 'qcScore') || (!anomalyAvailable && sortKey === 'anomalies')) {
      setSortKey('revenue');
      setSortDir('desc');
    }
  }, [qcAvailable, anomalyAvailable, sortKey]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const sortedManagers = useMemo(() => {
    const copy = [...managers];
    const dir = sortDir === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return dir * a.managerName.localeCompare(b.managerName);
        case 'revenue':
          return dir * ((a.revenue || 0) - (b.revenue || 0));
        case 'deals':
          return dir * ((a.totalLeads || 0) - (b.totalLeads || 0));
        case 'conversion':
          return dir * ((a.winRate || 0) - (b.winRate || 0));
        case 'avgCheck':
          return dir * ((a.avgCheck || 0) - (b.avgCheck || 0));
        case 'avgCycle':
          return dir * ((a.avgCycleDays || 0) - (b.avgCycleDays || 0));
        case 'noTask':
          return dir * ((a.noTaskLeads || 0) - (b.noTaskLeads || 0));
        case 'overdue':
          return dir * ((a.overdueTasksLeads || 0) - (b.overdueTasksLeads || 0));
        case 'calls':
          return dir * ((a.calls?.totalDurationSec || 0) - (b.calls?.totalDurationSec || 0));
        case 'qcScore':
          return dir * ((a.calls?.avgScore || 0) - (b.calls?.avgScore || 0));
        case 'anomalies':
          return dir * ((a.anomalies?.anomalyDealsCount || 0) - (b.anomalies?.anomalyDealsCount || 0));
        default:
          return 0;
      }
    });
    return copy;
  }, [managers, sortKey, sortDir]);

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown size={12} className="text-slate-400 opacity-60 group-hover:opacity-100" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp size={12} className="text-indigo-600 dark:text-indigo-400" />
    ) : (
      <ArrowDown size={12} className="text-indigo-600 dark:text-indigo-400" />
    );
  };

  const headerBtn = (
    key: SortKey,
    label: string,
    align: 'left' | 'right' | 'center' = 'right'
  ) => (
    <button
      type="button"
      onClick={() => handleSort(key)}
      className={`group inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
        sortKey === key
          ? 'text-indigo-600 dark:text-indigo-400'
          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
      } ${align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start'}`}
    >
      <span>{label}</span>
      {renderSortIcon(key)}
    </button>
  );

  if (managers.length === 0) {
    return (
      <div className="ui-card p-10 text-center text-slate-400 text-[13px]">
        {t('mgr_empty')}
      </div>
    );
  }

  return (
    <div className="ui-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[1040px]">
          <thead>
            <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800">
              <th className="py-3 px-4 text-left">{headerBtn('name', t('mgr_col_manager'), 'left')}</th>
              <th className="py-3 px-3 text-right">{headerBtn('revenue', t('mgr_col_revenue'))}</th>
              <th className="py-3 px-3 text-center">
                {headerBtn('deals', t('mgr_col_deals'), 'center')}
              </th>
              <th className="py-3 px-3 text-right">{headerBtn('conversion', t('mgr_col_conversion'))}</th>
              <th className="py-3 px-3 text-right">{headerBtn('avgCheck', t('mgr_col_avg_check'))}</th>
              <th className="py-3 px-3 text-right">{headerBtn('avgCycle', t('mgr_col_avg_cycle'))}</th>
              <th className="py-3 px-3 text-right">{headerBtn('noTask', t('mgr_col_no_task'))}</th>
              <th className="py-3 px-3 text-right">{headerBtn('overdue', t('mgr_col_overdue'))}</th>
              <th className="py-3 px-3 text-right">{headerBtn('calls', t('mgr_col_calls'))}</th>
              {qcAvailable && (
                <th className="py-3 px-3 text-right">{headerBtn('qcScore', t('mgr_col_call_score'))}</th>
              )}
              {anomalyAvailable && (
                <th className="py-3 px-3 text-right">{headerBtn('anomalies', t('mgr_col_anomalies'))}</th>
              )}
              <th className="py-3 px-4 text-right w-20" />
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px]">
            {sortedManagers.map((m) => {
              const qcScore = m.calls?.avgScore || 0;
              const qcClass =
                qcScore >= 75
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
                  : qcScore >= 50
                  ? 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60'
                  : qcScore > 0
                  ? 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
                  : 'bg-slate-100 text-slate-500 border-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';

              const anomCount = m.anomalies?.anomalyDealsCount || 0;
              const initials = getInitials(m.managerName);

              return (
                <tr
                  key={m.managerId}
                  onClick={() => onSelectManager(m.managerId)}
                  className="group hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  {/* Manager */}
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3 min-w-[200px]">
                      <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium text-xs flex items-center justify-center shrink-0">
                        {initials || <User size={14} />}
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate max-w-[220px]">
                          {m.managerName}
                        </div>
                        {m.email && (
                          <div className="text-xs text-slate-400 truncate max-w-[220px]">
                            {m.email}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Revenue + Department Share */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
                    <div className="font-semibold text-emerald-600 dark:text-emerald-400 text-sm">
                      {fmtMoney(m.revenue)}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {m.revenueSharePercent}% {t('mgr_of_department')}
                    </div>
                  </td>

                  {/* Deals (won / open / lost without boxed wrapper) */}
                  <td className="py-3.5 px-3 text-center whitespace-nowrap tabular-nums">
                    <div className="inline-flex items-center gap-1.5 font-medium">
                      <span className="text-emerald-600 dark:text-emerald-400" title={t('status_won')}>
                        {fmtCount(m.wonLeads)}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">/</span>
                      <span className="text-blue-600 dark:text-blue-400" title={t('col_open')}>
                        {fmtCount(m.openLeads)}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">/</span>
                      <span className="text-rose-500 dark:text-rose-400" title={t('col_lost')}>
                        {fmtCount(m.lostLeads)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {t('total_count_label')} {fmtCount(m.totalLeads)}
                    </div>
                  </td>

                  {/* Conversion */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
                    <span className="inline-flex px-2 py-0.5 rounded-md text-xs font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50">
                      {m.winRate}%
                    </span>
                  </td>

                  {/* Avg Check */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                    {fmtMoney(m.avgCheck)}
                  </td>

                  {/* Avg Cycle */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                    {m.avgCycleDays} {t('kpi_days_short')}
                  </td>

                  {/* No Task */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
                    <span
                      className={`inline-flex min-w-[28px] justify-center px-2 py-0.5 rounded-md font-medium ${
                        m.noTaskLeads > 0
                          ? 'bg-orange-50 text-orange-600 dark:bg-orange-950/40 dark:text-orange-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {fmtCount(m.noTaskLeads)}
                    </span>
                  </td>

                  {/* Overdue */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
                    <span
                      className={`inline-flex min-w-[28px] justify-center px-2 py-0.5 rounded-md font-medium ${
                        m.overdueTasksLeads > 0
                          ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {fmtCount(m.overdueTasksLeads)}
                    </span>
                  </td>

                  {/* Calls */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {fmtCount(m.calls.totalCalls)}
                    </div>
                    <div className="text-xs text-slate-400">
                      {fmtDuration(m.calls.totalDurationSec, lang)}
                    </div>
                    {m.calls.speechMetrics && m.calls.speechMetrics.sampleCount > 0 && (() => {
                      const sm = m.calls.speechMetrics!;
                      const toPct = (v?: number | null) =>
                        v == null || Number.isNaN(v)
                          ? null
                          : Math.max(0, Math.min(100, Math.round(v <= 1 ? v * 100 : v)));
                      const mgrP = toPct(sm.avgTalkRatioManager);
                      const cliP = toPct(sm.avgTalkRatioClient);
                      if (mgrP == null && cliP == null) return null;
                      return (
                        <div className="text-[11px] text-indigo-600/80 dark:text-indigo-400/80 leading-tight mt-0.5">
                          {lang === 'uz' ? 'M' : 'М'} {mgrP ?? '—'}% / {lang === 'uz' ? 'C' : 'К'} {cliP ?? '—'}%
                        </div>
                      );
                    })()}
                  </td>

                  {/* Call Score (only if qcAvailable) */}
                  {qcAvailable && (
                    <td className="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
                      <span className={`inline-flex px-2 py-0.5 rounded-md text-xs font-semibold border ${qcClass}`}>
                        {qcScore > 0 ? qcScore : '—'}
                      </span>
                    </td>
                  )}

                  {/* Anomalies (only if anomalyAvailable) */}
                  {anomalyAvailable && (
                    <td className="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
                      <span
                        className={`inline-flex min-w-[28px] justify-center px-2 py-0.5 rounded-md font-medium ${
                          anomCount > 0
                            ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {fmtCount(anomCount)}
                      </span>
                    </td>
                  )}

                  {/* Hover Export + Chevron */}
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {onExportManager && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onExportManager(m.managerId);
                          }}
                          title={t('qc_export_tooltip')}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-slate-200 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
                        >
                          <Download size={14} />
                        </button>
                      )}
                      <span className="p-1 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400 group-hover:translate-x-0.5 transition-all inline-block">
                        <ChevronRight size={16} />
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
