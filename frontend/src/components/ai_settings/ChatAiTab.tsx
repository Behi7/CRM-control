import { MessageSquare, RotateCcw } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import ModuleStatusCard from './ModuleStatusCard';
import {
  CHAT_MODEL_PRESETS,
  DEFAULT_CHAT_SYSTEM_PROMPT,
  type ChatThinkingLevel,
  type VisibilityLevel,
} from './types';

interface ChatAiTabProps {
  baseModel: string;
  enabled: boolean;
  onToggleEnabled: () => void;
  visibility: VisibilityLevel;
  onVisibilityChange: (v: VisibilityLevel) => void;
  model: string;
  onModelChange: (v: string) => void;
  thinkingLevel: ChatThinkingLevel;
  onThinkingLevelChange: (v: ChatThinkingLevel) => void;
  systemPrompt: string;
  onSystemPromptChange: (v: string) => void;
}

export default function ChatAiTab({
  baseModel,
  enabled,
  onToggleEnabled,
  visibility,
  onVisibilityChange,
  model,
  onModelChange,
  thinkingLevel,
  onThinkingLevelChange,
  systemPrompt,
  onSystemPromptChange,
}: ChatAiTabProps) {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';

  return (
    <div className="space-y-5">
      <ModuleStatusCard
        icon={<MessageSquare size={18} />}
        title={t('ai_tab_chat')}
        description={t('ai_module_chat_desc')}
        enabled={enabled}
        onToggle={onToggleEnabled}
        visibilityLevel={visibility}
        onVisibilityChange={onVisibilityChange}
        activeText={t('ai_status_active')}
        disabledText={t('ai_status_disabled')}
        disabledNotice={t('ai_module_disabled_hint')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="ui-card p-5 space-y-5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {t('ai_chat_model_label')}
            </label>
            <input
              type="text"
              value={model}
              onChange={(e) => onModelChange(e.target.value)}
              placeholder={
                baseModel
                  ? `${isUz ? 'Asosiy sozlamalardan' : 'По умолчанию из общих'}: ${baseModel}`
                  : 'gemini-3.8-flash'
              }
              className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            />
            <div className="mt-2.5 space-y-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                {t('ai_chat_model_presets_label')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CHAT_MODEL_PRESETS.map((preset) => {
                  const isActive = model.trim() === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onModelChange(preset)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
              {isUz
                ? `Bo‘sh qoldirilsa, umumiy model (${baseModel || 'gemini-3.8-flash'}) ishlatiladi.`
                : `Если оставить пустым, будет использоваться базовая модель из общих настроек (${baseModel || 'gemini-3.8-flash'}).`}
            </p>
          </div>

          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t('ai_chat_thinking_label')}
            </label>
            <div className="grid grid-cols-5 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
              {(
                [
                  { id: 'off', label: t('ai_thinking_off') },
                  { id: 'minimal', label: t('ai_thinking_minimal') },
                  { id: 'low', label: t('ai_thinking_low') },
                  { id: 'medium', label: t('ai_thinking_medium') },
                  { id: 'high', label: t('ai_thinking_high') },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onThinkingLevelChange(opt.id)}
                  title={opt.label}
                  className={`h-8 px-1.5 rounded-md text-[11px] font-medium transition-all cursor-pointer truncate ${
                    thinkingLevel === opt.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('ai_chat_thinking_desc')}
            </p>
          </div>
        </div>

        <div className="ui-card p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                {t('ai_chat_system_prompt_label')}
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t('ai_chat_system_prompt_desc')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSystemPromptChange(DEFAULT_CHAT_SYSTEM_PROMPT)}
              className="h-7 px-2.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw size={12} />
              <span>{t('ai_chat_system_prompt_reset')}</span>
            </button>
          </div>

          <textarea
            value={systemPrompt}
            onChange={(e) => onSystemPromptChange(e.target.value)}
            rows={11}
            placeholder={DEFAULT_CHAT_SYSTEM_PROMPT}
            className="w-full p-3 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono text-xs leading-relaxed bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
          />
        </div>
      </div>
    </div>
  );
}
