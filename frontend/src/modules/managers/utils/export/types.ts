export type ExportFormat = 'png' | 'jpg' | 'pdf';

export type ExportPreset =
  | 'team_and_managers'
  | 'managers_only'
  | 'team_only'
  | 'qc_only'
  | 'full_report';

export type ExportLang = 'ru' | 'uz';

export type StatusLevel = 'good' | 'warn' | 'risk' | 'neutral';

export type AccentKey = 'sales' | 'tasks' | 'calls' | 'qc' | 'risk' | 'warn' | 'good' | 'neutral';

export type CardIconName =
  | 'wallet'
  | 'briefcase'
  | 'trophy'
  | 'medal'
  | 'check_circle'
  | 'check_square'
  | 'x_circle'
  | 'trending_up'
  | 'clock'
  | 'timer'
  | 'phone'
  | 'phone_call'
  | 'phone_missed'
  | 'list_checks'
  | 'file_check'
  | 'shield_check'
  | 'target'
  | 'alert_triangle'
  | 'alert_circle'
  | 'users'
  | 'calendar'
  | 'git_skip'
  | 'flame'
  | 'percent'
  | 'receipt'
  | 'sparkles';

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
        lossReasons: true,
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
        lossReasons: true,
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
  accent?: AccentKey;
  icon?: CardIconName;
}

export interface DealShareSegment {
  key: 'won' | 'open' | 'lost';
  label: string;
  count: number;
  percent: number;
  color: string;
}

export interface LeaderboardRowData {
  rank: number;
  managerId: number;
  managerName: string;
  status: StatusLevel;
  revenueValue: number;
  revenueText: string;
  wonDeals: number;
  winRate: number;
  callsAnswered: number;
  totalCalls: number;
  avgDurationText: string;
  tasksCompleted: number;
  overdueTasks: number;
  noTaskLeads: number;
  qcScore: number | null;
  anomalyCount: number | null;
}

export interface TeamShiftReportData {
  kind: 'team';
  brandName: string;
  periodLabel: string;
  generatedAt: string;
  dateStamp: string;
  lang: ExportLang;
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  totalManagers: number;
  kpis: MetricTileData[];
  rows: LeaderboardRowData[];
  criticalAlertCount: number;
  criticalAlertNames: string[];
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

export interface ManagerShiftReportData {
  kind: 'manager';
  managerId: number;
  managerName: string;
  initials: string;
  email?: string | null;
  brandName: string;
  periodLabel: string;
  generatedAt: string;
  dateStamp: string;
  lang: ExportLang;
  overallStatus: StatusLevel;
  statusLabel: string;
  heroBadgeLabel: string;
  heroBadgeValue: string;
  heroBadgeStatus: StatusLevel;
  revenueShareText: string;
  // Sales
  totalLeads: number;
  wonLeads: number;
  openLeads: number;
  lostLeads: number;
  winRate: number;
  salesTiles: MetricTileData[];
  dealSegments: DealShareSegment[];
  // Tasks
  healthyPct: number;
  taskTiles: MetricTileData[];
  // Calls
  answerRate: number;
  callTiles: MetricTileData[];
  // QC
  qcAvailable: boolean;
  qcHasData: boolean;
  qcScore: number;
  qcCompliancePercent: number;
  qcAnalyzedCalls: number;
  qcHighCalls: number;
  qcMediumCalls: number;
  qcLowCalls: number;
  qcSummaryTiles: MetricTileData[];
  radarAxes: RadarAxisData[];
  hasTeamAvg: boolean;
  mistakes: MistakeRowData[];
  // Risks & Anomalies
  anomalyAvailable: boolean;
  hasAnomaliesObject: boolean;
  lostValueText: string;
  staleLeads: number;
  stageSkipsCount: number;
  riskTiles: MetricTileData[];
  lossReasons: LossReasonRowData[];
}

export interface ShiftReportBundle {
  generatedAt: string;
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
  kind: 'team' | 'manager' | 'qc';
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
