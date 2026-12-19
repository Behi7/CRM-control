import {
  CARD_HEIGHT,
  CARD_PAD,
  CARD_WIDTH,
  EXPORT_SCALE,
  INNER_WIDTH,
  PALETTE,
  createHiResCanvas,
  drawCardBase,
  drawCleanFooter,
  drawCleanTile,
  drawProgressBar,
  drawSimplePill,
  ellipsize,
  fillRoundRect,
  getScoreColors,
  setFont,
} from './drawHelpers';
import { getReportLabels } from './reportData';
import { LeaderboardRowData, TeamShiftReportData } from './types';

export const TEAM_MAX_ROWS_PER_PAGE = 8;

export function countTeamSummaryPages(totalRows: number): number {
  if (totalRows <= 0) return 1;
  return Math.ceil(totalRows / TEAM_MAX_ROWS_PER_PAGE);
}

/**
 * Pure AmoCRM Team Summary Card — strictly 800 × 1000 (4:5), zero icons, zero logo clutter.
 */
export function renderTeamCrmSummaryPage(
  data: TeamShiftReportData,
  pageIndex: number,
  totalPages: number
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const startIdx = pageIndex * TEAM_MAX_ROWS_PER_PAGE;
  const pageRows: LeaderboardRowData[] = data.rows.slice(
    startIdx,
    startIdx + TEAM_MAX_ROWS_PER_PAGE
  );

  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, CARD_HEIGHT, EXPORT_SCALE);
  drawCardBase(ctx);

  // Header
  let y = 52;
  setFont(ctx, 36, 800);
  ctx.fillStyle = PALETTE.text;
  const titleMaxW = totalPages > 1 ? INNER_WIDTH - 104 : INNER_WIDTH;
  ctx.fillText(ellipsize(ctx, L.teamCrmTitle, titleMaxW), CARD_PAD, y + 26);

  if (totalPages > 1) {
    const pillText = L.pageOf(pageIndex + 1, totalPages);
    setFont(ctx, 18, 600);
    const pw = Math.ceil(ctx.measureText(pillText).width + 28);
    drawSimplePill(ctx, CARD_WIDTH - CARD_PAD - pw, y - 2, pillText);
  }

  y += 58;
  setFont(ctx, 20, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, data.periodLabel, INNER_WIDTH), CARD_PAD, y);

  // 3 BIG KPI tiles
  y += 30;
  const gap = 16;
  const tileW = (INNER_WIDTH - gap * 2) / 3;
  const tileH = 148;
  data.crmKpis.slice(0, 3).forEach((kpi, idx) => {
    drawCleanTile(ctx, CARD_PAD + idx * (tileW + gap), y, tileW, tileH, kpi, {
      valueSize: 40,
      labelSize: 18,
    });
  });

  // Airy 5-column table
  y += tileH + 40;
  const colNameX = CARD_PAD + 12;
  const colNameW = 248;
  const colRevRight = colNameX + colNameW + 132;
  const colWonRight = colRevRight + 118;
  const colCallsRight = colWonRight + 102;
  const colOverdueRight = CARD_WIDTH - CARD_PAD - 12;

  // Table header (18px)
  setFont(ctx, 18, 600);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(L.colManager, colNameX, y);
  ctx.textAlign = 'right';
  ctx.fillText(L.colRevenue, colRevRight, y);
  ctx.fillText(L.colWonPct, colWonRight, y);
  ctx.fillText(L.colCalls, colCallsRight, y);
  ctx.fillText(L.colOverdue, colOverdueRight, y);
  ctx.textAlign = 'left';

  y += 18;
  ctx.strokeStyle = PALETTE.borderStrong;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CARD_PAD, y);
  ctx.lineTo(CARD_WIDTH - CARD_PAD, y);
  ctx.stroke();

  const rowH = 64;
  pageRows.forEach((row, idx) => {
    const ry = y + idx * rowH;

    // Subtle zebra tint
    if (idx % 2 === 1) {
      fillRoundRect(ctx, CARD_PAD, ry + 4, INNER_WIDTH, rowH - 8, 12, PALETTE.surface);
    }

    const textY = ry + rowH / 2 + 1;
    ctx.textBaseline = 'middle';

    // Manager name (20px)
    setFont(ctx, 20, 700);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(ellipsize(ctx, row.managerName, colNameW - 8), colNameX, textY);

    // Revenue (20px bold)
    ctx.textAlign = 'right';
    setFont(ctx, 20, 700);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(ellipsize(ctx, row.revenueText, 126), colRevRight, textY);

    // Won (%) (20px)
    setFont(ctx, 20, 600);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(`${row.wonDeals} (${row.winRate}%)`, colWonRight, textY);

    // Calls answered (20px)
    setFont(ctx, 20, 600);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(`${row.callsAnswered}`, colCallsRight, textY);

    // Overdue tasks (20px, tinted rose when > 0)
    setFont(ctx, 20, row.overdueTasks > 0 ? 800 : 500);
    ctx.fillStyle =
      row.overdueTasks >= 4
        ? PALETTE.risk
        : row.overdueTasks > 0
        ? PALETTE.warn
        : PALETTE.textMuted;
    ctx.fillText(`${row.overdueTasks}`, colOverdueRight, textY);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Hairline divider
    if (idx < pageRows.length - 1) {
      ctx.strokeStyle = PALETTE.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(CARD_PAD + 12, ry + rowH);
      ctx.lineTo(CARD_WIDTH - CARD_PAD - 12, ry + rowH);
      ctx.stroke();
    }
  });

  drawCleanFooter(ctx, data.brandName, data.generatedAt);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}

