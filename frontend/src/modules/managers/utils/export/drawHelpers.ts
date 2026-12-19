import {
  AccentKey,
  CardIconName,
  MetricTileData,
  RadarAxisData,
  StatusLevel,
} from './types';

export const CARD_WIDTH = 1080;
export const CARD_PAD = 44;
export const INNER_WIDTH = CARD_WIDTH - CARD_PAD * 2; // 992px
export const EXPORT_SCALE = 2; // Always crisp 2160px wide!

export const FONT_FAMILY =
  'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export const PALETTE = {
  bg: '#ffffff',
  surface: '#f8fafc',
  surfaceAlt: '#f1f5f9',
  border: '#e2e8f0',
  borderStrong: '#cbd5e1',
  text: '#0f172a',
  textSecondary: '#334155',
  textMuted: '#64748b',
  textLight: '#94a3b8',
};

export const ACCENTS: Record<
  AccentKey,
  { main: string; soft: string; border: string; text: string }
> = {
  sales: { main: '#4f46e5', soft: '#eef2ff', border: '#c7d2fe', text: '#3730a3' },
  tasks: { main: '#059669', soft: '#ecfdf5', border: '#a7f3d0', text: '#065f46' },
  calls: { main: '#0284c7', soft: '#f0f9ff', border: '#bae6fd', text: '#075985' },
  qc: { main: '#7c3aed', soft: '#f5f3ff', border: '#ddd6fe', text: '#5b21b6' },
  risk: { main: '#dc2626', soft: '#fef2f2', border: '#fecaca', text: '#991b1b' },
  warn: { main: '#d97706', soft: '#fffbeb', border: '#fde68a', text: '#92400e' },
  good: { main: '#059669', soft: '#ecfdf5', border: '#a7f3d0', text: '#065f46' },
  neutral: { main: '#64748b', soft: '#f8fafc', border: '#e2e8f0', text: '#334155' },
};

export function getStatusColors(status: StatusLevel) {
  switch (status) {
    case 'good':
      return { dot: '#10b981', main: '#059669', soft: '#ecfdf5', border: '#a7f3d0', text: '#065f46', fill: 'rgba(16, 185, 129, 0.22)' };
    case 'warn':
      return { dot: '#f59e0b', main: '#d97706', soft: '#fffbeb', border: '#fde68a', text: '#92400e', fill: 'rgba(245, 158, 11, 0.22)' };
    case 'risk':
      return { dot: '#ef4444', main: '#dc2626', soft: '#fef2f2', border: '#fecaca', text: '#991b1b', fill: 'rgba(239, 68, 68, 0.20)' };
    case 'neutral':
    default:
      return { dot: '#94a3b8', main: '#4f46e5', soft: '#f1f5f9', border: '#cbd5e1', text: '#334155', fill: 'rgba(99, 102, 241, 0.18)' };
  }
}

export function getScoreColor(pct: number): { main: string; soft: string; text: string } {
  if (pct >= 75) return { main: '#10b981', soft: '#ecfdf5', text: '#047857' };
  if (pct >= 50) return { main: '#f59e0b', soft: '#fffbeb', text: '#b45309' };
  if (pct > 0) return { main: '#ef4444', soft: '#fef2f2', text: '#b91c1c' };
  return { main: '#94a3b8', soft: '#f1f5f9', text: '#475569' };
}

let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;

export function loadLogoImage(): Promise<HTMLImageElement | null> {
  if (cachedLogoPromise) return cachedLogoPromise;
  cachedLogoPromise = new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) resolve(img);
        else resolve(null);
      };
      img.onerror = () => resolve(null);
      img.src = '/logo.png';
    } catch {
      resolve(null);
    }
  });
  return cachedLogoPromise;
}

