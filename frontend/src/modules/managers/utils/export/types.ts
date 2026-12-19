export type ExportFormat = 'png' | 'jpg' | 'pdf';

export type ExportPreset =
  | 'team_and_managers'
  | 'managers_only'
  | 'team_only'
  | 'qc_only'
  | 'full_report';

export type ExportLang = 'ru' | 'uz';

export type StatusLevel = 'good' | 'warn' | 'risk' | 'neutral';

export interface ExportSections {
  teamSummary: boolean;
  sales: boolean;
  tasks: boolean;
  calls: boolean;
  anomalies: boolean;
  lossReasons: boolean;
  qcSummary: boolean;
  qcRules: boolean;
  qcMistakes: boolean;
}

export interface ExportCapabilities {
  qcAvailable: boolean;
  anomalyAvailable: boolean;
}

export interface ExportPresetMeta {
  id: ExportPreset;
  labelKey:
    | 'mgr_export_preset_team_and_managers'
    | 'mgr_export_preset_managers_only'
    | 'mgr_export_preset_team_only'
    | 'mgr_export_preset_qc_only'
    | 'mgr_export_preset_full_report';
  descKey:
    | 'mgr_export_preset_team_and_managers_desc'
    | 'mgr_export_preset_managers_only_desc'
    | 'mgr_export_preset_team_only_desc'
    | 'mgr_export_preset_qc_only_desc'
    | 'mgr_export_preset_full_report_desc';
}

export const EXPORT_PRESETS: ExportPresetMeta[] = [
  {
    id: 'team_and_managers',
    labelKey: 'mgr_export_preset_team_and_managers',
    descKey: 'mgr_export_preset_team_and_managers_desc',
  },
  {
    id: 'managers_only',
    labelKey: 'mgr_export_preset_managers_only',
    descKey: 'mgr_export_preset_managers_only_desc',
  },
  {
    id: 'team_only',
    labelKey: 'mgr_export_preset_team_only',
    descKey: 'mgr_export_preset_team_only_desc',
  },
  {
    id: 'qc_only',
    labelKey: 'mgr_export_preset_qc_only',
    descKey: 'mgr_export_preset_qc_only_desc',
  },
  {
    id: 'full_report',
    labelKey: 'mgr_export_preset_full_report',
    descKey: 'mgr_export_preset_full_report_desc',
  },
];

export function getPresetSections(
  preset: ExportPreset,
  caps: ExportCapabilities
): ExportSections {
  const qc = caps.qcAvailable;
  const anom = caps.anomalyAvailable;

  switch (preset) {
    case 'team_only':
      return {
        teamSummary: true,
        sales: false,
        tasks: false,
        calls: false,
        anomalies: false,
        lossReasons: false,
        qcSummary: qc,
        qcRules: false,
        qcMistakes: false,
      };
    case 'managers_only':
      return {
        teamSummary: false,
        sales: true,
        tasks: true,
        calls: true,
        anomalies: anom,
        lossReasons: false,
        qcSummary: qc,
        qcRules: qc,
        qcMistakes: qc,
      };
    case 'qc_only':
      return {
        teamSummary: false,
        sales: false,
        tasks: false,
        calls: false,
        anomalies: false,
        lossReasons: false,
        qcSummary: qc,
        qcRules: qc,
        qcMistakes: qc,
      };
    case 'full_report':
      return {
        teamSummary: true,
        sales: true,
        tasks: true,
        calls: true,
        anomalies: anom,
        lossReasons: true,
        qcSummary: qc,
        qcRules: qc,
        qcMistakes: qc,
      };
    case 'team_and_managers':
    default:
      return {
        teamSummary: true,
        sales: true,
        tasks: true,
        calls: true,
        anomalies: anom,
        lossReasons: false,
        qcSummary: qc,
        qcRules: qc,
        qcMistakes: qc,
      };
  }
}

export function getDefaultPreset(
  managerCount: number,
  initialMode?: 'default' | 'qc_only'
): ExportPreset {
  if (initialMode === 'qc_only') return 'qc_only';
  if (managerCount <= 1) return 'managers_only';
  return 'team_and_managers';
}

/* ============================================================================
 * Pure JSON-serializable Report Data Contract (reusable by a Telegram bot)
 * ==========================================================================*/

export interface MetricTileData {
  id: string;
  label: string;
  value: string;
  subtitle?: string;
  status?: StatusLevel;
  subtitleStatus?: StatusLevel;
}

