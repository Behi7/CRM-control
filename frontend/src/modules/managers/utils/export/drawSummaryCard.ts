import {
  CARD_PAD,
  CARD_WIDTH,
  EXPORT_SCALE,
  INNER_WIDTH,
  PALETTE,
  ACCENTS,
  createHiResCanvas,
  drawCardChrome,
  drawCardFooter,
  drawCardIcon,
  drawInfoPill,
  drawMetricTile,
  drawProgressBar,
  drawSmallLogo,
  ellipsize,
  fillRoundRect,
  getScoreColor,
  getStatusColors,
  setFont,
  strokeRoundRect,
} from './drawHelpers';
import { getReportLabels } from './reportData';
import { LeaderboardRowData, TeamShiftReportData } from './types';

export const TEAM_MAX_ROWS_PER_PAGE = 10;

export function countTeamSummaryPages(totalRows: number): number {
  if (totalRows <= 0) return 1;
  return Math.ceil(totalRows / TEAM_MAX_ROWS_PER_PAGE);
}

function drawRankBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rank: number
) {
  const size = 40;
  let bg = PALETTE.surfaceAlt;
  let border = PALETTE.border;
  let color = PALETTE.textMuted;

  if (rank === 1) {
    bg = '#fef3c7';
    border = '#fcd34d';
    color = '#b45309';
  } else if (rank === 2) {
    bg = '#f1f5f9';
    border = '#cbd5e1';
    color = '#334155';
  } else if (rank === 3) {
    bg = '#ffedd5';
    border = '#fdba74';
    color = '#c2410c';
  }

  fillRoundRect(ctx, x, y, size, size, 12, bg);
  strokeRoundRect(ctx, x, y, size, size, 12, border, 1.4);

  if (rank <= 3) {
    drawCardIcon(ctx, rank === 1 ? 'trophy' : 'medal', x + 9, y + 9, 22, color, 2.2);
  } else {
    setFont(ctx, 17, 800);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(rank), x + size / 2, y + size / 2 + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}

export function renderTeamSummaryPage(
  data: TeamShiftReportData,
  pageIndex: number,
  totalPages: number,
  logoImg: HTMLImageElement | null
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const startIdx = pageIndex * TEAM_MAX_ROWS_PER_PAGE;
  const pageRows: LeaderboardRowData[] = data.rows.slice(
    startIdx,
    startIdx + TEAM_MAX_ROWS_PER_PAGE
  );

  const hasAlertStrip = pageIndex === 0 && data.criticalAlertCount > 0;
  const rowH = 82;
  const rowGap = 10;

  // Layout vertical calculation (clean, compact portrait ~1350px for 8-10 rows)
  const headerH = 148;
  const kpiBlockH = pageIndex === 0 ? 128 : 0;
  const tableHeaderH = 44;
  const rowsBlockH = Math.max(rowH, pageRows.length * rowH + Math.max(0, pageRows.length - 1) * rowGap);
  const alertBlockH = hasAlertStrip ? 74 : 0;
  const footerH = 78;

  const contentH =
    headerH +
    (kpiBlockH > 0 ? kpiBlockH + 26 : 0) +
    tableHeaderH +
    rowsBlockH +
    (alertBlockH > 0 ? alertBlockH + 24 : 24) +
    footerH;

  const logicalH = Math.max(pageIndex === 0 ? 1080 : 860, contentH);
  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, logicalH, EXPORT_SCALE);

  drawCardChrome(ctx, CARD_WIDTH, logicalH, ['#4f46e5', '#0284c7']);

  // === Header ===
  let curY = 40;
  const logoBadgeSize = 56;
  fillRoundRect(ctx, CARD_PAD, curY, logoBadgeSize, logoBadgeSize, 16, ACCENTS.sales.soft);
  strokeRoundRect(ctx, CARD_PAD, curY, logoBadgeSize, logoBadgeSize, 16, ACCENTS.sales.border, 1.5);
  drawCardIcon(ctx, 'users', CARD_PAD + 14, curY + 14, 28, ACCENTS.sales.main, 2.2);

  const titleX = CARD_PAD + logoBadgeSize + 18;
  setFont(ctx, 36, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(ellipsize(ctx, L.teamTitle, 640), titleX, curY + 33);

  setFont(ctx, 17, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, `${data.brandName} · ${L.teamSubtitle}`, 620), titleX, curY + 60);

  // Small logo top-right if available
  if (logoImg) {
    drawSmallLogo(ctx, logoImg, CARD_WIDTH - CARD_PAD - 120, curY + 4, 42, 120);
  }

  // Pills row
  curY += 78;
  let pillX = CARD_PAD;
  pillX += drawInfoPill(ctx, pillX, curY, data.periodLabel, 'calendar', ACCENTS.sales.soft, ACCENTS.sales.text, 15) + 10;
  pillX += drawInfoPill(ctx, pillX, curY, L.managersCount(data.totalManagers), 'users', PALETTE.surfaceAlt, PALETTE.textSecondary, 15) + 10;
  if (totalPages > 1) {
    drawInfoPill(ctx, pillX, curY, L.pageOf(pageIndex + 1, totalPages), 'list_checks', ACCENTS.calls.soft, ACCENTS.calls.text, 15);
  }

  curY += 56;

  // === Hero KPIs (4 tiles, page 1 only) ===
  if (pageIndex === 0) {
    const gap = 16;
    const cols = 4;
    const tileW = (INNER_WIDTH - gap * (cols - 1)) / cols;
    const tileH = 114;

    data.kpis.slice(0, 4).forEach((kpi, idx) => {
      const tx = CARD_PAD + idx * (tileW + gap);
      drawMetricTile(ctx, tx, curY, tileW, tileH, kpi, {
        valueSize: 30,
        emphasized: idx === 0,
      });
    });

    curY += tileH + 30;
  }

  // === Leaderboard Column Layout ===
  const showQc = data.qcAvailable;
  const showAnom = data.anomalyAvailable;

  const colRankX = CARD_PAD + 14;
  const colNameX = CARD_PAD + 68;
  const colNameW = showQc && showAnom ? 270 : showQc || showAnom ? 310 : 370;
  const colRevX = colNameX + colNameW + 12;
  const colRevW = 148;
  const colDealsX = colRevX + colRevW + 10;
  const colDealsW = 110;
  const colCallsX = colDealsX + colDealsW + 10;
  const colCallsW = 104;
  const colTaskX = colCallsX + colCallsW + 10;
  const colTaskW = 92;
  const colQcX = colTaskX + colTaskW + 10;
  const colQcW = showQc ? (showAnom ? 102 : 138) : 0;
  const colRiskX = showQc ? colQcX + colQcW + 10 : colTaskX + colTaskW + 10;
  const colRiskW = showAnom ? CARD_PAD + INNER_WIDTH - 14 - colRiskX : 0;

  // Column headers
  setFont(ctx, 14, 700);
  ctx.fillStyle = PALETTE.textLight;
  ctx.fillText(L.colManager.toUpperCase(), colNameX, curY + 20);
  ctx.textAlign = 'right';
  ctx.fillText(L.colRevenue.toUpperCase(), colRevX + colRevW, curY + 20);
  ctx.fillText(L.colDeals.toUpperCase(), colDealsX + colDealsW, curY + 20);
  ctx.fillText(L.colCalls.toUpperCase(), colCallsX + colCallsW, curY + 20);
  ctx.textAlign = 'center';
  ctx.fillText(L.colTasks.toUpperCase(), colTaskX + colTaskW / 2, curY + 20);
  if (showQc) ctx.fillText(L.colQc.toUpperCase(), colQcX + colQcW / 2, curY + 20);
  if (showAnom) ctx.fillText(L.colRisks.toUpperCase(), colRiskX + colRiskW / 2, curY + 20);
  ctx.textAlign = 'left';

  curY += 32;

  // Divider line
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CARD_PAD, curY);
  ctx.lineTo(CARD_PAD + INNER_WIDTH, curY);
  ctx.stroke();
  curY += 12;

  // === Leaderboard Rows ===
  pageRows.forEach((row) => {
    const sc = getStatusColors(row.status);
    const isTop = row.rank === 1 && pageIndex === 0;
    const rowBg = isTop ? '#fefce8' : row.status === 'risk' ? '#fff5f5' : PALETTE.surface;
    const rowBorder = isTop ? '#fde68a' : row.status === 'risk' ? '#fecaca' : PALETTE.border;

    fillRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, rowH, 16, rowBg);
    strokeRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, rowH, 16, rowBorder, 1.4);

    // Rank badge
    drawRankBadge(ctx, colRankX, curY + (rowH - 40) / 2, row.rank);

    // Status dot + Name
    ctx.beginPath();
    ctx.arc(colNameX + 6, curY + 31, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = sc.dot;
    ctx.fill();

    setFont(ctx, 19, 700);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(ellipsize(ctx, row.managerName, colNameW - 22), colNameX + 20, curY + 37);

    // Concise secondary line under name (status + tasks done)
    setFont(ctx, 14, 500);
    ctx.fillStyle = row.status === 'risk' ? sc.text : PALETTE.textMuted;
    const statusText =
      row.status === 'good'
        ? L.statusGood
        : row.status === 'warn'
        ? L.statusWarn
        : row.status === 'risk'
        ? L.statusRisk
        : L.statusNeutral;
    ctx.fillText(
      ellipsize(ctx, `${statusText} · ${L.tileTasksDone}: ${row.tasksCompleted}`, colNameW - 22),
      colNameX + 20,
      curY + 60
    );

    // Revenue
    ctx.textAlign = 'right';
    setFont(ctx, 19, 800);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(ellipsize(ctx, row.revenueText, colRevW), colRevX + colRevW, curY + 42);

    // Won deals + conversion
    setFont(ctx, 19, 700);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(`${row.wonDeals}`, colDealsX + colDealsW, curY + 36);
    setFont(ctx, 14, 600);
    ctx.fillStyle = row.winRate >= 25 ? '#047857' : row.winRate >= 12 ? '#b45309' : PALETTE.textMuted;
    ctx.fillText(`${row.winRate}%`, colDealsX + colDealsW, curY + 59);

    // Calls answered + avg talk
    setFont(ctx, 19, 700);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(`${row.callsAnswered}`, colCallsX + colCallsW, curY + 36);
    setFont(ctx, 14, 500);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(row.avgDurationText, colCallsX + colCallsW, curY + 59);

    // Overdue tasks pill
    ctx.textAlign = 'center';
    const overdueBg =
      row.overdueTasks >= 4
        ? '#fef2f2'
        : row.overdueTasks > 0
        ? '#fffbeb'
        : '#ecfdf5';
    const overdueColor =
      row.overdueTasks >= 4
        ? '#b91c1c'
        : row.overdueTasks > 0
        ? '#b45309'
        : '#047857';
    fillRoundRect(ctx, colTaskX + 16, curY + 23, colTaskW - 32, 36, 12, overdueBg);
    setFont(ctx, 17, 800);
    ctx.fillStyle = overdueColor;
    ctx.fillText(`${row.overdueTasks}`, colTaskX + colTaskW / 2, curY + 47);

    // QC score pill + mini bar
    if (showQc) {
      if (row.qcScore != null && row.qcScore > 0) {
        const qcc = getScoreColor(row.qcScore);
        setFont(ctx, 18, 800);
        ctx.fillStyle = qcc.text;
        ctx.fillText(`${row.qcScore}`, colQcX + colQcW / 2, curY + 36);
        drawProgressBar(ctx, colQcX + 10, curY + 48, colQcW - 20, 8, row.qcScore, qcc.main, '#e2e8f0');
      } else {
        setFont(ctx, 18, 600);
        ctx.fillStyle = PALETTE.textLight;
        ctx.fillText('—', colQcX + colQcW / 2, curY + 47);
      }
    }

    // Anomaly badge
    if (showAnom) {
      const cnt = row.anomalyCount ?? 0;
      if (cnt > 0) {
        fillRoundRect(ctx, colRiskX + 8, curY + 23, Math.max(44, colRiskW - 16), 36, 12, '#fef2f2');
        setFont(ctx, 17, 800);
        ctx.fillStyle = '#b91c1c';
        ctx.fillText(`${cnt}`, colRiskX + colRiskW / 2, curY + 47);
      } else {
        setFont(ctx, 17, 600);
        ctx.fillStyle = '#047857';
        ctx.fillText('0', colRiskX + colRiskW / 2, curY + 47);
      }
    }

    ctx.textAlign = 'left';
    curY += rowH + rowGap;
  });

  // === Critical alert strip ===
  if (hasAlertStrip) {
    curY += 10;
    fillRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, 58, 16, '#fef2f2');
    strokeRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, 58, 16, '#fecaca', 1.4);
    drawCardIcon(ctx, 'alert_triangle', CARD_PAD + 18, curY + 17, 24, '#dc2626', 2.2);

    const prefix = L.alertManagersPrefix(data.criticalAlertCount);
    setFont(ctx, 16, 800);
    ctx.fillStyle = '#991b1b';
    ctx.fillText(prefix, CARD_PAD + 52, curY + 35);
    const prefW = ctx.measureText(prefix).width;

    setFont(ctx, 16, 600);
    ctx.fillStyle = '#b91c1c';
    const names = data.criticalAlertNames.join(', ');
    ctx.fillText(ellipsize(ctx, names, INNER_WIDTH - 80 - prefW), CARD_PAD + 62 + prefW, curY + 35);
  }

  drawCardFooter(
    ctx,
    CARD_WIDTH,
    logicalH,
    data.brandName,
    data.generatedAt,
    L.leaderboardFooter,
    logoImg
  );

  return { canvas, width: CARD_WIDTH, height: logicalH };
}
