import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  Copy,
  Info,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../../../auth/AuthContext';
import { useLanguage } from '../../../i18n/LanguageContext';
import ModalPortal from '../../../shared/components/ModalPortal';
import {
  transcriptionApi,
  type MatchedSpeechTag,
  type TranscriptSegment,
} from '../api/transcriptionApi';
import TranscriptMetricsCards from './TranscriptMetricsCards';
import { formatCallDate, formatDuration, formatSkipReason } from './TranscriptsTable';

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

function toPctNum(val?: number | null): number | null {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  return Math.max(0, Math.min(100, Math.round(val <= 1 ? val * 100 : val)));
}

function getRoleLabel(role: string, isUz: boolean): string {
  const norm = (role || '').toLowerCase();
  if (norm === 'manager') return isUz ? 'Menejer' : 'Менеджер';
  if (norm === 'client') return isUz ? 'Mijoz' : 'Клиент';
  if (norm === 'ivr') return 'IVR';
  return role || (isUz ? 'Spiker' : 'Спикер');
}

interface PhraseHighlight {
  phrase: string;
  color: string;
  tagName: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlighted(text: string, needle: string, tagPhrases: PhraseHighlight[] = []) {
  const q = needle.trim();
  const validPhrases = tagPhrases.filter((p) => p.phrase.trim().length > 0);
  if (!q && validPhrases.length === 0) return text;

  const uniquePatterns: string[] = [];
  if (q) uniquePatterns.push(escapeRegExp(q));
  const sortedPhrases = [...validPhrases].sort((a, b) => b.phrase.length - a.phrase.length);
  for (const p of sortedPhrases) {
    const escaped = escapeRegExp(p.phrase.trim());
    if (!uniquePatterns.includes(escaped)) uniquePatterns.push(escaped);
  }
  if (uniquePatterns.length === 0) return text;

  const regex = new RegExp(`(${uniquePatterns.join('|')})`, 'gi');
  const qLower = q.toLowerCase();
  const parts = text.split(regex);

  return parts.map((part, idx) => {
    const partLower = part.toLowerCase();
    if (q && partLower === qLower) {
      return (
        <mark key={idx} className="bg-amber-200/80 dark:bg-amber-500/40 text-inherit rounded px-0.5">
          {part}
        </mark>
      );
    }
    const matchedTag = sortedPhrases.find((p) => p.phrase.trim().toLowerCase() === partLower);
    if (matchedTag) {
      const hex = matchedTag.color || '#6366f1';
      return (
        <mark
          key={idx}
          title={matchedTag.tagName}
          style={{
            backgroundColor: `${hex}22`,
            borderBottom: `1.5px solid ${hex}`,
          }}
          className="text-inherit rounded px-0.5"
        >
          {part}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [copied, setCopied] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selectedManagerSpeaker, setSelectedManagerSpeaker] = useState<string>('');

  const speed = SPEED_OPTIONS[speedIdx];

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
    setSpeedIdx(0);
    setShowSearch(false);
    setSearchQuery('');
    setShowInfo(false);
    setActionMsg(null);
  }, [transcriptId]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    if (showSearch) searchInputRef.current?.focus();
  }, [showSearch]);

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

  const reassignMut = useMutation({
    mutationFn: (managerSpeaker: string) =>
      transcriptionApi.reassignTranscriptRoles(accountId, transcriptId, managerSpeaker),
    onSuccess: (updated) => {
      qc.setQueryData(['transcript-detail', accountId, transcriptId], updated);
      qc.invalidateQueries({ queryKey: ['transcription-calls', accountId] });
      qc.invalidateQueries({ queryKey: ['qc-calls', accountId] });
      qc.invalidateQueries({ queryKey: ['qc-stats', accountId] });
      setActionMsg({
        type: 'ok',
        text: isUz ? 'Rollar yangilandi' : 'Роли переназначены',
      });
      setTimeout(() => setActionMsg(null), 3500);
    },
    onError: (err: any) => {
      setActionMsg({
        type: 'err',
        text: err?.message || (isUz ? 'Rollarni almashtirishda xatolik' : 'Ошибка смены ролей'),
      });
    },
  });

  const segments: TranscriptSegment[] = useMemo(() => detail?.segments || [], [detail?.segments]);

  const matchedTags: MatchedSpeechTag[] = useMemo(
    () => detail?.matchedTags || [],
    [detail?.matchedTags]
  );

  const tagHighlights: PhraseHighlight[] = useMemo(() => {
    const list: PhraseHighlight[] = [];
    for (const tag of matchedTags) {
      for (const phrase of tag.matchedPhrases || []) {
        if (phrase && phrase.trim()) {
          list.push({
            phrase: phrase.trim(),
            color: tag.color || '#6366f1',
            tagName: tag.name,
          });
        }
      }
    }
    return list;
  }, [matchedTags]);

  const speakerOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const seg of segments) {
      const raw = (seg.speakerRaw || '').trim();
      const normRole = (seg.role || '').toLowerCase();
      if (!raw || normRole === 'ivr') continue;
      if (!seen.has(raw)) {
        seen.set(raw, normRole);
      }
    }
    return Array.from(seen.entries()).map(([speakerRaw, roleName]) => ({
      speakerRaw,
      roleName,
    }));
  }, [segments]);

  useEffect(() => {
    const currentMgr = speakerOptions.find((o) => o.roleName === 'manager');
    if (currentMgr) {
      setSelectedManagerSpeaker(currentMgr.speakerRaw);
    } else if (speakerOptions.length > 0) {
      setSelectedManagerSpeaker(speakerOptions[0].speakerRaw);
    } else {
      setSelectedManagerSpeaker('');
    }
  }, [speakerOptions, transcriptId]);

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
          .map((s) => `${formatMmSs(s.startSec)} ${getRoleLabel(s.role, isUz)}: ${s.text}`)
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
  const metrics = detail?.speechMetrics;
  const mgrPct = toPctNum(metrics?.talkRatioManager);
  const cliPct = toPctNum(metrics?.talkRatioClient);
  const silencePct = toPctNum(metrics?.silenceRatio);
  const totalTalk = (mgrPct ?? 0) + (cliPct ?? 0);
  const mgrBar = totalTalk > 0 ? Math.round(((mgrPct ?? 0) / totalTalk) * 100) : 50;
  const cliBar = totalTalk > 0 ? 100 - mgrBar : 50;

  const subtitleParts = [
    detail?.managerName,
    detail?.callDate ? formatCallDate(detail.callDate, lang) : null,
    detail?.durationSeconds != null ? formatDuration(detail.durationSeconds) : null,
  ].filter(Boolean);

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-hidden"
        onClick={onClose}
      >
        <div
          className="w-full max-w-4xl h-[94vh] flex flex-col rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Clean Header */}
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate tabular-nums">
                {detail?.phone || detail?.leadName || (isUz ? "Qo'ng'iroq" : 'Звонок')}
              </h2>
              {subtitleParts.length > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                  {subtitleParts.join(' · ')}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowSearch((prev) => {
                    if (prev) setSearchQuery('');
                    return !prev;
                  });
                }}
                className={`h-8 w-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
                  showSearch
                    ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title={isUz ? 'Qidirish' : 'Поиск'}
                aria-label="Search"
              >
                <Search size={17} />
              </button>

              <button
                type="button"
                onClick={handleCopyAll}
                disabled={!detail || (!segments.length && !detail.rawText)}
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
                title={copied ? (isUz ? 'Nusxalandi' : 'Скопировано') : (isUz ? 'Nusxa olish' : 'Копировать')}
                aria-label="Copy transcript"
              >
                {copied ? <Check size={17} className="text-emerald-500" /> : <Copy size={17} />}
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowInfo((prev) => !prev)}
                  className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    showInfo
                      ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Info size={16} />
                  <span className="hidden sm:inline">{isUz ? "Ma'lumot" : 'Инфо'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer ml-1"
                aria-label="Close"
              >
                <X size={19} />
              </button>
            </div>
          </div>

          {/* Toggleable Search Bar */}
          {showSearch && (
            <div className="px-5 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3 shrink-0">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isUz ? 'Matn ichidan qidirish...' : 'Поиск по тексту разговора...'}
                  className="ui-control w-full h-9 pl-9 pr-8 text-sm focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              {searchQuery && segments.length > 0 && (
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {filteredSegments.length} / {segments.length}
                </span>
              )}
            </div>
          )}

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
              {/* Slim Audio Player Bar */}
              <div className="px-5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 shrink-0">
                {detail.recordingUrl ? (
                  <div className="flex items-center gap-2.5 sm:gap-3">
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
                      className="h-8 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer shrink-0 tabular-nums"
                      title="-5s"
                    >
                      −5с
                    </button>
                    <button
                      type="button"
                      onClick={() => seekTo(currentTime + 5)}
                      className="h-8 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer shrink-0 tabular-nums"
                      title="+5s"
                    >
                      +5с
                    </button>

                    <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300 w-10 text-right shrink-0">
                      {formatMmSs(currentTime)}
                    </span>

                    <input
                      type="range"
                      min={0}
                      max={totalDur || 1}
                      step={0.1}
                      value={Math.min(currentTime, totalDur || 1)}
                      onChange={(e) => seekTo(Number(e.target.value))}
                      className="flex-1 min-w-[80px] accent-indigo-600 cursor-pointer"
                    />

                    <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400 w-10 shrink-0">
                      {formatMmSs(totalDur)}
                    </span>

                    <button
                      type="button"
                      onClick={() => setSpeedIdx((i) => (i + 1) % SPEED_OPTIONS.length)}
                      className="h-8 min-w-[46px] px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0 tabular-nums"
                      title={isUz ? 'Tezlik' : 'Скорость воспроизведения'}
                    >
                      {speed}×
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-1">
                    <VolumeX size={16} />
                    <span>{isUz ? 'Audio yozuv mavjud emas' : 'Аудиозапись недоступна'}</span>
                  </div>
                )}
              </div>

              {/* Quiet Inline Stats Strip */}
              {(metrics || matchedTags.length > 0) && (
                <div className="px-5 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                  {metrics && (
                    <>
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
                      {metrics.pauseCount != null && (
                        <span>
                          {isUz ? 'Pauzalar' : 'Паузы'}: {metrics.pauseCount}
                        </span>
                      )}
                      {(metrics.overlapCount ?? 0) > 0 && (
                        <span className="text-amber-700 dark:text-amber-400">
                          {isUz ? "Bo'lishlar" : 'Перебивания'}: {metrics.overlapCount}
                        </span>
                      )}
                    </>
                  )}
                  {matchedTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {matchedTags.map((tag) => (
                        <button
                          key={tag.tagId}
                          type="button"
                          onClick={() => {
                            if (tag.firstHitSec != null && detail.recordingUrl) {
                              seekTo(tag.firstHitSec, true);
                            }
                          }}
                          title={
                            tag.matchedPhrases?.length
                              ? `${tag.name}: ${tag.matchedPhrases.join(', ')}`
                              : tag.name
                          }
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium border border-slate-200/80 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 ${
                            tag.firstHitSec != null && detail.recordingUrl
                              ? 'cursor-pointer hover:border-slate-300 dark:hover:border-slate-600'
                              : 'cursor-default'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: tag.color || '#6366f1' }}
                          />
                          <span>{tag.name}</span>
                          {tag.hitCount > 1 && (
                            <span className="text-slate-400 tabular-nums">×{tag.hitCount}</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Collapsible Admin-Only Info Drawer */}
              {isAdmin && showInfo && (
                <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/95 space-y-3.5 shrink-0">
                  {metrics && <TranscriptMetricsCards metrics={metrics} isUz={isUz} />}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {detail.providerModel && (
                      <span>
                        <span className="text-slate-400">{isUz ? 'Model:' : 'Модель:'}</span>{' '}
                        <span className="font-mono">{detail.providerModel}</span>
                      </span>
                    )}
                    {detail.detectedLanguage && (
                      <span>
                        <span className="text-slate-400">{isUz ? 'Til:' : 'Язык:'}</span>{' '}
                        <span className="uppercase font-medium">{detail.detectedLanguage}</span>
                      </span>
                    )}
                    {detail.mode && (
                      <span>
                        <span className="text-slate-400">{isUz ? 'Rejim:' : 'Режим:'}</span>{' '}
                        {detail.mode}
                      </span>
                    )}
                    {detail.speakerMap && Object.keys(detail.speakerMap).length > 0 && (
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {Object.entries(detail.speakerMap)
                          .map(([k, v]) => `${k}→${v}`)
                          .join(', ')}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={retranscribeMut.isPending}
                        onClick={() => retranscribeMut.mutate('gemini-3.8-flash')}
                        className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                        className="h-8 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {retranscribeMut.isPending && retranscribeMut.variables === 'gemini-transcribe-1' ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <RefreshCw size={13} />
                        )}
                        <span>Повторить (transcribe-1)</span>
                      </button>

                      {speakerOptions.length > 0 && (
                        <div className="flex items-center gap-1.5 pl-1 border-l border-slate-200 dark:border-slate-700/80">
                          <select
                            value={selectedManagerSpeaker}
                            onChange={(e) => setSelectedManagerSpeaker(e.target.value)}
                            aria-label={isUz ? 'Menejer spikeri' : 'Спикер-менеджер'}
                            className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                          >
                            {speakerOptions.map((opt) => (
                              <option key={opt.speakerRaw} value={opt.speakerRaw}>
                                {opt.speakerRaw} ({getRoleLabel(opt.roleName, isUz)})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={reassignMut.isPending || !selectedManagerSpeaker}
                            onClick={() => reassignMut.mutate(selectedManagerSpeaker)}
                            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            title={
                              isUz
                                ? "Tanlangan spikerni menejer qilib belgilash"
                                : 'Назначить выбранного спикера менеджером'
                            }
                          >
                            {reassignMut.isPending ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <ArrowLeftRight size={13} />
                            )}
                            <span>{isUz ? 'Menejer' : 'Назначить менеджером'}</span>
                          </button>
                          {speakerOptions.length === 2 && (
                            <button
                              type="button"
                              disabled={reassignMut.isPending}
                              onClick={() => {
                                const other = speakerOptions.find((o) => o.roleName !== 'manager');
                                const target = other?.speakerRaw || speakerOptions[0].speakerRaw;
                                setSelectedManagerSpeaker(target);
                                reassignMut.mutate(target);
                              }}
                              className="h-8 px-2.5 rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <ArrowLeftRight size={12} />
                              <span>{isUz ? 'Almashtirish' : 'Поменять роли'}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {actionMsg && (
                      <span
                        className={`text-xs font-medium ${
                          actionMsg.type === 'ok'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {actionMsg.text}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Full-height Chat Transcript */}
              <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 py-5 space-y-3 bg-slate-50/50 dark:bg-slate-950/35">
                {detail.errorMessage && (
                  <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle size={16} className="shrink-0 mt-0.5" />
                    <span>{detail.errorMessage}</span>
                  </div>
                )}

                {detail.skipReason && !detail.errorMessage && (
                  <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-600 dark:text-slate-300">
                    {formatSkipReason(detail.skipReason, lang)}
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
                            className={`max-w-[85%] px-3.5 py-1.5 rounded-full text-xs text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-slate-800/60 inline-flex items-baseline gap-2 transition-all ${
                              isActive ? 'ring-2 ring-slate-400/50' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => seekTo(seg.startSec, true)}
                              disabled={!detail.recordingUrl}
                              className="tabular-nums text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer disabled:cursor-default shrink-0"
                            >
                              {formatMmSs(seg.startSec)}
                            </button>
                            <span className="whitespace-pre-wrap leading-relaxed">
                              {renderHighlighted(seg.text, searchQuery, tagHighlights)}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    if (normRole === 'manager') {
                      return (
                        <div key={`${origIdx}-${seg.startSec}`} ref={setRef} className="flex justify-end">
                          <div
                            className={`max-w-[80%] rounded-2xl rounded-tr-sm bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/60 px-4 py-2.5 transition-all ${
                              isActive ? 'ring-2 ring-indigo-500/50' : ''
                            }`}
                          >
                            <div className="flex items-center justify-end gap-2.5 mb-1">
                              <button
                                type="button"
                                onClick={() => seekTo(seg.startSec, true)}
                                disabled={!detail.recordingUrl}
                                className="text-xs text-indigo-600/80 dark:text-indigo-300/80 hover:text-indigo-800 dark:hover:text-indigo-100 tabular-nums cursor-pointer disabled:cursor-default"
                              >
                                {formatMmSs(seg.startSec)}
                              </button>
                              <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                                {label}
                              </span>
                            </div>
                            <p className="text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                              {renderHighlighted(seg.text, searchQuery, tagHighlights)}
                            </p>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={`${origIdx}-${seg.startSec}`} ref={setRef} className="flex justify-start">
                        <div
                          className={`max-w-[80%] rounded-2xl rounded-tl-sm bg-white dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 px-4 py-2.5 shadow-2xs transition-all ${
                            isActive ? 'ring-2 ring-emerald-500/50' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 mb-1">
                            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              {label}
                            </span>
                            <button
                              type="button"
                              onClick={() => seekTo(seg.startSec, true)}
                              disabled={!detail.recordingUrl}
                              className="text-xs text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 tabular-nums cursor-pointer disabled:cursor-default"
                            >
                              {formatMmSs(seg.startSec)}
                            </button>
                          </div>
                          <p className="text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                            {renderHighlighted(seg.text, searchQuery, tagHighlights)}
                          </p>
                        </div>
                      </div>
                    );
                  })
                ) : detail.rawText ? (
                  <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                    {renderHighlighted(detail.rawText, searchQuery, tagHighlights)}
                  </div>
                ) : (
                  <div className="py-16 text-center text-sm text-slate-400">
                    {searchQuery
                      ? isUz ? 'Mos keladigan qism topilmadi' : 'Совпадений не найдено'
                      : isUz ? 'Transkript matni hali mavjud emas' : 'Текст транскрипта отсутствует'}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
