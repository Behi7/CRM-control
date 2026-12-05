import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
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
import ManagersTeamTable from '../components/ManagersTeamTable';
import ManagersTeamCharts from '../components/ManagersTeamCharts';
import ManagerProfileView from '../components/ManagerProfileView';
import ExportManagersModal from '../components/ExportManagersModal';

export default function ManagersPage() {
  const { lang } = useLanguage();
  const params = useParams<{ accountId?: string }>();
  const { effectiveAccountId, applied } = useFilterContext();

  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId
    ? parseInt(params.accountId, 10)
    : effectiveAccountId || storedAccountId;

  const [searchParams, setSearchParams] = useSearchParams();
  const [searchText, setSearchText] = useState('');
  const [exportIds, setExportIds] = useState<number[] | null>(null);

  const rawManagerId = searchParams.get('managerId');
  const selectedManagerId = useMemo(() => {
    if (rawManagerId === null || rawManagerId.trim() === '') return null;
    const parsed = Number(rawManagerId);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }, [rawManagerId]);

  const handleSelectManager = useCallback(
    (managerId: number | null, options?: { replace?: boolean }) => {
      const next = new URLSearchParams(searchParams);
      if (managerId !== null) {
        next.set('managerId', String(managerId));
      } else {
        next.delete('managerId');
        next.delete('tab');
      }
      setSearchParams(next, { replace: options?.replace ?? false });
    },
    [searchParams, setSearchParams]
  );

  const prevAccountRef = useRef<number>(accountId);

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

  const selectedManager = useMemo(
    () =>
      selectedManagerId !== null
        ? allManagers.find((m) => m.managerId === selectedManagerId) || null
        : null,
    [allManagers, selectedManagerId]
  );

  useEffect(() => {
    if (prevAccountRef.current !== accountId) {
      prevAccountRef.current = accountId;
      if (searchParams.has('managerId') || searchParams.has('tab')) {
        const next = new URLSearchParams(searchParams);
        next.delete('managerId');
        next.delete('tab');
        setSearchParams(next, { replace: true });
      }
      return;
    }

    const hasMalformedManagerId = rawManagerId !== null && selectedManagerId === null;
    const hasMissingManager =
      selectedManagerId !== null &&
      !overviewQuery.isLoading &&
      overviewQuery.isSuccess &&
      overviewQuery.data?.accountId === accountId &&
      !allManagers.some((m) => m.managerId === selectedManagerId);
    const hasOrphanedTab = rawManagerId === null && searchParams.has('tab');

    if (hasMalformedManagerId || hasMissingManager || hasOrphanedTab) {
      const next = new URLSearchParams(searchParams);
      next.delete('managerId');
      next.delete('tab');
      setSearchParams(next, { replace: true });
    }
  }, [
    accountId,
    allManagers,
    overviewQuery.data?.accountId,
    overviewQuery.isLoading,
    overviewQuery.isSuccess,
    rawManagerId,
    searchParams,
    selectedManagerId,
    setSearchParams,
  ]);

  const periodLabel =
    applied.dateFrom || applied.dateTo
      ? `${applied.dateFrom || '...'} — ${applied.dateTo || '...'}`
      : undefined;

  return (
    <div className="p-4 lg:p-6 mx-auto max-w-[1920px] space-y-6">
      {/* Shared FilterBar */}
      <FilterBar showStatus={true}>
        {!selectedManager && (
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
        )}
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
          {(overviewQuery.error as Error)?.message || (lang === 'uz' ? 'Noma’lum xato' : 'Неизвестная ошибка')}
        </div>
      ) : selectedManager ? (
        /* Mode 2: Selected Manager Profile */
        <ManagerProfileView
          accountId={accountId}
          manager={selectedManager}
          managers={allManagers}
          qcAvailable={!!data?.qcAvailable}
          anomalyAvailable={!!data?.anomalyAvailable}
          onBack={() => handleSelectManager(null)}
          onSelectManager={(id) => handleSelectManager(id)}
          onExport={() => setExportIds([selectedManager.managerId])}
        />
      ) : (
        /* Mode 1: Team Overview */
        <>
          {/* Team Summary KPIs */}
          {data?.summary && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
                <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                  <DollarSign size={14} className="text-emerald-500" />
                  {lang === 'uz' ? 'Umumiy tushum' : 'Выручка команды'}
                </span>
                <div className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1.5">
                  {fmtMoney(data.summary.totalRevenue)}
                </div>
                <span className="text-xs text-slate-400 mt-0.5 block">
                  {data.summary.wonLeads} {lang === 'uz' ? 'ta yutilgan bitim' : 'успешных сделок'}
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
                <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                  <Briefcase size={14} className="text-blue-500" />
                  {lang === 'uz' ? 'Faol bitimlar' : 'Активных сделок'}
                </span>
                <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1.5">
                  {data.summary.openLeads}{' '}
                  <span className="text-sm font-medium text-slate-400">/ {data.summary.totalLeads}</span>
                </div>
                <span className="text-xs text-slate-400 mt-0.5 block">
                  {fmtMoney(data.summary.totalOpenValue)} {lang === 'uz' ? 'ishda' : 'в работе'}
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
                <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                  <AlertTriangle size={14} className="text-orange-500" />
                  {lang === 'uz' ? 'Vazifasiz / Kechik.' : 'Без задач / Просрочено'}
                </span>
                <div className="text-xl sm:text-2xl font-extrabold text-orange-600 dark:text-orange-400 mt-1.5">
                  {data.summary.noTaskLeads}{' '}
                  <span className="text-rose-500 text-lg">/ {data.summary.overdueTasksLeads}</span>
                </div>
                <span className="text-xs text-slate-400 mt-0.5 block">
                  {lang === 'uz' ? 'nazorat talab qiladi' : 'требуют внимания'}
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
                <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                  <Headphones size={14} className="text-indigo-500" />
                  {lang === 'uz' ? 'Jamoa qo‘ng‘iroqlari' : 'Звонки команды'}
                </span>
                <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1.5">
                  {data.summary.totalCalls}
                </div>
                <span className="text-xs text-slate-400 mt-0.5 block">
                  {data.qcAvailable
                    ? `${lang === 'uz' ? 'O‘rt. sifat balli:' : 'Ср. балл КК:'} ${data.summary.avgQcScore}`
                    : `${data.summary.managersCount} ${lang === 'uz' ? 'ta faol menejer' : 'активных менеджеров'}`}
                </span>
              </div>
            </div>
          )}

          {/* Full-width Team Table */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-blue-600 dark:text-blue-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {lang === 'uz'
                    ? `Menejerlar reytingi (${filteredManagers.length})`
                    : `Рейтинг менеджеров (${filteredManagers.length})`}
                </span>
              </div>

              {filteredManagers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExportIds(filteredManagers.map((m) => m.managerId))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-300 dark:border-blue-800/60 transition-colors cursor-pointer"
                >
                  <Download size={14} />
                  <span>{lang === 'uz' ? 'Eksport (PDF / JPG / PNG)' : 'Экспорт (PDF / JPG / PNG)'}</span>
                </button>
              )}
            </div>

            <ManagersTeamTable
              managers={filteredManagers}
              qcAvailable={!!data?.qcAvailable}
              anomalyAvailable={!!data?.anomalyAvailable}
              onSelectManager={(id) => handleSelectManager(id)}
              onExportManager={(id) => setExportIds([id])}
            />
          </div>

          {/* Spacious Team Charts */}
          <ManagersTeamCharts
            managers={filteredManagers}
            onSelectManager={(id) => handleSelectManager(id)}
          />
        </>
      )}

      {exportIds !== null && data && (
        <ExportManagersModal
          managers={allManagers}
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
