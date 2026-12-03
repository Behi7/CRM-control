import React, { useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Users,
  DollarSign,
  Briefcase,
  AlertTriangle,
  Headphones,
  Download,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { managersApi, fmtMoney } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useFilterContext } from '../../../shared/context/FilterContext';
import FilterBar from '../../../shared/components/FilterBar';
import ManagersTeamCharts from '../components/ManagersTeamCharts';
import ManagerDossierCard from '../components/ManagerDossierCard';
import ExportManagersModal from '../components/ExportManagersModal';

export default function ManagersPage() {
  const { lang } = useLanguage();
  const params = useParams<{ accountId?: string }>();
  const { effectiveAccountId, applied } = useFilterContext();

  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId
    ? parseInt(params.accountId, 10)
    : effectiveAccountId || storedAccountId;

  const [searchText, setSearchText] = useState('');
  const [expandedManagerId, setExpandedManagerId] = useState<number | null>(null);
  const [exportIds, setExportIds] = useState<number[] | null>(null);

  const overviewQuery = useQuery({
    queryKey: [
      'managers-overview',
      accountId,
      applied.pipelineId,
      applied.managerIds,
      applied.tagIds,
      applied.status,
      applied.dateFrom,
      applied.dateTo,
    ],
    queryFn: () =>
      managersApi.getOverview(accountId, {
        pipelineId: applied.pipelineId || undefined,
        managers: applied.managerIds.length > 0 ? applied.managerIds : undefined,
        tags: applied.tagIds.length > 0 ? applied.tagIds : undefined,
        dealStatus: applied.status !== 'all' ? applied.status : undefined,
        dateFrom: applied.dateFrom || undefined,
        dateTo: applied.dateTo || undefined,
      }),
    enabled: !!accountId,
    staleTime: 30_000,
  });

  const data = overviewQuery.data;
  const allManagers = data?.managers || [];

  const filteredManagers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return allManagers;
    return allManagers.filter(
      (m) =>
        m.managerName.toLowerCase().includes(q) ||
        (m.email && m.email.toLowerCase().includes(q))
    );
  }, [allManagers, searchText]);

  const periodLabel =
    applied.dateFrom || applied.dateTo
      ? `${applied.dateFrom || '...'} — ${applied.dateTo || '...'}`
      : undefined;

  return (
    <div className="p-4 lg:p-6 mx-auto max-w-[1920px] space-y-6">
      {/* 1. Shared FilterBar */}
      <FilterBar showStatus={true}>
        <div className="relative min-w-[190px] max-w-xs">
          <Search size={13} className="absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={lang === 'uz' ? 'Menejer ismi...' : 'Поиск менеджера...'}
            className="w-full pl-8 pr-7 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
          />
          {searchText && (
            <button
              type="button"
              onClick={() => setSearchText('')}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </FilterBar>

      {overviewQuery.isLoading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 size={28} className="animate-spin text-blue-600" />
          <span className="text-xs">
            {lang === 'uz' ? 'Menejerlar tahlili yuklanmoqda...' : 'Загрузка данных по менеджерам...'}
          </span>
        </div>
      ) : overviewQuery.isError ? (
        <div className="bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-2xl p-6 text-sm">
          {lang === 'uz' ? 'Ma’lumotlarni yuklashda xatolik: ' : 'Ошибка загрузки модуля менеджеров: '}
          {(overviewQuery.error as any)?.message || 'Неизвестная ошибка'}
        </div>
      ) : (
        <>
          {/* 2. Team Summary KPIs */}
          {data?.summary && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
                <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                  <DollarSign size={13} className="text-emerald-500" />
                  {lang === 'uz' ? 'Umumiy tushum' : 'Выручка команды'}
                </span>
                <div className="text-lg sm:text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
                  {fmtMoney(data.summary.totalRevenue)}
                </div>
                <span className="text-[11px] text-slate-400">
                  {data.summary.wonLeads} {lang === 'uz' ? 'ta yutilgan bitim' : 'успешных сделок'}
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
                <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                  <Briefcase size={13} className="text-blue-500" />
                  {lang === 'uz' ? 'Faol bitimlar' : 'Активных сделок'}
                </span>
                <div className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-1">
                  {data.summary.openLeads}{' '}
                  <span className="text-xs font-medium text-slate-400">/ {data.summary.totalLeads}</span>
                </div>
                <span className="text-[11px] text-slate-400">
                  {fmtMoney(data.summary.totalOpenValue)} {lang === 'uz' ? 'ishda' : 'в работе'}
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
                <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                  <AlertTriangle size={13} className="text-orange-500" />
                  {lang === 'uz' ? 'Vazifasiz / Kechik.' : 'Без задач / Просрочено'}
                </span>
                <div className="text-lg sm:text-xl font-extrabold text-orange-600 dark:text-orange-400 mt-1">
                  {data.summary.noTaskLeads}{' '}
                  <span className="text-rose-500 text-base">/ {data.summary.overdueTasksLeads}</span>
                </div>
                <span className="text-[11px] text-slate-400">
                  {lang === 'uz' ? 'nazorat talab qiladi' : 'требуют внимания'}
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
                <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                  <Headphones size={13} className="text-indigo-500" />
                  {lang === 'uz' ? 'Jamoa qo‘ng‘iroqlari' : 'Звонки команды'}
                </span>
                <div className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-1">
                  {data.summary.totalCalls}
                </div>
                <span className="text-[11px] text-slate-400">
                  {data.qcAvailable
                    ? `${lang === 'uz' ? 'O‘rt. sifat balli:' : 'Ср. балл КК:'} ${data.summary.avgQcScore}`
                    : `${data.summary.managersCount} ${lang === 'uz' ? 'ta faol menejer' : 'активных менеджеров'}`}
                </span>
              </div>
            </div>
          )}

          {/* 3. Team Charts */}
          <ManagersTeamCharts
            managers={filteredManagers}
            onSelectManager={(id) =>
              setExpandedManagerId((prev) => (prev === id ? null : id))
            }
          />

          {/* 4. Manager Cards Header + Export */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-blue-600 dark:text-blue-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {lang === 'uz'
                    ? `Menejerlar profili (${filteredManagers.length})`
                    : `Досье менеджеров (${filteredManagers.length})`}
                </span>
              </div>

              {filteredManagers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExportIds(filteredManagers.map((m) => m.managerId))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-300 dark:border-blue-800/60 transition-colors cursor-pointer"
                >
                  <Download size={14} />
                  <span>{lang === 'uz' ? 'Eksport (PDF / JPG)' : 'Экспорт (PDF / JPG)'}</span>
                </button>
              )}
            </div>

            {filteredManagers.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-slate-400 text-xs">
                {lang === 'uz'
                  ? 'Tanlangan filtrlar bo‘yicha menejerlar topilmadi'
                  : 'По выбранным фильтрам менеджеры не найдены'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredManagers.map((m) => (
                  <ManagerDossierCard
                    key={m.managerId}
                    manager={m}
                    qcAvailable={!!data?.qcAvailable}
                    anomalyAvailable={!!data?.anomalyAvailable}
                    isExpanded={expandedManagerId === m.managerId}
                    onToggleExpand={() =>
                      setExpandedManagerId((prev) =>
                        prev === m.managerId ? null : m.managerId
                      )
                    }
                    onExport={() => setExportIds([m.managerId])}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {exportIds !== null && data && (
        <ExportManagersModal
          managers={filteredManagers}
          initialSelectedIds={exportIds}
          qcAvailable={data.qcAvailable}
          anomalyAvailable={data.anomalyAvailable}
          accountName={data.accountName}
          periodLabel={periodLabel}
          onClose={() => setExportIds(null)}
        />
      )}
    </div>
  );
}
