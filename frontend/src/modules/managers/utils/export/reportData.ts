import {
  ManagerOverviewItem,
  ManagerRuleCompliance,
  fmtCount,
  fmtDuration,
  fmtMoney,
} from '../../api/managersApi';
import {
  ExportGenerationOptions,
  ExportLang,
  LeaderboardRowData,
  LossReasonRowData,
  ManagerShiftReportData,
  MetricTileData,
  MistakeRowData,
  RadarAxisData,
  ShiftReportBundle,
  StatusLevel,
  TeamShiftReportData,
} from './types';

export interface ReportLabels {
  teamCrmTitle: string;
  teamQcTitle: string;
  shiftSummary: string;
  allPeriod: string;
  pageOf: (p: number, t: number) => string;
  // Team CRM KPIs
  kpiRevenue: string;
  kpiWonDeals: string;
  kpiCalls: string;
  // Team CRM table headers
  colManager: string;
  colRevenue: string;
  colWonPct: string;
  colCalls: string;
  colOverdue: string;
  // Team QC KPIs
  kpiAvgQc: string;
  kpiAudited: string;
  kpiLowCalls: string;
  // Status labels
  statusGood: string;
  statusWarn: string;
  statusRisk: string;
  statusNeutral: string;
  // Manager CRM tiles (6 clean tiles)
  tileRevenue: string;
  tileWonDeals: string;
  tileOpen: string;
  tileLost: string;
  tileCalls: string;
  tileTasksDone: string;
  subShareDept: (pct: number) => string;
  subConversion: (pct: number) => string;
  subActiveDeals: string;
  subAvgCycle: (days: number) => string;
  subOnLine: (dur: string) => string;
  subOverdue: (n: number) => string;
  subNoOverdue: string;
  // Loss reasons
  lossReasonsTitle: string;
  moreCount: (n: number) => string;
  // Modules / QC card
  modulesPill: string;
  qcPill: string;
  qcScoreLabel: string;
  qcRulesTitle: string;
  qcWeakRulesTitle: string;
  qcMistakesTitle: string;
  qcNoDataTitle: string;
  qcNoDataHint: string;
  qcMinRulesHint: string;
  teamAvgLegend: string;
  managerLegend: string;
  passedOf: (p: number, t: number) => string;
  teamShort: (pct: number) => string;
  // Anomaly compact footer strip
  anomTitle: string;
  lblStale: string;
  lblNoTask: string;
  lblSkips: string;
  lblAnomalies: string;
  lblFault: string;
  unitPcs: string;
  unitDays: string;
}

const RU_LABELS: ReportLabels = {
  teamCrmTitle: 'Сводка команды · CRM',
  teamQcTitle: 'Контроль качества · Команда',
  shiftSummary: 'Сводка',
  allPeriod: 'Весь период',
  pageOf: (p, t) => `${p} / ${t}`,
  kpiRevenue: 'Выручка',
  kpiWonDeals: 'Успешные сделки',
  kpiCalls: 'Звонки сост.',
  colManager: 'Менеджер',
  colRevenue: 'Выручка',
  colWonPct: 'Усп. (%)',
  colCalls: 'Звонки',
  colOverdue: 'Просроч.',
  kpiAvgQc: 'Средний ОКК',
  kpiAudited: 'Оценено ИИ',
  kpiLowCalls: 'С ошибками',
  statusGood: 'Хорошо',
  statusWarn: 'Внимание',
  statusRisk: 'Риск',
  statusNeutral: 'Норма',
  tileRevenue: 'Выручка',
  tileWonDeals: 'Успешные сделки',
  tileOpen: 'В работе',
  tileLost: 'Отказы',
  tileCalls: 'Звонки сост.',
  tileTasksDone: 'Задачи выполн.',
  subShareDept: (pct) => `Доля отдела ${pct}%`,
  subConversion: (pct) => `Конверсия ${pct}%`,
  subActiveDeals: 'Активные сделки',
  subAvgCycle: (days) => `Ср. цикл ${days} дн.`,
  subOnLine: (dur) => `На линии ${dur}`,
  subOverdue: (n) => `Просрочено: ${n}`,
  subNoOverdue: 'Просрочек нет',
  lossReasonsTitle: 'Главные причины отказов',
  moreCount: (n) => `+${n} ещё`,
  modulesPill: 'Модули',
  qcPill: 'Контроль качества',
  qcScoreLabel: 'ОКК',
  qcRulesTitle: 'Выполнение правил',
  qcWeakRulesTitle: 'Слабые правила',
  qcMistakesTitle: 'Частые ошибки',
  qcNoDataTitle: 'Модуль ОКК не подключён или нет оценённых звонков',
  qcNoDataHint: 'За выбранный период нет завершённых ИИ-проверок по этому менеджеру.',
  qcMinRulesHint: 'Для радара нужно от 3 правил — ниже показаны проценты.',
  teamAvgLegend: 'Команда',
  managerLegend: 'Менеджер',
  passedOf: (p, t) => `${p} из ${t}`,
  teamShort: (pct) => `ком. ${pct}%`,
  anomTitle: 'Аномалии и риски',
  lblStale: 'Зависшие',
  lblNoTask: 'Без задач',
  lblSkips: 'Пропуски',
  lblAnomalies: 'Аномалии',
  lblFault: 'По вине',
  unitPcs: 'шт.',
  unitDays: 'дн.',
};

