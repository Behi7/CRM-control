import { useMemo } from 'react';
import {
  AlertTriangle,
  Check,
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
import {
  formatFieldTypeLabel,
  getSystemFieldLabel,
  isTechnicalField,
} from '../lib/fieldHelpers';
import FieldOptionPicker, { type PickerOption } from './FieldOptionPicker';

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
  { value: '\n', labelRu: 'Новая строка', labelUz: 'Yangi qator' },
  { value: '; ', labelRu: 'Точка с запятой (; )', labelUz: 'Nuqtali vergul (; )' },
  { value: ', ', labelRu: 'Запятая (, )', labelUz: 'Vergul (, )' },
  { value: ' | ', labelRu: 'Вертикальная черта ( | )', labelUz: 'Ajratuvchi ( | )' },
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
    const businessCustomFields = custom.filter((f) => !isTechnicalField(f.name, f.code));
    const technicalCustomFields = custom.filter((f) => isTechnicalField(f.name, f.code));
    const allFields = [...systemFields, ...businessCustomFields, ...technicalCustomFields];

    return {
      systemFields,
      businessCustomFields,
      technicalCustomFields,
      customFields: custom,
      allFields,
      byKey: new Map(allFields.map((f) => [getFieldKey(f), f])),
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

  const buildFieldOptions = (currentKey: string): PickerOption[] => {
    const sysGroup = isUz ? 'Asosiy maydonlar' : 'Системные поля';
    const businessGroup = isUz ? 'Bitim maydonlari' : 'Поля сделки';
    const techGroup = isUz ? 'Texnik maydonlar' : 'Технические поля';

    const options: PickerOption[] = [];

    for (const f of normalizedFields.systemFields) {
      const key = getFieldKey(f);
      options.push({
        value: key,
        label: getSystemFieldLabel(f.systemField, f.name, isUz),
        group: sysGroup,
        meta: formatFieldTypeLabel(f.fieldType, isUz),
        disabled: key !== currentKey && usedKeys.has(key),
      });
    }

    for (const f of normalizedFields.businessCustomFields) {
      const key = getFieldKey(f);
      options.push({
        value: key,
        label: f.name,
        group: businessGroup,
        meta: formatFieldTypeLabel(f.fieldType, isUz),
        disabled: key !== currentKey && usedKeys.has(key),
      });
    }

    for (const f of normalizedFields.technicalCustomFields) {
      const key = getFieldKey(f);
      options.push({
        value: key,
        label: f.name,
        group: techGroup,
        meta: formatFieldTypeLabel(f.fieldType, isUz),
        disabled: key !== currentKey && usedKeys.has(key),
      });
    }

    return options;
  };

  return (
    <div className="space-y-5">
      {/* Card 1: Core toggles */}
      <div className="ui-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
              {isUz
                ? "Bitim kartasini avtoto'ldirish"
                : 'Автозаполнение карточки сделки'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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
            <div className="text-[13px] font-medium text-slate-800 dark:text-slate-200">
              {isUz
                ? "Qo'ng'iroq xulosasidan keyin avtomatik qo'llash"
                : 'Автоматически применять после итога звонка'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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
            <div className="text-[13px] font-medium text-slate-800 dark:text-slate-200">
              {isUz
                ? "Mazmunsiz qo'ng'iroqlarni o'tkazib yuborish"
                : 'Пропускать незначащие звонки'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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

        <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/30 text-xs leading-relaxed text-indigo-800 dark:text-indigo-200">
          <Info
            size={15}
            className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5"
          />
          <span>
            {isUz
              ? "AmoCRMda bitim o'zgarishi bo'yicha vebxuk yoqilganiga ishonch hosil qiling — shunda «Bo'sh bo'lsa to'ldirish» rejimi menejerlar kiritgan so'nggi tahrirlarni ko'radi."
              : 'Убедитесь, что в AmoCRM включён вебхук на изменение сделки, чтобы режим «Заполнять если пусто» видел свежие правки менеджеров.'}
          </span>
        </div>
      </div>

      {/* Card 2: Active pipelines chips */}
      {pipelines.length > 0 && (
        <div className="ui-card p-5 space-y-3">
          <div>
            <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
              {isUz ? 'Avtoto‘ldirish ishlaydigan voronkalar' : 'Воронки для автозаполнения'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              {isUz
                ? "Faol voronkalar belgilangan. O'chirilgan voronkalardagi bitim maydonlari avtomatik yangilanmaydi."
                : 'Активные воронки отмечены галочкой. По выключенным воронкам поля сделки не обновляются.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pipelines.map((pipe) => {
              const isActive = !config.disabledPipelineIds.includes(pipe.id);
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

      {/* Card 3: Rules list (unified flat divide-y inside one card) */}
      <div className="ui-card">
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
              {isUz ? "Avtoto'ldirish qoidalari" : 'Правила автозаполнения'}
            </h4>
            <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {config.rules.length}
            </span>
          </div>
          <button
            type="button"
            disabled={!nextAvailableField}
            onClick={handleAddRule}
            className="h-8 px-3 rounded-lg text-xs font-medium bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <Plus size={13} />
            <span>{isUz ? "Maydon qo'shish" : 'Добавить поле'}</span>
          </button>
        </div>

        {normalizedFields.customFields.length === 0 && (
          <div className="mx-5 mt-4 flex items-start gap-2 px-3 py-2.5 rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              {isUz
                ? "Qo'shimcha AmoCRM maydonlari hali sinxronlashtirilmagan — hozircha faqat asosiy maydonlar mavjud."
                : 'Дополнительные поля сделки ещё не синхронизированы — пока доступны только базовые поля.'}
            </span>
          </div>
        )}

        {config.rules.length === 0 ? (
          <div className="py-10 px-5 text-center space-y-2">
            <Wand2 size={24} className="mx-auto text-slate-300 dark:text-slate-600" />
            <p className="text-[13px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isUz
                ? "Hozircha avtoto'ldirish qoidalari yo'q — AI bitim kartasini to'ldirishi uchun maydon qo'shing."
                : 'Пока нет правил автозаполнения — добавьте поле, чтобы ИИ заполнял карточку сделки.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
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
              const pickerOptions = buildFieldOptions(currentKey);

              return (
                <div
                  key={rule.id}
                  className={`px-5 py-4 space-y-3 transition-opacity ${
                    rule.enabled ? '' : 'opacity-65'
                  }`}
                >
                  {/* Top row: toggle + searchable field picker + policy + optional separator + delete */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <ToggleSwitch
                      checked={rule.enabled}
                      onChange={(v) => handleUpdateRule(rule.id, { enabled: v })}
                      label={rule.fieldName}
                    />

                    <div className="flex-1 min-w-[220px]">
                      <FieldOptionPicker
                        value={currentKey}
                        onChange={(opt) => handleSelectField(rule, opt.value)}
                        options={pickerOptions}
                        fallbackLabel={rule.fieldName}
                        placeholder={isUz ? 'Maydonni tanlang...' : 'Выберите поле...'}
                        searchPlaceholder={isUz ? 'Maydon qidirish...' : 'Поиск поля...'}
                        emptyText={isUz ? 'Maydon topilmadi' : 'Поля не найдены'}
                        ariaLabel={isUz ? 'Bitim maydoni' : 'Поле сделки'}
                      />
                    </div>

                    <select
                      value={canAppend || rule.policy !== 'append' ? rule.policy : 'fill_if_empty'}
                      onChange={(e) =>
                        handleUpdateRule(rule.id, {
                          policy: e.target.value as CallPinLeadFieldPolicy,
                        })
                      }
                      aria-label={isUz ? 'Yozish tartibi' : 'Режим записи'}
                      className="ui-control px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none cursor-pointer"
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
                        aria-label={isUz ? 'Ajratuvchi' : 'Разделитель'}
                        className="ui-control px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none cursor-pointer"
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
                      aria-label={isUz ? "O'chirish" : 'Удалить'}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0 transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {/* Second row: matching compact instruction input */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={400}
                      value={rule.instruction || ''}
                      onChange={(e) =>
                        handleUpdateRule(rule.id, {
                          instruction: e.target.value.slice(0, 400),
                        })
                      }
                      placeholder={
                        isUz
                          ? "Nima yozish: masalan, mijoz aytgan yetkazib berish manzili yoki byudjet..."
                          : 'Что извлечь и записать: например, адрес доставки или бюджет, озвученный клиентом...'
                      }
                      aria-label={
                        isUz
                          ? "Nima yozish / AI uchun ko'rsatma"
                          : 'Что писать / инструкция для ИИ'
                      }
                      className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                    />
                  </div>

                  {/* Concise enum options preview for select / multiselect */}
                  {enums.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">
                        {isUz ? 'Variantlar:' : 'Варианты:'}
                      </span>
                      {enums.slice(0, 6).map((item) => (
                        <span
                          key={item.id}
                          className="px-2 py-0.5 rounded-md text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        >
                          {item.value}
                        </span>
                      ))}
                      {enums.length > 6 && (
                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          +{enums.length - 6}
                        </span>
                      )}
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
