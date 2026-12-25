import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  GitBranch,
  Info,
  Languages,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { qcApi } from '@/modules/quality_control/api/qcApi';
import { formatDateTime } from '@/shared/components/semantic_tree/types';
import AiProviderToggle, { type AiProvider } from './AiProviderToggle';
import ToggleSwitch from './ToggleSwitch';

export type QcTreeSchedule = 'manual' | '1d' | '7d' | '30d';

export function normalizeQcTreeSchedule(value: string | null | undefined): QcTreeSchedule {
  if (value === 'manual' || value === '1d' || value === '7d' || value === '30d') {
    return value;
  }
  if (value === 'daily') return '1d';
  if (value === 'weekly') return '7d';
  if (value === 'monthly') return '30d';
  return '7d';
}

interface QcTreeSettingsSubTabProps {
  accountId: number;
  baseModel: string;
  hasOpenaiKey: boolean;
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  aiProvider: AiProvider;
  onAiProviderChange: (v: AiProvider) => void;
  aiModel: string;
  onAiModelChange: (v: string) => void;
  schedule: QcTreeSchedule;
  onScheduleChange: (v: QcTreeSchedule) => void;
  language: 'ru' | 'uz';
  onLanguageChange: (v: 'ru' | 'uz') => void;
  lastRunAt?: string | null;
  isDirty?: boolean;
}

