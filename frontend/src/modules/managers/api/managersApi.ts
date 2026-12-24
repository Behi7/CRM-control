import { baseApi } from '../../../shared/api/base-client';
import type {
  AggregatedSpeechMetrics,
  SpeechMetrics,
} from '../../transcription/api/transcriptionApi';

export type { AggregatedSpeechMetrics, SpeechMetrics };

export interface ManagerLossReason {
  reason: string;
  count: number;
  lostValue: number;
}

export interface ManagerRuleCompliance {
  ruleId?: number | null;
  ruleTitle: string;
  passedCount: number;
  totalCount: number;
  compliancePercent: number;
}

export interface ManagerMistakeCount {
  mistake: string;
  count: number;
}

export interface ManagerCallsStats {
  totalCalls: number;
  inboundCalls: number;
  outboundCalls: number;
  answeredCalls: number;
  missedCalls: number;
  totalDurationSec: number;
  avgDurationSec: number;
  answeredAvgDurationSec: number;
  analyzedCalls: number;
  avgScore: number;
  lowScoreCalls: number;
  mediumScoreCalls: number;
  highScoreCalls: number;
  compliancePercent: number;
  rulesCompliance: ManagerRuleCompliance[];
  topMistakes: ManagerMistakeCount[];
  speechMetrics?: AggregatedSpeechMetrics | null;
}

export interface ManagerAnomalyStats {
  anomalyDealsCount: number;
  criticalCount: number;
  warningCount: number;
  anomalyLostValue: number;
  managerFaultCount: number;
}

export interface ManagerOverviewItem {
  managerId: number;
  managerName: string;
  email?: string | null;
  totalLeads: number;
  openLeads: number;
  closedLeads: number;
  wonLeads: number;
  lostLeads: number;
  winRate: number;
  revenue: number;
  revenueSharePercent: number;
  openValue: number;
  lostValue: number;
  avgCheck: number;
  avgCycleDays: number;
  topLossReasons: ManagerLossReason[];
  healthyLeads: number;
  noTaskLeads: number;
  overdueTasksLeads: number;
  staleLeads: number;
  tasksTotal: number;
  tasksCompleted: number;
  tasksOverdue: number;
  stageSkipsCount: number;
  fieldsFillPercent: number;
  calls: ManagerCallsStats;
  anomalies?: ManagerAnomalyStats | null;
}

export interface ManagersOverviewSummary {
  managersCount: number;
  totalLeads: number;
  wonLeads: number;
  openLeads: number;
  lostLeads: number;
  totalRevenue: number;
  totalOpenValue: number;
  noTaskLeads: number;
  overdueTasksLeads: number;
  totalCalls: number;
  avgQcScore: number;
  totalAnomalies: number;
}

export interface ManagersOverviewResponse {
  accountId: number;
  accountName: string;
  qcAvailable: boolean;
  qcVisibility?: number;
  anomalyAvailable: boolean;
  anomalyVisibility?: number;
  summary: ManagersOverviewSummary;
  managers: ManagerOverviewItem[];
}

export interface ManagerTimeseriesPoint {
  period: string;
  totalLeads: number;
  wonLeads: number;
  lostLeads: number;
  revenue: number;
  callsCount: number;
}

export interface ManagerAttentionDeal {
  id: number;
  externalId: string;
  name: string;
  price: number;
  pipelineName?: string | null;
  stageName?: string | null;
  riskType: 'no_task' | 'overdue_task' | 'stale_deal' | string;
  idleDays: number;
  closestTaskAt?: string | null;
  crmUrl: string;
}

export interface ManagerClosedDeal {
  id: number;
  externalId: string;
  name: string;
  status: 'won' | 'lost' | string;
  price: number;
  lossReason?: string | null;
  cycleDays: number;
  closedAt?: string | null;
  crmUrl: string;
}

export interface ManagerTaskItem {
  id: number;
  leadId?: number | null;
  leadExternalId?: string | null;
  leadName?: string | null;
  text: string;
  isCompleted: boolean;
  isOverdue: boolean;
  completeTill?: string | null;
  crmUrl?: string | null;
}

export interface ManagerCallItem {
  id: number;
  leadId?: number | null;
  leadName?: string | null;
  pipelineName?: string | null;
  managerName?: string | null;
  phone?: string | null;
  callDirection?: string | null;
  callDate: string;
  durationSeconds: number;
  status: string;
  overallScore?: number | null;
  summary?: string | null;
  recordingUrl?: string | null;
  skipReason?: string | null;
  errorsList?: string[] | null;
  bottleneck?: string | null;
  crmUrl?: string | null;
  transcriptId?: number | null;
  speechMetrics?: SpeechMetrics | null;
}

export interface ManagerCallRuleBreakdownItem {
  rule_id?: number | null;
  rule_title?: string;
  status?: 'passed' | 'failed' | 'na';
  passed?: boolean | null;
  penalty?: number;
  details?: string;
  timestamp?: string | null;
  improvement?: string | null;
}

export interface ManagerCallDetail extends ManagerCallItem {
  qcAvailable: boolean;
  qcVisibility?: number;
  rulesBreakdown?: ManagerCallRuleBreakdownItem[] | null;
  transcript?: string | null;
  recommendation?: string | null;
}

