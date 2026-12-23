import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Loader2,
  Pause,
  PhoneIncoming,
  PhoneOutgoing,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  User,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../../../auth/AuthContext';
import { useLanguage } from '../../../i18n/LanguageContext';
import ModalPortal from '../../../shared/components/ModalPortal';
import {
  transcriptionApi,
  type SpeechMetrics,
  type TranscriptSegment,
} from '../api/transcriptionApi';
import {
  formatCallDate,
  formatDuration,
  TranscriptStatusBadge,
} from './TranscriptsTable';

interface TranscriptViewerProps {
  accountId: number;
  transcriptId: number;
  onClose: () => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

function formatMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getRoleMeta(role: string, isUz: boolean) {
  const norm = (role || '').toLowerCase();
  if (norm === 'manager') {
    return {
      label: isUz ? 'Menejer' : 'Менеджер',
      badge: 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60',
      activeRing: 'border-indigo-400 dark:border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40',
    };
  }
  if (norm === 'client') {
    return {
      label: isUz ? 'Mijoz' : 'Клиент',
      badge: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60',
      activeRing: 'border-emerald-400 dark:border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/35',
    };
  }
  if (norm === 'ivr') {
    return {
      label: 'IVR',
      badge: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60',
      activeRing: 'border-amber-400 dark:border-amber-500 bg-amber-50/70 dark:bg-amber-950/35',
    };
  }
  return {
    label: role || (isUz ? 'Spiker' : 'Спикер'),
    badge: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    activeRing: 'border-indigo-400 dark:border-indigo-500 bg-slate-100 dark:bg-slate-800/80',
  };
}

function pct(val?: number | null): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const normalized = val <= 1 ? val * 100 : val;
  return `${Math.round(normalized)}%`;
}

