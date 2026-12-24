import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileAudio,
  Loader2,
  PhoneIncoming,
  PhoneOutgoing,
  SkipForward,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import type { TranscriptListItem } from '../api/transcriptionApi';

interface TranscriptsTableProps {
  items: TranscriptListItem[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onSelect: (item: TranscriptListItem) => void;
}

export function formatDuration(seconds?: number | null): string {
  const safe = Math.max(0, Math.round(seconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatCallDate(iso?: string | null, lang: string = 'ru'): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function formatSkipReason(reason?: string | null, lang: string = 'ru'): string | null {
  if (!reason) return null;
  const trimmed = reason.trim();
  const isUz = lang === 'uz';

  if (trimmed === 'Missing recording URL') {
    return isUz ? "Qo'ng'iroq yozuvi havolasi yo'q" : 'Нет ссылки на запись звонка';
  }
  if (trimmed === 'empty_audio_transcript') {
    return isUz ? 'Yozuvda nutq aniqlanmadi' : 'В записи не распознана речь';
  }

  const m = trimmed.match(/^Audio duration\s+([\d.]+)s\s+outside\s+\[([\d.]+)s,\s*([\d.]+)s\]$/i);
  if (m) {
    const durStr = m[1];
    const minStr = m[2];
    const maxStr = m[3];
    const dur = parseFloat(durStr);
    const min = parseFloat(minStr);
    const max = parseFloat(maxStr);
    if (dur < min) {
      return isUz
        ? `Juda qisqa yozuv: ${durStr} soniya (kamida ${minStr} soniya)`
        : `Слишком короткая запись: ${durStr} сек (нужно от ${minStr} сек)`;
    }
    if (dur > max) {
      return isUz
        ? `Juda uzun yozuv: ${durStr} soniya (maksimum ${maxStr} soniya)`
        : `Слишком длинная запись: ${durStr} сек (максимум ${maxStr} сек)`;
    }
    return isUz
      ? `Yozuv davomiyligi ${durStr} soniya limitdan tashqarida (${minStr}–${maxStr} soniya)`
      : `Длительность записи ${durStr} сек вне лимита (${minStr}–${maxStr} сек)`;
  }

  return reason;
}

function toPct(val?: number | null): number | null {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  return Math.max(0, Math.min(100, Math.round(val <= 1 ? val * 100 : val)));
}

export function TranscriptStatusBadge({ status, lang }: { status: string; lang: string }) {
  const isUz = lang === 'uz';
  const map: Record<string, { cls: string; label: string; icon: React.ReactNode }> = {
    completed: {
      cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-800/60',
      label: isUz ? 'Tayyor' : 'Готово',
      icon: <CheckCircle2 size={12} className="shrink-0" />,
    },
    processing: {
      cls: 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200/70 dark:border-indigo-800/60',
      label: isUz ? 'Ishlanmoqda' : 'В работе',
      icon: <Loader2 size={12} className="animate-spin shrink-0" />,
    },
    pending: {
      cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-800/60',
      label: isUz ? 'Navbatda' : 'В очереди',
      icon: <Clock size={12} className="shrink-0" />,
    },
    failed: {
      cls: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200/70 dark:border-rose-800/60',
      label: isUz ? 'Xatolik' : 'Ошибка',
      icon: <AlertCircle size={12} className="shrink-0" />,
    },
    skipped: {
      cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-slate-700/70',
      label: isUz ? "O'tkazildi" : 'Пропущен',
      icon: <SkipForward size={12} className="shrink-0" />,
    },
  };
  const spec = map[status] || map.skipped;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border whitespace-nowrap ${spec.cls}`}>
      {spec.icon}
      <span>{spec.label}</span>
    </span>
  );
}

export default function TranscriptsTable({
  items,
  isLoading,
  isError,
  errorMessage,
  onSelect,
}: TranscriptsTableProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  if (isLoading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 size={24} className="animate-spin text-indigo-600" />
        <span className="text-[13px]">{isUz ? 'Transkriptlar yuklanmoqda...' : 'Загрузка транскриптов...'}</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="py-14 px-6 flex flex-col items-center justify-center gap-2 text-center">
        <AlertCircle size={24} className="text-rose-500" />
        <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
          {isUz ? "Ma'lumotlarni yuklashda xatolik" : 'Не удалось загрузить список транскриптов'}
        </p>
        {errorMessage && (
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">{errorMessage}</p>
        )}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="p-14 text-center text-slate-400 space-y-2">
        <FileAudio size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-200 text-sm">
          {isUz ? 'Transkriptlar topilmadi' : 'Транскрипты не найдены'}
        </h3>
        <p className="text-[13px] max-w-md mx-auto">
          {isUz
            ? 'Qidiruv yoki holat filtrini o‘zgartirib ko‘ring.'
            : 'Попробуйте изменить поисковый запрос или фильтр статуса.'}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800">
            <th className="px-4 py-3 font-medium whitespace-nowrap">{isUz ? 'Holat' : 'Статус'}</th>
            <th className="px-4 py-3 font-medium whitespace-nowrap">{isUz ? "Qo'ng'iroq" : 'Звонок'}</th>
            <th className="px-4 py-3 font-medium whitespace-nowrap">{isUz ? 'Bitim va menejer' : 'Сделка и менеджер'}</th>
            <th className="px-4 py-3 font-medium min-w-[220px]">{isUz ? 'Fragment' : 'Фрагмент / баланс речи'}</th>
            <th className="px-4 py-3 font-medium text-right whitespace-nowrap">{isUz ? 'Dlit.' : 'Длит.'}</th>
            <th className="px-4 py-3 font-medium text-right whitespace-nowrap">{isUz ? 'Sana' : 'Дата'}</th>
            <th className="w-10 px-3 py-3" aria-hidden="true" />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const isIncoming = item.callDirection === 'in';
            const snippet =
              item.status === 'failed'
                ? item.errorMessage
                : item.status === 'skipped'
                ? formatSkipReason(item.skipReason, lang)
                : item.previewText;
            const mgrPct = toPct(item.speechMetrics?.talkRatioManager);
            const cliPct = toPct(item.speechMetrics?.talkRatioClient);

            return (
              <tr
                key={item.id}
                onClick={() => onSelect(item)}
                className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
              >
                {/* 1. Status */}
                <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                  <TranscriptStatusBadge status={item.status} lang={lang} />
                </td>

                {/* 2. Call (Direction + Phone) */}
                <td className="px-4 py-3.5 align-middle">
                  <div className="flex items-center gap-3 min-w-[180px]">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isIncoming
                          ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                      title={isIncoming ? (isUz ? 'Kiruvchi' : 'Входящий') : (isUz ? 'Chiquvchi' : 'Исходящий')}
                    >
                      {isIncoming ? <PhoneIncoming size={15} /> : <PhoneOutgoing size={15} />}
                    </div>
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 tabular-nums truncate">
                      {item.phone || (isUz ? 'Noma’lum' : 'Неизвестно')}
                    </span>
                  </div>
                </td>

                {/* 3. Deal & Manager */}
                <td className="px-4 py-3.5 align-middle">
                  <div className="min-w-[160px] max-w-[260px]">
                    <div className="text-[13px] font-medium text-slate-800 dark:text-slate-200 truncate">
                      {item.leadName || '—'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {item.managerName || '—'}
                    </div>
                  </div>
                </td>

                {/* 4. Snippet / Talk Ratio */}
                <td className="px-4 py-3.5 align-middle max-w-[380px]">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] text-slate-600 dark:text-slate-300 truncate min-w-0">
                        {snippet || '—'}
                      </span>
                      {mgrPct != null && (
                        <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {isUz ? 'M' : 'М'} {mgrPct}% · {isUz ? 'C' : 'К'} {cliPct ?? 0}%
                        </span>
                      )}
                    </div>
                    {item.matchedTags && item.matchedTags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {item.matchedTags.slice(0, 3).map((tag) => (
                          <span
                            key={tag.tagId}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 max-w-[140px]"
                            title={
                              tag.matchedPhrases?.length
                                ? `${tag.name}: ${tag.matchedPhrases.join(', ')}`
                                : tag.name
                            }
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: tag.color || '#6366f1' }}
                            />
                            <span className="truncate">{tag.name}</span>
                          </span>
                        ))}
                        {item.matchedTags.length > 3 && (
                          <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                            +{item.matchedTags.length - 3}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </td>

                {/* 5. Duration */}
                <td className="px-4 py-3.5 align-middle text-right text-[13px] font-medium text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                  {formatDuration(item.durationSeconds)}
                </td>

                {/* 6. Date */}
                <td className="px-4 py-3.5 align-middle text-right text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {formatCallDate(item.callDate || item.createdAt, lang)}
                </td>

                {/* 7. Chevron */}
                <td className="px-3 py-3.5 align-middle text-right">
                  <ChevronRight
                    size={16}
                    className="text-slate-300 dark:text-slate-600 group-hover:text-indigo-500 group-hover:translate-x-0.5 transition-all inline-block"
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