export interface ManagerAnomalyItem {
  id: number;
  leadId: number;
  leadExternalId: string;
  leadName: string;
  price: number;
  anomalyLevel: string;
  anomalyScore: number;
  statedLossReason?: string | null;
  realLossReason?: string | null;
  managerFault: string;
  forensicSummary?: string | null;
  crmUrl: string;
}

export type ManagerTabId = 'attention' | 'tasks' | 'closed' | 'calls' | 'anomalies';

export interface ManagerListTotals {
  attention: number;
  tasks: number;
  closed: number;
  calls: number;
  anomalies: number;
}

export interface ManagerTabListResponse<T = unknown> {
  tab: ManagerTabId;
  total: number;
  page: number;
  limit: number;
  pages: number;
  items: T[];
}

export interface ManagerDetailResponse {
  accountId: number;
  managerId: number;
  qcAvailable: boolean;
  qcVisibility?: number;
  anomalyAvailable: boolean;
  anomalyVisibility?: number;
  timeseries: ManagerTimeseriesPoint[];
  listTotals?: ManagerListTotals;
  attentionDeals: ManagerAttentionDeal[];
  closedDeals: ManagerClosedDeal[];
  tasks: ManagerTaskItem[];
  calls: ManagerCallItem[];
  anomalies: ManagerAnomalyItem[];
}

export interface ManagersFilterQuery {
  pipelineId?: number | null;
  managers?: number[];
  tags?: number[];
  dealStatus?: string;
  dateFrom?: string;
  dateTo?: string;
}

function buildFilterQueryString(filters?: ManagersFilterQuery, includeManagers = true): string {
  const params = new URLSearchParams();
  if (filters?.pipelineId) params.append('pipelineId', String(filters.pipelineId));
  if (includeManagers && filters?.managers && filters.managers.length > 0) {
    params.append('managers', filters.managers.join(','));
  }
  if (filters?.tags && filters.tags.length > 0) {
    params.append('tags', filters.tags.join(','));
  }
  if (filters?.dealStatus && filters.dealStatus !== 'all') {
    params.append('dealStatus', filters.dealStatus);
  }
  if (filters?.dateFrom) params.append('dateFrom', filters.dateFrom);
  if (filters?.dateTo) params.append('dateTo', filters.dateTo);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export const managersApi = {
  getOverview: async (
    accountId: number,
    filters?: ManagersFilterQuery
  ): Promise<ManagersOverviewResponse> => {
    const qs = buildFilterQueryString(filters, true);
    return baseApi<ManagersOverviewResponse>(`/accounts/${accountId}/managers/overview${qs}`);
  },

  getDetail: async (
    accountId: number,
    managerId: number,
    filters?: Omit<ManagersFilterQuery, 'managers'>
  ): Promise<ManagerDetailResponse> => {
    const qs = buildFilterQueryString(filters, false);
    return baseApi<ManagerDetailResponse>(
      `/accounts/${accountId}/managers/${managerId}/detail${qs}`
    );
  },

  getTabList: async <T = unknown>(
    accountId: number,
    managerId: number,
    params: {
      tab: ManagerTabId;
      page?: number;
      limit?: number;
      scoreFilter?: string;
    } & Omit<ManagersFilterQuery, 'managers'>
  ): Promise<ManagerTabListResponse<T>> => {
    const qs = buildFilterQueryString(params, false);
    const sp = new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : '');
    sp.set('tab', params.tab);
    sp.set('page', String(params.page ?? 1));
    sp.set('limit', String(params.limit ?? 25));
    if (params.scoreFilter && params.scoreFilter !== 'all') {
      sp.set('scoreFilter', params.scoreFilter);
    }
    return baseApi<ManagerTabListResponse<T>>(
      `/accounts/${accountId}/managers/${managerId}/list?${sp.toString()}`
    );
  },

  getCallDetail: async (
    accountId: number,
    managerId: number,
    callId: number
  ): Promise<ManagerCallDetail> => {
    return baseApi<ManagerCallDetail>(
      `/accounts/${accountId}/managers/${managerId}/calls/${callId}`
    );
  },
};

export function fmtMoney(val: number | undefined | null): string {
  if (val == null || isNaN(val)) return '0';
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Math.round(val));
}

export function fmtCount(val: number | undefined | null): string {
  if (val == null || isNaN(val)) return '0';
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Math.round(val));
}

export function fmtDuration(seconds: number, lang: string): string {
  if (!seconds || seconds <= 0) return lang === 'uz' ? '0 daq' : '0 мин';
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours > 0) {
    return lang === 'uz' ? `${hours} s ${mins} daq` : `${hours} ч ${mins} мин`;
  }
  return lang === 'uz' ? `${mins} daq` : `${mins} мин`;
}

export function fmtAvgCall(seconds: number): string {
  if (!seconds || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function fmtDate(iso: string | null | undefined, lang: string, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const locale = lang === 'uz' ? 'uz-UZ' : 'ru-RU';
  return withTime
    ? d.toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
}
