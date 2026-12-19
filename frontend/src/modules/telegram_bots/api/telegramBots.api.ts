import { baseApi } from '../../../shared/api/base-client';

export interface GlobalBotConfigDto {
  hasToken: boolean;
  botUsername?: string | null;
  botFirstName?: string | null;
  isActive: boolean;
  lastUpdateId: number;
  lastPolledAt?: string | null;
  lastError?: string | null;
  updatedAt?: string | null;
}

export interface AccountTgSettingsDto {
  isEnabled: boolean;
  visibilityLevel: number;
  connectCode: string;
  connectCommand: string;
  botUsername?: string | null;
  botActive?: boolean;
  botConfigured?: boolean;
  format: 'png' | 'jpg';
  language: 'ru' | 'uz';
  includeSales: boolean;
  includeCalls: boolean;
  includeTasks: boolean;
  includeLossReasons: boolean;
  includeQc: boolean;
  includeQcDetails: boolean;
  includeAnomalies: boolean;
}

export interface TgAllowedUserDto {
  id: number;
  accountId: number | null;
  telegramUserId?: string | null;
  username?: string | null;
  displayName?: string | null;
  createdAt?: string | null;
}

export interface TgTopicDto {
  id: number;
  accountId: number;
  chatId: string;
  chatTitle?: string | null;
  threadId?: number | null;
  topicName: string;
  status: 'active' | 'pending';
  isActive: boolean;
  requestedByTgId?: string | null;
  requestedByUsername?: string | null;
  requestedByName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface TgScheduleRowDto {
  id: number | null;
  accountId: number;
  amoUserId: number | null;
  topicId: number | null;
  sendTime: string | null;
  daysOfWeek: number[] | null;
  isEnabled: boolean;
  timezone: string;
  updatedAt?: string | null;
}

export interface TgManagerScheduleItemDto {
  amoUserId: number;
  managerName: string;
  email?: string | null;
  override: TgScheduleRowDto | null;
  effective: {
    isOverridden: boolean;
    isActive: boolean;
    paused: boolean;
    topicId: number | null;
    topicName?: string | null;
    sendTime: string | null;
    daysOfWeek: number[];
    timezone: string;
  };
}

export interface TgSchedulesOverviewDto {
  global: TgScheduleRowDto;
  managers: TgManagerScheduleItemDto[];
}

export interface TgDeliveryLogDto {
  id: number;
  accountId: number;
  amoUserId: number | null;
  managerName?: string | null;
  topicId: number | null;
  topicName?: string | null;
  reportDate: string;
  triggerSource: 'auto' | 'test';
  status: 'sent' | 'failed' | 'skipped';
  cardsCount: number;
  errorMessage?: string | null;
  createdAt?: string | null;
}

export const telegramBotsApi = {
  // Global Admin Bot Config
  getGlobalConfig: () => baseApi<GlobalBotConfigDto>('/admin/telegram-bot/config'),
  updateGlobalConfig: (data: { token?: string; isActive?: boolean }) =>
    baseApi<GlobalBotConfigDto>('/admin/telegram-bot/config', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  testGlobalToken: (token?: string) =>
    baseApi<{ ok: boolean; username?: string; firstName?: string; message: string }>(
      '/admin/telegram-bot/test-token',
      { method: 'POST', body: JSON.stringify({ token: token || undefined }) }
    ),

  // Global Allowed Users (Admin Only)
  listAllowedUsers: () =>
    baseApi<TgAllowedUserDto[]>('/admin/telegram-bot/allowed-users'),
  addAllowedUser: (data: { telegramUserId?: string; username?: string; displayName?: string }) =>
    baseApi<TgAllowedUserDto>('/admin/telegram-bot/allowed-users', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deleteAllowedUser: (allowedUserId: number) =>
    baseApi<{ ok: boolean }>(`/admin/telegram-bot/allowed-users/${allowedUserId}`, {
      method: 'DELETE',
    }),

  // Account Settings
  getSettings: (accountId: number) =>
    baseApi<AccountTgSettingsDto>(`/accounts/${accountId}/telegram-bots/settings`),
  patchSettings: (
    accountId: number,
    data: Partial<
      Pick<
        AccountTgSettingsDto,
        | 'format'
        | 'language'
        | 'includeSales'
        | 'includeCalls'
        | 'includeTasks'
        | 'includeLossReasons'
        | 'includeQc'
        | 'includeQcDetails'
        | 'includeAnomalies'
      >
    >
  ) =>
    baseApi<AccountTgSettingsDto>(`/accounts/${accountId}/telegram-bots/settings`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  regenerateCode: (accountId: number) =>
    baseApi<AccountTgSettingsDto>(`/accounts/${accountId}/telegram-bots/regenerate-code`, {
      method: 'POST',
    }),
  pollUpdates: (accountId: number) =>
    baseApi<{ ok: boolean; processed: number; connected?: number; pendingAdded?: number; reason?: string }>(
      `/accounts/${accountId}/telegram-bots/poll-updates`,
      { method: 'POST' }
    ),

  // Topics
  listTopics: (accountId: number) =>
    baseApi<TgTopicDto[]>(`/accounts/${accountId}/telegram-bots/topics`),
  createTopic: (
    accountId: number,
    data: { chatId: string; chatTitle?: string; threadId?: number | null; topicName: string; isActive?: boolean }
  ) =>
    baseApi<TgTopicDto>(`/accounts/${accountId}/telegram-bots/topics`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateTopic: (
    accountId: number,
    topicId: number,
    data: { topicName?: string; chatTitle?: string; isActive?: boolean }
  ) =>
    baseApi<TgTopicDto>(`/accounts/${accountId}/telegram-bots/topics/${topicId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  approveTopic: (accountId: number, topicId: number) =>
    baseApi<TgTopicDto>(`/accounts/${accountId}/telegram-bots/topics/${topicId}/approve`, {
      method: 'POST',
    }),
  deleteTopic: (accountId: number, topicId: number) =>
    baseApi<{ ok: boolean }>(`/accounts/${accountId}/telegram-bots/topics/${topicId}`, {
      method: 'DELETE',
    }),

  // Schedules
  getSchedules: (accountId: number) =>
    baseApi<TgSchedulesOverviewDto>(`/accounts/${accountId}/telegram-bots/schedules`),
  updateGlobalSchedule: (
    accountId: number,
    data: { topicId?: number | null; sendTime?: string | null; daysOfWeek?: number[]; isEnabled?: boolean; timezone?: string }
  ) =>
    baseApi<TgScheduleRowDto>(`/accounts/${accountId}/telegram-bots/schedules/global`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  upsertManagerSchedule: (
    accountId: number,
    amoUserId: number,
    data: { topicId?: number | null; sendTime?: string | null; daysOfWeek?: number[] | null; isEnabled?: boolean; timezone?: string }
  ) =>
    baseApi<TgScheduleRowDto>(`/accounts/${accountId}/telegram-bots/schedules/managers/${amoUserId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  resetManagerSchedule: (accountId: number, amoUserId: number) =>
    baseApi<{ ok: boolean }>(`/accounts/${accountId}/telegram-bots/schedules/managers/${amoUserId}`, {
      method: 'DELETE',
    }),

  // Test Send & Logs
  testSend: (accountId: number, data: { amoUserId: number; topicId?: number | null; reportDate?: string }) =>
    baseApi<{ ok: boolean; status: string; cardsCount: number; error?: string }>(
      `/accounts/${accountId}/telegram-bots/test-send`,
      { method: 'POST', body: JSON.stringify(data) }
    ),
  listLogs: (accountId: number, limit = 100) =>
    baseApi<TgDeliveryLogDto[]>(`/accounts/${accountId}/telegram-bots/logs?limit=${limit}`),
};
