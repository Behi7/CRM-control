import { HelpCircle } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { fmtCount } from '../types';

export interface StageStatItem {
  stageId: number;
  externalId: string;
  name: string;
  avgSecondsActual: number | null;
  avgSecondsIncludingSkips: number | null;
  skipsCount: number;
  leadsCount: number;
  activeLeadsCount: number;
}

interface StagesStatsTableProps {
  items: StageStatItem[];
  onStageClick: (stageId: number) => void;
}

export default function StagesStatsTable({ items, onStageClick }: StagesStatsTableProps) {
  const { t, formatDuration } = useLanguage();

  return (
    <div className="ui-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="px-4 py-3 text-left">{t('col_stage')}</th>
              <th className="px-4 py-3 text-right">
                <span className="inline-flex items-center gap-1">
                  {t('col_avg_time_actual')}
                  <span title={t('tooltip_actual')} className="cursor-help text-slate-400">
                    <HelpCircle size={13} />
                  </span>
                </span>
              </th>
              <th className="px-4 py-3 text-right">
                <span className="inline-flex items-center gap-1">
                  {t('col_avg_time_skips')}
                  <span title={t('tooltip_skips')} className="cursor-help text-slate-400">
                    <HelpCircle size={13} />
                  </span>
                </span>
              </th>
              <th className="px-4 py-3 text-right">
                <span className="inline-flex items-center gap-1">
                  {t('col_skips')}
                  <span title={t('tooltip_skips_count')} className="cursor-help text-slate-400">
                    <HelpCircle size={13} />
                  </span>
                </span>
              </th>
              <th className="px-4 py-3 text-right">
                <span className="inline-flex items-center gap-1">
                  {t('col_passed_stage')}
                  <span title={t('tooltip_passed')} className="cursor-help text-slate-400">
                    <HelpCircle size={13} />
                  </span>
                </span>
              </th>
              <th className="px-4 py-3 text-right">
                <span className="inline-flex items-center gap-1">
                  {t('col_active_stage')}
                  <span title={t('tooltip_active')} className="cursor-help text-slate-400">
                    <HelpCircle size={13} />
                  </span>
                </span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
            {items.map((s) => {
              const isWon = s.externalId === '142';
              const isLost = s.externalId === '143';

              return (
                <tr
                  key={s.stageId}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  onClick={() => onStageClick(s.stageId)}
                >
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                    <span className="inline-flex items-center gap-2">
                      {isWon && <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />}
                      {isLost && <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />}
                      <span>{s.name}</span>
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                    {isWon || isLost ? '—' : formatDuration(s.avgSecondsActual)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                    {isWon || isLost ? '—' : formatDuration(s.avgSecondsIncludingSkips)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                    {isWon || isLost ? '—' : fmtCount(s.skipsCount)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                    {fmtCount(s.leadsCount)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-slate-900 dark:text-slate-100">
                    {fmtCount(s.activeLeadsCount)}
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
