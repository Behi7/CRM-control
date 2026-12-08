import { jsPDF } from 'jspdf';
import {
  ManagerOverviewItem,
  ManagerRuleCompliance,
  fmtMoney,
  fmtCount,
  fmtDuration,
  fmtAvgCall,
} from '../api/managersApi';

export type ManagersExportFormat = 'pdf' | 'jpg' | 'png';

export interface ManagersExportOptions {
  managers: ManagerOverviewItem[];
  allManagersForAvg?: ManagerOverviewItem[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  accountName?: string;
  periodLabel?: string;
  lang?: string;
  includeTeamAvg?: boolean;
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

function getRuleKey(r: ManagerRuleCompliance): string {
  return r.ruleId ? `id:${r.ruleId}` : `title:${r.ruleTitle.toLowerCase()}`;
}

function computeTeamAverages(managers: ManagerOverviewItem[]): Map<string, number> {
  const agg = new Map<string, { passed: number; total: number }>();
  for (const m of managers) {
    for (const r of m.calls?.rulesCompliance || []) {
      const key = getRuleKey(r);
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

function drawQcRadarAndRulesBlock(
  ctx: CanvasRenderingContext2D,
  m: ManagerOverviewItem,
  opts: {
    padX: number;
    startY: number;
    contentW: number;
    maxBottomY: number;
    lang: string;
    teamAvgMap: Map<string, number> | null;
    isA4Page: boolean;
  }
): number {
  const { padX, startY, contentW, maxBottomY, lang, teamAvgMap, isA4Page } = opts;
  const rules = m.calls?.rulesCompliance || [];
  const mistakes = m.calls?.topMistakes || [];
  const palette = getTierColors(m.calls?.avgScore ?? 0);

  let curY = startY;

  const radarBoxW = 550;
  const rulesBoxW = contentW - radarBoxW - 22;
  const rulesBoxX = padX + radarBoxW + 22;

  const rowH = 68;
  const maxVisibleRules = isA4Page ? 12 : Math.max(rules.length, 1);
  const visibleRules = rules.slice(0, maxVisibleRules);
  const rulesContentH = Math.max(460, 44 + visibleRules.length * (rowH + 10));
  const mistakesReserve = mistakes.length > 0 ? 115 : 0;
  const sectionH = isA4Page
    ? Math.min(rulesContentH, Math.max(460, maxBottomY - curY - mistakesReserve))
    : rulesContentH;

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
    lang === 'uz' ? 'Qoidalar bo‘yicha ko‘pburchak' : 'Радар соблюдения правил',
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

    for (let i = 0; i < count; i++) {
      const outer = getPt(i, 100);
      ctx.beginPath();
      ctx.moveTo(rCx, rCy);
      ctx.lineTo(outer.x, outer.y);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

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
      ctx.fillText(wrapLine(ctx, m.managerName, 190), padX + 46, legendY + 1);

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
          ? 'Qoidalar bo‘yicha maʼlumot yo‘q'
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

      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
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

  curY += sectionH + 18;

  // Optional Top Mistakes section below Radar + Rules
  if (mistakes.length > 0 && curY + 56 <= maxBottomY) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.fillText(
      lang === 'uz' ? 'REGLAMENT BO‘YICHA ASOSIY XATOLAR' : 'ЧАСТЫЕ НАРУШЕНИЯ РЕГЛАМЕНТА',
      padX,
      curY + 12
    );
    curY += 22;

    const colGap = 12;
    const colW = (contentW - colGap) / 2;
    const shownMistakes = mistakes.slice(0, 6);
    shownMistakes.forEach((item, idx) => {
      const colIdx = idx % 2;
      const rowIdx = Math.floor(idx / 2);
      const mx = padX + colIdx * (colW + colGap);
      const my = curY + rowIdx * 38;
      if (my + 32 > maxBottomY) return;

      ctx.fillStyle = 'rgba(255, 241, 242, 0.85)';
      ctx.strokeStyle = '#fecdd3';
      ctx.lineWidth = 1;
      roundRectPath(ctx, mx, my, colW, 32, 10);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#9f1239';
      ctx.font = `600 12px ${FONT_FAMILY}`;
      ctx.fillText(wrapLine(ctx, item.mistake, colW - 64), mx + 12, my + 20);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#e11d48';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillText(`×${fmtCount(item.count)}`, mx + colW - 12, my + 20);
    });
    curY += Math.ceil(shownMistakes.length / 2) * 38;
  }

  return curY;
}

function drawManagerQcRulesPage(
  ctx: CanvasRenderingContext2D,
  m: ManagerOverviewItem,
  opts: {
    width: number;
    height: number;
    accountName?: string;
    periodLabel?: string;
    lang: string;
    teamAvgMap: Map<string, number> | null;
    logoImg: HTMLImageElement | null;
  }
) {
  const { width, height, accountName, periodLabel, lang, teamAvgMap, logoImg } = opts;
  const avgScore = m.calls?.avgScore ?? 0;
  const palette = getTierColors(avgScore);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  drawLogoWatermark(ctx, width, height, logoImg);

  const padX = 44;
  const contentW = width - padX * 2;
  let curY = 36;

  // Top Header Banner
  const headerH = 104;
  const headerGrad = ctx.createLinearGradient(padX, curY, width - padX, curY + headerH);
  headerGrad.addColorStop(0, '#0f172a');
  headerGrad.addColorStop(1, '#312e81');
  ctx.fillStyle = headerGrad;
  roundRectPath(ctx, padX, curY, contentW, headerH, 20);
  ctx.fill();

  const avatarX = padX + 52;
  const avatarY = curY + headerH / 2;
  ctx.fillStyle = '#4f46e5';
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
  ctx.fillStyle = '#a5b4fc';
  ctx.font = `600 12px ${FONT_FAMILY}`;
  const topLabel = [
    lang === 'uz' ? 'QO‘NG‘IROQLAR SIFAT NAZORATI' : 'КОНТРОЛЬ КАЧЕСТВА ЗВОНКОВ',
    accountName ? accountName.toUpperCase() : '',
    periodLabel || '',
  ]
    .filter(Boolean)
    .join('  •  ');
  ctx.fillText(topLabel, padX + 96, curY + 37);

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 25px ${FONT_FAMILY}`;
  ctx.fillText(wrapLine(ctx, m.managerName, contentW - 300), padX + 96, curY + 72);

  // Score badge
  const badgeW = 165;
  const badgeH = 64;
  const badgeX = width - padX - badgeW - 20;
  const badgeY = curY + (headerH - badgeH) / 2;
  ctx.fillStyle = palette.badgeBg;
  ctx.strokeStyle = palette.badgeBorder;
  ctx.lineWidth = 2;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.badgeText;
  ctx.textAlign = 'center';
  ctx.font = `700 10px ${FONT_FAMILY}`;
  ctx.fillText(lang === 'uz' ? 'UMUMIY BAHO' : 'ОБЩАЯ ОЦЕНКА', badgeX + badgeW / 2, badgeY + 21);
  ctx.font = `800 24px ${FONT_FAMILY}`;
  ctx.fillText(
    `${avgScore > 0 ? avgScore : '—'} / 100`,
    badgeX + badgeW / 2,
    badgeY + 50
  );

  curY += headerH + 22;

  const answeredAvgSec = m.calls.answeredAvgDurationSec ?? m.calls.avgDurationSec;
  curY = drawTileGrid(
    ctx,
    padX,
    curY,
    contentW,
    lang === 'uz' ? 'QO‘NG‘IROQLAR VA REGLAMENT' : 'ПОКАЗАТЕЛИ ОЦЕНКИ ЗВОНКОВ',
    [
      {
        label: lang === 'uz' ? 'SUHBATLAR' : 'РАЗГОВОРЫ',
        value: fmtCount(m.calls.totalCalls),
        sub: `${fmtCount(m.calls.analyzedCalls)} ${lang === 'uz' ? 'ta tahlil' : 'оценено ИИ'}`,
        color: '#1e293b',
      },
      {
        label: lang === 'uz' ? 'LINIYADA' : 'НА ЛИНИИ',
        value: fmtDuration(m.calls.totalDurationSec, lang),
        sub: `${lang === 'uz' ? 'o‘rt.' : 'ср.'} ${fmtAvgCall(answeredAvgSec)}`,
        color: '#1e293b',
      },
      {
        label: lang === 'uz' ? 'REGLAMENT' : 'РЕГЛАМЕНТ',
        value: `${m.calls.compliancePercent}%`,
        sub: lang === 'uz' ? 'yuqori baho ulushi' : 'соблюдение правил',
        color: '#059669',
      },
      {
        label: lang === 'uz' ? 'XATOLAR (< 50)' : 'С ОШИБКАМИ (< 50)',
        value: fmtCount(m.calls.lowScoreCalls),
        sub: lang === 'uz' ? 'ta qo‘ng‘iroq' : 'звонков',
        color: m.calls.lowScoreCalls > 0 ? '#e11d48' : '#64748b',
      },
    ]
  );

  drawQcRadarAndRulesBlock(ctx, m, {
    padX,
    startY: curY,
    contentW,
    maxBottomY: height - 42,
    lang,
    teamAvgMap,
    isA4Page: true,
  });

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
    teamAvgMap: Map<string, number> | null;
    isA4Page: boolean;
    logoImg: HTMLImageElement | null;
  }
) {
  const {
    width,
    height,
    qcAvailable,
    anomalyAvailable,
    accountName,
    periodLabel,
    lang,
    teamAvgMap,
    isA4Page,
    logoImg,
  } = opts;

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

  // Right badge: Conversion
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
        value: `${fmtCount(m.wonLeads)} / ${fmtCount(m.totalLeads)}`,
        sub: `${lang === 'uz' ? 'Yopilgan' : 'Закрыто'}: ${fmtCount(m.closedLeads)}`,
        color: '#0f172a',
      },
      {
        label: lang === 'uz' ? 'FAOL (ISHDA)' : 'АКТИВНЫЕ В РАБОТЕ',
        value: fmtCount(m.openLeads),
        sub: `${lang === 'uz' ? 'Summa' : 'Сумма'}: ${fmtMoney(m.openValue)}`,
        color: '#2563eb',
      },
      {
        label: lang === 'uz' ? 'RAD ETILGAN / SIKL' : 'ОТКАЗЫ / ЦИКЛ',
        value: fmtCount(m.lostLeads),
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
        value: fmtCount(m.noTaskLeads),
        sub: `${lang === 'uz' ? 'faoldan' : 'из активных'} (${fmtCount(m.openLeads)})`,
        color: m.noTaskLeads > 0 ? '#ea580c' : '#059669',
      },
      {
        label: lang === 'uz' ? 'MUDDATI O‘TGAN' : 'ПРОСРОЧЕНО ЗАДАЧ',
        value: fmtCount(m.overdueTasksLeads),
        sub: `${lang === 'uz' ? 'Harakatsiz >14k' : 'Зависших >14д'}: ${fmtCount(m.staleLeads)}`,
        color: m.overdueTasksLeads > 0 ? '#e11d48' : '#059669',
      },
      {
        label: lang === 'uz' ? 'BAJARILGAN VAZIFALAR' : 'ЗАДАЧИ (ВЫП./ВСЕГО)',
        value: `${fmtCount(m.tasksCompleted)} / ${fmtCount(m.tasksTotal)}`,
        sub: `${lang === 'uz' ? 'Ochiq kechik.' : 'Просроч. задач'}: ${fmtCount(m.tasksOverdue)}`,
        color: taskIssues > 0 ? '#0f172a' : '#059669',
      },
      {
        label: lang === 'uz' ? 'MAYDONLAR / SAKRASH' : 'ПОЛЯ / ПРОПУСКИ ЭТАПОВ',
        value: `${m.fieldsFillPercent}%`,
        sub: `${lang === 'uz' ? 'Sakrashlar' : 'Пропусков'}: ${fmtCount(m.stageSkipsCount)}`,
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
      value: fmtCount(m.calls.totalCalls),
      sub: `${lang === 'uz' ? 'Bo‘lgan / Javobsiz' : 'Состоялось / Недозв.'}: ${fmtCount(answeredCalls)} / ${fmtCount(m.calls.missedCalls)}`,
      color: '#0f172a',
    },
    {
      label: lang === 'uz' ? 'LINIYADAGI VAQT' : 'ВРЕМЯ НА ЛИНИИ',
      value: fmtDuration(m.calls.totalDurationSec, lang),
      sub: `${lang === 'uz' ? 'O‘rt. suhbat' : 'Ср. разговор'}: ${fmtAvgCall(answeredAvgDurationSec)} • ${lang === 'uz' ? 'Kir/Chiq' : 'Вх/Исх'}: ${fmtCount(m.calls.inboundCalls)}/${fmtCount(m.calls.outboundCalls)}`,
      color: '#2563eb',
    },
  ];
  if (qcAvailable) {
    callTiles.push(
      {
        label: lang === 'uz' ? 'QO‘NG‘IROQ BAHOSI' : 'ОЦЕНКА ЗВОНКОВ',
        value: m.calls.avgScore > 0 ? `${m.calls.avgScore} / 100` : '—',
        sub: `${fmtCount(m.calls.analyzedCalls)} ${lang === 'uz' ? 'ta baholangan' : 'оценено ИИ'}`,
        color: m.calls.avgScore >= 75 ? '#059669' : m.calls.avgScore >= 50 ? '#d97706' : '#e11d48',
      },
      {
        label: lang === 'uz' ? 'REGLAMENT / TAQSIMOT' : 'РЕГЛАМЕНТ / ОЦЕНКИ',
        value: `${m.calls.compliancePercent}%`,
        sub: `${lang === 'uz' ? 'A’lo / O‘rta / Xato' : 'Отл./Сред./Ошиб.'}: ${fmtCount(m.calls.highScoreCalls)} / ${fmtCount(mediumScoreCalls)} / ${fmtCount(m.calls.lowScoreCalls)}`,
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
      ? lang === 'uz'
        ? 'QO‘NG‘IROQLAR VA SIFAT NAZORATI'
        : 'ЗВОНКИ И КОНТРОЛЬ КАЧЕСТВА'
      : lang === 'uz'
      ? 'QO‘NG‘IROQLAR FAOLLIGI'
      : 'ЗВОНКОВАЯ АКТИВНОСТЬ',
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
          label: lang === 'uz' ? 'ANOMAL BITIMLAR' : 'АНОМАЛЬНЫХ СДЕЛОК',
          value: fmtCount(m.anomalies.anomalyDealsCount),
          sub: `${lang === 'uz' ? 'Kritik' : 'Критич.'}: ${fmtCount(m.anomalies.criticalCount)} • ${lang === 'uz' ? 'Ogohl.' : 'Предупр.'}: ${fmtCount(m.anomalies.warningCount)}`,
          color: m.anomalies.anomalyDealsCount > 0 ? '#e11d48' : '#059669',
        },
        {
          label: lang === 'uz' ? 'MENEJER AYBI BILAN' : 'ПО ВИНЕ МЕНЕДЖЕРА',
          value: fmtCount(m.anomalies.managerFaultCount),
          sub: lang === 'uz' ? 'tasdiqlangan holat' : 'подтверждённых случаев',
          color: m.anomalies.managerFaultCount > 0 ? '#e11d48' : '#059669',
        },
        {
          label: lang === 'uz' ? 'SHUBHALI SUMMA' : 'СПОРНАЯ СУММА',
          value: fmtMoney(m.anomalies.anomalyLostValue),
          sub: lang === 'uz' ? 'yo‘qotilgan potensial' : 'под подозрением',
          color: '#d97706',
        },
      ]
    );
  }

  // Top Loss Reasons box
  if (m.topLossReasons.length > 0 && curY + 70 < height - 36) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.fillText(
      lang === 'uz' ? 'ASOSIY RAD ETISH SABABLARI' : 'ОСНОВНЫЕ ПРИЧИНЫ ОТКАЗОВ',
      padX,
      curY + 12
    );
    curY += 22;

    let drawnReasons = 0;
    m.topLossReasons.forEach((lr, idx) => {
      const ry = curY + idx * 38;
      if (ry + 34 > height - 42) return;
      drawnReasons += 1;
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
        `${fmtCount(lr.count)} (${fmtMoney(lr.lostValue)})`,
        padX + contentW - 14,
        ry + 20
      );
    });
    curY += drawnReasons * 38 + 18;
  }

  // For PNG/JPG single-card view: render QC Radar & Rules Compliance section below dossier when qcAvailable
  const rules = m.calls?.rulesCompliance || [];
  if (!isA4Page && qcAvailable && rules.length > 0 && curY + 200 < height - 36) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.fillText(
      lang === 'uz'
        ? 'QO‘NG‘IROQLAR SIFATI: RADAR VA REGLAMENT'
        : 'КАЧЕСТВО ЗВОНКОВ: РАДАР И СОБЛЮДЕНИЕ РЕГЛАМЕНТА',
      padX,
      curY + 12
    );
    curY += 22;

    drawQcRadarAndRulesBlock(ctx, m, {
      padX,
      startY: curY,
      contentW,
      maxBottomY: height - 38,
      lang,
      teamAvgMap,
      isA4Page: false,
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
  const totAnalyzed = qcAvailable
    ? managers.reduce((s, m) => s + (m.calls.analyzedCalls || 0), 0)
    : 0;
  const weightedScoreSum = qcAvailable
    ? managers.reduce((s, m) => s + (m.calls.avgScore || 0) * (m.calls.analyzedCalls || 0), 0)
    : 0;
  const avgQcScore =
    totAnalyzed > 0 ? Math.round((weightedScoreSum / totAnalyzed) * 10) / 10 : 0;

  curY = drawTileGrid(
    ctx,
    padX,
    curY,
    tableW,
    lang === 'uz' ? 'UMUMIY NATIJALAR' : 'СВОДКА ПО КОМАНДЕ',
    [
      { label: lang === 'uz' ? 'MENEJERLAR' : 'МЕНЕДЖЕРОВ', value: fmtCount(managers.length), color: '#0f172a' },
      { label: lang === 'uz' ? 'UMUMIY TUSHUM' : 'ОБЩАЯ ВЫРУЧКА', value: fmtMoney(totRev), sub: `${fmtCount(totWon)} ${lang === 'uz' ? 'yutilgan' : 'успешных'}`, color: '#059669' },
      { label: lang === 'uz' ? 'FAOL / VAZIFASIZ' : 'АКТИВНЫЕ / БЕЗ ЗАДАЧ', value: `${fmtCount(totOpen)} / ${fmtCount(totNoTask)}`, color: totNoTask > 0 ? '#ea580c' : '#2563eb' },
      {
        label: lang === 'uz' ? 'QO‘NG‘IROQLAR' : 'ЗВОНКОВ',
        value: fmtCount(totCalls),
        sub: qcAvailable
          ? `${lang === 'uz' ? 'O‘rt. baho' : 'Ср. оценка'}: ${avgQcScore > 0 ? avgQcScore : '—'} / 100 • ${fmtCount(totAnalyzed)} ${lang === 'uz' ? 'SI' : 'ИИ'}`
          : undefined,
        color: '#4f46e5',
      },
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
      title: qcAvailable ? (lang === 'uz' ? 'Baho' : 'Оценка') : (lang === 'uz' ? 'Liniyada' : 'На линии'),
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

  const maxRows = Math.min(managers.length, qcAvailable ? 16 : 22);
  let drawnRows = 0;
  for (let i = 0; i < maxRows; i++) {
    const m = managers[i];
    const ry = curY + i * 44;
    if (ry + 44 > height - 45) break;
    drawnRows += 1;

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
    ctx.fillText(`${fmtCount(m.wonLeads)} / ${fmtCount(m.openLeads)}`, cols[2].x, ry + 27);

    ctx.fillStyle = '#2563eb';
    ctx.fillText(`${m.winRate}%`, cols[3].x, ry + 27);

    ctx.fillStyle = m.noTaskLeads > 0 ? '#ea580c' : '#94a3b8';
    ctx.fillText(fmtCount(m.noTaskLeads), cols[4].x, ry + 27);

    ctx.fillStyle = '#334155';
    ctx.fillText(fmtCount(m.calls.totalCalls), cols[5].x, ry + 27);

    if (qcAvailable) {
      ctx.fillStyle = m.calls.avgScore >= 75 ? '#059669' : m.calls.avgScore >= 50 ? '#d97706' : '#e11d48';
      ctx.fillText(m.calls.avgScore > 0 ? `${m.calls.avgScore} / 100` : '—', cols[6].x, ry + 27);
    } else {
      ctx.fillStyle = '#475569';
      ctx.fillText(fmtDuration(m.calls.totalDurationSec, lang), cols[6].x, ry + 27);
    }
  }

  curY += drawnRows * 44 + 26;

  // Team aggregate rule compliance bars (only if qcAvailable and vertical space remains)
  if (qcAvailable && curY + 120 < height - 50) {
    const ruleAgg = new Map<string, { title: string; passed: number; total: number }>();
    for (const m of managers) {
      for (const r of m.calls?.rulesCompliance || []) {
        const k = getRuleKey(r);
        const prev = ruleAgg.get(k) || { title: r.ruleTitle, passed: 0, total: 0 };
        prev.passed += r.passedCount;
        prev.total += r.totalCount;
        ruleAgg.set(k, prev);
      }
    }
    const teamRules = Array.from(ruleAgg.values());
    if (teamRules.length > 0) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 15px ${FONT_FAMILY}`;
      ctx.fillText(
        lang === 'uz'
          ? 'Qoidalar bo‘yicha jamoa natijalari'
          : 'Выполнение правил по выбранным менеджерам',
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
  const {
    managers,
    allManagersForAvg,
    qcAvailable,
    anomalyAvailable,
    accountName,
    periodLabel,
    lang = 'ru',
    includeTeamAvg = true,
  } = options;
  if (!managers.length) return;

  const logoImg = await loadLogoImage();
  const avgSource =
    allManagersForAvg && allManagersForAvg.length > 1 ? allManagersForAvg : managers;
  const teamAvgMap =
    qcAvailable && includeTeamAvg && avgSource.length > 1
      ? computeTeamAverages(avgSource)
      : null;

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
      const rules = m.calls?.rulesCompliance || [];
      if (qcAvailable && rules.length > 0) {
        const rulesBlockH = Math.max(460, 44 + rules.length * 78);
        const mistakesCount = Math.min((m.calls?.topMistakes || []).length, 6);
        const mistakesH = mistakesCount > 0 ? 48 + Math.ceil(mistakesCount / 2) * 38 : 0;
        h += 48 + rulesBlockH + mistakesH;
      }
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
        teamAvgMap,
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
      teamAvgMap,
      isA4Page: true,
      logoImg,
    });

    pdf.addImage(pageCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, a4W, a4H);

    // Page 2 (QC Radar + Rules Compliance) — strictly when qcAvailable and manager has rules
    const rules = m.calls?.rulesCompliance || [];
    if (qcAvailable && rules.length > 0) {
      pdf.addPage();

      const qcCanvas = document.createElement('canvas');
      qcCanvas.width = pageW * scale;
      qcCanvas.height = pageH * scale;
      const qcCtx = qcCanvas.getContext('2d')!;
      qcCtx.scale(scale, scale);

      drawManagerQcRulesPage(qcCtx, m, {
        width: pageW,
        height: pageH,
        accountName,
        periodLabel,
        lang,
        teamAvgMap,
        logoImg,
      });

      pdf.addImage(qcCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, a4W, a4H);
    }
  }

  pdf.save(`${prefix}_managers_${namePart}_${dateStamp}.pdf`);
}