export function createHiResCanvas(
  logicalW: number,
  logicalH: number,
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
  lineWidth = 1.5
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
  ctx.font = `${weight} ${size}px ${FONT_FAMILY}`;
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

/**
 * Draws crisp Lucide-style vector stroke icons directly on Canvas (24x24 normalized).
 * Zero Unicode emoji dependency — renders identically across macOS, Windows, Linux, and headless servers.
 */
export function drawCardIcon(
  ctx: CanvasRenderingContext2D,
  name: CardIconName,
  x: number,
  y: number,
  size: number,
  color: string,
  strokeWidth = 2.1
) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 24;
  ctx.scale(s, s);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const begin = () => ctx.beginPath();
  const circle = (cx: number, cy: number, r: number) => {
    begin();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  };
  const rrect = (rx: number, ry: number, rw: number, rh: number, rr: number) => {
    roundRectPath(ctx, rx, ry, rw, rh, rr);
    ctx.stroke();
  };

  switch (name) {
    case 'wallet':
      rrect(2.5, 5.5, 19, 14, 3);
      begin();
      ctx.moveTo(2.5, 9.5);
      ctx.lineTo(21.5, 9.5);
      ctx.stroke();
      begin();
      ctx.moveTo(15.5, 14);
      ctx.lineTo(21.5, 14);
      ctx.stroke();
      begin();
      ctx.arc(16, 14, 1, 0, Math.PI * 2);
      ctx.fill();
      break;

    case 'briefcase':
      rrect(3, 7.5, 18, 12.5, 2.5);
      begin();
      ctx.moveTo(8.5, 7.5);
      ctx.lineTo(8.5, 5.5);
      ctx.quadraticCurveTo(8.5, 4, 10, 4);
      ctx.lineTo(14, 4);
      ctx.quadraticCurveTo(15.5, 4, 15.5, 5.5);
      ctx.lineTo(15.5, 7.5);
      ctx.stroke();
      begin();
      ctx.moveTo(3, 12.5);
      ctx.lineTo(21, 12.5);
      ctx.stroke();
      break;

    case 'trophy':
      begin();
      ctx.moveTo(7, 4);
      ctx.lineTo(17, 4);
      ctx.lineTo(17, 10);
      ctx.arc(12, 10, 5, 0, Math.PI, false);
      ctx.closePath();
      ctx.stroke();
      begin();
      ctx.moveTo(7, 6.5);
      ctx.lineTo(4, 6.5);
      ctx.quadraticCurveTo(4, 11, 7.5, 11.5);
      ctx.moveTo(17, 6.5);
      ctx.lineTo(20, 6.5);
      ctx.quadraticCurveTo(20, 11, 16.5, 11.5);
      ctx.moveTo(12, 15);
      ctx.lineTo(12, 19);
      ctx.moveTo(8, 20);
      ctx.lineTo(16, 20);
      ctx.stroke();
      break;

    case 'medal':
      circle(12, 14.5, 5.5);
      begin();
      ctx.moveTo(8.5, 4);
      ctx.lineTo(10.5, 9.5);
      ctx.moveTo(15.5, 4);
      ctx.lineTo(13.5, 9.5);
      ctx.moveTo(12, 12);
      ctx.lineTo(12, 17);
      ctx.stroke();
      break;

    case 'check_circle':
      circle(12, 12, 9);
      begin();
      ctx.moveTo(8.5, 12.3);
      ctx.lineTo(11, 14.8);
      ctx.lineTo(16, 9.5);
      ctx.stroke();
      break;

    case 'check_square':
      rrect(3.5, 3.5, 17, 17, 3);
      begin();
      ctx.moveTo(8, 12.3);
      ctx.lineTo(10.8, 15.1);
      ctx.lineTo(16.2, 9.3);
      ctx.stroke();
      break;

    case 'x_circle':
      circle(12, 12, 9);
      begin();
      ctx.moveTo(9, 9);
      ctx.lineTo(15, 15);
      ctx.moveTo(15, 9);
      ctx.lineTo(9, 15);
      ctx.stroke();
      break;

    case 'trending_up':
      begin();
      ctx.moveTo(3, 17);
      ctx.lineTo(9.5, 10.5);
      ctx.lineTo(13.5, 14.5);
      ctx.lineTo(21, 7);
      ctx.moveTo(15.5, 7);
      ctx.lineTo(21, 7);
      ctx.lineTo(21, 12.5);
      ctx.stroke();
      break;

    case 'clock':
      circle(12, 12, 9);
      begin();
      ctx.moveTo(12, 7);
      ctx.lineTo(12, 12.2);
      ctx.lineTo(15.5, 14);
      ctx.stroke();
      break;

    case 'timer':
      circle(12, 13.5, 7.5);
      begin();
      ctx.moveTo(9.5, 3);
      ctx.lineTo(14.5, 3);
      ctx.moveTo(12, 3);
      ctx.lineTo(12, 6);
      ctx.moveTo(12, 13.5);
      ctx.lineTo(15, 10.5);
      ctx.stroke();
      break;

    case 'phone':
      begin();
      ctx.moveTo(6.5, 3.5);
      ctx.lineTo(9.5, 3.5);
      ctx.lineTo(11, 8);
      ctx.lineTo(8.5, 10);
      ctx.quadraticCurveTo(10.5, 14, 14, 15.5);
      ctx.lineTo(16, 13);
      ctx.lineTo(20.5, 14.5);
      ctx.lineTo(20.5, 17.5);
      ctx.quadraticCurveTo(20.5, 20.5, 17.5, 20.5);
      ctx.quadraticCurveTo(7.5, 20, 3.5, 6.5);
      ctx.quadraticCurveTo(3.5, 3.5, 6.5, 3.5);
      ctx.closePath();
      ctx.stroke();
      break;

    case 'phone_call':
      begin();
      ctx.moveTo(6, 4);
      ctx.lineTo(8.8, 4);
      ctx.lineTo(10.1, 8);
      ctx.lineTo(7.8, 9.7);
      ctx.quadraticCurveTo(9.7, 13.5, 13.5, 15.4);
      ctx.lineTo(15.2, 13.2);
      ctx.lineTo(19.2, 14.5);
      ctx.lineTo(19.2, 17.2);
      ctx.quadraticCurveTo(19.2, 20, 16.5, 20);
      ctx.quadraticCurveTo(7.2, 19.5, 3.5, 6.8);
      ctx.quadraticCurveTo(3.5, 4, 6, 4);
      ctx.closePath();
      ctx.stroke();
      begin();
      ctx.arc(14.5, 9.5, 4, -Math.PI / 2, 0);
      ctx.stroke();
      begin();
      ctx.arc(14.5, 9.5, 7, -Math.PI / 2, 0);
      ctx.stroke();
      break;

    case 'phone_missed':
      begin();
      ctx.moveTo(4, 16.5);
      ctx.quadraticCurveTo(12, 10.5, 20, 16.5);
      ctx.lineTo(18.5, 19);
      ctx.lineTo(15.5, 18);
      ctx.lineTo(14.8, 15.8);
      ctx.quadraticCurveTo(12, 14.5, 9.2, 15.8);
      ctx.lineTo(8.5, 18);
      ctx.lineTo(5.5, 19);
      ctx.closePath();
      ctx.stroke();
      begin();
      ctx.moveTo(9.5, 5.5);
      ctx.lineTo(14.5, 10.5);
      ctx.moveTo(14.5, 5.5);
      ctx.lineTo(9.5, 10.5);
      ctx.stroke();
      break;

    case 'list_checks':
      begin();
      ctx.moveTo(10.5, 7);
      ctx.lineTo(20, 7);
      ctx.moveTo(10.5, 12);
      ctx.lineTo(20, 12);
      ctx.moveTo(10.5, 17);
      ctx.lineTo(20, 17);
      ctx.moveTo(4, 7);
      ctx.lineTo(5.5, 8.5);
      ctx.lineTo(8, 5.5);
      ctx.moveTo(4, 12);
      ctx.lineTo(5.5, 13.5);
      ctx.lineTo(8, 10.5);
      ctx.moveTo(4, 17);
      ctx.lineTo(5.5, 18.5);
      ctx.lineTo(8, 15.5);
      ctx.stroke();
      break;

    case 'file_check':
      begin();
      ctx.moveTo(6, 3.5);
      ctx.lineTo(14, 3.5);
      ctx.lineTo(18.5, 8);
      ctx.lineTo(18.5, 20.5);
      ctx.lineTo(6, 20.5);
      ctx.closePath();
      ctx.stroke();
      begin();
      ctx.moveTo(14, 3.5);
      ctx.lineTo(14, 8);
      ctx.lineTo(18.5, 8);
      ctx.moveTo(9, 14.2);
      ctx.lineTo(11.2, 16.5);
      ctx.lineTo(15.5, 12);
      ctx.stroke();
      break;

    case 'shield_check':
      begin();
      ctx.moveTo(12, 3);
      ctx.lineTo(19.5, 6);
      ctx.lineTo(19.5, 11.5);
      ctx.quadraticCurveTo(19.5, 17.8, 12, 21);
      ctx.quadraticCurveTo(4.5, 17.8, 4.5, 11.5);
      ctx.lineTo(4.5, 6);
      ctx.closePath();
      ctx.stroke();
      begin();
      ctx.moveTo(8.8, 12.2);
      ctx.lineTo(11, 14.5);
      ctx.lineTo(15.4, 9.8);
      ctx.stroke();
      break;

    case 'target':
      circle(12, 12, 9);
      circle(12, 12, 5.2);
      begin();
      ctx.arc(12, 12, 1.8, 0, Math.PI * 2);
      ctx.fill();
      break;

    case 'alert_triangle':
      begin();
      ctx.moveTo(12, 3.8);
      ctx.lineTo(21, 19.5);
      ctx.lineTo(3, 19.5);
      ctx.closePath();
      ctx.stroke();
      begin();
      ctx.moveTo(12, 9.5);
      ctx.lineTo(12, 14);
      ctx.stroke();
      begin();
      ctx.arc(12, 16.8, 1.05, 0, Math.PI * 2);
      ctx.fill();
      break;

    case 'alert_circle':
      circle(12, 12, 9);
      begin();
      ctx.moveTo(12, 7.5);
      ctx.lineTo(12, 12.6);
      ctx.stroke();
      begin();
      ctx.arc(12, 16.2, 1.05, 0, Math.PI * 2);
      ctx.fill();
      break;

    case 'users':
      circle(9, 8.5, 3.2);
      begin();
      ctx.moveTo(3.5, 19);
      ctx.quadraticCurveTo(3.5, 14.5, 9, 14.5);
      ctx.quadraticCurveTo(14.5, 14.5, 14.5, 19);
      ctx.stroke();
      begin();
      ctx.arc(16.2, 8.8, 2.5, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      begin();
      ctx.moveTo(17, 14.8);
      ctx.quadraticCurveTo(20.5, 15.2, 20.5, 19);
      ctx.stroke();
      break;

    case 'calendar':
      rrect(3.5, 5.5, 17, 15, 2.5);
      begin();
      ctx.moveTo(3.5, 10.5);
      ctx.lineTo(20.5, 10.5);
      ctx.moveTo(8, 3.5);
      ctx.lineTo(8, 7);
      ctx.moveTo(16, 3.5);
      ctx.lineTo(16, 7);
      ctx.stroke();
      break;

    case 'git_skip':
      circle(6, 12, 2.5);
      circle(18, 12, 2.5);
      begin();
      ctx.moveTo(8.2, 10.2);
      ctx.quadraticCurveTo(12, 5.5, 15.8, 10.2);
      ctx.moveTo(13.5, 9.8);
      ctx.lineTo(15.8, 10.2);
      ctx.lineTo(15.4, 7.8);
      ctx.stroke();
      break;

    case 'flame':
      begin();
      ctx.moveTo(12, 3);
      ctx.quadraticCurveTo(19, 8.5, 18.5, 14.5);
      ctx.arc(12, 14.5, 6.5, 0, Math.PI, false);
      ctx.quadraticCurveTo(5, 10, 9.2, 7);
      ctx.quadraticCurveTo(9.5, 10, 11.2, 10.2);
      ctx.quadraticCurveTo(10.5, 6, 12, 3);
      ctx.closePath();
      ctx.stroke();
      break;

    case 'percent':
      circle(7.5, 7.5, 2.5);
      circle(16.5, 16.5, 2.5);
      begin();
      ctx.moveTo(18, 6);
      ctx.lineTo(6, 18);
      ctx.stroke();
      break;

    case 'receipt':
      begin();
      ctx.moveTo(5, 4);
      ctx.lineTo(19, 4);
      ctx.lineTo(19, 20);
      ctx.lineTo(16, 18);
      ctx.lineTo(12, 20);
      ctx.lineTo(8, 18);
      ctx.lineTo(5, 20);
      ctx.closePath();
      ctx.stroke();
      begin();
      ctx.moveTo(9, 9);
      ctx.lineTo(15, 9);
      ctx.moveTo(9, 13);
      ctx.lineTo(13.5, 13);
      ctx.stroke();
      break;

    case 'sparkles':
      begin();
      ctx.moveTo(12, 3.5);
      ctx.lineTo(13.8, 9.2);
      ctx.lineTo(19.5, 11);
      ctx.lineTo(13.8, 12.8);
      ctx.lineTo(12, 18.5);
      ctx.lineTo(10.2, 12.8);
      ctx.lineTo(4.5, 11);
      ctx.lineTo(10.2, 9.2);
      ctx.closePath();
      ctx.stroke();
      break;
  }

  ctx.restore();
}

export function drawCardChrome(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  accentColors: [string, string] = ['#4f46e5', '#0284c7']
) {
  // Crisp pure white background (clean for Telegram dark/light viewers and PDF)
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle top accent gradient strip (8px tall)
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, accentColors[0]);
  grad.addColorStop(1, accentColors[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, 8);
}

export function drawSmallLogo(
  ctx: CanvasRenderingContext2D,
  logoImg: HTMLImageElement | null,
  x: number,
  y: number,
  maxH: number,
  maxW = 140
): number {
  if (!logoImg || !logoImg.naturalWidth || !logoImg.naturalHeight) return 0;
  const ratio = logoImg.naturalWidth / logoImg.naturalHeight;
  let drawH = maxH;
  let drawW = drawH * ratio;
  if (drawW > maxW) {
    drawW = maxW;
    drawH = drawW / ratio;
  }
  ctx.drawImage(logoImg, x, y + (maxH - drawH) / 2, drawW, drawH);
  return drawW;
}

export function drawAvatarCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  initials: string,
  accent: AccentKey = 'sales'
) {
  const c = ACCENTS[accent];
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = c.soft;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = c.border;
  ctx.stroke();

  setFont(ctx, Math.round(r * 0.72), 800);
  ctx.fillStyle = c.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials.slice(0, 2), cx, cy + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

export function drawStatusPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  status: StatusLevel,
  fontSize = 15
): number {
  setFont(ctx, fontSize, 700);
  const c = getStatusColors(status);
  const textW = ctx.measureText(text).width;
  const pillW = Math.ceil(textW + 36);
  const pillH = fontSize + 16;

  fillRoundRect(ctx, x, y, pillW, pillH, pillH / 2, c.soft);
  strokeRoundRect(ctx, x, y, pillW, pillH, pillH / 2, c.border, 1.5);

  ctx.beginPath();
  ctx.arc(x + 15, y + pillH / 2, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = c.dot;
  ctx.fill();

  ctx.fillStyle = c.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 26, y + pillH / 2 + 0.5);
  ctx.textBaseline = 'alphabetic';
  return pillW;
}

