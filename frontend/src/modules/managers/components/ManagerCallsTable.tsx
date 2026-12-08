import {
  PhoneIncoming,
  PhoneOutgoing,
  CheckCircle2,
  Clock,
  Ban,
  ChevronRight,
} from 'lucide-react';
import { ManagerCallItem, fmtAvgCall, fmtDate } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import {
  getCallDirectionMeta,
  getScoreBadgeColor,
  getNonQcStatusLabel,
  getQcSkipStatusLabel,
} from '../utils/callDisplayUtils';

interface ManagerCallsTableProps {
  calls: ManagerCallItem[];
  qcAvailable: boolean;
  onOpenDetail: (callId: number) => void;
}

export default function ManagerCallsTable({
  calls,
  qcAvailable,
  onOpenDetail,
}: ManagerCallsTableProps) {
  const { lang, t } = useLanguage();

  return (
    <div className="overflow-x-auto border border-slate-200/80 dark:border-slate-800 rounded-xl">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800">
            <th className="px-4 py-3 w-28 font-medium">
              {qcAvailable ? t('qc_col_score') : t('mgr_col_status')}
            </th>
            <th className="px-4 py-3 font-medium">{t('qc_col_call')}</th>
            <th className="px-4 py-3 font-medium">{t('risk_col_deal')}</th>
            {qcAvailable && (
              <th className="px-4 py-3 font-medium">{t('qc_col_result')}</th>
            )}
            <th className="px-4 py-3 text-right w-28 font-medium">{t('qc_col_duration')}</th>
            <th className="px-4 py-3 text-right w-40 font-medium">{t('qc_col_date')}</th>
            <th className="px-3 py-3 w-10" aria-label={t('actions')} />
          </tr>
        </thead>
        <tbody>
          {calls.map((call) => {
            const dir = getCallDirectionMeta(call.callDirection, t);
            const isCompleted = call.status === 'completed';
            const score = call.overallScore ?? 0;

            return (
              <tr
                key={call.id}
                onClick={() => onOpenDetail(call.id)}
                className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
              >
                {/* 1. Score (QC) or Status (Telephony) */}
                <td className="px-4 py-3.5 align-middle">
                  {qcAvailable ? (
                    isCompleted ? (
                      <span
                        className={`inline-flex items-center justify-center min-w-[44px] h-7 px-2 rounded-md text-[13px] font-semibold tabular-nums border ${getScoreBadgeColor(score)}`}
                      >
                        {score}
                      </span>
                    ) : call.status === 'pending' || call.status === 'processing' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50">
                        <Clock size={12} className="shrink-0" />
                        <span>{t('qc_status_pending_short')}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700/70">
                        <Ban size={12} className="shrink-0" />
                        <span>—</span>
                      </span>
                    )
                  ) : (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {getNonQcStatusLabel(call.status, t)}
                    </span>
                  )}
                </td>

                {/* 2. Call (Direction + Phone + Pipeline) */}
                <td className="px-4 py-3.5 align-middle">
                  <div className="flex items-center gap-3 min-w-[190px]">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        dir.isIn
                          ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                      title={dir.label}
                    >
                      {dir.isIn ? <PhoneIncoming size={15} /> : <PhoneOutgoing size={15} />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 tabular-nums truncate">
                        {call.phone || t('qc_phone_unknown')}
                      </div>
                      {call.pipelineName && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {call.pipelineName}
                        </div>
                      )}
                    </div>
                  </div>
                </td>

                {/* 3. Deal */}
                <td className="px-4 py-3.5 align-middle">
                  <div className="min-w-[140px] max-w-[260px]">
                    <div className="text-[13px] font-medium text-slate-800 dark:text-slate-200 truncate">
                      {call.leadName || '—'}
                    </div>
                    {!qcAvailable && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {dir.label}
                      </div>
                    )}
                  </div>
                </td>

                {/* 4. Analysis Result (only when qcAvailable) */}
                {qcAvailable && (
                  <td className="px-4 py-3.5 align-middle">
                    {isCompleted ? (
                      call.errorsList && call.errorsList.length > 0 ? (
                        <div className="flex items-center gap-1.5 min-w-[180px] max-w-[320px]">
                          <span
                            className="inline-block px-2.5 py-0.5 rounded-md text-xs font-medium bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200/60 dark:border-rose-900/40 truncate max-w-[250px]"
                            title={call.errorsList.join('; ')}
                          >
                            {call.errorsList[0]}
                          </span>
                          {call.errorsList.length > 1 && (
                            <span className="text-xs text-slate-400 dark:text-slate-500 font-medium tabular-nums shrink-0">
                              +{call.errorsList.length - 1}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 text-[13px] text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap">
                          <CheckCircle2 size={14} className="shrink-0" />
                          <span>{t('qc_no_violations_short')}</span>
                        </div>
                      )
                    ) : (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {getQcSkipStatusLabel(call.status, call.skipReason, t)}
                      </span>
                    )}
                  </td>
                )}

                {/* 5. Duration */}
                <td className="px-4 py-3.5 align-middle text-right text-[13px] font-medium text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                  {fmtAvgCall(call.durationSeconds)}
                </td>

                {/* 6. Date */}
                <td className="px-4 py-3.5 align-middle text-right text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {fmtDate(call.callDate, lang, true)}
                </td>

                {/* 7. Chevron */}
                <td className="px-3 py-3.5 align-middle text-right">
                  <ChevronRight
                    size={16}
                    className="text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400 group-hover:translate-x-0.5 transition-all inline-block"
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
