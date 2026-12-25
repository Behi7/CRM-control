import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  GitBranch,
  Info,
  Layers,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { qcApi } from '@/modules/quality_control/api/qcApi';
import {
  formatDateTime,
  type SemanticTreePeriodDays,
} from '@/shared/components/semantic_tree/types';
import AiProviderToggle, { type AiProvider } from './AiProviderToggle';
import ToggleSwitch from './ToggleSwitch';

export type QcTreeSchedule = 'manual' | 'daily' | 'weekly';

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
  periodDays: SemanticTreePeriodDays;
  onPeriodDaysChange: (v: SemanticTreePeriodDays) => void;
  schedule: QcTreeSchedule;
  onScheduleChange: (v: QcTreeSchedule) => void;
  isDirty?: boolean;
}

const PERIOD_OPTIONS: SemanticTreePeriodDays[] = [7, 30, 90];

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
  periodDays,
  onPeriodDaysChange,
  schedule,
  onScheduleChange,
  isDirty = false,
}: QcTreeSettingsSubTabProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';
  const queryClient = useQueryClient();

  const [buildSuccess, setBuildSuccess] = useState<{ count: number; date: string } | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);

  const statusQueryKey = ['admin-qc-tree-status', accountId, periodDays] as const;

  const treeStatusQuery = useQuery({
    queryKey: statusQueryKey,
    queryFn: () => qcApi.getSemanticTree(accountId, { periodDays }),
    enabled: !!accountId,
  });

  const buildMutation = useMutation({
    mutationFn: () => qcApi.buildSemanticTree(accountId, { periodDays, lang }),
    onSuccess: (data) => {
      setBuildError(null);
      queryClient.setQueryData(statusQueryKey, data);
      queryClient.invalidateQueries({ queryKey: ['qc-semantic-tree', accountId] });
      setBuildSuccess({
        count: data.snapshot?.sampleCount ?? data.currentSampleCount ?? 0,
        date: data.snapshot?.createdAt || new Date().toISOString(),
      });
    },
    onError: (err: unknown) => {
      setBuildSuccess(null);
      setBuildError(
        err instanceof Error
          ? err.message
          : isUz
            ? "Daraxtni qayta qurishda xatolik yuz berdi"
            : 'Ошибка пересборки дерева тем'
      );
    },
  });

  const snapshot = treeStatusQuery.data?.snapshot ?? null;
  const currentSampleCount = treeStatusQuery.data?.currentSampleCount ?? 0;

  const scheduleOptions: Array<{ value: QcTreeSchedule; label: string }> = [
    { value: 'manual', label: isUz ? "Qo'lda" : 'Вручную' },
    { value: 'daily', label: isUz ? 'Kuniga bir marta' : 'Раз в день' },
    { value: 'weekly', label: isUz ? 'Haftasiga bir marta' : 'Раз в неделю' },
  ];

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

      {/* Period & Auto-Rebuild Schedule */}
      <div className="ui-card p-5 space-y-4">
        <div>
          <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
            <Calendar size={14} className="text-indigo-600 dark:text-indigo-400" />
            {isUz ? 'Standart davr' : 'Период по умолчанию'}
          </span>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {PERIOD_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => {
                  setBuildSuccess(null);
                  setBuildError(null);
                  onPeriodDaysChange(days);
                }}
                className={`h-8 px-3.5 rounded-md text-xs font-medium transition-all cursor-pointer tabular-nums ${
                  periodDays === days
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isUz ? `${days} kun` : `${days} дн.`}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800">
          <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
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
        </div>
      </div>

      {/* Status Strip & Manual Rebuild */}
      <div className="ui-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isUz ? "So'nggi yig'ma holati" : 'Последняя сборка дерева'}
            </div>
            {treeStatusQuery.isLoading ? (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Loader2 size={12} className="animate-spin" />
                <span>{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
              </div>
            ) : treeStatusQuery.isError ? (
              <div className="text-[11px] text-rose-600 dark:text-rose-400">
                {isUz ? "Holatni yuklab bo'lmadi" : 'Не удалось загрузить статус снимка'}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Layers size={12} className="text-indigo-500" />
                  {snapshot
                    ? isUz
                      ? `${snapshot.sampleCount} yozuv`
                      : `${snapshot.sampleCount} записей`
                    : isUz
                      ? `Mavjud: ${currentSampleCount}`
                      : `Доступно: ${currentSampleCount}`}
                </span>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock size={11} />
                  {snapshot?.createdAt
                    ? formatDateTime(snapshot.createdAt, isUz)
                    : isUz
                      ? 'Hali yig‘ilmagan'
                      : 'Ещё не собиралось'}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={buildMutation.isPending || treeStatusQuery.isLoading}
            onClick={() => {
              setBuildSuccess(null);
              setBuildError(null);
              buildMutation.mutate();
            }}
            className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {buildMutation.isPending ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RefreshCw size={13} />
            )}
            <span>
              {buildMutation.isPending
                ? isUz
                  ? 'Yig‘ilmoqda...'
                  : 'Сборка...'
                : isUz
                  ? 'Hozir qayta yig‘ish'
                  : 'Пересобрать сейчас'}
            </span>
          </button>
        </div>

        {isDirty && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-200">
            <Info size={13} className="shrink-0 mt-0.5 text-amber-500" />
            <span>
              {isUz
                ? "O'zgartirilgan sozlamalar qo'llanishi uchun avval «Saqlash» tugmasini bosing."
                : 'Сохраните изменения настроек кнопкой «Сохранить», чтобы пересборка использовала новые параметры.'}
            </span>
          </div>
        )}

        {buildSuccess && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums">
            <CheckCircle2 size={13} className="shrink-0" />
            <span>
              {isUz
                ? `Daraxt yangilandi: ${buildSuccess.count} yozuv (${formatDateTime(buildSuccess.date, isUz)})`
                : `Дерево обновлено: ${buildSuccess.count} записей (${formatDateTime(buildSuccess.date, isUz)})`}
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
