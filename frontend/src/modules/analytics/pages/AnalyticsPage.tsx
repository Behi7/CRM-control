import { useState, useRef, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  DollarSign,
  Tag as TagIcon,
  XCircle,
  Filter,
  ShieldAlert,
  Clock,
  Target,
  Sparkles,
  ChevronDown,
  Lock,
  ChevronsUpDown,
  ChevronsDownUp,
  Crosshair,
  BarChart3,
  Table2,
  Loader2,
  AlertCircle,
  Inbox,
  X,
} from 'lucide-react';
import { analyticsApi, FilterParams } from '../api/analytics.api';
import { userApi } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useLanguage } from '@/i18n/LanguageContext';
import AiChatDrawer from '@/modules/ai_chat/components/AiChatDrawer';
import ModuleUpsellView from '@/components/ModuleUpsellView';
import { useFilterContext } from '@/shared/context/FilterContext';
import FilterBar from '@/shared/components/FilterBar';
import MultiSelectDropdown from '@/shared/components/MultiSelectDropdown';
import StagesStatsTable from '../components/StagesStatsTable';
import StageTimeBarChart from '../components/charts/StageTimeBarChart';
import StageOutcomesAnalytics from '../components/charts/StageOutcomesAnalytics';

import { AnalyticsTab, MultiSelectOption } from '../types';
import OverviewTab from '../components/tabs/OverviewTab';
import MarketingTab from '../components/tabs/MarketingTab';
import LossesTab from '../components/tabs/LossesTab';
import CustomFieldsTab from '../components/tabs/CustomFieldsTab';
import RiskAuditTab from '../components/tabs/RiskAuditTab';

interface AnalyticsPageProps {
  defaultTab?: AnalyticsTab;
}

