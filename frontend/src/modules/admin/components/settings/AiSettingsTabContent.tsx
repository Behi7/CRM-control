import {
  CalendarClock,
  Cpu,
  ExternalLink,
  LayoutTemplate,
  Network,
  Pin,
  Send,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { LiveSaveBadge } from '@/shared/components/settings';
import type { AiSettingsResponse } from '@/modules/admin/api/admin.api';
import CallPinsSettingsSection from '@/modules/call_pins/components/CallPinsSettingsSection';
import TopicsSection from '@/modules/telegram_bots/components/TopicsSection';
import type { CallPinInputSource } from '@/modules/call_pins/api/callPins.api';
import AnomaliesSettingsTab from './AnomaliesSettingsTab';
import ChatAiTab from './ChatAiTab';
import GeneralAiTab from './GeneralAiTab';
import ModuleStatusCard from './ModuleStatusCard';
import QcSettingsTab from './QcSettingsTab';
import TranscriptionSettingsTab from './TranscriptionSettingsTab';
import type { AiSettingsDraft, ModuleTabId } from './types';

interface AiSettingsTabContentProps {
  accountId: number;
  activeTab: ModuleTabId;
  qcSubTab: 'settings' | 'rules' | 'tree';
  onQcSubTabChange: (tab: 'settings' | 'rules' | 'tree') => void;
  draft: AiSettingsDraft;
  patchDraft: (patch: Partial<AiSettingsDraft>) => void;
  settingsData?: AiSettingsResponse;
  pipelines: Array<{ id: number; name: string }>;
  pipelinesLoading: boolean;
  hasOpenaiToken: boolean;
  hasOpenaiKey: boolean;
  qcTreeIsDirty: boolean;
  isTesting: boolean;
  testResult: { ok: boolean; message: string } | null;
  onTestConnection: () => void;
  isTestingOpenai: boolean;
  openaiTestResult: { ok: boolean; message: string } | null;
  onTestOpenaiConnection: () => void;
  onQcInputSourceChange: (next: 'audio' | 'transcript') => void;
  onCallPinsInputSourceChange: (next: CallPinInputSource) => void;
  onToggleTranscription: () => void;
  onNavigate: (path: string) => void;
  onOpenWebhook?: () => void;
}

export default function AiSettingsTabContent({
  accountId,
  activeTab,
  qcSubTab,
  onQcSubTabChange,
  draft,
  patchDraft,
  settingsData,
  pipelines,
  pipelinesLoading,
  hasOpenaiToken,
  hasOpenaiKey,
  qcTreeIsDirty,
  isTesting,
  testResult,
  onTestConnection,
  isTestingOpenai,
  openaiTestResult,
  onTestOpenaiConnection,
  onQcInputSourceChange,
  onCallPinsInputSourceChange,
  onToggleTranscription,
  onNavigate,
  onOpenWebhook,
}: AiSettingsTabContentProps) {
  const { t } = useLanguage();

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-5 lg:p-6 bg-slate-50/40 dark:bg-slate-950/30 space-y-5">
      {activeTab === 'general' && (
        <GeneralAiTab
          enabled={draft.enabled}
          onToggleEnabled={() => patchDraft({ enabled: !draft.enabled })}
          model={draft.model}
          onModelChange={(model) => patchDraft({ model })}
          token={draft.token}
          onTokenChange={(token) => patchDraft({ token })}
          hasToken={Boolean(settingsData?.hasToken)}
          companyContext={draft.companyContext}
          onCompanyContextChange={(companyContext) => patchDraft({ companyContext })}
          isTesting={isTesting}
          testResult={testResult}
          onTestConnection={onTestConnection}
          openaiToken={draft.openaiToken}
          onOpenaiTokenChange={(openaiToken) => patchDraft({ openaiToken })}
          hasOpenaiToken={hasOpenaiToken}
          isTestingOpenai={isTestingOpenai}
          openaiTestResult={openaiTestResult}
          onTestOpenaiConnection={onTestOpenaiConnection}
        />
      )}

      {activeTab === 'chat' && (
        <ChatAiTab
          baseModel={draft.model}
          enabled={draft.chatEnabled}
          onToggleEnabled={() => patchDraft({ chatEnabled: !draft.chatEnabled })}
          visibility={draft.chatVisibility}
          onVisibilityChange={(chatVisibility) => patchDraft({ chatVisibility })}
          model={draft.chatModel}
          onModelChange={(chatModel) => patchDraft({ chatModel })}
          thinkingLevel={draft.chatThinkingLevel}
          onThinkingLevelChange={(chatThinkingLevel) => patchDraft({ chatThinkingLevel })}
          systemPrompt={draft.chatSystemPrompt}
          onSystemPromptChange={(chatSystemPrompt) => patchDraft({ chatSystemPrompt })}
        />
      )}

      {activeTab === 'transcription' && (
        <TranscriptionSettingsTab
          accountId={accountId}
          onNavigate={onNavigate}
          enabled={draft.transcriptionEnabled}
          onToggleEnabled={onToggleTranscription}
          visibility={draft.transcriptionVisibility}
          onVisibilityChange={(transcriptionVisibility) => patchDraft({ transcriptionVisibility })}
          activatedAt={settingsData?.transcriptionActivatedAt ?? null}
          resetActivatedAt={draft.transcriptionResetActivatedAt}
          onResetActivatedAtChange={(transcriptionResetActivatedAt) =>
            patchDraft({ transcriptionResetActivatedAt })
          }
          minDurationSec={draft.transcriptionMinDurationSec}
          onMinDurationSecChange={(transcriptionMinDurationSec) =>
            patchDraft({ transcriptionMinDurationSec })
          }
          maxDurationSec={draft.transcriptionMaxDurationSec}
          onMaxDurationSecChange={(transcriptionMaxDurationSec) =>
            patchDraft({ transcriptionMaxDurationSec })
          }
          disabledPipelineIds={draft.transcriptionDisabledPipelineIds}
          onDisabledPipelineIdsChange={(transcriptionDisabledPipelineIds) =>
            patchDraft({ transcriptionDisabledPipelineIds })
          }
          pipelines={pipelines}
          pipelinesLoading={pipelinesLoading}
          model={draft.transcriptionModel}
          onModelChange={(transcriptionModel) => patchDraft({ transcriptionModel })}
          retranscribeModel={draft.transcriptionRetranscribeModel}
          onRetranscribeModelChange={(transcriptionRetranscribeModel) =>
            patchDraft({ transcriptionRetranscribeModel })
          }
          mode={draft.transcriptionMode}
          onModeChange={(transcriptionMode) => patchDraft({ transcriptionMode })}
          languageCodes={draft.transcriptionLanguageCodes}
          onLanguageCodesChange={(transcriptionLanguageCodes) =>
            patchDraft({ transcriptionLanguageCodes })
          }
          autoVocabFromCrm={draft.transcriptionAutoVocabFromCrm}
          onAutoVocabFromCrmChange={(transcriptionAutoVocabFromCrm) =>
            patchDraft({ transcriptionAutoVocabFromCrm })
          }
          customVocabText={draft.transcriptionCustomVocabText}
          onCustomVocabTextChange={(transcriptionCustomVocabText) =>
            patchDraft({ transcriptionCustomVocabText })
          }
        />
      )}

      {activeTab === 'qc' && (
        <QcSettingsTab
          accountId={accountId}
          onNavigate={onNavigate}
          baseModel={draft.model}
          subTab={qcSubTab}
          onSubTabChange={onQcSubTabChange}
          enabled={draft.qcEnabled}
          onToggleEnabled={() => patchDraft({ qcEnabled: !draft.qcEnabled })}
          visibility={draft.qcVisibility}
          onVisibilityChange={(qcVisibility) => patchDraft({ qcVisibility })}
          model={draft.qcModel}
          onModelChange={(qcModel) => patchDraft({ qcModel })}
          aiProvider={draft.qcAiProvider}
          onAiProviderChange={(qcAiProvider) => patchDraft({ qcAiProvider })}
          hasOpenaiKey={hasOpenaiKey}
          minDuration={draft.minDuration}
          onMinDurationChange={(minDuration) => patchDraft({ minDuration })}
          maxDuration={draft.maxDuration}
          onMaxDurationChange={(maxDuration) => patchDraft({ maxDuration })}
          systemPrompt={draft.qcSystemPrompt}
          onSystemPromptChange={(qcSystemPrompt) => patchDraft({ qcSystemPrompt })}
          disabledPipelineIds={draft.disabledPipelineIds}
          onDisabledPipelineIdsChange={(disabledPipelineIds) =>
            patchDraft({ disabledPipelineIds })
          }
          inputSource={draft.qcInputSource}
          onInputSourceChange={onQcInputSourceChange}
          transcriptionEnabled={draft.transcriptionEnabled}
          pipelines={pipelines}
          pipelinesLoading={pipelinesLoading}
          treeEnabled={draft.qcTreeEnabled}
          onTreeEnabledChange={(qcTreeEnabled) => patchDraft({ qcTreeEnabled })}
          treeAiProvider={draft.qcTreeAiProvider}
          onTreeAiProviderChange={(qcTreeAiProvider) => patchDraft({ qcTreeAiProvider })}
          treeAiModel={draft.qcTreeAiModel}
          onTreeAiModelChange={(qcTreeAiModel) => patchDraft({ qcTreeAiModel })}
          treeSchedule={draft.qcTreeSchedule}
          onTreeScheduleChange={(qcTreeSchedule) => patchDraft({ qcTreeSchedule })}
          treeLanguage={draft.qcTreeLanguage}
          onTreeLanguageChange={(qcTreeLanguage) => patchDraft({ qcTreeLanguage })}
          treeLastRunAt={settingsData?.qcTreeLastRunAt}
          treeIsDirty={qcTreeIsDirty}
        />
      )}

      {activeTab === 'anomalies' && (
        <AnomaliesSettingsTab
          baseModel={draft.model}
          enabled={draft.anomalyEnabled}
          onToggleEnabled={() => patchDraft({ anomalyEnabled: !draft.anomalyEnabled })}
          visibility={draft.anomalyVisibility}
          onVisibilityChange={(anomalyVisibility) => patchDraft({ anomalyVisibility })}
          model={draft.anomalyModel}
          onModelChange={(anomalyModel) => patchDraft({ anomalyModel })}
          lossReasonFieldId={draft.lossReasonFieldId}
          onLossReasonFieldIdChange={(lossReasonFieldId) => patchDraft({ lossReasonFieldId })}
          ignoredReasons={draft.ignoredReasons}
          onIgnoredReasonsChange={(ignoredReasons) => patchDraft({ ignoredReasons })}
          systemPrompt={draft.anomalySystemPrompt}
          onSystemPromptChange={(anomalySystemPrompt) => patchDraft({ anomalySystemPrompt })}
          customFields={settingsData?.customFields || []}
        />
      )}

      {activeTab === 'predictions' && (
        <ModuleStatusCard
          icon={<Cpu size={18} />}
          title={t('ai_tab_predictions')}
          description={t('ai_module_predictions_desc')}
          enabled={draft.predictionsEnabled}
          onToggle={() => patchDraft({ predictionsEnabled: !draft.predictionsEnabled })}
          visibilityLevel={draft.predictionsVisibility}
          onVisibilityChange={(predictionsVisibility) => patchDraft({ predictionsVisibility })}
          activeText={t('ai_status_active')}
          disabledText={t('ai_status_disabled')}
          disabledNotice={t('ai_module_disabled_hint')}
        />
      )}

      {activeTab === 'crm_nodes' && (
        <ModuleStatusCard
          icon={<Network size={18} />}
          title={t('ai_tab_crm_nodes')}
          description={t('ai_module_crm_nodes_desc')}
          enabled={draft.crmNodesEnabled}
          onToggle={() => patchDraft({ crmNodesEnabled: !draft.crmNodesEnabled })}
          visibilityLevel={draft.crmNodesVisibility}
          onVisibilityChange={(crmNodesVisibility) => patchDraft({ crmNodesVisibility })}
          activeText={t('ai_status_active')}
          disabledText={t('ai_status_disabled')}
          disabledNotice={t('ai_module_disabled_hint')}
        />
      )}

      {activeTab === 'telegram_bots' && (
        <div className="space-y-5">
          <ModuleStatusCard
            icon={<Send size={18} />}
            title={t('ai_tab_telegram_bots')}
            description={t('ai_module_telegram_bots_desc')}
            enabled={draft.telegramBotsEnabled}
            onToggle={() => patchDraft({ telegramBotsEnabled: !draft.telegramBotsEnabled })}
            visibilityLevel={draft.telegramBotsVisibility}
            onVisibilityChange={(telegramBotsVisibility) => patchDraft({ telegramBotsVisibility })}
            activeText={t('ai_status_active')}
            disabledText={t('ai_status_disabled')}
            disabledNotice={t('ai_module_disabled_hint')}
          />

          <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate(`/admin/telegram-bots/${accountId}?tab=cards`)}
                className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LayoutTemplate size={13} className="text-indigo-600 dark:text-indigo-400" />
                <span>{t('settings_open_tg_cards')}</span>
                <ExternalLink size={12} className="text-slate-400" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/admin/telegram-bots/${accountId}?tab=schedules`)}
                className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <CalendarClock size={13} className="text-indigo-600 dark:text-indigo-400" />
                <span>{t('settings_open_tg_schedules')}</span>
                <ExternalLink size={12} className="text-slate-400" />
              </button>
            </div>
            <LiveSaveBadge />
          </div>

          <TopicsSection accountId={accountId} />
        </div>
      )}

      {activeTab === 'call_pins' && (
        <div className="space-y-5">
          <ModuleStatusCard
            icon={<Pin size={18} />}
            title={t('ai_tab_call_pins')}
            description={t('ai_module_call_pins_desc')}
            enabled={draft.callPinsEnabled}
            onToggle={() => patchDraft({ callPinsEnabled: !draft.callPinsEnabled })}
            visibilityLevel={draft.callPinsVisibility}
            onVisibilityChange={(callPinsVisibility) => patchDraft({ callPinsVisibility })}
            activeText={t('ai_status_active')}
            disabledText={t('ai_status_disabled')}
            disabledNotice={t('ai_module_disabled_hint')}
          />

          <CallPinsSettingsSection
            mode="admin"
            inputSource={draft.callPinsInputSource}
            onInputSourceChange={onCallPinsInputSourceChange}
            minDurationSec={draft.callPinsMinDurationSec}
            onMinDurationSecChange={(callPinsMinDurationSec) =>
              patchDraft({ callPinsMinDurationSec })
            }
            transcriptionEnabled={draft.transcriptionEnabled}
            aiModel={draft.callPinsAiModel}
            onAiModelChange={(callPinsAiModel) => patchDraft({ callPinsAiModel })}
            aiProvider={draft.callPinsAiProvider}
            onAiProviderChange={(callPinsAiProvider) => patchDraft({ callPinsAiProvider })}
            hasOpenaiKey={hasOpenaiKey}
            effectiveAiModel={
              settingsData?.callPinsEffectiveAiModel || draft.model || 'gemini-2.5-flash'
            }
            hasWebhookSecret={settingsData?.hasWebhookSecret}
            onOpenWebhook={onOpenWebhook}
            onOpenModuleSettings={() => onNavigate(`/admin/call-pins/${accountId}?tab=settings`)}
          />
        </div>
      )}
    </div>
  );
}
