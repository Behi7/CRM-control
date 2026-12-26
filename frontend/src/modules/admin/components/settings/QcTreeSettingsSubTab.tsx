import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, GitBranch, Languages } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { qcApi } from '@/modules/quality_control/api/qcApi';
import {
  AiProviderToggle,
  ModelInputField,
  ToggleSwitch,
  type AiProvider,
} from '@/shared/components/settings';
import QcTreeStatusCard from './QcTreeStatusCard';
import type { QcTreeSchedule } from './types';

export type { QcTreeSchedule };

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
            ? 'Daraxtni qayta qurishda xatolik yuz berdi'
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

        <ModelInputField
          className="pt-4 border-t border-slate-200/80 dark:border-slate-800"
          value={aiModel}
          onChange={onAiModelChange}
          placeholder={resolvedPlaceholder}
          label={
            aiProvider === 'openai'
              ? isUz ? 'OpenAI modeli (ixtiyoriy)' : 'Модель OpenAI (необязательно)'
              : isUz ? 'Gemini modeli (ixtiyoriy)' : 'Модель Gemini (необязательно)'
          }
          helperText={
            aiProvider === 'openai'
              ? isUz
                ? "Bo'sh qoldirilsa, gpt-6-luna ishlatiladi."
                : 'Если оставить пустым, используется gpt-6-luna.'
              : isUz
                ? `Bo'sh qoldirilsa, asosiy model (${baseModel || 'gemini-2.5-flash'}) ishlatiladi.`
                : `Если оставить пустым, используется базовая модель (${baseModel || 'gemini-2.5-flash'}).`
          }
        />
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
      <QcTreeStatusCard
        isUz={isUz}
        isLoading={treeStatusQuery.isLoading}
        isError={treeStatusQuery.isError}
        totalClassifiedCount={totalClassifiedCount}
        unclassifiedCount={unclassifiedCount}
        effectiveLastRunAt={effectiveLastRunAt}
        hasAnyKey={hasAnyKey}
        isBusy={isBusy}
        isPending={buildMutation.isPending}
        activeMode={activeMode}
        isDirty={isDirty}
        partialError={partialError}
        buildError={buildError}
        buildSuccess={buildSuccess}
        onBuildIncremental={() => buildMutation.mutate('incremental')}
        onRebuild={handleRebuild}
      />
    </div>
  );
}
