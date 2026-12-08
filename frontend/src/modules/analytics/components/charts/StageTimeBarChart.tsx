import { Clock, ChevronRight } from 'lucide-react';
import { useLanguage } from '../../../../i18n/LanguageContext';
import { fmtCount } from '../../types';
import { StageStatItem } from '../StagesStatsTable';

interface StageTimeBarChartProps {
  items: StageStatItem[];
  onStageClick?: (stageId: number) => void;
}

export default function StageTimeBarChart({ items = [], onStageClick }: StageTimeBarChartProps) {
  const { t, formatDuration } = useLanguage();

  const workingStages = items.filter(
    (s) => s.externalId !== '142' && s.externalId !== '143',
  );

  const maxDuration = Math.max(
    ...workingStages.map((s) => s.avgSecondsActual || 0),
    1,
  );

  const totalCycleSeconds = workingStages.reduce(
    (sum, s) => sum + (s.avgSecondsActual || 0),
    0,
  );

  if (workingStages.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center gap-2">
          <Clock size={16} className="text-slate-400 shrink-0" />
          <h4 className="font-semibold text-sm text-slate-900 dark:text-white">
            {t('stage_speed_title')}
          </h4>
        </div>

        {totalCycleSeconds > 0 && (
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {t('stage_total_cycle')}{' '}
            <strong className="font-semibold text-slate-800 dark:text-slate-200">
              {formatDuration(totalCycleSeconds)}
            </strong>
          </div>
        )}
      </div>

      {/* Horizontal Stage Bars List */}
      <div className="space-y-2.5">
        {workingStages.map((stage, idx) => {
          const durSeconds = stage.avgSecondsActual || 0;
          const widthPct = durSeconds > 0 ? Math.max(6, Math.min(100, Math.round((durSeconds / maxDuration) * 100))) : 3;

          return (
            <div
              key={stage.stageId}
              onClick={() => onStageClick && onStageClick(stage.stageId)}
              className="group p-3 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
              title={`${stage.name}: ${formatDuration(stage.avgSecondsActual)} (${fmtCount(stage.activeLeadsCount)} ${t('analytics_in_work')}, ${fmtCount(stage.leadsCount)} ${t('stage_passed')})`}
            >
              {/* Stage Title and Meta Row */}
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-medium flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                    {stage.name}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums">
                  {stage.activeLeadsCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-md font-medium bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                      {fmtCount(stage.activeLeadsCount)} {t('analytics_in_work')}
                    </span>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500">
                      0 {t('analytics_in_work')}
                    </span>
                  )}
                  <span className="text-slate-300 dark:text-slate-700">•</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {fmtCount(stage.leadsCount)} {t('stage_passed')}
                  </span>
                  <ChevronRight size={14} className="text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </div>

              {/* Bar track and fill */}
              <div className="w-full bg-slate-100 dark:bg-slate-800/80 rounded-md h-6 p-0.5 relative flex items-center overflow-hidden">
                <div
                  className={`h-full rounded transition-all duration-300 flex items-center px-2 text-xs font-medium tabular-nums select-none ${
                    durSeconds > 0
                      ? 'bg-indigo-600/85 dark:bg-indigo-500/80 text-white'
                      : 'bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                  style={{ width: `${widthPct}%` }}
                >
                  {durSeconds > 0 && widthPct >= 20 && (
                    <span className="truncate">{formatDuration(stage.avgSecondsActual)}</span>
                  )}
                </div>

                {(durSeconds === 0 || widthPct < 20) && (
                  <span className="ml-2 text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums select-none">
                    {durSeconds > 0 ? formatDuration(stage.avgSecondsActual) : t('stage_zero_sec')}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
