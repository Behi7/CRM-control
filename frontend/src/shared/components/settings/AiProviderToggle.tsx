import { Bot, Sparkles } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import type { InputSourceMode } from './InputSourceToggle';

export type AiProvider = 'gemini' | 'openai';

export interface AiProviderToggleProps {
  value: AiProvider;
  onChange: (value: AiProvider) => void;
  inputSource: InputSourceMode;
  hasOpenaiKey: boolean;
  label?: string;
  description?: string;
}

export default function AiProviderToggle({
  value,
  onChange,
  inputSource,
  hasOpenaiKey,
  label,
  description,
}: AiProviderToggleProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  const isTranscript = inputSource === 'transcript';
  const gptDisabled = !isTranscript || !hasOpenaiKey;

  const gptDisabledHint = !isTranscript
    ? isUz
      ? 'GPT faqat transkript rejimida ishlaydi'
      : 'GPT доступен только в режиме транскрипта'
    : isUz
      ? "Avval «Umumiy» bo'limida OpenAI API Key ni saqlang"
      : 'Сначала сохраните или введите OpenAI API Key в разделе «Общие»';

  const resolvedLabel = label || (isUz ? 'AI provayderi' : 'Провайдер AI');
  const resolvedDesc =
    description ||
    (value === 'openai'
      ? isUz
        ? "Transkript tahlili OpenAI (GPT) orqali bajariladi."
        : 'Анализ транскрипта выполняется через OpenAI (GPT).'
      : isUz
        ? 'Tahlil Google Gemini orqali bajariladi.'
        : 'Анализ выполняется через Google Gemini.');

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
        {value === 'openai' ? (
          <Bot size={14} className="text-indigo-600 dark:text-indigo-400" />
        ) : (
          <Sparkles size={14} className="text-indigo-600 dark:text-indigo-400" />
        )}
        <span>{resolvedLabel}</span>
      </div>

      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
        <button
          type="button"
          onClick={() => onChange('gemini')}
          className={`h-8 px-2.5 rounded-md text-xs font-medium transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
            value === 'gemini'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Sparkles size={13} />
          <span>Gemini</span>
        </button>

        <button
          type="button"
          disabled={gptDisabled}
          title={gptDisabled ? gptDisabledHint : undefined}
          onClick={() => {
            if (!gptDisabled) onChange('openai');
          }}
          className={`h-8 px-2.5 rounded-md text-xs font-medium transition-all inline-flex items-center justify-center gap-1.5 ${
            gptDisabled
              ? 'opacity-50 cursor-not-allowed text-slate-500 dark:text-slate-500'
              : value === 'openai'
                ? 'bg-indigo-600 text-white shadow-xs cursor-pointer'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer'
          }`}
        >
          <Bot size={13} />
          <span>GPT</span>
        </button>
      </div>

      {gptDisabled ? (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          {gptDisabledHint}
        </p>
      ) : (
        <p className="text-[11px] text-slate-400 dark:text-slate-500">
          {resolvedDesc}
        </p>
      )}
    </div>
  );
}
