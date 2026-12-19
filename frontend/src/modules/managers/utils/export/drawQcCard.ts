import {
  ACCENTS,
  CARD_PAD,
  CARD_WIDTH,
  EXPORT_SCALE,
  INNER_WIDTH,
  PALETTE,
  createHiResCanvas,
  drawAvatarCircle,
  drawCardChrome,
  drawCardFooter,
  drawCardIcon,
  drawInfoPill,
  drawMetricTile,
  drawProgressBar,
  drawRadarChart,
  drawSectionHeader,
  drawSmallLogo,
  drawStackedBar,
  ellipsize,
  fillRoundRect,
  getScoreColor,
  getStatusColors,
  setFont,
  strokeRoundRect,
} from './drawHelpers';
import { getReportLabels, scoreStatus } from './reportData';
import { ExportSections, ManagerShiftReportData } from './types';

export const QC_RULES_PER_PAGE = 8;

export function countQcCardPages(
  data: ManagerShiftReportData,
  sections: ExportSections,
  paginateAllRules: boolean
): number {
  if (!paginateAllRules || !sections.qcRules || data.radarAxes.length <= QC_RULES_PER_PAGE) {
    return 1;
  }
  return Math.ceil(data.radarAxes.length / QC_RULES_PER_PAGE);
}

