import React from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ListChecks,
  Briefcase,
  Headphones,
  ShieldAlert,
  CheckCircle2,
  Clock,
  XCircle,
} from 'lucide-react';
import {
  ManagerDetailResponse,
  ManagerRuleCompliance,
  ManagerMistakeCount,
  fmtMoney,
  fmtDate,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { TranslationKey } from '../../../i18n/translations';
import {
  CallsTabList,
  AnomaliesTabList,
  CrmExternalLink,
} from './ManagerRiskAndCallLists';

type TabId = 'attention' | 'tasks' | 'closed' | 'calls' | 'anomalies';

const VALID_TABS: readonly TabId[] = ['attention', 'tasks', 'closed', 'calls', 'anomalies'];

interface ManagerProfileListsProps {
  detail: ManagerDetailResponse;
  accountId: number;
  managerId: number;
  rulesCompliance?: ManagerRuleCompliance[];
  topMistakes?: ManagerMistakeCount[];
  onOpenQc?: () => void;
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
  rulesCompliance,
  topMistakes,
  onOpenQc,
}: ManagerProfileListsProps) {
  const { lang, t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: TabId = VALID_TABS.includes(rawTab as TabId)
    ? (rawTab as TabId)
    : 'attention';

  const handleTabChange = (tabId: TabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    setSearchParams(next, { replace: true });
  };

  const tabs: Array<{ id: TabId; label: string; count: number; icon: React.ReactNode }> = [
    {
      id: 'attention',
      label: t('mgr_tab_attention'),
      count: detail.attentionDeals.length,
      icon: <AlertTriangle size={15} className="text-orange-500" />,
    },
    {
      id: 'tasks',
      label: t('mgr_tab_tasks'),
      count: detail.tasks.length,
      icon: <ListChecks size={15} className="text-amber-500" />,
    },
    {
      id: 'closed',
      label: t('mgr_tab_closed'),
      count: detail.closedDeals.length,
      icon: <Briefcase size={15} className="text-blue-500" />,
    },
    {
      id: 'calls',
      label: t('mgr_tab_calls'),
      count: detail.calls.length,
      icon: <Headphones size={15} className="text-indigo-500" />,
    },
    {
      id: 'anomalies',
      label: t('mgr_tab_anomalies'),
      count: detail.anomalyAvailable ? detail.anomalies.length : 0,
      icon: <ShieldAlert size={15} className="text-rose-500" />,
    },
  ];

  const crmLinkLabel = t('mgr_open_in_crm');

  return (
    <div className="ui-card overflow-hidden">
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
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="p-5 sm:p-6">
        {activeTab === 'attention' && (
          detail.attentionDeals.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-slate-400">
              {t('mgr_attention_empty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {detail.attentionDeals.map((d) => {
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
          detail.tasks.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-slate-400">
              {t('mgr_tasks_empty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {detail.tasks.map((task) => (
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
          detail.closedDeals.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-slate-400">
              {t('mgr_closed_empty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {detail.closedDeals.map((d) => {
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
            calls={detail.calls}
            qcAvailable={detail.qcAvailable}
            rulesCompliance={rulesCompliance}
            topMistakes={topMistakes}
            onOpenQc={onOpenQc}
          />
        )}

        {activeTab === 'anomalies' && (
          <AnomaliesTabList
            anomalies={detail.anomalies}
            anomalyAvailable={detail.anomalyAvailable}
            crmLinkLabel={crmLinkLabel}
          />
        )}
      </div>
    </div>
  );
}
