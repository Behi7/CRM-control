import { baseApi } from '../../../shared/api/base-client';
import type {
  SemanticTreeFilterParams,
  SemanticTreeResponse,
} from '../../../shared/components/SemanticTreePanel';
import type {
  AggregatedSpeechMetrics,
  SpeechMetrics,
} from '../../transcription/api/transcriptionApi';

export type { AggregatedSpeechMetrics, SpeechMetrics };

export type QcInputSource = 'audio' | 'transcript';

export interface QcSettings {
  accountId: number;
  isEnabled: boolean;
  aiModel: string;
  minDurationSec: number;
  maxDurationSec: number;
  disabledPipelineIds?: number[];
  inputSource?: QcInputSource;
  aiProvider?: 'gemini' | 'openai';
  lastCallSyncedAt?: string | null;
  treeEnabled?: boolean;
  treeLanguage?: 'ru' | 'uz';
}

export interface QcRule {
  id: number;
  accountId: number;
  pipelineId?: number | null;
  title: string;
  description?: string | null;
  penaltyPoints: number;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CallEvaluationItem {
  id: number;
  externalCallId: string;
  leadId?: number | null;
  leadName?: string | null;
  pipelineId?: number | null;
  pipelineName?: string | null;
  managerId?: number | null;
  managerName?: string | null;
  phone?: string | null;
  callDirection?: 'in' | 'out' | null;
  callDate: string;
  durationSeconds: number;
  recordingUrl?: string | null;
  status: string;
  skipReason?: string | null;
  overallScore?: number | null;
  rulesBreakdown?: Array<{
    rule_id?: number | null;
    rule_title?: string;
    status?: 'passed' | 'failed' | 'na';
    passed?: boolean | null;
    penalty?: number;
    details?: string;
    timestamp?: string | null;
    improvement?: string | null;
  }> | null;
  errorsList?: string[] | null;
  bottleneck?: string | null;
  summary?: string | null;
  anomalyPoints: number;
  sourceMode?: string;
  transcriptId?: number | null;
  speechMetrics?: SpeechMetrics | null;
}

export interface CallEvaluationDetail extends CallEvaluationItem {
  transcript?: string | null;
  recommendation?: string | null;
}

export interface QcRuleCompliance {
  ruleId?: number | null;
  ruleTitle: string;
  passedCount: number;
  totalCount: number;
  compliancePercent: number;
}

export interface QcManagerStat {
  managerId?: number | null;
  managerName: string;
  totalCalls: number;
  analyzedCalls: number;
  totalDurationSec: number;
  avgDurationSec: number;
  avgScore: number;
  lowScoreCalls: number;
  highScoreCalls: number;
  compliancePercent: number;
  rulesCompliance?: QcRuleCompliance[];
  speechMetrics?: AggregatedSpeechMetrics | null;
}

export interface QcStats {
  totalCalls: number;
  analyzedCalls: number;
  avgScore: number;
  totalAnomalies?: number;
  lowScoreCalls?: number;
  highScoreCalls?: number;
  topMistakes: Array<{ mistake: string; count: number }>;
  managersStats?: QcManagerStat[];
  speechMetrics?: AggregatedSpeechMetrics | null;
}

export const qcApi = {
  getSettings: async (accountId: number): Promise<QcSettings> => {
    return baseApi<QcSettings>(`/accounts/${accountId}/qc/settings`);
  },

  updateSettings: async (accountId: number, data: Partial<QcSettings>): Promise<QcSettings> => {
    return baseApi<QcSettings>(`/accounts/${accountId}/qc/settings`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  listRules: async (accountId: number, pipelineId?: number): Promise<QcRule[]> => {
    const params = pipelineId ? `?pipeline_id=${pipelineId}` : '';
    return baseApi<QcRule[]>(`/accounts/${accountId}/qc/rules${params}`);
  },

  createRule: async (
    accountId: number,
    data: {
      pipelineId?: number | null;
      title: string;
      description?: string;
      penaltyPoints?: number;
      sortOrder?: number;
      isActive?: boolean;
    }
  ): Promise<QcRule> => {
    return baseApi<QcRule>(`/accounts/${accountId}/qc/rules`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  seedDefaultRules: async (
    accountId: number,
    pipelineId?: number,
    lang?: string
  ): Promise<QcRule[]> => {
    const params = new URLSearchParams();
    if (pipelineId !== undefined) {
      params.append('pipeline_id', String(pipelineId));
    }
    if (lang) {
      params.append('lang', lang);
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    return baseApi<QcRule[]>(`/accounts/${accountId}/qc/rules/default${query}`, {
      method: 'POST',
    });
  },

  updateRule: async (accountId: number, ruleId: number, data: Partial<QcRule>): Promise<QcRule> => {
    return baseApi<QcRule>(`/accounts/${accountId}/qc/rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  deleteRule: async (accountId: number, ruleId: number): Promise<{ ok: boolean }> => {
    return baseApi<{ ok: boolean }>(`/accounts/${accountId}/qc/rules/${ruleId}`, {
      method: 'DELETE',
    });
  },

  listCalls: async (
    accountId: number,
    params: {
      page?: number;
      limit?: number;
      scoreFilter?: string;
      managerId?: number;
      managers?: number[];
      pipelineId?: number;
      status?: string;
      dealStatus?: string;
      tags?: number[];
      search?: string;
      dateFrom?: string;
      dateTo?: string;
    }
  ): Promise<{ items: CallEvaluationItem[]; total: number; page: number; limit: number }> => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.scoreFilter && params.scoreFilter !== 'all') qs.set('scoreFilter', params.scoreFilter);
    if (params.managerId) qs.set('managerId', String(params.managerId));
    if (params.managers && params.managers.length > 0) qs.set('managers', params.managers.join(','));
    if (params.pipelineId) qs.set('pipelineId', String(params.pipelineId));
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.dealStatus && params.dealStatus !== 'all') qs.set('dealStatus', params.dealStatus);
    if (params.tags && params.tags.length > 0) qs.set('tags', params.tags.join(','));
    if (params.search) qs.set('search', params.search);
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);

    return baseApi(`/accounts/${accountId}/qc/calls?${qs.toString()}`);
  },

  getCallDetail: async (accountId: number, callId: number): Promise<CallEvaluationDetail> => {
    return baseApi<CallEvaluationDetail>(`/accounts/${accountId}/qc/calls/${callId}`);
  },

  getStats: async (
    accountId: number,
    filters?: number | {
      pipelineId?: number;
      managers?: number[];
      tags?: number[];
      dealStatus?: string;
      dateFrom?: string;
      dateTo?: string;
    }
  ): Promise<QcStats> => {
    const qs = new URLSearchParams();
    if (typeof filters === 'number') {
      qs.set('pipelineId', String(filters));
    } else if (filters) {
      if (filters.pipelineId) qs.set('pipelineId', String(filters.pipelineId));
      if (filters.managers && filters.managers.length > 0) qs.set('managers', filters.managers.join(','));
      if (filters.tags && filters.tags.length > 0) qs.set('tags', filters.tags.join(','));
      if (filters.dealStatus && filters.dealStatus !== 'all') qs.set('dealStatus', filters.dealStatus);
      if (filters.dateFrom) qs.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) qs.set('dateTo', filters.dateTo);
    }
    const qStr = qs.toString();
    return baseApi<QcStats>(`/accounts/${accountId}/qc/stats${qStr ? `?${qStr}` : ''}`);
  },

  getSemanticTree: async (
    accountId: number,
    params: SemanticTreeFilterParams = {}
  ): Promise<SemanticTreeResponse> => {
    const qs = new URLSearchParams();
    if (params.periodDays !== undefined) qs.set('periodDays', String(params.periodDays));
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    if (params.pipelineId) qs.set('pipelineId', String(params.pipelineId));
    if (params.managers && params.managers.length > 0) qs.set('managers', params.managers.join(','));
    if (params.dealStatus && params.dealStatus !== 'all') qs.set('dealStatus', params.dealStatus);
    if (params.tags && params.tags.length > 0) qs.set('tags', params.tags.join(','));
    if (params.lang) qs.set('lang', params.lang);
    const qStr = qs.toString();
    return baseApi<SemanticTreeResponse>(
      `/accounts/${accountId}/qc/semantic-tree${qStr ? `?${qStr}` : ''}`
    );
  },

  buildSemanticTree: async (
    accountId: number,
    body: Omit<SemanticTreeFilterParams, 'lang'> & {
      lang?: 'ru' | 'uz';
      mode?: 'incremental' | 'rebuild';
    } = {}
  ): Promise<SemanticTreeResponse> => {
    const payload: Record<string, unknown> = {};
    if (body.periodDays !== undefined) payload.periodDays = body.periodDays;
    if (body.dateFrom) payload.dateFrom = body.dateFrom;
    if (body.dateTo) payload.dateTo = body.dateTo;
    if (body.pipelineId) payload.pipelineId = body.pipelineId;
    if (body.managers && body.managers.length > 0) payload.managers = body.managers;
    if (body.dealStatus && body.dealStatus !== 'all') payload.dealStatus = body.dealStatus;
    if (body.tags && body.tags.length > 0) payload.tags = body.tags;
    if (body.lang) payload.lang = body.lang;
    if (body.mode) payload.mode = body.mode;
    return baseApi<SemanticTreeResponse>(
      `/accounts/${accountId}/qc/semantic-tree/build`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
};
