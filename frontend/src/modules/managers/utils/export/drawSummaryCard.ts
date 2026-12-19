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
  drawMiniIcon,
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
 * Pure AmoCRM Team Summary Card — strictly 800 × 1000 (4:5).
 * Single date when single-day, mutually exclusive Won/Lost, tasteful inline icons.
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
  drawMiniIcon(ctx, 'calendar', CARD_PAD + 9, y - 6, 17, PALETTE.textMuted, 2);
  setFont(ctx, 20, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, data.periodLabel, INNER_WIDTH - 30), CARD_PAD + 28, y);

  // 3 BIG KPI tiles (Выручка, Звонки w/ inline arrows, Без задач)
  y += 30;
  const gap = 14;
  const tileW = (INNER_WIDTH - gap * 2) / 3;
  const tileH = 140;

  const totalIn = data.rows.reduce((acc, r) => acc + r.inboundCalls, 0);
  const totalOut = data.rows.reduce((acc, r) => acc + r.outboundCalls, 0);

  data.crmKpis.slice(0, 3).forEach((kpi, idx) => {
    const tx = CARD_PAD + idx * (tileW + gap);
    if (idx === 1) {
      // Draw Calls tile with crisp inline ↙ and ↗ arrows in subtitle
      drawCleanTile(ctx, tx, y, tileW, tileH, { ...kpi, subtitle: undefined }, {
        valueSize: 36,
        labelSize: 18,
      });
      const subY = y + tileH - 20;
      let sx = tx + 20;
      drawMiniIcon(ctx, 'arrowDownLeft', sx + 7, subY - 6, 16, '#0284c7', 2.2);
      setFont(ctx, 18, 600);
      ctx.fillStyle = PALETTE.textMuted;
      const inTxt = String(totalIn);
      ctx.fillText(inTxt, sx + 19, subY);
      sx += 19 + ctx.measureText(inTxt).width + 16;

      drawMiniIcon(ctx, 'arrowUpRight', sx + 7, subY - 6, 16, '#4f46e5', 2.2);
      const outTxt = String(totalOut);
      ctx.fillText(outTxt, sx + 19, subY);
    } else {
      drawCleanTile(ctx, tx, y, tileW, tileH, kpi, {
        valueSize: 36,
        labelSize: 18,
      });
    }
  });

  // Airy 5-column table: Менеджер | Выручка | Усп./Отк. | ↙/↗ | Без з./Пр.
  y += tileH + 38;
  const colNameX = CARD_PAD + 10;
  const colNameW = 224;
  const colRevRight = colNameX + colNameW + 132;
  const colWonRight = colRevRight + 118;
  const colCallsRight = colWonRight + 116;
  const colDiscRight = CARD_WIDTH - CARD_PAD - 10;

  // Table header (18px)
  setFont(ctx, 18, 600);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(L.colManager, colNameX, y);
  ctx.textAlign = 'right';
  ctx.fillText(L.colRevenue, colRevRight, y);
  ctx.fillText(L.colWonLost, colWonRight, y);
  ctx.fillText(L.colNoTaskOverdue, colDiscRight, y);

  // Compact inline ↙/↗ arrows for calls column header
  ctx.textAlign = 'left';
  drawMiniIcon(ctx, 'arrowUpRight', colCallsRight - 9, y - 6, 16, '#4f46e5', 2.2);
  setFont(ctx, 18, 600);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText('/', colCallsRight - 24, y);
  drawMiniIcon(ctx, 'arrowDownLeft', colCallsRight - 36, y - 6, 16, '#0284c7', 2.2);

  y += 18;
  ctx.strokeStyle = PALETTE.borderStrong;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CARD_PAD, y);
  ctx.lineTo(CARD_WIDTH - CARD_PAD, y);
  ctx.stroke();

  const rowH = 66;
  pageRows.forEach((row, idx) => {
    const ry = y + idx * rowH;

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

    // Won / Lost (mutually exclusive — no Closed overlap!)
    setFont(ctx, 20, 600);
    ctx.fillStyle = PALETTE.textSecondary;
    const lost = Math.max(0, row.closedDeals - row.wonDeals);
    ctx.fillText(`${row.wonDeals}/${lost}`, colWonRight, textY);

    // Inbound / Outbound calls
    setFont(ctx, 20, 600);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(`${row.inboundCalls}/${row.outboundCalls}`, colCallsRight, textY);

    // No-task / Overdue deals (aligned 100% with manager card!)
    const hasIssue = row.noTaskLeads > 0 || row.overdueTasks > 0;
    setFont(ctx, 20, hasIssue ? 800 : 500);
    ctx.fillStyle = hasIssue ? '#dc2626' : PALETTE.good;
    ctx.fillText(`${row.noTaskLeads}/${row.overdueTasks}`, colDiscRight, textY);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    if (idx < pageRows.length - 1) {
      ctx.strokeStyle = PALETTE.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(CARD_PAD + 10, ry + rowH);
      ctx.lineTo(CARD_WIDTH - CARD_PAD - 10, ry + rowH);
      ctx.stroke();
    }
  });

  drawCleanFooter(ctx, data.brandName, data.showFooterDate ? data.generatedAt : null);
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

  // Header with inline shieldCheck icon
  let y = 52;
  drawMiniIcon(ctx, 'shieldCheck', CARD_PAD + 14, y + 14, 28, '#059669', 2.2);
  setFont(ctx, 34, 800);
  ctx.fillStyle = PALETTE.text;
  const titleMaxW = (totalPages > 1 ? INNER_WIDTH - 104 : INNER_WIDTH) - 40;
  ctx.fillText(ellipsize(ctx, L.teamQcTitle, titleMaxW), CARD_PAD + 38, y + 26);

  if (totalPages > 1) {
    const pillText = L.pageOf(pageIndex + 1, totalPages);
    setFont(ctx, 18, 600);
    const pw = Math.ceil(ctx.measureText(pillText).width + 28);
    drawSimplePill(ctx, CARD_WIDTH - CARD_PAD - pw, y - 2, pillText);
  }

  y += 58;
  drawMiniIcon(ctx, 'calendar', CARD_PAD + 9, y - 6, 17, PALETTE.textMuted, 2);
  setFont(ctx, 20, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, data.periodLabel, INNER_WIDTH - 30), CARD_PAD + 28, y);

  // 3 BIG KPI tiles
  y += 30;
  const gap = 16;
  const tileW = (INNER_WIDTH - gap * 2) / 3;
  const tileH = 140;
  data.qcKpis.slice(0, 3).forEach((kpi, idx) => {
    drawCleanTile(ctx, CARD_PAD + idx * (tileW + gap), y, tileW, tileH, kpi, {
      valueSize: 42,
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

  drawCleanFooter(ctx, data.brandName, data.showFooterDate ? data.generatedAt : null);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}
