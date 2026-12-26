import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { formatDateTime } from '@/shared/components/semantic_tree/types';

interface QcTreeStatusCardProps {
  isUz: boolean;
  isLoading: boolean;
  isError: boolean;
  totalClassifiedCount: number;
  unclassifiedCount: number;
  effectiveLastRunAt: string | null;
  hasAnyKey: boolean;
  isBusy: boolean;
  isPending: boolean;
  activeMode: 'incremental' | 'rebuild' | null;
  isDirty: boolean;
  partialError: string | null;
  buildError: string | null;
  buildSuccess: {
    mode: 'incremental' | 'rebuild';
    newlyClassified: number;
    date: string;
  } | null;
  onBuildIncremental: () => void;
  onRebuild: () => void;
}

export default function QcTreeStatusCard({
  isUz,
  isLoading,
  isError,
  totalClassifiedCount,
  unclassifiedCount,
  effectiveLastRunAt,
  hasAnyKey,
  isBusy,
  isPending,
  activeMode,
  isDirty,
  partialError,
  buildError,
  buildSuccess,
  onBuildIncremental,
  onRebuild,
}: QcTreeStatusCardProps) {
  return (
    <div className="ui-card p-4 space-y-3">
      {isLoading ? (
        <div className="flex items-center gap-1.5 text-xs text-slate-400 py-1">
          <Loader2 size={13} className="animate-spin" />
          <span>{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
        </div>
      ) : isError ? (
        <div className="text-xs text-rose-600 dark:text-rose-400 py-1">
          {isUz ? "Holatni yuklab bo'lmadi" : 'Не удалось загрузить статус разметки'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <Layers size={12} className="text-slate-400" />
              <span>{isUz ? 'Belgilangan' : 'Размечено'}</span>
            </div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {totalClassifiedCount}
            </div>
          </div>

          <div
            className={`px-3 py-2 rounded-lg border ${
              unclassifiedCount > 0
                ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60'
                : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <div
              className={`flex items-center gap-1.5 text-[11px] ${
                unclassifiedCount > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Sparkles
                size={12}
                className={
                  unclassifiedCount > 0
                    ? 'text-amber-500 dark:text-amber-400'
                    : 'text-slate-400'
                }
              />
              <span>{isUz ? 'Navbatdagi yangilar' : 'Новых в очереди'}</span>
            </div>
            <div
              className={`text-sm font-semibold tabular-nums mt-0.5 ${
                unclassifiedCount > 0
                  ? 'text-amber-800 dark:text-amber-200'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {unclassifiedCount}
            </div>
          </div>

          <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <Clock size={12} className="text-slate-400" />
              <span>{isUz ? 'Oxirgi ishga tushirish' : 'Последний запуск'}</span>
            </div>
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 tabular-nums mt-1 truncate">
              {effectiveLastRunAt
                ? formatDateTime(effectiveLastRunAt, isUz)
                : isUz
                  ? 'hali ishga tushirilmagan'
                  : 'ещё не запускалось'}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={isBusy || !hasAnyKey || unclassifiedCount === 0}
          onClick={onBuildIncremental}
          className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {isPending && activeMode === 'incremental' ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Sparkles size={13} />
          )}
          <span>
            {isPending && activeMode === 'incremental'
              ? isUz ? 'Belgilanyapti...' : 'Разметка...'
              : isUz ? 'Yangilarini belgilash' : 'Доразметить новые'}
          </span>
        </button>

        <button
          type="button"
          disabled={isBusy || !hasAnyKey || totalClassifiedCount + unclassifiedCount === 0}
          onClick={onRebuild}
          className="h-8 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {isPending && activeMode === 'rebuild' ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <RefreshCw size={13} />
          )}
          <span>
            {isPending && activeMode === 'rebuild'
              ? isUz ? 'Yig‘ilmoqda...' : 'Пересборка...'
              : isUz ? 'Noldan qayta yig‘ish' : 'Пересобрать с нуля'}
          </span>
        </button>
      </div>

      {!isLoading && !isError && !hasAnyKey && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-200">
          <Info size={13} className="shrink-0 mt-0.5 text-amber-500" />
          <span>
            {isUz
              ? 'Ishga tushirish uchun umumiy sozlamalarda API kalitini kiriting va saqlang.'
              : 'Для запуска разметки добавьте и сохраните API-ключ в общих настройках.'}
          </span>
        </div>
      )}

      {isDirty && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-200">
          <Info size={13} className="shrink-0 mt-0.5 text-amber-500" />
          <span>
            {isUz
              ? "O'zgartirilgan sozlamalar qo'llanishi uchun avval «Saqlash» tugmasini bosing."
              : 'Сохраните изменения настроек кнопкой «Сохранить», чтобы обработка использовала новые параметры.'}
          </span>
        </div>
      )}

      {partialError && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-[11px] text-amber-800 dark:text-amber-200">
          <AlertTriangle size={13} className="shrink-0 mt-0.5 text-amber-500 dark:text-amber-400" />
          <span>{partialError}</span>
        </div>
      )}

      {buildSuccess && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums">
          <CheckCircle2 size={13} className="shrink-0" />
          <span>
            {buildSuccess.mode === 'rebuild'
              ? isUz
                ? `Daraxt noldan qayta yig‘ildi. Belgilangan qo‘ng‘iroqlar: ${buildSuccess.newlyClassified} (${formatDateTime(buildSuccess.date, isUz)})`
                : `Дерево пересобрано с нуля. Размечено звонков: ${buildSuccess.newlyClassified} (${formatDateTime(buildSuccess.date, isUz)})`
              : isUz
                ? `Belgilangan yangi qo‘ng‘iroqlar: ${buildSuccess.newlyClassified} (${formatDateTime(buildSuccess.date, isUz)})`
                : `Доразмечено звонков: ${buildSuccess.newlyClassified} (${formatDateTime(buildSuccess.date, isUz)})`}
          </span>
        </div>
      )}

      {buildError && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60 text-[11px] text-rose-700 dark:text-rose-300">
          <AlertCircle size={13} className="shrink-0 mt-0.5" />
          <span>{buildError}</span>
        </div>
      )}
    </div>
  );
}
