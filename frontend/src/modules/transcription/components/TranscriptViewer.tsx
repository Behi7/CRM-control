import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Headphones,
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
import { transcriptionApi, type TranscriptSegment } from '../api/transcriptionApi';
import TranscriptMetricsCards from './TranscriptMetricsCards';
import { formatCallDate, formatDuration, TranscriptStatusBadge } from './TranscriptsTable';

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

function getRoleLabel(role: string, isUz: boolean): string {
  const norm = (role || '').toLowerCase();
  if (norm === 'manager') return isUz ? 'Menejer' : 'Менеджер';
  if (norm === 'client') return isUz ? 'Mijoz' : 'Клиент';
  if (norm === 'ivr') return 'IVR';
  return role || (isUz ? 'Spiker' : 'Спикер');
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
  const segRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [mobileMetricsOpen, setMobileMetricsOpen] = useState(false);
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
    segRefs.current.clear();
    setIsPlaying(false);
    setCurrentTime(0);
    setAudioDuration(0);
    setSpeed(1);
    setSearchQuery('');
    setMobileMetricsOpen(false);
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
        text: isUz ? 'Qayta transkripsiya yakunlandi' : 'Транскрипт обновлён',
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
    return segments.findIndex((s) => currentTime >= s.startSec && currentTime < s.endSec + 0.15);
  }, [segments, currentTime]);

  useEffect(() => {
    if (!isPlaying || activeSegIndex < 0) return;
    const node = segRefs.current.get(activeSegIndex);
    if (node) node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [isPlaying, activeSegIndex]);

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
          .map((s) => `[${formatMmSs(s.startSec)}] ${getRoleLabel(s.role, isUz)}: ${s.text}`)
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
        className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-3 overflow-hidden"
        onClick={onClose}
      >
        <div
          className="w-full max-w-[1400px] h-[94vh] flex flex-col lg:flex-row rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* LEFT SIDEBAR: Metadata + Audio + Metrics + Admin Actions */}
          <aside className="w-full lg:w-[330px] xl:w-[360px] shrink-0 lg:border-r border-b lg:border-b-0 border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/95 flex flex-col lg:h-full lg:overflow-y-auto p-3.5 sm:p-4 gap-3">
            {/* Call Metadata */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span className="font-semibold text-[15px] text-slate-900 dark:text-slate-100 tabular-nums">
                    {detail?.phone || (isUz ? "Qo'ng'iroq" : 'Звонок')}
                  </span>
                  {detail && <TranscriptStatusBadge status={detail.status} lang={lang} />}
                </div>
                {detail && (
                  <div className="flex items-center flex-wrap gap-1.5">
                    {detail.callDirection && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-200/60 dark:bg-slate-800 text-[10px] font-medium text-slate-700 dark:text-slate-300">
                        {detail.callDirection === 'in' ? <PhoneIncoming size={10} /> : <PhoneOutgoing size={10} />}
                        {detail.callDirection === 'in'
                          ? isUz ? 'Kiruvchi' : 'Входящий'
                          : isUz ? 'Chiquvchi' : 'Исходящий'}
                      </span>
                    )}
                    {detail.detectedLanguage && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-[10px] font-semibold uppercase text-slate-700 dark:text-slate-200">
                        {detail.detectedLanguage}
                      </span>
                    )}
                    {detail.providerModel && (
                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono">
                        {detail.providerModel}
                      </span>
                    )}
                  </div>
                )}
                {detail && (
                  <div className="flex flex-col gap-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {detail.managerName && (
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <User size={11} className="shrink-0" />
                        <span className="truncate">{detail.managerName}</span>
                      </span>
                    )}
                    <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 tabular-nums">
                      {detail.callDate && (
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} className="shrink-0" />
                          {formatCallDate(detail.callDate, lang)}
                        </span>
                      )}
                      {detail.durationSeconds != null && (
                        <span>{formatDuration(detail.durationSeconds)}</span>
                      )}
                    </div>
                    {detail.leadName && (
                      <span className="text-slate-600 dark:text-slate-300 truncate" title={detail.leadName}>
                        {detail.leadName}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {/* Audio Player Card */}
            {detail && (
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 space-y-2.5 shadow-xs">
                {detail.recordingUrl ? (
                  <>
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

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={togglePlay}
                        className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer shadow-xs"
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                      >
                        {isPlaying ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
                      </button>

                      <div className="flex-1 min-w-0 space-y-0.5">
                        <input
                          type="range"
                          min={0}
                          max={totalDur || 1}
                          step={0.1}
                          value={Math.min(currentTime, totalDur || 1)}
                          onChange={(e) => seekTo(Number(e.target.value))}
                          className="w-full accent-indigo-600 cursor-pointer block"
                        />
                        <div className="flex items-center justify-between text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                          <span>{formatMmSs(currentTime)}</span>
                          <span>{formatMmSs(totalDur)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => seekTo(currentTime - 5)}
                          className="h-7 px-2 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-0.5 cursor-pointer"
                          title="-5s"
                        >
                          <RotateCcw size={12} />
                          <span>5с</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => seekTo(currentTime + 5)}
                          className="h-7 px-2 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-0.5 cursor-pointer"
                          title="+5s"
                        >
                          <span>5с</span>
                          <RotateCw size={12} />
                        </button>
                      </div>

                      <div className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
                        {SPEED_OPTIONS.map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => setSpeed(sp)}
                            className={`h-6 px-1.5 rounded text-[10px] font-medium tabular-nums cursor-pointer transition-colors ${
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
                  </>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-1">
                    <VolumeX size={15} />
                    <span>{isUz ? 'Audio yozuv mavjud emas' : 'Аудиозапись недоступна'}</span>
                  </div>
                )}
              </div>
            )}

            {/* Metrics Cards (collapsed toggle on mobile < lg, always open on desktop) */}
            {detail?.speechMetrics && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setMobileMetricsOpen((v) => !v)}
                  className="lg:hidden w-full h-8 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-between cursor-pointer"
                >
                  <span>
                    {mobileMetricsOpen
                      ? isUz ? 'Metrikalarni yashirish' : 'Скрыть метрики'
                      : isUz ? 'Metrikalarni ko‘rsatish' : 'Показать метрики'}
                  </span>
                  {mobileMetricsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                <div className={mobileMetricsOpen ? 'block' : 'hidden lg:block'}>
                  <TranscriptMetricsCards metrics={detail.speechMetrics} isUz={isUz} layout="sidebar" />
                </div>
              </div>
            )}

            {/* Admin Actions pinned to bottom on desktop */}
            {isAdmin && detail && (
              <div className="hidden lg:flex lg:mt-auto flex-col gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800">
                {actionMsg && (
                  <span
                    className={`text-[11px] font-medium ${
                      actionMsg.type === 'ok'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {actionMsg.text}
                  </span>
                )}
                <button
                  type="button"
                  disabled={retranscribeMut.isPending}
                  onClick={() => retranscribeMut.mutate('gemini-3.8-flash')}
                  className="w-full h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                  className="w-full h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {retranscribeMut.isPending && retranscribeMut.variables === 'gemini-transcribe-1' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <RefreshCw size={13} />
                  )}
                  <span>Повторить (transcribe-1)</span>
                </button>
              </div>
            )}
          </aside>

          {/* RIGHT CHAT PANE: slim single-line top bar + ~90% height scrollable transcript */}
          <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-slate-50/40 dark:bg-slate-950/30">
            {/* Slim single-line top bar */}
            <div className="px-4 py-2 min-h-[52px] border-b border-slate-200/80 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>← {isUz ? 'Mijoz' : 'Клиент'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span>{isUz ? 'Menejer' : 'Менеджер'} →</span>
                  <span className="w-2 h-2 rounded-full bg-indigo-500" />
                </span>
              </div>

              <div className="relative flex-1 max-w-md min-w-[140px]">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isUz ? 'Matn ichidan qidirish...' : 'Поиск по тексту...'}
                  className="ui-control w-full h-8 pl-8 pr-7 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              {searchQuery && segments.length > 0 && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {filteredSegments.length} / {segments.length}
                </span>
              )}

              <button
                type="button"
                onClick={handleCopyAll}
                disabled={!detail || (!segments.length && !detail.rawText)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ml-auto shrink-0"
              >
                {copied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                <span className="hidden sm:inline">
                  {copied
                    ? isUz ? 'Nusxalandi' : 'Скопировано'
                    : isUz ? 'Nusxa olish' : 'Копировать'}
                </span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {/* Transcript Body */}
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
              <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-2.5">
                {detail.errorMessage && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <span>{detail.errorMessage}</span>
                  </div>
                )}

                {detail.skipReason && !detail.errorMessage && (
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                    {detail.skipReason}
                  </div>
                )}

                {filteredSegments.length > 0 ? (
                  filteredSegments.map(({ seg, origIdx }) => {
                    const normRole = (seg.role || '').toLowerCase();
                    const isActive = origIdx === activeSegIndex;
                    const label = getRoleLabel(seg.role, isUz);
                    const setRef = (el: HTMLDivElement | null) => {
                      if (el) segRefs.current.set(origIdx, el);
                      else segRefs.current.delete(origIdx);
                    };

                    if (normRole === 'ivr') {
                      return (
                        <div key={`${origIdx}-${seg.startSec}`} ref={setRef} className="flex justify-center py-0.5">
                          <div
                            className={`max-w-[85%] px-3 py-1 rounded-full border text-xs inline-flex items-center gap-2 transition-all bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 ${
                              isActive ? 'ring-2 ring-amber-400/70 shadow-xs' : ''
                            }`}
                          >
                            <Bot size={12} className="text-amber-600 dark:text-amber-400 shrink-0" />
                            <button
                              type="button"
                              onClick={() => seekTo(seg.startSec, true)}
                              disabled={!detail.recordingUrl}
                              className="font-mono text-[10px] text-amber-700 dark:text-amber-300 hover:underline cursor-pointer disabled:cursor-default tabular-nums shrink-0"
                            >
                              [{formatMmSs(seg.startSec)}]
                            </button>
                            <span className="whitespace-pre-wrap leading-snug">
                              {renderHighlighted(seg.text, searchQuery)}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    if (normRole === 'manager') {
                      return (
                        <div key={`${origIdx}-${seg.startSec}`} ref={setRef} className="flex justify-end items-end gap-2">
                          <div
                            className={`max-w-[78%] px-3.5 py-2 rounded-2xl rounded-tr-sm border transition-all bg-indigo-50/90 dark:bg-indigo-950/45 border-indigo-200/70 dark:border-indigo-800/60 shadow-xs ${
                              isActive ? 'ring-2 ring-indigo-500/60' : ''
                            }`}
                          >
                            <div className="flex items-center justify-end gap-2 mb-0.5">
                              <button
                                type="button"
                                onClick={() => seekTo(seg.startSec, true)}
                                disabled={!detail.recordingUrl}
                                className="px-1 py-0.5 rounded bg-indigo-100/80 dark:bg-indigo-900/60 hover:bg-indigo-200 dark:hover:bg-indigo-800 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono tabular-nums cursor-pointer disabled:cursor-default transition-colors"
                              >
                                [{formatMmSs(seg.startSec)}]
                              </button>
                              <span className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                                {label}
                              </span>
                            </div>
                            <p className="text-[13px] leading-snug text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                              {renderHighlighted(seg.text, searchQuery)}
                            </p>
                          </div>
                          <div className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0 border border-indigo-200/70 dark:border-indigo-800/60">
                            <Headphones size={12} />
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={`${origIdx}-${seg.startSec}`} ref={setRef} className="flex justify-start items-end gap-2">
                        <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-200/70 dark:border-emerald-800/60">
                          <User size={12} />
                        </div>
                        <div
                          className={`max-w-[78%] px-3.5 py-2 rounded-2xl rounded-tl-sm border transition-all bg-white dark:bg-slate-800/90 border-slate-200/80 dark:border-slate-700/80 shadow-xs ${
                            isActive ? 'ring-2 ring-emerald-500/60' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                              {label}
                            </span>
                            <button
                              type="button"
                              onClick={() => seekTo(seg.startSec, true)}
                              disabled={!detail.recordingUrl}
                              className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-700/80 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 text-[10px] font-mono tabular-nums cursor-pointer disabled:cursor-default transition-colors"
                            >
                              [{formatMmSs(seg.startSec)}]
                            </button>
                          </div>
                          <p className="text-[13px] leading-snug text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                            {renderHighlighted(seg.text, searchQuery)}
                          </p>
                        </div>
                      </div>
                    );
                  })
                ) : detail.rawText ? (
                  <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                    {renderHighlighted(detail.rawText, searchQuery)}
                  </div>
                ) : (
                  <div className="py-16 text-center text-xs text-slate-400">
                    {searchQuery
                      ? isUz ? 'Mos keladigan qism topilmadi' : 'Совпадений не найдено'
                      : isUz ? 'Transkript matni hali mavjud emas' : 'Текст транскрипта отсутствует'}
                  </div>
                )}
              </div>
            )}

            {/* Mobile Admin Actions Footer */}
            {isAdmin && detail && (
              <div className="lg:hidden px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={retranscribeMut.isPending}
                  onClick={() => retranscribeMut.mutate('gemini-3.8-flash')}
                  className="flex-1 h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles size={12} />
                  <span>3.8-flash</span>
                </button>
                <button
                  type="button"
                  disabled={retranscribeMut.isPending}
                  onClick={() => retranscribeMut.mutate('gemini-transcribe-1')}
                  className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={12} />
                  <span>transcribe-1</span>
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </ModalPortal>
  );
}
