import { baseApi } from '../../../shared/api/base-client';
import type {
  SemanticTreeFilterParams,
  SemanticTreeResponse,
} from '../../../shared/components/SemanticTreePanel';

export type CallPinOutputLanguage = 'auto' | 'ru' | 'uz';
export type CallPinInputSource = 'audio' | 'transcript';
export type CallPinLeadFieldPolicy = 'fill_if_empty' | 'overwrite' | 'append';
export type CallPinLeadFieldTargetType = 'system' | 'custom';

export interface CallPinLeadFieldRule {
  id: string;
  enabled: boolean;
  targetType: CallPinLeadFieldTargetType;
  systemField?: 'name' | 'price' | null;
  fieldId?: number | null;
  fieldName: string;
  fieldType: string;
  instruction: string;
  policy: CallPinLeadFieldPolicy;
  appendSeparator: string;
}

export interface CallPinLeadFieldsConfig {
  enabled: boolean;
  autoApply: boolean;
  onlyMeaningful: boolean;
  disabledPipelineIds: number[];
  rules: CallPinLeadFieldRule[];
}

export interface CallPinAvailableLeadField {
  targetType: CallPinLeadFieldTargetType;
  systemField?: 'name' | 'price' | null;
  fieldId?: number | null;
  name: string;
  code?: string | null;
  fieldType: string;
  enums?: Array<{ id: number; value: string; sort?: number }> | null;
}

export interface CallPinFieldUpdateItem {
  rule_id: string;
  target_type: CallPinLeadFieldTargetType;
  system_field?: string | null;
  field_id?: number | null;
  field_name: string;
  field_type: string;
  policy: CallPinLeadFieldPolicy | string;
  extracted_value: unknown;
  previous_value: unknown;
  written_value: unknown;
  status: 'queued' | 'sent' | 'skipped' | 'error' | string;
  reason?: string | null;
}

export interface CallPinFieldsUpdateData {
  status: 'not_applicable' | 'skipped' | 'pending' | 'sent' | 'failed' | string;
  error?: string | null;
  updated_at?: string | null;
  items: CallPinFieldUpdateItem[];
}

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
  leadFieldsConfig?: CallPinLeadFieldsConfig;
  availableLeadFields?: CallPinAvailableLeadField[];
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
  leadFieldsConfig?: CallPinLeadFieldsConfig;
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
  fieldsOutboxId?: number | null;
  fieldsOutboxStatus?: string | null;
  fieldsUpdateData?: CallPinFieldsUpdateData | null;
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
    lead_fields?: Record<string, unknown>;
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
      dateFrom?: string;
      dateTo?: string;
      pipelineId?: number;
      managers?: number[];
      dealStatus?: string;
      tags?: number[];
      page?: number;
      pageSize?: number;
    } = {}
  ) => {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.leadId !== undefined) query.set('leadId', String(params.leadId));
    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    if (params.dateFrom) query.set('dateFrom', params.dateFrom);
    if (params.dateTo) query.set('dateTo', params.dateTo);
    if (params.pipelineId) query.set('pipelineId', String(params.pipelineId));
    if (params.managers && params.managers.length > 0) query.set('managers', params.managers.join(','));
    if (params.dealStatus && params.dealStatus !== 'all') query.set('dealStatus', params.dealStatus);
    if (params.tags && params.tags.length > 0) query.set('tags', params.tags.join(','));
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

  pushPinFields: (
    accountId: number,
    pinId: number,
    body: { forceOverwrite?: boolean } = {}
  ) =>
    baseApi<{
      ok: boolean;
      pinId: number;
      outboxId?: number | null;
      outboxStatus?: string | null;
      fieldsUpdateData?: CallPinFieldsUpdateData | null;
    }>(`/accounts/${accountId}/call-pins/${pinId}/push-fields`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getSemanticTree: (
    accountId: number,
    params: { sourceType: 'call_pins_objections' | 'call_pins_request' } & SemanticTreeFilterParams
  ) => {
    const qs = new URLSearchParams();
    qs.set('sourceType', params.sourceType);
    if (params.periodDays !== undefined && params.periodDays !== null) {
      qs.set('periodDays', String(params.periodDays));
    }
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    if (params.pipelineId) qs.set('pipelineId', String(params.pipelineId));
    if (params.managers && params.managers.length > 0) qs.set('managers', params.managers.join(','));
    if (params.dealStatus && params.dealStatus !== 'all') qs.set('dealStatus', params.dealStatus);
    if (params.tags && params.tags.length > 0) qs.set('tags', params.tags.join(','));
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
    };
    if (body.periodDays !== undefined && body.periodDays !== null) {
      payload.periodDays = body.periodDays;
    }
    if (body.dateFrom) payload.dateFrom = body.dateFrom;
    if (body.dateTo) payload.dateTo = body.dateTo;
    if (body.pipelineId) payload.pipelineId = body.pipelineId;
    if (body.managers && body.managers.length > 0) payload.managers = body.managers;
    if (body.dealStatus && body.dealStatus !== 'all') payload.dealStatus = body.dealStatus;
    if (body.tags && body.tags.length > 0) payload.tags = body.tags;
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
