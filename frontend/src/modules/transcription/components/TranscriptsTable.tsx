import {
  AlertCircle,
  CheckCircle2,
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
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function TranscriptStatusBadge({ status, lang }: { status: string; lang: string }) {
  const isUz = lang === 'uz';
  const map: Record<string, { cls: string; label: string; icon: React.ReactNode }> = {
    completed: {
      cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70',
      label: isUz ? 'Tayyor' : 'Готово',
      icon: <CheckCircle2 size={11} />,
    },
    processing: {
      cls: 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/70',
      label: isUz ? 'Ishlanmoqda' : 'В работе',
      icon: <Loader2 size={11} className="animate-spin" />,
    },
    pending: {
      cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/70',
      label: isUz ? 'Navbatda' : 'В очереди',
      icon: <Clock size={11} />,
    },
    failed: {
      cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/70',
      label: isUz ? 'Xatolik' : 'Ошибка',
      icon: <AlertCircle size={11} />,
    },
    skipped: {
      cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700',
      label: isUz ? "O'tkazildi" : 'Пропущен',
      icon: <SkipForward size={11} />,
    },
  };
  const spec = map[status] || map.skipped;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border whitespace-nowrap ${spec.cls}`}>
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
      <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400 text-xs">
        <Loader2 size={22} className="animate-spin text-indigo-600" />
        <span>{isUz ? 'Transkriptlar yuklanmoqda...' : 'Загрузка транскриптов...'}</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="py-14 px-6 flex flex-col items-center justify-center gap-2 text-center">
        <AlertCircle size={22} className="text-rose-500" />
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
      <div className="py-16 px-6 flex flex-col items-center justify-center gap-2 text-center text-slate-500 dark:text-slate-400">
        <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-1">
          <FileAudio size={20} className="text-slate-400" />
        </div>
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          {isUz ? 'Transkriptlar topilmadi' : 'Транскрипты не найдены'}
        </p>
        <p className="text-xs text-slate-400 dark:text-slate-500">
          {isUz ? 'Filtrlarni o‘zgartirib ko‘ring' : 'Попробуйте изменить поиск или фильтр статуса'}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <th className="py-2.5 px-4 whitespace-nowrap">{isUz ? 'Sana' : 'Дата'}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{isUz ? 'Menejer' : 'Менеджер'}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{isUz ? 'Telefon / Bitim' : 'Телефон / сделка'}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{isUz ? "Yo'nalish" : 'Тип'}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{isUz ? 'Davomiylik' : 'Длит.'}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{isUz ? 'Holat' : 'Статус'}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{isUz ? 'Til' : 'Язык'}</th>
            <th className="py-2.5 px-4 min-w-[220px]">{isUz ? 'Model / Fragment' : 'Модель / фрагмент'}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80 text-[13px]">
          {items.map((item) => {
            const isIncoming = item.callDirection === 'in';
            const secondaryInfo =
              item.status === 'failed'
                ? item.errorMessage
                : item.status === 'skipped'
                ? item.skipReason
                : item.previewText;

            return (
              <tr
                key={item.id}
                onClick={() => onSelect(item)}
                className="hover:bg-indigo-50/40 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group"
              >
                <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  {formatCallDate(item.callDate || item.createdAt, lang)}
                </td>
                <td className="py-3 px-3 whitespace-nowrap text-xs font-medium text-slate-900 dark:text-slate-100">
                  {item.managerName || '—'}
                </td>
                <td className="py-3 px-3 max-w-[210px]">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums truncate">
                    {item.phone || '—'}
                  </div>
                  {(item.leadName || item.leadId) && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.leadName || `#${item.leadId}`}
                    </div>
                  )}
                </td>
                <td className="py-3 px-3 whitespace-nowrap">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                      isIncoming
                        ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200/70 dark:border-sky-800/60'
                        : 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border-violet-200/70 dark:border-violet-800/60'
                    }`}
                  >
                    {isIncoming ? <PhoneIncoming size={11} /> : <PhoneOutgoing size={11} />}
                    <span>{isIncoming ? (isUz ? 'Kiruvchi' : 'Вх.') : (isUz ? 'Chiquvchi' : 'Исх.')}</span>
                  </span>
                </td>
                <td className="py-3 px-3 whitespace-nowrap text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                  {formatDuration(item.durationSeconds)}
                </td>
                <td className="py-3 px-3 whitespace-nowrap">
                  <TranscriptStatusBadge status={item.status} lang={lang} />
                </td>
                <td className="py-3 px-3 whitespace-nowrap">
                  {item.detectedLanguage ? (
                    <span className="inline-flex px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-medium uppercase">
                      {item.detectedLanguage}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
                <td className="py-3 px-4 max-w-[340px]">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    {item.providerModel && (
                      <span className="inline-flex px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono shrink-0">
                        {item.providerModel}
                      </span>
                    )}
                    {typeof item.segmentCount === 'number' && item.segmentCount > 0 && (
                      <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                        {item.segmentCount} {isUz ? 'seg.' : 'сегм.'}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate group-hover:text-slate-700 dark:group-hover:text-slate-200">
                    {secondaryInfo || '—'}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
