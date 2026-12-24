import { User, Hexagon } from 'lucide-react';
import { QcManagerStat } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';

interface QcManagerCardsProps {
  managers?: QcManagerStat[];
  selectedManagerId?: number | null;
  onSelectManager: (id: number | null) => void;
  onOpenRadar: (managerIndex: number) => void;
  isLoading?: boolean;
}

export default function QcManagerCards({
  managers = [],
  selectedManagerId,
  onSelectManager,
  onOpenRadar,
  isLoading = false,
}: QcManagerCardsProps) {
  const { lang, t } = useLanguage();
  const isUz = lang === 'uz';

  const toPct = (val?: number | null): number | null => {
    if (val === null || val === undefined || Number.isNaN(val)) return null;
    return Math.max(0, Math.min(100, Math.round(val <= 1 ? val * 100 : val)));
  };

  const formatDuration = (seconds: number): string => {
    if (!seconds || seconds <= 0) return t('qc_dur_zero');
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    if (hours > 0) {
      return `${hours} ${t('qc_dur_h')} ${mins} ${t('qc_dur_m')}`;
    }
    return `${mins} ${t('qc_dur_m')}`;
  };

  if (isLoading) {
    return (
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="ui-section-label">{t('qc_managers_section')}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-40 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
      </section>
    );
  }

  if (managers.length === 0) {
    return (
      <section className="space-y-3">
        <span className="ui-section-label block">{t('qc_managers_section')}</span>
        <div className="ui-card p-6 text-center text-slate-400 text-[13px]">
          {t('qc_managers_empty')}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      {/* Quiet Section Label + Subtle Reset Link */}
      <div className="flex items-center justify-between gap-2">
        <span className="ui-section-label">{t('qc_managers_section')}</span>
        {selectedManagerId != null && (
          <button
            type="button"
            onClick={() => onSelectManager(null)}
            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            {t('reset')}
          </button>
        )}
      </div>

      {/* Grid of Manager Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {managers.map((m, idx) => {
          const isSelected = selectedManagerId === m.managerId;
          const score = m.avgScore;
          const barColor =
            score >= 75
              ? 'bg-emerald-500'
              : score >= 50
              ? 'bg-amber-500'
              : score > 0
              ? 'bg-rose-500'
              : 'bg-slate-300 dark:bg-slate-700';

          const initials = m.managerName
            ? m.managerName
                .split(' ')
                .map((n) => n[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()
            : '';

          return (
            <div
              key={m.managerId ?? m.managerName}
              onClick={() => onSelectManager(isSelected ? null : (m.managerId ?? null))}
              className={`rounded-xl border bg-white dark:bg-slate-900 p-5 transition-colors cursor-pointer group ${
                isSelected
                  ? 'border-indigo-500 dark:border-indigo-400 ring-1 ring-indigo-500/20'
                  : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {/* Top Row: Monochrome Initials Avatar + Name + Hover Actions */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center justify-center shrink-0">
                    {initials || <User size={14} />}
                  </div>
                  <h3
                    className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate"
                    title={m.managerName}
                  >
                    {m.managerName}
                  </h3>
                </div>

                <div
                  className={`flex items-center gap-1 shrink-0 transition-opacity ${
                    isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenRadar(idx);
                    }}
                    title={t('qc_radar_btn')}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Hexagon size={15} />
                  </button>
                </div>
              </div>

              {/* Hero Row: Score + Compliance Pill */}
              <div className="mt-4 flex items-baseline justify-between gap-2">
                <div className="flex items-baseline">
                  <span className="ui-kpi-value text-slate-900 dark:text-slate-50">
                    {score > 0 ? score : '—'}
                  </span>
                  <span className="text-xs font-normal text-slate-400 ml-1">/ 100</span>
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                  {t('qc_compliance_short')} {m.compliancePercent}%
                </span>
              </div>

              {/* Hairline Progress Bar */}
              <div className="mt-3 h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                  style={{ width: `${score > 0 ? Math.max(4, Math.min(100, score)) : 0}%` }}
                />
              </div>

              {/* Compact Speech Metrics Row */}
              {m.speechMetrics && m.speechMetrics.sampleCount > 0 && (() => {
                const sm = m.speechMetrics!;
                const mgrPct = toPct(sm.avgTalkRatioManager);
                const cliPct = toPct(sm.avgTalkRatioClient);
                const silPct = toPct(sm.avgSilenceRatio);
                const total = (mgrPct ?? 0) + (cliPct ?? 0);
                const mgrBar = total > 0 ? Math.round(((mgrPct ?? 0) / total) * 100) : 50;
                const cliBar = total > 0 ? 100 - mgrBar : 50;
                return (
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <div className="w-10 h-1 rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800 shrink-0">
                        <div className="h-full bg-indigo-500" style={{ width: `${mgrBar}%` }} />
                        <div className="h-full bg-emerald-500" style={{ width: `${cliBar}%` }} />
                      </div>
                      <span className="truncate">
                        {isUz ? 'M' : 'М'} {mgrPct ?? '—'}% / {isUz ? 'C' : 'К'} {cliPct ?? '—'}%
                      </span>
                    </div>
                    <span className="shrink-0">
                      {isUz ? 'jim.' : 'тиш.'} {silPct ?? '—'}%
                      {sm.avgOverlapCount != null && sm.avgOverlapCount > 0
                        ? ` · ${sm.avgOverlapCount.toFixed(1)} ${isUz ? "bo'l." : 'пер.'}`
                        : ''}
                    </span>
                  </div>
                );
              })()}

              {/* Footer Row */}
              <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[13px] tabular-nums">
                <span className="text-slate-600 dark:text-slate-300 truncate">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{m.totalCalls}</span>{' '}
                  <span className="text-slate-400">({m.analyzedCalls})</span>
                  <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                  <span>{formatDuration(m.totalDurationSec)}</span>
                </span>
                <span
                  className={
                    m.lowScoreCalls > 0
                      ? 'text-rose-600 dark:text-rose-400 font-medium shrink-0'
                      : 'text-slate-400 shrink-0'
                  }
                >
                  {m.lowScoreCalls} {t('qc_errors_short')}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
