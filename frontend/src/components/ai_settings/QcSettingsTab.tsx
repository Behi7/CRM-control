import { FileCheck, GitBranch, Headphones, Info, Loader2, RotateCcw } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import RulesSettingsTab from '@/modules/quality_control/components/RulesSettingsTab';
import AiProviderToggle, { type AiProvider } from './AiProviderToggle';
import InputSourceToggle, { type InputSourceMode } from './InputSourceToggle';
import ModuleStatusCard from './ModuleStatusCard';
import QcTreeSettingsSubTab, { type QcTreeSchedule } from './QcTreeSettingsSubTab';
import ToggleSwitch from './ToggleSwitch';
import { DEFAULT_QC_SYSTEM_PROMPT, type VisibilityLevel } from './types';

interface QcSettingsTabProps {
  accountId: number;
  baseModel: string;
  subTab: 'settings' | 'rules' | 'tree';
  onSubTabChange: (tab: 'settings' | 'rules' | 'tree') => void;
  enabled: boolean;
  onToggleEnabled: () => void;
  visibility: VisibilityLevel;
  onVisibilityChange: (v: VisibilityLevel) => void;
  model: string;
  onModelChange: (v: string) => void;
  aiProvider: AiProvider;
  onAiProviderChange: (v: AiProvider) => void;
  hasOpenaiKey: boolean;
  minDuration: number;
  onMinDurationChange: (v: number) => void;
  maxDuration: number;
  onMaxDurationChange: (v: number) => void;
  systemPrompt: string;
  onSystemPromptChange: (v: string) => void;
  disabledPipelineIds: number[];
  onDisabledPipelineIdsChange: (ids: number[]) => void;
  inputSource: InputSourceMode;
  onInputSourceChange: (v: InputSourceMode) => void;
  transcriptionEnabled: boolean;
  pipelines: Array<{ id: number; name: string }>;
  pipelinesLoading: boolean;
  treeEnabled: boolean;
  onTreeEnabledChange: (v: boolean) => void;
  treeAiProvider: AiProvider;
  onTreeAiProviderChange: (v: AiProvider) => void;
  treeAiModel: string;
  onTreeAiModelChange: (v: string) => void;
  treeSchedule: QcTreeSchedule;
  onTreeScheduleChange: (v: QcTreeSchedule) => void;
  treeLanguage: 'ru' | 'uz';
  onTreeLanguageChange: (v: 'ru' | 'uz') => void;
  treeLastRunAt?: string | null;
  treeIsDirty?: boolean;
}

