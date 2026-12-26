import { Captions, Headphones } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';

export type InputSourceMode = 'audio' | 'transcript';

export interface InputSourceToggleProps {
  value: InputSourceMode;
  onChange: (value: InputSourceMode) => void;
  transcriptionEnabled: boolean;
  label?: string;
  description?: string;
}

export default function InputSourceToggle({
  value,
  onChange,
  transcriptionEnabled,
  label,
  description,
}: InputSourceToggleProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  const resolvedLabel = label || (isUz ? "Ma'lumot manbai" : 'Источник данных');
  const resolvedDesc =
    description ||
    (value === 'transcript'
      ? isUz
        ? "AI audio o'rniga tayyor transkript matnini tahlil qiladi."
        : 'AI анализирует готовый текст транскрипта вместо прямой загрузки аудио.'
      : isUz
        ? "AI qo'ng'iroq audiosini to'g'ridan-to'g'ri tinglab tahlil qiladi."
        : 'AI напрямую анализирует аудиозапись звонка.');

  const transcriptDisabledHint = isUz
    ? 'Avval transkribatsiya modulini yoqing'
    : 'Сначала включите транскрибацию';

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
        {value === 'transcript' ? (
          <Captions size={14} className="text-indigo-600 dark:text-indigo-400" />
        ) : (
          <Headphones size={14} className="text-indigo-600 dark:text-indigo-400" />
        )}
        <span>{resolvedLabel}</span>
      </div>

      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
        <button
          type="button"
          onClick={() => onChange('audio')}
          className={`h-8 px-2.5 rounded-md text-xs font-medium transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
            value === 'audio'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Headphones size={13} />
          <span>{isUz ? "To'g'ridan-to'g'ri audio" : 'Прямое аудио'}</span>
        </button>

        <button
          type="button"
          disabled={!transcriptionEnabled}
          title={!transcriptionEnabled ? transcriptDisabledHint : undefined}
          onClick={() => {
            if (transcriptionEnabled) onChange('transcript');
          }}
          className={`h-8 px-2.5 rounded-md text-xs font-medium transition-all inline-flex items-center justify-center gap-1.5 ${
            !transcriptionEnabled
              ? 'opacity-50 cursor-not-allowed text-slate-500 dark:text-slate-500'
              : value === 'transcript'
                ? 'bg-indigo-600 text-white shadow-xs cursor-pointer'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer'
          }`}
        >
          <Captions size={13} />
          <span>{isUz ? 'Transkript' : 'Транскрипт'}</span>
        </button>
      </div>

      {!transcriptionEnabled ? (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          {transcriptDisabledHint}
        </p>
      ) : (
        <p className="text-[11px] text-slate-400 dark:text-slate-500">
          {resolvedDesc}
        </p>
      )}
    </div>
  );
}