const UZ_LABELS: ReportLabels = {
  teamCrmTitle: 'Jamoa xulosasi · CRM',
  teamQcTitle: 'Sifat nazorati · Jamoa',
  shiftSummary: 'Xulosa',
  allPeriod: 'Butun davr',
  pageOf: (p, t) => `${p} / ${t}`,
  kpiRevenue: 'Tushum',
  kpiWonDeals: 'Yutilgan bitim',
  kpiCalls: 'Suhbatlar',
  colManager: 'Menejer',
  colRevenue: 'Tushum',
  colWonPct: 'Yut. (%)',
  colCalls: 'Qo‘ng‘.',
  colOverdue: 'Kechik.',
  kpiAvgQc: 'O‘rtacha OKK',
  kpiAudited: 'SI baholagan',
  kpiLowCalls: 'Xatoli',
  statusGood: 'Yaxshi',
  statusWarn: 'Diqqat',
  statusRisk: 'Xavf',
  statusNeutral: 'Meʼyor',
  tileRevenue: 'Tushum',
  tileWonDeals: 'Yutilgan bitimlar',
  tileOpen: 'Jarayonda',
  tileLost: 'Rad etilgan',
  tileCalls: 'Suhbatlar',
  tileTasksDone: 'Bajarilgan vazifa',
  subShareDept: (pct) => `Bo‘lim ulushi ${pct}%`,
  subConversion: (pct) => `Konversiya ${pct}%`,
  subActiveDeals: 'Faol bitimlar',
  subAvgCycle: (days) => `O‘rt. sikl ${days} kun`,
  subOnLine: (dur) => `Liniyada ${dur}`,
  subOverdue: (n) => `Kechikkan: ${n}`,
  subNoOverdue: 'Kechikish yo‘q',
  lossReasonsTitle: 'Asosiy rad etish sabablari',
  moreCount: (n) => `yana +${n}`,
  modulesPill: 'Modullar',
  qcPill: 'Sifat nazorati',
  qcScoreLabel: 'OKK',
  qcRulesTitle: 'Qoidalar bajarilishi',
  qcWeakRulesTitle: 'Zaif qoidalar',
  qcMistakesTitle: 'Ko‘p xatolar',
  qcNoDataTitle: 'OKK moduli ulanmagan yoki baholangan qo‘ng‘iroq yo‘q',
  qcNoDataHint: 'Tanlangan davrda ushbu menejer uchun yakunlangan SI tekshiruvlari yo‘q.',
  qcMinRulesHint: 'Radar uchun kamida 3 ta qoida kerak — quyida foizlar berilgan.',
  teamAvgLegend: 'Jamoa',
  managerLegend: 'Menejer',
  passedOf: (p, t) => `${p} / ${t}`,
  teamShort: (pct) => `jam. ${pct}%`,
  anomTitle: 'Anomaliyalar va xatarlar',
  lblStale: 'Harakatsiz',
  lblNoTask: 'Vazifasiz',
  lblSkips: 'Sakrash',
  lblAnomalies: 'Anomaliya',
  lblFault: 'Aybi bilan',
  unitPcs: 'ta',
  unitDays: 'kun',
};

