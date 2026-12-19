import { MetricTileData, RadarAxisData, StatusLevel } from './types';

export const CARD_WIDTH = 800;
export const CARD_HEIGHT = 1000;
export const CARD_PAD = 40;
export const INNER_WIDTH = CARD_WIDTH - CARD_PAD * 2; // 720px
export const EXPORT_SCALE = 2; // Always crisp 1600 × 2000px!

export const FONT_FAMILY =
  'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export const PALETTE = {
  bg: '#ffffff',
  surface: '#f8fafc',
  border: '#e2e8f0',
  borderStrong: '#cbd5e1',
  text: '#0f172a',
  textSecondary: '#334155',
  textMuted: '#64748b',
  good: '#059669',
  goodSoft: '#ecfdf5',
  goodBorder: '#a7f3d0',
  goodBar: '#10b981',
  warn: '#b45309',
  warnSoft: '#fffbeb',
  warnBorder: '#fde68a',
  warnBar: '#f59e0b',
  risk: '#be123c',
  riskSoft: '#fff1f2',
  riskBorder: '#fecdd3',
  riskBar: '#f43f5e',
};

export function getStatusColors(status: StatusLevel) {
  switch (status) {
    case 'good':
      return {
        dot: PALETTE.goodBar,
        main: PALETTE.good,
        soft: PALETTE.goodSoft,
        border: PALETTE.goodBorder,
        text: PALETTE.good,
        fill: 'rgba(16, 185, 129, 0.22)',
      };
    case 'warn':
      return {
        dot: PALETTE.warnBar,
        main: PALETTE.warn,
        soft: PALETTE.warnSoft,
        border: PALETTE.warnBorder,
        text: PALETTE.warn,
        fill: 'rgba(245, 158, 11, 0.22)',
      };
    case 'risk':
      return {
        dot: PALETTE.riskBar,
        main: PALETTE.risk,
        soft: PALETTE.riskSoft,
        border: PALETTE.riskBorder,
        text: PALETTE.risk,
        fill: 'rgba(244, 63, 94, 0.20)',
      };
    case 'neutral':
    default:
      return {
        dot: '#94a3b8',
        main: '#334155',
        soft: '#f1f5f9',
        border: PALETTE.borderStrong,
        text: '#334155',
        fill: 'rgba(51, 65, 85, 0.14)',
      };
  }
}

export function getScoreColors(pct: number) {
  if (pct >= 75) return getStatusColors('good');
  if (pct >= 50) return getStatusColors('warn');
  if (pct > 0) return getStatusColors('risk');
  return getStatusColors('neutral');
}

export function createHiResCanvas(
  logicalW = CARD_WIDTH,
  logicalH = CARD_HEIGHT,
  scale = EXPORT_SCALE
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalW * scale);
  canvas.height = Math.round(logicalH * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.textBaseline = 'alphabetic';
  return { canvas, ctx };
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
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

export function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string
) {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function strokeRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  stroke: string,
  lineWidth = 1.25
) {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

export function setFont(
  ctx: CanvasRenderingContext2D,
  size: number,
  weight: 400 | 500 | 600 | 700 | 800 = 500
) {
  ctx.font = `${weight} ${Math.max(18, size)}px ${FONT_FAMILY}`;
}

export function ellipsize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  const clean = (text || '').trim();
  if (!clean) return '';
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(clean.slice(0, mid) + '…').width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return clean.slice(0, Math.max(1, lo)).trimEnd() + '…';
}

export function wrapLines(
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
        if (lines.length === maxLines - 1) {
          lines.push(ellipsize(ctx, `${current} ${words.slice(i).join(' ')}`, maxWidth));
          return lines;
        }
        lines.push(current);
        current = word;
      } else {
        if (lines.length === maxLines - 1) {
          lines.push(ellipsize(ctx, words.slice(i).join(' '), maxWidth));
          return lines;
        }
        lines.push(ellipsize(ctx, word, maxWidth));
        current = '';
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(ellipsize(ctx, current, maxWidth));
  }
  return lines.length > 0 ? lines : [ellipsize(ctx, clean, maxWidth)];
}

export function drawCardBase(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
}

