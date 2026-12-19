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
  teamTitle: string;
  teamSubtitle: string;
  shiftSummary: string;
  allPeriod: string;
  managersCount: (n: number) => string;
  pageOf: (p: number, t: number) => string;
  kpiRevenue: string;
  kpiWonDeals: string;
  kpiCalls: string;
  kpiAvgQc: string;
  kpiActiveManagers: string;
  colManager: string;
  colRevenue: string;
  colDeals: string;
  colCalls: string;
  colTasks: string;
  colQc: string;
  colRisks: string;
  alertManagersPrefix: (n: number) => string;
  statusGood: string;
  statusWarn: string;
  statusRisk: string;
  statusNeutral: string;
  heroQcLabel: string;
  heroConvLabel: string;
  shareOfDept: (pct: number) => string;
  unitPcs: string;
  unitDays: string;
  unitTimes: string;
  // Sections
  secSales: string;
  secCalls: string;
  secTasks: string;
  secQc: string;
  secRisks: string;
  secLossReasons: string;
  secRules: string;
  secMistakes: string;
  // Sales tiles
  tileRevenue: string;
  tileWon: string;
  tileOpen: string;
  tileLost: string;
  tileAvgCheck: string;
  tileCycle: string;
  potentialSub: (val: string) => string;
  convSub: (pct: number) => string;
  closedSub: (n: number) => string;
  // Calls tiles
  tileAnswered: string;
  tileLineTime: string;
  tileMissed: string;
  tileAvgTalk: string;
  ofCallsSub: (n: number) => string;
  answerRateSub: (pct: number) => string;
  // Tasks tiles
  tileTasksDone: string;
  tileOverdue: string;
  tileNoTask: string;
  tileFieldsFill: string;
  ofTasksSub: (n: number) => string;
  normSub: (pct: number) => string;
  // QC tiles
  tileQcScore: string;
  tileQcCompliance: string;
  tileQcAnalyzed: string;
  tileQcLowCalls: string;
  teamAvgLegend: string;
  managerLegend: string;
  qcNoDataTitle: string;
  qcNoDataHint: string;
  qcMinRulesHint: string;
  passedOf: (p: number, t: number) => string;
  teamShort: (pct: number) => string;
  qcHighLabel: string;
  qcMedLabel: string;
  qcLowLabel: string;
  // Risk & Anomaly tiles
  tileLostValue: string;
  tileStale: string;
  tileSkips: string;
  tileAnomalies: string;
  tileManagerFault: string;
  tileDisputedValue: string;
  moreCount: (n: number) => string;
  noLossReasons: string;
  noAnomaliesNote: string;
  leaderboardFooter: string;
}

