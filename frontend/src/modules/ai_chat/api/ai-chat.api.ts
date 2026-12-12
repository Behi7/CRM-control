import { baseApi } from '../../../shared/api/base-client';
import { FilterParams } from '../../analytics/api/analytics.api';

export interface SendAiChatPayload {
  message: string;
  sessionId?: number | null;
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
  sessionId: number;
  sessionTitle: string;
  reply: string;
  usedTools?: string[];
}

export interface AiChatSessionItem {
  id: number;
  accountId: number;
  title: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AiChatMessageDto {
  id: number;
  role: 'user' | 'model';
  text: string;
  usedTools?: string[] | null;
  createdAt: string | null;
}

export interface AiChatSessionDetailResponse {
  session: AiChatSessionItem;
  messages: AiChatMessageDto[];
}

export const aiChatApi = {
  getStatus: (accountId: number) =>
    baseApi<AiStatusResponse>(`/accounts/${accountId}/ai-status`),
  sendMessage: (accountId: number, data: SendAiChatPayload) =>
    baseApi<SendAiChatResponse>(`/accounts/${accountId}/ai-chat`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  listSessions: (accountId: number) =>
    baseApi<{ sessions: AiChatSessionItem[] }>(`/accounts/${accountId}/ai-chat/sessions`),
  getSession: (accountId: number, sessionId: number) =>
    baseApi<AiChatSessionDetailResponse>(`/accounts/${accountId}/ai-chat/sessions/${sessionId}`),
  renameSession: (accountId: number, sessionId: number, title: string) =>
    baseApi<{ session: AiChatSessionItem }>(`/accounts/${accountId}/ai-chat/sessions/${sessionId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  deleteSession: (accountId: number, sessionId: number) =>
    baseApi<{ ok: boolean }>(`/accounts/${accountId}/ai-chat/sessions/${sessionId}`, {
      method: 'DELETE',
    }),
};
