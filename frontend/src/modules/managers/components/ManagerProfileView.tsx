import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Download,
  Loader2,
  User,
} from 'lucide-react';
import {
  ManagerOverviewItem,
  managersApi,
  fmtMoney,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useFilterContext } from '../../../shared/context/FilterContext';
import ManagerProfileKpis from './ManagerProfileKpis';
import ManagerDynamicsChart from './ManagerDynamicsChart';
import ManagerProfileLists from './ManagerProfileLists';

interface ManagerProfileViewProps {
  accountId: number;
  manager: ManagerOverviewItem;
  managers: ManagerOverviewItem[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  onBack: () => void;
  onSelectManager: (managerId: number) => void;
  onExport: () => void;
}

function getInitials(name: string): string {
  return (name || '')
    .split(/\s+/)
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export default function ManagerProfileView({
  accountId,
  manager,
  managers,
  qcAvailable,
  anomalyAvailable,
  onBack,
  onSelectManager,
  onExport,
}: ManagerProfileViewProps) {
  const { lang } = useLanguage();
  const { applied } = useFilterContext();

  const detailQuery = useQuery({
    queryKey: [
      'manager-detail',
      accountId,
      manager.managerId,
      applied.pipelineId,
      applied.tagIds,
      applied.status,
      applied.dateFrom,
      applied.dateTo,
    ],
    queryFn: () =>
      managersApi.getDetail(accountId, manager.managerId, {
        pipelineId: applied.pipelineId || undefined,
        tags: applied.tagIds.length > 0 ? applied.tagIds : undefined,
        dealStatus: applied.status !== 'all' ? applied.status : undefined,
        dateFrom: applied.dateFrom || undefined,
        dateTo: applied.dateTo || undefined,
      }),
    enabled: !!accountId && !!manager.managerId,
    staleTime: 30_000,
  });

  const initials = getInitials(manager.managerName);

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft size={14} />
              <span>{lang === 'uz' ? 'Barcha menejerlar' : 'Все менеджеры'}</span>
            </button>

            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs">
                {initials || <User size={18} />}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                    {manager.managerName}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
                    {fmtMoney(manager.revenue)} ({manager.revenueSharePercent}% {lang === 'uz' ? 'bo‘limdan' : 'отдела'})
                  </span>
                </div>
                {manager.email && (
                  <p className="text-xs text-slate-400 truncate">{manager.email}</p>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {managers.length > 1 && (
              <select
                value={manager.managerId}
                onChange={(e) => onSelectManager(Number(e.target.value))}
                aria-label={lang === 'uz' ? 'Menejerni tanlash' : 'Переключить менеджера'}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer max-w-[220px]"
              >
                {managers.map((m) => (
                  <option key={m.managerId} value={m.managerId}>
                    {m.managerName}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={onExport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors cursor-pointer"
            >
              <Download size={14} />
              <span>{lang === 'uz' ? 'Eksport (PDF / JPG / PNG)' : 'Экспорт (PDF / JPG / PNG)'}</span>
            </button>
          </div>
        </div>

        {/* Quick manager pills for fast switching */}
        {managers.length > 1 && managers.length <= 12 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-slate-100 dark:border-slate-800">
            {managers.map((m) => {
              const active = m.managerId === manager.managerId;
              return (
                <button
                  key={m.managerId}
                  type="button"
                  onClick={() => onSelectManager(m.managerId)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-100/80 hover:bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  {m.managerName}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4 Large Readable KPI Sections */}
      <ManagerProfileKpis
        manager={manager}
        allManagers={managers}
        qcAvailable={qcAvailable}
        anomalyAvailable={anomalyAvailable}
      />

      {/* Detail Data: Dynamics Chart & Tabbed Live Lists */}
      {detailQuery.isLoading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-14 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 size={26} className="animate-spin text-blue-600" />
          <span className="text-xs">
            {lang === 'uz'
              ? 'Menejer dinamikasi va ro‘yxatlari yuklanmoqda...'
              : 'Загрузка динамики и списков по менеджеру...'}
          </span>
        </div>
      ) : detailQuery.isError ? (
        <div className="bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-2xl p-6 text-sm">
          {lang === 'uz' ? 'Batafsil ma’lumotlarni yuklashda xatolik: ' : 'Ошибка загрузки детальных данных менеджера: '}
          {(detailQuery.error as Error)?.message || (lang === 'uz' ? 'Noma’lum xato' : 'Неизвестная ошибка')}
        </div>
      ) : detailQuery.data ? (
        <>
          <ManagerDynamicsChart timeseries={detailQuery.data.timeseries} />
          <ManagerProfileLists
            detail={detailQuery.data}
            accountId={accountId}
            managerId={manager.managerId}
          />
        </>
      ) : null}
    </div>
  );
}
