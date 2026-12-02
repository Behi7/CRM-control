import { jsPDF } from 'jspdf';
import { QcManagerStat, QcRuleCompliance } from '../api/qcApi';

export type QcExportFormat = 'png' | 'jpg' | 'pdf';

export interface QcExportOptions {
  managers: QcManagerStat[];
  allManagersForAvg?: QcManagerStat[];
  accountName?: string;
  periodLabel?: string;
  lang?: string;
  includeTeamAvg?: boolean;
  includeCrmStats?: boolean;
}

function fmtMoneyShort(val: number | undefined | null): string {
  if (val == null || isNaN(val)) return '0';
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Math.round(val));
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
  ctx.globalAlpha = 0.25;
  const targetW = width * 0.54;
  const targetH = targetW * (logoImg.height / logoImg.width);
  const x = (width - targetW) / 2;
  const y = (height - targetH) / 2;
  ctx.drawImage(logoImg, x, y, targetW, targetH);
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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const clean = (text || '').trim();
  if (!clean) return [''];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        // Single long word truncation
        let cut = word;
        while (cut.length > 1 && ctx.measureText(cut + '…').width > maxWidth) {
          cut = cut.slice(0, -1);
        }
        lines.push(cut + '…');
        current = '';
      }
      if (lines.length >= maxLines) break;
    }
  }

  if (lines.length < maxLines && current) {
    lines.push(current);
  }

  if (lines.length === maxLines) {
    let last = lines[maxLines - 1];
    const joined = lines.join(' ');
    const needsEllipsis = clean.length > joined.length;
    if (needsEllipsis && !last.endsWith('…')) {
      while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = last.trimEnd() + '…';
    }
  }

  return lines.slice(0, maxLines);
}

function formatDuration(seconds: number, lang: string): string {
  if (!seconds || seconds <= 0) return lang === 'uz' ? '0 daq' : '0 мин';
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours > 0) {
    return lang === 'uz' ? `${hours} s ${mins} daq` : `${hours} ч ${mins} мин`;
  }
  return lang === 'uz' ? `${mins} daq` : `${mins} мин`;
}