/**
 * Optional Team Quality Control Card — strictly 800 × 1000 (4:5), ONLY generated when QC data exists.
 */
export function renderTeamQcSummaryPage(
  data: TeamShiftReportData,
  pageIndex: number,
  totalPages: number
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const startIdx = pageIndex * TEAM_MAX_ROWS_PER_PAGE;
  const pageRows = data.qcRows.slice(startIdx, startIdx + TEAM_MAX_ROWS_PER_PAGE);

  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, CARD_HEIGHT, EXPORT_SCALE);
  drawCardBase(ctx);

  // Header
  let y = 52;
  setFont(ctx, 34, 800);
  ctx.fillStyle = PALETTE.text;
  const titleMaxW = totalPages > 1 ? INNER_WIDTH - 104 : INNER_WIDTH;
  ctx.fillText(ellipsize(ctx, L.teamQcTitle, titleMaxW), CARD_PAD, y + 26);

  if (totalPages > 1) {
    const pillText = L.pageOf(pageIndex + 1, totalPages);
    setFont(ctx, 18, 600);
    const pw = Math.ceil(ctx.measureText(pillText).width + 28);
    drawSimplePill(ctx, CARD_WIDTH - CARD_PAD - pw, y - 2, pillText);
  }

  y += 58;
  setFont(ctx, 20, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, data.periodLabel, INNER_WIDTH), CARD_PAD, y);

  // 3 BIG KPI tiles
  y += 30;
  const gap = 16;
  const tileW = (INNER_WIDTH - gap * 2) / 3;
  const tileH = 148;
  data.qcKpis.slice(0, 3).forEach((kpi, idx) => {
    drawCleanTile(ctx, CARD_PAD + idx * (tileW + gap), y, tileW, tileH, kpi, {
      valueSize: 44,
      labelSize: 18,
    });
  });

  // Ranked clean horizontal score bars
  y += tileH + 46;
  const rowH = 66;
  const nameW = 240;
  const scoreW = 72;
  const barX = CARD_PAD + nameW + 16;
  const barW = INNER_WIDTH - nameW - scoreW - 32;

  pageRows.forEach((row, idx) => {
    const score = row.qcScore ?? 0;
    const sc = getScoreColors(score);
    const ry = y + idx * rowH;
    const centerY = ry + rowH / 2 - 4;

    ctx.textBaseline = 'middle';
    setFont(ctx, 20, 700);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(ellipsize(ctx, row.managerName, nameW - 8), CARD_PAD, centerY);

    drawProgressBar(ctx, barX, centerY - 9, barW, 18, score, sc.dot, '#f1f5f9');

    setFont(ctx, 22, 800);
    ctx.fillStyle = sc.text;
    ctx.textAlign = 'right';
    ctx.fillText(score > 0 ? `${score}` : '—', CARD_WIDTH - CARD_PAD, centerY);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    if (idx < pageRows.length - 1) {
      ctx.strokeStyle = PALETTE.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(CARD_PAD, ry + rowH - 6);
      ctx.lineTo(CARD_WIDTH - CARD_PAD, ry + rowH - 6);
      ctx.stroke();
    }
  });

  drawCleanFooter(ctx, data.brandName, data.generatedAt);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}
