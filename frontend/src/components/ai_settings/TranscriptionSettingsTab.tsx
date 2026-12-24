import { Captions, Clock, GitBranch, RotateCcw } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import ModuleStatusCard from './ModuleStatusCard';
import ToggleSwitch from './ToggleSwitch';
import type { VisibilityLevel } from './types';

export interface TranscriptionSettingsTabProps {
  enabled: boolean;
  onToggleEnabled: () => void;
  visibility: VisibilityLevel;
  onVisibilityChange: (v: VisibilityLevel) => void;
  activatedAt: string | null;
  resetActivatedAt: boolean;
  onResetActivatedAtChange: (v: boolean) => void;
  minDurationSec: number;
  onMinDurationSecChange: (v: number) => void;
  maxDurationSec: number;
  onMaxDurationSecChange: (v: number) => void;
  disabledPipelineIds: number[];
  onDisabledPipelineIdsChange: (ids: number[]) => void;
  pipelines: Array<{ id: number; name: string }>;
  pipelinesLoading: boolean;
  model: string;
  onModelChange: (v: string) => void;
  retranscribeModel: string;
  onRetranscribeModelChange: (v: string) => void;
  mode: 'VERBATIM' | 'SMART';
  onModeChange: (v: 'VERBATIM' | 'SMART') => void;
  languageCodes: string[];
  onLanguageCodesChange: (codes: string[]) => void;
  autoVocabFromCrm: boolean;
  onAutoVocabFromCrmChange: (v: boolean) => void;
  customVocabText: string;
  onCustomVocabTextChange: (v: string) => void;
}

const LANGUAGE_OPTIONS = [
  { code: 'ru-RU', label: 'Русский (ru-RU)' },
  { code: 'uz-UZ', label: "O'zbekcha (uz-UZ)" },
];

const MODEL_SUGGESTIONS = [
  'gemini-transcribe-1',
  'gemini-3.8-flash',
  'gemini-3.5-transcribe',
];

export function parseCustomVocabulary(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n,]+/)) {
    const term = part.trim();
    if (!term) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length >= 1000) break;
  }
  return out;
}