function renderHighlighted(text: string, needle: string) {
  const q = needle.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="bg-amber-200/80 dark:bg-amber-500/40 text-inherit rounded px-0.5">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function MetricsStrip({ metrics, isUz }: { metrics: SpeechMetrics; isUz: boolean }) {
  const items: Array<{ label: string; value: string }> = [
    {
      label: isUz ? 'Menejer / Mijoz' : 'Менеджер / Клиент',
      value: `${pct(metrics.talkRatioManager)} / ${pct(metrics.talkRatioClient)}`,
    },
    { label: isUz ? 'Jimlik' : 'Тишина', value: pct(metrics.silenceRatio) },
    {
      label: isUz ? 'Pauzalar (soni / maks)' : 'Паузы (кол-во / макс)',
      value: `${metrics.pauseCount ?? '—'} / ${metrics.maxPauseSec != null ? `${metrics.maxPauseSec.toFixed(1)}с` : '—'}`,
    },
    {
      label: isUz ? 'Ustma-ustlik' : 'Наложения',
      value: `${metrics.overlapCount ?? '—'}${metrics.overlapSec != null ? ` (${metrics.overlapSec.toFixed(1)}с)` : ''}`,
    },
    {
      label: isUz ? "Tezlik (so'z/sek)" : 'Темп (сл/сек)',
      value: `${metrics.wpsManager != null ? metrics.wpsManager.toFixed(1) : '—'} / ${metrics.wpsClient != null ? metrics.wpsClient.toFixed(1) : '—'}`,
    },
    {
      label: 'IVR',
      value: metrics.ivrSec != null ? `${Math.round(metrics.ivrSec)}с` : '—',
    },
  ];

  return (
    <div className="px-5 py-2.5 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-x-5 gap-y-2">
      {items.map((m) => (
        <div key={m.label} className="flex items-center gap-1.5 text-[11px]">
          <span className="text-slate-500 dark:text-slate-400">{m.label}:</span>
          <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">{m.value}</span>
        </div>
      ))}
      {metrics.diarizationSkipped && (
        <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-medium">
          {isUz ? 'Diarizatsiya o‘tkazildi' : 'Без диаризации'}
        </span>
      )}
    </div>
  );
}

export default function TranscriptViewer({
  accountId,
  transcriptId,
  onClose,
}: TranscriptViewerProps) {
  const { role } = useAuth();
  const { lang } = useLanguage();
  const qc = useQueryClient();
  const isUz = lang === 'uz';
  const isAdmin = role === 'admin';

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const detailQuery = useQuery({
    queryKey: ['transcript-detail', accountId, transcriptId],
    queryFn: () => transcriptionApi.getTranscriptDetail(accountId, transcriptId),
    enabled: !!accountId && !!transcriptId,
  });

  const detail = detailQuery.data;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    pendingSeekRef.current = null;
    setIsPlaying(false);
    setCurrentTime(0);
    setAudioDuration(0);
    setSpeed(1);
    setSearchQuery('');
    setActionMsg(null);
  }, [transcriptId]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  const retranscribeMut = useMutation({
    mutationFn: (model: 'gemini-3.8-flash' | 'gemini-transcribe-1') =>
      transcriptionApi.retranscribeTranscript(accountId, transcriptId, model),
    onSuccess: (updated) => {
      qc.setQueryData(['transcript-detail', accountId, transcriptId], updated);
      qc.invalidateQueries({ queryKey: ['transcription-calls', accountId] });
      setActionMsg({
        type: 'ok',
        text: isUz ? 'Qayta transkripsiya boshlandi / yakunlandi' : 'Транскрипт обновлён',
      });
      setTimeout(() => setActionMsg(null), 3500);
    },
    onError: (err: any) => {
      setActionMsg({
        type: 'err',
        text: err?.message || (isUz ? 'Qayta ishlashda xatolik' : 'Ошибка перетранскрипции'),
      });
    },
  });

  const segments: TranscriptSegment[] = useMemo(() => detail?.segments || [], [detail?.segments]);

  const activeSegIndex = useMemo(() => {
    if (!segments.length) return -1;
    const idx = segments.findIndex((s) => currentTime >= s.startSec && currentTime < s.endSec + 0.15);
    return idx;
  }, [segments, currentTime]);

  const filteredSegments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return segments.map((s, i) => ({ seg: s, origIdx: i }));
    return segments
      .map((s, i) => ({ seg: s, origIdx: i }))
      .filter(({ seg }) => seg.text.toLowerCase().includes(q));
  }, [segments, searchQuery]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };

  const seekTo = (sec: number, autoPlay = false) => {
    const target = Math.max(0, Math.min(audioDuration || detail?.durationSeconds || Infinity, sec));
    const el = audioRef.current;
    if (!el) return;
    if (el.readyState >= 1) {
      el.currentTime = target;
      setCurrentTime(target);
      if (autoPlay) el.play().catch(() => {});
    } else {
      pendingSeekRef.current = target;
      if (autoPlay) el.play().catch(() => {});
    }
  };

  const handleCopyAll = async () => {
    const text = segments.length
      ? segments
          .map((s) => `[${formatMmSs(s.startSec)}] ${getRoleMeta(s.role, isUz).label}: ${s.text}`)
          .join('\n')
      : detail?.rawText || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const totalDur = audioDuration || detail?.audioDurationSec || detail?.durationSeconds || 0;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-hidden"
        onClick={onClose}
      >
        <div
          className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-4xl h-[90vh] max-h-[860px] flex flex-col border border-slate-200/80 dark:border-slate-800 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center flex-wrap gap-2">
                <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                  {detail?.phone || (isUz ? "Qo'ng'iroq" : 'Звонок')}
                </span>
                {detail && <TranscriptStatusBadge status={detail.status} lang={lang} />}
                {detail?.callDirection && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {detail.callDirection === 'in' ? <PhoneIncoming size={11} /> : <PhoneOutgoing size={11} />}
                    {detail.callDirection === 'in' ? (isUz ? 'Kiruvchi' : 'Входящий') : (isUz ? 'Chiquvchi' : 'Исходящий')}
                  </span>
                )}
                {detail?.detectedLanguage && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-[10px] font-semibold uppercase text-slate-700 dark:text-slate-200">
                    {detail.detectedLanguage}
                  </span>
                )}
                {detail?.providerModel && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono">
                    {detail.providerModel}
                  </span>
                )}
              </div>
              <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                {detail?.managerName && (
                  <span className="inline-flex items-center gap-1">
                    <User size={11} />
                    {detail.managerName}
                  </span>
                )}
                {detail?.callDate && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock size={11} />
                    {formatCallDate(detail.callDate, lang)}
                  </span>
                )}
                {detail?.durationSeconds != null && (
                  <span className="tabular-nums">{formatDuration(detail.durationSeconds)}</span>
                )}
                {detail?.leadName && <span className="truncate max-w-[240px]">{detail.leadName}</span>}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>

          {detailQuery.isLoading ? (
            <div className="flex-1 flex items-center justify-center gap-2 text-slate-500 text-sm">
              <Loader2 size={22} className="animate-spin text-indigo-600" />
              <span>{isUz ? 'Yuklanmoqda...' : 'Загрузка транскрипта...'}</span>
            </div>
          ) : detailQuery.isError || !detail ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center">
              <AlertCircle size={24} className="text-rose-500" />
              <p className="text-sm text-rose-600 dark:text-rose-400">
                {isUz ? 'Transkriptni yuklab bo‘lmadi' : 'Ошибка загрузки транскрипта'}
              </p>
            </div>
          ) : (
            <>
              {/* Audio Player */}
              <div className="px-5 py-3 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
                {detail.recordingUrl ? (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <audio
                      ref={audioRef}
                      src={detail.recordingUrl}
                      preload="metadata"
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onEnded={() => setIsPlaying(false)}
                      onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                      onLoadedMetadata={(e) => {
                        setAudioDuration(e.currentTarget.duration || 0);
                        e.currentTarget.playbackRate = speed;
                        if (pendingSeekRef.current !== null) {
                          e.currentTarget.currentTime = pendingSeekRef.current;
                          setCurrentTime(pendingSeekRef.current);
                          pendingSeekRef.current = null;
                        }
                      }}
                    />

                    <button
                      type="button"
                      onClick={togglePlay}
                      className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                    >
                      {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => seekTo(currentTime - 5)}
                      className="h-8 px-2 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-0.5 cursor-pointer"
                      title="-5s"
                    >
                      <RotateCcw size={13} />
                      <span>5с</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => seekTo(currentTime + 5)}
                      className="h-8 px-2 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-0.5 cursor-pointer"
                      title="+5s"
                    >
                      <span>5с</span>
                      <RotateCw size={13} />
                    </button>

                    <span className="text-[11px] tabular-nums text-slate-600 dark:text-slate-300 w-10 text-right shrink-0">
                      {formatMmSs(currentTime)}
                    </span>

                    <input
                      type="range"
                      min={0}
                      max={totalDur || 1}
                      step={0.1}
                      value={Math.min(currentTime, totalDur || 1)}
                      onChange={(e) => seekTo(Number(e.target.value))}
                      className="flex-1 min-w-[120px] accent-indigo-600 cursor-pointer"
                    />

                    <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400 w-10 shrink-0">
                      {formatMmSs(totalDur)}
                    </span>

                    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
                      {SPEED_OPTIONS.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setSpeed(sp)}
                          className={`h-6 px-1.5 rounded text-[11px] font-medium tabular-nums cursor-pointer transition-colors ${
                            speed === sp
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {sp}×
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <VolumeX size={15} />
                    <span>{isUz ? 'Audio yozuv mavjud emas' : 'Аудиозапись недоступна'}</span>
                  </div>
                )}
              </div>

              {/* Speech Metrics Strip */}
              {detail.speechMetrics && <MetricsStrip metrics={detail.speechMetrics} isUz={isUz} />}

              {/* Search & Copy Toolbar */}
              <div className="px-5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="relative flex-1 min-w-[200px] max-w-md">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={isUz ? 'Matn ichidan qidirish...' : 'Поиск по тексту транскрипта...'}
                    className="ui-control w-full h-8 pl-8 pr-8 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {searchQuery && segments.length > 0 && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {filteredSegments.length} / {segments.length}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyAll}
                    disabled={!segments.length && !detail.rawText}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    {copied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                    <span>{copied ? (isUz ? 'Nusxalandi' : 'Скопировано') : (isUz ? 'Nusxa olish' : 'Копировать')}</span>
                  </button>
                </div>
              </div>

              {/* Diarized Transcript Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-2.5 bg-slate-50/40 dark:bg-slate-950/30">
                {detail.errorMessage && (
                  <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <span>{detail.errorMessage}</span>
                  </div>
                )}

                {detail.skipReason && !detail.errorMessage && (
                  <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                    {detail.skipReason}
                  </div>
                )}

                {filteredSegments.length > 0 ? (
                  filteredSegments.map(({ seg, origIdx }) => {
                    const meta = getRoleMeta(seg.role, isUz);
                    const isActive = origIdx === activeSegIndex;
                    return (
                      <div
                        key={`${origIdx}-${seg.startSec}`}
                        className={`p-3 rounded-xl border transition-colors ${
                          isActive
                            ? meta.activeRing
                            : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1.5">
                          <button
                            type="button"
                            onClick={() => seekTo(seg.startSec, true)}
                            disabled={!detail.recordingUrl}
                            className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 text-[11px] font-mono tabular-nums cursor-pointer disabled:cursor-default transition-colors"
                            title={isUz ? 'Tinglash' : 'Перейти к этому моменту'}
                          >
                            [{formatMmSs(seg.startSec)}]
                          </button>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${meta.badge}`}>
                            {meta.label}
                          </span>
                        </div>
                        <p className="text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                          {renderHighlighted(seg.text, searchQuery)}
                        </p>
                      </div>
                    );
                  })
                ) : detail.rawText ? (
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                    {renderHighlighted(detail.rawText, searchQuery)}
                  </div>
                ) : (
                  <div className="py-12 text-center text-xs text-slate-400">
                    {searchQuery
                      ? (isUz ? 'Mos keladigan qism topilmadi' : 'Совпадений не найдено')
                      : (isUz ? 'Transkript matni hali mavjud emas' : 'Текст транскрипта отсутствует')}
                  </div>
                )}
              </div>

              {/* Admin-only Action Bar */}
              {isAdmin && (
                <div className="px-5 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                  <div className="text-xs min-w-0">
                    {actionMsg ? (
                      <span
                        className={
                          actionMsg.type === 'ok'
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-rose-600 dark:text-rose-400 font-medium'
                        }
                      >
                        {actionMsg.text}
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        {isUz ? 'Admin amallari' : 'Действия администратора'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={retranscribeMut.isPending}
                      onClick={() => retranscribeMut.mutate('gemini-3.8-flash')}
                      className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {retranscribeMut.isPending && retranscribeMut.variables === 'gemini-3.8-flash' ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Sparkles size={13} />
                      )}
                      <span>Перетранскрибировать (3.8-flash)</span>
                    </button>

                    <button
                      type="button"
                      disabled={retranscribeMut.isPending}
                      onClick={() => retranscribeMut.mutate('gemini-transcribe-1')}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {retranscribeMut.isPending && retranscribeMut.variables === 'gemini-transcribe-1' ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <RefreshCw size={13} />
                      )}
                      <span>Повторить (transcribe-1)</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