export function getReportLabels(lang: ExportLang): ReportLabels {
  return lang === 'uz' ? UZ_LABELS : RU_LABELS;
}

export function normalizeLang(lang?: string): ExportLang {
  return lang === 'uz' ? 'uz' : 'ru';
}

export function fmtCompactMoney(val: number | null | undefined, lang: ExportLang = 'ru'): string {
  if (val == null || isNaN(val)) return '0';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    const v = (abs / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1).replace('.', ',');
    return `${sign}${v}${lang === 'uz' ? ' mlrd' : ' млрд'}`;
  }
  if (abs >= 1_000_000) {
    const v = (abs / 1_000_000)
      .toFixed(abs >= 10_000_000 ? 1 : 2)
      .replace(/\.?0+$/, '')
      .replace('.', ',');
    return `${sign}${v}${lang === 'uz' ? ' mln' : ' млн'}`;
  }
  if (abs >= 100_000) {
    const v = Math.round(abs / 1_000);
    return `${sign}${v}${lang === 'uz' ? ' ming' : ' тыс'}`;
  }
  return fmtMoney(val);
}

export function getRuleKey(r: ManagerRuleCompliance): string {
  return r.ruleId ? `id:${r.ruleId}` : `title:${(r.ruleTitle || '').trim().toLowerCase()}`;
}

export function computeTeamRuleAverages(managers: ManagerOverviewItem[]): Map<string, number> {
  const acc = new Map<string, { passed: number; total: number }>();
  for (const m of managers) {
    for (const r of m.calls?.rulesCompliance || []) {
      const key = getRuleKey(r);
      const prev = acc.get(key) || { passed: 0, total: 0 };
      prev.passed += r.passedCount;
      prev.total += r.totalCount;
      acc.set(key, prev);
    }
  }
  const result = new Map<string, number>();
  acc.forEach((v, k) => {
    if (v.total > 0) {
      result.set(k, Math.round((v.passed / v.total) * 1000) / 10);
    }
  });
  return result;
}

export function scoreStatus(score: number): StatusLevel {
  if (score <= 0) return 'neutral';
  if (score >= 75) return 'good';
  if (score >= 50) return 'warn';
  return 'risk';
}

export function computeManagerOverallStatus(
  m: ManagerOverviewItem,
  qcAvailable: boolean,
  anomalyAvailable: boolean
): StatusLevel {
  const hasAny = m.totalLeads > 0 || (m.calls?.totalCalls || 0) > 0 || m.tasksTotal > 0;
  if (!hasAny) return 'neutral';

  let riskFlags = 0;
  let warnFlags = 0;

  if (qcAvailable && m.calls.analyzedCalls > 0) {
    if (m.calls.avgScore < 50) riskFlags += 2;
    else if (m.calls.avgScore < 75) warnFlags += 1;
  }
  if (m.overdueTasksLeads >= 5) riskFlags += 1;
  else if (m.overdueTasksLeads >= 1) warnFlags += 1;

  if (m.noTaskLeads >= 5) riskFlags += 1;
  else if (m.noTaskLeads >= 2) warnFlags += 1;

  if (anomalyAvailable && m.anomalies && m.anomalies.managerFaultCount > 0) {
    if (m.anomalies.managerFaultCount >= 2 || m.anomalies.criticalCount > 0) riskFlags += 1;
    else warnFlags += 1;
  }

  if (m.closedLeads >= 5) {
    if (m.winRate < 10) riskFlags += 1;
    else if (m.winRate < 20) warnFlags += 1;
  }

  if (riskFlags >= 2) return 'risk';
  if (riskFlags === 1 || warnFlags >= 2) return 'warn';
  return 'good';
}