export function drawInfoPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  icon?: CardIconName,
  bg = PALETTE.surfaceAlt,
  color = PALETTE.textSecondary,
  fontSize = 15
): number {
  setFont(ctx, fontSize, 600);
  const iconSpace = icon ? 22 : 0;
  const textW = ctx.measureText(text).width;
  const pillW = Math.ceil(textW + iconSpace + 24);
  const pillH = fontSize + 15;

  fillRoundRect(ctx, x, y, pillW, pillH, pillH / 2, bg);
  if (icon) {
    drawCardIcon(ctx, icon, x + 11, y + (pillH - 16) / 2, 16, color, 2.2);
  }
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 12 + iconSpace, y + pillH / 2 + 0.5);
  ctx.textBaseline = 'alphabetic';
  return pillW;
}

export function drawSectionHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  title: string,
  accent: AccentKey,
  icon: CardIconName,
  rightBadge?: string
): number {
  const c = ACCENTS[accent];
  const badgeSize = 36;

  // Colored rounded icon badge
  fillRoundRect(ctx, x, y, badgeSize, badgeSize, 10, c.soft);
  strokeRoundRect(ctx, x, y, badgeSize, badgeSize, 10, c.border, 1.2);
  drawCardIcon(ctx, icon, x + 8, y + 8, 20, c.main, 2.2);

  setFont(ctx, 21, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(title, x + badgeSize + 14, y + badgeSize / 2 + 0.5);

  if (rightBadge) {
    setFont(ctx, 15, 700);
    const rw = Math.ceil(ctx.measureText(rightBadge).width + 24);
    const rh = 30;
    const rx = x + w - rw;
    const ry = y + (badgeSize - rh) / 2;
    fillRoundRect(ctx, rx, ry, rw, rh, 15, c.soft);
    ctx.fillStyle = c.text;
    ctx.textAlign = 'center';
    ctx.fillText(rightBadge, rx + rw / 2, ry + rh / 2 + 0.5);
    ctx.textAlign = 'left';
  }

  ctx.textBaseline = 'alphabetic';
  return y + badgeSize + 14;
}

export function drawMetricTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tile: MetricTileData,
  options?: { valueSize?: number; emphasized?: boolean }
) {
  const accent = ACCENTS[tile.accent || 'neutral'];
  const statusColors =
    tile.status && tile.status !== 'neutral' ? getStatusColors(tile.status) : null;
  const bg = options?.emphasized ? accent.soft : PALETTE.surface;
  const border = options?.emphasized ? accent.border : PALETTE.border;

  fillRoundRect(ctx, x, y, w, h, 16, bg);
  strokeRoundRect(ctx, x, y, w, h, 16, border, 1.5);

  // Thin left accent notch
  fillRoundRect(
    ctx,
    x + 1,
    y + 14,
    4,
    Math.min(28, h - 28),
    2,
    statusColors ? statusColors.dot : accent.main
  );

  // Optional crisp icon badge in top-right
  const iconPadRight = tile.icon ? 36 : 0;
  if (tile.icon) {
    drawCardIcon(
      ctx,
      tile.icon,
      x + w - 34,
      y + 14,
      20,
      statusColors ? statusColors.main : accent.main,
      2
    );
  }

  // Label (15px minimum!)
  setFont(ctx, 15, 600);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, tile.label, w - 32 - iconPadRight), x + 18, y + 29);

  // Auto-fit primary value (large & mobile-legible: 32px default, down to 22px only for ultra-long values)
  let valSize = options?.valueSize ?? 31;
  const maxValW = w - 32;
  setFont(ctx, valSize, 800);
  while (valSize > 22 && ctx.measureText(tile.value).width > maxValW) {
    valSize -= 2;
    setFont(ctx, valSize, 800);
  }
  ctx.fillStyle = statusColors && tile.status === 'risk'
    ? statusColors.text
    : statusColors && tile.status === 'good' && options?.emphasized
    ? statusColors.text
    : PALETTE.text;
  ctx.fillText(ellipsize(ctx, tile.value, maxValW), x + 18, y + (tile.subtitle ? 68 : 74));

  // Optional concise subtitle (14px)
  if (tile.subtitle) {
    setFont(ctx, 14, 500);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(ellipsize(ctx, tile.subtitle, maxValW), x + 18, y + h - 15);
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
  trackColor = PALETTE.surfaceAlt,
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
    ctx.fillStyle = '#334155';
    ctx.fillRect(mx - 1.5, y - 3, 3, h + 6);
  }
}

