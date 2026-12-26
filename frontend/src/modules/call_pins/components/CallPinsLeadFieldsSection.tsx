import { useMemo } from 'react';
import {
  AlertTriangle,
  Info,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import ToggleSwitch from '../../../components/ai_settings/ToggleSwitch';
import type {
  CallPinAvailableLeadField,
  CallPinLeadFieldPolicy,
  CallPinLeadFieldRule,
  CallPinLeadFieldsConfig,
} from '../api/callPins.api';

interface CallPinsLeadFieldsSectionProps {
  config: CallPinLeadFieldsConfig;
  onChange: (next: CallPinLeadFieldsConfig) => void;
  availableFields: CallPinAvailableLeadField[];
  pipelines?: Array<{ id: number; name: string }>;
  isUz?: boolean;
}

const FALLBACK_SYSTEM_FIELDS: CallPinAvailableLeadField[] = [
  {
    targetType: 'system',
    systemField: 'name',
    fieldId: null,
    name: 'Название сделки',
    fieldType: 'text',
    enums: null,
  },
  {
    targetType: 'system',
    systemField: 'price',
    fieldId: null,
    name: 'Бюджет',
    fieldType: 'numeric',
    enums: null,
  },
];

const SEPARATOR_OPTIONS = [
  { value: '\n', labelRu: 'Новая строка (\\n)', labelUz: 'Yangi qator (\\n)' },
  { value: '; ', labelRu: 'Точка с запятой (; )', labelUz: 'Nuqtali vergul (; )' },
  { value: ', ', labelRu: 'Запятая (, )', labelUz: 'Vergul (, )' },
  { value: ' | ', labelRu: 'Разделитель ( | )', labelUz: 'Ajratuvchi ( | )' },
];

function getFieldKey(field: {
  targetType: 'system' | 'custom';
  systemField?: 'name' | 'price' | null;
  fieldId?: number | null;
}): string {
  return field.targetType === 'system'
    ? `sys:${field.systemField || ''}`
    : `cf:${field.fieldId ?? ''}`;
}

function isAppendSupported(fieldType: string): boolean {
  const ft = (fieldType || '').toLowerCase();
  return ft === 'text' || ft === 'textarea';
}

function createRuleId(): string {
  return `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getSystemFieldLabel(
  systemField: 'name' | 'price' | null | undefined,
  fallbackName: string,
  isUz: boolean
): string {
  if (systemField === 'name') return isUz ? 'Bitim nomi' : 'Название сделки';
  if (systemField === 'price') return isUz ? 'Byudjet' : 'Бюджет';
  return fallbackName;
}

export default function CallPinsLeadFieldsSection({
  config,
  onChange,
  availableFields,
  pipelines = [],
  isUz: isUzProp,
}: CallPinsLeadFieldsSectionProps) {
  const { lang } = useLanguage();
  const isUz = isUzProp ?? lang === 'uz';

  const normalizedFields = useMemo(() => {
    const sys = availableFields.filter((f) => f.targetType === 'system');
    const custom = availableFields.filter((f) => f.targetType === 'custom');
    const systemFields = sys.length > 0 ? sys : FALLBACK_SYSTEM_FIELDS;
    return {
      systemFields,
      customFields: custom,
      allFields: [...systemFields, ...custom],
      byKey: new Map(
        [...systemFields, ...custom].map((f) => [getFieldKey(f), f])
      ),
    };
  }, [availableFields]);

  const usedKeys = useMemo(
    () => new Set(config.rules.map((r) => getFieldKey(r))),
    [config.rules]
  );

  const nextAvailableField = normalizedFields.allFields.find(
    (f) => !usedKeys.has(getFieldKey(f))
  );

  const patchConfig = (patch: Partial<CallPinLeadFieldsConfig>) => {
    onChange({ ...config, ...patch });
  };

  const handleTogglePipeline = (pipeId: number) => {
    const excluded = config.disabledPipelineIds.includes(pipeId);
    const nextIds = excluded
      ? config.disabledPipelineIds.filter((id) => id !== pipeId)
      : [...config.disabledPipelineIds, pipeId];
    patchConfig({ disabledPipelineIds: nextIds });
  };

  const handleAddRule = () => {
    if (!nextAvailableField) return;
    const displayName =
      nextAvailableField.targetType === 'system'
        ? getSystemFieldLabel(
            nextAvailableField.systemField,
            nextAvailableField.name,
            isUz
          )
        : nextAvailableField.name;

    const newRule: CallPinLeadFieldRule = {
      id: createRuleId(),
      enabled: true,
      targetType: nextAvailableField.targetType,
      systemField: nextAvailableField.systemField ?? null,
      fieldId: nextAvailableField.fieldId ?? null,
      fieldName: displayName,
      fieldType: nextAvailableField.fieldType,
      instruction: '',
      policy: 'fill_if_empty',
      appendSeparator: '\n',
    };
    patchConfig({ rules: [...config.rules, newRule] });
  };

  const handleUpdateRule = (
    ruleId: string,
    patch: Partial<CallPinLeadFieldRule>
  ) => {
    patchConfig({
      rules: config.rules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)),
    });
  };

  const handleSelectField = (rule: CallPinLeadFieldRule, selectedKey: string) => {
    const field = normalizedFields.byKey.get(selectedKey);
    if (!field) return;
    const canAppend = isAppendSupported(field.fieldType);
    const nextPolicy: CallPinLeadFieldPolicy =
      rule.policy === 'append' && !canAppend ? 'fill_if_empty' : rule.policy;
    const displayName =
      field.targetType === 'system'
        ? getSystemFieldLabel(field.systemField, field.name, isUz)
        : field.name;

    handleUpdateRule(rule.id, {
      targetType: field.targetType,
      systemField: field.systemField ?? null,
      fieldId: field.fieldId ?? null,
      fieldName: displayName,
      fieldType: field.fieldType,
      policy: nextPolicy,
    });
  };

  const handleRemoveRule = (ruleId: string) => {
    patchConfig({ rules: config.rules.filter((r) => r.id !== ruleId) });
  };

  return (
    <div className="space-y-5">
      {/* Main toggles card */}
      <div className="ui-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {isUz
                ? "Bitim kartasini avtoto'ldirish"
                : 'Автозаполнение карточки сделки'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isUz
                ? "AI qo'ng'iroqdan kerakli qiymatlarni ajratib, AmoCRM bitim maydonlariga yozadi"
                : 'ИИ извлекает значения из звонка и заполняет выбранные поля сделки в AmoCRM'}
            </div>
          </div>
          <ToggleSwitch
            checked={config.enabled}
            onChange={(v) => patchConfig({ enabled: v })}
            label={
              isUz
                ? "Bitim kartasini avtoto'ldirish"
                : 'Автозаполнение карточки сделки'
            }
          />
        </div>

        <div className="border-t border-slate-200/80 dark:border-slate-800 pt-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              {isUz
                ? "Qo'ng'iroq xulosasidan keyin avtomatik qo'llash"
                : 'Автоматически применять после итога звонка'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isUz
                ? "O'chirilgan bo'lsa, qiymatlar faqat lentadagi tugma orqali qo'lda yuboriladi"
                : 'Если выключить, извлечённые значения можно применять вручную кнопкой в ленте'}
            </div>
          </div>
          <ToggleSwitch
            checked={config.autoApply}
            onChange={(v) => patchConfig({ autoApply: v })}
            label={
              isUz
                ? "Avtomatik qo'llash"
                : 'Автоматически применять после итога звонка'
            }
          />
        </div>

        <div className="border-t border-slate-200/80 dark:border-slate-800 pt-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              {isUz
                ? "Mazmunsiz qo'ng'iroqlarni o'tkazib yuborish"
                : 'Пропускать незначащие звонки'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isUz
                ? "Qisqa, javobsiz yoki xizmat qo'ng'iroqlarida maydonlarni o'zgartirmaslik"
                : 'Не менять поля сделки по коротким, техническим или несодержательным звонкам'}
            </div>
          </div>
          <ToggleSwitch
            checked={config.onlyMeaningful}
            onChange={(v) => patchConfig({ onlyMeaningful: v })}
            label={
              isUz
                ? "Mazmunsiz qo'ng'iroqlarni o'tkazib yuborish"
                : 'Пропускать незначащие звонки'
            }
          />
        </div>

        <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/30 text-[11px] leading-relaxed text-indigo-800 dark:text-indigo-200">
          <Info
            size={14}
            className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5"
          />
          <span>
            {isUz
              ? "AmoCRMda leads[update] vebxukini yoqish tavsiya etiladi — shunda fill_if_empty rejimi menejerlar kiritgan so'nggi o'zgarishlarni real vaqtda ko'radi."
              : 'Убедитесь, что в AmoCRM включён вебхук leads[update] — тогда режим «Заполнять если пусто» будет видеть свежие правки менеджеров в реальном времени.'}
          </span>
        </div>
      </div>

      {/* Excluded pipelines chips */}
      {pipelines.length > 0 && (
        <div className="ui-card p-5 space-y-2.5">
          <div>
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              {isUz ? 'Istisno qilingan voronkalar' : 'Исключённые воронки'}
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isUz
                ? "Tanlangan voronkalardagi bitimlarda maydonlar avtoto'ldirilmaydi"
                : 'Нажмите на воронку, чтобы исключить её из автозаполнения полей'}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {pipelines.map((pipe) => {
              const isExcluded = config.disabledPipelineIds.includes(pipe.id);
              return (
                <button
                  key={pipe.id}
                  type="button"
                  onClick={() => handleTogglePipeline(pipe.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    isExcluded
                      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70 line-through'
                      : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500'
                  }`}
                >
                  {pipe.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Rules list */}
      <div className="ui-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              {isUz ? "Avtoto'ldirish qoidalari" : 'Правила автозаполнения'}
            </h4>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {config.rules.length}
            </span>
          </div>
          <button
            type="button"
            disabled={!nextAvailableField}
            onClick={handleAddRule}
            className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus size={12} />
            <span>{isUz ? "Maydon qo'shish" : 'Добавить поле'}</span>
          </button>
        </div>

        {normalizedFields.customFields.length === 0 && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-200">
            <AlertTriangle size={13} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              {isUz
                ? "AmoCRM custom maydonlari hali sinxronlashtirilmagan — hozircha faqat tizim maydonlari mavjud."
                : 'Кастомные поля сделки ещё не синхронизированы — пока доступны только системные поля.'}
            </span>
          </div>
        )}

        {config.rules.length === 0 ? (
          <div className="py-8 px-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/20 text-center space-y-2">
            <Wand2 size={22} className="mx-auto text-slate-300 dark:text-slate-600" />
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isUz
                ? "Hozircha avtoto'ldirish qoidalari yo'q — AI bitim kartasini to'ldirishi uchun maydon qo'shing."
                : 'Пока нет правил автозаполнения — добавьте поле, чтобы ИИ заполнял карточку сделки.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {config.rules.map((rule) => {
              const currentKey = getFieldKey(rule);
              const matchedField = normalizedFields.byKey.get(currentKey);
              const fieldType = matchedField?.fieldType || rule.fieldType || 'text';
              const canAppend = isAppendSupported(fieldType);
              const enums =
                (fieldType === 'select' || fieldType === 'multiselect') &&
                Array.isArray(matchedField?.enums)
                  ? matchedField!.enums!
                  : [];

              return (
                <div
                  key={rule.id}
                  className={`p-3 rounded-xl border space-y-2.5 transition-colors ${
                    rule.enabled
                      ? 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-700/70'
                      : 'bg-slate-50/30 dark:bg-slate-900/40 border-slate-200/50 dark:border-slate-800 opacity-75'
                  }`}
                >
                  {/* Top row: toggle + field selector + type badge + policy + delete */}
                  <div className="flex flex-wrap items-center gap-2">
                    <ToggleSwitch
                      checked={rule.enabled}
                      onChange={(v) => handleUpdateRule(rule.id, { enabled: v })}
                      label={rule.fieldName}
                    />

                    <div className="flex-1 min-w-[180px] flex items-center gap-1.5">
                      <select
                        value={currentKey}
                        onChange={(e) => handleSelectField(rule, e.target.value)}
                        className="ui-control flex-1 min-w-0 px-2.5 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none cursor-pointer"
                      >
                        {!matchedField && (
                          <option value={currentKey}>
                            {rule.fieldName} ({fieldType})
                          </option>
                        )}
                        <optgroup label={isUz ? 'Tizim maydonlari' : 'Системные поля'}>
                          {normalizedFields.systemFields.map((f) => {
                            const key = getFieldKey(f);
                            const disabled = key !== currentKey && usedKeys.has(key);
                            return (
                              <option key={key} value={key} disabled={disabled}>
                                {getSystemFieldLabel(f.systemField, f.name, isUz)} ({f.fieldType})
                              </option>
                            );
                          })}
                        </optgroup>
                        {normalizedFields.customFields.length > 0 && (
                          <optgroup label={isUz ? 'Custom maydonlar' : 'Пользовательские поля'}>
                            {normalizedFields.customFields.map((f) => {
                              const key = getFieldKey(f);
                              const disabled = key !== currentKey && usedKeys.has(key);
                              return (
                                <option key={key} value={key} disabled={disabled}>
                                  {f.name} ({f.fieldType})
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                      </select>

                      <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-slate-200/70 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300">
                        {fieldType}
                      </span>
                    </div>

                    <select
                      value={canAppend || rule.policy !== 'append' ? rule.policy : 'fill_if_empty'}
                      onChange={(e) =>
                        handleUpdateRule(rule.id, {
                          policy: e.target.value as CallPinLeadFieldPolicy,
                        })
                      }
                      className="ui-control px-2.5 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none cursor-pointer"
                    >
                      <option value="fill_if_empty">
                        {isUz ? "Bo'sh bo'lsa to'ldirish" : 'Заполнять если пусто'}
                      </option>
                      <option value="overwrite">
                        {isUz ? 'Qayta yozish' : 'Перезаписывать'}
                      </option>
                      {canAppend && (
                        <option value="append">
                          {isUz ? "Qo'shib yozish" : 'Дописывать'}
                        </option>
                      )}
                    </select>

                    {canAppend && rule.policy === 'append' && (
                      <select
                        value={rule.appendSeparator || '\n'}
                        onChange={(e) =>
                          handleUpdateRule(rule.id, { appendSeparator: e.target.value })
                        }
                        title={isUz ? 'Ajratuvchi' : 'Разделитель'}
                        className="ui-control px-2 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none cursor-pointer"
                      >
                        {SEPARATOR_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {isUz ? opt.labelUz : opt.labelRu}
                          </option>
                        ))}
                      </select>
                    )}

                    <button
                      type="button"
                      onClick={() => handleRemoveRule(rule.id)}
                      title={isUz ? "O'chirish" : 'Удалить'}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {/* Instruction textarea */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        {isUz
                          ? 'Nima yozish / AI uchun ko‘rsatma'
                          : 'Что писать / инструкция для ИИ'}
                      </label>
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {(rule.instruction || '').length}/400
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={rule.instruction || ''}
                      onChange={(e) =>
                        handleUpdateRule(rule.id, {
                          instruction: e.target.value.slice(0, 400),
                        })
                      }
                      placeholder={
                        isUz
                          ? "Masalan: mijoz aytgan qulay yetkazib berish manzilini yozish..."
                          : 'Например: запиши согласованный адрес доставки или бюджет, озвученный клиентом...'
                      }
                      className="w-full p-2 rounded-lg text-xs border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
                    />
                  </div>

                  {/* Enum preview chips for select / multiselect */}
                  {enums.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        {isUz ? 'AmoCRM variantlari' : 'Варианты в AmoCRM'}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {enums.slice(0, 20).map((item) => (
                          <span
                            key={item.id}
                            className="px-2 py-0.5 rounded-md text-[10px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                          >
                            {item.value}
                          </span>
                        ))}
                        {enums.length > 20 && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] text-slate-400 tabular-nums">
                            +{enums.length - 20}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