export function drawStatusPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  status: StatusLevel
): number {
  setFont(ctx, 18, 700);
  const c = getStatusColors(status);
  const textW = ctx.measureText(text).width;
  const pillW = Math.ceil(textW + 44);
  const pillH = 38;

  fillRoundRect(ctx, x, y, pillW, pillH, pillH / 2, c.soft);
  strokeRoundRect(ctx, x, y, pillW, pillH, pillH / 2, c.border, 1.25);

  ctx.beginPath();
  ctx.arc(x + 18, y + pillH / 2, 5, 0, Math.PI * 2);
  ctx.fillStyle = c.dot;
  ctx.fill();

  ctx.fillStyle = c.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 31, y + pillH / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  return pillW;
}

export function drawSimplePill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg = '#f1f5f9',
  color = '#334155'
): number {
  setFont(ctx, 18, 600);
  const textW = ctx.measureText(text).width;
  const pillW = Math.ceil(textW + 28);
  const pillH = 36;
  fillRoundRect(ctx, x, y, pillW, pillH, pillH / 2, bg);
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 14, y + pillH / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  return pillW;
}

/**
 * Clean executive KPI tile — zero icons, zero left accent notches, huge legible type.
 */
export function drawCleanTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tile: MetricTileData,
  opts?: { valueSize?: number; labelSize?: number }
) {
  fillRoundRect(ctx, x, y, w, h, 20, PALETTE.surface);
  strokeRoundRect(ctx, x, y, w, h, 20, PALETTE.border, 1.25);

  const padX = 24;
  const maxW = w - padX * 2;
  const labelSize = Math.max(18, opts?.labelSize ?? 18);

  // Label
  setFont(ctx, labelSize, 600);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, tile.label, maxW), x + padX, y + (h >= 200 ? 52 : h >= 150 ? 44 : 38));

  // Big primary value (auto-fit down to minimum 32px!)
  let valSize = opts?.valueSize ?? (h >= 200 ? 50 : h >= 150 ? 46 : 40);
  setFont(ctx, valSize, 800);
  while (valSize > 32 && ctx.measureText(tile.value).width > maxW) {
    valSize -= 2;
    setFont(ctx, valSize, 800);
  }
  const valColor =
    tile.status === 'risk'
      ? PALETTE.risk
      : tile.status === 'warn'
      ? PALETTE.warn
      : tile.status === 'good'
      ? PALETTE.good
      : PALETTE.text;
  ctx.fillStyle = valColor;
  const valY = tile.subtitle
    ? y + (h >= 200 ? 124 : h >= 150 ? 106 : 86)
    : y + Math.round(h * 0.68);
  ctx.fillText(ellipsize(ctx, tile.value, maxW), x + padX, valY);

  // Optional clean subtitle (strictly >= 18px)
  if (tile.subtitle) {
    setFont(ctx, 18, 600);
    const subColor =
      tile.subtitleStatus === 'risk'
        ? PALETTE.risk
        : tile.subtitleStatus === 'warn'
        ? PALETTE.warn
        : tile.subtitleStatus === 'good'
        ? PALETTE.good
        : PALETTE.textMuted;
    ctx.fillStyle = subColor;
    ctx.fillText(ellipsize(ctx, tile.subtitle, maxW), x + padX, y + h - (h >= 200 ? 36 : h >= 150 ? 28 : 20));
  }
}

export function drawProgressBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  percent: number,
  fillColor: string,
  trackColor = '#e2e8f0',
  markerPercent?: number | null
) {
  const clamped = Math.max(0, Math.min(100, percent));
  fillRoundRect(ctx, x, y, w, h, h / 2, trackColor);
  if (clamped > 0) {
    const fw = Math.max(h, (clamped / 100) * w);
    fillRoundRect(ctx, x, y, Math.min(w, fw), h, h / 2, fillColor);
  }
  if (markerPercent != null && markerPercent >= 0 && markerPercent <= 100) {
    const mx = x + (markerPercent / 100) * w;
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillRect(mx - 1.5, y - 3, 3, h + 6);
  }
}

/**
 * Quiet single-line footer: brandName on left, date on right, thin top rule, NO logo.
 */
