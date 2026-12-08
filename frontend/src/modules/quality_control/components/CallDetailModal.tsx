import { useQuery } from '@tanstack/react-query';
import {
  X,
  PhoneIncoming,
  PhoneOutgoing,
  Clock,
  User,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lightbulb,
  Volume2,
  VolumeX,
  Loader2,
  Calendar,
  ListChecks,
  Inbox,
} from 'lucide-react';
import { qcApi } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';

interface CallDetailModalProps {
  accountId: number;
  callId: number;
  onClose: () => void;
}

export default function CallDetailModal({ accountId, callId, onClose }: CallDetailModalProps) {
  const { lang, t } = useLanguage();

  const { data: call, isLoading } = useQuery({
    queryKey: ['qc-call-detail', accountId, callId],
    queryFn: () => qcApi.getCallDetail(accountId, callId),
  });

  const formatDuration = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const formatDate = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU');
    } catch {
      return iso;
    }
  };

  const getStatusLabel = (status: string, skipReason?: string | null) => {
    switch (status) {
      case 'completed':
        return t('qc_status_completed');
      case 'pending':
        return t('qc_status_pending_short');
      case 'skipped_duration':
        return t('qc_status_skipped_duration');
      case 'skipped_historical':
        return t('qc_status_skipped_historical');
      case 'skipped_no_audio':
        return t('qc_status_skipped_no_audio');
      case 'skipped_not_answered':
        return t('qc_status_skipped_not_answered');
      case 'failed':
        return t('qc_status_failed');
      default:
        return skipReason || t('qc_status_skipped_generic');
    }
  };

  const getStatusExplanation = (status: string) => {
    switch (status) {
      case 'skipped_duration':
        return t('qc_reason_skipped_duration');
      case 'skipped_historical':
        return t('qc_reason_skipped_historical');
      case 'skipped_no_audio':
        return t('qc_reason_skipped_no_audio');
      case 'skipped_not_answered':
        return t('qc_reason_skipped_not_answered');
      case 'pending':
        return t('qc_reason_pending');
      case 'failed':
        return t('qc_reason_failed');
      default:
        return '';
    }
  };

  if (isLoading || !call) {
    return (
      <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 flex items-center gap-3 text-slate-500 shadow-2xl">
          <Loader2 size={24} className="animate-spin text-blue-600" />
          <span>{t('qc_detail_loading')}</span>
        </div>
      </div>
    );
  }

  const score = call.overallScore ?? 0;
  const scoreColor =
    score >= 75
      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
      : score >= 50
      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30';

  const hasRules = Boolean(call.rulesBreakdown && call.rulesBreakdown.length > 0);
  const hasErrors = Boolean(call.errorsList && call.errorsList.length > 0);
  const statusExplanation = getStatusExplanation(call.status);

  return (
    <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-3xl w-full border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex items-center gap-3.5">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                call.callDirection === 'in'
                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                  : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
              }`}
            >
              {call.callDirection === 'in' ? <PhoneIncoming size={20} /> : <PhoneOutgoing size={20} />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                  {call.phone || t('qc_phone_unknown')}
                </h3>
                {call.pipelineName && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                    {call.pipelineName}
                  </span>
                )}
              </div>
              <div className="flex items-center flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {call.leadName && <span className="font-medium text-blue-600 dark:text-blue-400">{call.leadName}</span>}
                {call.managerName && (
                  <span className="flex items-center gap-1">
                    <User size={12} /> {call.managerName}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Clock size={12} /> {formatDuration(call.durationSeconds)}
                </span>
                <span className="flex items-center gap-1">
                  <Calendar size={12} /> {formatDate(call.callDate)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {call.status === 'completed' ? (
              <div className={`px-3 py-1.5 rounded-xl font-bold text-base border flex items-center gap-1.5 ${scoreColor}`}>
                <span>{score}</span>
                <span className="text-xs font-normal opacity-75">/ 100</span>
              </div>
            ) : (
              <div className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                {getStatusLabel(call.status, call.skipReason)}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('qc_close')}
              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Audio Player Bar */}
        {call.recordingUrl ? (
          <div className="px-5 py-3 bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
            <Volume2 size={18} className="text-slate-500 shrink-0" />
            <audio controls src={call.recordingUrl} className="w-full h-8 outline-none" />
          </div>
        ) : (
          <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-800/30 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-400 flex items-center gap-2">
            <VolumeX size={14} className="shrink-0" />
            <span>{t('qc_audio_unavailable')}</span>
          </div>
        )}

        {/* Unified Section Header */}
        <div className="px-6 pt-4 pb-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
            <ListChecks size={17} className="text-blue-600 dark:text-blue-400" />
            <span>{t('qc_rules_chronology_title')}</span>
            {hasRules && (
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {call.rulesBreakdown!.length}
              </span>
            )}
          </div>
        </div>

        {/* Body content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-3">
          {hasRules ? (
            call.rulesBreakdown!.map((r, i) => (
              <div
                key={i}
                className={`p-3.5 rounded-xl border flex flex-col gap-2 ${
                  r.passed
                    ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/40'
                    : 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/40'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 shrink-0">
                      {r.passed ? (
                        <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <XCircle size={18} className="text-rose-600 dark:text-rose-400" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                          {r.rule_title}
                        </span>
                        {r.timestamp && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-0.5">
                            <Clock size={10} />
                            {r.timestamp}
                          </span>
                        )}
                      </div>
                      {r.details && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                          {r.details}
                        </p>
                      )}
                    </div>
                  </div>

                  {!r.passed && (
                    <span className="text-xs px-2.5 py-0.5 rounded-md font-semibold bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 shrink-0">
                      {t('qc_rule_failed')}
                    </span>
                  )}
                </div>

                {!r.passed && r.improvement && (
                  <div className="mt-1 ml-7 p-2.5 bg-amber-500/10 dark:bg-amber-500/5 border border-amber-500/20 rounded-lg text-xs">
                    <span className="font-semibold text-amber-700 dark:text-amber-400 mb-0.5 flex items-center gap-1">
                      <Lightbulb size={13} />
                      <span>{t('qc_how_to_say')}</span>
                    </span>
                    <p className="text-amber-950 dark:text-amber-200 italic leading-relaxed">
                      {r.improvement}
                    </p>
                  </div>
                )}
              </div>
            ))
          ) : hasErrors ? (
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                {t('qc_errors_title')}
              </span>
              <div className="space-y-1.5">
                {call.errorsList!.map((err, i) => (
                  <div
                    key={i}
                    className="p-2.5 bg-rose-50 dark:bg-rose-950/30 rounded-lg text-xs text-rose-800 dark:text-rose-300 border border-rose-200/60 dark:border-rose-900/40 flex items-start gap-2"
                  >
                    <XCircle size={15} className="text-rose-500 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : call.status !== 'completed' ? (
            <div className="text-center py-10 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-2">
              <AlertTriangle size={28} className="mx-auto text-slate-400" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {getStatusLabel(call.status, call.skipReason) || t('qc_detail_not_evaluated')}
              </div>
              {statusExplanation && (
                <div className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  {statusExplanation}
                </div>
              )}
            </div>
          ) : (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-sm text-slate-400">
              <Inbox size={28} className="opacity-60" />
              <span>{t('qc_detail_empty')}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
