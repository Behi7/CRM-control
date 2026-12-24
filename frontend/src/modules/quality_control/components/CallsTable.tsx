import {
  PhoneIncoming,
  PhoneOutgoing,
  CheckCircle2,
  Clock,
  Ban,
  ChevronRight,
} from 'lucide-react';
import { CallEvaluationItem } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';

interface CallsTableProps {
  calls: CallEvaluationItem[];
  onOpenDetail: (callId: number) => void;
}

export default function CallsTable({ calls, onOpenDetail }: CallsTableProps) {
  const { lang, t } = useLanguage();

  const formatDuration = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const formatDate = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const getSkippedBadgeLabel = (call: CallEvaluationItem) => {
    if (call.status === 'skipped_duration') return t('qc_status_skipped_duration');
    if (call.status === 'skipped_historical') return t('qc_status_skipped_historical');
    if (call.status === 'skipped_no_audio') return t('qc_status_skipped_no_audio');
    if (call.status === 'skipped_not_answered') return t('qc_status_skipped_not_answered');
    if (call.status === 'failed') return t('qc_status_failed');
    return call.skipReason || t('qc_status_skipped_generic');
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800">
            <th className="px-4 py-3 w-24 font-medium">{t('qc_col_score')}</th>
            <th className="px-4 py-3 font-medium">{t('qc_col_call')}</th>
            <th className="px-4 py-3 font-medium">{t('qc_col_deal_manager')}</th>
            <th className="px-4 py-3 font-medium">{t('qc_col_result')}</th>
            <th className="px-4 py-3 text-right w-28 font-medium">{t('qc_col_duration')}</th>
            <th className="px-4 py-3 text-right w-40 font-medium">{t('qc_col_date')}</th>
            <th className="px-3 py-3 w-10" aria-label={t('actions')} />
          </tr>
        </thead>
        <tbody>
          {calls.map((call) => {
            const isCompleted = call.status === 'completed';
            const score = call.overallScore ?? 0;
            const scoreStyle =
              score >= 75
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                : score >= 50
                ? 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
                : 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60';

            return (
              <tr
                key={call.id}
                onClick={() => onOpenDetail(call.id)}
                className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
              >
                {/* 1. Score */}
                <td className="px-4 py-3.5 align-middle">
                  {isCompleted ? (
                    <span
                      className={`inline-flex items-center justify-center min-w-[44px] h-7 px-2 rounded-md text-[13px] font-semibold tabular-nums border ${scoreStyle}`}
                    >
                      {score}
                    </span>
                  ) : call.status === 'pending' ? (
                    <span
                      title={t('qc_status_pending_badge')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50"
                    >
                      <Clock size={12} className="shrink-0" />
                      <span>{t('qc_status_pending_short')}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700/70">
                      <Ban size={12} className="shrink-0" />
                      <span>—</span>
                    </span>
                  )}
                </td>

                {/* 2. Call (Direction + Phone + Pipeline) */}
                <td className="px-4 py-3.5 align-middle">
                  <div className="flex items-center gap-3 min-w-[190px]">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        call.callDirection === 'in'
                          ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                      title={call.callDirection === 'in' ? t('qc_dir_in') : t('qc_dir_out')}
                    >
                      {call.callDirection === 'in' ? (
                        <PhoneIncoming size={15} />
                      ) : (
                        <PhoneOutgoing size={15} />
                      )}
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

                {/* 3. Deal & Manager */}
                <td className="px-4 py-3.5 align-middle">
                  <div className="min-w-[160px] max-w-[260px]">
                    <div className="text-[13px] font-medium text-slate-800 dark:text-slate-200 truncate">
                      {call.leadName || '—'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {call.managerName || '—'}
                    </div>
                  </div>
                </td>

                {/* 4. Analysis Result */}
                <td className="px-4 py-3.5 align-middle">
                  <div className="space-y-1 min-w-[200px] max-w-[340px]">
                    {isCompleted ? (
                      call.errorsList && call.errorsList.length > 0 ? (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="inline-block px-2.5 py-0.5 rounded-md text-xs font-medium bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200/60 dark:border-rose-900/40 truncate max-w-[260px]"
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
                    ) : call.status === 'pending' ? (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {t('qc_status_pending_badge')}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {getSkippedBadgeLabel(call)}
                      </span>
                    )}
                    {call.matchedTags && call.matchedTags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {call.matchedTags.slice(0, 3).map((tag) => (
                          <span
                            key={tag.tagId}
                            title={
                              tag.matchedPhrases?.length
                                ? `${tag.name}: ${tag.matchedPhrases.join(', ')}`
                                : tag.name
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 max-w-[130px]"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: tag.color || '#6366f1' }}
                            />
                            <span className="truncate">{tag.name}</span>
                          </span>
                        ))}
                        {call.matchedTags.length > 3 && (
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            +{call.matchedTags.length - 3}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </td>

                {/* 5. Duration */}
                <td className="px-4 py-3.5 align-middle text-right text-[13px] font-medium text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                  {formatDuration(call.durationSeconds)}
                </td>

                {/* 6. Date */}
                <td className="px-4 py-3.5 align-middle text-right text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {formatDate(call.callDate)}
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
