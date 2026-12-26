import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  FileText,
  Globe,
  Info,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import ToggleSwitch from '../../../components/ai_settings/ToggleSwitch';
import AiProviderToggle, { type AiProvider } from '../../../components/ai_settings/AiProviderToggle';
import InputSourceToggle from '../../../components/ai_settings/InputSourceToggle';
import type {
  CallPinAvailableLeadField,
  CallPinInputSource,
  CallPinLeadFieldsConfig,
  CallPinOutputLanguage,
  CallPinPreset,
  CallPinTemplateField,
} from '../api/callPins.api';
import CallPinsLeadFieldsSection from './CallPinsLeadFieldsSection';

export interface CallPinEditableField extends CallPinTemplateField {
  _uid: string;
}

export function createCallPinFieldUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function resolveCallPinTargetLang(
  outputLanguage: CallPinOutputLanguage,
  uiLang: string
): 'ru' | 'uz' {
  if (outputLanguage === 'uz') return 'uz';
  if (outputLanguage === 'ru') return 'ru';
  return uiLang === 'uz' ? 'uz' : 'ru';
}

export function remapCallPinFieldLabels(
  fields: CallPinEditableField[],
  presets: CallPinPreset[],
  targetLang: 'ru' | 'uz'
): CallPinEditableField[] {
  if (!fields.length || !presets.length) return fields;
  const labelMap = new Map<string, { ru: string; uz: string }>();
  for (const preset of presets) {
    for (const f of preset.fields) {
      const pair = { ru: f.label, uz: f.labelUz };
      const ruKey = `${f.key}::${f.label.trim().toLowerCase()}`;
      const uzKey = `${f.key}::${f.labelUz.trim().toLowerCase()}`;
      if (!labelMap.has(ruKey)) labelMap.set(ruKey, pair);
      if (!labelMap.has(uzKey)) labelMap.set(uzKey, pair);
    }
  }

  let changed = false;
  const next = fields.map((field) => {
    const rawLabel = (field.label || '').trim();
    const pair = labelMap.get(`${field.key}::${rawLabel.toLowerCase()}`);
    if (!pair) return field;
    const desired = targetLang === 'uz' ? pair.uz : pair.ru;
    if (desired === field.label) return field;
    changed = true;
    return { ...field, label: desired };
  });
  return changed ? next : fields;
}

interface CallPinsSettingsSectionProps {
  mode?: 'admin' | 'user' | 'all';
  // User-facing working settings
  autoPostToCrm?: boolean;
  onAutoPostToCrmChange?: (value: boolean) => void;
  outputLanguage?: CallPinOutputLanguage;
  onOutputLanguageChange?: (value: CallPinOutputLanguage) => void;
  minDurationSec?: number;
  onMinDurationSecChange?: (value: number) => void;
  disabledPipelineIds?: number[];
  onDisabledPipelineIdsChange?: (ids: number[]) => void;
  templateFields?: CallPinEditableField[];
  onTemplateFieldsChange?: (fields: CallPinEditableField[]) => void;
  systemPrompt?: string;
  onSystemPromptChange?: (value: string) => void;
  presets?: CallPinPreset[];
  leadFieldsConfig?: CallPinLeadFieldsConfig;
  onLeadFieldsConfigChange?: (config: CallPinLeadFieldsConfig) => void;
  availableLeadFields?: CallPinAvailableLeadField[];
  pipelines?: Array<{ id: number; name: string }>;
  // Admin-only system settings
  inputSource?: CallPinInputSource;
  onInputSourceChange?: (value: CallPinInputSource) => void;
  transcriptionEnabled?: boolean;
  aiModel?: string;
  onAiModelChange?: (value: string) => void;
  aiProvider?: AiProvider;
  onAiProviderChange?: (value: AiProvider) => void;
  hasOpenaiKey?: boolean;
  effectiveAiModel?: string;
  webhookUrl?: string | null;
  hasWebhookSecret?: boolean;
  onOpenModuleSettings?: () => void;
  isLoading?: boolean;
  isError?: boolean;
}