export default function AnalyticsPage({ defaultTab = 'overview' }: AnalyticsPageProps) {
  const { t } = useLanguage();
  const { role } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [chatOpen, setChatOpen] = useState(false);
  const [chatUpsellOpen, setChatUpsellOpen] = useState(false);
  const [stagesViewMode, setStagesViewMode] = useState<'chart' | 'table'>('chart');
  const [isWideScreen, setIsWideScreen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true,
  );

  const paramTab = searchParams.get('tab') as AnalyticsTab | null;
  const [activeTab, setActiveTab] = useState<AnalyticsTab>(() => paramTab || defaultTab);

  useEffect(() => {
    if (paramTab && paramTab !== activeTab) {
      setActiveTab(paramTab);
    }
  }, [paramTab]);

  const handleTabChange = (tabId: AnalyticsTab) => {
    setActiveTab(tabId);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    const handleResize = () => {
      setIsWideScreen(window.innerWidth >= 1280);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const {
    effectiveAccountId,
    applied,
    setPipelineId,
    applyFilters,
    pipelines,
  } = useFilterContext();

  const [draftSourceIds, setDraftSourceIds] = useState<number[]>([]);
  const [appliedSourceIds, setAppliedSourceIds] = useState<number[]>([]);
  const prevAccountRef = useRef<number | null | undefined>(effectiveAccountId);

  // Time Analytics Query (Stages Stats)
  const timeFilters: FilterParams = useMemo(() => ({
    tagIds: applied.tagIds,
    managerIds: applied.managerIds,
    dateFrom: applied.dateFrom || undefined,
    dateTo: applied.dateTo || undefined,
    status: applied.status,
  }), [applied]);

  const statsQuery = useQuery({
    queryKey: ['stats', applied.pipelineId, timeFilters],
    queryFn: () => analyticsApi.stagesStats(applied.pipelineId!, timeFilters),
    enabled: !!applied.pipelineId,
  });

  const allStatsQuery = useQuery({
    queryKey: ['all-stats', effectiveAccountId, timeFilters],
    queryFn: () => analyticsApi.allStagesStats(effectiveAccountId!, timeFilters),
    enabled: !!effectiveAccountId && !applied.pipelineId,
  });

  const [expandedPipelines, setExpandedPipelines] = useState<Record<number, boolean>>({});

  const togglePipelineExpand = (pId: number) => {
    setExpandedPipelines((prev) => ({
      ...prev,
      [pId]: !prev[pId],
    }));
  };

  const expandAllPipelines = (pipelineIds: number[]) => {
    const next: Record<number, boolean> = {};
    pipelineIds.forEach((id) => {
      next[id] = true;
    });
    setExpandedPipelines(next);
  };

  const collapseAllPipelines = () => {
    setExpandedPipelines({});
  };

  const handleStageClick = (stageId: number) => {
    const path = role === 'admin' ? `/admin/stage/${stageId}` : `/stage/${stageId}`;
    const params = new URLSearchParams();
    if (applied.tagIds.length > 0) params.set('tags', applied.tagIds.join(','));
    if (applied.status && applied.status !== 'all') params.set('status', applied.status);
    if (applied.managerIds.length > 0) params.set('managers', applied.managerIds.join(','));
    if (applied.dateFrom) params.set('dateFrom', applied.dateFrom);
    if (applied.dateTo) params.set('dateTo', applied.dateTo);
    const qs = params.toString();
    navigate(qs ? `${path}?${qs}` : path);
  };

  // AI Status query
  const aiStatus = useQuery({
    queryKey: ['ai-status', effectiveAccountId],
    queryFn: () => userApi.getAiStatus(effectiveAccountId!),
    enabled: !!effectiveAccountId,
  });

  const chatVis = role === 'admin' ? 3 : Number((aiStatus.data as any)?.visibility ?? (aiStatus.data?.enabled ? 3 : 1));

  const prevSourcesRef = useRef<MultiSelectOption[]>([]);

  useEffect(() => {
    if (prevAccountRef.current !== effectiveAccountId) {
      prevAccountRef.current = effectiveAccountId;
      prevSourcesRef.current = [];
      setDraftSourceIds([]);
      setAppliedSourceIds([]);
    }
  }, [effectiveAccountId]);

  const isSourceDirty = useMemo(() => {
    if (draftSourceIds.length !== appliedSourceIds.length) return true;
    const a = [...draftSourceIds].sort((x, y) => x - y);
    const b = [...appliedSourceIds].sort((x, y) => x - y);
    return a.some((val, idx) => val !== b[idx]);
  }, [draftSourceIds, appliedSourceIds]);

  // BI Analytics Query with full status filter support
  const biQuery = useQuery({
    queryKey: [
      'analytics-data',
      effectiveAccountId,
      applied.pipelineId,
      applied.dateFrom,
      applied.dateTo,
      applied.status,
      applied.managerIds,
      applied.tagIds,
      appliedSourceIds,
    ],
    queryFn: () => {
      const activeSourceNames = appliedSourceIds
        .map((id: number) => prevSourcesRef.current.find((s) => s.id === id)?.name)
        .filter(Boolean) as string[];
      return analyticsApi.analytics(effectiveAccountId!, {
        pipelineId: applied.pipelineId,
        dateFrom: applied.dateFrom || undefined,
        dateTo: applied.dateTo || undefined,
        status: applied.status,
        managerIds: applied.managerIds.length > 0 ? applied.managerIds : undefined,
        tagIds: applied.tagIds.length > 0 ? applied.tagIds : undefined,
        sources: activeSourceNames.length > 0 ? activeSourceNames : undefined,
      });
    },
    enabled: !!effectiveAccountId,
  });

  if (biQuery.data?.filtersMeta?.sources?.length) {
    prevSourcesRef.current = biQuery.data.filtersMeta.sources;
  }

  const data = biQuery.data;
  const kpis = data?.kpis;
  const sourcesList: MultiSelectOption[] = data?.filtersMeta?.sources || [];
  const timeseries = data?.timeseries || [];
  const marketing = data?.marketing || { utmSources: [], tagsBreakdown: [], customFieldsBreakdown: [], customFieldsLists: [] };
  const lossesAndLtv = data?.lossesAndLtv || { lossReasons: [], ltv: {}, riskDeals: [] };

  const tabLabels: Record<AnalyticsTab, { label: string; icon: any }> = {
    overview: { label: t('analytics_tab_overview'), icon: DollarSign },
    time_stages: { label: t('analytics_tab_time_stages'), icon: Clock },
    marketing: { label: t('analytics_tab_marketing'), icon: TagIcon },
    losses_ltv: { label: t('analytics_tab_losses'), icon: XCircle },
    custom_fields: { label: t('analytics_tab_custom_fields'), icon: Filter },
    risk_audit: { label: t('analytics_tab_risk_audit'), icon: ShieldAlert },
  };

  const stagesViewSwitcher = (
    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
      <button
        type="button"
        onClick={() => setStagesViewMode('chart')}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
          stagesViewMode === 'chart'
            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <BarChart3 size={13} />
        <span>{t('analytics_view_chart')}</span>
      </button>
      <button
        type="button"
        onClick={() => setStagesViewMode('table')}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
          stagesViewMode === 'table'
            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Table2 size={13} />
        <span>{t('analytics_view_table')}</span>
      </button>
    </div>
  );

  return (
    <div className="p-4 lg:p-6 mx-auto max-w-[1920px]">
      <div className="flex gap-6 items-start">
        {/* Main Analytics Content */}
        <div className={`space-y-6 ${chatOpen && isWideScreen ? 'flex-1 min-w-0' : 'w-full'}`}>
          {/* Unified Filter Bar with extra Sources filter */}
          <FilterBar
            showStatus={true}
            isExtraDirty={isSourceDirty}
            onApplyExtra={() => setAppliedSourceIds(draftSourceIds)}
            onResetExtra={() => {
              setDraftSourceIds([]);
              setAppliedSourceIds([]);
            }}
            extraBadges={
              draftSourceIds.length > 0
                ? draftSourceIds.map((id) => {
                    const src =
                      sourcesList.find((x) => x.id === id) ||
                      prevSourcesRef.current.find((x) => x.id === id);
                    if (!src) return null;
                    return (
                      <span
                        key={`s-${id}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-xs font-medium"
                      >
                        <Target size={12} className="text-slate-400" />
                        <span>{src.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftSourceIds((prev) => prev.filter((x) => x !== id))
                          }
                          className="text-slate-400 hover:text-rose-500 cursor-pointer"
                          aria-label={t('reset')}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })
                : null
            }
          >
            {sourcesList.length > 0 && (
              <MultiSelectDropdown
                label={t('analytics_sources')}
                placeholder={t('analytics_all_sources')}
                options={sourcesList}
                selectedIds={draftSourceIds}
                icon={<Target size={14} />}
                onChange={(nextIds) => setDraftSourceIds(nextIds)}
              />
            )}
          </FilterBar>

          {/* Navigation Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            {(Object.keys(tabLabels) as AnalyticsTab[]).map((tabId) => {
              const { label, icon: Icon } = tabLabels[tabId];
              const active = activeTab === tabId;
              return (
                <button
                  key={tabId}
                  onClick={() => handleTabChange(tabId)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon size={15} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Main Tab Content */}
          {activeTab === 'time_stages' ? (
            <div className="space-y-4">
              {applied.pipelineId ? (
                // Single pipeline view
                statsQuery.isLoading ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
                    <Loader2 size={24} className="animate-spin text-indigo-500" />
                    <span>{t('analytics_stages_loading')}</span>
                  </div>
                ) : statsQuery.isError ? (
                  <div className="bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-2xl p-6 text-sm flex items-center gap-2.5">
                    <AlertCircle size={18} className="shrink-0" />
                    <span>
                      {t('analytics_stages_error')}
                      {(statsQuery.error as any)?.message || t('unknown_error')}
                    </span>
                  </div>
                ) : statsQuery.data ? (
                  <div className="space-y-4 animate-in fade-in-50 duration-200">
                    <div className="flex justify-end">
                      {stagesViewSwitcher}
                    </div>
                    {stagesViewMode === 'chart' ? (
                      <StageTimeBarChart
                        items={statsQuery.data.items || []}
                        onStageClick={handleStageClick}
                      />
                    ) : (
                      <StagesStatsTable
                        items={statsQuery.data.items || []}
                        onStageClick={handleStageClick}
                      />
                    )}
                    <StageOutcomesAnalytics
                      wonStats={statsQuery.data.wonStats}
                      lostStats={statsQuery.data.lostStats}
                      onStageClick={handleStageClick}
                    />
                  </div>
                ) : (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
                    <Inbox size={28} className="opacity-60" />
                    <span>{t('analytics_no_stage_data')}</span>
                  </div>
                )
              ) : (
                // All pipelines view
                allStatsQuery.isLoading ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
                    <Loader2 size={24} className="animate-spin text-indigo-500" />
                    <span>{t('analytics_all_stages_loading')}</span>
                  </div>
                ) : allStatsQuery.isError ? (
                  <div className="bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-2xl p-6 text-sm flex items-center gap-2.5">
                    <AlertCircle size={18} className="shrink-0" />
                    <span>
                      {t('analytics_stages_error')}
                      {(allStatsQuery.error as any)?.message || t('unknown_error')}
                    </span>
                  </div>
                ) : allStatsQuery.data?.pipelines?.length ? (
                  <div className="space-y-4">
                    {/* Control Bar: Expand all / Collapse all / View Switcher */}
                    <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                        {t('analytics_total_pipelines', { count: allStatsQuery.data.pipelines.length })}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {stagesViewSwitcher}
                        <button
                          type="button"
                          onClick={() => expandAllPipelines(allStatsQuery.data!.pipelines.map((p) => p.pipelineId))}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 transition-colors cursor-pointer"
                        >
                          <ChevronsUpDown size={13} />
                          <span>{t('analytics_expand_all')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={collapseAllPipelines}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                        >
                          <ChevronsDownUp size={13} />
                          <span>{t('analytics_collapse_all')}</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {allStatsQuery.data.pipelines.map((p) => {
                        const isExpanded = !!expandedPipelines[p.pipelineId];

                        return (
                          <div
                            key={p.pipelineId}
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden transition-all"
                          >
                            {/* Pipeline Card Header */}
                            <div
                              onClick={() => togglePipelineExpand(p.pipelineId)}
                              className="px-5 py-4 bg-slate-50/80 dark:bg-slate-800/50 hover:bg-slate-100/70 dark:hover:bg-slate-800/80 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 cursor-pointer select-none transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors">
                                  <ChevronDown
                                    size={18}
                                    className={`transition-transform duration-200 ${isExpanded ? 'rotate-0' : '-rotate-90'}`}
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                                      {p.pipelineName}
                                    </h3>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                    <span>{p.items?.length || 0} {t('analytics_stages_count')}</span>
                                    <span>•</span>
                                    <span>{p.totalPassedLeads || 0} {t('analytics_passed_count')}</span>
                                    <span>•</span>
                                    <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                                      {p.totalActiveLeads || 0} {t('analytics_in_work')}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPipelineId(p.pipelineId);
                                    applyFilters();
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
                                >
                                  <Crosshair size={13} />
                                  <span>{t('analytics_select_only_pipeline')}</span>
                                </button>
                              </div>
                            </div>

                            {/* Pipeline Stages (Chart or Table + Outcomes) */}
                            {isExpanded && (
                              <div className="p-4 sm:p-5 space-y-4 animate-in fade-in-50 duration-200">
                                {stagesViewMode === 'chart' ? (
                                  <StageTimeBarChart
                                    items={p.items || []}
                                    onStageClick={handleStageClick}
                                  />
                                ) : (
                                  <StagesStatsTable
                                    items={p.items || []}
                                    onStageClick={handleStageClick}
                                  />
                                )}
                                <StageOutcomesAnalytics
                                  wonStats={p.wonStats}
                                  lostStats={p.lostStats}
                                  onStageClick={handleStageClick}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
                    <Inbox size={28} className="opacity-60" />
                    <span>{t('analytics_no_pipelines_data')}</span>
                  </div>
                )
              )}
            </div>
          ) : biQuery.isLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
              <Loader2 size={24} className="animate-spin text-indigo-500" />
              <span>{t('analytics_loading')}</span>
            </div>
          ) : biQuery.isError ? (
            <div className="bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-2xl p-6 text-sm flex items-center gap-2.5">
              <AlertCircle size={18} className="shrink-0" />
              <span>
                {t('analytics_load_error')}
                {(biQuery.error as any)?.message || t('unknown_error')}
              </span>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewTab kpis={kpis} timeseries={timeseries} lossesAndLtv={lossesAndLtv} />
              )}
              {activeTab === 'marketing' && <MarketingTab marketing={marketing} />}
              {activeTab === 'losses_ltv' && <LossesTab lossReasons={lossesAndLtv.lossReasons || []} />}
              {activeTab === 'custom_fields' && (
                <CustomFieldsTab customFieldsLists={marketing.customFieldsLists || []} />
              )}
              {activeTab === 'risk_audit' && (
                <RiskAuditTab riskDeals={lossesAndLtv.riskDeals || []} />
              )}
            </>
          )}
        </div>

        {/* Docked AI Chat for Desktop (>= 1280px) - Only if Active (Level 3) */}
        {chatVis === 3 && aiStatus.data?.enabled && effectiveAccountId && isWideScreen && chatOpen && (
          <aside className="w-[420px] 2xl:w-[460px] shrink-0 sticky top-0 h-screen -my-4 lg:-my-6 -mr-4 lg:-mr-6 flex flex-col border-l border-slate-200 dark:border-slate-800 z-30 transition-all bg-white dark:bg-slate-900 overflow-hidden">
            <AiChatDrawer
              accountId={effectiveAccountId}
              isOpen={chatOpen}
              onClose={() => setChatOpen(false)}
              pipelineId={applied.pipelineId}
              pipelineName={pipelines.find((p) => p.id === applied.pipelineId)?.name}
              filters={{
                managerIds: applied.managerIds,
                tagIds: applied.tagIds,
                dateFrom: applied.dateFrom || undefined,
                dateTo: applied.dateTo || undefined,
              }}
              modelName={aiStatus.data?.model}
              isAiEnabled={aiStatus.data?.enabled}
              biData={biQuery.data}
              activeBiTab={activeTab}
              variant="docked"
              pipelines={pipelines}
            />
          </aside>
        )}

        {/* Floating AI Button - Active (Level 3) */}
        {chatVis === 3 && aiStatus.data?.enabled && !chatOpen && (
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="fixed bottom-6 right-6 z-40 flex items-center gap-2 px-4 py-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-lg hover:shadow-xl transition-all cursor-pointer group"
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-white"></span>
            </span>
            <Sparkles size={18} className="text-yellow-300 fill-yellow-300 group-hover:scale-110 transition-transform" />
            <span className="text-sm">{t('analytics_ai_btn')}</span>
          </button>
        )}

        {/* Floating AI Button - Gray Teaser (Level 2) */}
        {chatVis === 2 && !chatOpen && (
          <button
            type="button"
            onClick={() => setChatUpsellOpen(true)}
            title={t('analytics_ai_upsell_title')}
            className="fixed bottom-6 right-6 z-40 flex items-center gap-2.5 px-4 py-3 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold shadow-md hover:shadow-lg border border-slate-300 dark:border-slate-700 transition-all cursor-pointer group"
          >
            <Lock size={16} className="text-amber-500" />
            <span className="text-sm opacity-90">{t('analytics_ai_btn')}</span>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              {t('analytics_pro_badge')}
            </span>
          </button>
        )}

        {/* AI Chat Upsell Modal (when Level 2 teaser is clicked) */}
        {chatUpsellOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => setChatUpsellOpen(false)}
          >
            <div
              className="relative max-w-2xl w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setChatUpsellOpen(false)}
                className="absolute top-6 right-6 z-10 p-2 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white transition-colors cursor-pointer"
              >
                <XCircle size={20} />
              </button>
              <ModuleUpsellView
                icon={<Sparkles size={36} />}
                moduleName={t('analytics_ai_upsell_name')}
                tagline={t('analytics_ai_upsell_tagline')}
                description={t('analytics_ai_upsell_desc')}
                features={[
                  t('analytics_ai_upsell_f1'),
                  t('analytics_ai_upsell_f2'),
                  t('analytics_ai_upsell_f3'),
                ]}
              />
            </div>
          </div>
        )}

        {/* Drawer overlay for non-wide screens - Only if Active (Level 3) */}
        {chatVis === 3 && aiStatus.data?.enabled && effectiveAccountId && !isWideScreen && chatOpen && (
          <AiChatDrawer
            accountId={effectiveAccountId}
            isOpen={chatOpen}
            onClose={() => setChatOpen(false)}
            pipelineId={applied.pipelineId}
            pipelineName={pipelines.find((p) => p.id === applied.pipelineId)?.name}
            filters={{
              managerIds: applied.managerIds,
              tagIds: applied.tagIds,
              dateFrom: applied.dateFrom || undefined,
              dateTo: applied.dateTo || undefined,
            }}
            modelName={aiStatus.data?.model}
            isAiEnabled={aiStatus.data?.enabled}
            biData={biQuery.data}
            activeBiTab={activeTab}
            variant="overlay"
            pipelines={pipelines}
          />
        )}
      </div>
    </div>
  );
}