export default function QcSettingsTab({
  accountId,
  baseModel,
  subTab,
  onSubTabChange,
  enabled,
  onToggleEnabled,
  visibility,
  onVisibilityChange,
  model,
  onModelChange,
  aiProvider,
  onAiProviderChange,
  hasOpenaiKey,
  minDuration,
  onMinDurationChange,
  maxDuration,
  onMaxDurationChange,
  systemPrompt,
  onSystemPromptChange,
  disabledPipelineIds,
  onDisabledPipelineIdsChange,
  inputSource,
  onInputSourceChange,
  transcriptionEnabled,
  pipelines,
  pipelinesLoading,
  treeEnabled,
  onTreeEnabledChange,
  treeAiProvider,
  onTreeAiProviderChange,
  treeAiModel,
  onTreeAiModelChange,
  treeSchedule,
  onTreeScheduleChange,
  treeLanguage,
  onTreeLanguageChange,
  treeLastRunAt,
  treeIsDirty,
}: QcSettingsTabProps) {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';

  const handleInputSourceChange = (next: InputSourceMode) => {
    onInputSourceChange(next);
    if (next === 'audio' && aiProvider === 'openai') {
      onAiProviderChange('gemini');
    }
  };

  const handleTogglePipeline = (pipeId: number, active: boolean) => {
    if (active) {
      onDisabledPipelineIdsChange(disabledPipelineIds.filter((id) => id !== pipeId));
    } else if (!disabledPipelineIds.includes(pipeId)) {
      onDisabledPipelineIdsChange([...disabledPipelineIds, pipeId]);
    }
  };

  return (
    <div className="space-y-5">
      <ModuleStatusCard
        icon={<Headphones size={18} />}
        title={t('ai_tab_qc')}
        description={t('ai_module_qc_desc')}
        enabled={enabled}
        onToggle={onToggleEnabled}
        visibilityLevel={visibility}
        onVisibilityChange={onVisibilityChange}
        activeText={t('ai_status_active')}
        disabledText={t('ai_status_disabled')}
        disabledNotice={t('ai_module_disabled_hint')}
      />

      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
        <button
          type="button"
          onClick={() => onSubTabChange('settings')}
          className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
            subTab === 'settings'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Headphones size={13} />
          <span>{t('ai_qc_subtab_settings')}</span>
        </button>
        <button
          type="button"
          onClick={() => onSubTabChange('rules')}
          className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
            subTab === 'rules'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <FileCheck size={13} />
          <span>{t('ai_qc_subtab_rules')}</span>
        </button>
        <button
          type="button"
          onClick={() => onSubTabChange('tree')}
          className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
            subTab === 'tree'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <GitBranch size={13} />
          <span>{isUz ? 'Xatolar mavzulari' : 'Темы ошибок'}</span>
        </button>
      </div>

      {subTab === 'settings' ? (
        <div className="space-y-5">
          <div className="ui-card p-5 space-y-4">
            <AiProviderToggle
              value={aiProvider}
              onChange={onAiProviderChange}
              inputSource={inputSource}
              hasOpenaiKey={hasOpenaiKey}
            />

            <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {aiProvider === 'openai'
                  ? isUz
                    ? 'OpenAI modeli (ixtiyoriy)'
                    : 'Модель OpenAI (необязательно)'
                  : t('ai_qc_model_label')}
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => onModelChange(e.target.value)}
                placeholder={
                  aiProvider === 'openai'
                    ? 'gpt-6-luna'
                    : baseModel
                      ? `${isUz ? 'Asosiy sozlamalardan' : 'По умолчанию из общих'}: ${baseModel}`
                      : 'gemini-2.5-flash'
                }
                className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                {aiProvider === 'openai'
                  ? isUz
                    ? "Transkript matnini baholash uchun OpenAI modeli. Bo‘sh qoldirilsa, gpt-6-luna ishlatiladi."
                    : 'Модель OpenAI для оценки текста транскрипта. Если оставить пустым, используется gpt-6-luna.'
                  : inputSource === 'transcript'
                    ? isUz
                      ? `Transkript matnini baholash modeli (transkribatsiya modelidan alohida). Bo'sh bo'lsa — asosiy model (${baseModel || 'gemini-2.5-flash'}).`
                      : `Модель для оценки текста транскрипта (отдельно от модели транскрибации). Если пусто — используется базовая (${baseModel || 'gemini-2.5-flash'}).`
                    : isUz
                      ? `Bo‘sh qoldirilsa, umumiy model (${baseModel || 'gemini-2.5-flash'}) ishlatiladi.`
                      : `Если оставить пустым, будет использоваться базовая модель из общих настроек (${baseModel || 'gemini-2.5-flash'}).`}
              </p>
            </div>

            <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
              <InputSourceToggle
                value={inputSource}
                onChange={handleInputSourceChange}
                transcriptionEnabled={transcriptionEnabled}
              />
              {enabled && inputSource === 'transcript' && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/30 text-[11px] leading-relaxed text-indigo-800 dark:text-indigo-200">
                  <Info size={14} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <span>
                    {isUz
                      ? "Qo'ng'iroqlarni davomiylik va voronkalar bo'yicha saralash transkribatsiya bosqichida bajariladi — bu yerda barcha tayyor transkriptlar baholanadi."
                      : 'Отбор звонков по длительности и воронкам выполняется на этапе транскрибации — здесь оцениваются все готовые транскрипты.'}
                  </span>
                </div>
              )}
            </div>

            {enabled && inputSource !== 'transcript' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200/80 dark:border-slate-800">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      {isUz ? 'Min. davomiylik (sek)' : 'Мин. длительность (сек)'}
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={3600}
                      value={minDuration}
                      onChange={(e) => onMinDurationChange(Number(e.target.value))}
                      className="ui-control w-full px-3 tabular-nums focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                    />
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      {isUz ? "Qisqa qo'ng'iroqlar o'tkaziladi" : 'Короткие звонки пропускаются'}
                    </span>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      {isUz ? 'Maks. davomiylik (sek)' : 'Макс. длительность (сек)'}
                    </label>
                    <input
                      type="number"
                      min={30}
                      max={7200}
                      value={maxDuration}
                      onChange={(e) => onMaxDurationChange(Number(e.target.value))}
                      className="ui-control w-full px-3 tabular-nums focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                    />
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      {isUz ? 'Tokenlarni tejash' : 'Защита бюджета токенов'}
                    </span>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
                  <div>
                    <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <GitBranch size={14} className="text-indigo-600 dark:text-indigo-400" />
                      {isUz ? "Qo'ng'iroqlar tahlili uchun voronkalar" : 'Воронки для анализа диалогов'}
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {isUz
                        ? "Kerakli voronkalarni yoqing yoki o'chiring. O'chirilgan voronkalardagi qo'ng'iroqlar tahlil qilinmaydi."
                        : 'Включайте или отключайте анализ звонков для конкретных воронок продаж. Звонки по сделкам из отключённых воронок пропускаются.'}
                    </p>
                  </div>

                  {pipelines.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">
                      {pipelinesLoading
                        ? (isUz ? 'Voronkalar yuklanmoqda...' : 'Загрузка списка воронок...')
                        : (isUz ? 'Voronkalar topilmadi' : 'Воронки не найдены')}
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
              </>
            )}
          </div>

          <div className="ui-card p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {t('ai_qc_system_prompt_label')}
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('ai_qc_system_prompt_desc')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSystemPromptChange(DEFAULT_QC_SYSTEM_PROMPT)}
                className="h-7 px-2.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <RotateCcw size={12} />
                <span>{t('ai_qc_system_prompt_reset')}</span>
              </button>
            </div>

            <textarea
              value={systemPrompt}
              onChange={(e) => onSystemPromptChange(e.target.value)}
              rows={11}
              placeholder={DEFAULT_QC_SYSTEM_PROMPT}
              className="w-full p-3 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono text-xs leading-relaxed bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
            />
          </div>
        </div>
      ) : subTab === 'tree' ? (
        <QcTreeSettingsSubTab
          accountId={accountId}
          baseModel={baseModel}
          hasOpenaiKey={hasOpenaiKey}
          enabled={treeEnabled}
          onEnabledChange={onTreeEnabledChange}
          aiProvider={treeAiProvider}
          onAiProviderChange={onTreeAiProviderChange}
          aiModel={treeAiModel}
          onAiModelChange={onTreeAiModelChange}
          schedule={treeSchedule}
          onScheduleChange={onTreeScheduleChange}
          language={treeLanguage}
          onLanguageChange={onTreeLanguageChange}
          lastRunAt={treeLastRunAt}
          isDirty={treeIsDirty}
        />
      ) : pipelinesLoading ? (
        <div className="ui-card py-12 flex items-center justify-center gap-2 text-slate-400 text-xs">
          <Loader2 size={18} className="animate-spin text-indigo-600" />
          <span>{t('loading')}</span>
        </div>
      ) : (
        <div className="space-y-4">
          {inputSource === 'transcript' && (
            <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/30 text-[11px] leading-relaxed text-indigo-800 dark:text-indigo-200">
              <Info size={14} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <span>
                {isUz
                  ? "«Transkript» rejimi: tekshiruv suhbat matni bo'yicha ketadi, shuning uchun intonatsiya, nutq tempi va ovoz emotsiyalari kamroq aniq baholanishi mumkin."
                  : 'Режим «Транскрипт»: проверка идёт по тексту диалога, поэтому критерии по интонации, темпу речи и эмоциям голоса могут оцениваться менее точно.'}
              </span>
            </div>
          )}
          <RulesSettingsTab accountId={accountId} pipelines={pipelines} />
        </div>
      )}
    </div>
  );
}
