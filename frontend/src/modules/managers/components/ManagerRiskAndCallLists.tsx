import React, { useEffect, useMemo, useState } from 'react';
import {
  Lock,
  ExternalLink,
} from 'lucide-react';
import {
  ManagerCallItem,
  ManagerAnomalyItem,
  ManagerRuleCompliance,
  ManagerMistakeCount,
  fmtMoney,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import ManagerCallCard from './ManagerCallCard';
import ManagerCallDetailModal from './ManagerCallDetailModal';

type ScoreFilter = 'all' | 'low' | 'medium' | 'high';

function getAnomalyMeta(level: string, fault: string, lang: string) {
  const lvl = (level || '').toLowerCase();
  const levelLabel =
    lvl === 'critical' || lvl === 'high'
      ? lang === 'uz' ? 'Kritik' : 'Критический'
      : lvl === 'warning' || lvl === 'medium'
      ? lang === 'uz' ? 'Ogohlantirish' : 'Подозрительный'
      : lang === 'uz' ? 'Past' : 'Низкий';

  const levelCls =
    lvl === 'critical' || lvl === 'high'
      ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
      : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60';

  const f = (fault || '').toLowerCase();
  const faultLabel =
    f === 'yes' || f === 'true' || f === 'high' || f === 'manager'
      ? lang === 'uz' ? 'Menejer aybi' : 'Вина менеджера'
      : f === 'partial' || f === 'medium'
      ? lang === 'uz' ? 'Qisman aybi' : 'Частичная вина'
      : f === 'no' || f === 'false' || f === 'none'
      ? lang === 'uz' ? 'Menejer aybi yo‘q' : 'Без вины менеджера'
      : fault;

  return { levelLabel, levelCls, faultLabel };
}

export function CrmExternalLink({ url, label }: { url: string; label: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/70 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-300 dark:border-blue-800/60 transition-colors"
    >
      <span>AmoCRM</span>
      <ExternalLink size={12} />
    </a>
  );
}

export function CallsTabList({
  accountId,
  managerId,
  calls,
  qcAvailable,
  rulesCompliance,
  topMistakes,
}: {
  accountId: number;
  managerId: number;
  calls: ManagerCallItem[];
  qcAvailable: boolean;
  rulesCompliance?: ManagerRuleCompliance[];
  topMistakes?: ManagerMistakeCount[];
}) {
  const { lang } = useLanguage();
  const [scoreFilter, setScoreFilter] = useState<ScoreFilter>('all');
  const [selectedCallId, setSelectedCallId] = useState<number | null>(null);

  useEffect(() => {
    setScoreFilter('all');
    setSelectedCallId(null);
  }, [managerId]);

  const filterCounts = useMemo(() => {
    let low = 0;
    let medium = 0;
    let high = 0;
    for (const c of calls) {
      if (c.status === 'completed' && c.overallScore != null) {
        if (c.overallScore < 50) low += 1;
        else if (c.overallScore < 75) medium += 1;
        else high += 1;
      }
    }
    return { all: calls.length, low, medium, high };
  }, [calls]);

  const sortedRules = useMemo(
    () =>
      [...(rulesCompliance || [])].sort(
        (a, b) => a.compliancePercent - b.compliancePercent
      ),
    [rulesCompliance]
  );
  const mistakesList = topMistakes || [];

  const filteredCalls = useMemo(() => {
    if (!qcAvailable || scoreFilter === 'all') return calls;
    return calls.filter((c) => {
      if (c.status !== 'completed' || c.overallScore == null) return false;
      if (scoreFilter === 'low') return c.overallScore < 50;
      if (scoreFilter === 'medium') return c.overallScore >= 50 && c.overallScore < 75;
      return c.overallScore >= 75;
    });
  }, [calls, qcAvailable, scoreFilter]);

  const scoreFilterOptions: Array<{ id: ScoreFilter; label: string; count: number }> = [
    {
      id: 'all',
      label: lang === 'uz' ? 'Barchasi' : 'Все',
      count: filterCounts.all,
    },
    {
      id: 'low',
      label: lang === 'uz' ? 'Xatolar bilan (< 50)' : 'С ошибками (< 50)',
      count: filterCounts.low,
    },
    {
      id: 'medium',
      label: lang === 'uz' ? 'O‘rtacha (50–75)' : 'Средние (50–75)',
      count: filterCounts.medium,
    },
    {
      id: 'high',
      label: lang === 'uz' ? 'A’lo (≥ 75)' : 'Отличные (≥ 75)',
      count: filterCounts.high,
    },
  ];

  return (
    <div className="space-y-4">
      {!qcAvailable && (
        <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <Lock size={16} className="shrink-0 text-slate-400" />
          <span>
            {lang === 'uz'
              ? 'Qo‘ng‘iroqlarni SI bilan tahlil qilish, ball (0–100) va chek-list «Sifat nazorati» modulida ochiladi'
              : 'ИИ-оценка звонков (0–100) и чек-лист по скриптам доступны при подключении модуля «Контроль качества»'}
          </span>
        </div>
      )}

      {qcAvailable && (sortedRules.length > 0 || mistakesList.length > 0) && (
        <div className="rounded-xl p-4 bg-slate-50/70 dark:bg-slate-800/40 space-y-3.5">
          {sortedRules.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {lang === 'uz' ? 'Qoidalar bajarilishi' : 'Выполнение правил'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-2.5">
                {sortedRules.map((rule, idx) => {
                  const pct = rule.compliancePercent;
                  const barCls =
                    pct >= 75
                      ? 'bg-emerald-500'
                      : pct >= 50
                      ? 'bg-amber-500'
                      : 'bg-rose-500';
                  const txtCls =
                    pct >= 75
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : pct >= 50
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-500 dark:text-rose-400';

                  return (
                    <div
                      key={`${rule.ruleId ?? idx}-${rule.ruleTitle}`}
                      title={`${rule.ruleTitle}: ${rule.passedCount} / ${rule.totalCount}`}
                      className="space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-slate-700 dark:text-slate-200">
                          {rule.ruleTitle}
                        </span>
                        <span className={`font-bold shrink-0 ${txtCls}`}>{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-200/70 dark:bg-slate-700/70 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${barCls}`}
                          style={{ width: `${Math.max(3, Math.min(100, pct))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {mistakesList.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {lang === 'uz' ? 'Ko‘p uchraydigan xatolar' : 'Частые ошибки'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {mistakesList.map((item, idx) => (
                  <span
                    key={idx}
                    title={item.mistake}
                    className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg text-[11px] font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300"
                  >
                    <span className="truncate">{item.mistake}</span>
                    <span className="font-bold shrink-0">×{item.count}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {qcAvailable && calls.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {scoreFilterOptions.map((opt) => {
            const active = scoreFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScoreFilter(opt.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/70 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {calls.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">
          {lang === 'uz' ? 'Qo‘ng‘iroqlar topilmadi' : 'Звонков за выбранный период нет'}
        </div>
      ) : filteredCalls.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">
          {lang === 'uz'
            ? 'Tanlangan filtr bo‘yicha qo‘ng‘iroqlar topilmadi'
            : 'Звонков по выбранному фильтру нет'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredCalls.map((call) => (
            <ManagerCallCard
              key={call.id}
              call={call}
              qcAvailable={qcAvailable}
              onOpenDetail={(callId) => setSelectedCallId(callId)}
            />
          ))}
        </div>
      )}

      {selectedCallId !== null && (
        <ManagerCallDetailModal
          accountId={accountId}
          managerId={managerId}
          callId={selectedCallId}
          onClose={() => setSelectedCallId(null)}
        />
      )}
    </div>
  );
}

export function AnomaliesTabList({
  anomalies,
  anomalyAvailable,
  crmLinkLabel,
}: {
  anomalies: ManagerAnomalyItem[];
  anomalyAvailable: boolean;
  crmLinkLabel: string;
}) {
  const { lang } = useLanguage();

  if (!anomalyAvailable) {
    return (
      <div className="rounded-xl p-6 bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center text-center gap-2.5">
        <div className="w-10 h-10 rounded-full bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center text-slate-500">
          <Lock size={18} />
        </div>
        <div className="font-bold text-sm text-slate-800 dark:text-slate-100">
          {lang === 'uz' ? '«Anomal bitimlar» moduli ulanmagan' : 'Модуль «Аномальные сделки» не подключён'}
        </div>
        <p className="text-xs text-slate-500 max-w-md">
          {lang === 'uz'
            ? 'Shubhali radlarni tekshirish, haqiqiy sababni aniqlash va menejer aybini baholash ushbu modul ulanganda ko‘rinadi'
            : 'ИИ-проверка честности отказов, выявление реальной причины и оценка вины менеджера будут доступны после подключения модуля'}
        </p>
      </div>
    );
  }

  if (anomalies.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-400">
        {lang === 'uz' ? 'Anomal bitimlar aniqlanmadi' : 'Аномальных сделок за период не выявлено'}
      </div>
    );
  }

  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {anomalies.map((a) => {
        const meta = getAnomalyMeta(a.anomalyLevel, a.managerFault, lang);
        return (
          <div key={a.id} className="py-4 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${meta.levelCls}`}>
                  {meta.levelLabel} ({a.anomalyScore})
                </span>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {meta.faultLabel}
                </span>
                <span className="font-bold text-sm text-slate-900 dark:text-slate-100">{a.leadName}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 dark:bg-slate-800/50 rounded-lg px-3 py-2">
                  <span className="text-slate-400 block text-[11px]">
                    {lang === 'uz' ? 'Ko‘rsatilgan sabab:' : 'Заявленная причина:'}
                  </span>
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {a.statedLossReason || '—'}
                  </span>
                </div>
                <div className="bg-rose-50/60 dark:bg-rose-950/20 rounded-lg px-3 py-2 border border-rose-200/50 dark:border-rose-900/40">
                  <span className="text-rose-500 block text-[11px]">
                    {lang === 'uz' ? 'Haqiqiy sabab (SI):' : 'Реальная причина (ИИ):'}
                  </span>
                  <span className="font-medium text-slate-800 dark:text-slate-100">
                    {a.realLossReason || '—'}
                  </span>
                </div>
              </div>

              {a.forensicSummary && (
                <p className="text-xs text-slate-600 dark:text-slate-300">{a.forensicSummary}</p>
              )}
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <span className="font-extrabold text-sm text-rose-600 dark:text-rose-400">
                {fmtMoney(a.price)}
              </span>
              <CrmExternalLink url={a.crmUrl} label={crmLinkLabel} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
