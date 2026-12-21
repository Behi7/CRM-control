import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Save,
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

interface CallPinsSettingsSectionProps {
  accountId: number;
}

export default function CallPinsSettingsSection({ accountId }: CallPinsSettingsSectionProps) {
  const { lang } = useLanguage();
  const qc = useQueryClient();
  const isUz = lang === 'uz';

  const [autoPostToCrm, setAutoPostToCrm] = useState(true);
  const [outputLanguage, setOutputLanguage] = useState<CallPinOutputLanguage>('auto');
  const [minDurationSec, setMinDurationSec] = useState(30);
  const [aiModel, setAiModel] = useState('');
  const [templateFields, setTemplateFields] = useState<CallPinTemplateField[]>([]);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['call-pins-settings', accountId],
    queryFn: () => callPinsApi.getSettings(accountId),
    enabled: !!accountId,
  });

  useEffect(() => {
    if (settingsQuery.data) {
      setAutoPostToCrm(settingsQuery.data.autoPostToCrm);
      setOutputLanguage(settingsQuery.data.outputLanguage || 'auto');
      setMinDurationSec(settingsQuery.data.minDurationSec || 30);
      setAiModel(settingsQuery.data.aiModel || '');
      setTemplateFields(settingsQuery.data.templateFields || []);
      setSystemPrompt(settingsQuery.data.systemPrompt || '');
    }
  }, [settingsQuery.data]);

  const saveMut = useMutation({
    mutationFn: (payload: Parameters<typeof callPinsApi.updateSettings>[1]) =>
      callPinsApi.updateSettings(accountId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['call-pins-settings', accountId] });
      qc.invalidateQueries({ queryKey: ['call-pins-list', accountId] });
      setSaveMsg({
        type: 'ok',
        text: isUz ? 'Sozlamalar saqlandi' : 'Параметры модуля сохранены',
      });
      setTimeout(() => setSaveMsg(null), 3000);
    },
    onError: (e: any) => {
      setSaveMsg({
        type: 'err',
        text: e?.message || (isUz ? 'Saqlashda xatolik' : 'Ошибка сохранения'),
      });
    },
  });

  const handleApplyPreset = (preset: CallPinPreset) => {
    setTemplateFields(
      preset.fields.map((f) => ({
        key: f.key,
        label: isUz ? f.labelUz : f.label,
        instruction: f.instruction,
      }))
    );
  };

  const handleAddField = () => {
    const idx = templateFields.length + 1;
    setTemplateFields((prev) => [
      ...prev,
      {
        key: `field_${idx}`,
        label: isUz ? `Maydon ${idx}` : `Поле ${idx}`,
        instruction: '',
      },
    ]);
  };

  const handleUpdateField = (idx: number, patch: Partial<CallPinTemplateField>) => {
    setTemplateFields((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleRemoveField = (idx: number) => {
    setTemplateFields((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCopyWebhook = async () => {
    const url = settingsQuery.data?.webhookUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSave = () => {
    const cleanedFields = templateFields
      .map((f) => ({
        key: f.key.trim().replace(/\s+/g, '_').toLowerCase(),
        label: f.label.trim(),
        instruction: (f.instruction || '').trim(),
      }))
      .filter((f) => f.key && f.label);

    saveMut.mutate({
      autoPostToCrm,
      outputLanguage,
      minDurationSec: Math.max(5, Number(minDurationSec) || 30),
      aiModel: aiModel.trim(),
      templateFields: cleanedFields,
      systemPrompt: systemPrompt.trim(),
    });
  };

  if (settingsQuery.isLoading) {
    return (
      <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-2 text-slate-500">
        <Loader2 size={18} className="animate-spin text-purple-600" />
        <span className="text-xs">{isUz ? 'Yuklanmoqda...' : 'Загрузка параметров...'}</span>
      </div>
    );
  }

  const data = settingsQuery.data;
  const presets = data?.presets || [];

  return (
    <div className="space-y-4">
      {saveMsg && (
        <div
          className={`px-3.5 py-2.5 rounded-xl text-xs font-medium border flex items-center gap-2 ${
            saveMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {saveMsg.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{saveMsg.text}</span>
        </div>
      )}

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
            onClick={() => setAutoPostToCrm((v) => !v)}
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
                onClick={() => setOutputLanguage(opt.id)}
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
              onChange={(e) => setMinDurationSec(Number(e.target.value))}
              className="w-full p-2.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-purple-500 focus:outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isUz ? 'AI model (ixtiyoriy)' : 'Модель Gemini (необязательно)'}
            </label>
            <input
              type="text"
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              placeholder={`${isUz ? 'Standart' : 'По умолчанию'}: ${data?.effectiveAiModel || 'gemini-2.5-flash'}`}
              className="w-full p-2.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-purple-500 focus:outline-none"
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
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-purple-400 dark:hover:border-purple-600 text-left transition-colors cursor-pointer space-y-1"
            >
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                {isUz ? preset.nameUz : preset.nameRu}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                {isUz ? preset.descriptionUz : preset.descriptionRu}
              </div>
              <div className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 tabular-nums">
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
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus size={12} />
            <span>{isUz ? "Maydon qo'shish" : 'Добавить поле'}</span>
          </button>
        </div>

        <div className="space-y-2">
          {templateFields.map((field, idx) => (
            <div
              key={`${idx}-${field.key}`}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 items-center"
            >
              <input
                type="text"
                value={field.key}
                onChange={(e) => handleUpdateField(idx, { key: e.target.value })}
                placeholder="key"
                className="md:col-span-2 px-2 py-1.5 rounded-md text-xs font-mono border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
              <input
                type="text"
                value={field.label}
                onChange={(e) => handleUpdateField(idx, { label: e.target.value })}
                placeholder={isUz ? 'Nomi' : 'Название'}
                className="md:col-span-3 px-2 py-1.5 rounded-md text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
              <input
                type="text"
                value={field.instruction || ''}
                onChange={(e) => handleUpdateField(idx, { instruction: e.target.value })}
                placeholder={isUz ? "AI uchun qisqa yo'riqnoma..." : 'Подсказка для AI (что извлечь)...'}
                className="md:col-span-6 px-2 py-1.5 rounded-md text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
              <div className="md:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRemoveField(idx)}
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
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder={
              isUz
                ? "Masalan: narxlarni doim AQSh dollarida ko'rsatish, menejer ismini yozish..."
                : 'Например: всегда указывать валюту, фиксировать срок рассрочки и номер филиала...'
            }
            className="w-full p-2.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-purple-500 focus:outline-none resize-y"
          />
        </div>
      </div>

      {/* Webhook card */}
      {data?.webhookUrl && (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Webhook size={14} className="text-indigo-600 dark:text-indigo-400" />
              <span>{isUz ? 'AmoCRM Webhook URL' : 'Webhook URL для AmoCRM'}</span>
            </div>
            <button
              type="button"
              disabled={saveMut.isPending}
              onClick={() => saveMut.mutate({ regenerateSecret: true })}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={11} />
              <span>{isUz ? 'Kalitni yangilash' : 'Сменить секрет'}</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={data.webhookUrl}
              className="flex-1 px-2.5 py-2 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            />
            <button
              type="button"
              onClick={handleCopyWebhook}
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {copiedWebhook ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedWebhook ? (isUz ? 'Nusxalandi' : 'Скопировано') : isUz ? 'Nusxalash' : 'Копировать'}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {isUz
              ? "AmoCRM (Sozlamalar → Integratsiyalar → Webhooks) bo'limida yoqing: "
              : 'В AmoCRM (Настройки → Интеграции → Webhooks) включите события: '}
            <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-900 text-[10px]">note_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-900 text-[10px]">add_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-900 text-[10px]">update_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-900 text-[10px]">status_lead</code>.
          </p>
        </div>
      )}

      {/* Explicit save button for Call Pins settings (does not submit parent form) */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-[11px] text-slate-400 dark:text-slate-500">
          {isUz
            ? "Modulni yoqish/o'chirish va ko'rinish darajasi pastdagi umumiy «Saqlash» tugmasi bilan saqlanadi."
            : 'Статус включения и видимость модуля сохраняются общей кнопкой «Сохранить» внизу окна.'}
        </span>
        <button
          type="button"
          disabled={saveMut.isPending}
          onClick={handleSave}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
        >
          {saveMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
          <span>{isUz ? 'Shablonni saqlash' : 'Сохранить параметры'}</span>
        </button>
      </div>
    </div>
  );
}
