import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  X,
  PhoneIncoming,
  PhoneOutgoing,
  Clock,
  CheckCircle2,
  XCircle,
  MinusCircle,
  AlertTriangle,
  Lightbulb,
  VolumeX,
  Loader2,
  ExternalLink,
  ListChecks,
  Inbox,
  Play,
  Pause,
  FileText,
  Sparkles,
} from 'lucide-react';
import { managersApi, fmtAvgCall, fmtDate } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import ModalPortal from '../../../shared/components/ModalPortal';
import {
  parseTimestampToSeconds,
  splitLeadingTimestamp,
} from '../../../shared/lib/timestamps';
import {
  getCallDirectionMeta,
  getNonQcStatusLabel,
  getQcSkipStatusLabel,
} from '../utils/callDisplayUtils';
import TranscriptViewer from '../../transcription/components/TranscriptViewer';

interface ManagerCallDetailModalProps {
  accountId: number;
  managerId: number;
  callId: number;
  onClose: () => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

function toPctVal(val?: number | null): number | null {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  return Math.max(0, Math.min(100, Math.round(val <= 1 ? val * 100 : val)));
}

export default function ManagerCallDetailModal({
  accountId,
  managerId,
  callId,
  onClose,
}: ManagerCallDetailModalProps) {
  const { lang, t } = useLanguage();
  const isUz = lang === 'uz';
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [transcriptOpen, setTranscriptOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !transcriptOpen) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, transcriptOpen]);

  useEffect(() => {
    setTranscriptOpen(false);
  }, [callId]);

  const { data: call, isLoading, isError } = useQuery({
    queryKey: ['manager-call-detail', accountId, managerId, callId],
    queryFn: () => managersApi.getCallDetail(accountId, managerId, callId),
    enabled: !!accountId && !!managerId && !!callId,
  });

  useEffect(() => {
    pendingSeekRef.current = null;
    setIsPlaying(false);
    setCurrentTime(0);
    setAudioDuration(0);
    setSpeedIdx(0);
  }, [callId, call?.recordingUrl]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEED_OPTIONS[speedIdx];
    }
  }, [speedIdx]);

  const formatTimer = (seconds: number) => {
    const safe = Math.max(0, Math.floor(seconds || 0));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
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
      case 'processing':
        return t('qc_reason_pending');
      case 'failed':
        return t('qc_reason_failed');
      default:
        return '';
    }
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => setIsPlaying(false));
    } else {
      el.pause();
    }
  };

  const effectiveDuration = audioDuration > 0 ? audioDuration : call?.durationSeconds || 0;

  const handleSeek = (nextVal: number) => {
    const clamped =
      effectiveDuration > 0
        ? Math.max(0, Math.min(effectiveDuration, nextVal))
        : Math.max(0, nextVal);
    setCurrentTime(clamped);
    if (audioRef.current && audioRef.current.readyState >= 1) {
      audioRef.current.currentTime = clamped;
    }
  };

  const applyPendingSeek = (el: HTMLAudioElement) => {
    if (pendingSeekRef.current === null) return;
    const rawTarget = Math.max(0, pendingSeekRef.current);
    const target =
      Number.isFinite(el.duration) && el.duration > 0
        ? Math.min(rawTarget, el.duration)
        : rawTarget;
    pendingSeekRef.current = null;
    el.currentTime = target;
    setCurrentTime(target);
    el.play().catch(() => setIsPlaying(false));
  };

  const handleSeekToTimestamp = (targetSec: number) => {
    if (!call?.recordingUrl || !Number.isFinite(targetSec) || targetSec < 0) return;
    const el = audioRef.current;
    if (!el) return;

    const hasMediaDuration = Number.isFinite(el.duration) && el.duration > 0;
    const clamped = hasMediaDuration
      ? Math.max(0, Math.min(targetSec, el.duration))
      : Math.max(0, targetSec);

    setCurrentTime(clamped);

    if (el.readyState >= 1) {
      pendingSeekRef.current = null;
      el.currentTime = clamped;
      el.play().catch(() => setIsPlaying(false));
    } else {
      pendingSeekRef.current = clamped;
      el.load();
      el.play().catch(() => {
        /* wait for metadata / canplay to apply pending seek */
      });
    }
  };

  const dir = call ? getCallDirectionMeta(call.callDirection, t) : null;
  const isCompleted = call?.status === 'completed';
  const score = call?.overallScore ?? 0;
  const scorePillClass =
    score >= 75
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
      : score >= 50
      ? 'bg-amber-50 text-amber-700 border-amber-200/70 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
      : 'bg-rose-50 text-rose-700 border-rose-200/70 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60';

  const hasRules = Boolean(call?.rulesBreakdown && call.rulesBreakdown.length > 0);
  const hasErrors = Boolean(call?.errorsList && call.errorsList.length > 0);
  const statusExplanation = call ? getStatusExplanation(call.status) : '';
  const sm = call?.speechMetrics;
  const mgrPct = toPctVal(sm?.talkRatioManager);
  const cliPct = toPctVal(sm?.talkRatioClient);
  const silencePct = toPctVal(sm?.silenceRatio);
  const talkSum = (mgrPct ?? 0) + (cliPct ?? 0);
  const mgrBar = talkSum > 0 ? Math.round(((mgrPct ?? 0) / talkSum) * 100) : 50;
  const cliBar = talkSum > 0 ? 100 - mgrBar : 50;

  const transcriptLabel = isUz ? 'Transkriptni ochish' : 'Открыть транскрипт';

  const speechMetricsStrip = sm ? (
    <div className="px-5 py-2 border-b border-slate-200/60 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 tabular-nums flex flex-wrap items-center gap-x-5 gap-y-1.5 shrink-0">
      <div className="flex items-center gap-2.5">
        <div className="w-24 h-1.5 rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800 shrink-0">
          <div className="h-full bg-indigo-500" style={{ width: `${mgrBar}%` }} />
          <div className="h-full bg-emerald-500" style={{ width: `${cliBar}%` }} />
        </div>
        <span>
          {isUz ? 'Menejer' : 'Менеджер'} {mgrPct != null ? `${mgrPct}%` : '—'} ·{' '}
          {isUz ? 'Mijoz' : 'Клиент'} {cliPct != null ? `${cliPct}%` : '—'}
        </span>
      </div>
      <span>
        {isUz ? 'Jimlik' : 'Тишина'} {silencePct != null ? `${silencePct}%` : '—'}
      </span>
      {sm.pauseCount != null && (
        <span>
          {isUz ? 'Pauzalar' : 'Паузы'}: {sm.pauseCount}
        </span>
      )}
      {sm.overlapCount != null && (
        <span className={sm.overlapCount > 0 ? 'text-amber-700 dark:text-amber-400' : ''}>
          {isUz ? "Bo'lishlar" : 'Перебивания'}: {sm.overlapCount}
        </span>
      )}
      {sm.wpsManager != null && (
        <span>
          {sm.wpsManager.toFixed(1)} {isUz ? "so'z/s" : 'сл/с'}
        </span>
      )}
    </div>
  ) : null;

  return (
    <ModalPortal>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-hidden"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-4xl h-[94vh] rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xl flex flex-col"
        >
          {/* Minimalist Compact Header */}
          <div className="px-5 py-3.5 shrink-0 border-b border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate tabular-nums">
                {call ? call.phone || t('qc_phone_unknown') : ''}
              </h2>
              {call && dir && (
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums flex items-center gap-1.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 shrink-0" title={dir.label}>
                    {dir.isIn ? (
                      <PhoneIncoming size={12} className="text-blue-500" />
                    ) : (
                      <PhoneOutgoing size={12} className="text-slate-400" />
                    )}
                    <span>{dir.label}</span>
                  </span>
                  {call.pipelineName && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span>{call.pipelineName}</span>
                    </span>
                  )}
                  {call.leadName && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      {call.crmUrl ? (
                        <a
                          href={call.crmUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          <span>{call.leadName}</span>
                          <ExternalLink size={11} />
                        </a>
                      ) : (
                        <span className="text-slate-700 dark:text-slate-300">{call.leadName}</span>
                      )}
                    </span>
                  )}
                  {call.managerName && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span>{call.managerName}</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span>{fmtAvgCall(call.durationSeconds)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span>{fmtDate(call.callDate, lang, true)}</span>
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {call &&
                (call.qcAvailable ? (
                  isCompleted ? (
                    <span
                      className={`h-7 px-2.5 rounded-lg border text-xs font-semibold tabular-nums inline-flex items-center gap-0.5 ${scorePillClass}`}
                    >
                      <span>{score}</span>
                      <span className="font-normal opacity-70">/100</span>
                    </span>
                  ) : (
                    <span className="h-7 px-2.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70 inline-flex items-center">
                      {getQcSkipStatusLabel(call.status, call.skipReason, t, true)}
                    </span>
                  )
                ) : (
                  <span className="h-7 px-2.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70 inline-flex items-center">
                    {getNonQcStatusLabel(call.status, t)}
                  </span>
                ))}

              {call && call.transcriptId != null && (
                <button
                  type="button"
                  onClick={() => setTranscriptOpen(true)}
                  title={transcriptLabel}
                  aria-label={transcriptLabel}
                  className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <FileText size={17} />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label={t('qc_close')}
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X size={19} />
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="flex-1 flex items-center justify-center gap-2.5 text-slate-500 text-sm">
              <Loader2 size={22} className="animate-spin text-indigo-600" />
              <span>{t('qc_detail_loading')}</span>
            </div>
          ) : isError || !call || !dir ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center">
              <AlertTriangle size={28} className="text-rose-500" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {t('mgr_call_load_error')}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
              >
                {t('qc_close')}
              </button>
            </div>
          ) : (
            <>
              {/* Slim Audio Player Bar */}
              <div className="px-5 py-2.5 bg-slate-50/70 dark:bg-slate-800/35 border-b border-slate-200/70 dark:border-slate-800 shrink-0">
                {call.recordingUrl ? (
                  <div className="flex items-center gap-2.5 sm:gap-3">
                    <audio
                      ref={audioRef}
                      src={call.recordingUrl}
                      preload="metadata"
                      className="hidden"
                      onLoadedMetadata={(e) => {
                        const dur = e.currentTarget.duration;
                        if (Number.isFinite(dur) && dur > 0) setAudioDuration(dur);
                        e.currentTarget.playbackRate = SPEED_OPTIONS[speedIdx];
                        applyPendingSeek(e.currentTarget);
                      }}
                      onCanPlay={(e) => {
                        applyPendingSeek(e.currentTarget);
                      }}
                      onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onEnded={() => setIsPlaying(false)}
                    />

                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label={isPlaying ? t('qc_pause') : t('qc_play')}
                      className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSeek(currentTime - 5)}
                      className="h-8 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer shrink-0 tabular-nums transition-colors"
                      title="-5s"
                    >
                      −5с
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSeek(currentTime + 5)}
                      className="h-8 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer shrink-0 tabular-nums transition-colors"
                      title="+5s"
                    >
                      +5с
                    </button>

                    <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300 w-10 text-right shrink-0">
                      {formatTimer(currentTime)}
                    </span>

                    <input
                      type="range"
                      min={0}
                      max={effectiveDuration || 1}
                      step={0.1}
                      value={Math.min(currentTime, effectiveDuration || 1)}
                      onChange={(e) => handleSeek(parseFloat(e.target.value))}
                      className="flex-1 min-w-[80px] accent-indigo-600 cursor-pointer"
                    />

                    <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400 w-10 shrink-0">
                      {formatTimer(effectiveDuration)}
                    </span>

                    <button
                      type="button"
                      onClick={() => setSpeedIdx((prev) => (prev + 1) % SPEED_OPTIONS.length)}
                      title={t('qc_speed')}
                      className="h-8 min-w-[46px] px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0 tabular-nums transition-colors"
                    >
                      {SPEED_OPTIONS[speedIdx]}×
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-1">
                    <VolumeX size={16} className="shrink-0" />
                    <span>{t('qc_audio_unavailable')}</span>
                  </div>
                )}
              </div>

              {speechMetricsStrip}

              {!call.qcAvailable ? (
                /* Non-QC clean metadata surface */
                <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 py-5 bg-slate-50/50 dark:bg-slate-950/35">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl p-4 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 space-y-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        {t('mgr_direction')}
                      </span>
                      <span className="text-[13px] font-medium text-slate-900 dark:text-slate-100">
                        {dir.label}
                      </span>
                    </div>
                    <div className="rounded-xl p-4 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 space-y-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        {t('qc_col_duration')}
                      </span>
                      <span className="text-[13px] font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                        {fmtAvgCall(call.durationSeconds)}
                      </span>
                    </div>
                    <div className="rounded-xl p-4 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 space-y-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        {t('mgr_date_time')}
                      </span>
                      <span className="text-[13px] font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                        {fmtDate(call.callDate, lang, true)}
                      </span>
                    </div>
                    <div className="rounded-xl p-4 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 space-y-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        {t('risk_col_deal')}
                      </span>
                      {call.leadName ? (
                        call.crmUrl ? (
                          <a
                            href={call.crmUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[13px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            <span>{call.leadName}</span>
                            <ExternalLink size={12} />
                          </a>
                        ) : (
                          <span className="text-[13px] font-medium text-slate-900 dark:text-slate-100">
                            {call.leadName}
                          </span>
                        )
                      ) : (
                        <span className="text-[13px] text-slate-400">—</span>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                /* Scrollable Body */
                <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 py-5 space-y-3 bg-slate-50/50 dark:bg-slate-950/35">
                  {(call.summary || call.bottleneck || call.recommendation) && (
                    <div className="space-y-2.5">
                      {call.summary && (
                        <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 text-[13px]">
                          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
                            <Sparkles size={13} className="text-indigo-500" />
                            <span>{isUz ? 'Qisqacha xulosa' : 'Резюме звонка'}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                            {call.summary}
                          </p>
                        </div>
                      )}
                      {(call.bottleneck || call.recommendation) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {call.bottleneck && (
                            <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 text-[13px]">
                              <div className="text-xs font-medium text-amber-700 dark:text-amber-400 mb-1.5 flex items-center gap-1.5">
                                <AlertTriangle size={13} />
                                <span>{isUz ? 'Muammoli nuqta' : 'Узкое место'}</span>
                              </div>
                              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                                {call.bottleneck}
                              </p>
                            </div>
                          )}
                          {call.recommendation && (
                            <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 text-[13px]">
                              <div className="text-xs font-medium text-indigo-700 dark:text-indigo-400 mb-1.5 flex items-center gap-1.5">
                                <Lightbulb size={13} />
                                <span>{isUz ? 'Tavsiya' : 'Рекомендация'}</span>
                              </div>
                              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                                {call.recommendation}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Rules Section Header */}
                  <div className="flex items-center gap-2 pt-1.5 pb-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <ListChecks size={14} />
                    <span>{t('qc_rules_chronology_title')}</span>
                    {hasRules && (
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium tabular-nums bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {call.rulesBreakdown!.length}
                      </span>
                    )}
                  </div>

                  {hasRules ? (
                    call.rulesBreakdown!.map((r, i) => {
                      const ruleStatus =
                        r.status === 'na' || r.passed === null
                          ? 'na'
                          : r.status === 'passed' || r.passed === true
                          ? 'passed'
                          : 'failed';
                      const isNa = ruleStatus === 'na';
                      const isFailed = ruleStatus === 'failed';

                      return (
                        <div
                          key={i}
                          className="p-4 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="mt-0.5 shrink-0">
                                {isNa ? (
                                  <MinusCircle size={17} className="text-slate-400 dark:text-slate-500" />
                                ) : ruleStatus === 'passed' ? (
                                  <CheckCircle2 size={17} className="text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <XCircle size={17} className="text-rose-600 dark:text-rose-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                    {r.rule_title}
                                  </span>
                                  {r.timestamp && (() => {
                                    const tsSec = parseTimestampToSeconds(r.timestamp);
                                    return call.recordingUrl && tsSec !== null ? (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleSeekToTimestamp(tsSec);
                                        }}
                                        title={`${t('qc_seek_to')} ${r.timestamp}`}
                                        aria-label={`${t('qc_seek_to')} ${r.timestamp}`}
                                        className="text-xs px-2 py-0.5 rounded-md font-mono font-medium tabular-nums inline-flex items-center gap-1 cursor-pointer transition-colors bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/70 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/50 dark:border-indigo-800/60"
                                      >
                                        <Play size={10} className="fill-current shrink-0" />
                                        <span>{r.timestamp}</span>
                                      </button>
                                    ) : (
                                      <span className="text-xs px-2 py-0.5 rounded-md font-mono font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                                        <Clock size={11} />
                                        <span>{r.timestamp}</span>
                                      </span>
                                    );
                                  })()}
                                </div>
                                {r.details && (
                                  <p className="text-[13px] text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                                    {r.details}
                                  </p>
                                )}
                              </div>
                            </div>

                            {isNa ? (
                              <span className="text-xs px-2 py-0.5 rounded-md font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700/70 shrink-0">
                                {isUz ? 'Q.E.' : 'Н/П'}
                              </span>
                            ) : isFailed ? (
                              <span className="text-xs px-2 py-0.5 rounded-md font-medium bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200/60 dark:border-rose-900/40 shrink-0">
                                {t('qc_rule_failed')}
                              </span>
                            ) : null}
                          </div>

                          {isFailed && r.improvement && (
                            <div className="ml-7 border-l-2 border-amber-400/80 bg-amber-50/40 dark:bg-amber-950/15 rounded-r-lg px-3.5 py-2.5 text-[13px]">
                              <span className="text-xs font-medium text-amber-800 dark:text-amber-300 mb-1 flex items-center gap-1.5">
                                <Lightbulb size={13} className="shrink-0" />
                                <span>{t('qc_how_to_say')}</span>
                              </span>
                              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                                {r.improvement}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : hasErrors ? (
                    <div className="space-y-2">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                        {t('qc_errors_title')}
                      </span>
                      <div className="space-y-2">
                        {call.errorsList!.map((err, i) => {
                          const parsed = splitLeadingTimestamp(err);
                          return (
                            <div
                              key={i}
                              className="p-3.5 bg-white dark:bg-slate-900 rounded-xl text-[13px] text-slate-700 dark:text-slate-200 border border-rose-200/70 dark:border-rose-900/40 flex items-start gap-2.5"
                            >
                              <XCircle size={16} className="text-rose-500 shrink-0 mt-0.5" />
                              <span>
                                {parsed && call.recordingUrl ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleSeekToTimestamp(parsed.seconds);
                                      }}
                                      title={`${t('qc_seek_to')} ${parsed.timestamp}`}
                                      aria-label={`${t('qc_seek_to')} ${parsed.timestamp}`}
                                      className="mr-1.5 text-xs px-1.5 py-0.5 rounded-md font-mono font-medium tabular-nums inline-flex items-center gap-1 align-middle cursor-pointer transition-colors bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/70 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/50 dark:border-indigo-800/60"
                                    >
                                      <Play size={10} className="fill-current shrink-0" />
                                      <span>{parsed.timestamp}</span>
                                    </button>
                                    {parsed.rest}
                                  </>
                                ) : (
                                  err
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : !isCompleted ? (
                    <div className="text-center py-12 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-xl p-6 space-y-2">
                      <AlertTriangle size={26} className="mx-auto text-slate-400" />
                      <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                        {getQcSkipStatusLabel(call.status, call.skipReason, t) ||
                          t('qc_detail_not_evaluated')}
                      </div>
                      {statusExplanation && (
                        <div className="text-[13px] text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                          {statusExplanation}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="py-12 flex flex-col items-center justify-center gap-2 text-[13px] text-slate-400">
                      <Inbox size={26} className="opacity-60" />
                      <span>{t('qc_detail_empty')}</span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {transcriptOpen && call?.transcriptId != null && (
        <TranscriptViewer
          accountId={accountId}
          transcriptId={call.transcriptId}
          onClose={() => setTranscriptOpen(false)}
        />
      )}
    </ModalPortal>
  );
}