export function drawStackedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  segments: Array<{ percent: number; color: string }>
) {
  fillRoundRect(ctx, x, y, w, h, h / 2, PALETTE.surfaceAlt);
  const total = segments.reduce((acc, s) => acc + Math.max(0, s.percent), 0);
  if (total <= 0) return;

  ctx.save();
  roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.clip();
  let curX = x;
  for (const seg of segments) {
    if (seg.percent <= 0) continue;
    const sw = (seg.percent / total) * w;
    ctx.fillStyle = seg.color;
    ctx.fillRect(curX, y, sw + 0.5, h);
    curX += sw;
  }
  ctx.restore();
}

export function drawCardFooter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  brandName: string,
  generatedAt: string,
  note: string,
  logoImg: HTMLImageElement | null
) {
  const fy = h - 62;
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CARD_PAD, fy);
  ctx.lineTo(w - CARD_PAD, fy);
  ctx.stroke();

  let leftX = CARD_PAD;
  if (logoImg) {
    const lw = drawSmallLogo(ctx, logoImg, leftX, fy + 16, 28, 96);
    if (lw > 0) leftX += lw + 12;
  }

  setFont(ctx, 15, 700);
  ctx.fillStyle = PALETTE.textSecondary;
  ctx.textBaseline = 'middle';
  ctx.fillText(ellipsize(ctx, brandName, 260), leftX, fy + 31);

  setFont(ctx, 14, 500);
  ctx.fillStyle = PALETTE.textLight;
  ctx.textAlign = 'center';
  ctx.fillText(ellipsize(ctx, note, 360), w / 2, fy + 31);

  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(generatedAt, w - CARD_PAD, fy + 31);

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
  labelFontSize?: number;
  maxLabelWidth?: number;
}