function formatDateShort(lang: ExportLang, now: Date): string {
  const locale = lang === 'uz' ? 'uz-UZ' : 'ru-RU';
  return now.toLocaleDateString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function buildTeamShiftReportData(
  managers: ManagerOverviewItem[],
  options: {
    qcAvailable: boolean;
    anomalyAvailable: boolean;
    brandName: string;
    periodLabel: string;
    lang: ExportLang;
    generatedAt: string;
    dateStamp: string;
  }
): TeamShiftReportData {
  const { qcAvailable, anomalyAvailable, brandName, periodLabel, lang, generatedAt, dateStamp } =
    options;
  const L = getReportLabels(lang);

  const sorted = [...managers].sort((a, b) => {
    const revDiff = (b.revenue || 0) - (a.revenue || 0);
    if (revDiff !== 0) return revDiff;
    const wonDiff = (b.wonLeads || 0) - (a.wonLeads || 0);
    if (wonDiff !== 0) return wonDiff;
    return (b.calls?.avgScore || 0) - (a.calls?.avgScore || 0);
  });

  const totalRevenue = sorted.reduce((acc, m) => acc + (m.revenue || 0), 0);
  const totalWon = sorted.reduce((acc, m) => acc + (m.wonLeads || 0), 0);
  const totalClosed = sorted.reduce((acc, m) => acc + (m.closedLeads || 0), 0);
  const totalConv = totalClosed > 0 ? Math.round((totalWon / totalClosed) * 100) : 0;
  const totalAnswered = sorted.reduce(
    (acc, m) =>
      acc +
      (m.calls?.answeredCalls ?? Math.max(0, (m.calls?.totalCalls || 0) - (m.calls?.missedCalls || 0))),
    0
  );

  let weightedQcSum = 0;
  let weightedQcCnt = 0;
  let totalLowCalls = 0;
  for (const m of sorted) {
    if (m.calls?.analyzedCalls > 0 && m.calls?.avgScore > 0) {
      weightedQcSum += m.calls.avgScore * m.calls.analyzedCalls;
      weightedQcCnt += m.calls.analyzedCalls;
    }
    totalLowCalls += m.calls?.lowScoreCalls || 0;
  }
  const avgQc = weightedQcCnt > 0 ? Math.round(weightedQcSum / weightedQcCnt) : 0;
  const hasTeamQcData = qcAvailable && weightedQcCnt > 0;

  const crmKpis: MetricTileData[] = [
    {
      id: 'team_revenue',
      label: L.kpiRevenue,
      value: fmtCompactMoney(totalRevenue, lang),
      status: 'neutral',
    },
    {
      id: 'team_won',
      label: L.kpiWonDeals,
      value: fmtCount(totalWon),
      subtitle: totalClosed > 0 ? L.subConversion(totalConv) : undefined,
      status: 'good',
    },
    {
      id: 'team_calls',
      label: L.kpiCalls,
      value: fmtCount(totalAnswered),
      status: 'neutral',
    },
  ];

  const qcKpis: MetricTileData[] = [
    {
      id: 'team_qc_avg',
      label: L.kpiAvgQc,
      value: avgQc > 0 ? `${avgQc}` : '—',
      status: scoreStatus(avgQc),
    },
    {
      id: 'team_qc_audited',
      label: L.kpiAudited,
      value: fmtCount(weightedQcCnt),
      status: 'neutral',
    },
    {
      id: 'team_qc_low',
      label: L.kpiLowCalls,
      value: fmtCount(totalLowCalls),
      status: totalLowCalls > 0 ? 'risk' : 'good',
    },
  ];

  const rows: LeaderboardRowData[] = sorted.map((m, i) => {
    const answered =
      m.calls?.answeredCalls ?? Math.max(0, (m.calls?.totalCalls || 0) - (m.calls?.missedCalls || 0));
    return {
      rank: i + 1,
      managerId: m.managerId,
      managerName: m.managerName,
      status: computeManagerOverallStatus(m, qcAvailable, anomalyAvailable),
      revenueValue: m.revenue || 0,
      revenueText: fmtCompactMoney(m.revenue, lang),
      wonDeals: m.wonLeads || 0,
      winRate: m.winRate || 0,
      callsAnswered: answered,
      totalCalls: m.calls?.totalCalls || 0,
      overdueTasks: m.overdueTasksLeads || 0,
      qcScore: qcAvailable && m.calls?.avgScore > 0 ? Math.round(m.calls.avgScore) : null,
      qcAnalyzedCalls: m.calls?.analyzedCalls || 0,
      qcLowCalls: m.calls?.lowScoreCalls || 0,
      anomalyCount: anomalyAvailable && m.anomalies ? m.anomalies.anomalyDealsCount : null,
    };
  });

  const qcRows = [...rows]
    .filter((r) => r.qcAnalyzedCalls > 0 || (r.qcScore ?? 0) > 0)
    .sort((a, b) => (b.qcScore ?? 0) - (a.qcScore ?? 0));

  return {
    kind: 'team',
    brandName,
    periodLabel,
    generatedAt,
    dateStamp,
    lang,
    qcAvailable,
    anomalyAvailable,
    totalManagers: sorted.length,
    crmKpis,
    qcKpis,
    qcRows,
    rows,
    hasTeamQcData,
  };
}

export function buildManagerShiftReportData(
  m: ManagerOverviewItem,
  allManagersForAvg: ManagerOverviewItem[],
  options: {
    qcAvailable: boolean;
    anomalyAvailable: boolean;
    includeTeamAvg: boolean;
    brandName: string;
    periodLabel: string;
    lang: ExportLang;
    generatedAt: string;
    dateStamp: string;
    teamAvgMap?: Map<string, number> | null;
  }
): ManagerShiftReportData {
  const {
    qcAvailable,
    anomalyAvailable,
    includeTeamAvg,
    brandName,
    periodLabel,
    lang,
    generatedAt,
    dateStamp,
  } = options;
  const L = getReportLabels(lang);

  const teamAvgMap =
    options.teamAvgMap !== undefined
      ? options.teamAvgMap
      : qcAvailable && includeTeamAvg && allManagersForAvg.length > 1
      ? computeTeamRuleAverages(allManagersForAvg)
      : null;

  const overallStatus = computeManagerOverallStatus(m, qcAvailable, anomalyAvailable);
  const statusLabel =
    overallStatus === 'good'
      ? L.statusGood
      : overallStatus === 'warn'
      ? L.statusWarn
      : overallStatus === 'risk'
      ? L.statusRisk
      : L.statusNeutral;

  const totalCalls = m.calls?.totalCalls || 0;
  const answeredCalls =
    m.calls?.answeredCalls ?? Math.max(0, totalCalls - (m.calls?.missedCalls || 0));
  const overdueCount = m.overdueTasksLeads || 0;

  const crmTiles: ManagerShiftReportData['crmTiles'] = {
    revenue: {
      id: 'revenue',
      label: L.tileRevenue,
      value: fmtCompactMoney(m.revenue, lang),
      subtitle: L.subShareDept(m.revenueSharePercent || 0),
      status: 'neutral',
    },
    won: {
      id: 'won',
      label: L.tileWonDeals,
      value: fmtCount(m.wonLeads),
      subtitle: L.subConversion(m.winRate || 0),
      status: m.winRate >= 25 ? 'good' : m.winRate >= 12 ? 'warn' : 'neutral',
    },
    open: {
      id: 'open',
      label: L.tileOpen,
      value: fmtCount(m.openLeads),
      subtitle: L.subActiveDeals,
      status: 'neutral',
    },
    lost: {
      id: 'lost',
      label: L.tileLost,
      value: fmtCount(m.lostLeads),
      subtitle: L.subAvgCycle(m.avgCycleDays || 0),
      status: 'neutral',
    },
    calls: {
      id: 'calls',
      label: L.tileCalls,
      value: fmtCount(answeredCalls),
      subtitle: L.subOnLine(fmtDuration(m.calls?.totalDurationSec || 0, lang)),
      status: 'neutral',
    },
    tasks: {
      id: 'tasks',
      label: L.tileTasksDone,
      value: fmtCount(m.tasksCompleted || 0),
      subtitle: overdueCount > 0 ? L.subOverdue(overdueCount) : L.subNoOverdue,
      status: 'neutral',
      subtitleStatus: overdueCount >= 4 ? 'risk' : overdueCount > 0 ? 'warn' : 'good',
    },
  };

  const totalLossCount = (m.topLossReasons || []).reduce((acc, r) => acc + (r.count || 0), 0);
  const lossReasons: LossReasonRowData[] = (m.topLossReasons || []).map((r) => ({
    reason: r.reason || '—',
    count: r.count || 0,
    value: r.lostValue || 0,
    valueText: fmtCompactMoney(r.lostValue || 0, lang),
    sharePercent: totalLossCount > 0 ? Math.round(((r.count || 0) / totalLossCount) * 100) : 0,
  }));

  const qcScore = Math.round(m.calls?.avgScore ?? 0);
  const radarAxes: RadarAxisData[] = (m.calls?.rulesCompliance || []).map((r) => {
    const key = getRuleKey(r);
    return {
      key,
      label: r.ruleTitle,
      percent: Math.round(r.compliancePercent * 10) / 10,
      teamAvgPercent: teamAvgMap ? (teamAvgMap.get(key) ?? null) : null,
      passedCount: r.passedCount,
      totalCount: r.totalCount,
    };
  });

  const qcHasData =
    qcAvailable && ((m.calls?.analyzedCalls || 0) > 0 || radarAxes.length > 0);

  const mistakes: MistakeRowData[] = (m.calls?.topMistakes || []).map((x) => ({
    mistake: x.mistake,
    count: x.count,
  }));

  const anomalyDealsCount = m.anomalies?.anomalyDealsCount || 0;
  const managerFaultCount = m.anomalies?.managerFaultCount || 0;
  const staleLeads = m.staleLeads || 0;
  const noTaskLeads = m.noTaskLeads || 0;
  const stageSkipsCount = m.stageSkipsCount || 0;

  const hasAnomalyActivity =
    anomalyAvailable && (anomalyDealsCount > 0 || managerFaultCount > 0);

  return {
    kind: 'manager',
    managerId: m.managerId,
    managerName: m.managerName,
    email: m.email,
    brandName,
    periodLabel,
    generatedAt,
    dateStamp,
    lang,
    overallStatus,
    statusLabel,
    crmTiles,
    lossReasons,
    qcAvailable,
    qcHasData,
    qcScore,
    qcCompliancePercent: m.calls?.compliancePercent || 0,
    qcAnalyzedCalls: m.calls?.analyzedCalls || 0,
    qcLowCalls: m.calls?.lowScoreCalls || 0,
    radarAxes,
    hasTeamAvg: Boolean(teamAvgMap && teamAvgMap.size > 0),
    mistakes,
    anomalyAvailable,
    hasAnomalyActivity,
    anomalyDealsCount,
    managerFaultCount,
    staleLeads,
    noTaskLeads,
    stageSkipsCount,
  };
}

export function buildShiftReportBundle(options: ExportGenerationOptions): ShiftReportBundle {
  const now = new Date();
  const lang = normalizeLang(options.lang);
  const L = getReportLabels(lang);
  const dateStamp = now.toISOString().slice(0, 10);
  const generatedAt = formatDateShort(lang, now);
  const brandName = (options.accountName || '').trim() || 'CRM';
  const periodLabel = (options.periodLabel || '').trim() || L.allPeriod;

  const avgSource =
    options.allManagersForAvg && options.allManagersForAvg.length > 1
      ? options.allManagersForAvg
      : options.managers;

  const includeTeamAvg = Boolean(
    options.qcAvailable && (options.includeTeamAvg ?? true) && avgSource.length > 1
  );
  const teamAvgMap = includeTeamAvg ? computeTeamRuleAverages(avgSource) : null;

  const team = buildTeamShiftReportData(options.managers, {
    qcAvailable: options.qcAvailable,
    anomalyAvailable: options.anomalyAvailable,
    brandName,
    periodLabel,
    lang,
    generatedAt,
    dateStamp,
  });

  const managers = options.managers.map((m) =>
    buildManagerShiftReportData(m, avgSource, {
      qcAvailable: options.qcAvailable,
      anomalyAvailable: options.anomalyAvailable,
      includeTeamAvg,
      brandName,
      periodLabel,
      lang,
      generatedAt,
      dateStamp,
      teamAvgMap,
    })
  );

  return {
    generatedAt,
    dateStamp,
    brandName,
    periodLabel,
    lang,
    team,
    managers,
  };
}
