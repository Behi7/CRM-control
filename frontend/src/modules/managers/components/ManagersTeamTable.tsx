import React, { useState, useMemo } from 'react';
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
  const { lang } = useLanguage();
  const [sortKey, setSortKey] = useState<SortKey>('revenue');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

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
      <ArrowUp size={12} className="text-blue-600 dark:text-blue-400" />
    ) : (
      <ArrowDown size={12} className="text-blue-600 dark:text-blue-400" />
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
      className={`group inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
        sortKey === key
          ? 'text-blue-600 dark:text-blue-400'
          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
      } ${align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start'}`}
    >
      <span>{label}</span>
      {renderSortIcon(key)}
    </button>
  );

  if (managers.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 p-10 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-slate-400 text-sm">
        {lang === 'uz'
          ? 'Tanlangan filtrlar bo‘yicha menejerlar topilmadi'
          : 'По выбранным фильтрам менеджеры не найдены'}
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[1060px]">
          <thead>
            <tr className="bg-slate-50/90 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
              <th className="py-3.5 px-4 text-left">{headerBtn('name', lang === 'uz' ? 'Menejer' : 'Менеджер', 'left')}</th>
              <th className="py-3.5 px-3 text-right">{headerBtn('revenue', lang === 'uz' ? 'Tushum' : 'Выручка')}</th>
              <th className="py-3.5 px-3 text-center">
                {headerBtn('deals', lang === 'uz' ? 'Bitimlar (Yut/Faol/Rad)' : 'Сделки (Усп/Акт/Отк)', 'center')}
              </th>
              <th className="py-3.5 px-3 text-right">{headerBtn('conversion', lang === 'uz' ? 'Konversiya' : 'Конверсия')}</th>
              <th className="py-3.5 px-3 text-right">{headerBtn('avgCheck', lang === 'uz' ? 'O‘rt. chek' : 'Ср. чек')}</th>
              <th className="py-3.5 px-3 text-right">{headerBtn('avgCycle', lang === 'uz' ? 'O‘rt. sikl' : 'Ср. цикл')}</th>
              <th className="py-3.5 px-3 text-right">{headerBtn('noTask', lang === 'uz' ? 'Vazifasiz' : 'Без задач')}</th>
              <th className="py-3.5 px-3 text-right">{headerBtn('overdue', lang === 'uz' ? 'Muddati o‘tgan' : 'Просрочено')}</th>
              <th className="py-3.5 px-3 text-right">{headerBtn('calls', lang === 'uz' ? 'Qo‘ng‘iroqlar' : 'Звонки')}</th>
              {qcAvailable && (
                <th className="py-3.5 px-3 text-right">{headerBtn('qcScore', lang === 'uz' ? 'Ball SN' : 'Балл КК')}</th>
              )}
              {anomalyAvailable && (
                <th className="py-3.5 px-3 text-right">{headerBtn('anomalies', lang === 'uz' ? 'Anomaliyalar' : 'Аномалии')}</th>
              )}
              <th className="py-3.5 px-4 text-right w-20" />
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
            {sortedManagers.map((m) => {
              const qcScore = m.calls?.avgScore || 0;
              const qcClass =
                qcScore >= 75
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
                  : qcScore >= 50
                  ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60'
                  : qcScore > 0
                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
                  : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';

              const anomCount = m.anomalies?.anomalyDealsCount || 0;
              const initials = getInitials(m.managerName);

              return (
                <tr
                  key={m.managerId}
                  onClick={() => onSelectManager(m.managerId)}
                  className="group hover:bg-blue-50/50 dark:hover:bg-blue-950/20 transition-colors cursor-pointer"
                >
                  {/* Менеджер */}
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3 min-w-[200px]">
                      <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                        {initials || <User size={15} />}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate max-w-[220px]">
                          {m.managerName}
                        </div>
                        {m.email && (
                          <div className="text-[11px] text-slate-400 truncate max-w-[220px]">
                            {m.email}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Выручка + % доли отдела */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap">
                    <div className="font-extrabold text-emerald-600 dark:text-emerald-400 text-sm">
                      {fmtMoney(m.revenue)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {m.revenueSharePercent}% {lang === 'uz' ? 'bo‘limdan' : 'отдела'}
                    </div>
                  </td>

                  {/* Сделки (Усп / Акт / Отк) */}
                  <td className="py-3.5 px-3 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 font-bold">
                      <span className="text-emerald-600 dark:text-emerald-400" title={lang === 'uz' ? 'Yutilgan' : 'Успешные'}>
                        {m.wonLeads}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">/</span>
                      <span className="text-blue-600 dark:text-blue-400" title={lang === 'uz' ? 'Faol' : 'Активные'}>
                        {m.openLeads}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">/</span>
                      <span className="text-rose-500 dark:text-rose-400" title={lang === 'uz' ? 'Rad etilgan' : 'Отказы'}>
                        {m.lostLeads}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {lang === 'uz' ? 'Jami:' : 'Всего:'} {m.totalLeads}
                    </div>
                  </td>

                  {/* Конверсия */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap">
                    <span className="inline-flex px-2.5 py-1 rounded-lg font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50">
                      {m.winRate}%
                    </span>
                  </td>

                  {/* Ср. чек */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap font-semibold text-slate-800 dark:text-slate-200">
                    {fmtMoney(m.avgCheck)}
                  </td>

                  {/* Ср. цикл */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap text-slate-600 dark:text-slate-300 font-medium">
                    {m.avgCycleDays} {lang === 'uz' ? 'kun' : 'дн.'}
                  </td>

                  {/* Без задач */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap">
                    <span
                      className={`inline-flex min-w-[28px] justify-center px-2 py-0.5 rounded-md font-bold ${
                        m.noTaskLeads > 0
                          ? 'bg-orange-50 text-orange-600 dark:bg-orange-950/40 dark:text-orange-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {m.noTaskLeads}
                    </span>
                  </td>

                  {/* Просрочено */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap">
                    <span
                      className={`inline-flex min-w-[28px] justify-center px-2 py-0.5 rounded-md font-bold ${
                        m.overdueTasksLeads > 0
                          ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {m.overdueTasksLeads}
                    </span>
                  </td>

                  {/* Звонки */}
                  <td className="py-3.5 px-3 text-right whitespace-nowrap">
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {m.calls.totalCalls}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {fmtDuration(m.calls.totalDurationSec, lang)}
                    </div>
                  </td>

                  {/* Балл КК (условно) */}
                  {qcAvailable && (
                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                      <span className={`inline-flex px-2 py-0.5 rounded-md font-bold border ${qcClass}`}>
                        {qcScore > 0 ? qcScore : '—'}
                      </span>
                    </td>
                  )}

                  {/* Аномалии (условно) */}
                  {anomalyAvailable && (
                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex min-w-[28px] justify-center px-2 py-0.5 rounded-md font-bold ${
                          anomCount > 0
                            ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {anomCount}
                      </span>
                    </td>
                  )}

                  {/* Действия */}
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {onExportManager && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onExportManager(m.managerId);
                          }}
                          title={lang === 'uz' ? 'Hisobotni eksport qilish' : 'Экспорт отчёта'}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 dark:hover:text-blue-400 transition-colors cursor-pointer"
                        >
                          <Download size={14} />
                        </button>
                      )}
                      <span className="p-1.5 rounded-lg text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all">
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
