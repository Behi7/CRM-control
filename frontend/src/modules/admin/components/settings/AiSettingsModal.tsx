import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Loader2, SlidersHorizontal } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { SettingsModalShell, SettingsSaveBar } from '@/shared/components/settings';
import AiSettingsSidebar from './AiSettingsSidebar';
import AiSettingsTabContent from './AiSettingsTabContent';
import { useAiSettingsForm } from './useAiSettingsForm';
import type { AiSettingsModalProps, ModuleTabId } from './types';

export default function AiSettingsModal({
  accountId,
  subdomain = 'amoCRM',
  onClose,
  onOpenWebhook,
}: AiSettingsModalProps) {
  const navigate = useNavigate();
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';

  const [activeTab, setActiveTab] = useState<ModuleTabId>('general');
  const [qcSubTab, setQcSubTab] = useState<'settings' | 'rules' | 'tree'>('settings');

  const form = useAiSettingsForm(accountId);
  const { draft } = form;

  const handleNavigate = (path: string) => {
    onClose();
    navigate(path);
  };

  const statusContent =
    form.transcriptionAutoResetModules.length > 0 ? (
      <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
        <AlertCircle size={14} className="shrink-0" />
        <span>
          {isUz
            ? `Transkribatsiya o'chirilgani sababli «${form.transcriptionAutoResetModules.join(', ')}» manbai «audio» ga qaytarildi.`
            : `Источник данных для «${form.transcriptionAutoResetModules.join(', ')}» автоматически переключён на «Прямое аудио» (транскрибация выключена).`}
        </span>
      </span>
    ) : null;

  return (
    <SettingsModalShell
      icon={<SlidersHorizontal size={18} />}
      title={t('ai_settings_title', { subdomain })}
      subtitle={t('ai_settings_subtitle')}
      onClose={onClose}
      closeLabel={t('cancel')}
    >
      {form.isLoading ? (
        <div className="flex-1 flex items-center justify-center gap-2 text-slate-500 dark:text-slate-400 text-sm">
          <Loader2 size={22} className="animate-spin text-indigo-600" />
          <span>{t('loading')}</span>
        </div>
      ) : (
        <form onSubmit={form.handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            <AiSettingsSidebar
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              statuses={{
                general: { enabled: draft.enabled },
                chat: { enabled: draft.chatEnabled, visibility: draft.chatVisibility },
                transcription: {
                  enabled: draft.transcriptionEnabled,
                  visibility: draft.transcriptionVisibility,
                },
                qc: { enabled: draft.qcEnabled, visibility: draft.qcVisibility },
                anomalies: { enabled: draft.anomalyEnabled, visibility: draft.anomalyVisibility },
                call_pins: { enabled: draft.callPinsEnabled, visibility: draft.callPinsVisibility },
                predictions: {
                  enabled: draft.predictionsEnabled,
                  visibility: draft.predictionsVisibility,
                },
                crm_nodes: { enabled: draft.crmNodesEnabled, visibility: draft.crmNodesVisibility },
                telegram_bots: {
                  enabled: draft.telegramBotsEnabled,
                  visibility: draft.telegramBotsVisibility,
                },
              }}
            />

            <AiSettingsTabContent
              accountId={accountId}
              activeTab={activeTab}
              qcSubTab={qcSubTab}
              onQcSubTabChange={setQcSubTab}
              draft={draft}
              patchDraft={form.patchDraft}
              settingsData={form.settingsData}
              pipelines={form.pipelines}
              pipelinesLoading={form.pipelinesLoading}
              hasOpenaiToken={form.hasOpenaiToken}
              hasOpenaiKey={form.hasOpenaiKey}
              qcTreeIsDirty={form.qcTreeIsDirty}
              isTesting={form.isTesting}
              testResult={form.testResult}
              onTestConnection={form.handleTest}
              isTestingOpenai={form.isTestingOpenai}
              openaiTestResult={form.openaiTestResult}
              onTestOpenaiConnection={form.handleTestOpenaiConnection}
              onQcInputSourceChange={form.handleQcInputSourceChange}
              onCallPinsInputSourceChange={form.handleCallPinsInputSourceChange}
              onToggleTranscription={form.handleToggleTranscription}
              onNavigate={handleNavigate}
              onOpenWebhook={onOpenWebhook}
            />
          </div>

          <div className="px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
            <SettingsSaveBar
              submitType="submit"
              isDirty={form.isDirty}
              isSaving={form.isSaving}
              saveSuccess={form.saveSuccess}
              error={form.err}
              saveLabel={t('ai_save_btn')}
              savingLabel={t('ai_saving')}
              savedLabel={t('ai_saved_success')}
              statusContent={statusContent}
              secondaryAction={
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 text-[13px] font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  {t('cancel')}
                </button>
              }
            />
          </div>
        </form>
      )}
    </SettingsModalShell>
  );
}