export interface LeaderboardRowData {
  rank: number;
  managerId: number;
  managerName: string;
  revenueValue: number;
  revenueText: string;
  wonDeals: number;
  closedDeals: number;
  winRate: number;
  inboundCalls: number;
  outboundCalls: number;
  callsAnswered: number;
  totalCalls: number;
  noTaskLeads: number;
  overdueTasks: number;
  qcScore: number | null;
  qcAnalyzedCalls: number;
  qcLowCalls: number;
  anomalyCount: number | null;
}

export interface TeamShiftReportData {
  kind: 'team';
  brandName: string;
  periodLabel: string;
  generatedAt: string;
  showFooterDate: boolean;
  isSingleDay: boolean;
  dateStamp: string;
  lang: ExportLang;
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  totalManagers: number;
  crmKpis: MetricTileData[];
  qcKpis: MetricTileData[];
  qcRows: LeaderboardRowData[];
  rows: LeaderboardRowData[];
  hasTeamQcData: boolean;
}

export interface RadarAxisData {
  key: string;
  label: string;
  percent: number;
  teamAvgPercent?: number | null;
  passedCount: number;
  totalCount: number;
}

export interface LossReasonRowData {
  reason: string;
  count: number;
  value: number;
  valueText: string;
  sharePercent: number;
}

export interface MistakeRowData {
  mistake: string;
  count: number;
}

export interface ManagerSalesBandData {
  revenueText: string;
  winRate: number;
  winRateStatus: StatusLevel;
  avgCheckText: string;
  avgCycleDays: number;
  totalLeads: number;
  wonLeads: number;
  lostLeads: number;
  lostValue: number;
  lostValueText: string;
  openLeads: number;
  openValue: number;
  openValueText: string;
}

export interface ManagerCallsBandData {
  totalCalls: number;
  inboundCalls: number;
  outboundCalls: number;
  answeredCalls: number;
  missedCalls: number;
  totalDurationText: string;
  avgTalkText: string;
}

export interface ManagerTasksBandData {
  noTaskLeads: number;
  overdueTasksLeads: number;
  staleLeads: number;
  tasksCompleted: number;
  tasksTotal: number;
  stageSkipsCount: number;
  fieldsFillPercent: number;
}

export interface ManagerShiftReportData {
  kind: 'manager';
  managerId: number;
  managerName: string;
  email?: string | null;
  brandName: string;
  periodLabel: string;
  generatedAt: string;
  showFooterDate: boolean;
  isSingleDay: boolean;
  dateStamp: string;
  lang: ExportLang;
  // Pure CRM 3-band structured data (no arbitrary status pill!)
  sales: ManagerSalesBandData;
  calls: ManagerCallsBandData;
  tasks: ManagerTasksBandData;
  lossReasons: LossReasonRowData[];
  // Our Paid Modules: QC
  qcAvailable: boolean;
  qcHasData: boolean;
  qcScore: number;
  qcCompliancePercent: number;
  qcAnalyzedCalls: number;
  qcLowCalls: number;
  radarAxes: RadarAxisData[];
  hasTeamAvg: boolean;
  mistakes: MistakeRowData[];
  // Our Paid Modules: Anomalies & Risk counters
  anomalyAvailable: boolean;
  hasAnomalyActivity: boolean;
  anomalyDealsCount: number;
  managerFaultCount: number;
  staleLeads: number;
  noTaskLeads: number;
  stageSkipsCount: number;
}

export interface ShiftReportBundle {
  generatedAt: string;
  showFooterDate: boolean;
  isSingleDay: boolean;
  dateStamp: string;
  brandName: string;
  periodLabel: string;
  lang: ExportLang;
  team: TeamShiftReportData;
  managers: ManagerShiftReportData[];
}

export interface RenderedExportCard {
  id: string;
  fileName: string;
  title: string;
  subtitle: string;
  kind: 'team' | 'team_qc' | 'manager' | 'qc';
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
  dataUrl: string;
  mimeType: string;
}

export interface ExportGenerationOptions {
  managers: import('../../api/managersApi').ManagerOverviewItem[];
  allManagersForAvg?: import('../../api/managersApi').ManagerOverviewItem[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  accountName?: string;
  periodLabel?: string;
  lang?: string;
  preset?: ExportPreset;
  sections?: ExportSections;
  includeTeamAvg?: boolean;
  format?: ExportFormat;
}

export function cardToBlob(
  card: RenderedExportCard,
  format: 'png' | 'jpg' = 'png'
): Promise<Blob | null> {
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const quality = format === 'jpg' ? 0.94 : undefined;
  return new Promise((resolve) => {
    card.canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}