function formatAvgCall(seconds: number): string {
  if (!seconds || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getTierColors(score: number) {
  if (score >= 75) {
    return {
      stroke: '#10b981',
      fill: 'rgba(16, 185, 129, 0.24)',
      dot: '#059669',
      badgeBg: '#ecfdf5',
      badgeBorder: '#a7f3d0',
      badgeText: '#047857',
    };
  }
  if (score >= 50) {
    return {
      stroke: '#f59e0b',
      fill: 'rgba(245, 158, 11, 0.24)',
      dot: '#d97706',
      badgeBg: '#fffbeb',
      badgeBorder: '#fde68a',
      badgeText: '#b45309',
    };
  }
  if (score > 0) {
    return {
      stroke: '#f43f5e',
      fill: 'rgba(244, 63, 94, 0.22)',
      dot: '#e11d48',
      badgeBg: '#fff1f2',
      badgeBorder: '#fecdd3',
      badgeText: '#be123c',
    };
  }
  return {
    stroke: '#6366f1',
    fill: 'rgba(99, 102, 241, 0.22)',
    dot: '#4f46e5',
    badgeBg: '#eef2ff',
    badgeBorder: '#c7d2fe',
    badgeText: '#4338ca',
  };
}

function computeTeamAverages(managers: QcManagerStat[]): Map<string, number> {
  const agg = new Map<string, { passed: number; total: number }>();
  for (const m of managers) {
    for (const r of m.rulesCompliance || []) {
      const key = r.ruleId ? `id:${r.ruleId}` : `title:${r.ruleTitle.toLowerCase()}`;
      const prev = agg.get(key) || { passed: 0, total: 0 };
      prev.passed += r.passedCount;
      prev.total += r.totalCount;
      agg.set(key, prev);
    }
  }
  const result = new Map<string, number>();
  agg.forEach((v, k) => {
    result.set(k, v.total > 0 ? Math.round((v.passed / v.total) * 1000) / 10 : 0);
  });
  return result;
}

function getRuleKey(r: QcRuleCompliance): string {
  return r.ruleId ? `id:${r.ruleId}` : `title:${r.ruleTitle.toLowerCase()}`;
}

function drawManagerCardOnCanvas(
  ctx: CanvasRenderingContext2D,
  manager: QcManagerStat,
  opts: {
    width: number;
    height: number;
    accountName?: string;
    periodLabel?: string;
    lang: string;
    teamAvgMap: Map<string, number> | null;
    isA4Page: boolean;
    logoImg: HTMLImageElement | null;
    includeCrmStats?: boolean;
  }
) {
  const { width, height, accountName, periodLabel, lang, teamAvgMap, isA4Page, logoImg, includeCrmStats = true } = opts;
  const rules = manager.rulesCompliance || [];
  const palette = getTierColors(manager.avgScore);

  // Clean white page/card background + 25% logo watermark at the very back
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  drawLogoWatermark(ctx, width, height, logoImg);

  // Outer subtle border for PNG cards
  if (!isA4Page) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 1, 1, width - 2, height - 2, 24);
    ctx.stroke();
  }

  const padX = 44;
  let curY = 36;

  // Top Header Banner
  const headerH = 108;
  const headerGrad = ctx.createLinearGradient(padX, curY, width - padX, curY + headerH);
  headerGrad.addColorStop(0, '#0f172a');
  headerGrad.addColorStop(1, '#1e293b');
  ctx.fillStyle = headerGrad;
  roundRectPath(ctx, padX, curY, width - padX * 2, headerH, 20);
  ctx.fill();

  // Avatar circle
  const avatarX = padX + 52;
  const avatarY = curY + headerH / 2;
  const avatarGrad = ctx.createLinearGradient(avatarX - 28, avatarY - 28, avatarX + 28, avatarY + 28);
  avatarGrad.addColorStop(0, '#6366f1');
  avatarGrad.addColorStop(1, '#9333ea');
  ctx.fillStyle = avatarGrad;
  ctx.beginPath();
  ctx.arc(avatarX, avatarY, 30, 0, Math.PI * 2);
  ctx.fill();

  const initials = (manager.managerName || 'MN')
    .split(/\s+/)
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials || 'M', avatarX, avatarY + 1);

  // Manager Name & Subtitle
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 13px ${FONT_FAMILY}`;
  const topLabel = [
    lang === 'uz' ? 'SIFAT NAZORATI' : 'КОНТРОЛЬ КАЧЕСТВА',
    accountName ? accountName.toUpperCase() : '',
    periodLabel || '',
  ]
    .filter(Boolean)
    .join('  •  ');
  ctx.fillText(topLabel, padX + 98, curY + 38);

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 26px ${FONT_FAMILY}`;
  const nameLines = wrapTextLines(ctx, manager.managerName, width - padX * 2 - 280, 1);
  ctx.fillText(nameLines[0], padX + 98, curY + 74);

  // OVR Badge on right of header
  const badgeW = 148;
  const badgeH = 66;
  const badgeX = width - padX - badgeW - 22;
  const badgeY = curY + (headerH - badgeH) / 2;
  ctx.fillStyle = palette.badgeBg;
  ctx.strokeStyle = palette.badgeBorder;
  ctx.lineWidth = 2;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.badgeText;
  ctx.textAlign = 'center';
  ctx.font = `700 11px ${FONT_FAMILY}`;
  ctx.fillText(lang === 'uz' ? 'UMUMIY BALL' : 'ОБЩИЙ БАЛЛ', badgeX + badgeW / 2, badgeY + 21);
  ctx.font = `800 26px ${FONT_FAMILY}`;
  ctx.fillText(
    `${manager.avgScore > 0 ? manager.avgScore : '—'} / 100`,
    badgeX + badgeW / 2,
    badgeY + 51
  );

  curY += headerH + 22;

  // 4 KPI Cards Row
  const kpiGap = 14;
  const kpiW = (width - padX * 2 - kpiGap * 3) / 4;
  const kpiH = 78;
  const kpis = [
    {
      label: lang === 'uz' ? 'SUHBATLAR' : 'РАЗГОВОРЫ',
      value: `${manager.totalCalls}`,
      sub: `${manager.analyzedCalls} ${lang === 'uz' ? 'ta tahlil' : 'ИИ'}`,
      color: '#1e293b',
    },
    {
      label: lang === 'uz' ? 'LINIYADA' : 'НА ЛИНИИ',
      value: formatDuration(manager.totalDurationSec, lang),
      sub: `${lang === 'uz' ? 'o‘rt.' : 'ср.'} ${formatAvgCall(manager.avgDurationSec)}`,
      color: '#1e293b',
    },
    {
      label: lang === 'uz' ? 'REGLAMENT' : 'РЕГЛАМЕНТ',
      value: `${manager.compliancePercent}%`,
      sub: lang === 'uz' ? 'yuqori baho ulushi' : 'доля качественных',
      color: '#059669',
    },
    {
      label: lang === 'uz' ? 'XATOLAR (< 50)' : 'С ОШИБКАМИ (< 50)',
      value: `${manager.lowScoreCalls}`,
      sub: lang === 'uz' ? 'ta qo‘ng‘iroq' : 'звонков',
      color: manager.lowScoreCalls > 0 ? '#e11d48' : '#64748b',
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = padX + idx * (kpiW + kpiGap);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, kx, curY, kpiW, kpiH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(k.label, kx + 14, curY + 23);

    ctx.fillStyle = k.color;
    ctx.font = `800 22px ${FONT_FAMILY}`;
    ctx.fillText(k.value, kx + 14, curY + 51);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 11px ${FONT_FAMILY}`;
    ctx.fillText(k.sub, kx + 14, curY + 68);
  });

  curY += kpiH + 20;

  // Optional CRM & Deals KPIs Row
  const crm = includeCrmStats ? manager.crmStats : null;
  if (crm) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(
      lang === 'uz' ? 'BITIMLAR, VAZIFALAR VA INTIZOM' : 'СДЕЛКИ, ЗАДАЧИ И ДИСЦИПЛИНА',
      padX,
      curY + 8
    );
    curY += 16;

    const crmGap = 12;
    const crmW = (width - padX * 2 - crmGap * 4) / 5;
    const crmH = 82;
    const hasTaskAlerts = crm.noTaskLeads + crm.overdueTasksLeads > 0;
    const crmCards = [
      {
        label: lang === 'uz' ? 'BITIMLAR' : 'СДЕЛКИ',
        value: `${crm.totalLeads}`,
        sub:
          lang === 'uz'
            ? `Faol: ${crm.openLeads} • Yop: ${crm.closedLeads}`
            : `Акт: ${crm.openLeads} • Закр: ${crm.closedLeads}`,
        color: '#0f172a',
      },
      {
        label: lang === 'uz' ? 'YUTILGAN / KONVERSIYA' : 'УСПЕХ / КОНВЕРСИЯ',
        value: `${crm.wonLeads} (${crm.winRate}%)`,
        sub:
          lang === 'uz'
            ? `Rad: ${crm.lostLeads} • ${crm.avgCycleDays} kun`
            : `Отказ: ${crm.lostLeads} • ${crm.avgCycleDays} дн.`,
        color: '#059669',
      },
      {
        label: lang === 'uz' ? 'TUSHUM (YUT.)' : 'ВЫРУЧКА (УСП.)',
        value: fmtMoneyShort(crm.revenue),
        sub:
          lang === 'uz'
            ? `O‘rt. chek: ${fmtMoneyShort(crm.avgCheck)}`
            : `Ср. чек: ${fmtMoneyShort(crm.avgCheck)}`,
        color: '#2563eb',
      },
      {
        label: lang === 'uz' ? 'VAZIFASIZ / KECHIK.' : 'БЕЗ ЗАДАЧ / ПРОСРОЧ.',
        value: `${crm.noTaskLeads} / ${crm.overdueTasksLeads}`,
        sub:
          lang === 'uz'
            ? `Vazifalar: ${crm.tasksCompleted}/${crm.tasksTotal}`
            : `Задачи: ${crm.tasksCompleted}/${crm.tasksTotal}`,
        color: hasTaskAlerts ? '#e11d48' : '#059669',
      },
      {
        label: lang === 'uz' ? 'MAYDON / XATAR' : 'ПОЛЯ / РИСКИ',
        value: `${crm.fieldsFillPercent}%`,
        sub:
          lang === 'uz'
            ? `Sakr: ${crm.stageSkipsCount} • Anom: ${crm.anomalyDealsCount}`
            : `Проп: ${crm.stageSkipsCount} • Аном: ${crm.anomalyDealsCount}`,
        color: crm.anomalyDealsCount > 0 ? '#d97706' : '#4f46e5',
      },
    ];

    crmCards.forEach((c, idx) => {
      const cx = padX + idx * (crmW + crmGap);
      ctx.fillStyle = 'rgba(241, 245, 249, 0.78)';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.25;
      roundRectPath(ctx, cx, curY, crmW, crmH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = `700 10px ${FONT_FAMILY}`;
      ctx.fillText(wrapTextLines(ctx, c.label, crmW - 20, 1)[0], cx + 11, curY + 21);

      ctx.fillStyle = c.color;
      ctx.font = `800 18px ${FONT_FAMILY}`;
      ctx.fillText(wrapTextLines(ctx, c.value, crmW - 20, 1)[0], cx + 11, curY + 48);

      ctx.fillStyle = '#64748b';
      ctx.font = `500 10px ${FONT_FAMILY}`;
      ctx.fillText(wrapTextLines(ctx, c.sub, crmW - 20, 1)[0], cx + 11, curY + 69);
    });

    curY += crmH + 20;
  }

  // Main Content Area: Radar on Left, Rules Breakdown on Right
  const contentW = width - padX * 2;
  const radarBoxW = 550;
  const rulesBoxW = contentW - radarBoxW - 22;
  const rulesBoxX = padX + radarBoxW + 22;

  const rowH = 68;
  const maxVisibleRules = isA4Page ? 12 : Math.max(rules.length, 1);
  const visibleRules = rules.slice(0, maxVisibleRules);
  const rulesContentH = Math.max(460, 44 + visibleRules.length * (rowH + 10));
  const sectionH = isA4Page ? Math.min(rulesContentH, height - curY - 56) : rulesContentH;

  // Radar Panel Box
  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, padX, curY, radarBoxW, sectionH, 20);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 15px ${FONT_FAMILY}`;
  ctx.fillText(
    lang === 'uz' ? 'Qoidalar bo‘yicha ko‘pburchak' : 'Радар выполнения правил',
    padX + 20,
    curY + 30
  );

  const count = rules.length;
  if (count >= 3) {
    const rCx = padX + radarBoxW / 2;
    const rCy = curY + Math.min(sectionH / 2 + 12, 265);
    const radius = 130;
    const levels = [25, 50, 75, 100];

    const getPt = (idx: number, pct: number, rScale = radius) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * idx) / count;
      const dist = (Math.max(0, Math.min(100, pct)) / 100) * rScale;
      return {
        x: rCx + dist * Math.cos(angle),
        y: rCy + dist * Math.sin(angle),
        angle,
      };
    };

    // Grid polygons
    for (const lvl of levels) {
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const pt = getPt(i, lvl);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.strokeStyle = lvl === 100 ? '#cbd5e1' : '#e2e8f0';
      ctx.lineWidth = lvl === 100 ? 1.5 : 1;
      if (lvl !== 100) ctx.setLineDash([4, 4]);
      else ctx.setLineDash([]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillText(`${lvl}%`, rCx + 5, rCy - (radius * lvl) / 100 - 4);
    }

    // Radial axes
    for (let i = 0; i < count; i++) {
      const outer = getPt(i, 100);
      ctx.beginPath();
      ctx.moveTo(rCx, rCy);
      ctx.lineTo(outer.x, outer.y);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Team average polygon (optional)
    if (teamAvgMap && teamAvgMap.size > 0) {
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const tPct = teamAvgMap.get(getRuleKey(rules[i])) ?? 0;
        const pt = getPt(i, tPct);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(100, 116, 139, 0.08)';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.75;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Manager polygon
    ctx.beginPath();
    const mgrPts = rules.map((r, i) => getPt(i, r.compliancePercent));
    mgrPts.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Vertices & Labels
    for (let i = 0; i < count; i++) {
      const r = rules[i];
      const pt = mgrPts[i];
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = palette.dot;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();

      const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const labelR = radius + 22;
      const lx = rCx + labelR * cos;
      const ly = rCy + labelR * sin + (sin < -0.65 ? -10 : sin > 0.65 ? 10 : 0);

      ctx.textAlign = Math.abs(cos) < 0.2 ? 'center' : cos > 0 ? 'left' : 'right';
      ctx.font = `600 11px ${FONT_FAMILY}`;
      const maxLabelW = Math.abs(cos) < 0.2 ? 180 : 120;
      const lines = wrapTextLines(ctx, r.ruleTitle, maxLabelW, 2);

      ctx.fillStyle = '#334155';
      lines.forEach((line, lIdx) => {
        ctx.fillText(line, lx, ly + lIdx * 13);
      });

      const pctColor =
        r.compliancePercent >= 75
          ? '#059669'
          : r.compliancePercent >= 50
          ? '#d97706'
          : '#e11d48';
      ctx.fillStyle = pctColor;
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillText(`${r.compliancePercent}%`, lx, ly + lines.length * 13 + 2);
    }

    // Legend under radar
    const legendY = rCy + radius + 76;
    if (legendY < curY + sectionH - 12) {
      ctx.textAlign = 'left';
      ctx.fillStyle = palette.fill;
      ctx.strokeStyle = palette.stroke;
      ctx.lineWidth = 2;
      roundRectPath(ctx, padX + 24, legendY - 10, 14, 14, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.font = `600 12px ${FONT_FAMILY}`;
      ctx.fillText(manager.managerName, padX + 46, legendY + 1);

      if (teamAvgMap && teamAvgMap.size > 0) {
        const tX = padX + 250;
        ctx.beginPath();
        ctx.moveTo(tX, legendY - 3);
        ctx.lineTo(tX + 22, legendY - 3);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#64748b';
        ctx.fillText(
          lang === 'uz' ? 'Jamoa o‘rtachasi' : 'Среднее по команде',
          tX + 30,
          legendY + 1
        );
      }
    }
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    ctx.font = `600 14px ${FONT_FAMILY}`;
    ctx.fillText(
      count === 0
        ? lang === 'uz'
          ? 'Qoidalar bo‘yicha ma’lumot yo‘q'
          : 'Нет данных по выполнению правил'
        : lang === 'uz'
        ? 'Ko‘pburchak uchun kamida 3 ta qoida kerak'
        : 'Для многоугольника нужно минимум 3 правила',
      padX + radarBoxW / 2,
      curY + sectionH / 2
    );
  }

  // Right Column: Rules Breakdown List
  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = `700 12px ${FONT_FAMILY}`;
  ctx.fillText(
    lang === 'uz' ? 'QOIDALAR BO‘YICHA BAJARILISH' : 'ВЫПОЛНЕНИЕ ПО ПРАВИЛАМ',
    rulesBoxX,
    curY + 16
  );

  if (visibleRules.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 13px ${FONT_FAMILY}`;
    ctx.fillText(
      lang === 'uz' ? 'Tahlil qilingan qoidalar topilmadi' : 'Нет проанализированных правил',
      rulesBoxX,
      curY + 52
    );
  } else {
    visibleRules.forEach((r, idx) => {
      const ry = curY + 30 + idx * (rowH + 10);
      if (ry + rowH > curY + sectionH) return;

      ctx.fillStyle = 'rgba(255, 255, 255, 0.74)';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, rulesBoxX, ry, rulesBoxW, rowH, 12);
      ctx.fill();
      ctx.stroke();

      const pct = r.compliancePercent;
      const barCol = pct >= 75 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#f43f5e';
      const pctCol = pct >= 75 ? '#059669' : pct >= 50 ? '#d97706' : '#e11d48';

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `600 13px ${FONT_FAMILY}`;
      const titleLines = wrapTextLines(ctx, r.ruleTitle, rulesBoxW - 90, 1);
      ctx.fillText(titleLines[0], rulesBoxX + 14, ry + 23);

      ctx.textAlign = 'right';
      ctx.fillStyle = pctCol;
      ctx.font = `800 14px ${FONT_FAMILY}`;
      ctx.fillText(`${pct}%`, rulesBoxX + rulesBoxW - 14, ry + 23);

      // Progress bar
      const barX = rulesBoxX + 14;
      const barY = ry + 34;
      const barW = rulesBoxW - 28;
      ctx.fillStyle = '#f1f5f9';
      roundRectPath(ctx, barX, barY, barW, 8, 4);
      ctx.fill();

      const fillW = Math.max(6, (barW * Math.max(0, Math.min(100, pct))) / 100);
      ctx.fillStyle = barCol;
      roundRectPath(ctx, barX, barY, fillW, 8, 4);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = `500 11px ${FONT_FAMILY}`;
      ctx.fillText(
        lang === 'uz'
          ? `Bajarildi: ${r.passedCount} / ${r.totalCount}`
          : `Выполнено: ${r.passedCount} из ${r.totalCount} звонков`,
        rulesBoxX + 14,
        ry + 58
      );

      if (teamAvgMap && teamAvgMap.size > 0) {
        const tPct = teamAvgMap.get(getRuleKey(r)) ?? 0;
        ctx.textAlign = 'right';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          `${lang === 'uz' ? 'Jamoa:' : 'Команда:'} ${tPct}%`,
          rulesBoxX + rulesBoxW - 14,
          ry + 58
        );
      }
    });
  }

  // Footer timestamp
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 11px ${FONT_FAMILY}`;
  const dateStr = new Date().toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU');
  ctx.fillText(
    `${lang === 'uz' ? 'Sifat nazorati hisoboti' : 'Контроль качества звонков'} • ${dateStr}`,
    width - padX,
    height - 18
  );
}

function renderSummaryPageCanvas(opts: {
  managers: QcManagerStat[];
  accountName?: string;
  periodLabel?: string;
  lang: string;
  logoImg: HTMLImageElement | null;
  includeCrmStats?: boolean;
}): HTMLCanvasElement {
  const width = 1120;
  const height = 1584; // A4 portrait ratio
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  const { managers, accountName, periodLabel, lang, logoImg, includeCrmStats = true } = opts;
  const showCrmCols = includeCrmStats && managers.some((m) => !!m.crmStats);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  drawLogoWatermark(ctx, width, height, logoImg);

  const padX = 48;
  let curY = 44;

  // Header
  const headerH = 98;
  const grad = ctx.createLinearGradient(padX, curY, width - padX, curY + headerH);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#312e81');
  ctx.fillStyle = grad;
  roundRectPath(ctx, padX, curY, width - padX * 2, headerH, 20);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#a5b4fc';
  ctx.font = `700 12px ${FONT_FAMILY}`;
  ctx.fillText(
    [
      lang === 'uz' ? 'QO‘NG‘IROQLAR SIFAT NAZORATI' : 'ОТЧЁТ КОНТРОЛЯ КАЧЕСТВА',
      accountName ? accountName.toUpperCase() : '',
    ]
      .filter(Boolean)
      .join('  •  '),
    padX + 26,
    curY + 34
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 25px ${FONT_FAMILY}`;
  ctx.fillText(
    lang === 'uz' ? 'Menejerlar bo‘yicha umumiy hisobot' : 'Сводный отчёт по менеджерам',
    padX + 26,
    curY + 68
  );

  if (periodLabel) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `600 13px ${FONT_FAMILY}`;
    ctx.fillText(periodLabel, width - padX - 26, curY + 56);
  }

  curY += headerH + 24;

  // Aggregate totals across selected managers
  const totalCalls = managers.reduce((s, m) => s + m.totalCalls, 0);
  const totalAnalyzed = managers.reduce((s, m) => s + m.analyzedCalls, 0);
  const weightedScoreSum = managers.reduce((s, m) => s + m.avgScore * m.analyzedCalls, 0);
  const avgScore = totalAnalyzed > 0 ? Math.round((weightedScoreSum / totalAnalyzed) * 10) / 10 : 0;
  const totalLow = managers.reduce((s, m) => s + m.lowScoreCalls, 0);
  const totalWon = managers.reduce((s, m) => s + (m.crmStats?.wonLeads || 0), 0);
  const totalOpen = managers.reduce((s, m) => s + (m.crmStats?.openLeads || 0), 0);
  const totalRevenue = managers.reduce((s, m) => s + (m.crmStats?.revenue || 0), 0);

  const kpiGap = 14;
  const kpiW = (width - padX * 2 - kpiGap * 3) / 4;
  const kpiH = 74;
  const summaryKpis = showCrmCols
    ? [
        { label: lang === 'uz' ? 'MENEJERLAR' : 'МЕНЕДЖЕРОВ', val: `${managers.length}`, col: '#1e293b' },
        { label: lang === 'uz' ? 'JAMI SUHBATLAR' : 'ВСЕГО ЗВОНКОВ', val: `${totalCalls} (${totalAnalyzed})`, col: '#1e293b' },
        { label: lang === 'uz' ? 'O‘RT. BALL / XATOLAR' : 'СР. БАЛЛ / ОШИБКИ', val: `${avgScore} / ${totalLow}`, col: avgScore >= 75 ? '#059669' : avgScore >= 50 ? '#d97706' : '#e11d48' },
        { label: lang === 'uz' ? 'TUSHUM (YUT./FAOL)' : 'ВЫРУЧКА (УСП/АКТ)', val: `${fmtMoneyShort(totalRevenue)} (${totalWon}/${totalOpen})`, col: '#2563eb' },
      ]
    : [
        { label: lang === 'uz' ? 'MENEJERLAR' : 'МЕНЕДЖЕРОВ', val: `${managers.length}`, col: '#1e293b' },
        { label: lang === 'uz' ? 'JAMI SUHBATLAR' : 'ВСЕГО ЗВОНКОВ', val: `${totalCalls} (${totalAnalyzed} ${lang === 'uz' ? 'tahlil' : 'ИИ'})`, col: '#1e293b' },
        { label: lang === 'uz' ? 'O‘RTACHA BALL' : 'СРЕДНИЙ БАЛЛ', val: `${avgScore} / 100`, col: avgScore >= 75 ? '#059669' : avgScore >= 50 ? '#d97706' : '#e11d48' },
        { label: lang === 'uz' ? 'XATOLAR (< 50)' : 'С ОШИБКАМИ (< 50)', val: `${totalLow}`, col: totalLow > 0 ? '#e11d48' : '#64748b' },
      ];

  summaryKpis.forEach((k, i) => {
    const kx = padX + i * (kpiW + kpiGap);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, kx, curY, kpiW, kpiH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(k.label, kx + 14, curY + 24);
    ctx.fillStyle = k.col;
    ctx.font = `800 20px ${FONT_FAMILY}`;
    ctx.fillText(k.val, kx + 14, curY + 54);
  });

  curY += kpiH + 26;

  // Managers Table
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 15px ${FONT_FAMILY}`;
  ctx.fillText(
    lang === 'uz' ? 'Menejerlar ko‘rsatkichlari' : 'Показатели менеджеров',
    padX,
    curY
  );
  curY += 14;

  const tableW = width - padX * 2;
  const cols = showCrmCols
    ? [
        { title: lang === 'uz' ? 'Menejer' : 'Менеджер', x: padX + 14, align: 'left' as const },
        { title: lang === 'uz' ? 'Suhbat' : 'Звонки', x: padX + 315, align: 'right' as const },
        { title: lang === 'uz' ? 'Ball' : 'Балл', x: padX + 415, align: 'right' as const },
        { title: lang === 'uz' ? 'Regl.' : 'Регл.', x: padX + 510, align: 'right' as const },
        { title: lang === 'uz' ? 'Bitim (Y/F)' : 'Сделки (У/А)', x: padX + 635, align: 'right' as const },
        { title: lang === 'uz' ? 'Konversiya' : 'Конверсия', x: padX + 755, align: 'right' as const },
        { title: lang === 'uz' ? 'Tushum' : 'Выручка', x: padX + 895, align: 'right' as const },
        { title: lang === 'uz' ? 'Vazifasiz' : 'Без задач', x: padX + tableW - 14, align: 'right' as const },
      ]
    : [
        { title: lang === 'uz' ? 'Menejer' : 'Менеджер', x: padX + 16, align: 'left' as const },
        { title: lang === 'uz' ? 'Suhbatlar (tahlil)' : 'Звонки (ИИ)', x: padX + 380, align: 'right' as const },
        { title: lang === 'uz' ? 'Liniyada' : 'На линии', x: padX + 530, align: 'right' as const },
        { title: lang === 'uz' ? 'O‘rt. ball' : 'Ср. балл', x: padX + 680, align: 'right' as const },
        { title: lang === 'uz' ? 'Reglament' : 'Регламент', x: padX + 835, align: 'right' as const },
        { title: lang === 'uz' ? 'Xatolar' : 'Ошибки', x: padX + tableW - 18, align: 'right' as const },
      ];

  // Table header
  ctx.fillStyle = 'rgba(241, 245, 249, 0.78)';
  roundRectPath(ctx, padX, curY, tableW, 40, 10);
  ctx.fill();

  ctx.fillStyle = '#475569';
  ctx.font = `700 12px ${FONT_FAMILY}`;
  cols.forEach((c) => {
    ctx.textAlign = c.align;
    ctx.fillText(c.title, c.x, curY + 25);
  });
  curY += 44;

  const maxRows = Math.min(managers.length, 15);
  for (let i = 0; i < maxRows; i++) {
    const m = managers[i];
    const ry = curY + i * 44;
    if (i % 2 === 1) {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.65)';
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
    ctx.fillText(wrapTextLines(ctx, m.managerName, showCrmCols ? 210 : 260, 1)[0], cols[0].x, ry + 27);

    ctx.textAlign = 'right';
    ctx.font = `500 13px ${FONT_FAMILY}`;
    if (showCrmCols) {
      const c = m.crmStats;
      ctx.fillStyle = '#334155';
      ctx.fillText(`${m.totalCalls} (${m.analyzedCalls})`, cols[1].x, ry + 27);

      ctx.fillStyle = m.avgScore >= 75 ? '#059669' : m.avgScore >= 50 ? '#d97706' : '#e11d48';
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.fillText(`${m.avgScore > 0 ? m.avgScore : '—'}`, cols[2].x, ry + 27);

      ctx.fillStyle = '#059669';
      ctx.fillText(`${m.compliancePercent}%`, cols[3].x, ry + 27);

      ctx.fillStyle = '#334155';
      ctx.font = `600 13px ${FONT_FAMILY}`;
      ctx.fillText(c ? `${c.wonLeads} / ${c.openLeads}` : '—', cols[4].x, ry + 27);

      ctx.fillStyle = '#4f46e5';
      ctx.fillText(c ? `${c.winRate}%` : '—', cols[5].x, ry + 27);

      ctx.fillStyle = '#059669';
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.fillText(c ? fmtMoneyShort(c.revenue) : '—', cols[6].x, ry + 27);

      const alerts = c ? c.noTaskLeads + c.overdueTasksLeads : 0;
      ctx.fillStyle = alerts > 0 ? '#e11d48' : '#94a3b8';
      ctx.fillText(c ? `${c.noTaskLeads}` : '—', cols[7].x, ry + 27);
    } else {
      ctx.fillStyle = '#334155';
      ctx.fillText(`${m.totalCalls} (${m.analyzedCalls})`, cols[1].x, ry + 27);
      ctx.fillText(formatDuration(m.totalDurationSec, lang), cols[2].x, ry + 27);

      ctx.fillStyle = m.avgScore >= 75 ? '#059669' : m.avgScore >= 50 ? '#d97706' : '#e11d48';
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.fillText(`${m.avgScore > 0 ? m.avgScore : '—'} / 100`, cols[3].x, ry + 27);

      ctx.fillStyle = '#059669';
      ctx.fillText(`${m.compliancePercent}%`, cols[4].x, ry + 27);

      ctx.fillStyle = m.lowScoreCalls > 0 ? '#e11d48' : '#94a3b8';
      ctx.fillText(`${m.lowScoreCalls}`, cols[5].x, ry + 27);
    }
  }

  curY += maxRows * 44 + 30;

  // Team aggregate rule compliance bars (if space remains)
  const ruleAgg = new Map<string, { title: string; passed: number; total: number }>();
  for (const m of managers) {
    for (const r of m.rulesCompliance || []) {
      const k = getRuleKey(r);
      const prev = ruleAgg.get(k) || { title: r.ruleTitle, passed: 0, total: 0 };
      prev.passed += r.passedCount;
      prev.total += r.totalCount;
      ruleAgg.set(k, prev);
    }
  }
  const teamRules = Array.from(ruleAgg.values());
  if (teamRules.length > 0 && curY + 120 < height - 50) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 15px ${FONT_FAMILY}`;
    ctx.fillText(
      lang === 'uz' ? 'Qoidalar bo‘yicha jamoa natijalari' : 'Выполнение правил по выбранным менеджерам',
      padX,
      curY
    );
    curY += 16;

    const colW = (tableW - 18) / 2;
    teamRules.forEach((tr, idx) => {
      const colIdx = idx % 2;
      const rowIdx = Math.floor(idx / 2);
      const bx = padX + colIdx * (colW + 18);
      const by = curY + rowIdx * 64;
      if (by + 54 > height - 45) return;

      const pct = tr.total > 0 ? Math.round((tr.passed / tr.total) * 1000) / 10 : 0;
      const col = pct >= 75 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#f43f5e';

      ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      roundRectPath(ctx, bx, by, colW, 54, 12);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `600 12px ${FONT_FAMILY}`;
      ctx.fillText(wrapTextLines(ctx, tr.title, colW - 80, 1)[0], bx + 12, by + 21);

      ctx.textAlign = 'right';
      ctx.fillStyle = col;
      ctx.font = `800 13px ${FONT_FAMILY}`;
      ctx.fillText(`${pct}%`, bx + colW - 12, by + 21);

      ctx.fillStyle = '#e2e8f0';
      roundRectPath(ctx, bx + 12, by + 32, colW - 24, 8, 4);
      ctx.fill();
      ctx.fillStyle = col;
      roundRectPath(ctx, bx + 12, by + 32, Math.max(5, ((colW - 24) * pct) / 100), 8, 4);
      ctx.fill();
    });
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 11px ${FONT_FAMILY}`;
  const dateStr = new Date().toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU');
  ctx.fillText(
    `${lang === 'uz' ? 'Sifat nazorati hisoboti' : 'Контроль качества звонков'} • ${dateStr}`,
    width - padX,
    height - 20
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
  return (s || 'report')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'manager';
}

export async function exportManagersReport(
  format: QcExportFormat,
  options: QcExportOptions
): Promise<void> {
  const {
    managers,
    allManagersForAvg,
    accountName,
    periodLabel,
    lang = 'ru',
    includeTeamAvg = true,
    includeCrmStats = true,
  } = options;

  if (!managers.length) return;

  const logoImg = await loadLogoImage();
  const avgSource = allManagersForAvg && allManagersForAvg.length > 1 ? allManagersForAvg : managers;
  const teamAvgMap =
    includeTeamAvg && avgSource.length > 1 ? computeTeamAverages(avgSource) : null;

  const dateStamp = new Date().toISOString().slice(0, 10);
  const prefix = accountName ? sanitizeFilePart(accountName) : 'qc';

  if (format === 'png' || format === 'jpg') {
    const logicalW = 1120;
    const cardGap = 24;
    const cardHeights = managers.map((m) => {
      const rulesCount = (m.rulesCompliance || []).length;
      const crmExtraH = includeCrmStats && m.crmStats ? 120 : 0;
      return Math.max(750 + crmExtraH, 296 + crmExtraH + Math.max(460, 44 + rulesCount * 78));
    });
    const totalLogicalH =
      cardHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, managers.length - 1) * cardGap;

    // Clamp scale so browser Canvas limit (~16384px) is never exceeded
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
      drawManagerCardOnCanvas(ctx, m, {
        width: logicalW,
        height: cardH,
        accountName,
        periodLabel,
        lang,
        teamAvgMap,
        isA4Page: false,
        logoImg,
        includeCrmStats,
      });
      ctx.restore();
      offsetY += cardH + cardGap;
    });

    const isJpg = format === 'jpg';
    const mime = isJpg ? 'image/jpeg' : 'image/png';
    const blob = await new Promise<Blob | null>((resolve) =>
      masterCanvas.toBlob((b) => resolve(b), mime, isJpg ? 0.94 : undefined)
    );
    if (blob) {
      const namePart =
        managers.length === 1 ? sanitizeFilePart(managers[0].managerName) : `all_${managers.length}`;
      triggerDownload(blob, `${prefix}_qc_report_${namePart}_${dateStamp}.${format}`);
    }
    return;
  }

  // PDF Export via jsPDF (A4 portrait: 210mm x 297mm)
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const a4W = 210;
  const a4H = 297;
  let firstPage = true;

  if (managers.length > 1) {
    const summaryCanvas = renderSummaryPageCanvas({
      managers,
      accountName,
      periodLabel,
      lang,
      logoImg,
      includeCrmStats,
    });
    const summaryImg = summaryCanvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(summaryImg, 'JPEG', 0, 0, a4W, a4H);
    firstPage = false;
  }

  const pageW = 1120;
  const pageH = 1584;
  const scale = 2;

  for (const m of managers) {
    if (!firstPage) {
      pdf.addPage();
    }
    firstPage = false;

    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = pageW * scale;
    pageCanvas.height = pageH * scale;
    const ctx = pageCanvas.getContext('2d')!;
    ctx.scale(scale, scale);

    drawManagerCardOnCanvas(ctx, m, {
      width: pageW,
      height: pageH,
      accountName,
      periodLabel,
      lang,
      teamAvgMap,
      isA4Page: true,
      logoImg,
      includeCrmStats,
    });

    const pageImg = pageCanvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(pageImg, 'JPEG', 0, 0, a4W, a4H);
  }

  const namePart =
    managers.length === 1 ? sanitizeFilePart(managers[0].managerName) : `all_${managers.length}`;
  pdf.save(`${prefix}_qc_report_${namePart}_${dateStamp}.pdf`);
}
