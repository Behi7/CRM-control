import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  FileText,
  Globe,
  Info,
  List,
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
import {
  CANONICAL_NOTE_ITEMS,
  formatFieldTypeLabel,
  generateTemplateKey,
  isTechnicalField,
} from '../lib/fieldHelpers';
import FieldOptionPicker, { type PickerOption } from './FieldOptionPicker';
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
  if (!fields.length) return fields;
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
  for (const item of CANONICAL_NOTE_ITEMS) {
    const pair = { ru: item.labelRu, uz: item.labelUz };
    const ruKey = `${item.key}::${item.labelRu.trim().toLowerCase()}`;
    const uzKey = `${item.key}::${item.labelUz.trim().toLowerCase()}`;
    if (!labelMap.has(ruKey)) labelMap.set(ruKey, pair);
    if (!labelMap.has(uzKey)) labelMap.set(uzKey, pair);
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
  const [searchParams, setSearchParams] = useSearchParams();
  const isUz = lang === 'uz';
  const noteLang = resolveCallPinTargetLang(outputLanguage, lang);
  const isUserMode = mode === 'user';
  const sectionParam = isUserMode ? searchParams.get('section') : null;
  const [subTab, setSubTab] = useState<'note' | 'fields'>(
    isUserMode && sectionParam === 'fields' ? 'fields' : 'note'
  );

  useEffect(() => {
    if (!isUserMode) return;
    setSubTab(sectionParam === 'fields' ? 'fields' : 'note');
  }, [isUserMode, sectionParam]);

  const handleSelectSubTab = (nextSubTab: 'note' | 'fields') => {
    setSubTab(nextSubTab);
    if (!isUserMode) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('section', nextSubTab);
        return next;
      },
      { replace: true }
    );
  };
  const [customModeUids, setCustomModeUids] = useState<string[]>([]);
  const showAdminControls = mode === 'admin' || mode === 'all';
  const showUserControls = mode === 'user' || mode === 'all';
  const hasLeadFields = Boolean(showUserControls && leadFieldsConfig && onLeadFieldsConfigChange);

  const canonicalByKey = useMemo(
    () => new Map(CANONICAL_NOTE_ITEMS.map((item) => [item.key, item])),
    []
  );

  const customLeadFields = useMemo(() => {
    const custom = availableLeadFields.filter((f) => f.targetType === 'custom');
    const business = custom.filter((f) => !isTechnicalField(f.name, f.code));
    const technical = custom.filter((f) => isTechnicalField(f.name, f.code));
    return {
      business,
      technical,
      byPickerValue: new Map(
        custom.map((f) => [`amo:${f.fieldId ?? f.name}`, f])
      ),
    };
  }, [availableLeadFields]);

  const enterCustomMode = (uid: string) => {
    setCustomModeUids((prev) => (prev.includes(uid) ? prev : [...prev, uid]));
  };

  const exitCustomMode = (uid: string) => {
    setCustomModeUids((prev) => prev.filter((id) => id !== uid));
  };

  const resolveNotePickerValue = (field: CallPinTemplateField): string => {
    const canonical = canonicalByKey.get(field.key);
    if (canonical) return `canon:${canonical.key}`;

    const labelNorm = (field.label || '').trim().toLowerCase();
    for (const [pickerVal, f] of customLeadFields.byPickerValue.entries()) {
      if ((f.name || '').trim().toLowerCase() === labelNorm) {
        return pickerVal;
      }
    }
    return `custom:${field.key}`;
  };

  const getNoteItemSourceLabel = (
    field: CallPinTemplateField,
    isCustomMode: boolean
  ): string => {
    if (isCustomMode) return isUz ? "O'z bandi" : 'Свой пункт';
    const pickerVal = resolveNotePickerValue(field);
    if (pickerVal.startsWith('canon:')) {
      return isUz ? 'Ommabop band' : 'Популярный пункт';
    }
    if (pickerVal.startsWith('amo:')) {
      return isUz ? 'AmoCRM maydoni' : 'Поле AmoCRM';
    }
    return isUz ? "O'z bandi" : 'Свой пункт';
  };

  const buildNotePickerOptions = (currentField: CallPinEditableField): PickerOption[] => {
    const popularGroup = isUz ? 'Ommabop bandlar' : 'Популярные пункты';
    const amoGroup = isUz ? 'AmoCRM bitim maydonlari' : 'Поля сделки из AmoCRM';
    const techGroup = isUz ? 'Texnik maydonlar' : 'Технические поля';

    const otherKeys = new Set(
      templateFields
        .filter((item) => item._uid !== currentField._uid)
        .map((item) => (item.key || '').trim().toLowerCase())
    );
    const otherLabels = new Set(
      templateFields
        .filter((item) => item._uid !== currentField._uid)
        .map((item) => (item.label || '').trim().toLowerCase())
    );

    const currentPickerValue = resolveNotePickerValue(currentField);
    const options: PickerOption[] = [];

    for (const item of CANONICAL_NOTE_ITEMS) {
      const optValue = `canon:${item.key}`;
      const defaultLabel = noteLang === 'uz' ? item.labelUz : item.labelRu;
      const label =
        outputLanguage === 'auto' && optValue === currentPickerValue
          ? currentField.label || defaultLabel
          : defaultLabel;
      options.push({
        value: optValue,
        label,
        group: popularGroup,
        description: isUz ? item.instructionUz : item.instructionRu,
        disabled:
          item.key !== currentField.key && otherKeys.has(item.key.toLowerCase()),
      });
    }

    for (const f of customLeadFields.business) {
      const pickerVal = `amo:${f.fieldId ?? f.name}`;
      const labelNorm = (f.name || '').trim().toLowerCase();
      options.push({
        value: pickerVal,
        label: f.name,
        group: amoGroup,
        meta: formatFieldTypeLabel(f.fieldType, isUz),
        disabled:
          labelNorm !== (currentField.label || '').trim().toLowerCase() &&
          otherLabels.has(labelNorm),
      });
    }

    for (const f of customLeadFields.technical) {
      const pickerVal = `amo:${f.fieldId ?? f.name}`;
      const labelNorm = (f.name || '').trim().toLowerCase();
      options.push({
        value: pickerVal,
        label: f.name,
        group: techGroup,
        meta: formatFieldTypeLabel(f.fieldType, isUz),
        disabled:
          labelNorm !== (currentField.label || '').trim().toLowerCase() &&
          otherLabels.has(labelNorm),
      });
    }

    return options;
  };

  const handleInputSourceChange = (next: CallPinInputSource) => {
    onInputSourceChange?.(next);
    if (next === 'audio' && aiProvider === 'openai') {
      onAiProviderChange?.('gemini');
    }
  };

  const handleOutputLanguageSelect = (nextLang: CallPinOutputLanguage) => {
    onOutputLanguageChange?.(nextLang);
    if (nextLang === 'ru' || nextLang === 'uz') {
      const remapped = remapCallPinFieldLabels(templateFields, presets, nextLang);
      if (remapped !== templateFields) {
        onTemplateFieldsChange?.(remapped);
      }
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
    setCustomModeUids([]);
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
    const usedKeys = new Set(
      templateFields.map((item) => (item.key || '').trim().toLowerCase())
    );
    const nextCanonical = CANONICAL_NOTE_ITEMS.find(
      (item) => !usedKeys.has(item.key.toLowerCase())
    );
    const uid = createCallPinFieldUid();

    if (nextCanonical) {
      onTemplateFieldsChange?.([
        ...templateFields,
        {
          _uid: uid,
          key: nextCanonical.key,
          label: noteLang === 'uz' ? nextCanonical.labelUz : nextCanonical.labelRu,
          instruction: noteLang === 'uz' ? nextCanonical.instructionUz : nextCanonical.instructionRu,
        },
      ]);
      return;
    }

    const fallbackLabel =
      noteLang === 'uz'
        ? `Yangi band ${templateFields.length + 1}`
        : `Новый пункт ${templateFields.length + 1}`;
    const generatedKey = generateTemplateKey(fallbackLabel, usedKeys);
    enterCustomMode(uid);
    onTemplateFieldsChange?.([
      ...templateFields,
      {
        _uid: uid,
        key: generatedKey,
        label: fallbackLabel,
        instruction: '',
      },
    ]);
  };

  const handleSelectNoteOption = (field: CallPinEditableField, option: PickerOption) => {
    const otherKeys = templateFields
      .filter((item) => item._uid !== field._uid)
      .map((item) => item.key);

    if (option.value.startsWith('canon:')) {
      const key = option.value.slice('canon:'.length);
      const canonical = canonicalByKey.get(key);
      if (!canonical) return;
      exitCustomMode(field._uid);
      handleUpdateField(field._uid, {
        key: canonical.key,
        label: noteLang === 'uz' ? canonical.labelUz : canonical.labelRu,
        instruction: noteLang === 'uz' ? canonical.instructionUz : canonical.instructionRu,
      });
      return;
    }

    const amoField = customLeadFields.byPickerValue.get(option.value);
    if (amoField) {
      exitCustomMode(field._uid);
      const generatedKey = generateTemplateKey(amoField.name, otherKeys);
      handleUpdateField(field._uid, {
        key: generatedKey,
        label: amoField.name,
        instruction:
          noteLang === 'uz'
            ? `Qo'ng'iroqda aytilgan «${amoField.name}» qiymati`
            : `Значение поля «${amoField.name}», озвученное в звонке`,
      });
    }
  };

  const handleCustomLabelChange = (field: CallPinEditableField, nextLabel: string) => {
    const otherKeys = templateFields
      .filter((item) => item._uid !== field._uid)
      .map((item) => item.key);
    const shouldKeepExistingKey =
      !nextLabel.trim() || canonicalByKey.has(field.key);
    const nextKey = shouldKeepExistingKey
      ? field.key
      : generateTemplateKey(nextLabel, otherKeys);

    handleUpdateField(field._uid, {
      key: nextKey,
      label: nextLabel,
    });
  };

  const handleUpdateField = (uid: string, patch: Partial<CallPinTemplateField>) => {
    onTemplateFieldsChange?.(
      templateFields.map((item) => (item._uid === uid ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveField = (uid: string) => {
    exitCustomMode(uid);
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

        {inputSource === 'audio' && onMinDurationSecChange && (
          <div className={onInputSourceChange ? 'border-t border-slate-200/80 dark:border-slate-800 pt-4' : ''}>
            <div className="max-w-xs space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {isUz ? 'Minimal davomiylik (soniya)' : 'Мин. длительность звонка (сек)'}
              </label>
              <input
                type="number"
                min={5}
                max={3600}
                value={minDurationSec}
                onChange={(e) => onMinDurationSecChange(Number(e.target.value))}
                className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none tabular-nums"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isUz
                  ? "Qisqa qo'ng'iroqlar o'tkazib yuboriladi."
                  : 'Более короткие звонки не обрабатываются.'}
              </p>
            </div>
          </div>
        )}

        {onAiProviderChange && (
          <div className={onInputSourceChange || (inputSource === 'audio' && onMinDurationSecChange) ? 'border-t border-slate-200/80 dark:border-slate-800 pt-4' : ''}>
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
                ? "Ishchi sozlamalar (voronkalar, eslatma shabloni, til va bitim maydonlari) «Qo'ng'iroq xulosalari → Sozlamalar» bo'limida boshqariladi."
                : 'Рабочие настройки (воронки, шаблон примечания, язык и автозаполнение полей сделки) настраиваются в разделе «Итоги звонков → Настройки».'}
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
            onClick={() => handleSelectSubTab('note')}
            className={`h-8 px-3.5 rounded-md text-[13px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              subTab === 'note'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <FileText size={14} />
            <span>{isUz ? 'Izoh (xulosa)' : 'Примечание (итог)'}</span>
            {templateFields.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md text-xs font-medium leading-none tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {templateFields.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleSelectSubTab('fields')}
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
          {/* Card 1: Core user parameters */}
          <div className="ui-card p-5 space-y-4">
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
                    { id: 'uz', label: "O'zbekcha" },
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
              {mode === 'user' && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isUz
                    ? 'AmoCRM izohidagi matn va sarlavhalar tilini belgilaydi (interfeys tilidan mustaqil).'
                    : 'Определяет язык текста и заголовков в примечании AmoCRM (независимо от языка интерфейса).'}
                </p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isUz
                  ? "Auto rejimida til (rus yoki o'zbek lotin) avtomatik aniqlanadi."
                  : 'В режиме Auto язык диалога (RU или UZ латиницей) выбирается автоматически.'}
              </p>
            </div>
          </div>

          {/* Card 2: Active pipelines */}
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

          {/* Card 3: Niche presets */}
          {presets.length > 0 && (
            <div className="ui-card p-5 space-y-3">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                <Sparkles size={15} className="text-indigo-600 dark:text-indigo-400" />
                <span>{isUz ? 'Tayyor shablonlar (1 bosishda)' : 'Готовые шаблоны (в 1 клик)'}</span>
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
                        {preset.fields.length} {isUz ? 'band' : 'пунктов'}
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

          {/* Card 4: Note structure (unified flat divide-y inside one card) */}
          <div className="ui-card">
            <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                  {isUz ? 'Izoh tuzilmasi' : 'Структура примечания'}
                </h4>
                <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {templateFields.length}
                </span>
              </div>
              <button
                type="button"
                onClick={handleAddField}
                className="h-8 px-3 rounded-lg text-xs font-medium bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus size={13} />
                <span>{isUz ? "Band qo'shish" : 'Добавить пункт'}</span>
              </button>
            </div>

            {templateFields.length === 0 ? (
              <div className="py-10 px-5 text-center space-y-2">
                <FileText size={24} className="mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-[13px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {isUz
                    ? "Hozircha izoh tuzilmasi bo'sh — band qo'shing yoki tayyor shablonni tanlang."
                    : 'Пока нет пунктов в примечании — добавьте пункт или выберите готовый шаблон.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {templateFields.map((field) => {
                  const isCustomMode = customModeUids.includes(field._uid);
                  const pickerValue = resolveNotePickerValue(field);
                  const sourceLabel = getNoteItemSourceLabel(field, isCustomMode);
                  const pickerOptions = buildNotePickerOptions(field);

                  return (
                    <div key={field._uid} className="px-5 py-4 space-y-3">
                      {/* Top row: searchable picker (or custom title input) + subtle source label + delete */}
                      <div className="flex flex-wrap items-center gap-2.5">
                        {isCustomMode ? (
                          <div className="flex-1 min-w-[220px] flex items-center gap-2">
                            <input
                              type="text"
                              value={field.label}
                              onChange={(e) => handleCustomLabelChange(field, e.target.value)}
                              placeholder={isUz ? 'Band nomi...' : 'Название пункта...'}
                              aria-label={isUz ? 'Band nomi' : 'Название пункта'}
                              className="ui-control flex-1 min-w-0 px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => exitCustomMode(field._uid)}
                              className="h-9 px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                            >
                              <List size={13} />
                              <span>{isUz ? "Ro'yxatdan" : 'Из списка'}</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex-1 min-w-[220px]">
                            <FieldOptionPicker
                              value={pickerValue}
                              onChange={(opt) => handleSelectNoteOption(field, opt)}
                              options={pickerOptions}
                              fallbackLabel={field.label}
                              placeholder={isUz ? 'Bandni tanlang...' : 'Выберите пункт...'}
                              searchPlaceholder={isUz ? 'Band qidirish...' : 'Поиск пункта...'}
                              emptyText={isUz ? 'Band topilmadi' : 'Пункты не найдены'}
                              footerAction={{
                                label: isUz ? "+ O'z bandingiz" : '+ Свой пункт',
                                onClick: () => enterCustomMode(field._uid),
                              }}
                              ariaLabel={isUz ? 'Izoh bandi' : 'Пункт примечания'}
                            />
                          </div>
                        )}

                        <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                          {sourceLabel}
                        </span>

                        <button
                          type="button"
                          onClick={() => handleRemoveField(field._uid)}
                          title={isUz ? "O'chirish" : 'Удалить'}
                          aria-label={isUz ? "O'chirish" : 'Удалить'}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0 transition-colors"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      {/* Second row: matching compact instruction input */}
                      <input
                        type="text"
                        value={field.instruction || ''}
                        onChange={(e) => handleUpdateField(field._uid, { instruction: e.target.value })}
                        placeholder={
                          isUz
                            ? "Qo'ng'iroqdan nimani ajratib olish kerak..."
                            : 'Что извлечь из звонка...'
                        }
                        aria-label={isUz ? "Qo'ng'iroqdan nimani ajratib olish kerak" : 'Что извлечь из звонка'}
                        className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {/* Extra AI rules section inside the same card */}
            <div className="border-t border-slate-200/80 dark:border-slate-800 px-5 py-4 space-y-1.5">
              <label className="block text-[13px] font-medium text-slate-800 dark:text-slate-200">
                {isUz ? "AI uchun qo'shimcha qoidalar (RU/UZ/EN)" : 'Дополнительные правила для AI (RU/UZ/EN)'}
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
