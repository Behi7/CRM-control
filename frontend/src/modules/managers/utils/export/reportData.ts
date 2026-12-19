import {
  ManagerOverviewItem,
  ManagerRuleCompliance,
  fmtAvgCall,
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
  allPeriod: string;
  pageOf: (p: number, t: number) => string;
  // Team CRM KPIs
  kpiRevenue: string;
  kpiCalls: string;
  kpiDiscipline: string;
  subWonConv: (won: number, conv: number) => string;
  subOverdue: (n: number) => string;
  // Team CRM 5-col table headers
  colManager: string;
  colRevenue: string;
  colWonLost: string;
  colInOut: string;
  colNoTaskOverdue: string;
  // Team QC KPIs
  kpiAvgQc: string;
  kpiAudited: string;
  kpiLowCalls: string;
  // Band 1: Sales
  bandSales: string;
  avgCycleInline: (days: number) => string;
  lblRevenue: string;
  lblConversion: string;
  lblAvgCheck: string;
  lblDealsTotal: string;
  lblWon: string;
  lblLost: string;
  lblInWork: string;
  // Band 2: Calls
  bandCalls: string;
  lblCallsTotal: string;
  lblInbound: string;
  lblOutbound: string;
  lblAnswered: string;
  lblMissed: string;
  lblOnLine: string;
  subAvgTalk: (t: string) => string;
  // Band 3: Tasks & Discipline
  bandTasks: string;
  lblNoTask: string;
  lblOverdueDeals: string;
  lblStale: string;
  lblTasks: string;
  lblStageSkips: string;
  lblFields: string;
  // Optional Loss reasons card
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
  lblSkips: string;
  lblAnomalies: string;
  lblFault: string;
  unitPcs: string;
}

const RU_LABELS: ReportLabels = {
  teamCrmTitle: 'Сводка команды · CRM',
  teamQcTitle: 'Контроль качества · Команда',
  allPeriod: 'Весь период',
  pageOf: (p, t) => `${p} / ${t}`,
  kpiRevenue: 'Выручка',
  kpiCalls: 'Звонки',
  kpiDiscipline: 'Без задач',
  subWonConv: (won, conv) => `Усп.: ${won} · ${conv}%`,
  subOverdue: (n) => `Просроч.: ${n}`,
  colManager: 'Менеджер',
  colRevenue: 'Выручка',
  colWonLost: 'Усп./Отк.',
  colInOut: 'Вх/Исх',
  colNoTaskOverdue: 'Без з./Пр.',
  kpiAvgQc: 'Средний ОКК',
  kpiAudited: 'Оценено ИИ',
  kpiLowCalls: 'С ошибками',
  bandSales: 'ПРОДАЖИ',
  avgCycleInline: (days) => `Ср. цикл: ${days} дн.`,
  lblRevenue: 'Выручка',
  lblConversion: 'Конверсия',
  lblAvgCheck: 'Ср. чек',
  lblDealsTotal: 'Сделок',
  lblWon: 'Успешные',
  lblLost: 'Отказы',
  lblInWork: 'В работе',
  bandCalls: 'ЗВОНКИ',
  lblCallsTotal: 'Звонков',
  lblInbound: 'Входящие',
  lblOutbound: 'Исходящие',
  lblAnswered: 'Состоявшиеся',
  lblMissed: 'Недозвоны',
  lblOnLine: 'На линии',
  subAvgTalk: (t) => `ср. ${t}`,
  bandTasks: 'ЗАДАЧИ И ДИСЦИПЛИНА',
  lblNoTask: 'Без задач',
  lblOverdueDeals: 'Просроч. сделок',
  lblStale: 'Зависшие',
  lblTasks: 'Задачи',
  lblStageSkips: 'Пропуски этапов',
  lblFields: 'Поля',
  lossReasonsTitle: 'Причины отказов',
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
  lblSkips: 'Пропуски',
  lblAnomalies: 'Аномалии',
  lblFault: 'По вине',
  unitPcs: 'шт.',
};

