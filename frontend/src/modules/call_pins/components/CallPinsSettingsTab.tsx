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
import { useAuth } from '../../../auth/AuthContext';
import {
  callPinsApi,
  type CallPinOutputLanguage,
  type CallPinPreset,
  type CallPinTemplateField,
} from '../api/callPins.api';

interface CallPinsSettingsTabProps {
  accountId: number;
}

export default function CallPinsSettingsTab({ accountId }: CallPinsSettingsTabProps) {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const qc = useQueryClient();
  const isUz = lang === 'uz';
  const isAdmin = role === 'admin';

  const [isEnabled, setIsEnabled] = useState(false);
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
      setIsEnabled(settingsQuery.data.isEnabled);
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
      qc.invalidateQueries({ queryKey: ['sidebar-accounts'] });
      setSaveMsg({
        type: 'ok',
        text: isUz ? 'Sozlamalar saqlandi' : 'Настройки сохранены',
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

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedFields = templateFields
      .map((f) => ({
        key: f.key.trim().replace(/\s+/g, '_').toLowerCase(),
        label: f.label.trim(),
        instruction: (f.instruction || '').trim(),
      }))
      .filter((f) => f.key && f.label);

    saveMut.mutate({
      isEnabled,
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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex items-center justify-center gap-2 text-slate-500">
        <Loader2 size={20} className="animate-spin text-emerald-600" />
        <span className="text-sm">{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
      </div>
    );
  }

  const data = settingsQuery.data;
  const presets = data?.presets || [];

  return (
    <form onSubmit={handleSave} className="space-y-5">
      {saveMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border flex items-center gap-2 ${
            saveMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {saveMsg.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{saveMsg.text}</span>
        </div>
      )}

      {/* Main switches & language */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 cursor-pointer">
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {isUz ? 'Modul faol' : 'Модуль активен'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isUz
                  ? "Yangi qo'ng'iroqlardan avtomatik xulosa chiqarish"
                  : 'Автоматически разбирать новые звонки'}
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 cursor-pointer">
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {isUz ? 'AmoCRMga avtoyozish' : 'Автозапись в AmoCRM'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isUz
                  ? 'Tayyor xulosani darhol bitim kartasiga eslatma qilib yozish'
                  : 'Сразу добавлять готовый закреп примечанием в сделку'}
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={autoPostToCrm}
              onChange={(e) => setAutoPostToCrm(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 cursor-pointer"
            />
          </label>
        </div>

        {/* Output language 3-way selector */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            <Globe size={14} className="text-emerald-600 dark:text-emerald-400" />
            <span>{isUz ? 'Eslatma tili' : 'Язык готового закрепа'}</span>
          </div>
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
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
                disabled={!isAdmin}
                onClick={() => setOutputLanguage(opt.id)}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer disabled:opacity-60 ${
                  outputLanguage === opt.id
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUz
              ? "Auto rejimida AI suhbat tilini (rus yoki o'zbek lotin) avtomatik aniqlaydi."
              : 'В режиме Auto нейросеть сама определяет основной язык разговора (русский или узбекский латиницей).'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isUz ? "Minimal davomiylik (soniya)" : 'Мин. длительность звонка (сек)'}
            </label>
            <input
              type="number"
              min={5}
              max={600}
              disabled={!isAdmin}
              value={minDurationSec}
              onChange={(e) => setMinDurationSec(Number(e.target.value))}
              className="w-full p-2.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isUz ? 'AI model (ixtiyoriy)' : 'Модель Gemini (необязательно)'}
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              placeholder={`${isUz ? 'Standart' : 'По умолчанию'}: ${data?.effectiveAiModel || 'gemini-2.5-flash'}`}
              className="w-full p-2.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Niche Presets */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isUz ? 'Soha shablonlari (1 bosishda)' : 'Нишевые пресеты (в 1 клик)'}
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {presets.map((preset) => (
            <button
              key={preset.key}
              type="button"
              disabled={!isAdmin}
              onClick={() => handleApplyPreset(preset)}
              className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:border-emerald-400 dark:hover:border-emerald-600 text-left transition-all cursor-pointer disabled:opacity-60 space-y-1"
            >
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                {isUz ? preset.nameUz : preset.nameRu}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                {isUz ? preset.descriptionUz : preset.descriptionRu}
              </div>
              <div className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                {preset.fields.length} {isUz ? 'maydon' : 'полей'}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Editable templateFields */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isUz ? 'Kartochka maydonlari' : 'Поля шаблона закрепа'}
          </h3>
          {isAdmin && (
            <button
              type="button"
              onClick={handleAddField}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 flex items-center gap-1 cursor-pointer"
            >
              <Plus size={13} />
              <span>{isUz ? "Maydon qo'shish" : 'Добавить поле'}</span>
            </button>
          )}
        </div>

        <div className="space-y-2">
          {templateFields.map((field, idx) => (
            <div
              key={`${idx}-${field.key}`}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 items-center"
            >
              <input
                type="text"
                disabled={!isAdmin}
                value={field.key}
                onChange={(e) => handleUpdateField(idx, { key: e.target.value })}
                placeholder="key"
                className="md:col-span-2 p-2 rounded-lg text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
              />
              <input
                type="text"
                disabled={!isAdmin}
                value={field.label}
                onChange={(e) => handleUpdateField(idx, { label: e.target.value })}
                placeholder={isUz ? 'Nomi' : 'Название'}
                className="md:col-span-3 p-2 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
              />
              <input
                type="text"
                disabled={!isAdmin}
                value={field.instruction || ''}
                onChange={(e) => handleUpdateField(idx, { instruction: e.target.value })}
                placeholder={isUz ? "AI uchun qisqa yo'riqnoma..." : 'Подсказка для AI (что извлечь)...'}
                className="md:col-span-6 p-2 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
              />
              <div className="md:col-span-1 flex justify-end">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleRemoveField(idx)}
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="pt-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            {isUz ? "Qo'shimcha kompaniya qoidalari (RU/UZ/EN)" : 'Дополнительные правила для AI (RU/UZ/EN)'}
          </label>
          <textarea
            rows={3}
            disabled={!isAdmin}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder={
              isUz
                ? "Masalan: narxlarni doim AQSh dollarida ko'rsatish, menejer ismini yozish..."
                : 'Например: всегда выделять валюту, фиксировать срок рассрочки и номер филиала...'
            }
            className="w-full p-2.5 rounded-xl text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 resize-y"
          />
        </div>
      </div>

      {/* Webhook card (admin only) */}
      {isAdmin && data?.webhookUrl && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Webhook size={16} className="text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isUz ? 'AmoCRM Webhook URL' : 'Webhook URL для AmoCRM'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => saveMut.mutate({ regenerateSecret: true })}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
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
              className="flex-1 p-2.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            />
            <button
              type="button"
              onClick={handleCopyWebhook}
              className="px-3.5 py-2.5 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {copiedWebhook ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedWebhook ? (isUz ? 'Nusxalandi' : 'Скопировано') : isUz ? 'Nusxalash' : 'Копировать'}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {isUz
              ? "AmoCRM → Sozlamalar → Integratsiyalar → Webhooks bo'limida quyidagi hodisalarni yoqing: "
              : 'В AmoCRM (Настройки → Интеграции → Webhooks) включите события: '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">note_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">add_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">update_lead</code>,{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">status_lead</code>.
          </p>
        </div>
      )}

      {isAdmin && (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saveMut.isPending}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saveMut.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            <span>{isUz ? 'Sozlamalarni saqlash' : 'Сохранить настройки'}</span>
          </button>
        </div>
      )}
    </form>
  );
}
