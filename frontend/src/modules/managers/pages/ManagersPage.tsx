import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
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
import { managersApi, fmtMoney, fmtCount } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { adminApi, py2Api } from '../../../api/client';
import { useFilterContext } from '../../../shared/context/FilterContext';
import { resolveModuleVisibility } from '../../../shared/lib/moduleVisibility';
import FilterBar from '../../../shared/components/FilterBar';
import ManagersTeamTable from '../components/ManagersTeamTable';
import ManagersTeamCharts from '../components/ManagersTeamCharts';
import ManagerProfileView from '../components/ManagerProfileView';
import ExportManagersModal from '../components/ExportManagersModal';
import type { ExportPreset } from '../utils/export/types';

export default function ManagersPage() {
  const { t } = useLanguage();
  const { role } = useAuth();
  const navigate = useNavigate();
  const params = useParams<{ accountId?: string }>();
  const { effectiveAccountId, applied } = useFilterContext();

  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId
    ? parseInt(params.accountId, 10)
    : effectiveAccountId || storedAccountId;

  const [searchParams, setSearchParams] = useSearchParams();
  const [searchText, setSearchText] = useState('');
  const [exportState, setExportState] = useState<{ ids: number[]; preset?: ExportPreset } | null>(null);

  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role,
    staleTime: 60_000,
  });
  const currentAcc = accountsQuery.data?.find((a: any) => a.id === accountId);
  const fallbackQcVis = resolveModuleVisibility(role, currentAcc, 'qc', true);
  const qcUrl = role === 'admin' ? `/admin/qc/${accountId}` : '/qc';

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
  const qcVisibility = data ? (data.qcVisibility ?? (data.qcAvailable ? 3 : 1)) : fallbackQcVis;
  const anomalyVisibility = data
    ? (data.anomalyVisibility ?? (data.anomalyAvailable ? 3 : 1))
    : resolveModuleVisibility(role, currentAcc, 'anomaly', true);
  const canNavigateToQc = role === 'admin' || qcVisibility >= 2;
  const handleOpenQc = canNavigateToQc ? () => navigate(qcUrl) : undefined;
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
      setSearchText('');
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

  const fmtPeriodDate = (iso?: string) => {
    if (!iso) return '...';
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
    return match ? `${match[3]}.${match[2]}.${match[1]}` : iso;
  };
  const periodLabel =
    applied.dateFrom && applied.dateTo && applied.dateFrom === applied.dateTo
      ? fmtPeriodDate(applied.dateFrom)
      : applied.dateFrom || applied.dateTo
      ? `${fmtPeriodDate(applied.dateFrom)} — ${fmtPeriodDate(applied.dateTo)}`
      : undefined;

  return (
    <div className="ui-page">
      {/* Page Header (shown on team overview) */}
      {!selectedManager && (
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              {t('mgr_page_title')}
            </h1>
            <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
              {t('mgr_page_subtitle')}
            </p>
          </div>

          {filteredManagers.length > 0 && (
            <button
              type="button"
              onClick={() => setExportState({ ids: filteredManagers.map((m) => m.managerId), preset: 'team_and_managers' })}
              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Download size={15} className="text-slate-500 dark:text-slate-400" />
              <span>{t('mgr_export_btn')}</span>
            </button>
          )}
        </header>
      )}

      {/* Shared FilterBar */}
      <FilterBar
        showStatus={true}
        onResetExtra={() => setSearchText('')}
      >
        {!selectedManager && (
          <div className="relative min-w-[200px] max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t('mgr_search_placeholder')}
              className="ui-control w-full pl-9 pr-8 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}
      </FilterBar>

      {overviewQuery.isLoading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 size={24} className="animate-spin text-indigo-600" />
          <span className="text-[13px]">{t('mgr_loading')}</span>
        </div>
      ) : overviewQuery.isError ? (
        <div className="bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-xl p-6 text-sm">
          {t('mgr_load_error')}
          {(overviewQuery.error as Error)?.message || t('unknown_error')}
        </div>
      ) : selectedManager ? (
        /* Mode 2: Selected Manager Profile */
        <ManagerProfileView
          accountId={accountId}
          manager={selectedManager}
          managers={allManagers}
          qcAvailable={!!data?.qcAvailable}
          qcVisibility={qcVisibility}
          anomalyAvailable={!!data?.anomalyAvailable}
          anomalyVisibility={anomalyVisibility}
          onBack={() => handleSelectManager(null)}
          onSelectManager={(id) => handleSelectManager(id)}
          onExport={() => setExportState({ ids: [selectedManager.managerId], preset: 'managers_only' })}
          onExportManager={(id, preset) => setExportState({ ids: [id], preset: preset ?? 'managers_only' })}
          onOpenQc={handleOpenQc}
        />
      ) : (
        /* Mode 1: Team Overview */
        <>
          {/* Team Summary KPIs */}
          {data?.summary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="ui-card p-5">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <DollarSign size={14} className="text-emerald-500" />
                  <span>{t('mgr_kpi_revenue')}</span>
                </span>
                <div className="ui-kpi-value text-emerald-600 dark:text-emerald-400 mt-3">
                  {fmtMoney(data.summary.totalRevenue)}
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 mt-2 block tabular-nums">
                  {t('mgr_kpi_won_deals', { count: fmtCount(data.summary.wonLeads) })}
                </span>
              </div>

              <div className="ui-card p-5">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Briefcase size={14} className="text-blue-500" />
                  <span>{t('mgr_kpi_active_deals')}</span>
                </span>
                <div className="ui-kpi-value text-slate-900 dark:text-slate-50 mt-3">
                  {fmtCount(data.summary.openLeads)}{' '}
                  <span className="text-base font-normal text-slate-400">{t('unit_pcs')}</span>{' '}
                  <span className="text-base font-normal text-slate-400">/ {fmtCount(data.summary.totalLeads)}</span>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 mt-2 block tabular-nums">
                  {t('mgr_kpi_in_work_value', { value: fmtMoney(data.summary.totalOpenValue) })}
                </span>
              </div>

              <div className="ui-card p-5">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <AlertTriangle size={14} className="text-orange-500" />
                  <span>{t('mgr_kpi_tasks_attention')}</span>
                </span>
                <div className="ui-kpi-value text-orange-600 dark:text-orange-400 mt-3">
                  {fmtCount(data.summary.noTaskLeads)}{' '}
                  <span className="text-rose-500 text-xl font-semibold">/ {fmtCount(data.summary.overdueTasksLeads)}</span>{' '}
                  <span className="text-base font-normal text-slate-400">{t('unit_pcs')}</span>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 mt-2 block">
                  {t('mgr_kpi_need_attention')}
                </span>
              </div>

              <div className="ui-card p-5">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Headphones size={14} className="text-indigo-500" />
                  <span>{t('mgr_kpi_team_calls')}</span>
                </span>
                <div className="ui-kpi-value text-slate-900 dark:text-slate-50 mt-3">
                  {fmtCount(data.summary.totalCalls)}{' '}
                  <span className="text-base font-normal text-slate-400">{t('unit_pcs')}</span>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 mt-2 block tabular-nums">
                  {data.qcAvailable
                    ? t('mgr_kpi_avg_call_score', { score: data.summary.avgQcScore })
                    : t('mgr_kpi_active_managers', { count: data.summary.managersCount })}
                </span>
              </div>
            </div>
          )}

          {/* Full-width Team Table */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Users size={15} className="text-slate-400" />
              <span className="ui-section-label">
                {t('mgr_team_rating', { count: filteredManagers.length })}
              </span>
            </div>

            <ManagersTeamTable
              managers={filteredManagers}
              qcAvailable={!!data?.qcAvailable}
              anomalyAvailable={!!data?.anomalyAvailable}
              onSelectManager={(id) => handleSelectManager(id)}
              onExportManager={(id) => setExportState({ ids: [id], preset: 'managers_only' })}
            />
          </section>

          {/* Team Charts */}
          <ManagersTeamCharts
            managers={filteredManagers}
            onSelectManager={(id) => handleSelectManager(id)}
          />
        </>
      )}

      {exportState !== null && data && (
        <ExportManagersModal
          managers={allManagers}
          initialSelectedIds={exportState.ids}
          initialPreset={exportState.preset}
          qcAvailable={data.qcAvailable}
          anomalyAvailable={data.anomalyAvailable}
          accountName={data.accountName}
          periodLabel={periodLabel}
          onClose={() => setExportState(null)}
        />
      )}
    </div>
  );
}
