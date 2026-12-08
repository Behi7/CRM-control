import { jsPDF } from 'jspdf';
import {
  ManagerOverviewItem,
  fmtMoney,
  fmtDuration,
  fmtAvgCall,
} from '../api/managersApi';

export type ManagersExportFormat = 'pdf' | 'jpg' | 'png';

export interface ManagersExportOptions {
  managers: ManagerOverviewItem[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  accountName?: string;
  periodLabel?: string;
  lang?: string;
}

const FONT_FAMILY = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

function loadLogoImage(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/logo.png';
  });
}

function drawLogoWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  logoImg: HTMLImageElement | null
) {
  if (!logoImg || !logoImg.width || !logoImg.height) return;
  ctx.save();
  ctx.globalAlpha = 0.18;
  const targetW = width * 0.5;
  const targetH = targetW * (logoImg.height / logoImg.width);
  ctx.drawImage(logoImg, (width - targetW) / 2, (height - targetH) / 2, targetW, targetH);
  ctx.restore();
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapLine(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const clean = (text || '').trim();
  if (!clean || ctx.measureText(clean).width <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 1 && ctx.measureText(cut + '…').width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return cut.trimEnd() + '…';
}

function drawTileGrid(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  title: string,
  tiles: Array<{ label: string; value: string; sub?: string; color: string }>
): number {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = `700 12px ${FONT_FAMILY}`;
  ctx.fillText(title, x, y + 12);

  const topY = y + 22;
  const gap = 12;
  const cols = tiles.length;
  const tileW = (w - gap * (cols - 1)) / cols;
  const tileH = 84;

  tiles.forEach((t, idx) => {
    const tx = x + idx * (tileW + gap);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, tx, topY, tileW, tileH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = `700 10px ${FONT_FAMILY}`;
    ctx.fillText(wrapLine(ctx, t.label, tileW - 22), tx + 12, topY + 22);

    ctx.fillStyle = t.color;
    ctx.font = `800 20px ${FONT_FAMILY}`;
    ctx.fillText(wrapLine(ctx, t.value, tileW - 22), tx + 12, topY + 50);

    if (t.sub) {
      ctx.fillStyle = '#64748b';
      ctx.font = `500 10px ${FONT_FAMILY}`;
      ctx.fillText(wrapLine(ctx, t.sub, tileW - 22), tx + 12, topY + 70);
    }
  });

  return topY + tileH + 22;
}

function drawManagerDossierCanvas(
  ctx: CanvasRenderingContext2D,
  m: ManagerOverviewItem,
  opts: {
    width: number;
    height: number;
    qcAvailable: boolean;
    anomalyAvailable: boolean;
    accountName?: string;
    periodLabel?: string;
    lang: string;
    isA4Page: boolean;
    logoImg: HTMLImageElement | null;
  }
) {
  const { width, height, qcAvailable, anomalyAvailable, accountName, periodLabel, lang, isA4Page, logoImg } = opts;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  drawLogoWatermark(ctx, width, height, logoImg);

  if (!isA4Page) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 1, 1, width - 2, height - 2, 24);
    ctx.stroke();
  }

  const padX = 44;
  const contentW = width - padX * 2;
  let curY = 36;

  // Header Banner
  const headerH = 104;
  const headerGrad = ctx.createLinearGradient(padX, curY, width - padX, curY + headerH);
  headerGrad.addColorStop(0, '#0f172a');
  headerGrad.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = headerGrad;
  roundRectPath(ctx, padX, curY, contentW, headerH, 20);
  ctx.fill();

  const avatarX = padX + 52;
  const avatarY = curY + headerH / 2;
  ctx.fillStyle = '#3b82f6';
  ctx.beginPath();
  ctx.arc(avatarX, avatarY, 28, 0, Math.PI * 2);
  ctx.fill();

  const fallbackInitial = lang === 'uz' ? 'M' : 'М';
  const initials = (m.managerName || fallbackInitial)
    .split(/\s+/)
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials || fallbackInitial, avatarX, avatarY + 1);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#93c5fd';
  ctx.font = `600 12px ${FONT_FAMILY}`;
  const subLabel = [
    lang === 'uz' ? 'MENEJER PROFILI' : 'ДОСЬЕ МЕНЕДЖЕРА',
    accountName ? accountName.toUpperCase() : '',
    periodLabel || '',
  ]
    .filter(Boolean)
    .join('  •  ');
  ctx.fillText(subLabel, padX + 96, curY + 37);

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 25px ${FONT_FAMILY}`;
  ctx.fillText(wrapLine(ctx, m.managerName, contentW - 300), padX + 96, curY + 72);

  // Right badge: Conversion / Revenue share
  const badgeW = 165;
  const badgeH = 64;
  const badgeX = width - padX - badgeW - 20;
  const badgeY = curY + (headerH - badgeH) / 2;
  ctx.fillStyle = '#ecfdf5';
  ctx.strokeStyle = '#a7f3d0';
  ctx.lineWidth = 2;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#047857';
  ctx.textAlign = 'center';
  ctx.font = `700 10px ${FONT_FAMILY}`;
  ctx.fillText(lang === 'uz' ? 'KONVERSIYA' : 'КОНВЕРСИЯ', badgeX + badgeW / 2, badgeY + 21);
  ctx.font = `800 24px ${FONT_FAMILY}`;
  ctx.fillText(`${m.winRate}%`, badgeX + badgeW / 2, badgeY + 50);

  curY += headerH + 22;

  // Section 1: Sales & Funnel
  curY = drawTileGrid(
    ctx,
    padX,
    curY,
    contentW,
    lang === 'uz' ? 'SOTUVLAR VA VORONKA' : 'ПРОДАЖИ И ВОРОНКА',
    [
      {
        label: lang === 'uz' ? 'TUSHUM' : 'ВЫРУЧКА',
        value: fmtMoney(m.revenue),
        sub: `${m.revenueSharePercent}% ${lang === 'uz' ? 'bo‘limdan' : 'отдела'}`,
        color: '#059669',
      },
      {
        label: lang === 'uz' ? 'YUTILGAN / JAMI' : 'УСПЕШНЫЕ / ВСЕГО',
        value: `${m.wonLeads} / ${m.totalLeads}`,
        sub: `${lang === 'uz' ? 'Yopilgan' : 'Закрыто'}: ${m.closedLeads}`,
        color: '#0f172a',
      },
      {
        label: lang === 'uz' ? 'FAOL (ISHDA)' : 'АКТИВНЫЕ В РАБОТЕ',
        value: `${m.openLeads}`,
        sub: `${lang === 'uz' ? 'Summa' : 'Сумма'}: ${fmtMoney(m.openValue)}`,
        color: '#2563eb',
      },
      {
        label: lang === 'uz' ? 'RAD ETILGAN / SIKL' : 'ОТКАЗЫ / ЦИКЛ',
        value: `${m.lostLeads}`,
        sub: `${fmtMoney(m.lostValue)} • ${m.avgCycleDays} ${lang === 'uz' ? 'kun' : 'дн.'}`,
        color: '#e11d48',
      },
    ]
  );

  // Section 2: Tasks & Discipline
  const taskIssues = m.noTaskLeads + m.overdueTasksLeads;
  curY = drawTileGrid(
    ctx,
    padX,
    curY,
    contentW,
    lang === 'uz' ? 'VAZIFALAR VA INTIZOM' : 'ЗАДАЧИ И ДИСЦИПЛИНА',
    [
      {
        label: lang === 'uz' ? 'VAZIFASIZ BITIMLAR' : 'СДЕЛКИ БЕЗ ЗАДАЧИ',
        value: `${m.noTaskLeads}`,
        sub: `${lang === 'uz' ? 'faoldan' : 'из активных'} (${m.openLeads})`,
        color: m.noTaskLeads > 0 ? '#ea580c' : '#059669',
      },
      {
        label: lang === 'uz' ? 'MUDDATI O‘TGAN' : 'ПРОСРОЧЕНО ЗАДАЧ',
        value: `${m.overdueTasksLeads}`,
        sub: `${lang === 'uz' ? 'Harakatsiz >14k' : 'Зависших >14д'}: ${m.staleLeads}`,
        color: m.overdueTasksLeads > 0 ? '#e11d48' : '#059669',
      },
      {
        label: lang === 'uz' ? 'BAJARILGAN VAZIFALAR' : 'ЗАДАЧИ (ВЫП./ВСЕГО)',
        value: `${m.tasksCompleted} / ${m.tasksTotal}`,
        sub: `${lang === 'uz' ? 'Ochiq kechik.' : 'Просроч. задач'}: ${m.tasksOverdue}`,
        color: taskIssues > 0 ? '#0f172a' : '#059669',
      },
      {
        label: lang === 'uz' ? 'MAYDONLAR / SAKRASH' : 'ПОЛЯ / ПРОПУСКИ ЭТАПОВ',
        value: `${m.fieldsFillPercent}%`,
        sub: `${lang === 'uz' ? 'Sakrashlar' : 'Пропусков'}: ${m.stageSkipsCount}`,
        color: '#4f46e5',
      },
    ]
  );

  // Section 3: Calls
  const answeredCalls = m.calls.answeredCalls ?? Math.max(0, m.calls.totalCalls - m.calls.missedCalls);
  const answeredAvgDurationSec = m.calls.answeredAvgDurationSec ?? m.calls.avgDurationSec;
  const mediumScoreCalls =
    m.calls.mediumScoreCalls ??
    Math.max(0, m.calls.analyzedCalls - m.calls.highScoreCalls - m.calls.lowScoreCalls);

  const callTiles = [
    {
      label: lang === 'uz' ? 'JAMI (BO‘LGAN / JAVOBSIZ)' : 'ВСЕГО (СОСТ. / НЕДОЗВ.)',
      value: `${m.calls.totalCalls}`,
      sub: `${lang === 'uz' ? 'Bo‘lgan / Javobsiz' : 'Состоялось / Недозв.'}: ${answeredCalls} / ${m.calls.missedCalls}`,
      color: '#0f172a',
    },
    {
      label: lang === 'uz' ? 'LINIYADAGI VAQT' : 'ВРЕМЯ НА ЛИНИИ',
      value: fmtDuration(m.calls.totalDurationSec, lang),
      sub: `${lang === 'uz' ? 'O‘rt. suhbat' : 'Ср. разговор'}: ${fmtAvgCall(answeredAvgDurationSec)} • ${lang === 'uz' ? 'Kir/Chiq' : 'Вх/Исх'}: ${m.calls.inboundCalls}/${m.calls.outboundCalls}`,
      color: '#2563eb',
    },
  ];
  if (qcAvailable) {
    callTiles.push(
      {
        label: lang === 'uz' ? 'SIFAT BALLI' : 'БАЛЛ КАЧЕСТВА',
        value: m.calls.avgScore > 0 ? `${m.calls.avgScore} / 100` : '—',
        sub: `${m.calls.analyzedCalls} ${lang === 'uz' ? 'ta baholangan' : 'оценено ИИ'}`,
        color: m.calls.avgScore >= 75 ? '#059669' : m.calls.avgScore >= 50 ? '#d97706' : '#e11d48',
      },
      {
        label: lang === 'uz' ? 'REGLAMENT / TAQSIMOT' : 'РЕГЛАМЕНТ / ОЦЕНКИ',
        value: `${m.calls.compliancePercent}%`,
        sub: `${lang === 'uz' ? 'A’lo / O‘rta / Xato' : 'Отл./Сред./Ошиб.'}: ${m.calls.highScoreCalls} / ${mediumScoreCalls} / ${m.calls.lowScoreCalls}`,
        color: m.calls.lowScoreCalls > 0 ? '#e11d48' : '#059669',
      }
    );
  }
  curY = drawTileGrid(
    ctx,
    padX,
    curY,
    contentW,
    qcAvailable
      ? (lang === 'uz' ? 'QO‘NG‘IROQLAR VA SIFAT NAZORATI' : 'ЗВОНКИ И КОНТРОЛЬ КАЧЕСТВА')
      : (lang === 'uz' ? 'QO‘NG‘IROQLAR FAOLLIGI' : 'ЗВОНКОВАЯ АКТИВНОСТЬ'),
    callTiles
  );

  // Section 4: Anomalies (if available) + Top Loss Reasons
  if (anomalyAvailable && m.anomalies) {
    curY = drawTileGrid(
      ctx,
      padX,
      curY,
      contentW,
      lang === 'uz' ? 'ANOMAL BITIMLAR VA XATARLAR' : 'АНОМАЛЬНЫЕ СДЕЛКИ И РИСКИ',
      [
        {
          label: lang === 'uz' ? 'ANOMAL RADLAR' : 'АНОМАЛЬНЫХ ОТКАЗОВ',
          value: `${m.anomalies.anomalyDealsCount}`,
          sub: `${lang === 'uz' ? 'Kritik' : 'Критич.'}: ${m.anomalies.criticalCount} • ${lang === 'uz' ? 'Ogohl.' : 'Предупр.'}: ${m.anomalies.warningCount}`,
          color: m.anomalies.anomalyDealsCount > 0 ? '#e11d48' : '#059669',
        },
        {
          label: lang === 'uz' ? 'MENEJER AYBI BILAN' : 'ПО ВИНЕ МЕНЕДЖЕРА',
          value: `${m.anomalies.managerFaultCount}`,
          sub: lang === 'uz' ? 'tasdiqlangan holat' : 'подтверждённых случаев',
          color: m.anomalies.managerFaultCount > 0 ? '#e11d48' : '#059669',
        },
        {
          label: lang === 'uz' ? 'SHUBHALI SUMMA' : 'СПОРНЫЙ БЮДЖЕТ',
          value: fmtMoney(m.anomalies.anomalyLostValue),
          sub: lang === 'uz' ? 'yo‘qotilgan potensial' : 'под подозрением',
          color: '#d97706',
        },
      ]
    );
  }

  // Top Loss Reasons box
  if (m.topLossReasons.length > 0 && curY + 120 < height - 36) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.fillText(
      lang === 'uz' ? 'ASOSIY RAD ETISH SABABLARI' : 'ОСНОВНЫЕ ПРИЧИНЫ ОТКАЗОВ',
      padX,
      curY + 12
    );
    curY += 22;

    m.topLossReasons.forEach((lr, idx) => {
      const ry = curY + idx * 38;
      if (ry + 34 > height - 42) return;
      ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      roundRectPath(ctx, padX, ry, contentW, 32, 10);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `600 12px ${FONT_FAMILY}`;
      ctx.fillText(wrapLine(ctx, lr.reason, contentW - 210), padX + 14, ry + 20);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#e11d48';
      ctx.font = `700 12px ${FONT_FAMILY}`;
      ctx.fillText(
        `${lr.count} (${fmtMoney(lr.lostValue)})`,
        padX + contentW - 14,
        ry + 20
      );
    });
  }

  // Footer timestamp
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 11px ${FONT_FAMILY}`;
  const dateStr = new Date().toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU');
  ctx.fillText(
    `${lang === 'uz' ? 'Menejerlar bo‘yicha hisobot' : 'Отчёт по менеджерам'} • ${dateStr}`,
    width - padX,
    height - 18
  );
}