export function drawCleanFooter(
  ctx: CanvasRenderingContext2D,
  brandName: string,
  dateText: string
) {
  const fy = CARD_HEIGHT - 68;
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(CARD_PAD, fy);
  ctx.lineTo(CARD_WIDTH - CARD_PAD, fy);
  ctx.stroke();

  setFont(ctx, 18, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.textBaseline = 'middle';
  ctx.fillText(ellipsize(ctx, brandName, 440), CARD_PAD, fy + 34);

  ctx.textAlign = 'right';
  ctx.fillText(ellipsize(ctx, dateText, 240), CARD_WIDTH - CARD_PAD, fy + 34);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

export interface RadarDrawOptions {
  axes: RadarAxisData[];
  cx: number;
  cy: number;
  radius: number;
  boxLeft: number;
  boxRight: number;
  boxTop: number;
  boxBottom: number;
  score: number;
  showTeamAvg: boolean;
  maxLabelWidth?: number;
}

/**
 * Draws a crisp polygon radar chart with >= 18px labels and strict bounding-box clamping.
 */
export function drawRadarChart(
  ctx: CanvasRenderingContext2D,
  opts: RadarDrawOptions
) {
  const {
    axes,
    cx,
    cy,
    radius,
    boxLeft,
    boxRight,
    boxTop,
    boxBottom,
    score,
    showTeamAvg,
    maxLabelWidth = 186,
  } = opts;

  const count = axes.length;
  if (count < 3) return;

  const colors = getScoreColors(score);
  const strokeMain = score > 0 ? colors.main : '#334155';
  const fillMain = score > 0 ? colors.fill : 'rgba(51, 65, 85, 0.16)';

  const getPt = (idx: number, pct: number, rScale = radius) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * idx) / count;
    const dist = (Math.max(0, Math.min(100, pct)) / 100) * rScale;
    return {
      x: cx + dist * Math.cos(angle),
      y: cy + dist * Math.sin(angle),
      cos: Math.cos(angle),
      sin: Math.sin(angle),
    };
  };

  // Concentric levels
  for (const lvl of [25, 50, 75, 100]) {
    ctx.beginPath();
    axes.forEach((_, i) => {
      const p = getPt(i, lvl);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    if (lvl === 100) {
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = PALETTE.borderStrong;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = PALETTE.border;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 5]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Axis lines
  for (let i = 0; i < count; i++) {
    const outer = getPt(i, 100);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(outer.x, outer.y);
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }

  // Team average dashed polygon
  if (showTeamAvg && axes.some((a) => a.teamAvgPercent != null)) {
    ctx.beginPath();
    axes.forEach((a, i) => {
      const p = getPt(i, a.teamAvgPercent ?? 0);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(100, 116, 139, 0.08)';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Manager compliance polygon
  ctx.beginPath();
  axes.forEach((a, i) => {
    const p = getPt(i, a.percent);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.fillStyle = fillMain;
  ctx.fill();
  ctx.strokeStyle = strokeMain;
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Vertex dots
  axes.forEach((a, i) => {
    const p = getPt(i, a.percent);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = strokeMain;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  });

  // Labels (strictly 18px, single concise line + % underneath or inline, clamped safely inside box)
  const labelDist = radius + 22;
  const lineH = 22;
  const safePad = 10;

  axes.forEach((a, i) => {
    const p = getPt(i, 100, labelDist);
    const align: CanvasTextAlign =
      Math.abs(p.cos) < 0.25 ? 'center' : p.cos > 0 ? 'left' : 'right';

    setFont(ctx, 18, 600);
    const availW =
      align === 'left'
        ? Math.max(96, Math.min(maxLabelWidth, boxRight - safePad - p.x))
        : align === 'right'
        ? Math.max(96, Math.min(maxLabelWidth, p.x - boxLeft - safePad))
        : Math.max(120, Math.min(maxLabelWidth + 40, boxRight - boxLeft - safePad * 2));

    const labelLine = ellipsize(ctx, a.label, availW);
    const totalH = lineH * 2;

    let startY = p.y;
    if (p.sin < -0.55) {
      startY = p.y - totalH + 14;
    } else if (p.sin > 0.55) {
      startY = p.y + 12;
    } else {
      startY = p.y - lineH / 2 + 6;
    }

    startY = Math.max(boxTop + safePad + 18, startY);
    startY = Math.min(boxBottom - safePad - totalH + 18, startY);

    let drawX = p.x;
    if (align === 'center') {
      drawX = Math.max(
        boxLeft + safePad + availW / 2,
        Math.min(boxRight - safePad - availW / 2, drawX)
      );
    } else if (align === 'left') {
      drawX = Math.max(boxLeft + safePad, drawX);
    } else {
      drawX = Math.min(boxRight - safePad, drawX);
    }

    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    setFont(ctx, 18, 600);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(labelLine, drawX, startY);

    const pc = getScoreColors(a.percent);
    setFont(ctx, 18, 800);
    ctx.fillStyle = pc.main;
    ctx.fillText(`${Math.round(a.percent)}%`, drawX, startY + lineH);
  });

  ctx.textAlign = 'left';
}
