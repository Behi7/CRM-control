import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  X,
  PhoneIncoming,
  PhoneOutgoing,
  Clock,
  User,
  CheckCircle2,
  XCircle,
  MinusCircle,
  AlertTriangle,
  Lightbulb,
  VolumeX,
  Loader2,
  ExternalLink,
  Calendar,
  ListChecks,
  Inbox,
  Play,
  Pause,
  FileText,
  Sparkles,
} from 'lucide-react';
import { managersApi, fmtAvgCall, fmtDate } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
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

const SPEED_STEPS = [1, 1.5, 2] as const;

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
      audioRef.current.playbackRate = SPEED_STEPS[speedIdx];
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

  const handleSeek = (nextVal: number) => {
    setCurrentTime(nextVal);
    if (audioRef.current) {
      audioRef.current.currentTime = nextVal;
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

  if (isLoading) {
    return (
      <div
        onClick={onClose}
        className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-8 flex items-center gap-3 text-slate-500 shadow-2xl text-[13px]"
        >
          <Loader2 size={20} className="animate-spin text-indigo-600" />
          <span>{t('qc_detail_loading')}</span>
        </div>
      </div>
    );
  }

  if (isError || !call) {
    return (
      <div
        onClick={onClose}
        className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-md w-full border border-slate-200/80 dark:border-slate-800 shadow-2xl text-center space-y-4"
        >
          <AlertTriangle size={28} className="mx-auto text-rose-500" />
          <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
            {t('mgr_call_load_error')}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {t('qc_close')}
          </button>
        </div>
      </div>
    );
  }

  const dir = getCallDirectionMeta(call.callDirection, t);
  const isCompleted = call.status === 'completed';
  const score = call.overallScore ?? 0;
  const scoreTextColor =
    score >= 75
      ? 'text-emerald-600 dark:text-emerald-400'
      : score >= 50
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-rose-600 dark:text-rose-400';

  const hasRules = Boolean(call.rulesBreakdown && call.rulesBreakdown.length > 0);
  const hasErrors = Boolean(call.errorsList && call.errorsList.length > 0);
  const statusExplanation = getStatusExplanation(call.status);
  const effectiveDuration = audioDuration > 0 ? audioDuration : call.durationSeconds || 0;
  const sm = call.speechMetrics;
  const mgrPct = toPctVal(sm?.talkRatioManager);
  const cliPct = toPctVal(sm?.talkRatioClient);
  const silencePct = toPctVal(sm?.silenceRatio);
  const talkSum = (mgrPct ?? 0) + (cliPct ?? 0);
  const mgrBar = talkSum > 0 ? Math.round(((mgrPct ?? 0) / talkSum) * 100) : 50;
  const cliBar = talkSum > 0 ? 100 - mgrBar : 50;

  const speechMetricsStrip = sm ? (
    <div className="px-6 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-950/20 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
      <div className="flex items-center gap-2">
        <div className="w-20 h-1.5 rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800 shrink-0">
          <div className="h-full bg-indigo-500" style={{ width: `${mgrBar}%` }} />
          <div className="h-full bg-emerald-500" style={{ width: `${cliBar}%` }} />
        </div>
        <span>
          {isUz ? 'M' : 'М'} {mgrPct != null ? `${mgrPct}%` : '—'} ·{' '}
          {isUz ? 'C' : 'К'} {cliPct != null ? `${cliPct}%` : '—'}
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

  const openTranscriptBtn = call.transcriptId != null ? (
    <button
      type="button"
      onClick={() => setTranscriptOpen(true)}
      className="h-8 px-3 rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
    >
      <FileText size={13} />
      <span>{isUz ? 'Transkriptni ochish' : 'Открыть транскрипт'}</span>
    </button>
  ) : null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-3xl w-full border border-slate-200/80 dark:border-slate-800 flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                dir.isIn
                  ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
              title={dir.label}
            >
              {dir.isIn ? <PhoneIncoming size={18} /> : <PhoneOutgoing size={18} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                  {call.phone || t('qc_phone_unknown')}
                </h3>
                {call.pipelineName && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                    {call.pipelineName}
                  </span>
                )}
              </div>
              <div className="flex items-center flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-slate-500 dark:text-slate-400 mt-1">
                {call.leadName &&
                  (call.crmUrl ? (
                    <a
                      href={call.crmUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <span>{call.leadName}</span>
                      <ExternalLink size={12} />
                    </a>
                  ) : (
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {call.leadName}
                    </span>
                  ))}
                {call.managerName && (
                  <span className="inline-flex items-center gap-1.5">
                    <User size={13} className="text-slate-400" />
                    <span>{call.managerName}</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock size={13} className="text-slate-400" />
                  <span>{fmtAvgCall(call.durationSeconds)}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Calendar size={13} className="text-slate-400" />
                  <span>{fmtDate(call.callDate, lang, true)}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {call.qcAvailable ? (
              isCompleted ? (
                <div className="flex items-baseline gap-1 px-3 py-1 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70">
                  <span className={`text-2xl font-semibold tabular-nums leading-none ${scoreTextColor}`}>
                    {score}
                  </span>
                  <span className="text-xs text-slate-400 font-normal">/ 100</span>
                </div>
              ) : (
                <span className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                  {getQcSkipStatusLabel(call.status, call.skipReason, t, true)}
                </span>
              )
            ) : (
              <span className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                {getNonQcStatusLabel(call.status, t)}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('qc_close')}
              className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Custom Audio Player */}
        {call.recordingUrl ? (
          <div className="px-6 py-3.5 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/30 flex items-center gap-3.5">
            <audio
              ref={audioRef}
              src={call.recordingUrl}
              preload="metadata"
              className="hidden"
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) setAudioDuration(dur);
                e.currentTarget.playbackRate = SPEED_STEPS[speedIdx];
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
              className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer shadow-xs"
            >
              {isPlaying ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
            </button>

            <div className="flex-1 flex items-center gap-3 min-w-0">
              <input
                type="range"
                min={0}
                max={effectiveDuration || 1}
                step={0.1}
                value={Math.min(currentTime, effectiveDuration || 1)}
                onChange={(e) => handleSeek(parseFloat(e.target.value))}
                className="w-full h-1.5 rounded-full accent-indigo-600 cursor-pointer bg-slate-200 dark:bg-slate-700"
              />
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                {formatTimer(currentTime)} / {formatTimer(effectiveDuration)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setSpeedIdx((prev) => (prev + 1) % SPEED_STEPS.length)}
              title={t('qc_speed')}
              className="text-xs font-medium px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 tabular-nums shrink-0 cursor-pointer transition-colors"
            >
              {SPEED_STEPS[speedIdx]}×
            </button>
          </div>
        ) : (
          <div className="px-6 py-3 bg-slate-50/50 dark:bg-slate-950/30 border-b border-slate-100 dark:border-slate-800/80 text-[13px] text-slate-400 flex items-center gap-2">
            <VolumeX size={15} className="shrink-0" />
            <span>{t('qc_audio_unavailable')}</span>
          </div>
        )}

        {!call.qcAvailable ? (
          /* Non-QC clean metadata + soft-upsell banner */
          <>
            {speechMetricsStrip}
            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              {openTranscriptBtn && <div className="flex justify-end">{openTranscriptBtn}</div>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl p-3.5 bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">
                  {t('mgr_direction')}
                </span>
                <span className="text-[13px] font-medium text-slate-900 dark:text-slate-100">
                  {dir.label}
                </span>
              </div>
              <div className="rounded-xl p-3.5 bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">
                  {t('qc_col_duration')}
                </span>
                <span className="text-[13px] font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmtAvgCall(call.durationSeconds)}
                </span>
              </div>
              <div className="rounded-xl p-3.5 bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">
                  {t('mgr_date_time')}
                </span>
                <span className="text-[13px] font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmtDate(call.callDate, lang, true)}
                </span>
              </div>
              <div className="rounded-xl p-3.5 bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-1">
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
          </>
        ) : (
          <>
            {/* Unified Section Header */}
            <div className="px-6 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                <ListChecks size={16} className="text-slate-500 dark:text-slate-400" />
                <span>{t('qc_rules_chronology_title')}</span>
                {hasRules && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {call.rulesBreakdown!.length}
                  </span>
                )}
              </div>
              {openTranscriptBtn}
            </div>

            {speechMetricsStrip}

            {/* Body Content */}
            <div className="p-6 overflow-y-auto flex-1 space-y-3">
              {(call.summary || call.bottleneck || call.recommendation) && (
                <div className="grid grid-cols-1 gap-2.5 pb-1">
                  {call.summary && (
                    <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3 text-[13px]">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1 flex items-center gap-1.5">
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
                        <div className="rounded-xl border border-amber-200/70 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 px-4 py-3 text-[13px]">
                          <div className="text-xs font-medium text-amber-800 dark:text-amber-300 mb-1 flex items-center gap-1.5">
                            <AlertTriangle size={13} />
                            <span>{isUz ? 'Muammoli nuqta' : 'Узкое место'}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                            {call.bottleneck}
                          </p>
                        </div>
                      )}
                      {call.recommendation && (
                        <div className="rounded-xl border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/20 px-4 py-3 text-[13px]">
                          <div className="text-xs font-medium text-indigo-800 dark:text-indigo-300 mb-1 flex items-center gap-1.5">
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
                      className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="mt-0.5 shrink-0">
                            {isNa ? (
                              <MinusCircle size={18} className="text-slate-400 dark:text-slate-500" />
                            ) : ruleStatus === 'passed' ? (
                              <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <XCircle size={18} className="text-rose-600 dark:text-rose-400" />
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
                                    className="text-xs px-2 py-0.5 rounded-md font-mono font-medium tabular-nums inline-flex items-center gap-1 cursor-pointer transition-colors bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/60 dark:border-indigo-800/60"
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
                          <span className="text-xs px-2.5 py-0.5 rounded-md font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700/70 shrink-0">
                            {isUz ? 'Q.E.' : 'Н/П'}
                          </span>
                        ) : isFailed ? (
                          <span className="text-xs px-2.5 py-0.5 rounded-md font-medium bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200/60 dark:border-rose-900/40 shrink-0">
                            {t('qc_rule_failed')}
                          </span>
                        ) : null}
                      </div>

                      {isFailed && r.improvement && (
                        <div className="ml-7 border-l-2 border-amber-400 bg-amber-50/50 dark:bg-amber-950/20 rounded-r-lg px-3.5 py-2.5 text-[13px]">
                          <span className="font-medium text-amber-800 dark:text-amber-300 mb-1 flex items-center gap-1.5">
                            <Lightbulb size={14} className="shrink-0" />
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
                  <span className="ui-section-label block">{t('qc_errors_title')}</span>
                  <div className="space-y-2">
                    {call.errorsList!.map((err, i) => {
                      const parsed = splitLeadingTimestamp(err);
                      return (
                        <div
                          key={i}
                          className="p-3 bg-rose-50/60 dark:bg-rose-950/30 rounded-xl text-[13px] text-rose-800 dark:text-rose-300 border border-rose-200/60 dark:border-rose-900/40 flex items-start gap-2.5"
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
                                  className="mr-1.5 text-xs px-1.5 py-0.5 rounded-md font-mono font-medium tabular-nums inline-flex items-center gap-1 align-middle cursor-pointer transition-colors bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/60 dark:border-indigo-800/60"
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
                <div className="text-center py-10 bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 rounded-xl p-6 space-y-2">
                  <AlertTriangle size={28} className="mx-auto text-slate-400" />
                  <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {getQcSkipStatusLabel(call.status, call.skipReason, t) || t('qc_detail_not_evaluated')}
                  </div>
                  {statusExplanation && (
                    <div className="text-[13px] text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      {statusExplanation}
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-[13px] text-slate-400">
                  <Inbox size={28} className="opacity-60" />
                  <span>{t('qc_detail_empty')}</span>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {transcriptOpen && call.transcriptId != null && (
        <TranscriptViewer
          accountId={accountId}
          transcriptId={call.transcriptId}
          onClose={() => setTranscriptOpen(false)}
        />
      )}
    </div>
  );
}
