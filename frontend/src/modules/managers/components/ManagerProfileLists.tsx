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
}

function getRiskLabel(riskType: string, lang: string): { label: string; cls: string } {
  if (riskType === 'no_task') {
    return {
      label: lang === 'uz' ? 'Vazifasiz' : 'Без задачи',
      cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/60',
    };
  }
  if (riskType === 'overdue_task') {
    return {
      label: lang === 'uz' ? 'Vazifa kechikkan' : 'Просрочена задача',
      cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
    };
  }
  return {
    label: lang === 'uz' ? 'Harakatsiz (>14 kun)' : 'Зависшая (>14 дн.)',
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
  };
}

export default function ManagerProfileLists({
  detail,
  accountId,
  managerId,
  rulesCompliance,
  topMistakes,
}: ManagerProfileListsProps) {
  const { lang } = useLanguage();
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
      label: lang === 'uz' ? 'E’tibor talab qiladi' : 'Требуют внимания',
      count: detail.attentionDeals.length,
      icon: <AlertTriangle size={15} className="text-orange-500" />,
    },
    {
      id: 'tasks',
      label: lang === 'uz' ? 'Vazifalar' : 'Задачи',
      count: detail.tasks.length,
      icon: <ListChecks size={15} className="text-amber-500" />,
    },
    {
      id: 'closed',
      label: lang === 'uz' ? 'Bitimlar (Yutilgan va rad)' : 'Сделки (Успешные и отказы)',
      count: detail.closedDeals.length,
      icon: <Briefcase size={15} className="text-blue-500" />,
    },
    {
      id: 'calls',
      label: lang === 'uz' ? 'Qo‘ng‘iroqlar' : 'Звонки',
      count: detail.calls.length,
      icon: <Headphones size={15} className="text-indigo-500" />,
    },
    {
      id: 'anomalies',
      label: lang === 'uz' ? 'Anomal bitimlar' : 'Аномальные сделки',
      count: detail.anomalyAvailable ? detail.anomalies.length : 0,
      icon: <ShieldAlert size={15} className="text-rose-500" />,
    },
  ];

  const crmLinkLabel = lang === 'uz' ? 'AmoCRM’da ochish' : 'Открыть в AmoCRM';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
      {/* Tabs Header */}
      <div className="flex items-center gap-1.5 px-4 pt-3.5 pb-0 border-b border-slate-200 dark:border-slate-800 overflow-x-auto bg-slate-50/60 dark:bg-slate-800/30">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl border-b-2 transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  active
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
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
      <div className="p-4 sm:p-6">
        {activeTab === 'attention' && (
          detail.attentionDeals.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {lang === 'uz' ? 'E’tibor talab qiluvchi bitimlar yo‘q' : 'Нет сделок, требующих внимания'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {detail.attentionDeals.map((d) => {
                const risk = getRiskLabel(d.riskType, lang);
                return (
                  <div key={d.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${risk.cls}`}>
                          {risk.label}
                        </span>
                        <span className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {d.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        {(d.pipelineName || d.stageName) && (
                          <span>{[d.pipelineName, d.stageName].filter(Boolean).join(' • ')}</span>
                        )}
                        <span className="font-medium text-amber-600 dark:text-amber-400">
                          {lang === 'uz' ? 'Harakatsiz:' : 'Простой:'} {d.idleDays} {lang === 'uz' ? 'kun' : 'дн.'}
                        </span>
                        {d.closestTaskAt && (
                          <span>
                            {lang === 'uz' ? 'Eng yaqin vazifa:' : 'Ближайшая задача:'} {fmtDate(d.closestTaskAt, lang, true)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className="font-extrabold text-sm text-slate-900 dark:text-white">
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
            <div className="py-10 text-center text-xs text-slate-400">
              {lang === 'uz' ? 'Tanlangan davrda vazifalar topilmadi' : 'Задач за выбранный период нет'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {detail.tasks.map((t) => (
                <div key={t.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {t.isCompleted ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60">
                          <CheckCircle2 size={12} /> {lang === 'uz' ? 'Bajarilgan' : 'Выполнена'}
                        </span>
                      ) : t.isOverdue ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60">
                          <XCircle size={12} /> {lang === 'uz' ? 'Muddati o‘tgan' : 'Просрочена'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60">
                          <Clock size={12} /> {lang === 'uz' ? 'Jarayonda' : 'В работе'}
                        </span>
                      )}
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {t.text || (lang === 'uz' ? 'Matnsiz vazifa' : 'Задача без текста')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      {t.leadName && (
                        <span>
                          {lang === 'uz' ? 'Bitim:' : 'Сделка:'} <strong className="text-slate-700 dark:text-slate-300">{t.leadName}</strong>
                        </span>
                      )}
                      {t.completeTill && (
                        <span>
                          {lang === 'uz' ? 'Muddat:' : 'Срок:'} {fmtDate(t.completeTill, lang, true)}
                        </span>
                      )}
                    </div>
                  </div>
                  {t.crmUrl && <CrmExternalLink url={t.crmUrl} label={crmLinkLabel} />}
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'closed' && (
          detail.closedDeals.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {lang === 'uz' ? 'Yopilgan bitimlar topilmadi' : 'Закрытых сделок за период нет'}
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
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                            isWon
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                              : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60'
                          }`}
                        >
                          {isWon ? (lang === 'uz' ? 'Yutilgan' : 'Успешная') : (lang === 'uz' ? 'Rad etilgan' : 'Отказ')}
                        </span>
                        <span className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {d.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span>
                          {lang === 'uz' ? 'Sikl:' : 'Цикл:'} {d.cycleDays} {lang === 'uz' ? 'kun' : 'дн.'}
                        </span>
                        {d.closedAt && (
                          <span>
                            {lang === 'uz' ? 'Yopilgan sana:' : 'Закрыта:'} {fmtDate(d.closedAt, lang)}
                          </span>
                        )}
                        {!isWon && d.lossReason && (
                          <span className="text-rose-500 font-medium">
                            {lang === 'uz' ? 'Sabab:' : 'Причина:'} {d.lossReason}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className={`font-extrabold text-sm ${isWon ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'}`}>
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
