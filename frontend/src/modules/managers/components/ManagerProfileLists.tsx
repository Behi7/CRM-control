import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ListChecks,
  Briefcase,
  Headphones,
  ShieldAlert,
  CheckCircle2,
  Clock,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import {
  ManagerDetailResponse,
  ManagerTabId,
  ManagerAttentionDeal,
  ManagerClosedDeal,
  ManagerTaskItem,
  ManagerCallItem,
  ManagerAnomalyItem,
  ManagerRuleCompliance,
  ManagerMistakeCount,
  ManagersFilterQuery,
  managersApi,
  fmtMoney,
  fmtCount,
  fmtDate,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { TranslationKey } from '../../../i18n/translations';
import {
  CallsTabList,
  AnomaliesTabList,
  CrmExternalLink,
  CallScoreFilter,
} from './ManagerRiskAndCallLists';

const PAGE_SIZE = 25;
const VALID_TABS: readonly ManagerTabId[] = ['attention', 'tasks', 'closed', 'calls', 'anomalies'];
const INITIAL_PAGES: Record<ManagerTabId, number> = {
  attention: 1,
  tasks: 1,
  closed: 1,
  calls: 1,
  anomalies: 1,
};

interface ManagerProfileListsProps {
  detail: ManagerDetailResponse;
  accountId: number;
  managerId: number;
  anomalyVisibility?: number;
  filters?: Omit<ManagersFilterQuery, 'managers'>;
  callScoreCounts?: { all: number; low: number; medium: number; high: number };
  rulesCompliance?: ManagerRuleCompliance[];
  topMistakes?: ManagerMistakeCount[];
}

function getRiskLabel(
  riskType: string,
  t: (key: TranslationKey) => string
): { label: string; cls: string } {
  if (riskType === 'no_task') {
    return {
      label: t('risk_no_task'),
      cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/60',
    };
  }
  if (riskType === 'overdue_task') {
    return {
      label: t('risk_overdue_task'),
      cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
    };
  }
  return {
    label: t('risk_stale_deal'),
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
  };
}

export default function ManagerProfileLists({
  detail,
  accountId,
  managerId,
  anomalyVisibility,
  filters,
  callScoreCounts,
  rulesCompliance,
  topMistakes,
}: ManagerProfileListsProps) {
  const { lang, t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const effAnomalyVis = anomalyVisibility ?? detail.anomalyVisibility ?? (detail.anomalyAvailable ? 3 : 1);
  const rawTab = searchParams.get('tab');
  const parsedTab: ManagerTabId = VALID_TABS.includes(rawTab as ManagerTabId)
    ? (rawTab as ManagerTabId)
    : 'attention';
  const activeTab: ManagerTabId =
    parsedTab === 'anomalies' && effAnomalyVis === 1 ? 'attention' : parsedTab;

  useEffect(() => {
    if (rawTab === 'anomalies' && effAnomalyVis === 1) {
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      setSearchParams(next, { replace: true });
    }
  }, [rawTab, effAnomalyVis, searchParams, setSearchParams]);

  const [pagesByTab, setPagesByTab] = useState<Record<ManagerTabId, number>>(INITIAL_PAGES);
  const [scoreFilter, setScoreFilter] = useState<CallScoreFilter>('all');

  const filterKey = JSON.stringify(filters || {});

  useEffect(() => {
    setPagesByTab(INITIAL_PAGES);
    setScoreFilter('all');
  }, [managerId, filterKey]);

  const activePage = pagesByTab[activeTab] || 1;
  const needsRemoteList = activePage > 1 || (activeTab === 'calls' && scoreFilter !== 'all');

  const listQuery = useQuery({
    queryKey: [
      'manager-tab-list',
      accountId,
      managerId,
      activeTab,
      activePage,
      activeTab === 'calls' ? scoreFilter : 'all',
      filterKey,
    ],
    queryFn: () =>
      managersApi.getTabList(accountId, managerId, {
        tab: activeTab,
        page: activePage,
        limit: PAGE_SIZE,
        scoreFilter: activeTab === 'calls' ? scoreFilter : undefined,
        ...filters,
      }),
    enabled: !!accountId && !!managerId && needsRemoteList,
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });

  const handleTabChange = (tabId: ManagerTabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    setSearchParams(next, { replace: true });
  };

  const handlePageChange = (nextPage: number) => {
    setPagesByTab((prev) => ({ ...prev, [activeTab]: nextPage }));
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleScoreFilterChange = (nextFilter: CallScoreFilter) => {
    setScoreFilter(nextFilter);
    setPagesByTab((prev) => ({ ...prev, calls: 1 }));
  };

  const totals = {
    attention: detail.listTotals?.attention ?? detail.attentionDeals.length,
    tasks: detail.listTotals?.tasks ?? detail.tasks.length,
    closed: detail.listTotals?.closed ?? detail.closedDeals.length,
    calls: detail.listTotals?.calls ?? detail.calls.length,
    anomalies: detail.anomalyAvailable
      ? (detail.listTotals?.anomalies ?? detail.anomalies.length)
      : 0,
  };

  const tabs: Array<{ id: ManagerTabId; label: string; count: number; icon: React.ReactNode }> = [
    {
      id: 'attention',
      label: t('mgr_tab_attention'),
      count: totals.attention,
      icon: <AlertTriangle size={15} className="text-orange-500" />,
    },
    {
      id: 'tasks',
      label: t('mgr_tab_tasks'),
      count: totals.tasks,
      icon: <ListChecks size={15} className="text-amber-500" />,
    },
    {
      id: 'closed',
      label: t('mgr_tab_closed'),
      count: totals.closed,
      icon: <Briefcase size={15} className="text-blue-500" />,
    },
    {
      id: 'calls',
      label: t('mgr_tab_calls'),
      count: totals.calls,
      icon: <Headphones size={15} className="text-indigo-500" />,
    },
    ...(effAnomalyVis >= 2
      ? [
          {
            id: 'anomalies' as ManagerTabId,
            label: t('mgr_tab_anomalies'),
            count: totals.anomalies,
            icon: <ShieldAlert size={15} className="text-rose-500" />,
          },
        ]
      : []),
  ];

  const remoteItems =
    needsRemoteList && listQuery.data?.tab === activeTab ? listQuery.data.items : null;
  const attentionDeals = (
    activeTab === 'attention' && remoteItems ? remoteItems : detail.attentionDeals
  ) as ManagerAttentionDeal[];
  const tasks = (activeTab === 'tasks' && remoteItems ? remoteItems : detail.tasks) as ManagerTaskItem[];
  const closedDeals = (
    activeTab === 'closed' && remoteItems ? remoteItems : detail.closedDeals
  ) as ManagerClosedDeal[];
  const calls = (activeTab === 'calls' && remoteItems ? remoteItems : detail.calls) as ManagerCallItem[];
  const anomalies = (
    activeTab === 'anomalies' && remoteItems ? remoteItems : detail.anomalies
  ) as ManagerAnomalyItem[];

  const activeTotal =
    needsRemoteList && listQuery.data?.tab === activeTab
      ? listQuery.data.total
      : totals[activeTab];
  const totalPages = Math.max(1, Math.ceil(activeTotal / PAGE_SIZE));
  const showPagination = activeTotal > PAGE_SIZE;
  const fromIdx = activeTotal === 0 ? 0 : (activePage - 1) * PAGE_SIZE + 1;
  const toIdx = Math.min(activePage * PAGE_SIZE, activeTotal);

  const crmLinkLabel = t('mgr_open_in_crm');

  return (
    <div ref={cardRef} className="ui-card overflow-hidden">
      {/* Clean Underlined Tabs Header */}
      <div className="flex items-center gap-1 px-4 border-b border-slate-200/80 dark:border-slate-800 overflow-x-auto bg-slate-50/50 dark:bg-slate-900/40">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-3 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-medium tabular-nums ${
                  active
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {fmtCount(tab.count)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className={`p-5 sm:p-6 transition-opacity ${listQuery.isFetching ? 'opacity-65' : ''}`}>
        {activeTab === 'attention' && (
          attentionDeals.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-slate-400">
              {t('mgr_attention_empty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {attentionDeals.map((d) => {
                const risk = getRiskLabel(d.riskType, t);
                return (
                  <div key={d.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md text-xs font-medium border ${risk.cls}`}>
                          {risk.label}
                        </span>
                        <span className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                          {d.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                        {(d.pipelineName || d.stageName) && (
                          <span>{[d.pipelineName, d.stageName].filter(Boolean).join(' • ')}</span>
                        )}
                        <span className="font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                          {t('mgr_idle_prefix')} {d.idleDays} {t('kpi_days_short')}
                        </span>
                        {d.closestTaskAt && (
                          <span className="tabular-nums">
                            {t('mgr_closest_task')} {fmtDate(d.closestTaskAt, lang, true)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                        {fmtMoney(d.price)}
                      </span>
                      <CrmExternalLink url={d.crmUrl} label={crmLinkLabel} />
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}

        {activeTab === 'tasks' && (
          tasks.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-slate-400">
              {t('mgr_tasks_empty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {tasks.map((task) => (
                <div key={task.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {task.isCompleted ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60">
                          <CheckCircle2 size={12} /> {t('mgr_task_done')}
                        </span>
                      ) : task.isOverdue ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60">
                          <XCircle size={12} /> {t('mgr_task_overdue')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60">
                          <Clock size={12} /> {t('mgr_task_open')}
                        </span>
                      )}
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {task.text || t('mgr_task_no_text')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                      {task.leadName && (
                        <span>
                          {t('risk_col_deal')}:{' '}
                          <strong className="font-medium text-slate-700 dark:text-slate-300">{task.leadName}</strong>
                        </span>
                      )}
                      {task.completeTill && (
                        <span className="tabular-nums">
                          {t('mgr_task_due')} {fmtDate(task.completeTill, lang, true)}
                        </span>
                      )}
                    </div>
                  </div>
                  {task.crmUrl && <CrmExternalLink url={task.crmUrl} label={crmLinkLabel} />}
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'closed' && (
          closedDeals.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-slate-400">
              {t('mgr_closed_empty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {closedDeals.map((d) => {
                const isWon = d.status === 'won';
                return (
                  <div key={d.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs font-medium border ${
                            isWon
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                              : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60'
                          }`}
                        >
                          {isWon ? t('col_won') : t('col_lost')}
                        </span>
                        <span className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                          {d.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                        <span className="tabular-nums">
                          {t('mgr_cycle_label')}: {d.cycleDays} {t('kpi_days_short')}
                        </span>
                        {d.closedAt && (
                          <span className="tabular-nums">
                            {t('mgr_closed_date')} {fmtDate(d.closedAt, lang)}
                          </span>
                        )}
                        {!isWon && d.lossReason && (
                          <span className="text-rose-500 font-medium">
                            {t('mgr_closed_reason')} {d.lossReason}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span
                        className={`font-semibold text-sm tabular-nums ${
                          isWon ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {fmtMoney(d.price)}
                      </span>
                      <CrmExternalLink url={d.crmUrl} label={crmLinkLabel} />
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}

        {activeTab === 'calls' && (
          <CallsTabList
            accountId={accountId}
            managerId={managerId}
            calls={calls}
            qcAvailable={detail.qcAvailable}
            rulesCompliance={rulesCompliance}
            topMistakes={topMistakes}
            scoreFilter={scoreFilter}
            onScoreFilterChange={handleScoreFilterChange}
            scoreCounts={callScoreCounts}
            isFetching={listQuery.isFetching}
          />
        )}

        {activeTab === 'anomalies' && (
          <AnomaliesTabList
            anomalies={anomalies}
            anomalyAvailable={detail.anomalyAvailable}
            crmLinkLabel={crmLinkLabel}
          />
        )}
      </div>

      {/* Unified Server-Side Pagination Footer */}
      {showPagination && (
        <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2 tabular-nums">
            <span>
              {t('mgr_pagination_range', {
                from: fmtCount(fromIdx),
                to: fmtCount(toIdx),
                total: fmtCount(activeTotal),
              })}
            </span>
            {listQuery.isFetching && <Loader2 size={13} className="animate-spin text-indigo-600" />}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={activePage <= 1 || listQuery.isFetching}
              onClick={() => handlePageChange(Math.max(1, activePage - 1))}
              aria-label={t('prev_page')}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums px-1">
              {activePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={activePage >= totalPages || listQuery.isFetching}
              onClick={() => handlePageChange(Math.min(totalPages, activePage + 1))}
              aria-label={t('next_page')}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
