import { baseApi } from '../../../shared/api/base-client';
import type {
  SemanticTreeFilterParams,
  SemanticTreeResponse,
} from '../../../shared/components/SemanticTreePanel';

export type CallPinOutputLanguage = 'auto' | 'ru' | 'uz';
export type CallPinInputSource = 'audio' | 'transcript';

export interface CallPinTemplateField {
  key: string;
  label: string;
  instruction?: string;
}

export interface CallPinPresetField {
  key: string;
  label: string;
  labelUz: string;
  instruction: string;
}

export interface CallPinPreset {
  key: string;
  nameRu: string;
  nameUz: string;
  descriptionRu: string;
  descriptionUz: string;
  fields: CallPinPresetField[];
}

export interface CallPinsSettings {
  accountId: number;
  isEnabled: boolean;
  visibilityLevel: 1 | 2 | 3;
  autoPostToCrm: boolean;
  outputLanguage: CallPinOutputLanguage;
  inputSource?: CallPinInputSource;
  aiProvider?: 'gemini' | 'openai';
  aiModel: string;
  effectiveAiModel: string;
  minDurationSec: number;
  disabledPipelineIds: number[];
  templateFields: CallPinTemplateField[];
  presets: CallPinPreset[];
  systemPrompt?: string | null;
  startedAt?: string | null;
  webhookUrl?: string | null;
  hasWebhookSecret: boolean;
}

export interface UpdateCallPinsSettingsPayload {
  isEnabled?: boolean;
  visibilityLevel?: 1 | 2 | 3;
  autoPostToCrm?: boolean;
  outputLanguage?: CallPinOutputLanguage;
  inputSource?: CallPinInputSource;
  aiProvider?: 'gemini' | 'openai';
  aiModel?: string;
  minDurationSec?: number;
  disabledPipelineIds?: number[];
  templateFields?: CallPinTemplateField[];
  systemPrompt?: string;
  regenerateSecret?: boolean;
}

export interface CallPinItem {
  id: number;
  accountId: number;
  callId?: number | null;
  externalCallId: string;
  leadId?: number | null;
  leadExternalId?: string | null;
  leadName?: string | null;
  outboxId?: number | null;
  outboxStatus?: string | null;
  externalNoteId?: string | null;
  status: 'pending' | 'processing' | 'completed' | 'skipped' | 'error' | string;
  skipReason?: string | null;
  sourceMode?: string | null;
  transcriptId?: number | null;
  language?: 'ru' | 'uz' | null;
  title?: string | null;
  isMeaningful?: boolean | null;
  pinData?: {
    language?: string;
    is_meaningful?: boolean;
    skip_reason?: string | null;
    title?: string;
    summary?: string;
    fields?: Record<string, string | null>;
    custom_extracted?: Array<{ label: string; value: string }>;
  } | null;
  formattedNote?: string | null;
  aiModel?: string | null;
  errorMessage?: string | null;
  callDirection?: 'in' | 'out' | string | null;
  callDurationSec?: number | null;
  callDate?: string | null;
  phone?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CallPinListResponse {
  items: CallPinItem[];
  total: number;
  page: number;
  pageSize: number;
}

export const callPinsApi = {
  getSettings: (accountId: number) =>
    baseApi<CallPinsSettings>(`/accounts/${accountId}/call-pins/settings`),

  updateSettings: (accountId: number, data: UpdateCallPinsSettingsPayload) =>
    baseApi<CallPinsSettings>(`/accounts/${accountId}/call-pins/settings`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  listPins: (
    accountId: number,
    params: {
      status?: string;
      leadId?: number;
      search?: string;
      page?: number;
      pageSize?: number;
    } = {}
  ) => {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.leadId !== undefined) query.set('leadId', String(params.leadId));
    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    const qs = query.toString();
    return baseApi<CallPinListResponse>(`/accounts/${accountId}/call-pins/list${qs ? `?${qs}` : ''}`);
  },

  generatePin: (accountId: number, callId: number, body: { force?: boolean; autoPost?: boolean } = {}) =>
    baseApi<{ ok: boolean; pin: CallPinItem; outboxId?: number | null; outboxStatus?: string | null }>(
      `/accounts/${accountId}/call-pins/calls/${callId}/generate`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  pushPin: (accountId: number, pinId: number) =>
    baseApi<{ ok: boolean; pinId: number; outboxId: number; outboxStatus: string }>(
      `/accounts/${accountId}/call-pins/${pinId}/push`,
      { method: 'POST' }
    ),

  getSemanticTree: (
    accountId: number,
    params: { sourceType: 'call_pins_objections' | 'call_pins_request' } & SemanticTreeFilterParams
  ) => {
    const qs = new URLSearchParams();
    qs.set('sourceType', params.sourceType);
    qs.set('periodDays', String(params.periodDays ?? 30));
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    if (params.pipelineId) qs.set('pipelineId', String(params.pipelineId));
    if (params.managers && params.managers.length > 0) qs.set('managers', params.managers.join(','));
    if (params.lang) qs.set('lang', params.lang);
    return baseApi<SemanticTreeResponse>(
      `/accounts/${accountId}/call-pins/semantic-tree?${qs.toString()}`
    );
  },

  buildSemanticTree: (
    accountId: number,
    body: { sourceType: 'call_pins_objections' | 'call_pins_request' } & SemanticTreeFilterParams
  ) => {
    const payload: Record<string, unknown> = {
      sourceType: body.sourceType,
      periodDays: body.periodDays ?? 30,
    };
    if (body.dateFrom) payload.dateFrom = body.dateFrom;
    if (body.dateTo) payload.dateTo = body.dateTo;
    if (body.pipelineId) payload.pipelineId = body.pipelineId;
    if (body.managers && body.managers.length > 0) payload.managers = body.managers;
    if (body.lang) payload.lang = body.lang;
    return baseApi<SemanticTreeResponse>(
      `/accounts/${accountId}/call-pins/semantic-tree/build`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
};
