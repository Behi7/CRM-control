import React from 'react';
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
  const { lang } = useLanguage();

  if (managers.length === 0) return null;

  const maxRevOrPipe = Math.max(
    ...managers.map((m) => (m.revenue || 0) + (m.openValue || 0)),
    1
  );
  const openManagers = managers.filter((m) => m.openLeads > 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* 1. Выручка, потенциал в работе и доля в отделе */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'uz'
                ? 'Tushum, ishdagi potensial va bo‘limdagi ulush (%)'
                : 'Выручка, потенциал в работе и доля в отделе (%)'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'uz'
                ? 'Yashil — keltirilgan tushum • Ko‘k — faol bitimlar summasi'
                : 'Зелёный — принесённая выручка • Синий — сумма активных сделок в работе'}
            </p>
          </div>
          <span className="text-[11px] text-slate-400 font-medium">
            {lang === 'uz' ? 'Profilni ochish uchun bosing' : 'Нажмите на строку для профиля'}
          </span>
        </div>

        <div className="space-y-2">
          {managers.map((m) => {
            const wonW = Math.round(((m.revenue || 0) / maxRevOrPipe) * 100);
            const openW = Math.round(((m.openValue || 0) / maxRevOrPipe) * 100);
            return (
              <div
                key={m.managerId}
                onClick={() => onSelectManager?.(m.managerId)}
                className="space-y-1.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer group transition-colors"
              >
                <div className="flex items-center justify-between text-xs sm:text-sm gap-3">
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    {m.managerName}
                  </span>
                  <div className="flex items-center gap-2 text-xs shrink-0">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                      {fmtMoney(m.revenue)}
                    </span>
                    {m.openValue > 0 && (
                      <span className="text-blue-500 dark:text-blue-400 text-[11px] font-medium">
                        + {fmtMoney(m.openValue)}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">
                      {m.revenueSharePercent}% {lang === 'uz' ? 'bo‘limdan' : 'отдела'}
                    </span>
                  </div>
                </div>
                <div className="w-full h-3.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                  <div
                    style={{ width: `${wonW}%` }}
                    className="bg-emerald-500 h-full transition-all"
                    title={`${lang === 'uz' ? 'Tushum' : 'Выручка'}: ${fmtMoney(m.revenue)}`}
                  />
                  <div
                    style={{ width: `${openW}%` }}
                    className="bg-blue-500 h-full transition-all"
                    title={`${lang === 'uz' ? 'Ishda' : 'В работе'}: ${fmtMoney(m.openValue)}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Дисциплина по активным сделкам */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'uz'
                ? 'Faol bitimlar intizomi (vazifalar holati)'
                : 'Дисциплина по активным сделкам (наличие задач)'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'uz'
                ? 'Yashil: vazifa bor • To‘q sariq: vazifasiz • Qizil: muddati o‘tgan'
                : 'Зелёный: задача в срок • Оранжевый: без задач • Красный: задача просрочена'}
            </p>
          </div>
          <span className="text-[11px] text-slate-400 font-medium">
            {lang === 'uz' ? 'Profilni ochish uchun bosing' : 'Нажмите на строку для профиля'}
          </span>
        </div>

        <div className="space-y-2">
          {openManagers.length === 0 ? (
            <div className="text-xs text-slate-400 py-10 text-center">
              {lang === 'uz' ? 'Faol bitimlar mavjud emas' : 'Нет активных сделок по выбранным фильтрам'}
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
                  className="space-y-1.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer group transition-colors"
                >
                  <div className="flex items-center justify-between text-xs sm:text-sm gap-3">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      {m.managerName}{' '}
                      <span className="text-slate-400 font-normal text-xs">
                        ({m.openLeads} {lang === 'uz' ? 'faol' : 'акт.'})
                      </span>
                    </span>
                    <div className="flex items-center gap-2.5 text-xs shrink-0">
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                        {healthyPct}%
                      </span>
                      {noTask > 0 && (
                        <span className="text-orange-500 font-semibold">
                          {lang === 'uz' ? 'Vazifasiz' : 'Без задач'}: {noTask}
                        </span>
                      )}
                      {overdue > 0 && (
                        <span className="text-rose-500 font-semibold">
                          {lang === 'uz' ? 'Kechik.' : 'Просроч.'}: {overdue}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-3.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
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
