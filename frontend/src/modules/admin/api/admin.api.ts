import { baseApi } from '../../../shared/api/base-client';
import type {
  CallPinInputSource,
  CallPinOutputLanguage,
  CallPinTemplateField,
} from '../../call_pins/api/callPins.api';

export interface CustomFieldDefinitionDto {
  id: string;
  name: string;
  code?: string | null;
  fieldType: string;
  enums?: Array<{ id: number; value: string; sort?: number }>;
}

export interface AiSettingsResponse {
  accountId: number;
  aiEnabled: boolean;
  aiModel: string;
  hasToken: boolean;
  hasOpenaiToken?: boolean;
  aiCompanyContext: string;
  chatEnabled?: boolean;
  chatVisibility?: number;
  chatAiModel?: string;
  chatThinkingLevel?: string;
  chatSystemPrompt?: string | null;
  qcEnabled?: boolean;
  qcVisibility?: number;
  qcAiModel?: string;
  qcMinDurationSec?: number;
  qcMaxDurationSec?: number;
  qcSystemPrompt?: string | null;
  qcDisabledPipelineIds?: number[];
  qcInputSource?: 'audio' | 'transcript';
  qcAiProvider?: 'gemini' | 'openai';
  qcTreeEnabled?: boolean;
  qcTreeAiProvider?: 'gemini' | 'openai';
  qcTreeAiModel?: string;
  qcTreePeriodDays?: 7 | 30 | 90;
  qcTreeSchedule?: 'manual' | '1d' | '7d' | '30d' | 'daily' | 'weekly' | 'monthly';
  qcTreeLanguage?: 'ru' | 'uz';
  qcTreeLastRunAt?: string | null;
  anomalyEnabled?: boolean;
  anomalyVisibility?: number;
  anomalyAiModel?: string;
  anomalyLossReasonFieldId?: string | null;
  anomalyIgnoredReasons?: string[];
  anomalySystemPrompt?: string | null;
  predictionsEnabled?: boolean;
  predictionsVisibility?: number;
  crmNodesEnabled?: boolean;
  crmNodesVisibility?: number;
  telegramBotsEnabled?: boolean;
  telegramBotsVisibility?: number;
  callPinsEnabled?: boolean;
  callPinsVisibility?: number;
  callPinsInputSource?: CallPinInputSource;
  callPinsAiProvider?: 'gemini' | 'openai';
  callPinsMinDurationSec?: number;
  callPinsAiModel?: string;
  callPinsEffectiveAiModel?: string;
  hasWebhookSecret?: boolean;
  transcriptionEnabled?: boolean;
  transcriptionVisibility?: number;
  transcriptionActivatedAt?: string | null;
  transcriptionMinDurationSec?: number;
  transcriptionMaxDurationSec?: number;
  transcriptionDisabledPipelineIds?: number[];
  transcriptionModel?: string;
  transcriptionRetranscribeModel?: string;
  transcriptionLanguageCodes?: string[];
  transcriptionCustomVocabulary?: string[];
  transcriptionAutoVocabFromCrm?: boolean;
  transcriptionMaxDiarizationSec?: number;
  transcriptionMode?: 'VERBATIM' | 'SMART';
  customFields?: CustomFieldDefinitionDto[];
}

