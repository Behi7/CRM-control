import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  Copy,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Webhook,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import {
  callPinsApi,
  type CallPinOutputLanguage,
  type CallPinPreset,
  type CallPinTemplateField,
} from '../api/callPins.api';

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
  accountId: number;
  autoPostToCrm: boolean;
  onAutoPostToCrmChange: (value: boolean) => void;
  outputLanguage: CallPinOutputLanguage;
  onOutputLanguageChange: (value: CallPinOutputLanguage) => void;
  minDurationSec: number;
  onMinDurationSecChange: (value: number) => void;
  aiModel: string;
  onAiModelChange: (value: string) => void;
  templateFields: CallPinEditableField[];
  onTemplateFieldsChange: (fields: CallPinEditableField[]) => void;
  systemPrompt: string;
  onSystemPromptChange: (value: string) => void;
  effectiveAiModel: string;
  presets: CallPinPreset[];
  webhookUrl?: string | null;
  onWebhookUrlChange: (url: string | null) => void;
  isLoading?: boolean;
  isError?: boolean;
}

export default function CallPinsSettingsSection({
  accountId,
  autoPostToCrm,
  onAutoPostToCrmChange,
  outputLanguage,
  onOutputLanguageChange,
  minDurationSec,
  onMinDurationSecChange,
  aiModel,
  onAiModelChange,
  templateFields,
  onTemplateFieldsChange,
  systemPrompt,
  onSystemPromptChange,
  effectiveAiModel,
  presets,
  webhookUrl,
  onWebhookUrlChange,
  isLoading = false,
  isError = false,
}: CallPinsSettingsSectionProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [secretErr, setSecretErr] = useState('');
  const prevLangRef = useRef(lang);

  useEffect(() => {
    if (prevLangRef.current === lang) return;
    prevLangRef.current = lang;
    if (outputLanguage !== 'auto') return;
    const targetLang = resolveCallPinTargetLang(outputLanguage, lang);
    const remapped = remapCallPinFieldLabels(templateFields, presets, targetLang);
    if (remapped !== templateFields) {
      onTemplateFieldsChange(remapped);
    }
  }, [lang, outputLanguage, templateFields, presets, onTemplateFieldsChange]);

  const regenerateSecretMut = useMutation({
    mutationFn: () => callPinsApi.updateSettings(accountId, { regenerateSecret: true }),
    onSuccess: (updated) => {
      setSecretErr('');
      onWebhookUrlChange(updated.webhookUrl ?? null);
    },
    onError: (e: any) => {
      setSecretErr(
        e?.message || (isUz ? 'Kalitni yangilashda xatolik' : 'Ошибка смены секрета webhook')
      );
    },
  });

  const handleOutputLanguageSelect = (nextLang: CallPinOutputLanguage) => {
    onOutputLanguageChange(nextLang);
    const targetLang = resolveCallPinTargetLang(nextLang, lang);
    const remapped = remapCallPinFieldLabels(templateFields, presets, targetLang);
    if (remapped !== templateFields) {
      onTemplateFieldsChange(remapped);
    }
  };

  const handleApplyPreset = (preset: CallPinPreset) => {
    const targetLang = resolveCallPinTargetLang(outputLanguage, lang);
    onTemplateFieldsChange(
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
    onTemplateFieldsChange([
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
    onTemplateFieldsChange(
      templateFields.map((item) => (item._uid === uid ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveField = (uid: string) => {
    onTemplateFieldsChange(templateFields.filter((item) => item._uid !== uid));
  };

  const handleCopyWebhook = async () => {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRegenerateSecret = () => {
    const msg = isUz
      ? "Webhook maxfiy kaliti yangilanadi va eski URL ishlamay qoladi. AmoCRM sozlamalarida yangi URL'ni yangilashingiz kerak bo'ladi. Davom etasizmi?"
      : 'Секретный ключ webhook будет заменён, и старый URL перестанет работать. Нужно будет обновить URL в AmoCRM. Продолжить?';
    if (!window.confirm(msg)) return;
    setSecretErr('');
    regenerateSecretMut.mutate();
  };

  if (isLoading) {
    return (
      <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-2 text-slate-500">
        <Loader2 size={18} className="animate-spin text-purple-600" />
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

  return (
    <div className="space-y-5">
      {/* Core parameters card */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-4">
        {/* Auto-post toggle switch */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
              {isUz ? 'AmoCRMga avtoyozish' : 'Автоматическая запись в AmoCRM'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isUz
                ? "Tayyor qo'ng'iroq xulosasini darhol bitim kartasiga eslatma qilib yozish"
                : 'Сразу добавлять готовый итог звонка примечанием в карточку сделки через Fast Bridge'}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoPostToCrm}
            onClick={() => onAutoPostToCrmChange(!autoPostToCrm)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
              autoPostToCrm ? 'bg-purple-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition duration-200 ${
                autoPostToCrm ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="border-t border-slate-200/80 dark:border-slate-700/70 pt-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <Globe size={14} className="text-purple-600 dark:text-purple-400" />
            <span>{isUz ? 'Xulosa tili' : 'Язык готового итога'}</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-900/60 rounded-xl">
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
                className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  outputLanguage === opt.id
                    ? 'bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 shadow-xs border border-slate-200/80 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {isUz
              ? "Auto rejimida AI suhbat tilini (rus yoki o'zbek lotin) avtomatik aniqlaydi."
              : 'В режиме Auto нейросеть сама выбирает доминирующий язык диалога (RU или узбекский латиницей).'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isUz ? 'Minimal davomiylik (soniya)' : 'Мин. длительность звонка (сек)'}
            </label>
            <input
              type="number"
              min={5}
              max={600}
              value={minDurationSec}
              onChange={(e) => onMinDurationSecChange(Number(e.target.value))}
              className="w-full p-2.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-purple-500 focus:outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isUz ? 'AI model (ixtiyoriy)' : 'Модель Gemini (необязательно)'}
            </label>
            <input
              type="text"
              value={aiModel}
              onChange={(e) => onAiModelChange(e.target.value)}
              placeholder={`${isUz ? 'Standart' : 'По умолчанию'}: ${effectiveAiModel || 'gemini-2.5-flash'}`}
              className="w-full p-2.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-purple-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Niche presets */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
          <Sparkles size={14} className="text-purple-600 dark:text-purple-400" />
          <span>{isUz ? 'Soha shablonlari (1 bosishda)' : 'Нишевые пресеты (в 1 клик)'}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {presets.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => handleApplyPreset(preset)}
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-purple-400 dark:hover:border-purple-500 text-left transition-colors cursor-pointer space-y-1"
            >
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                {isUz ? preset.nameUz : preset.nameRu}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                {isUz ? preset.descriptionUz : preset.descriptionRu}
              </div>
              <div className="text-[10px] font-medium text-purple-600 dark:text-purple-400 tabular-nums">
                {preset.fields.length} {isUz ? 'maydon' : 'полей'}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Template fields & extra prompt */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
            {isUz ? 'Xulosa maydonlari' : 'Поля шаблона итога'}
          </h4>
          <button
            type="button"
            onClick={handleAddField}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus size={12} />
            <span>{isUz ? "Maydon qo'shish" : 'Добавить поле'}</span>
          </button>
        </div>

        <div className="space-y-2">
          {templateFields.map((field) => (
            <div
              key={field._uid}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 p-2 rounded-lg bg-white dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 items-center"
            >
              <input
                type="text"
                value={field.key}
                onChange={(e) => handleUpdateField(field._uid, { key: e.target.value })}
                placeholder="key"
                className="md:col-span-2 px-2 py-1.5 rounded-md text-xs font-mono border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
              <input
                type="text"
                value={field.label}
                onChange={(e) => handleUpdateField(field._uid, { label: e.target.value })}
                placeholder={isUz ? 'Nomi' : 'Название'}
                className="md:col-span-3 px-2 py-1.5 rounded-md text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
              <input
                type="text"
                value={field.instruction || ''}
                onChange={(e) => handleUpdateField(field._uid, { instruction: e.target.value })}
                placeholder={isUz ? "AI uchun qisqa yo'riqnoma..." : 'Подсказка для AI (что извлечь)...'}
                className="md:col-span-6 px-2 py-1.5 rounded-md text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
              <div className="md:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRemoveField(field._uid)}
                  className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="pt-1">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            {isUz ? "Qo'shimcha ko'rsatmalar (RU/UZ/EN)" : 'Дополнительные правила для AI (RU/UZ/EN)'}
          </label>
          <textarea
            rows={3}
            value={systemPrompt}
            onChange={(e) => onSystemPromptChange(e.target.value)}
            placeholder={
              isUz
                ? "Masalan: narxlarni doim AQSh dollarida ko'rsatish, menejer ismini yozish..."
                : 'Например: всегда указывать валюту, фиксировать срок рассрочки и номер филиала...'
            }
            className="w-full p-2.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-purple-500 focus:outline-none resize-y"
          />
        </div>
      </div>

      {/* Webhook card */}
      {webhookUrl && (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Webhook size={14} className="text-purple-600 dark:text-purple-400" />
              <span>{isUz ? 'AmoCRM Webhook URL' : 'Webhook URL для AmoCRM'}</span>
            </div>
            <button
              type="button"
              disabled={regenerateSecretMut.isPending}
              onClick={handleRegenerateSecret}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              {regenerateSecretMut.isPending ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
              <span>{isUz ? 'Kalitni yangilash' : 'Сменить секрет'}</span>
            </button>
          </div>
          {secretErr && (
            <div className="px-3 py-2 rounded-lg text-[11px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
              <AlertCircle size={13} className="shrink-0" />
              <span>{secretErr}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={webhookUrl}
              className="flex-1 px-2.5 py-2 rounded-lg text-xs font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            />
            <button
              type="button"
              onClick={handleCopyWebhook}
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-purple-600 hover:bg-purple-700 text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
            >
              {copiedWebhook ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedWebhook ? (isUz ? 'Nusxalandi' : 'Скопировано') : isUz ? 'Nusxalash' : 'Копировать'}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {isUz
              ? "AmoCRM (Sozlamalar → Integratsiyalar → Webhooks) bo'limida yoqing: "
              : 'В AmoCRM (Настройки → Интеграции → Webhooks) включите события: '}
            <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px]">note_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px]">add_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px]">update_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px]">status_lead</code>.
          </p>
        </div>
      )}
    </div>
  );
}
