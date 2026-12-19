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
import type { ExportPreset } from '../utils/export/types';

interface ManagerProfileViewProps {
  accountId: number;
  manager: ManagerOverviewItem;
  managers: ManagerOverviewItem[];
  qcAvailable: boolean;
  qcVisibility?: number;
  anomalyAvailable: boolean;
  anomalyVisibility?: number;
  onBack: () => void;
  onSelectManager: (managerId: number) => void;
  onExport: () => void;
  onExportManager?: (managerId: number, preset?: ExportPreset) => void;
  onOpenQc?: () => void;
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
  qcVisibility,
  anomalyAvailable,
  anomalyVisibility,
  onBack,
  onSelectManager,
  onExport,
  onExportManager,
  onOpenQc,
}: ManagerProfileViewProps) {
  const { t } = useLanguage();
  const { applied } = useFilterContext();

  const detailFilters = {
    pipelineId: applied.pipelineId || undefined,
    tags: applied.tagIds.length > 0 ? applied.tagIds : undefined,
    dealStatus: applied.status !== 'all' ? applied.status : undefined,
    dateFrom: applied.dateFrom || undefined,
    dateTo: applied.dateTo || undefined,
  };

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
      managersApi.getDetail(accountId, manager.managerId, detailFilters),
    enabled: !!accountId && !!manager.managerId,
    staleTime: 30_000,
  });

  const mediumScoreCalls =
    manager.calls.mediumScoreCalls ??
    Math.max(
      0,
      manager.calls.analyzedCalls -
        manager.calls.highScoreCalls -
        manager.calls.lowScoreCalls
    );

  const initials = getInitials(manager.managerName);

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="ui-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[13px] font-medium border border-slate-200 dark:border-slate-700/80 bg-white hover:bg-slate-50 text-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft size={14} />
              <span>{t('mgr_all_managers')}</span>
            </button>

            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium text-xs flex items-center justify-center shrink-0">
                {initials || <User size={16} />}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {managers.length > 1 ? (
                    <select
                      value={manager.managerId}
                      onChange={(e) => onSelectManager(Number(e.target.value))}
                      aria-label={t('mgr_switch_manager')}
                      className="h-9 px-3 rounded-lg text-sm sm:text-base font-semibold tracking-tight bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer max-w-[240px]"
                    >
                      {managers.map((m) => (
                        <option key={m.managerId} value={m.managerId}>
                          {m.managerName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <h2 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-white truncate">
                      {manager.managerName}
                    </h2>
                  )}
                  <span className="px-2 py-0.5 rounded-md text-xs font-medium tabular-nums bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
                    {fmtMoney(manager.revenue)} ({manager.revenueSharePercent}% {t('mgr_of_department')})
                  </span>
                </div>
                {manager.email && (
                  <p className="text-xs text-slate-400 truncate mt-0.5">{manager.email}</p>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onExport}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[13px] font-medium bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors cursor-pointer"
            >
              <Download size={14} />
              <span>{t('mgr_export_btn')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Clean KPI Cards */}
      <ManagerProfileKpis
        manager={manager}
        allManagers={managers}
        qcAvailable={qcAvailable}
        qcVisibility={qcVisibility}
        anomalyAvailable={anomalyAvailable}
        anomalyVisibility={anomalyVisibility}
        onOpenQc={onOpenQc}
        onExportManager={onExportManager || (() => onExport())}
      />

      {/* Detail Data: Dynamics Chart & Tabbed Live Lists */}
      {detailQuery.isLoading ? (
        <div className="ui-card p-14 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 size={24} className="animate-spin text-indigo-600" />
          <span className="text-[13px]">{t('mgr_detail_loading')}</span>
        </div>
      ) : detailQuery.isError ? (
        <div className="bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-xl p-6 text-sm">
          {t('mgr_detail_error')}
          {(detailQuery.error as Error)?.message || t('unknown_error')}
        </div>
      ) : detailQuery.data ? (
        <>
          <ManagerDynamicsChart timeseries={detailQuery.data.timeseries} />
          <ManagerProfileLists
            detail={detailQuery.data}
            accountId={accountId}
            managerId={manager.managerId}
            anomalyVisibility={anomalyVisibility}
            filters={detailFilters}
            callScoreCounts={{
              all: manager.calls.totalCalls,
              low: manager.calls.lowScoreCalls,
              medium: mediumScoreCalls,
              high: manager.calls.highScoreCalls,
            }}
            rulesCompliance={manager.calls.rulesCompliance}
            topMistakes={manager.calls.topMistakes}
          />
        </>
      ) : null}
    </div>
  );
}
