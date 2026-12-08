import { useEffect, useMemo, useState } from 'react';
import { Lock, ExternalLink } from 'lucide-react';
import {
  ManagerCallItem,
  ManagerAnomalyItem,
  ManagerRuleCompliance,
  ManagerMistakeCount,
  fmtMoney,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { TranslationKey } from '../../../i18n/translations';
import ManagerCallsTable from './ManagerCallsTable';
import ManagerCallDetailModal from './ManagerCallDetailModal';
import QcSoftUpsellBanner from './QcSoftUpsellBanner';

type ScoreFilter = 'all' | 'low' | 'medium' | 'high';

function getAnomalyMeta(
  level: string,
  fault: string,
  t: (key: TranslationKey) => string
) {
  const lvl = (level || '').toLowerCase();
  const levelLabel =
    lvl === 'critical' || lvl === 'high'
      ? t('mgr_anom_critical')
      : lvl === 'warning' || lvl === 'medium'
      ? t('mgr_anom_warning')
      : t('mgr_anom_low');

  const levelCls =
    lvl === 'critical' || lvl === 'high'
      ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
      : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60';

  const f = (fault || '').toLowerCase();
  const faultLabel =
    f === 'yes' || f === 'true' || f === 'high' || f === 'manager'
      ? t('mgr_fault_yes')
      : f === 'partial' || f === 'medium'
      ? t('mgr_fault_partial')
      : f === 'no' || f === 'false' || f === 'none'
      ? t('mgr_fault_no')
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
      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
    >
      <span>AmoCRM</span>
      <ExternalLink size={12} className="text-slate-400" />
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
  onOpenQc,
}: {
  accountId: number;
  managerId: number;
  calls: ManagerCallItem[];
  qcAvailable: boolean;
  rulesCompliance?: ManagerRuleCompliance[];
  topMistakes?: ManagerMistakeCount[];
  onOpenQc?: () => void;
}) {
  const { t } = useLanguage();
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
    { id: 'all', label: t('all'), count: filterCounts.all },
    { id: 'low', label: t('qc_score_low'), count: filterCounts.low },
    { id: 'medium', label: t('qc_score_med'), count: filterCounts.medium },
    { id: 'high', label: t('qc_score_high'), count: filterCounts.high },
  ];

  return (
    <div className="space-y-4">
      {!qcAvailable && <QcSoftUpsellBanner onOpenQc={onOpenQc} />}

      {qcAvailable && (sortedRules.length > 0 || mistakesList.length > 0) && (
        <div className="rounded-xl p-4 bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200/70 dark:border-slate-800 space-y-4">
          {sortedRules.length > 0 && (
            <div className="space-y-2.5">
              <div className="ui-section-label">{t('qc_radar_breakdown_title')}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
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
                      className="space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-slate-700 dark:text-slate-200 font-medium">
                          {rule.ruleTitle}
                        </span>
                        <span className={`font-semibold shrink-0 tabular-nums ${txtCls}`}>{pct}%</span>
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
            <div className="space-y-2">
              <div className="ui-section-label">{t('mgr_top_mistakes')}</div>
              <div className="flex flex-wrap gap-1.5">
                {mistakesList.map((item, idx) => (
                  <span
                    key={idx}
                    title={item.mistake}
                    className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/60 dark:border-rose-900/40"
                  >
                    <span className="truncate">{item.mistake}</span>
                    <span className="font-semibold shrink-0 tabular-nums">×{item.count}</span>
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
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-300 dark:border-slate-700/80'
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-xs font-medium tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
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
        <div className="py-10 text-center text-[13px] text-slate-400">
          {t('mgr_calls_empty')}
        </div>
      ) : filteredCalls.length === 0 ? (
        <div className="py-10 text-center text-[13px] text-slate-400">
          {t('mgr_calls_filter_empty')}
        </div>
      ) : (
        <ManagerCallsTable
          calls={filteredCalls}
          qcAvailable={qcAvailable}
          onOpenDetail={(callId) => setSelectedCallId(callId)}
        />
      )}

      {selectedCallId !== null && (
        <ManagerCallDetailModal
          accountId={accountId}
          managerId={managerId}
          callId={selectedCallId}
          onClose={() => setSelectedCallId(null)}
          onOpenQc={onOpenQc}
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
  const { t } = useLanguage();

  if (!anomalyAvailable) {
    return (
      <div className="rounded-xl p-6 bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 flex flex-col items-center text-center gap-2.5">
        <div className="w-10 h-10 rounded-full bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center text-slate-500">
          <Lock size={18} />
        </div>
        <div className="font-semibold text-sm text-slate-800 dark:text-slate-100">
          {t('mgr_anom_disabled_title')}
        </div>
        <p className="text-[13px] text-slate-500 dark:text-slate-400 max-w-md">
          {t('mgr_anom_disabled_desc')}
        </p>
      </div>
    );
  }

  if (anomalies.length === 0) {
    return (
      <div className="py-10 text-center text-[13px] text-slate-400">
        {t('mgr_anom_empty')}
      </div>
    );
  }

  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {anomalies.map((a) => {
        const meta = getAnomalyMeta(a.anomalyLevel, a.managerFault, t);
        return (
          <div key={a.id} className="py-4 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2 py-0.5 rounded-md text-xs font-medium border tabular-nums ${meta.levelCls}`}>
                  {meta.levelLabel} ({a.anomalyScore})
                </span>
                <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {meta.faultLabel}
                </span>
                <span className="font-medium text-sm text-slate-900 dark:text-slate-100">{a.leadName}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="bg-slate-50/70 dark:bg-slate-800/40 rounded-lg px-3 py-2 border border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-400 block mb-0.5">{t('mgr_anom_stated')}</span>
                  <span className="font-medium text-[13px] text-slate-700 dark:text-slate-200">
                    {a.statedLossReason || '—'}
                  </span>
                </div>
                <div className="bg-rose-50/50 dark:bg-rose-950/20 rounded-lg px-3 py-2 border border-rose-200/50 dark:border-rose-900/40">
                  <span className="text-rose-500 block mb-0.5">{t('mgr_anom_real')}</span>
                  <span className="font-medium text-[13px] text-slate-800 dark:text-slate-100">
                    {a.realLossReason || '—'}
                  </span>
                </div>
              </div>

              {a.forensicSummary && (
                <p className="text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {a.forensicSummary}
                </p>
              )}
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <span className="font-semibold text-sm text-rose-600 dark:text-rose-400 tabular-nums">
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