export default function QcTreeSettingsSubTab({
  accountId,
  baseModel,
  hasOpenaiKey,
  enabled,
  onEnabledChange,
  aiProvider,
  onAiProviderChange,
  aiModel,
  onAiModelChange,
  schedule,
  onScheduleChange,
  language,
  onLanguageChange,
  lastRunAt: lastRunAtProp,
  isDirty = false,
}: QcTreeSettingsSubTabProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';
  const queryClient = useQueryClient();

  const [activeMode, setActiveMode] = useState<'incremental' | 'rebuild' | null>(null);
  const [buildSuccess, setBuildSuccess] = useState<{
    mode: 'incremental' | 'rebuild';
    newlyClassified: number;
    date: string;
  } | null>(null);
  const [partialError, setPartialError] = useState<string | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);

  const statusQueryKey = ['admin-qc-tree-status', accountId] as const;

  const treeStatusQuery = useQuery({
    queryKey: statusQueryKey,
    queryFn: () => qcApi.getSemanticTree(accountId, {}),
    enabled: !!accountId,
  });

  const buildMutation = useMutation({
    mutationFn: (mode: 'incremental' | 'rebuild') =>
      qcApi.buildSemanticTree(accountId, { mode, lang: language }),
    onMutate: (mode) => {
      setActiveMode(mode);
      setBuildSuccess(null);
      setPartialError(null);
      setBuildError(null);
    },
    onSuccess: (data, mode) => {
      setBuildError(null);
      queryClient.setQueryData(statusQueryKey, data);
      queryClient.invalidateQueries({ queryKey: statusQueryKey });
      queryClient.invalidateQueries({ queryKey: ['qc-semantic-tree', accountId] });
      if (data.partialError) {
        setBuildSuccess(null);
        setPartialError(data.partialError);
      } else {
        setPartialError(null);
        const classifiedCount =
          typeof data.newlyClassified === 'number'
            ? data.newlyClassified
            : data.totalClassifiedCount ?? data.snapshot?.sampleCount ?? 0;
        setBuildSuccess({
          mode,
          newlyClassified: classifiedCount,
          date: data.lastRunAt || data.snapshot?.createdAt || new Date().toISOString(),
        });
      }
    },
    onError: (err: unknown) => {
      setBuildSuccess(null);
      setPartialError(null);
      setBuildError(
        err instanceof Error
          ? err.message
          : isUz
            ? "Daraxtni qayta qurishda xatolik yuz berdi"
            : 'Ошибка обработки дерева тем'
      );
    },
    onSettled: () => {
      setActiveMode(null);
    },
  });

  const snapshot = treeStatusQuery.data?.snapshot ?? null;
  const totalClassifiedCount =
    treeStatusQuery.data?.totalClassifiedCount ?? snapshot?.sampleCount ?? 0;
  const unclassifiedCount = treeStatusQuery.data?.unclassifiedCount ?? 0;
  const effectiveLastRunAt =
    treeStatusQuery.data?.lastRunAt ?? lastRunAtProp ?? snapshot?.createdAt ?? null;
  const hasAnyKey = Boolean(
    treeStatusQuery.data?.hasGeminiKey || treeStatusQuery.data?.hasOpenaiKey || hasOpenaiKey
  );
  const isBusy = buildMutation.isPending || treeStatusQuery.isLoading;

  const scheduleOptions: Array<{ value: QcTreeSchedule; label: string }> = [
    { value: 'manual', label: isUz ? "Qo'lda" : 'Вручную' },
    { value: '1d', label: isUz ? '1 kun' : '1 день' },
    { value: '7d', label: isUz ? '7 kun' : '7 дней' },
    { value: '30d', label: isUz ? '30 kun' : '30 дней' },
  ];

  const languageOptions: Array<{ value: 'ru' | 'uz'; label: string }> = [
    { value: 'ru', label: 'Русский' },
    { value: 'uz', label: "O'zbek" },
  ];

  const handleRebuild = () => {
    const confirmText = isUz
      ? "Barcha joriy xatolar mavzulari o‘chiriladi va barcha qo‘ng‘iroqlar bo‘yicha noldan yig‘iladi. Davom etasizmi?"
      : 'Все текущие темы ошибок будут сброшены и пересобраны заново по всем звонкам. Продолжить?';
    if (!window.confirm(confirmText)) return;
    buildMutation.mutate('rebuild');
  };

  const resolvedPlaceholder =
    aiProvider === 'openai'
      ? 'gpt-6-luna'
      : baseModel
        ? `${isUz ? 'Asosiy sozlamalardan' : 'По умолчанию из общих'}: ${baseModel}`
        : 'gemini-2.5-flash';

  return (
    <div className="space-y-4">
      {/* Compact Toggle Card */}
      <div className="ui-card p-4 flex items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <GitBranch size={17} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {isUz ? 'Xatolar mavzulari (daraxt)' : 'Темы ошибок (дерево)'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                  enabled
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {enabled ? (isUz ? 'Faol' : 'Вкл.') : isUz ? "O'chirilgan" : 'Выкл.'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isUz
                ? "Mijoz interfeysida «Xatolar mavzulari» bo'limini ko'rsatish va mavzular daraxtini shakllantirish."
                : 'Показывать вкладку «Темы ошибок» клиенту и строить двухуровневую кластеризацию ошибок.'}
            </p>
          </div>
        </div>
        <ToggleSwitch
          checked={enabled}
          onChange={onEnabledChange}
          label={isUz ? 'Xatolar mavzulari (daraxt)' : 'Темы ошибок (дерево)'}
        />
      </div>

      {/* AI Provider & Model Card */}
      <div className="ui-card p-5 space-y-4">
        <AiProviderToggle
          value={aiProvider}
          onChange={onAiProviderChange}
          inputSource="transcript"
          hasOpenaiKey={hasOpenaiKey}
          description={
            aiProvider === 'openai'
              ? isUz
                ? 'Mavzularni guruhlash OpenAI (GPT) orqali matn asosida bajariladi.'
                : 'Кластеризация тем выполняется через OpenAI (GPT) по тексту ошибок.'
              : isUz
                ? 'Mavzularni guruhlash Google Gemini orqali matn asosida bajariladi.'
                : 'Кластеризация тем выполняется через Google Gemini по тексту ошибок.'
          }
        />

        <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            {aiProvider === 'openai'
              ? isUz
                ? 'OpenAI modeli (ixtiyoriy)'
                : 'Модель OpenAI (необязательно)'
              : isUz
                ? 'Gemini modeli (ixtiyoriy)'
                : 'Модель Gemini (необязательно)'}
          </label>
          <input
            type="text"
            value={aiModel}
            onChange={(e) => onAiModelChange(e.target.value)}
            placeholder={resolvedPlaceholder}
            className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
            {aiProvider === 'openai'
              ? isUz
                ? "Bo'sh qoldirilsa, gpt-6-luna ishlatiladi."
                : 'Если оставить пустым, используется gpt-6-luna.'
              : isUz
                ? `Bo'sh qoldirilsa, asosiy model (${baseModel || 'gemini-2.5-flash'}) ishlatiladi.`
                : `Если оставить пустым, используется базовая модель (${baseModel || 'gemini-2.5-flash'}).`}
          </p>
        </div>
      </div>

      {/* Auto-Update Schedule & Tree Language */}
      <div className="ui-card p-5 space-y-4">
        <div className="space-y-2.5">
          <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            <Clock size={14} className="text-indigo-600 dark:text-indigo-400" />
            {isUz ? 'Avtomatik yangilanish jadvali' : 'Расписание автообновления'}
          </span>
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {scheduleOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onScheduleChange(opt.value)}
                className={`h-8 px-3.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  schedule === opt.value
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUz
              ? "Faqat yangi qo'ng'iroqlar qayta ishlanadi — eski bo'limlar kontekst sifatida uzatiladi. Filterlar darhol ishlaydi."
              : 'В обработку попадают только новые звонки — старые ветки передаются как контекст. Фильтры на странице КК работают мгновенно.'}
          </p>
        </div>

        <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
          <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            <Languages size={14} className="text-indigo-600 dark:text-indigo-400" />
            {isUz ? 'Daraxt tili' : 'Язык дерева тем'}
          </span>
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {languageOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onLanguageChange(opt.value)}
                className={`h-8 px-3.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  language === opt.value
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUz
              ? 'Mavzular va kichik mavzular nomlari tanlangan tilda shakllantiriladi.'
              : 'Названия тем и подтем будут формироваться на выбранном языке.'}
          </p>
        </div>
      </div>

      {/* Status Strip & Admin Actions */}
      <div className="ui-card p-4 space-y-3">
        {treeStatusQuery.isLoading ? (
          <div className="flex items-center gap-1.5 text-xs text-slate-400 py-1">
            <Loader2 size={13} className="animate-spin" />
            <span>{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
          </div>
        ) : treeStatusQuery.isError ? (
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
            onClick={() => buildMutation.mutate('incremental')}
            className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {buildMutation.isPending && activeMode === 'incremental' ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Sparkles size={13} />
            )}
            <span>
              {buildMutation.isPending && activeMode === 'incremental'
                ? isUz
                  ? 'Belgilanyapti...'
                  : 'Разметка...'
                : isUz
                  ? 'Yangilarini belgilash'
                  : 'Доразметить новые'}
            </span>
          </button>

          <button
            type="button"
            disabled={isBusy || !hasAnyKey || totalClassifiedCount + unclassifiedCount === 0}
            onClick={handleRebuild}
            className="h-8 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {buildMutation.isPending && activeMode === 'rebuild' ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RefreshCw size={13} />
            )}
            <span>
              {buildMutation.isPending && activeMode === 'rebuild'
                ? isUz
                  ? 'Yig‘ilmoqda...'
                  : 'Пересборка...'
                : isUz
                  ? 'Noldan qayta yig‘ish'
                  : 'Пересобрать с нуля'}
            </span>
          </button>
        </div>

        {!treeStatusQuery.isLoading && !treeStatusQuery.isError && !hasAnyKey && (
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
    </div>
  );
}
