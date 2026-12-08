import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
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
} from 'lucide-react';
import { qcApi } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { adminApi, py2Api } from '../../../api/client';
import { useFilterContext } from '../../../shared/context/FilterContext';
import FilterBar from '../../../shared/components/FilterBar';
import QcManagerCards from '../components/QcManagerCards';
import CallCard from '../components/CallCard';
import CallDetailModal from '../components/CallDetailModal';
import ModuleUpsellView from '../../../components/ModuleUpsellView';

export default function QualityControlPage() {
  const { t } = useLanguage();
  const params = useParams<{ accountId?: string }>();

  const {
    effectiveAccountId,
    applied,
    applyFilters,
  } = useFilterContext();

  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId ? parseInt(params.accountId, 10) : (effectiveAccountId || storedAccountId);

  const navigate = useNavigate();
  const { role } = useAuth();
  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role,
    staleTime: 60_000,
  });
  const currentAcc = accountsQuery.data?.find((a: any) => a.id === accountId);
  const qcVis = role === 'admin' ? 3 : Number(currentAcc?.qcVisibility ?? (currentAcc?.qcEnabled ? 3 : 1));
  const isQcLocked = role !== 'admin' && qcVis === 2;
  const isQcHidden = role !== 'admin' && qcVis === 1;
  const isQcDisabled = isQcLocked || isQcHidden;

  // Draft vs Applied filters for Call feed specifics
  const [draftScoreFilter, setDraftScoreFilter] = useState('all');
  const [appliedScoreFilter, setAppliedScoreFilter] = useState('all');

  const [draftStatusFilter, setDraftStatusFilter] = useState('completed');
  const [appliedStatusFilter, setAppliedStatusFilter] = useState('completed');

  const [draftSearch, setDraftSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const [page, setPage] = useState(1);
  const [selectedCallId, setSelectedCallId] = useState<number | null>(null);
  const [selectedManagerId, setSelectedManagerId] = useState<number | null>(null);
  const prevAccountRef = useRef<number>(accountId);

  useEffect(() => {
    if (prevAccountRef.current !== accountId) {
      prevAccountRef.current = accountId;
      setPage(1);
      setSelectedCallId(null);
      setSelectedManagerId(null);
    }
  }, [accountId]);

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

  const totalPages = Math.ceil((callsQuery.data?.total || 0) / 15) || 1;
  const selectedManagerName =
    selectedManagerId != null
      ? statsQuery.data?.managersStats?.find((m) => m.managerId === selectedManagerId)?.managerName
      : undefined;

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
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-500 mx-auto flex items-center justify-center mb-4">
            <Headphones size={32} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
            {t('qc_hidden_title')}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
            {t('qc_hidden_desc')}
          </p>
          <button
            onClick={() => navigate('/bi')}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft size={16} />
            <span>{t('qc_hidden_back')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 lg:p-6 mx-auto max-w-[1920px] space-y-6">
      {/* 1. Unified FilterBar with integrated Call Filters (Score, Status, Search) */}
      <FilterBar
        showStatus={true}
        isExtraDirty={isExtraDirty}
        onApplyExtra={handleApplyExtra}
        onResetExtra={handleResetExtra}
      >
        {/* Score filter dropdown */}
        <select
          value={draftScoreFilter}
          onChange={(e) => setDraftScoreFilter(e.target.value)}
          className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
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
          className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
        >
          <option value="completed">{t('qc_call_status_completed')}</option>
          <option value="pending">{t('qc_call_status_pending')}</option>
          <option value="all">{t('qc_call_status_all')}</option>
        </select>

        {/* Search input by phone or lead */}
        <div className="relative min-w-[200px] max-w-xs">
          <Search size={13} className="absolute left-3 top-2.5 text-slate-400" />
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
            className="w-full pl-8 pr-7 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
          />
          {draftSearch && (
            <button
              type="button"
              onClick={() => {
                setDraftSearch('');
                setAppliedSearch('');
                setPage(1);
              }}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </FilterBar>

      {/* 2. Manager-by-Manager Cards (Calls count, minutes, avg score, mistakes) */}
      <QcManagerCards
        managers={statsQuery.data?.managersStats}
        selectedManagerId={selectedManagerId}
        onSelectManager={(id) => {
          setSelectedManagerId(id);
          setPage(1);
        }}
        isLoading={statsQuery.isLoading}
        accountName={currentAcc?.subdomain}
        periodLabel={
          applied.dateFrom || applied.dateTo
            ? `${applied.dateFrom || '...'} — ${applied.dateTo || '...'}`
            : undefined
        }
      />

      {/* 3. Calls Feed */}
      <div className="space-y-4">
        {/* Feed Header with Title, Count Badge & Active Manager Filter Chip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <PhoneCall size={16} className="text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {t('qc_feed_title')}
              </h2>
            </div>
            {callsQuery.data?.total !== undefined && (
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                {callsQuery.data.total}
              </span>
            )}
            {selectedManagerId != null && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 text-xs font-semibold">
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

        {callsQuery.isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 size={28} className="animate-spin text-blue-600" />
            <span className="text-xs">{t('qc_calls_loading')}</span>
          </div>
        ) : callsQuery.data?.items && callsQuery.data.items.length > 0 ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3">
              {callsQuery.data.items.map((call) => (
                <CallCard key={call.id} call={call} onOpenDetail={(id) => setSelectedCallId(id)} />
              ))}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <span>
                  {t('total_count_label')} {callsQuery.data.total}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center text-slate-400 space-y-2">
            <Headphones size={36} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
            <h3 className="font-bold text-slate-800 dark:text-slate-200 text-base">
              {t('qc_calls_empty_title')}
            </h3>
            <p className="text-xs max-w-md mx-auto">
              {t('qc_calls_empty_desc')}
            </p>
          </div>
        )}
      </div>

      {/* Call Detail Modal */}
      {selectedCallId && (
        <CallDetailModal
          accountId={accountId}
          callId={selectedCallId}
          onClose={() => setSelectedCallId(null)}
        />
      )}
    </div>
  );
}