function formatActivatedAt(iso: string | null, isUz: boolean): string {
  if (!iso) return isUz ? 'O‘rnatilmagan' : 'Не задана';
  try {
    return new Date(iso).toLocaleString(isUz ? 'uz-UZ' : 'ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function TranscriptionSettingsTab({
  enabled,
  onToggleEnabled,
  visibility,
  onVisibilityChange,
  activatedAt,
  resetActivatedAt,
  onResetActivatedAtChange,
  minDurationSec,
  onMinDurationSecChange,
  maxDurationSec,
  onMaxDurationSecChange,
  disabledPipelineIds,
  onDisabledPipelineIdsChange,
  pipelines,
  pipelinesLoading,
  model,
  onModelChange,
  retranscribeModel,
  onRetranscribeModelChange,
  mode,
  onModeChange,
  languageCodes,
  onLanguageCodesChange,
  autoVocabFromCrm,
  onAutoVocabFromCrmChange,
  customVocabText,
  onCustomVocabTextChange,
}: TranscriptionSettingsTabProps) {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';

  const vocabCount = parseCustomVocabulary(customVocabText).length;

  const handleTogglePipeline = (pipeId: number, active: boolean) => {
    if (active) {
      onDisabledPipelineIdsChange(disabledPipelineIds.filter((id) => id !== pipeId));
    } else if (!disabledPipelineIds.includes(pipeId)) {
      onDisabledPipelineIdsChange([...disabledPipelineIds, pipeId]);
    }
  };

  const handleToggleLang = (code: string) => {
    if (languageCodes.includes(code)) {
      const next = languageCodes.filter((c) => c !== code);
      if (next.length > 0) onLanguageCodesChange(next);
    } else {
      onLanguageCodesChange([...languageCodes, code]);
    }
  };

  return (
    <div className="space-y-5">
      <ModuleStatusCard
        icon={<Captions size={18} />}
        title={t('ai_tab_transcription')}
        description={t('ai_module_transcription_desc')}
        enabled={enabled}
        onToggle={onToggleEnabled}
        visibilityLevel={visibility}
        onVisibilityChange={onVisibilityChange}
        activeText={t('ai_status_active')}
        disabledText={t('ai_status_disabled')}
        disabledNotice={t('ai_module_disabled_hint')}
      />

      {/* Start point readout */}
      <div className="ui-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Clock size={14} className="text-indigo-600 dark:text-indigo-400" />
            <span>{isUz ? 'Boshlanish nuqtasi' : 'Точка старта обработки'}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {isUz ? 'Joriy qiymat:' : 'Текущее значение:'}{' '}
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {formatActivatedAt(activatedAt, isUz)}
            </span>
          </p>
          {resetActivatedAt && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
              {isUz
                ? 'Saqlanganda boshlanish nuqtasi hozirgi vaqtga o‘rnatiladi.'
                : 'При сохранении точка старта будет сброшена на текущее время.'}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => onResetActivatedAtChange(!resetActivatedAt)}
          className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer shrink-0 ${
            resetActivatedAt
              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <RotateCcw size={13} />
          <span>
            {resetActivatedAt
              ? isUz ? 'Bekor qilish' : 'Отменить сброс'
              : isUz ? 'Hozirgi vaqtga qaytarish' : 'Сбросить точку старта на сейчас'}
          </span>
        </button>
      </div>

      {/* Models, Mode & Languages */}
      <div className="ui-card p-5 space-y-4">
        <datalist id="transcription-model-suggestions">
          {MODEL_SUGGESTIONS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {isUz ? 'Asosiy model' : 'Основная модель'}
            </label>
            <input
              type="text"
              list="transcription-model-suggestions"
              value={model}
              onChange={(e) => onModelChange(e.target.value)}
              placeholder="gemini-transcribe-1"
              className="ui-control w-full px-3 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {isUz
                ? "Yangi qo'ng'iroqlar uchun avtomatik ishlatiladi."
                : 'Используется автоматически для новых звонков.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {isUz ? 'Qayta transkripsiya / zaxira modeli' : 'Модель перетранскрипции / резерв'}
            </label>
            <input
              type="text"
              list="transcription-model-suggestions"
              value={retranscribeModel}
              onChange={(e) => onRetranscribeModelChange(e.target.value)}
              placeholder="gemini-3.8-flash"
              className="ui-control w-full px-3 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {isUz
                ? "Qo'ng'iroq kartasidagi qo'lda qayta ishlash va 503 xatosida avto-zaxira uchun."
                : 'Для ручной кнопки в карточке звонка и авторезерва при 503.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {isUz ? 'Rejim' : 'Режим расшифровки'}
            </label>
            <select
              value={mode}
              onChange={(e) => onModeChange(e.target.value as 'VERBATIM' | 'SMART')}
              className="ui-control w-full px-3 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            >
              <option value="VERBATIM">VERBATIM (дословно)</option>
              <option value="SMART">SMART (умная очистка)</option>
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {isUz
                ? "SMART parazit so'zlarni olib tashlaydi, lekin rollar va taymkodlarni o'chiradi. Qo'ng'iroqlar uchun VERBATIM yaxshiroq."
                : 'SMART убирает слова-паразиты, но отключает роли и таймкоды. Для звонков лучше VERBATIM.'}
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            {isUz ? 'Tanish tillari' : 'Языки распознавания'}
          </span>
          <div className="flex flex-wrap gap-3">
            {LANGUAGE_OPTIONS.map((opt) => {
              const checked = languageCodes.includes(opt.code);
              return (
                <label
                  key={opt.code}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleLang(opt.code)}
                    className="rounded accent-indigo-600 cursor-pointer"
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Duration limits */}
        <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {isUz ? 'Min. davomiylik (sek)' : 'Мин. длительность (сек)'}
              </label>
              <input
                type="number"
                min={1}
                max={3600}
                value={minDurationSec}
                onChange={(e) => onMinDurationSecChange(Number(e.target.value))}
                className="ui-control w-full px-3 tabular-nums focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {isUz ? 'Maks. davomiylik (sek)' : 'Макс. длительность (сек)'}
              </label>
              <input
                type="number"
                min={10}
                max={7200}
                value={maxDurationSec}
                onChange={(e) => onMaxDurationSecChange(Number(e.target.value))}
                className="ui-control w-full px-3 tabular-nums focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUz
              ? "Min. dan qisqa va maks. dan uzun qo'ng'iroqlar o'tkazib yuboriladi."
              : 'Короче мин. и длиннее макс. пропускаются, чтобы не тратить токены.'}
          </p>
        </div>

        {/* Pipeline exclusions */}
        <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
          <div>
            <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <GitBranch size={14} className="text-indigo-600 dark:text-indigo-400" />
              {isUz ? 'Transkripsiya uchun voronkalar' : 'Воронки для транскрипции'}
            </span>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isUz
                ? 'O‘chirilgan voronkalardagi qo‘ng‘iroqlar o‘tkazib yuboriladi.'
                : 'Звонки по сделкам из отключённых воронок пропускаются.'}
            </p>
          </div>
          {pipelines.length === 0 ? (
            <p className="text-xs text-slate-400 italic">
              {pipelinesLoading
                ? isUz ? 'Voronkalar yuklanmoqda...' : 'Загрузка списка воронок...'
                : isUz ? 'Voronkalar topilmadi' : 'Воронки не найдены'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {pipelines.map((pipe) => {
                const isPipeActive = !disabledPipelineIds.includes(pipe.id);
                return (
                  <div
                    key={pipe.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border transition-colors ${
                      isPipeActive
                        ? 'bg-slate-50/70 dark:bg-slate-800/50 border-indigo-200/70 dark:border-indigo-900/40'
                        : 'bg-slate-50/30 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800 opacity-65'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isPipeActive ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {pipe.name}
                      </span>
                    </div>
                    <ToggleSwitch
                      size="sm"
                      checked={isPipeActive}
                      label={pipe.name}
                      onChange={(checked) => handleTogglePipeline(pipe.id, checked)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Vocabulary */}
      <div className="ui-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {isUz ? 'CRM dan tanish uchun atamalar (brendlar va terminlar)' : 'Подсказки распознавания из CRM (бренды и термины)'}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isUz
                ? 'Menejer ismlari va kompaniya terminlarini avtomatik qo‘shish'
                : 'Подмешивает имена менеджеров, воронки и термины из CRM для точности распознавания'}
            </p>
          </div>
          <ToggleSwitch checked={autoVocabFromCrm} onChange={onAutoVocabFromCrmChange} />
        </div>

        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isUz ? "STT tanish uchun qo'shimcha atamalar (vergul yoki yangi qator)" : 'Доп. подсказки распознавания для STT (через запятую или с новой строки)'}
            </label>
            <span className={`text-[11px] tabular-nums font-medium ${vocabCount >= 1000 ? 'text-rose-500' : 'text-slate-500 dark:text-slate-400'}`}>
              {vocabCount} / 1000
            </span>
          </div>
          <textarea
            value={customVocabText}
            onChange={(e) => onCustomVocabTextChange(e.target.value)}
            rows={4}
            placeholder={isUz ? 'Mahsulot nomi, brend, atama...' : 'Название бренда, продукта, специфичный термин...'}
            className="w-full p-3 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs leading-relaxed bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
          />
        </div>
      </div>
    </div>
  );
}
