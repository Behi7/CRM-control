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
  const { lang, t } = useLanguage();
  const isUz = lang === 'uz';

  if (managers.length === 0) return null;

  const maxRevOrPipe = Math.max(
    ...managers.map((m) => (m.revenue || 0) + (m.openValue || 0)),
    1
  );
  const openManagers = managers.filter((m) => m.openLeads > 0);
  const speechManagers = managers.filter((m) => (m.calls?.speechMetrics?.sampleCount ?? 0) > 0);
  const toPct = (v?: number | null): number | null => {
    if (v == null || Number.isNaN(v)) return null;
    return Math.max(0, Math.min(100, Math.round(v <= 1 ? v * 100 : v)));
  };

  return (
    <div className="space-y-5">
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

      {/* 3. Speech Talk Balance (shown when at least one manager has speech metrics) */}
      {speechManagers.length > 0 && (
        <div className="ui-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {isUz ? 'Nutq balansi va jimlik' : 'Баланс речи и тишина'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isUz
                  ? "Menejer va mijoz gapirish ulushi hamda o'rtacha jimlik"
                  : 'Соотношение речи менеджера и клиента и средняя доля тишины'}
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500" />
                {isUz ? 'Menejer' : 'Менеджер'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
                {isUz ? 'Mijoz' : 'Клиент'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600" />
                {isUz ? 'Jimlik' : 'Тишина'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
            {speechManagers.map((m) => {
              const sm = m.calls.speechMetrics!;
              const mgrPct = toPct(sm.avgTalkRatioManager) ?? 0;
              const cliPct = toPct(sm.avgTalkRatioClient) ?? 0;
              const silPct = toPct(sm.avgSilenceRatio) ?? 0;
              const sum = Math.max(mgrPct + cliPct + silPct, 1);
              const mgrW = Math.round((mgrPct / sum) * 100);
              const cliW = Math.round((cliPct / sum) * 100);
              const silW = Math.max(0, 100 - mgrW - cliW);

              return (
                <div
                  key={`speech-${m.managerId}`}
                  onClick={() => onSelectManager?.(m.managerId)}
                  className="space-y-1.5 p-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer group transition-colors"
                >
                  <div className="flex items-center justify-between text-[13px] gap-3">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                      {m.managerName}{' '}
                      <span className="text-slate-400 font-normal text-xs tabular-nums">
                        ({sm.sampleCount})
                      </span>
                    </span>
                    <div className="flex items-center gap-2 text-xs shrink-0 tabular-nums">
                      <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                        {isUz ? 'M' : 'М'} {mgrPct}%
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                        {isUz ? 'C' : 'К'} {cliPct}%
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {isUz ? 'jim.' : 'тиш.'} {silPct}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                    <div style={{ width: `${mgrW}%` }} className="bg-indigo-500 h-full transition-all" />
                    <div style={{ width: `${cliW}%` }} className="bg-emerald-500 h-full transition-all" />
                    <div
                      style={{ width: `${silW}%` }}
                      className="bg-slate-300 dark:bg-slate-600 h-full transition-all"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