export default function CallPinsSettingsSection({
  mode = 'user',
  autoPostToCrm = true,
  onAutoPostToCrmChange,
  outputLanguage = 'auto',
  onOutputLanguageChange,
  minDurationSec = 30,
  onMinDurationSecChange,
  disabledPipelineIds = [],
  onDisabledPipelineIdsChange,
  templateFields = [],
  onTemplateFieldsChange,
  systemPrompt = '',
  onSystemPromptChange,
  presets = [],
  leadFieldsConfig,
  onLeadFieldsConfigChange,
  availableLeadFields = [],
  pipelines = [],
  inputSource = 'audio',
  onInputSourceChange,
  transcriptionEnabled = true,
  aiModel = '',
  onAiModelChange,
  aiProvider = 'gemini',
  onAiProviderChange,
  hasOpenaiKey = false,
  effectiveAiModel = '',
  webhookUrl,
  hasWebhookSecret,
  onOpenModuleSettings,
  isLoading = false,
  isError = false,
}: CallPinsSettingsSectionProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';
  const [subTab, setSubTab] = useState<'note' | 'fields'>('note');
  const showAdminControls = mode === 'admin' || mode === 'all';
  const showUserControls = mode === 'user' || mode === 'all';
  const hasLeadFields = Boolean(showUserControls && leadFieldsConfig && onLeadFieldsConfigChange);

  const handleInputSourceChange = (next: CallPinInputSource) => {
    onInputSourceChange?.(next);
    if (next === 'audio' && aiProvider === 'openai') {
      onAiProviderChange?.('gemini');
    }
  };

  const handleOutputLanguageSelect = (nextLang: CallPinOutputLanguage) => {
    onOutputLanguageChange?.(nextLang);
    const targetLang = resolveCallPinTargetLang(nextLang, lang);
    const remapped = remapCallPinFieldLabels(templateFields, presets, targetLang);
    if (remapped !== templateFields) {
      onTemplateFieldsChange?.(remapped);
    }
  };

  const handleTogglePipeline = (pipeId: number) => {
    if (!onDisabledPipelineIdsChange) return;
    const isDisabled = disabledPipelineIds.includes(pipeId);
    const next = isDisabled
      ? disabledPipelineIds.filter((id) => id !== pipeId)
      : [...disabledPipelineIds, pipeId];
    onDisabledPipelineIdsChange(next);
  };

  const handleApplyPreset = (preset: CallPinPreset) => {
    const targetLang = resolveCallPinTargetLang(outputLanguage, lang);
    onTemplateFieldsChange?.(
      preset.fields.map((f) => ({
        _uid: createCallPinFieldUid(),
        key: f.key,
        label: targetLang === 'uz' ? f.labelUz : f.label,
        instruction: f.instruction,
      }))
    );
  };

  const handleAddField = () => {
    const idx = templateFields.length + 1;
    onTemplateFieldsChange?.([
      ...templateFields,
      {
        _uid: createCallPinFieldUid(),
        key: `field_${idx}`,
        label: isUz ? `Maydon ${idx}` : `Поле ${idx}`,
        instruction: '',
      },
    ]);
  };

  const handleUpdateField = (uid: string, patch: Partial<CallPinTemplateField>) => {
    onTemplateFieldsChange?.(
      templateFields.map((item) => (item._uid === uid ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveField = (uid: string) => {
    onTemplateFieldsChange?.(templateFields.filter((item) => item._uid !== uid));
  };

  if (isLoading) {
    return (
      <div className="ui-card p-8 flex items-center justify-center gap-2 text-slate-500">
        <Loader2 size={18} className="animate-spin text-indigo-600" />
        <span className="text-xs">{isUz ? 'Yuklanmoqda...' : 'Загрузка параметров...'}</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
        <AlertCircle size={16} className="shrink-0" />
        <span>
          {isUz
            ? "Sozlamalarni yuklab bo'lmadi. Oynani qayta ochib ko'ring."
            : 'Не удалось загрузить параметры модуля. Попробуйте переоткрыть окно.'}
        </span>
      </div>
    );
  }

  const renderAdminControls = () => (
    <div className="space-y-4">
      <div className="ui-card p-5 space-y-4">
        {onInputSourceChange && (
          <div className="space-y-3">
            <InputSourceToggle
              value={inputSource}
              onChange={handleInputSourceChange}
              transcriptionEnabled={transcriptionEnabled}
            />
            {inputSource === 'transcript' && (
              <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/30 text-xs leading-relaxed text-indigo-800 dark:text-indigo-200">
                <Info size={14} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <span>
                  {isUz
                    ? "Qo'ng'iroqlarni davomiylik va voronkalar bo'yicha saralash transkribatsiya bosqichida bajariladi — bu yerda barcha tayyor transkriptlar qayta ishlanadi."
                    : 'Отбор звонков по длительности и воронкам выполняется на этапе транскрибации — здесь обрабатываются все готовые транскрипты.'}
                </span>
              </div>
            )}
          </div>
        )}

        {onAiProviderChange && (
          <div className={onInputSourceChange ? 'border-t border-slate-200/80 dark:border-slate-800 pt-4' : ''}>
            <AiProviderToggle
              value={aiProvider}
              onChange={onAiProviderChange}
              inputSource={inputSource}
              hasOpenaiKey={hasOpenaiKey}
            />
          </div>
        )}

        {onAiModelChange && (
          <div className={onInputSourceChange || onAiProviderChange ? 'border-t border-slate-200/80 dark:border-slate-800 pt-4' : ''}>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {aiProvider === 'openai'
                ? isUz
                  ? 'OpenAI model (ixtiyoriy)'
                  : 'Модель OpenAI (необязательно)'
                : isUz
                  ? 'AI model (ixtiyoriy)'
                  : 'Модель Gemini (необязательно)'}
            </label>
            <input
              type="text"
              value={aiModel}
              onChange={(e) => onAiModelChange(e.target.value)}
              placeholder={
                aiProvider === 'openai'
                  ? 'gpt-6-luna'
                  : `${isUz ? 'Standart' : 'По умолчанию'}: ${effectiveAiModel || 'gemini-2.5-flash'}`
              }
              className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            />
            {aiProvider === 'openai' && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                {isUz
                  ? "Bo'sh qoldirilsa, gpt-6-luna ishlatiladi."
                  : 'Если оставить пустым, используется gpt-6-luna.'}
              </p>
            )}
          </div>
        )}

        {webhookUrl && (
          <div className="border-t border-slate-200/80 dark:border-slate-800 pt-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isUz ? 'AmoCRM vebxuk (Fast Bridge)' : 'Вебхук AmoCRM (Fast Bridge)'}
              </span>
              {typeof hasWebhookSecret === 'boolean' && (
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
                    hasWebhookSecret
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-slate-700'
                  }`}
                >
                  {hasWebhookSecret
                    ? isUz ? 'Maxfiy kalit faol' : 'Секрет настроен'
                    : isUz ? 'Kalit yo‘q' : 'Без секрета'}
                </span>
              )}
            </div>
            <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 text-xs font-mono text-slate-600 dark:text-slate-300 truncate">
              {webhookUrl}
            </div>
          </div>
        )}
      </div>

      {mode === 'admin' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30">
          <div className="flex items-start gap-2 text-xs text-indigo-900 dark:text-indigo-200 min-w-0 flex-1">
            <Info size={15} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <span>
              {isUz
                ? "Ishchi sozlamalar (voronkalar, eslatma shabloni, til, minimal davomiylik va bitim maydonlari) «Qo'ng'iroq xulosalari → Sozlamalar» bo'limida boshqariladi."
                : 'Рабочие настройки (воронки, шаблон примечания, язык, мин. длительность и автозаполнение полей сделки) настраиваются в разделе «Итоги звонков → Настройки».'}
            </span>
          </div>
          {onOpenModuleSettings && (
            <button
              type="button"
              onClick={onOpenModuleSettings}
              className="h-8 px-3 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              <span>{isUz ? "Sozlamalarni ochish" : 'Открыть настройки'}</span>
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      )}

      {mode === 'admin' && (
        <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
          {isUz
            ? 'AmoCRM vebxuki (Fast Bridge) admin paneldagi akkaunt qatorida alohida sozlanadi.'
            : 'Вебхук AmoCRM (Fast Bridge) настраивается отдельно в строке аккаунта в админке.'}
        </p>
      )}
    </div>
  );

  if (mode === 'admin') {
    return renderAdminControls();
  }

  return (
    <div className="space-y-5">
      {mode === 'all' && renderAdminControls()}

      {hasLeadFields && (
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70">
          <button
            type="button"
            onClick={() => setSubTab('note')}
            className={`h-8 px-3.5 rounded-md text-[13px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              subTab === 'note'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <FileText size={14} />
            <span>{isUz ? 'Eslatma' : 'Примечание'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('fields')}
            className={`h-8 px-3.5 rounded-md text-[13px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              subTab === 'fields'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Wand2 size={14} />
            <span>{isUz ? 'Bitim maydonlari' : 'Поля сделки'}</span>
            {(leadFieldsConfig?.rules.length || 0) > 0 && (
              <span className="px-1.5 py-0.5 rounded-md text-xs font-medium leading-none tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {leadFieldsConfig!.rules.length}
              </span>
            )}
          </button>
        </div>
      )}

      {subTab === 'fields' && leadFieldsConfig && onLeadFieldsConfigChange ? (
        <CallPinsLeadFieldsSection
          config={leadFieldsConfig}
          onChange={onLeadFieldsConfigChange}
          availableFields={availableLeadFields}
          pipelines={pipelines}
          isUz={isUz}
        />
      ) : (
        <>
          {/* Active pipelines card */}
          {onDisabledPipelineIdsChange && pipelines.length > 0 && (
            <div className="ui-card p-5 space-y-3">
              <div>
                <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                  {isUz
                    ? 'Modul ishlaydigan voronkalar'
                    : 'Воронки, на которых работает модуль'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {isUz
                    ? "AmoCRMdagi yangi voronkalar avtomatik yoqiladi. O'chirilgan voronkalar bo'yicha eslatmalar ham, bitim maydonlari ham yangilanmaydi."
                    : 'Новые воронки в AmoCRM включаются автоматически. По выключенным воронкам не создаются примечания и не обновляются поля сделки.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {pipelines.map((pipe) => {
                  const isActive = !disabledPipelineIds.includes(pipe.id);
                  return (
                    <button
                      key={pipe.id}
                      type="button"
                      onClick={() => handleTogglePipeline(pipe.id)}
                      className={`h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 border-indigo-200 dark:border-indigo-700/80 hover:bg-indigo-100 dark:hover:bg-indigo-500/25'
                          : 'bg-slate-50 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-slate-700/60 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      {isActive && <Check size={13} className="shrink-0" />}
                      <span>{pipe.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Core user parameters card */}
          <div className="ui-card p-5 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                  {isUz ? 'AmoCRMga avtoyozish' : 'Автоматическая запись в AmoCRM'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isUz
                    ? "Tayyor qo'ng'iroq xulosasini darhol bitim kartasiga eslatma qilib yozish"
                    : 'Сразу добавлять готовый итог звонка примечанием в карточку сделки'}
                </div>
              </div>
              <ToggleSwitch
                checked={autoPostToCrm}
                onChange={(v) => onAutoPostToCrmChange?.(v)}
                label={isUz ? 'AmoCRMga avtoyozish' : 'Автоматическая запись в AmoCRM'}
              />
            </div>

            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-4 space-y-2">
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-slate-800 dark:text-slate-200">
                <Globe size={14} className="text-indigo-600 dark:text-indigo-400" />
                <span>{isUz ? 'Xulosa tili' : 'Язык готового итога'}</span>
              </div>
              <div className="inline-flex flex-wrap items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
                {(
                  [
                    { id: 'auto', label: 'Auto (RU / UZ)' },
                    { id: 'ru', label: 'Русский' },
                    { id: 'uz', label: "O'zbekcha (lotin)" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleOutputLanguageSelect(opt.id)}
                    className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      outputLanguage === opt.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isUz
                  ? "Auto rejimida AI suhbat tilini (rus yoki o'zbek lotin) avtomatik aniqlaydi."
                  : 'В режиме Auto система сама выбирает основной язык диалога (RU или узбекский латиницей).'}
              </p>
            </div>

            {onMinDurationSecChange && (
              <div className="border-t border-slate-200/80 dark:border-slate-800 pt-4 max-w-xs">
                <label className="block text-[13px] font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                  {isUz ? 'Minimal davomiylik (soniya)' : 'Мин. длительность звонка (сек)'}
                </label>
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={minDurationSec}
                  onChange={(e) => onMinDurationSecChange(Number(e.target.value))}
                  className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none tabular-nums"
                />
              </div>
            )}
          </div>

          {/* Niche presets */}
          {presets.length > 0 && (
            <div className="ui-card p-5 space-y-3">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                <Sparkles size={15} className="text-indigo-600 dark:text-indigo-400" />
                <span>{isUz ? 'Soha shablonlari (1 bosishda)' : 'Готовые шаблоны (в 1 клик)'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {presets.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/30 hover:border-indigo-400 dark:hover:border-indigo-500 hover:bg-indigo-50/30 dark:hover:bg-indigo-950/20 text-left transition-colors cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-slate-900 dark:text-white">
                        {isUz ? preset.nameUz : preset.nameRu}
                      </span>
                      <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400 tabular-nums shrink-0">
                        {preset.fields.length} {isUz ? 'maydon' : 'полей'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {isUz ? preset.descriptionUz : preset.descriptionRu}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Template fields & extra prompt */}
          <div className="ui-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                {isUz ? 'Xulosa maydonlari' : 'Поля шаблона итога'}
              </h4>
              <button
                type="button"
                onClick={handleAddField}
                className="h-8 px-3 rounded-lg text-xs font-medium bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus size={13} />
                <span>{isUz ? "Maydon qo'shish" : 'Добавить поле'}</span>
              </button>
            </div>

            {templateFields.length > 0 && (
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 overflow-hidden">
                <div className="hidden md:grid md:grid-cols-12 gap-3 px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-700/70 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <span className="md:col-span-2">{isUz ? 'Kalit' : 'Ключ'}</span>
                  <span className="md:col-span-3">{isUz ? 'Nomi' : 'Название'}</span>
                  <span className="md:col-span-6">{isUz ? "AI uchun yo'riqnoma" : 'Что извлечь из звонка'}</span>
                  <span className="md:col-span-1" />
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {templateFields.map((field) => (
                    <div
                      key={field._uid}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2.5 px-3.5 py-3 items-center bg-white dark:bg-slate-900"
                    >
                      <input
                        type="text"
                        value={field.key}
                        onChange={(e) => handleUpdateField(field._uid, { key: e.target.value })}
                        placeholder="key"
                        aria-label={isUz ? 'Kalit' : 'Ключ'}
                        className="ui-control md:col-span-2 px-3 font-mono text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                      />
                      <input
                        type="text"
                        value={field.label}
                        onChange={(e) => handleUpdateField(field._uid, { label: e.target.value })}
                        placeholder={isUz ? 'Nomi' : 'Название'}
                        aria-label={isUz ? 'Nomi' : 'Название'}
                        className="ui-control md:col-span-3 px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                      />
                      <input
                        type="text"
                        value={field.instruction || ''}
                        onChange={(e) => handleUpdateField(field._uid, { instruction: e.target.value })}
                        placeholder={isUz ? "AI uchun qisqa yo'riqnoma..." : 'Подсказка для AI (что извлечь)...'}
                        aria-label={isUz ? "AI uchun yo'riqnoma" : 'Подсказка для AI'}
                        className="ui-control md:col-span-6 px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                      />
                      <div className="md:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveField(field._uid)}
                          title={isUz ? "O'chirish" : 'Удалить'}
                          aria-label={isUz ? "O'chirish" : 'Удалить'}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-1">
              <label className="block text-[13px] font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {isUz ? "Qo'shimcha ko'rsatmalar (RU/UZ/EN)" : 'Дополнительные правила для AI (RU/UZ/EN)'}
              </label>
              <textarea
                rows={3}
                value={systemPrompt}
                onChange={(e) => onSystemPromptChange?.(e.target.value)}
                placeholder={
                  isUz
                    ? "Masalan: narxlarni doim AQSh dollarida ko'rsatish, menejer ismini yozish..."
                    : 'Например: всегда указывать валюту, фиксировать срок рассрочки и номер филиала...'
                }
                className="w-full p-3 rounded-lg text-[13px] border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