export interface PatchAiSettingsDto {
  aiEnabled?: boolean;
  aiModel?: string;
  aiToken?: string;
  openaiToken?: string;
  aiCompanyContext?: string;
  chatEnabled?: boolean;
  chatVisibility?: number;
  chatAiModel?: string | null;
  chatThinkingLevel?: string;
  chatSystemPrompt?: string | null;
  qcEnabled?: boolean;
  qcVisibility?: number;
  qcAiModel?: string | null;
  qcMinDurationSec?: number;
  qcMaxDurationSec?: number;
  qcSystemPrompt?: string | null;
  qcDisabledPipelineIds?: number[];
  qcInputSource?: 'audio' | 'transcript';
  qcAiProvider?: 'gemini' | 'openai';
  qcTreeEnabled?: boolean;
  qcTreeAiProvider?: 'gemini' | 'openai';
  qcTreeAiModel?: string;
  qcTreePeriodDays?: 7 | 30 | 90;
  qcTreeSchedule?: 'manual' | '1d' | '7d' | '30d';
  qcTreeLanguage?: 'ru' | 'uz';
  anomalyEnabled?: boolean;
  anomalyVisibility?: number;
  anomalyAiModel?: string | null;
  anomalyLossReasonFieldId?: string | null;
  anomalyIgnoredReasons?: string[];
  anomalySystemPrompt?: string | null;
  predictionsEnabled?: boolean;
  predictionsVisibility?: number;
  crmNodesEnabled?: boolean;
  crmNodesVisibility?: number;
  telegramBotsEnabled?: boolean;
  telegramBotsVisibility?: number;
  callPinsEnabled?: boolean;
  callPinsVisibility?: number;
  callPinsAutoPostToCrm?: boolean;
  callPinsOutputLanguage?: CallPinOutputLanguage;
  callPinsInputSource?: CallPinInputSource;
  callPinsAiProvider?: 'gemini' | 'openai';
  callPinsMinDurationSec?: number;
  callPinsAiModel?: string;
  callPinsDisabledPipelineIds?: number[];
  callPinsTemplateFields?: CallPinTemplateField[];
  callPinsSystemPrompt?: string;
  transcriptionEnabled?: boolean;
  transcriptionVisibility?: number;
  transcriptionResetActivatedAt?: boolean;
  transcriptionMinDurationSec?: number;
  transcriptionMaxDurationSec?: number;
  transcriptionDisabledPipelineIds?: number[];
  transcriptionModel?: string;
  transcriptionRetranscribeModel?: string;
  transcriptionLanguageCodes?: string[];
  transcriptionCustomVocabulary?: string[];
  transcriptionAutoVocabFromCrm?: boolean;
  transcriptionMaxDiarizationSec?: number;
  transcriptionMode?: 'VERBATIM' | 'SMART';
}

export interface AccountWebhookResponse {
  accountId: number;
  webhookUrl: string;
  hasWebhookSecret: boolean;
}

export interface RegisterAccountWebhookResponse {
  ok: boolean;
  accountId: number;
  webhookUrl: string;
  status: 'created' | 'updated' | 'already_registered';
  webhookId: number | null;
  events: string[];
  removedCount: number;
}

export const adminApi = {
  listAccounts: () => baseApi<any[]>('/admin/accounts'),
  createAccount: (data: any) => baseApi('/admin/accounts', { method: 'POST', body: JSON.stringify(data) }),
  patchAccount: (id: number, data: any) => baseApi(`/admin/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteAccount: (id: number) => baseApi(`/admin/accounts/${id}`, { method: 'DELETE' }),
  retryBackfill: (id: number) => baseApi(`/admin/accounts/${id}/retry-backfill`, { method: 'POST' }),
  stopSync: (id: number) => baseApi(`/admin/accounts/${id}/stop-sync`, { method: 'POST' }),
  startSync: (id: number) => baseApi(`/admin/accounts/${id}/start-sync`, { method: 'POST' }),
  getWebhook: (id: number) => baseApi<AccountWebhookResponse>(`/admin/accounts/${id}/webhook`),
  regenerateWebhook: (id: number) =>
    baseApi<AccountWebhookResponse>(`/admin/accounts/${id}/webhook/regenerate`, { method: 'POST' }),
  registerWebhook: (id: number) =>
    baseApi<RegisterAccountWebhookResponse>(`/admin/accounts/${id}/webhook/register`, { method: 'POST' }),
  listNotifications: (unreadOnly = false) => baseApi<any[]>(`/admin/notifications?unreadOnly=${unreadOnly}`),
  readNotification: (id: number) => baseApi(`/admin/notifications/${id}/read`, { method: 'POST' }),
  getAiSettings: (id: number) => baseApi<AiSettingsResponse>(`/admin/accounts/${id}/ai-settings`),
  patchAiSettings: (id: number, data: PatchAiSettingsDto) =>
    baseApi<AiSettingsResponse>(`/admin/accounts/${id}/ai-settings`, { method: 'PATCH', body: JSON.stringify(data) }),
  testAi: (data: {
    provider?: 'gemini' | 'openai';
    model?: string;
    token?: string;
    accountId?: number;
  }) =>
    baseApi<{ ok: boolean; message: string }>('/admin/ai/test', { method: 'POST', body: JSON.stringify(data) }),
};