export function renderQcCardPage(
  data: ManagerShiftReportData,
  sections: ExportSections,
  logoImg: HTMLImageElement | null,
  options?: {
    pageIndex?: number;
    totalPages?: number;
    paginateAllRules?: boolean;
  }
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const pageIndex = options?.pageIndex ?? 0;
  const totalPages = options?.totalPages ?? 1;
  const paginateAllRules = options?.paginateAllRules ?? false;

  const isFirstPage = pageIndex === 0;
  const hasAnyData = data.qcAvailable && data.qcHasData;
  const allRules = data.radarAxes;
  const pageRules = paginateAllRules
    ? allRules.slice(pageIndex * QC_RULES_PER_PAGE, (pageIndex + 1) * QC_RULES_PER_PAGE)
    : allRules.slice(0, QC_RULES_PER_PAGE);
  const hiddenRulesCount = paginateAllRules
    ? 0
    : Math.max(0, allRules.length - pageRules.length);

  const showSummary = isFirstPage && (sections.qcSummary || !sections.qcRules);
  const showRadar = isFirstPage && sections.qcRules && allRules.length >= 3;
  const showRules = sections.qcRules && pageRules.length > 0;
  const showMistakes =
    sections.qcMistakes &&
    data.mistakes.length > 0 &&
    (pageIndex === totalPages - 1 || !paginateAllRules);

  // Measure clean height
  const headerH = 148;
  const footerH = 74;
  let bodyH = 0;

  if (!hasAnyData) {
    bodyH = 380;
  } else {
    if (showSummary) bodyH += 106 + 18 + 26; // 4 KPI tiles + distribution bar
    if (showRadar) bodyH += 50 + 468 + 26; // section header + large crisp radar
    if (showRules) {
      const rowsH = pageRules.length * 64 + Math.max(0, pageRules.length - 1) * 10;
      const moreH = hiddenRulesCount > 0 ? 30 : 0;
      bodyH += 50 + rowsH + moreH + 26;
    }
    if (showMistakes) {
      const shown = Math.min(data.mistakes.length, 6);
      const rows = Math.ceil(shown / 2);
      const moreH = data.mistakes.length > 6 ? 28 : 0;
      bodyH += 50 + rows * 62 + Math.max(0, rows - 1) * 12 + moreH + 10;
    }
  }

  const logicalH = Math.max(hasAnyData ? 1120 : 680, headerH + bodyH + 26 + footerH);
  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, logicalH, EXPORT_SCALE);

  drawCardChrome(ctx, CARD_WIDTH, logicalH, ['#7c3aed', '#4f46e5']);

  // === Header ===
  let curY = 34;
  const avatarR = 36;
  drawAvatarCircle(ctx, CARD_PAD + avatarR, curY + avatarR, avatarR, data.initials, 'qc');

  const nameX = CARD_PAD + avatarR * 2 + 20;
  const heroBoxW = 160;
  const maxNameW = INNER_WIDTH - (avatarR * 2 + 20) - heroBoxW - 22;

  setFont(ctx, 35, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(ellipsize(ctx, data.managerName, maxNameW), nameX, curY + 36);

  let pillX = nameX;
  const pillY = curY + 48;
  pillX += drawInfoPill(ctx, pillX, pillY, L.secQc, 'shield_check', ACCENTS.qc.soft, ACCENTS.qc.text, 15) + 10;
  pillX += drawInfoPill(ctx, pillX, pillY, data.periodLabel, 'calendar', PALETTE.surfaceAlt, PALETTE.textSecondary, 15) + 10;
  if (totalPages > 1) {
    drawInfoPill(ctx, pillX, pillY, L.pageOf(pageIndex + 1, totalPages), 'list_checks', ACCENTS.sales.soft, ACCENTS.sales.text, 15);
  }

  // Hero Score Badge
  const qStatus = scoreStatus(data.qcScore);
  const qColors = getStatusColors(qStatus);
  const hbx = CARD_WIDTH - CARD_PAD - heroBoxW;
  fillRoundRect(ctx, hbx, curY - 2, heroBoxW, 88, 20, qColors.soft);
  strokeRoundRect(ctx, hbx, curY - 2, heroBoxW, 88, 20, qColors.border, 2);

  setFont(ctx, 14, 700);
  ctx.fillStyle = qColors.text;
  ctx.textAlign = 'center';
  ctx.fillText(L.heroQcLabel.toUpperCase(), hbx + heroBoxW / 2, curY + 24);
  setFont(ctx, 38, 800);
  ctx.fillText(data.qcScore > 0 ? `${data.qcScore}` : '—', hbx + heroBoxW / 2, curY + 66);
  ctx.textAlign = 'left';

  if (logoImg) {
    drawSmallLogo(ctx, logoImg, nameX, pillY + 38, 16, 76);
  }

  curY = 146;
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CARD_PAD, curY);
  ctx.lineTo(CARD_WIDTH - CARD_PAD, curY);
  ctx.stroke();
  curY += 22;

  // === Empty State ===
  if (!hasAnyData) {
    fillRoundRect(ctx, CARD_PAD, curY + 20, INNER_WIDTH, 280, 22, PALETTE.surface);
    strokeRoundRect(ctx, CARD_PAD, curY + 20, INNER_WIDTH, 280, 22, PALETTE.border, 1.5);
    drawCardIcon(ctx, 'shield_check', CARD_WIDTH / 2 - 28, curY + 78, 56, PALETTE.textLight, 1.8);

    setFont(ctx, 26, 800);
    ctx.fillStyle = PALETTE.text;
    ctx.textAlign = 'center';
    ctx.fillText(L.qcNoDataTitle, CARD_WIDTH / 2, curY + 180);

    setFont(ctx, 17, 500);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(ellipsize(ctx, L.qcNoDataHint, INNER_WIDTH - 120), CARD_WIDTH / 2, curY + 220);
    ctx.textAlign = 'left';

    drawCardFooter(ctx, CARD_WIDTH, logicalH, data.brandName, data.generatedAt, L.secQc, logoImg);
    return { canvas, width: CARD_WIDTH, height: logicalH };
  }

  // === Summary Tiles ===
  if (showSummary) {
    const gap = 14;
    const tileW = (INNER_WIDTH - gap * 3) / 4;
    data.qcSummaryTiles.slice(0, 4).forEach((tile, idx) => {
      drawMetricTile(ctx, CARD_PAD + idx * (tileW + gap), curY, tileW, 102, tile, {
        valueSize: 30,
        emphasized: idx === 0,
      });
    });
    curY += 116;

    // Score distribution stacked bar
    const totalA = Math.max(1, data.qcAnalyzedCalls);
    const barW = INNER_WIDTH - 360;
    drawStackedBar(ctx, CARD_PAD, curY + 4, barW, 12, [
      { percent: (data.qcHighCalls / totalA) * 100, color: '#10b981' },
      { percent: (data.qcMediumCalls / totalA) * 100, color: '#f59e0b' },
      { percent: (data.qcLowCalls / totalA) * 100, color: '#ef4444' },
    ]);

    let lx = CARD_PAD + barW + 20;
    const distLegend = [
      { color: '#10b981', text: `${L.qcHighLabel}: ${data.qcHighCalls}` },
      { color: '#f59e0b', text: `${L.qcMedLabel}: ${data.qcMediumCalls}` },
      { color: '#ef4444', text: `${L.qcLowLabel}: ${data.qcLowCalls}` },
    ];
    distLegend.forEach((item) => {
      ctx.beginPath();
      ctx.arc(lx + 5, curY + 10, 5, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();
      setFont(ctx, 14, 700);
      ctx.fillStyle = PALETTE.textSecondary;
      ctx.fillText(item.text, lx + 14, curY + 15);
      lx += ctx.measureText(item.text).width + 30;
    });
    curY += 36;
  }

  // === Large Crisp Radar Chart ===
  if (showRadar) {
    curY = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      INNER_WIDTH,
      L.secQc,
      'qc',
      'target',
      `${allRules.length} ${data.lang === 'uz' ? 'qoida' : 'прав.'}`
    );

    const boxH = 456;
    fillRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, boxH, 20, PALETTE.surface);
    strokeRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, boxH, 20, PALETTE.border, 1.5);

    // Generous margins around radar (>= 50px outer clearance!)
    drawRadarChart(ctx, {
      axes: allRules.slice(0, 12),
      cx: CARD_WIDTH / 2,
      cy: curY + boxH / 2 - 12,
      radius: 130,
      boxLeft: CARD_PAD + 34,
      boxRight: CARD_WIDTH - CARD_PAD - 34,
      boxTop: curY + 16,
      boxBottom: curY + boxH - 44,
      score: data.qcScore,
      showTeamAvg: data.hasTeamAvg,
      labelFontSize: 16,
      maxLabelWidth: 210,
    });

    // Legend bar
    const ly = curY + boxH - 24;
    const sc = getStatusColors(qStatus);
    const strokeMain = qStatus === 'neutral' ? '#7c3aed' : sc.main;

    ctx.textBaseline = 'middle';
    const leg1 = data.managerName;
    setFont(ctx, 15, 700);
    const leg1W = ctx.measureText(leg1).width;
    const leg2 = data.hasTeamAvg ? L.teamAvgLegend : '';
    const leg2W = leg2 ? ctx.measureText(leg2).width + 58 : 0;
    const totalLegW = 28 + leg1W + (leg2 ? 32 + leg2W : 0);
    let lx = CARD_WIDTH / 2 - totalLegW / 2;

    fillRoundRect(ctx, lx, ly - 7, 16, 14, 4, sc.fill);
    strokeRoundRect(ctx, lx, ly - 7, 16, 14, 4, strokeMain, 2.2);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(ellipsize(ctx, leg1, 300), lx + 24, ly + 0.5);

    if (data.hasTeamAvg) {
      lx += 24 + leg1W + 34;
      ctx.beginPath();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 5]);
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 30, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(leg2, lx + 38, ly + 0.5);
    }
    ctx.textBaseline = 'alphabetic';

    curY += boxH + 28;
  } else if (isFirstPage && sections.qcRules && allRules.length > 0 && allRules.length < 3) {
    fillRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, 48, 12, ACCENTS.qc.soft);
    setFont(ctx, 15, 600);
    ctx.fillStyle = ACCENTS.qc.text;
    ctx.fillText(L.qcMinRulesHint, CARD_PAD + 20, curY + 30);
    curY += 64;
  }

  // === Rules Compliance Bars ===
  if (showRules) {
    curY = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      INNER_WIDTH,
      L.secRules,
      'sales',
      'list_checks',
      `${allRules.length}`
    );

    const rowH = 64;
    pageRules.forEach((rule) => {
      const pc = getScoreColor(rule.percent);
      fillRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, rowH, 14, PALETTE.surface);
      strokeRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, rowH, 14, PALETTE.border, 1.3);

      // Left icon dot
      const icName = rule.percent >= 75 ? 'check_circle' : rule.percent >= 50 ? 'alert_triangle' : 'alert_circle';
      drawCardIcon(ctx, icName, CARD_PAD + 16, curY + 14, 20, pc.main, 2.2);

      // Rule title
      setFont(ctx, 17, 700);
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(ellipsize(ctx, rule.label, INNER_WIDTH - 240), CARD_PAD + 46, curY + 29);

      // Right percent + counts
      setFont(ctx, 19, 800);
      ctx.fillStyle = pc.text;
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(rule.percent)}%`, CARD_PAD + INNER_WIDTH - 18, curY + 29);

      setFont(ctx, 14, 500);
      ctx.fillStyle = PALETTE.textMuted;
      const meta =
        rule.teamAvgPercent != null
          ? `${L.passedOf(rule.passedCount, rule.totalCount)} · ${L.teamShort(Math.round(rule.teamAvgPercent))}`
          : L.passedOf(rule.passedCount, rule.totalCount);
      ctx.fillText(meta, CARD_PAD + INNER_WIDTH - 18, curY + 51);
      ctx.textAlign = 'left';

      // Progress bar with team marker
      drawProgressBar(
        ctx,
        CARD_PAD + 46,
        curY + 42,
        INNER_WIDTH - 280,
        10,
        rule.percent,
        pc.main,
        '#e2e8f0',
        rule.teamAvgPercent
      );

      curY += rowH + 10;
    });

    if (hiddenRulesCount > 0) {
      setFont(ctx, 16, 700);
      ctx.fillStyle = ACCENTS.qc.main;
      ctx.fillText(L.moreCount(hiddenRulesCount), CARD_PAD + 4, curY + 16);
      curY += 28;
    }

    curY += 16;
  }

  // === Top Mistakes ===
  if (showMistakes) {
    curY = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      INNER_WIDTH,
      L.secMistakes,
      'risk',
      'alert_circle',
      `${data.mistakes.length}`
    );

    const maxShow = 6;
    const shown = data.mistakes.slice(0, maxShow);
    const colGap = 14;
    const cardW = (INNER_WIDTH - colGap) / 2;
    const cardH = 62;

    shown.forEach((ms, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = CARD_PAD + col * (cardW + colGap);
      const y = curY + row * (cardH + 12);

      fillRoundRect(ctx, x, y, cardW, cardH, 14, '#fff5f5');
      strokeRoundRect(ctx, x, y, cardW, cardH, 14, '#fecaca', 1.3);
      drawCardIcon(ctx, 'alert_triangle', x + 14, y + 20, 20, '#dc2626', 2.1);

      setFont(ctx, 16, 600);
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(ellipsize(ctx, ms.mistake, cardW - 108), x + 44, y + 36);

      fillRoundRect(ctx, x + cardW - 56, y + 16, 44, 30, 10, '#fee2e2');
      setFont(ctx, 15, 800);
      ctx.fillStyle = '#b91c1c';
      ctx.textAlign = 'center';
      ctx.fillText(`×${ms.count}`, x + cardW - 34, y + 36);
      ctx.textAlign = 'left';
    });

    const rowsCount = Math.ceil(shown.length / 2);
    curY += rowsCount * cardH + Math.max(0, rowsCount - 1) * 12;

    const rem = data.mistakes.length - maxShow;
    if (rem > 0) {
      setFont(ctx, 15, 700);
      ctx.fillStyle = ACCENTS.risk.main;
      ctx.fillText(L.moreCount(rem), CARD_PAD + 4, curY + 20);
    }
  }

  drawCardFooter(ctx, CARD_WIDTH, logicalH, data.brandName, data.generatedAt, L.secQc, logoImg);

  return { canvas, width: CARD_WIDTH, height: logicalH };
}