const UZ_LABELS: ReportLabels = {
  teamCrmTitle: 'Jamoa xulosasi · CRM',
  teamQcTitle: 'Sifat nazorati · Jamoa',
  allPeriod: 'Butun davr',
  pageOf: (p, t) => `${p} / ${t}`,
  kpiRevenue: 'Tushum',
  kpiCalls: 'Qo‘ng‘iroqlar',
  kpiDiscipline: 'Vazifasiz',
  subWonConv: (won, conv) => `Yut.: ${won} · ${conv}%`,
  subOverdue: (n) => `Kechik.: ${n}`,
  colManager: 'Menejer',
  colRevenue: 'Tushum',
  colWonLost: 'Muv./Rad',
  colInOut: 'Kir/Chiq',
  colNoTaskOverdue: 'Vaz./Kech.',
  kpiAvgQc: 'O‘rtacha OKK',
  kpiAudited: 'SI baholagan',
  kpiLowCalls: 'Xatoli',
  bandSales: 'SOTUV',
  avgCycleInline: (days) => `O‘rt. sikl: ${days} kun`,
  lblRevenue: 'Tushum',
  lblConversion: 'Konversiya',
  lblAvgCheck: 'O‘rt. chek',
  lblDealsTotal: 'Bitimlar',
  lblWon: 'Muvaffaqiyatli',
  lblLost: 'Rad etildi',
  lblInWork: 'Jarayonda',
  bandCalls: 'QO‘NG‘IROQLAR',
  lblCallsTotal: 'Qo‘ng‘iroqlar',
  lblInbound: 'Kiruvchi',
  lblOutbound: 'Chiquvchi',
  lblAnswered: 'Suhbatlar',
  lblMissed: 'Javobsiz',
  lblOnLine: 'Liniyada',
  subAvgTalk: (t) => `o‘rt. ${t}`,
  bandTasks: 'VAZIFALAR',
  lblNoTask: 'Vazifasiz',
  lblOverdueDeals: 'Kechikkan',
  lblStale: 'Harakatsiz',
  lblTasks: 'Vazifalar',
  lblStageSkips: 'Bosqich sakrashi',
  lblFields: 'Maydonlar',
  lossReasonsTitle: 'Rad etish sabablari',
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
  lblSkips: 'Sakrash',
  lblAnomalies: 'Anomaliya',
  lblFault: 'Aybi bilan',
  unitPcs: 'ta',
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

function conversionStatus(winRate: number, closedLeads: number): StatusLevel {
  if (closedLeads < 2) return 'neutral';
  if (winRate >= 25) return 'good';
  if (winRate >= 12) return 'warn';
  return 'risk';
}

function toDisplayDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}` : raw.trim();
}

function parsePeriodMeta(
  rawPeriod: string | undefined,
  lang: ExportLang,
  todayDmy: string
): { periodLabel: string; isSingleDay: boolean; showFooterDate: boolean } {
  const L = getReportLabels(lang);
  const clean = (rawPeriod || '').trim();
  if (!clean) {
    return { periodLabel: L.allPeriod, isSingleDay: false, showFooterDate: true };
  }

  const parts = clean.split(/\s*[—–]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 2) {
    const start = toDisplayDate(parts[0]);
    const end = toDisplayDate(parts[1]);
    if (start === end) {
      return {
        periodLabel: start,
        isSingleDay: true,
        showFooterDate: start !== todayDmy,
      };
    }
    return {
      periodLabel: `${start} — ${end}`,
      isSingleDay: false,
      showFooterDate: end !== todayDmy,
    };
  }

  const single = toDisplayDate(clean);
  const isDateOnly = /^\d{2}\.\d{2}\.\d{4}$/.test(single);
  return {
    periodLabel: single,
    isSingleDay: isDateOnly,
    showFooterDate: isDateOnly ? single !== todayDmy : true,
  };
}

function formatDateShort(now: Date): string {
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export function buildTeamShiftReportData(
  managers: ManagerOverviewItem[],
  options: {
    qcAvailable: boolean;
    anomalyAvailable: boolean;
    brandName: string;
    periodLabel: string;
    generatedAt: string;
    showFooterDate: boolean;
    isSingleDay: boolean;
    dateStamp: string;
    lang: ExportLang;
  }
): TeamShiftReportData {
  const {
    qcAvailable,
    anomalyAvailable,
    brandName,
    periodLabel,
    lang,
    generatedAt,
    showFooterDate,
    isSingleDay,
    dateStamp,
  } = options;
  const L = getReportLabels(lang);

  const sorted = [...managers].sort((a, b) => {
    const revDiff = (b.revenue || 0) - (a.revenue || 0);
    if (revDiff !== 0) return revDiff;
    const wonDiff = (b.wonLeads || 0) - (a.wonLeads || 0);
    if (wonDiff !== 0) return wonDiff;
    return (b.calls?.totalCalls || 0) - (a.calls?.totalCalls || 0);
  });

  const totalRevenue = sorted.reduce((acc, m) => acc + (m.revenue || 0), 0);
  const totalWon = sorted.reduce((acc, m) => acc + (m.wonLeads || 0), 0);
  const totalClosed = sorted.reduce((acc, m) => acc + (m.closedLeads || 0), 0);
  const teamWinRate = totalClosed > 0 ? Math.round((totalWon / totalClosed) * 100) : 0;

  const totalCalls = sorted.reduce((acc, m) => acc + (m.calls?.totalCalls || 0), 0);
  const totalIn = sorted.reduce((acc, m) => acc + (m.calls?.inboundCalls || 0), 0);
  const totalOut = sorted.reduce((acc, m) => acc + (m.calls?.outboundCalls || 0), 0);

  const totalNoTask = sorted.reduce((acc, m) => acc + (m.noTaskLeads || 0), 0);
  const totalOverdue = sorted.reduce((acc, m) => acc + (m.overdueTasksLeads || 0), 0);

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
      subtitle: L.subWonConv(totalWon, teamWinRate),
      status: 'neutral',
    },
    {
      id: 'team_calls',
      label: L.kpiCalls,
      value: fmtCount(totalCalls),
      subtitle: `${totalIn} · ${totalOut}`,
      status: 'neutral',
    },
    {
      id: 'team_discipline',
      label: L.kpiDiscipline,
      value: fmtCount(totalNoTask),
      subtitle: L.subOverdue(totalOverdue),
      status: totalNoTask > 0 ? 'risk' : 'good',
      subtitleStatus: totalOverdue > 0 ? 'risk' : 'good',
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
      m.calls?.answeredCalls ??
      Math.max(0, (m.calls?.totalCalls || 0) - (m.calls?.missedCalls || 0));
    return {
      rank: i + 1,
      managerId: m.managerId,
      managerName: m.managerName,
      revenueValue: m.revenue || 0,
      revenueText: fmtCompactMoney(m.revenue, lang),
      wonDeals: m.wonLeads || 0,
      closedDeals: m.closedLeads || 0,
      winRate: m.winRate || 0,
      inboundCalls: m.calls?.inboundCalls || 0,
      outboundCalls: m.calls?.outboundCalls || 0,
      callsAnswered: answered,
      totalCalls: m.calls?.totalCalls || 0,
      noTaskLeads: m.noTaskLeads || 0,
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
    showFooterDate,
    isSingleDay,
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
    showFooterDate: boolean;
    isSingleDay: boolean;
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
    showFooterDate,
    isSingleDay,
    dateStamp,
  } = options;

  const teamAvgMap =
    options.teamAvgMap !== undefined
      ? options.teamAvgMap
      : qcAvailable && includeTeamAvg && allManagersForAvg.length > 1
      ? computeTeamRuleAverages(allManagersForAvg)
      : null;

  const totalCalls = m.calls?.totalCalls || 0;
  const answeredCalls =
    m.calls?.answeredCalls ?? Math.max(0, totalCalls - (m.calls?.missedCalls || 0));
  const avgTalkSec = m.calls?.answeredAvgDurationSec ?? m.calls?.avgDurationSec ?? 0;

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
    showFooterDate,
    isSingleDay,
    dateStamp,
    lang,
    sales: {
      revenueText: fmtCompactMoney(m.revenue, lang),
      winRate: m.winRate || 0,
      winRateStatus: conversionStatus(m.winRate || 0, m.closedLeads || 0),
      avgCheckText: fmtCompactMoney(m.avgCheck, lang),
      avgCycleDays: m.avgCycleDays || 0,
      totalLeads: m.totalLeads || 0,
      wonLeads: m.wonLeads || 0,
      lostLeads: m.lostLeads || 0,
      lostValue: m.lostValue || 0,
      lostValueText: fmtCompactMoney(m.lostValue, lang),
      openLeads: m.openLeads || 0,
      openValue: m.openValue || 0,
      openValueText: fmtCompactMoney(m.openValue, lang),
    },
    calls: {
      totalCalls,
      inboundCalls: m.calls?.inboundCalls || 0,
      outboundCalls: m.calls?.outboundCalls || 0,
      answeredCalls,
      missedCalls: m.calls?.missedCalls || 0,
      totalDurationText: fmtDuration(m.calls?.totalDurationSec || 0, lang),
      avgTalkText: fmtAvgCall(avgTalkSec),
    },
    tasks: {
      noTaskLeads,
      overdueTasksLeads: m.overdueTasksLeads || 0,
      staleLeads,
      tasksCompleted: m.tasksCompleted || 0,
      tasksTotal: m.tasksTotal || 0,
      stageSkipsCount,
      fieldsFillPercent: m.fieldsFillPercent || 0,
    },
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
  const dateStamp = now.toISOString().slice(0, 10);
  const generatedAt = formatDateShort(now);
  const brandName = (options.accountName || '').trim() || 'CRM';
  const { periodLabel, isSingleDay, showFooterDate } = parsePeriodMeta(
    options.periodLabel,
    lang,
    generatedAt
  );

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
    showFooterDate,
    isSingleDay,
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
      showFooterDate,
      isSingleDay,
      dateStamp,
      teamAvgMap,
    })
  );

  return {
    generatedAt,
    showFooterDate,
    isSingleDay,
    dateStamp,
    brandName,
    periodLabel,
    lang,
    team,
    managers,
  };
}