const RU_LABELS: ReportLabels = {
  teamTitle: 'Сводка смены · Команда',
  teamSubtitle: 'Рейтинг менеджеров по ключевым показателям',
  shiftSummary: 'Сводка смены',
  allPeriod: 'Весь период',
  managersCount: (n) => `${n} медж.`,
  pageOf: (p, t) => `Стр. ${p} из ${t}`,
  kpiRevenue: 'Выручка команды',
  kpiWonDeals: 'Успешные сделки',
  kpiCalls: 'Звонки (сост.)',
  kpiAvgQc: 'Средний ОКК',
  kpiActiveManagers: 'В смене',
  colManager: 'Менеджер',
  colRevenue: 'Выручка',
  colDeals: 'Сделки',
  colCalls: 'Звонки',
  colTasks: 'Просроч.',
  colQc: 'ОКК',
  colRisks: 'Риски',
  alertManagersPrefix: (n) => `Требуют внимания (${n}):`,
  statusGood: 'В норме',
  statusWarn: 'Внимание',
  statusRisk: 'Риск',
  statusNeutral: 'Мало данных',
  heroQcLabel: 'Балл ОКК',
  heroConvLabel: 'Конверсия',
  shareOfDept: (pct) => `${pct}% отдела`,
  unitPcs: 'шт.',
  unitDays: 'дн.',
  unitTimes: 'раз',
  secSales: 'Продажи и воронка',
  secCalls: 'Звонки и активность',
  secTasks: 'Задачи и дисциплина',
  secQc: 'Контроль качества (ОКК)',
  secRisks: 'Риски и аномалии',
  secLossReasons: 'Причины отказов',
  secRules: 'Выполнение регламента',
  secMistakes: 'Частые ошибки',
  tileRevenue: 'Выручка',
  tileWon: 'Успешные',
  tileOpen: 'В работе',
  tileLost: 'Отказы',
  tileAvgCheck: 'Ср. чек',
  tileCycle: 'Ср. цикл',
  potentialSub: (val) => `на ${val}`,
  convSub: (pct) => `конв. ${pct}%`,
  closedSub: (n) => `из ${n} закр.`,
  tileAnswered: 'Состоялось',
  tileLineTime: 'На линии',
  tileMissed: 'Пропущено',
  tileAvgTalk: 'Ср. разговор',
  ofCallsSub: (n) => `из ${n} зв.`,
  answerRateSub: (pct) => `дозвон ${pct}%`,
  tileTasksDone: 'Выполнено',
  tileOverdue: 'Просрочено',
  tileNoTask: 'Без задач',
  tileFieldsFill: 'Поля CRM',
  ofTasksSub: (n) => `из ${n} задач`,
  normSub: (pct) => `норма ${pct}%`,
  tileQcScore: 'Балл ОКК',
  tileQcCompliance: 'Регламент',
  tileQcAnalyzed: 'Оценено ИИ',
  tileQcLowCalls: 'Низкий балл',
  teamAvgLegend: 'Среднее по команде',
  managerLegend: 'Менеджер',
  qcNoDataTitle: 'Нет данных ОКК за выбранный период',
  qcNoDataHint: 'Завершённые ИИ-проверки звонков по этому менеджеру пока отсутствуют.',
  qcMinRulesHint: 'Для радара нужно от 3 правил — ниже показаны проценты по каждому правилу.',
  passedOf: (p, t) => `${p} из ${t} зв.`,
  teamShort: (pct) => `ком. ${pct}%`,
  qcHighLabel: '≥75',
  qcMedLabel: '50–74',
  qcLowLabel: '<50',
  tileLostValue: 'Потери (сумма)',
  tileStale: 'Зависшие',
  tileSkips: 'Пропуски этапов',
  tileAnomalies: 'Аномальные',
  tileManagerFault: 'По вине медж.',
  tileDisputedValue: 'Спорная сумма',
  moreCount: (n) => `+${n} ещё`,
  noLossReasons: 'Отказов с указанной причиной нет',
  noAnomaliesNote: 'Критичных аномалий не выявлено',
  leaderboardFooter: 'Сортировка по выручке • AmoCRM Analytics',
};