/**
 * Draws a crisp polygon radar chart with guaranteed non-clipping label clamping.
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
    labelFontSize = 15,
    maxLabelWidth = 176,
  } = opts;

  const count = axes.length;
  if (count < 3) return;

  const status = score >= 75 ? 'good' : score >= 50 ? 'warn' : score > 0 ? 'risk' : 'neutral';
  const colors = getStatusColors(status);
  const strokeMain = status === 'neutral' ? '#7c3aed' : colors.main;
  const fillMain = status === 'neutral' ? 'rgba(124, 58, 237, 0.20)' : colors.fill;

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

  // Concentric grid levels
  const levels = [25, 50, 75, 100];
  for (const lvl of levels) {
    ctx.beginPath();
    axes.forEach((_, i) => {
      const p = getPt(i, lvl);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    if (lvl === 100) {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.65)';
      ctx.fill();
      ctx.strokeStyle = PALETTE.borderStrong;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = PALETTE.border;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (lvl === 50 || lvl === 100) {
      setFont(ctx, 13, 600);
      ctx.fillStyle = PALETTE.textLight;
      ctx.fillText(`${lvl}%`, cx + 6, cy - (radius * lvl) / 100 + 14);
    }
  }

  // Axis lines
  for (let i = 0; i < count; i++) {
    const outer = getPt(i, 100);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(outer.x, outer.y);
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1.2;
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
    ctx.fillStyle = 'rgba(100, 116, 139, 0.10)';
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
    ctx.arc(p.x, p.y, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = strokeMain;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  });

  // Labels with strict bounding-box clamping (ZERO clipping!)
  const labelDist = radius + 24;
  const lineH = labelFontSize + 4;
  const safePad = 14;

  axes.forEach((a, i) => {
    const p = getPt(i, 100, labelDist);
    const align: CanvasTextAlign =
      Math.abs(p.cos) < 0.22 ? 'center' : p.cos > 0 ? 'left' : 'right';

    setFont(ctx, labelFontSize, 600);
    const availW =
      align === 'left'
        ? Math.max(90, Math.min(maxLabelWidth, boxRight - safePad - p.x))
        : align === 'right'
        ? Math.max(90, Math.min(maxLabelWidth, p.x - boxLeft - safePad))
        : Math.max(110, Math.min(maxLabelWidth + 24, boxRight - boxLeft - safePad * 2));

    const lines = wrapLines(ctx, a.label, availW, 2);
    const totalH = (lines.length + 1) * lineH;

    let startY = p.y;
    if (p.sin < -0.55) {
      startY = p.y - totalH + lineH;
    } else if (p.sin > 0.55) {
      startY = p.y + 6;
    } else {
      startY = p.y - totalH / 2 + lineH * 0.7;
    }

    // Clamp vertically inside box
    startY = Math.max(boxTop + safePad + labelFontSize, startY);
    startY = Math.min(boxBottom - safePad - totalH + labelFontSize, startY);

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
    setFont(ctx, labelFontSize, 600);
    ctx.fillStyle = PALETTE.textSecondary;
    lines.forEach((line, li) => {
      ctx.fillText(line, drawX, startY + li * lineH);
    });

    const pc = getScoreColor(a.percent);
    setFont(ctx, labelFontSize + 1, 800);
    ctx.fillStyle = pc.text;
    ctx.fillText(`${Math.round(a.percent)}%`, drawX, startY + lines.length * lineH + 1);
  });

  ctx.textAlign = 'left';
}
