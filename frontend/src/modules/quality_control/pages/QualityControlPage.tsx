import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Headphones,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
  X,
  PhoneCall,
  ArrowLeft,
  Hexagon,
  GitBranch,
} from 'lucide-react';
import { qcApi } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { adminApi, py2Api } from '../../../api/client';
import { useFilterContext } from '../../../shared/context/FilterContext';
import { resolveModuleVisibility } from '../../../shared/lib/moduleVisibility';
import FilterBar from '../../../shared/components/FilterBar';
import SemanticTreePanel, {
  derivePeriodDays,
  formatDateRangeLabel,
  type SemanticTreeFilterParams,
} from '../../../shared/components/SemanticTreePanel';
import QcManagerCards from '../components/QcManagerCards';
import CallsTable from '../components/CallsTable';
import CallDetailModal from '../components/CallDetailModal';
import ManagerRulesRadarModal from '../components/ManagerRulesRadarModal';
import ModuleUpsellView from '../../../components/ModuleUpsellView';

export default function QualityControlPage() {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';
  const params = useParams<{ accountId?: string }>();

  const {
    effectiveAccountId,
    applied,
    applyFilters,
  } = useFilterContext();

  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId ? parseInt(params.accountId, 10) : (effectiveAccountId || storedAccountId);

  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { role } = useAuth();
  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role,
    staleTime: 60_000,
  });
  const currentAcc = accountsQuery.data?.find((a: any) => a.id === accountId);
  const qcVis = resolveModuleVisibility(role, currentAcc, 'qc', true);
  const isQcLocked = role !== 'admin' && qcVis === 2;
  const isQcHidden = role !== 'admin' && qcVis === 1;
  const isQcDisabled = qcVis !== 3;

  // Draft vs Applied filters for Call feed specifics
  const [draftScoreFilter, setDraftScoreFilter] = useState('all');
  const [appliedScoreFilter, setAppliedScoreFilter] = useState('all');

  const [draftStatusFilter, setDraftStatusFilter] = useState('completed');
  const [appliedStatusFilter, setAppliedStatusFilter] = useState('completed');

  const [draftSearch, setDraftSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const paramTab = searchParams.get('tab');
  const activeTab: 'calls' | 'topics' = paramTab === 'topics' ? 'topics' : 'calls';
  const selectedTopicKey = searchParams.get('topic');

  const handleTabChange = useCallback(
    (tabId: 'calls' | 'topics') => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', tabId);
          if (tabId !== 'topics') {
            next.delete('topic');
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const handleSelectedSubChange = useCallback(
    (key: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (key) {
            next.set('topic', key);
          } else {
            next.delete('topic');
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const [page, setPage] = useState(1);
  const [selectedCallId, setSelectedCallId] = useState<number | null>(null);
  const [selectedManagerId, setSelectedManagerId] = useState<number | null>(null);
  const [radarManagerIndex, setRadarManagerIndex] = useState<number | null>(null);
  const prevAccountRef = useRef<number>(accountId);

  useEffect(() => {
    if (prevAccountRef.current !== accountId) {
      prevAccountRef.current = accountId;
      setPage(1);
      setSelectedCallId(null);
      setSelectedManagerId(null);
      setRadarManagerIndex(null);
    }
  }, [accountId]);

  const qcSettingsQuery = useQuery({
    queryKey: ['qc-settings', accountId],
    queryFn: () => qcApi.getSettings(accountId),
    enabled: !isQcDisabled,
    staleTime: 60_000,
  });
  const isTreeEnabled = qcSettingsQuery.data?.treeEnabled === true;

  useEffect(() => {
    if (activeTab === 'topics' && qcSettingsQuery.isFetched && !isTreeEnabled) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', 'calls');
          next.delete('topic');
          return next;
        },
        { replace: true }
      );
    }
  }, [activeTab, qcSettingsQuery.isFetched, isTreeEnabled, setSearchParams]);

  const hasDateFilter =
    applied.datePreset !== 'all' && Boolean(applied.dateFrom || applied.dateTo);
  const treePeriodDays = hasDateFilter
    ? derivePeriodDays(applied.dateFrom, applied.dateTo, applied.datePreset)
    : undefined;
  const treeDateRangeLabel = hasDateFilter
    ? formatDateRangeLabel(applied.dateFrom, applied.dateTo, isUz)
    : undefined;

  const treeFilterParams: SemanticTreeFilterParams = {
    periodDays: treePeriodDays,
    dateFrom: hasDateFilter ? applied.dateFrom || undefined : undefined,
    dateTo: hasDateFilter ? applied.dateTo || undefined : undefined,
    pipelineId: applied.pipelineId || undefined,
    managers: applied.managerIds.length > 0 ? applied.managerIds : undefined,
    dealStatus: applied.status !== 'all' ? applied.status : undefined,
    tags: applied.tagIds.length > 0 ? applied.tagIds : undefined,
    lang,
  };

  const treeQueryKey = [
    'qc-semantic-tree',
    accountId,
    applied.datePreset,
    treePeriodDays,
    applied.pipelineId,
    applied.managerIds,
    applied.tagIds,
    applied.status,
    hasDateFilter ? applied.dateFrom : undefined,
    hasDateFilter ? applied.dateTo : undefined,
  ] as const;

  const semanticTreeQuery = useQuery({
    queryKey: treeQueryKey,
    queryFn: () => qcApi.getSemanticTree(accountId, treeFilterParams),
    enabled: !isQcDisabled && isTreeEnabled && activeTab === 'topics',
  });

  // Clear stale ?topic= only after settings & tree data have loaded without error
  useEffect(() => {
    if (activeTab !== 'topics' || !selectedTopicKey) return;
    if (!qcSettingsQuery.isFetched || !isTreeEnabled) return;
    if (!semanticTreeQuery.isFetched || semanticTreeQuery.isFetching || semanticTreeQuery.isError) {
      return;
    }
    const categories = semanticTreeQuery.data?.snapshot?.categories ?? [];
    const exists = categories.some((cat) =>
      cat.subcategories?.some((sub) => `${cat.key}::${sub.key}` === selectedTopicKey)
    );
    if (!exists) {
      handleSelectedSubChange(null);
    }
  }, [
    activeTab,
    selectedTopicKey,
    qcSettingsQuery.isFetched,
    isTreeEnabled,
    semanticTreeQuery.isFetched,
    semanticTreeQuery.isFetching,
    semanticTreeQuery.isError,
    semanticTreeQuery.data,
    handleSelectedSubChange,
  ]);

  const isExtraDirty =
    draftScoreFilter !== appliedScoreFilter ||
    draftStatusFilter !== appliedStatusFilter ||
    draftSearch !== appliedSearch;

  const handleApplyExtra = () => {
    setAppliedScoreFilter(draftScoreFilter);
    setAppliedStatusFilter(draftStatusFilter);
    setAppliedSearch(draftSearch);
    setPage(1);
  };

  const handleResetExtra = () => {
    setDraftScoreFilter('all');
    setAppliedScoreFilter('all');
    setDraftStatusFilter('completed');
    setAppliedStatusFilter('completed');
    setDraftSearch('');
    setAppliedSearch('');
    setSelectedManagerId(null);
    setPage(1);
  };

  // Stats query connected to unified FilterBar filters
  const statsQuery = useQuery({
    queryKey: [
      'qc-stats',
      accountId,
      applied.pipelineId,
      applied.managerIds,
      applied.tagIds,
      applied.status,
      applied.dateFrom,
      applied.dateTo,
    ],
    queryFn: () =>
      qcApi.getStats(accountId, {
        pipelineId: applied.pipelineId || undefined,
        managers: applied.managerIds.length > 0 ? applied.managerIds : undefined,
        tags: applied.tagIds.length > 0 ? applied.tagIds : undefined,
        dealStatus: applied.status !== 'all' ? applied.status : undefined,
        dateFrom: applied.dateFrom || undefined,
        dateTo: applied.dateTo || undefined,
      }),
    enabled: !isQcDisabled,
    refetchInterval: 30_000,
  });

  // Effective manager filter for calls: selectedManagerId takes precedence, then applied.managerIds
  const effectiveManagerIds = selectedManagerId
    ? [selectedManagerId]
    : applied.managerIds.length > 0
    ? applied.managerIds
    : undefined;

  // Calls feed query connected to applied filters + applied score/status/search + selected manager
  const callsQuery = useQuery({
    queryKey: [
      'qc-calls',
      accountId,
      page,
      appliedScoreFilter,
      appliedStatusFilter,
      appliedSearch,
      selectedManagerId,
      applied.pipelineId,
      applied.managerIds,
      applied.tagIds,
      applied.status,
      applied.dateFrom,
      applied.dateTo,
    ],
    queryFn: () =>
      qcApi.listCalls(accountId, {
        page,
        limit: 15,
        scoreFilter: appliedScoreFilter,
        status: appliedStatusFilter !== 'all' ? appliedStatusFilter : undefined,
        search: appliedSearch.trim() || undefined,
        pipelineId: applied.pipelineId || undefined,
        managers: effectiveManagerIds,
        tags: applied.tagIds.length > 0 ? applied.tagIds : undefined,
        dealStatus: applied.status !== 'all' ? applied.status : undefined,
        dateFrom: applied.dateFrom || undefined,
        dateTo: applied.dateTo || undefined,
      }),
    refetchInterval: 30_000,
    enabled: !isQcDisabled,
  });

  const managers = statsQuery.data?.managersStats || [];
  const totalPages = Math.ceil((callsQuery.data?.total || 0) / 15) || 1;
  const selectedManagerIdx =
    selectedManagerId != null
      ? managers.findIndex((m) => m.managerId === selectedManagerId)
      : -1;
  const selectedManagerName =
    selectedManagerIdx >= 0 ? managers[selectedManagerIdx].managerName : undefined;

  if (isQcLocked) {
    return (
      <ModuleUpsellView
        icon={<Headphones size={36} />}
        moduleName={t('qc_upsell_name')}
        tagline={t('qc_upsell_tagline')}
        description={t('qc_upsell_desc')}
        features={[
          t('qc_upsell_f1'),
          t('qc_upsell_f2'),
          t('qc_upsell_f3'),
          t('qc_upsell_f4'),
        ]}
      />
    );
  }

  if (isQcHidden) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-card p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-500 mx-auto flex items-center justify-center mb-4">
            <Headphones size={28} />
          </div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">
            {t('qc_hidden_title')}
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mb-6">
            {t('qc_hidden_desc')}
          </p>
          <button
            onClick={() => navigate('/bi')}
            className="w-full h-10 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft size={16} />
            <span>{t('qc_hidden_back')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="ui-page">
      {/* Page Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {t('qc_page_title')}
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            {t('qc_page_subtitle')}
          </p>
        </div>

        {activeTab === 'calls' && managers.length > 0 && (
          <button
            type="button"
            onClick={() => setRadarManagerIndex(selectedManagerIdx >= 0 ? selectedManagerIdx : 0)}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Hexagon size={15} className="text-slate-500 dark:text-slate-400" />
            <span>{t('qc_radar_btn')}</span>
          </button>
        )}
      </header>

      {/* 1. Unified FilterBar (shared by both Calls and Topics tabs) */}
      <FilterBar
        showStatus={true}
        isExtraDirty={activeTab === 'calls' ? isExtraDirty : false}
        onApplyExtra={activeTab === 'calls' ? handleApplyExtra : undefined}
        onResetExtra={activeTab === 'calls' ? handleResetExtra : undefined}
      >
        {activeTab === 'calls' && (
          <>
            {/* Score filter dropdown */}
            <select
              value={draftScoreFilter}
              onChange={(e) => setDraftScoreFilter(e.target.value)}
              className="ui-control px-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">{t('qc_score_all')}</option>
              <option value="low">{t('qc_score_low')}</option>
              <option value="med">{t('qc_score_med')}</option>
              <option value="high">{t('qc_score_high')}</option>
            </select>

            {/* Call status dropdown */}
            <select
              value={draftStatusFilter}
              onChange={(e) => setDraftStatusFilter(e.target.value)}
              title={t('qc_call_status_title')}
              aria-label={t('qc_call_status_title')}
              className="ui-control px-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="completed">{t('qc_call_status_completed')}</option>
              <option value="pending">{t('qc_call_status_pending')}</option>
              <option value="all">{t('qc_call_status_all')}</option>
            </select>

            {/* Search input by phone or lead */}
            <div className="relative min-w-[220px] max-w-xs">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={draftSearch}
                onChange={(e) => setDraftSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    applyFilters();
                    handleApplyExtra();
                  }
                }}
                placeholder={t('qc_search_placeholder')}
                className="ui-control w-full pl-9 pr-8 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              {draftSearch && (
                <button
                  type="button"
                  onClick={() => setDraftSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </>
        )}
      </FilterBar>

      {/* Linear Underline Navigation Tabs (matching AnalyticsPage) */}
      <div className="flex items-center gap-1 border-b border-slate-200/80 dark:border-slate-800 overflow-x-auto">
        {([
          { id: 'calls' as const, label: isUz ? "Qo'ng'iroqlar" : 'Звонки', icon: PhoneCall },
          ...(isTreeEnabled
            ? [{ id: 'topics' as const, label: isUz ? 'Xatolar mavzulari' : 'Темы ошибок', icon: GitBranch }]
            : []),
        ]).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon size={15} className={active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {isTreeEnabled && activeTab === 'topics' ? (
        <SemanticTreePanel
          title={isUz ? 'Xatolar mavzulari daraxti' : 'Дерево тем ошибок'}
          subtitle={
            isUz
              ? "Menejerlar yo'l qo'yayotgan asosiy muammolar va kichik mavzular guruhi"
              : 'Двухуровневая кластеризация узких мест и ошибок менеджеров по звонкам'
          }
          rootTitle={isUz ? "Qo'ng'iroq xatolari" : 'Ошибки звонков'}
          unitLabel={isUz ? 'ta' : 'зв.'}
          dateRangeLabel={treeDateRangeLabel}
          data={semanticTreeQuery.data}
          isLoading={semanticTreeQuery.isLoading}
          isError={semanticTreeQuery.isError}
          isOverlayOpen={selectedCallId !== null}
          selectedSubKey={selectedTopicKey}
          onSelectedSubChange={handleSelectedSubChange}
          onExampleClick={(ex) => {
            if (ex.callId) setSelectedCallId(ex.callId);
          }}
        />
      ) : (
        <>

      {/* 2. Manager-by-Manager Cards */}
      <QcManagerCards
        managers={managers}
        selectedManagerId={selectedManagerId}
        onSelectManager={(id) => {
          setSelectedManagerId(id);
          setPage(1);
        }}
        onOpenRadar={(idx) => setRadarManagerIndex(idx)}
        isLoading={statsQuery.isLoading}
      />

      {/* 3. Calls Feed inside clean ui-card */}
      <section className="ui-card overflow-hidden">
        {/* Integrated Feed Header */}
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <PhoneCall size={16} className="text-slate-500 dark:text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('qc_feed_title')}
            </h2>
            {callsQuery.data?.total !== undefined && (
              <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {callsQuery.data.total}
              </span>
            )}
            {selectedManagerId != null && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 text-xs font-medium">
                <span>
                  {t('qc_feed_manager_chip', {
                    name: selectedManagerName || String(selectedManagerId),
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedManagerId(null);
                    setPage(1);
                  }}
                  className="hover:text-rose-500 cursor-pointer"
                  aria-label={t('reset')}
                >
                  <X size={13} />
                </button>
              </span>
            )}
          </div>
        </div>

        {/* Feed Content */}
        {callsQuery.isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 size={24} className="animate-spin text-indigo-600" />
            <span className="text-[13px]">{t('qc_calls_loading')}</span>
          </div>
        ) : callsQuery.data?.items && callsQuery.data.items.length > 0 ? (
          <>
            <CallsTable
              calls={callsQuery.data.items}
              onOpenDetail={(id) => setSelectedCallId(id)}
            />

            {/* Integrated Pagination Footer */}
            {totalPages > 1 && (
              <div className="px-5 py-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="tabular-nums">
                  {t('total_count_label')} {callsQuery.data.total}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums px-1">
                    {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="p-14 text-center text-slate-400 space-y-2">
            <Headphones size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
            <h3 className="font-semibold text-slate-800 dark:text-slate-200 text-sm">
              {t('qc_calls_empty_title')}
            </h3>
            <p className="text-[13px] max-w-md mx-auto">
              {t('qc_calls_empty_desc')}
            </p>
          </div>
        )}
      </section>
        </>
      )}

      {/* Call Detail Modal */}
      {selectedCallId && (
        <CallDetailModal
          accountId={accountId}
          callId={selectedCallId}
          onClose={() => setSelectedCallId(null)}
        />
      )}

      {/* Manager Rules Radar Modal */}
      {radarManagerIndex !== null && managers.length > 0 && (
        <ManagerRulesRadarModal
          managers={managers}
          initialManagerIndex={radarManagerIndex}
          onClose={() => setRadarManagerIndex(null)}
        />
      )}
    </div>
  );
}