const UZ_LABELS: ReportLabels = {
  teamTitle: 'Smena xulosasi · Jamoa',
  teamSubtitle: 'Asosiy ko‘rsatkichlar bo‘yicha menejerlar reytingi',
  shiftSummary: 'Smena xulosasi',
  allPeriod: 'Butun davr',
  managersCount: (n) => `${n} men.`,
  pageOf: (p, t) => `Sah. ${p} / ${t}`,
  kpiRevenue: 'Jamoa tushumi',
  kpiWonDeals: 'Yutilgan bitimlar',
  kpiCalls: 'Suhbatlar',
  kpiAvgQc: 'O‘rtacha OKK',
  kpiActiveManagers: 'Smenada',
  colManager: 'Menejer',
  colRevenue: 'Tushum',
  colDeals: 'Bitim',
  colCalls: 'Qo‘ng‘.',
  colTasks: 'Kechik.',
  colQc: 'OKK',
  colRisks: 'Xatar',
  alertManagersPrefix: (n) => `Eʼtibor talab qiladi (${n}):`,
  statusGood: 'Meʼyorda',
  statusWarn: 'Diqqat',
  statusRisk: 'Xavf',
  statusNeutral: 'Maʼlumot kam',
  heroQcLabel: 'OKK ball',
  heroConvLabel: 'Konversiya',
  shareOfDept: (pct) => `bo‘lim ${pct}%`,
  unitPcs: 'ta',
  unitDays: 'kun',
  unitTimes: 'marta',
  secSales: 'Sotuvlar va voronka',
  secCalls: 'Qo‘ng‘iroqlar faolligi',
  secTasks: 'Vazifalar va intizom',
  secQc: 'Sifat nazorati (OKK)',
  secRisks: 'Xatarlar va anomaliyalar',
  secLossReasons: 'Rad etish sabablari',
  secRules: 'Reglament bajarilishi',
  secMistakes: 'Ko‘p xatolar',
  tileRevenue: 'Tushum',
  tileWon: 'Yutilgan',
  tileOpen: 'Jarayonda',
  tileLost: 'Rad etilgan',
  tileAvgCheck: 'O‘rt. chek',
  tileCycle: 'O‘rt. sikl',
  potentialSub: (val) => `${val} summa`,
  convSub: (pct) => `konv. ${pct}%`,
  closedSub: (n) => `${n} yopilgandan`,
  tileAnswered: 'Bo‘lib o‘tgan',
  tileLineTime: 'Liniyada',
  tileMissed: 'Javobsiz',
  tileAvgTalk: 'O‘rt. suhbat',
  ofCallsSub: (n) => `${n} tadan`,
  answerRateSub: (pct) => `javob ${pct}%`,
  tileTasksDone: 'Bajarilgan',
  tileOverdue: 'Kechikkan',
  tileNoTask: 'Vazifasiz',
  tileFieldsFill: 'CRM maydon',
  ofTasksSub: (n) => `${n} vazifadan`,
  normSub: (pct) => `meʼyor ${pct}%`,
  tileQcScore: 'OKK ball',
  tileQcCompliance: 'Reglament',
  tileQcAnalyzed: 'SI baholagan',
  tileQcLowCalls: 'Past ball',
  teamAvgLegend: 'Jamoa o‘rtachasi',
  managerLegend: 'Menejer',
  qcNoDataTitle: 'Tanlangan davrda OKK maʼlumoti yo‘q',
  qcNoDataHint: 'Ushbu menejer bo‘yicha yakunlangan SI tekshiruvlari hali mavjud emas.',
  qcMinRulesHint: 'Radar uchun kamida 3 ta qoida kerak — quyida har bir qoida foizi berilgan.',
  passedOf: (p, t) => `${p} / ${t} qo‘ng‘.`,
  teamShort: (pct) => `jam. ${pct}%`,
  qcHighLabel: '≥75',
  qcMedLabel: '50–74',
  qcLowLabel: '<50',
  tileLostValue: 'Yo‘qotish summa',
  tileStale: 'Harakatsiz',
  tileSkips: 'Sakrashlar',
  tileAnomalies: 'Anomaliyalar',
  tileManagerFault: 'Menejer aybi',
  tileDisputedValue: 'Shubhali summa',
  moreCount: (n) => `yana +${n}`,
  noLossReasons: 'Sabab ko‘rsatilgan rad etishlar yo‘q',
  noAnomaliesNote: 'Jiddiy anomaliyalar aniqlanmadi',
  leaderboardFooter: 'Tushum bo‘yicha tartiblangan • AmoCRM Analytics',
};

export function getReportLabels(lang: ExportLang): ReportLabels {
  return lang === 'uz' ? UZ_LABELS : RU_LABELS;
}

export function normalizeLang(lang?: string): ExportLang {
  return lang === 'uz' ? 'uz' : 'ru';
}

export function getInitials(name: string): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'M';
  return parts
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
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
    const v = (abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2).replace(/\.?0+$/, '').replace('.', ',');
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

export function conversionStatus(winRate: number, closedLeads: number): StatusLevel {
  if (closedLeads < 2) return 'neutral';
  if (winRate >= 25) return 'good';
  if (winRate >= 12) return 'warn';
  return 'risk';
}

export function countRiskStatus(count: number, warnAt = 1, riskAt = 4): StatusLevel {
  if (count <= 0) return 'good';
  if (count >= riskAt) return 'risk';
  if (count >= warnAt) return 'warn';
  return 'good';
}

