import { baseApi } from '../../../shared/api/base-client';
import { FilterParams } from '../../analytics/api/analytics.api';

export interface SendAiChatPayload {
  message: string;
  history?: { role: 'user' | 'model'; text: string }[];
  pipelineId?: number;
  filters?: FilterParams;
  lang?: 'ru' | 'uz';
  pageContext?: Record<string, any>;
  biData?: any;
  biSelectedBlocks?: string[];
  stagePipelineChoice?: number | 'all';
}

export interface AiStatusResponse {
  enabled: boolean;
  visibility?: number;
  configured: boolean;
  model: string;
  thinkingLevel?: string;
}

export interface SendAiChatResponse {
  reply: string;
  usedTools?: string[];
}

export const aiChatApi = {
  getStatus: (accountId: number) =>
    baseApi<AiStatusResponse>(`/accounts/${accountId}/ai-status`),
  sendMessage: (accountId: number, data: SendAiChatPayload) =>
    baseApi<SendAiChatResponse>(`/accounts/${accountId}/ai-chat`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};
