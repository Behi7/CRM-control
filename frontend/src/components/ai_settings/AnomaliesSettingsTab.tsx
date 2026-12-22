import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Filter,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import ModuleStatusCard from './ModuleStatusCard';
import { DEFAULT_ANOMALY_SYSTEM_PROMPT, type VisibilityLevel } from './types';

interface AnomaliesSettingsTabProps {
  baseModel: string;
  enabled: boolean;
  onToggleEnabled: () => void;
  visibility: VisibilityLevel;
  onVisibilityChange: (v: VisibilityLevel) => void;
  model: string;
  onModelChange: (v: string) => void;
  lossReasonFieldId: string;
  onLossReasonFieldIdChange: (v: string) => void;
  ignoredReasons: string[];
  onIgnoredReasonsChange: (next: string[]) => void;
  systemPrompt: string;
  onSystemPromptChange: (v: string) => void;
  customFields: any[];
}

export default function AnomaliesSettingsTab({
  baseModel,
  enabled,
  onToggleEnabled,
  visibility,
  onVisibilityChange,
  model,
  onModelChange,
  lossReasonFieldId,
  onLossReasonFieldIdChange,
  ignoredReasons,
  onIgnoredReasonsChange,
  systemPrompt,
  onSystemPromptChange,
  customFields,
}: AnomaliesSettingsTabProps) {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';
  const [customReasonInput, setCustomReasonInput] = useState('');

  const curField = customFields.find((cf: any) => String(cf.id) === String(lossReasonFieldId));
  const enumsList: string[] = (curField?.enums || []).map((e: any) => e.value);

  const handleSelectTypical = () => {
    const typical = enumsList.filter((val) => {
      const v = val.toLowerCase();
      return ['dubl', 'дубл', 'sifat', 'нецелев', 'xodim', 'тест', 'adash', 'ошиб', 'spam'].some((k) =>
        v.includes(k)
      );
    });
    onIgnoredReasonsChange(Array.from(new Set([...ignoredReasons, ...typical])));
  };

  const handleAddCustomReason = () => {
    const trimmed = customReasonInput.trim();
    if (trimmed && !ignoredReasons.includes(trimmed)) {
      onIgnoredReasonsChange([...ignoredReasons, trimmed]);
      setCustomReasonInput('');
    }
  };

  return (
    <div className="space-y-5">
      <ModuleStatusCard
        icon={<AlertTriangle size={18} />}
        title={t('ai_tab_anomalies')}
        description={t('ai_module_anomalies_desc')}
        enabled={enabled}
        onToggle={onToggleEnabled}
        visibilityLevel={visibility}
        onVisibilityChange={onVisibilityChange}
        activeText={t('ai_status_active')}
        disabledText={t('ai_status_disabled')}
        disabledNotice={t('ai_module_disabled_hint')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="ui-card p-5 space-y-2">
          <label className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Sparkles size={14} className="text-indigo-600 dark:text-indigo-400" />
            <span>{t('ai_anomalies_model_label')}</span>
          </label>
          <input
            type="text"
            value={model}
            onChange={(e) => onModelChange(e.target.value)}
            placeholder={
              baseModel
                ? `${isUz ? 'Asosiy sozlamalardan' : 'По умолчанию из общих'}: ${baseModel}`
                : 'gemini-2.5-flash'
            }
            className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUz
              ? `Bo‘sh qoldirilsa, umumiy model (${baseModel || 'gemini-2.5-flash'}) ishlatiladi.`
              : `Если оставить пустым, будет использоваться базовая модель из общих настроек (${baseModel || 'gemini-2.5-flash'}).`}
          </p>
        </div>

        <div className="ui-card p-5 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Filter size={14} className="text-indigo-600 dark:text-indigo-400" />
                <span>{t('ai_anomalies_loss_field_label')}</span>
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('ai_anomalies_loss_field_desc')}
              </p>
            </div>
            {lossReasonFieldId && (
              <span className="px-2 py-0.5 text-[10px] font-mono font-medium bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 rounded-md shrink-0 border border-indigo-200/80 dark:border-indigo-800/60">
                ID: {lossReasonFieldId}
              </span>
            )}
          </div>

          <select
            value={lossReasonFieldId}
            onChange={(e) => onLossReasonFieldIdChange(e.target.value)}
            className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          >
            <option value="">{t('ai_anomalies_loss_field_native')}</option>
            {customFields.map((cf: any) => {
              const isRecommended = ['rad', 'sabab', 'отказ', 'причин'].some((k) =>
                (cf.name || '').toLowerCase().includes(k)
              );
              return (
                <option key={cf.id} value={cf.id}>
                  {cf.name} {isRecommended ? `★ (${isUz ? 'Tavsiya etiladi' : 'Рекомендуется'})` : ''} [ID: {cf.id}, {cf.fieldType}]
                </option>
              );
            })}
          </select>
        </div>
      </div>

      <div className="ui-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-0.5">
            <label className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <ShieldCheck size={15} className="text-emerald-600 dark:text-emerald-400" />
              <span>{t('ai_anomalies_ignored_label')}</span>
            </label>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {t('ai_anomalies_ignored_desc')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSelectTypical}
              className="h-8 px-3 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles size={12} />
              <span>{t('ai_anomalies_ignored_select_all')}</span>
            </button>

            {ignoredReasons.length > 0 && (
              <button
                type="button"
                onClick={() => onIgnoredReasonsChange([])}
                className="h-8 px-3 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700/80 transition-colors cursor-pointer"
              >
                {t('ai_anomalies_ignored_clear')}
              </button>
            )}
          </div>
        </div>

        {enumsList.length === 0 ? (
          <div className="p-4 bg-slate-50/70 dark:bg-slate-800/40 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('ai_anomalies_ignored_empty')}
            </p>
            <div className="flex items-center gap-2 max-w-md mx-auto">
              <input
                type="text"
                value={customReasonInput}
                onChange={(e) => setCustomReasonInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomReason();
                  }
                }}
                placeholder={isUz ? 'Yangi sabab nomi...' : 'Название причины (например, Дубль)...'}
                className="ui-control flex-1 px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              />
              <button
                type="button"
                onClick={handleAddCustomReason}
                className="h-9 px-3.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg transition-colors cursor-pointer"
              >
                {isUz ? 'Qo‘shish' : 'Добавить'}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {enumsList.map((val) => {
              const isChecked = ignoredReasons.includes(val);
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() =>
                    onIgnoredReasonsChange(
                      isChecked ? ignoredReasons.filter((r) => r !== val) : [...ignoredReasons, val]
                    )
                  }
                  className={`p-3 rounded-lg border text-left flex items-start justify-between gap-2 transition-all cursor-pointer ${
                    isChecked
                      ? 'bg-amber-50/80 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700/80 ring-1 ring-amber-400/25'
                      : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <span
                      className={`text-xs font-medium block truncate ${
                        isChecked ? 'text-amber-900 dark:text-amber-200' : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {val}
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block">
                      {isChecked
                        ? (isUz ? 'Istisno qilingan (jarimasiz)' : 'Исключён (без штрафа)')
                        : (isUz ? 'Standart tekshiruv' : 'Учитывается при аудите')}
                    </span>
                  </div>
                  <div
                    className={`w-4 h-4 rounded flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                      isChecked
                        ? 'bg-amber-600 text-white'
                        : 'border border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {isChecked && <Check size={11} strokeWidth={3} />}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {ignoredReasons.length > 0 && (
          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
              {isUz ? 'Istisnolar:' : 'Исключено из вины менеджера:'}
            </span>
            {ignoredReasons.map((reason) => (
              <span
                key={reason}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60"
              >
                <span>{reason}</span>
                <button
                  type="button"
                  onClick={() => onIgnoredReasonsChange(ignoredReasons.filter((r) => r !== reason))}
                  className="text-amber-600 hover:text-amber-900 dark:hover:text-amber-100 cursor-pointer"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="ui-card p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-0.5">
            <label className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Sparkles size={14} className="text-indigo-600 dark:text-indigo-400" />
              <span>{isUz ? 'Raqamli tergovchi prompti (Anomaliyalar)' : 'Промпт цифрового следователя (Аномалии)'}</span>
            </label>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {isUz
                ? 'Yo‘qotilgan bitimlarni tahlil qilish, menejer aybini aniqlash va xulosalar chiqarish qoidalarini sozlang.'
                : 'Инструкции для нейросети по арбитражу слитых сделок, правилам определения вины и формированию рекомендаций РОПу.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onSystemPromptChange(DEFAULT_ANOMALY_SYSTEM_PROMPT)}
            className="h-7 px-2.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <RotateCcw size={12} />
            <span>{isUz ? 'Standart holatga qaytarish' : 'Сбросить на эталонный'}</span>
          </button>
        </div>

        <textarea
          rows={10}
          value={systemPrompt}
          onChange={(e) => onSystemPromptChange(e.target.value)}
          placeholder={DEFAULT_ANOMALY_SYSTEM_PROMPT}
          className="w-full p-3 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono text-xs leading-relaxed bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
        />
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {isUz
            ? 'Bo‘sh qoldirilsa, tizim standart etalon promptdan foydalanadi.'
            : 'Если оставить пустым, будет использоваться проверенный системный промпт по умолчанию.'}
        </p>
      </div>
    </div>
  );
}