export function computeManagerOverallStatus(
  m: ManagerOverviewItem,
  qcAvailable: boolean,
  anomalyAvailable: boolean
): StatusLevel {
  const hasAnyActivity =
    m.totalLeads > 0 || (m.calls?.totalCalls || 0) > 0 || m.tasksTotal > 0;
  if (!hasAnyActivity) return 'neutral';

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

function formatGeneratedAt(lang: ExportLang, now: Date): string {
  const locale = lang === 'uz' ? 'uz-UZ' : 'ru-RU';
  return now.toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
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
  const totalOpen = sorted.reduce((acc, m) => acc + (m.openLeads || 0), 0);
  const totalAnswered = sorted.reduce(
    (acc, m) =>
      acc +
      (m.calls?.answeredCalls ?? Math.max(0, (m.calls?.totalCalls || 0) - (m.calls?.missedCalls || 0))),
    0
  );
  const totalCalls = sorted.reduce((acc, m) => acc + (m.calls?.totalCalls || 0), 0);
  const answerRate = totalCalls > 0 ? Math.round((totalAnswered / totalCalls) * 100) : 0;

  let weightedQcSum = 0;
  let weightedQcCnt = 0;
  for (const m of sorted) {
    if (m.calls?.analyzedCalls > 0 && m.calls?.avgScore > 0) {
      weightedQcSum += m.calls.avgScore * m.calls.analyzedCalls;
      weightedQcCnt += m.calls.analyzedCalls;
    }
  }
  const avgQc = weightedQcCnt > 0 ? Math.round(weightedQcSum / weightedQcCnt) : 0;

  const kpis: MetricTileData[] = [
    {
      id: 'team_revenue',
      label: L.kpiRevenue,
      value: fmtCompactMoney(totalRevenue, lang),
      subtitle: fmtMoney(totalRevenue),
      accent: 'sales',
      status: 'neutral',
      icon: 'wallet',
    },
    {
      id: 'team_won',
      label: L.kpiWonDeals,
      value: `${fmtCount(totalWon)} ${L.unitPcs}`,
      subtitle: `${L.tileOpen}: ${fmtCount(totalOpen)}`,
      accent: 'good',
      status: 'good',
      icon: 'trophy',
    },
    {
      id: 'team_calls',
      label: L.kpiCalls,
      value: fmtCount(totalAnswered),
      subtitle: totalCalls > 0 ? L.answerRateSub(answerRate) : L.ofCallsSub(0),
      accent: 'calls',
      status: 'neutral',
      icon: 'phone_call',
    },
    qcAvailable
      ? {
          id: 'team_qc',
          label: L.kpiAvgQc,
          value: avgQc > 0 ? `${avgQc} / 100` : '—',
          subtitle: weightedQcCnt > 0 ? L.ofCallsSub(weightedQcCnt) : undefined,
          accent: 'qc',
          status: scoreStatus(avgQc),
          icon: 'shield_check',
        }
      : {
          id: 'team_active',
          label: L.kpiActiveManagers,
          value: String(sorted.length),
          subtitle: L.managersCount(sorted.length),
          accent: 'tasks',
          status: 'neutral',
          icon: 'users',
        },
  ];

  const criticalAlertNames: string[] = [];
  const rows: LeaderboardRowData[] = sorted.map((m, i) => {
    const status = computeManagerOverallStatus(m, qcAvailable, anomalyAvailable);
    if (status === 'risk') {
      criticalAlertNames.push(m.managerName);
    }
    const answered =
      m.calls?.answeredCalls ?? Math.max(0, (m.calls?.totalCalls || 0) - (m.calls?.missedCalls || 0));

    return {
      rank: i + 1,
      managerId: m.managerId,
      managerName: m.managerName,
      status,
      revenueValue: m.revenue || 0,
      revenueText: fmtCompactMoney(m.revenue, lang),
      wonDeals: m.wonLeads || 0,
      winRate: m.winRate || 0,
      callsAnswered: answered,
      totalCalls: m.calls?.totalCalls || 0,
      avgDurationText: fmtAvgCall(m.calls?.answeredAvgDurationSec ?? m.calls?.avgDurationSec ?? 0),
      tasksCompleted: m.tasksCompleted || 0,
      overdueTasks: m.overdueTasksLeads || 0,
      noTaskLeads: m.noTaskLeads || 0,
      qcScore: qcAvailable && m.calls?.avgScore > 0 ? m.calls.avgScore : null,
      anomalyCount:
        anomalyAvailable && m.anomalies ? m.anomalies.anomalyDealsCount : null,
    };
  });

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
    kpis,
    rows,
    criticalAlertCount: criticalAlertNames.length,
    criticalAlertNames,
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

  const qcScore = m.calls?.avgScore ?? 0;
  const qcHasData = qcAvailable && ((m.calls?.analyzedCalls || 0) > 0 || (m.calls?.rulesCompliance?.length || 0) > 0);
  const showQcHero = qcAvailable && qcScore > 0;

  const heroBadgeLabel = showQcHero ? L.heroQcLabel : L.heroConvLabel;
  const heroBadgeValue = showQcHero ? `${qcScore}` : `${m.winRate}%`;
  const heroBadgeStatus = showQcHero
    ? scoreStatus(qcScore)
    : conversionStatus(m.winRate, m.closedLeads);

  // Deal shares
  const totalDeals = Math.max(m.totalLeads, 1);
  const wonPct = m.totalLeads > 0 ? Math.round((m.wonLeads / totalDeals) * 100) : 0;
  const openPct = m.totalLeads > 0 ? Math.round((m.openLeads / totalDeals) * 100) : 0;
  const lostPct = m.totalLeads > 0 ? Math.max(0, 100 - wonPct - openPct) : 0;

  // Task health
  const openTot = Math.max(m.openLeads, 1);
  const healthyPct = m.openLeads > 0 ? Math.round((m.healthyLeads / openTot) * 100) : 100;

  // Calls
  const totalCalls = m.calls?.totalCalls || 0;
  const answeredCalls =
    m.calls?.answeredCalls ?? Math.max(0, totalCalls - (m.calls?.missedCalls || 0));
  const answerRate = totalCalls > 0 ? Math.round((answeredCalls / totalCalls) * 100) : 0;
  const avgTalkSec = m.calls?.answeredAvgDurationSec ?? m.calls?.avgDurationSec ?? 0;

  // Sales tiles (clean single primary value per tile!)
  const salesTiles: MetricTileData[] = [
    {
      id: 'revenue',
      label: L.tileRevenue,
      value: fmtCompactMoney(m.revenue, lang),
      subtitle: L.shareOfDept(m.revenueSharePercent || 0),
      accent: 'sales',
      status: 'neutral',
      icon: 'wallet',
    },
    {
      id: 'won',
      label: L.tileWon,
      value: `${fmtCount(m.wonLeads)} ${L.unitPcs}`,
      subtitle: L.convSub(m.winRate),
      accent: 'good',
      status: conversionStatus(m.winRate, m.closedLeads),
      icon: 'trophy',
    },
    {
      id: 'open',
      label: L.tileOpen,
      value: `${fmtCount(m.openLeads)} ${L.unitPcs}`,
      subtitle: m.openValue > 0 ? L.potentialSub(fmtCompactMoney(m.openValue, lang)) : undefined,
      accent: 'sales',
      status: 'neutral',
      icon: 'briefcase',
    },
    {
      id: 'lost',
      label: L.tileLost,
      value: `${fmtCount(m.lostLeads)} ${L.unitPcs}`,
      subtitle: m.closedLeads > 0 ? L.closedSub(m.closedLeads) : undefined,
      accent: 'risk',
      status: m.lostLeads > m.wonLeads && m.closedLeads >= 3 ? 'warn' : 'neutral',
      icon: 'x_circle',
    },
    {
      id: 'avg_check',
      label: L.tileAvgCheck,
      value: fmtCompactMoney(m.avgCheck, lang),
      accent: 'sales',
      status: 'neutral',
      icon: 'receipt',
    },
    {
      id: 'cycle',
      label: L.tileCycle,
      value: `${m.avgCycleDays || 0} ${L.unitDays}`,
      accent: 'neutral',
      status: 'neutral',
      icon: 'clock',
    },
  ];

  const callTiles: MetricTileData[] = [
    {
      id: 'answered',
      label: L.tileAnswered,
      value: fmtCount(answeredCalls),
      subtitle: L.answerRateSub(answerRate),
      accent: 'calls',
      status: totalCalls >= 5 && answerRate < 50 ? 'warn' : 'good',
      icon: 'phone_call',
    },
    {
      id: 'line_time',
      label: L.tileLineTime,
      value: fmtDuration(m.calls?.totalDurationSec || 0, lang),
      accent: 'calls',
      status: 'neutral',
      icon: 'clock',
    },
    {
      id: 'missed',
      label: L.tileMissed,
      value: fmtCount(m.calls?.missedCalls || 0),
      subtitle: L.ofCallsSub(totalCalls),
      accent: 'risk',
      status:
        totalCalls >= 5 && (m.calls?.missedCalls || 0) / totalCalls >= 0.4
          ? 'risk'
          : (m.calls?.missedCalls || 0) > 0
          ? 'warn'
          : 'good',
      icon: 'phone_missed',
    },
    {
      id: 'avg_talk',
      label: L.tileAvgTalk,
      value: fmtAvgCall(avgTalkSec),
      accent: 'calls',
      status: 'neutral',
      icon: 'timer',
    },
  ];

  const taskTiles: MetricTileData[] = [
    {
      id: 'tasks_done',
      label: L.tileTasksDone,
      value: fmtCount(m.tasksCompleted || 0),
      subtitle: L.ofTasksSub(m.tasksTotal || 0),
      accent: 'tasks',
      status: 'good',
      icon: 'check_square',
    },
    {
      id: 'tasks_overdue',
      label: L.tileOverdue,
      value: fmtCount(m.overdueTasksLeads || 0),
      accent: 'risk',
      status: countRiskStatus(m.overdueTasksLeads || 0, 1, 4),
      icon: 'alert_circle',
    },
    {
      id: 'no_task',
      label: L.tileNoTask,
      value: fmtCount(m.noTaskLeads || 0),
      accent: 'warn',
      status: countRiskStatus(m.noTaskLeads || 0, 1, 4),
      icon: 'alert_triangle',
    },
    {
      id: 'fields_fill',
      label: L.tileFieldsFill,
      value: `${m.fieldsFillPercent || 0}%`,
      accent: 'sales',
      status:
        (m.fieldsFillPercent || 0) >= 80
          ? 'good'
          : (m.fieldsFillPercent || 0) >= 50
          ? 'warn'
          : 'risk',
      icon: 'file_check',
    },
  ];

  const qcMediumCalls =
    m.calls?.mediumScoreCalls ??
    Math.max(
      0,
      (m.calls?.analyzedCalls || 0) -
        (m.calls?.highScoreCalls || 0) -
        (m.calls?.lowScoreCalls || 0)
    );

  const qcSummaryTiles: MetricTileData[] = [
    {
      id: 'qc_score',
      label: L.tileQcScore,
      value: qcScore > 0 ? `${qcScore}` : '—',
      subtitle: '/ 100',
      accent: 'qc',
      status: scoreStatus(qcScore),
      icon: 'shield_check',
    },
    {
      id: 'qc_compliance',
      label: L.tileQcCompliance,
      value: `${m.calls?.compliancePercent || 0}%`,
      accent: 'qc',
      status: scoreStatus(m.calls?.compliancePercent || 0),
      icon: 'target',
    },
    {
      id: 'qc_analyzed',
      label: L.tileQcAnalyzed,
      value: fmtCount(m.calls?.analyzedCalls || 0),
      accent: 'calls',
      status: 'neutral',
      icon: 'sparkles',
    },
    {
      id: 'qc_low',
      label: L.tileQcLowCalls,
      value: fmtCount(m.calls?.lowScoreCalls || 0),
      accent: 'risk',
      status: countRiskStatus(m.calls?.lowScoreCalls || 0, 1, 3),
      icon: 'alert_circle',
    },
  ];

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

  const mistakes: MistakeRowData[] = (m.calls?.topMistakes || []).map((x) => ({
    mistake: x.mistake,
    count: x.count,
  }));

  const riskTiles: MetricTileData[] = [
    {
      id: 'lost_value',
      label: L.tileLostValue,
      value: fmtCompactMoney(m.lostValue || 0, lang),
      accent: 'risk',
      status: (m.lostValue || 0) > 0 ? 'warn' : 'good',
      icon: 'x_circle',
    },
    {
      id: 'stale',
      label: L.tileStale,
      value: `${fmtCount(m.staleLeads || 0)} ${L.unitPcs}`,
      accent: 'warn',
      status: countRiskStatus(m.staleLeads || 0, 1, 4),
      icon: 'clock',
    },
    {
      id: 'skips',
      label: L.tileSkips,
      value: `${fmtCount(m.stageSkipsCount || 0)} ${L.unitTimes}`,
      accent: 'warn',
      status: countRiskStatus(m.stageSkipsCount || 0, 2, 6),
      icon: 'git_skip',
    },
  ];

  if (anomalyAvailable && m.anomalies) {
    riskTiles.push(
      {
        id: 'anomalies',
        label: L.tileAnomalies,
        value: `${fmtCount(m.anomalies.anomalyDealsCount)} ${L.unitPcs}`,
        accent: 'risk',
        status: countRiskStatus(m.anomalies.anomalyDealsCount, 1, 3),
        icon: 'flame',
      },
      {
        id: 'manager_fault',
        label: L.tileManagerFault,
        value: `${fmtCount(m.anomalies.managerFaultCount)} ${L.unitPcs}`,
        accent: 'risk',
        status: countRiskStatus(m.anomalies.managerFaultCount, 1, 2),
        icon: 'alert_triangle',
      },
      {
        id: 'disputed_value',
        label: L.tileDisputedValue,
        value: fmtCompactMoney(m.anomalies.anomalyLostValue, lang),
        accent: 'risk',
        status: m.anomalies.anomalyLostValue > 0 ? 'risk' : 'good',
        icon: 'wallet',
      }
    );
  }

  const totalLossCount = (m.topLossReasons || []).reduce((acc, r) => acc + (r.count || 0), 0);
  const lossReasons: LossReasonRowData[] = (m.topLossReasons || []).map((r) => ({
    reason: r.reason || '—',
    count: r.count || 0,
    value: r.lostValue || 0,
    valueText: fmtCompactMoney(r.lostValue || 0, lang),
    sharePercent: totalLossCount > 0 ? Math.round(((r.count || 0) / totalLossCount) * 100) : 0,
  }));

  return {
    kind: 'manager',
    managerId: m.managerId,
    managerName: m.managerName,
    initials: getInitials(m.managerName),
    email: m.email,
    brandName,
    periodLabel,
    generatedAt,
    dateStamp,
    lang,
    overallStatus,
    statusLabel,
    heroBadgeLabel,
    heroBadgeValue,
    heroBadgeStatus,
    revenueShareText: L.shareOfDept(m.revenueSharePercent || 0),
    totalLeads: m.totalLeads || 0,
    wonLeads: m.wonLeads || 0,
    openLeads: m.openLeads || 0,
    lostLeads: m.lostLeads || 0,
    winRate: m.winRate || 0,
    salesTiles,
    dealSegments: [
      { key: 'won', label: L.tileWon, count: m.wonLeads, percent: wonPct, color: '#10b981' },
      { key: 'open', label: L.tileOpen, count: m.openLeads, percent: openPct, color: '#3b82f6' },
      { key: 'lost', label: L.tileLost, count: m.lostLeads, percent: lostPct, color: '#f43f5e' },
    ],
    healthyPct,
    taskTiles,
    answerRate,
    callTiles,
    qcAvailable,
    qcHasData,
    qcScore,
    qcCompliancePercent: m.calls?.compliancePercent || 0,
    qcAnalyzedCalls: m.calls?.analyzedCalls || 0,
    qcHighCalls: m.calls?.highScoreCalls || 0,
    qcMediumCalls,
    qcLowCalls: m.calls?.lowScoreCalls || 0,
    qcSummaryTiles,
    radarAxes,
    hasTeamAvg: Boolean(teamAvgMap && teamAvgMap.size > 0),
    mistakes,
    anomalyAvailable,
    hasAnomaliesObject: Boolean(m.anomalies),
    lostValueText: fmtCompactMoney(m.lostValue || 0, lang),
    staleLeads: m.staleLeads || 0,
    stageSkipsCount: m.stageSkipsCount || 0,
    riskTiles,
    lossReasons,
  };
}

export function buildShiftReportBundle(options: ExportGenerationOptions): ShiftReportBundle {
  const now = new Date();
  const lang = normalizeLang(options.lang);
  const L = getReportLabels(lang);
  const dateStamp = now.toISOString().slice(0, 10);
  const generatedAt = formatGeneratedAt(lang, now);
  const brandName = (options.accountName || '').trim() || 'AmoCRM Analytics';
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