function renderSummaryCanvas(opts: {
  managers: ManagerOverviewItem[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  accountName?: string;
  periodLabel?: string;
  lang: string;
  logoImg: HTMLImageElement | null;
}): HTMLCanvasElement {
  const width = 1120;
  const height = 1584;
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  const { managers, qcAvailable, accountName, periodLabel, lang, logoImg } = opts;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  drawLogoWatermark(ctx, width, height, logoImg);

  const padX = 44;
  const tableW = width - padX * 2;
  let curY = 40;

  // Header
  const headerH = 96;
  const grad = ctx.createLinearGradient(padX, curY, width - padX, curY + headerH);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = grad;
  roundRectPath(ctx, padX, curY, tableW, headerH, 20);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#93c5fd';
  ctx.font = `700 12px ${FONT_FAMILY}`;
  ctx.fillText(
    [
      lang === 'uz' ? 'MENEJERLAR SAMARADORLIGI' : 'ОТЧЁТ ПО МЕНЕДЖЕРАМ',
      accountName ? accountName.toUpperCase() : '',
    ]
      .filter(Boolean)
      .join('  •  '),
    padX + 26,
    curY + 34
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 24px ${FONT_FAMILY}`;
  ctx.fillText(
    lang === 'uz' ? 'Jamoa bo‘yicha umumiy ko‘rsatkichlar' : 'Сводный рейтинг отдела продаж',
    padX + 26,
    curY + 68
  );

  if (periodLabel) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `600 13px ${FONT_FAMILY}`;
    ctx.fillText(periodLabel, width - padX - 26, curY + 54);
  }

  curY += headerH + 22;

  // Summary row
  const totRev = managers.reduce((s, m) => s + m.revenue, 0);
  const totWon = managers.reduce((s, m) => s + m.wonLeads, 0);
  const totOpen = managers.reduce((s, m) => s + m.openLeads, 0);
  const totNoTask = managers.reduce((s, m) => s + m.noTaskLeads, 0);
  const totCalls = managers.reduce((s, m) => s + m.calls.totalCalls, 0);

  curY = drawTileGrid(
    ctx,
    padX,
    curY,
    tableW,
    lang === 'uz' ? 'UMUMIY NATIJALAR' : 'СВОДКА ПО КОМАНДЕ',
    [
      { label: lang === 'uz' ? 'MENEJERLAR' : 'МЕНЕДЖЕРОВ', value: `${managers.length}`, color: '#0f172a' },
      { label: lang === 'uz' ? 'UMUMIY TUSHUM' : 'ОБЩАЯ ВЫРУЧКА', value: fmtMoney(totRev), sub: `${totWon} ${lang === 'uz' ? 'yutilgan' : 'успешных'}`, color: '#059669' },
      { label: lang === 'uz' ? 'FAOL / VAZIFASIZ' : 'АКТИВНЫЕ / БЕЗ ЗАДАЧ', value: `${totOpen} / ${totNoTask}`, color: totNoTask > 0 ? '#ea580c' : '#2563eb' },
      { label: lang === 'uz' ? 'QO‘NG‘IROQLAR' : 'ЗВОНКОВ', value: `${totCalls}`, color: '#4f46e5' },
    ]
  );

  // Table
  const cols = [
    { title: lang === 'uz' ? 'Menejer' : 'Менеджер', x: padX + 14, align: 'left' as const },
    { title: lang === 'uz' ? 'Tushum' : 'Выручка', x: padX + 380, align: 'right' as const },
    { title: lang === 'uz' ? 'Yut./Faol' : 'Усп./Акт.', x: padX + 510, align: 'right' as const },
    { title: lang === 'uz' ? 'Konversiya' : 'Конверсия', x: padX + 630, align: 'right' as const },
    { title: lang === 'uz' ? 'Vazifasiz' : 'Без задач', x: padX + 755, align: 'right' as const },
    { title: lang === 'uz' ? 'Qo‘ng‘iroq' : 'Звонки', x: padX + 875, align: 'right' as const },
    {
      title: qcAvailable ? (lang === 'uz' ? 'Sifat' : 'Балл') : (lang === 'uz' ? 'Liniyada' : 'На линии'),
      x: padX + tableW - 14,
      align: 'right' as const,
    },
  ];

  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  roundRectPath(ctx, padX, curY, tableW, 40, 10);
  ctx.fill();

  ctx.fillStyle = '#475569';
  ctx.font = `700 12px ${FONT_FAMILY}`;
  cols.forEach((c) => {
    ctx.textAlign = c.align;
    ctx.fillText(c.title, c.x, curY + 25);
  });
  curY += 44;

  const maxRows = Math.min(managers.length, 20);
  for (let i = 0; i < maxRows; i++) {
    const m = managers[i];
    const ry = curY + i * 44;
    if (ry + 44 > height - 45) break;

    if (i % 2 === 1) {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.7)';
      ctx.fillRect(padX, ry, tableW, 44);
    }
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, ry + 44);
    ctx.lineTo(padX + tableW, ry + 44);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `600 13px ${FONT_FAMILY}`;
    ctx.fillText(wrapLine(ctx, m.managerName, 240), cols[0].x, ry + 27);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#059669';
    ctx.font = `700 13px ${FONT_FAMILY}`;
    ctx.fillText(fmtMoney(m.revenue), cols[1].x, ry + 27);

    ctx.fillStyle = '#334155';
    ctx.font = `600 13px ${FONT_FAMILY}`;
    ctx.fillText(`${m.wonLeads} / ${m.openLeads}`, cols[2].x, ry + 27);

    ctx.fillStyle = '#2563eb';
    ctx.fillText(`${m.winRate}%`, cols[3].x, ry + 27);

    ctx.fillStyle = m.noTaskLeads > 0 ? '#ea580c' : '#94a3b8';
    ctx.fillText(`${m.noTaskLeads}`, cols[4].x, ry + 27);

    ctx.fillStyle = '#334155';
    ctx.fillText(`${m.calls.totalCalls}`, cols[5].x, ry + 27);

    if (qcAvailable) {
      ctx.fillStyle = m.calls.avgScore >= 75 ? '#059669' : m.calls.avgScore >= 50 ? '#d97706' : '#e11d48';
      ctx.fillText(m.calls.avgScore > 0 ? `${m.calls.avgScore}` : '—', cols[6].x, ry + 27);
    } else {
      ctx.fillStyle = '#475569';
      ctx.fillText(fmtDuration(m.calls.totalDurationSec, lang), cols[6].x, ry + 27);
    }
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 11px ${FONT_FAMILY}`;
  const dateStr = new Date().toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU');
  ctx.fillText(
    `${lang === 'uz' ? 'Menejerlar bo‘yicha hisobot' : 'Отчёт по менеджерам'} • ${dateStr}`,
    width - padX,
    height - 18
  );

  return canvas;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function sanitizeFilePart(s: string): string {
  return (s || 'managers')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'manager';
}

export async function exportManagersDossierReport(
  format: ManagersExportFormat,
  options: ManagersExportOptions
): Promise<void> {
  const { managers, qcAvailable, anomalyAvailable, accountName, periodLabel, lang = 'ru' } = options;
  if (!managers.length) return;

  const logoImg = await loadLogoImage();
  const dateStamp = new Date().toISOString().slice(0, 10);
  const prefix = accountName ? sanitizeFilePart(accountName) : 'managers';
  const namePart =
    managers.length === 1 ? sanitizeFilePart(managers[0].managerName) : `team_${managers.length}`;

  if (format === 'jpg' || format === 'png') {
    const logicalW = 1120;
    const cardGap = 24;
    const cardHeights = managers.map((m) => {
      let h = 620;
      if (anomalyAvailable && m.anomalies) h += 130;
      if (m.topLossReasons.length > 0) h += 46 + m.topLossReasons.length * 38;
      return h;
    });
    const totalLogicalH =
      cardHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, managers.length - 1) * cardGap;

    const scale = Math.min(2, Math.max(1, Math.floor((14000 / totalLogicalH) * 10) / 10));
    const masterCanvas = document.createElement('canvas');
    masterCanvas.width = Math.round(logicalW * scale);
    masterCanvas.height = Math.round(totalLogicalH * scale);
    const ctx = masterCanvas.getContext('2d')!;
    ctx.scale(scale, scale);

    ctx.fillStyle = managers.length > 1 ? '#f1f5f9' : '#ffffff';
    ctx.fillRect(0, 0, logicalW, totalLogicalH);

    let offsetY = 0;
    managers.forEach((m, idx) => {
      const cardH = cardHeights[idx];
      ctx.save();
      ctx.translate(0, offsetY);
      drawManagerDossierCanvas(ctx, m, {
        width: logicalW,
        height: cardH,
        qcAvailable,
        anomalyAvailable,
        accountName,
        periodLabel,
        lang,
        isA4Page: false,
        logoImg,
      });
      ctx.restore();
      offsetY += cardH + cardGap;
    });

    const isJpg = format === 'jpg';
    const blob = await new Promise<Blob | null>((resolve) =>
      masterCanvas.toBlob((b) => resolve(b), isJpg ? 'image/jpeg' : 'image/png', isJpg ? 0.94 : undefined)
    );
    if (blob) {
      triggerDownload(blob, `${prefix}_managers_${namePart}_${dateStamp}.${format}`);
    }
    return;
  }

  // PDF (A4 portrait)
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const a4W = 210;
  const a4H = 297;
  let firstPage = true;

  if (managers.length > 1) {
    const summaryCanvas = renderSummaryCanvas({
      managers,
      qcAvailable,
      anomalyAvailable,
      accountName,
      periodLabel,
      lang,
      logoImg,
    });
    pdf.addImage(summaryCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, a4W, a4H);
    firstPage = false;
  }

  const pageW = 1120;
  const pageH = 1584;
  const scale = 2;

  for (const m of managers) {
    if (!firstPage) pdf.addPage();
    firstPage = false;

    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = pageW * scale;
    pageCanvas.height = pageH * scale;
    const ctx = pageCanvas.getContext('2d')!;
    ctx.scale(scale, scale);

    drawManagerDossierCanvas(ctx, m, {
      width: pageW,
      height: pageH,
      qcAvailable,
      anomalyAvailable,
      accountName,
      periodLabel,
      lang,
      isA4Page: true,
      logoImg,
    });

    pdf.addImage(pageCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, a4W, a4H);
  }

  pdf.save(`${prefix}_managers_${namePart}_${dateStamp}.pdf`);
}
