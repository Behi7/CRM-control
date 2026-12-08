import { useState } from 'react';
import { CheckCircle2, XCircle, Clock, Timer, Layers, BarChart3 } from 'lucide-react';
import { WonStats, LostStats, fmtCount } from '../../types';
import { useLanguage } from '../../../../i18n/LanguageContext';

interface StageOutcomesAnalyticsProps {
  wonStats?: WonStats;
  lostStats?: LostStats;
  onStageClick?: (stageId: number) => void;
}

export default function StageOutcomesAnalytics({
  wonStats,
  lostStats,
  onStageClick,
}: StageOutcomesAnalyticsProps) {
  const { lang, t, formatDuration } = useLanguage();
  const [wonMode, setWonMode] = useState<'cohorts' | 'stages'>('cohorts');
  const [lostMode, setLostMode] = useState<'cohorts' | 'stages'>('cohorts');

  const wonTotal = wonStats?.total || 0;
  const lostTotal = lostStats?.total || 0;

  const wonMaxCohortCount = Math.max(...(wonStats?.cohorts || []).map((c) => c.count), 1);
  const lostMaxCohortCount = Math.max(...(lostStats?.cohorts || []).map((c) => c.count), 1);

  const wonMaxStageSeconds = Math.max(...(wonStats?.stagesTime || []).map((s) => s.avgSeconds), 1);
  const lostMaxStageSeconds = Math.max(...(lostStats?.stagesTimeBeforeLoss || []).map((s) => s.avgSeconds), 1);

  const formatDays = (days: number | undefined | null) => {
    if (days === null || days === undefined || isNaN(days)) return '—';
    if (days === 0) return `0 ${t('kpi_days_short')}`;
    if (days < 1) {
      const hours = Math.round(days * 24);
      return `${hours} ${t('unit_hours_short')}`;
    }
    return `${days.toFixed(1)} ${t('kpi_days_short')}`;
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      {/* CARD 1: WON */}
      <div className="ui-card p-5 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <span>{t('outcomes_won_title')}</span>
                <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {fmtCount(wonTotal)} {t('unit_pcs')}
                </span>
              </h4>
            </div>

            {wonTotal > 0 && (
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100/80 dark:bg-slate-800/70 rounded-lg text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setWonMode('cohorts')}
                  className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md transition-colors cursor-pointer ${
                    wonMode === 'cohorts'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Clock size={12} />
                  <span>{t('outcomes_cohorts')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWonMode('stages')}
                  className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md transition-colors cursor-pointer ${
                    wonMode === 'stages'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Layers size={12} />
                  <span>{t('outcomes_won_stages')}</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 divide-x divide-slate-200/80 dark:divide-slate-800 py-2 border-y border-slate-100 dark:border-slate-800/80">
            <div className="pr-4" title={wonTotal > 0 ? formatDuration((wonStats?.avgDays || 0) * 86400) : ''}>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Timer size={13} className="text-emerald-500 shrink-0" />
                <span>{t('outcomes_avg_cycle')}</span>
              </div>
              <div className="text-xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
                {wonTotal > 0 ? formatDays(wonStats?.avgDays) : '—'}
              </div>
            </div>

            <div className="pl-4" title={t('outcomes_median_won_hint')}>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <BarChart3 size={13} className="text-slate-400 shrink-0" />
                <span>{t('outcomes_median_cycle')}</span>
              </div>
              <div className="text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
                {wonTotal > 0 ? formatDays(wonStats?.medianDays) : '—'}
              </div>
            </div>
          </div>

          {wonTotal === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              {t('outcomes_no_won')}
            </div>
          ) : wonMode === 'cohorts' ? (
            <div className="space-y-2.5">
              {(wonStats?.cohorts || []).map((c) => {
                const isDominant = c.count === wonMaxCohortCount && c.count > 0;
                const widthPercent = (c.count / wonMaxCohortCount) * 100;
                return (
                  <div key={c.key} className="group">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className={isDominant ? 'text-emerald-700 dark:text-emerald-300 font-semibold' : 'text-slate-700 dark:text-slate-300 font-medium'}>
                        {lang === 'uz' ? c.labelUz : c.label}
                      </span>
                      <div className="flex items-center gap-1.5 font-medium tabular-nums">
                        <span className="text-slate-900 dark:text-white">{fmtCount(c.count)} {t('unit_pcs')}</span>
                        <span className="text-slate-400">({c.share}%)</span>
                      </div>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isDominant ? 'bg-emerald-500' : 'bg-emerald-400/75 dark:bg-emerald-500/60'
                        }`}
                        style={{ width: `${Math.max(widthPercent, c.count > 0 ? 3 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
              {(wonStats?.stagesTime || []).length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  {t('outcomes_no_stage_history')}
                </div>
              ) : (
                wonStats?.stagesTime.map((s) => {
                  const widthPercent = (s.avgSeconds / wonMaxStageSeconds) * 100;
                  return (
                    <div
                      key={s.stageId}
                      onClick={() => onStageClick?.(s.stageId)}
                      className="p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                      title={t('outcomes_stage_tooltip')}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                          {s.stageName}
                        </span>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            {formatDuration(s.avgSeconds)}
                          </span>
                          <span className="text-slate-400">
                            ({fmtCount(s.leadsCount)} {t('unit_pcs')})
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500/80 transition-all duration-300"
                          style={{ width: `${Math.max(widthPercent, 3)}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* CARD 2: LOST */}
      <div className="ui-card p-5 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <XCircle size={16} className="text-rose-500 shrink-0" />
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <span>{t('outcomes_lost_title')}</span>
                <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {fmtCount(lostTotal)} {t('unit_pcs')}
                </span>
              </h4>
            </div>

            {lostTotal > 0 && (
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100/80 dark:bg-slate-800/70 rounded-lg text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setLostMode('cohorts')}
                  className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md transition-colors cursor-pointer ${
                    lostMode === 'cohorts'
                      ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Clock size={12} />
                  <span>{t('outcomes_lost_cohorts')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLostMode('stages')}
                  className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md transition-colors cursor-pointer ${
                    lostMode === 'stages'
                      ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Layers size={12} />
                  <span>{t('outcomes_lost_stages')}</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 divide-x divide-slate-200/80 dark:divide-slate-800 py-2 border-y border-slate-100 dark:border-slate-800/80">
            <div className="pr-4" title={lostTotal > 0 ? formatDuration((lostStats?.avgDays || 0) * 86400) : ''}>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Timer size={13} className="text-rose-500 shrink-0" />
                <span>{t('outcomes_avg_loss')}</span>
              </div>
              <div className="text-xl font-semibold text-rose-600 dark:text-rose-400 tabular-nums mt-1">
                {lostTotal > 0 ? formatDays(lostStats?.avgDays) : '—'}
              </div>
            </div>

            <div className="pl-4" title={t('outcomes_median_lost_hint')}>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <BarChart3 size={13} className="text-slate-400 shrink-0" />
                <span>{t('outcomes_median_loss')}</span>
              </div>
              <div className="text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
                {lostTotal > 0 ? formatDays(lostStats?.medianDays) : '—'}
              </div>
            </div>
          </div>

          {lostTotal === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              {t('outcomes_no_lost')}
            </div>
          ) : lostMode === 'cohorts' ? (
            <div className="space-y-2.5">
              {(lostStats?.cohorts || []).map((c) => {
                const isDominant = c.count === lostMaxCohortCount && c.count > 0;
                const widthPercent = (c.count / lostMaxCohortCount) * 100;
                return (
                  <div key={c.key} className="group">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className={isDominant ? 'text-rose-700 dark:text-rose-300 font-semibold' : 'text-slate-700 dark:text-slate-300 font-medium'}>
                        {lang === 'uz' ? c.labelUz : c.label}
                      </span>
                      <div className="flex items-center gap-1.5 font-medium tabular-nums">
                        <span className="text-slate-900 dark:text-white">{fmtCount(c.count)} {t('unit_pcs')}</span>
                        <span className="text-slate-400">({c.share}%)</span>
                      </div>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isDominant ? 'bg-rose-500' : 'bg-rose-400/75 dark:bg-rose-500/60'
                        }`}
                        style={{ width: `${Math.max(widthPercent, c.count > 0 ? 3 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
              {(lostStats?.stagesTimeBeforeLoss || []).length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  {t('outcomes_no_stage_history')}
                </div>
              ) : (
                lostStats?.stagesTimeBeforeLoss.map((s) => {
                  const widthPercent = (s.avgSeconds / lostMaxStageSeconds) * 100;
                  return (
                    <div
                      key={s.stageId}
                      onClick={() => onStageClick?.(s.stageId)}
                      className="p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                      title={t('outcomes_stage_tooltip')}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[190px]">
                          {s.stageName}
                        </span>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-rose-600 dark:text-rose-400 font-semibold">
                            {formatDuration(s.avgSeconds)}
                          </span>
                          <span className="text-slate-400">
                            ({fmtCount(s.droppedCount)} {t('unit_pcs')} • {s.share}%)
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-rose-500/80 transition-all duration-300"
                          style={{ width: `${Math.max(widthPercent, 3)}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
