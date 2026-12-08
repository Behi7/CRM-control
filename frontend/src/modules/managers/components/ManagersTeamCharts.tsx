import { ManagerOverviewItem, fmtMoney } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';

interface ManagersTeamChartsProps {
  managers: ManagerOverviewItem[];
  onSelectManager?: (managerId: number) => void;
}

export default function ManagersTeamCharts({
  managers,
  onSelectManager,
}: ManagersTeamChartsProps) {
  const { t } = useLanguage();

  if (managers.length === 0) return null;

  const maxRevOrPipe = Math.max(
    ...managers.map((m) => (m.revenue || 0) + (m.openValue || 0)),
    1
  );
  const openManagers = managers.filter((m) => m.openLeads > 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* 1. Revenue, open value & department share */}
      <div className="ui-card p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t('mgr_chart_rev_title')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t('mgr_chart_rev_sub')}
          </p>
        </div>

        <div className="space-y-1.5">
          {managers.map((m) => {
            const wonW = Math.round(((m.revenue || 0) / maxRevOrPipe) * 100);
            const openW = Math.round(((m.openValue || 0) / maxRevOrPipe) * 100);
            return (
              <div
                key={m.managerId}
                onClick={() => onSelectManager?.(m.managerId)}
                className="space-y-1.5 p-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer group transition-colors"
              >
                <div className="flex items-center justify-between text-[13px] gap-3">
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                    {m.managerName}
                  </span>
                  <div className="flex items-center gap-2 text-xs shrink-0 tabular-nums">
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      {fmtMoney(m.revenue)}
                    </span>
                    {m.openValue > 0 && (
                      <span className="text-blue-500 dark:text-blue-400 font-medium">
                        + {fmtMoney(m.openValue)}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-medium">
                      {m.revenueSharePercent}% {t('mgr_of_department')}
                    </span>
                  </div>
                </div>
                <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                  <div
                    style={{ width: `${wonW}%` }}
                    className="bg-emerald-500 h-full transition-all"
                    title={`${t('mgr_col_revenue')}: ${fmtMoney(m.revenue)}`}
                  />
                  <div
                    style={{ width: `${openW}%` }}
                    className="bg-blue-500 h-full transition-all"
                    title={`${t('col_open')}: ${fmtMoney(m.openValue)}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Active deals discipline */}
      <div className="ui-card p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t('mgr_chart_disc_title')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t('mgr_chart_disc_sub')}
          </p>
        </div>

        <div className="space-y-1.5">
          {openManagers.length === 0 ? (
            <div className="text-[13px] text-slate-400 py-10 text-center">
              {t('mgr_no_active_deals')}
            </div>
          ) : (
            openManagers.map((m) => {
              const openTot = Math.max(m.openLeads, 1);
              const noTask = Math.min(openTot, m.noTaskLeads);
              const overdue = Math.min(openTot - noTask, m.overdueTasksLeads);
              const healthy = Math.max(0, openTot - noTask - overdue);

              const healthyPct = Math.round((healthy / openTot) * 100);
              const noTaskPct = Math.round((noTask / openTot) * 100);
              const overduePct = Math.max(0, 100 - healthyPct - noTaskPct);

              return (
                <div
                  key={`disc-${m.managerId}`}
                  onClick={() => onSelectManager?.(m.managerId)}
                  className="space-y-1.5 p-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer group transition-colors"
                >
                  <div className="flex items-center justify-between text-[13px] gap-3">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                      {m.managerName}{' '}
                      <span className="text-slate-400 font-normal text-xs tabular-nums">
                        ({m.openLeads} {t('mgr_active_short')})
                      </span>
                    </span>
                    <div className="flex items-center gap-2.5 text-xs shrink-0 tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        {healthyPct}%
                      </span>
                      {noTask > 0 && (
                        <span className="text-orange-600 dark:text-orange-400 font-medium">
                          {t('mgr_col_no_task')}: {noTask}
                        </span>
                      )}
                      {overdue > 0 && (
                        <span className="text-rose-500 font-medium">
                          {t('mgr_overdue_short')}: {overdue}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                    <div style={{ width: `${healthyPct}%` }} className="bg-emerald-500 h-full transition-all" />
                    <div style={{ width: `${noTaskPct}%` }} className="bg-orange-500 h-full transition-all" />
                    <div style={{ width: `${overduePct}%` }} className="bg-rose-500 h-full transition-all" />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
