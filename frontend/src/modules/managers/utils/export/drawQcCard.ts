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
  drawRadarChart,
  drawSimplePill,
  ellipsize,
  fillRoundRect,
  getScoreColors,
  setFont,
  strokeRoundRect,
  wrapLines,
} from './drawHelpers';
import { getReportLabels } from './reportData';
import { ExportSections, ManagerShiftReportData } from './types';

export const QC_EXTRA_ITEMS_PER_PAGE = 6;

export interface ContinuationItem {
  kind: 'rule' | 'mistake';
  title: string;
  percent?: number;
  teamAvgPercent?: number | null;
  passedCount?: number;
  totalCount?: number;
  count?: number;
}

export function buildQcContinuationItems(
  data: ManagerShiftReportData,
  sections: ExportSections
): ContinuationItem[] {
  const items: ContinuationItem[] = [];

  if (sections.qcRules && data.radarAxes.length > 3) {
    const sortedWeak = [...data.radarAxes].sort((a, b) => a.percent - b.percent);
    sortedWeak.slice(3).forEach((ax) => {
      items.push({
        kind: 'rule',
        title: ax.label,
        percent: ax.percent,
        teamAvgPercent: ax.teamAvgPercent,
        passedCount: ax.passedCount,
        totalCount: ax.totalCount,
      });
    });
  }

  if (sections.qcMistakes && data.mistakes.length > 0) {
    data.mistakes.forEach((ms) => {
      items.push({
        kind: 'mistake',
        title: ms.mistake,
        count: ms.count,
      });
    });
  }

  return items;
}

export function countQcExtraPages(
  data: ManagerShiftReportData,
  sections: ExportSections
): number {
  const items = buildQcContinuationItems(data, sections);
  if (items.length === 0) return 0;
  return Math.ceil(items.length / QC_EXTRA_ITEMS_PER_PAGE);
}

/**
 * Per-Manager Modules / QC Card — strictly 800 × 1000 (4:5).
 * Clean radar (18px labels), top 3 weakest rules, optional compact anomaly strip.
 */
export function renderManagerModulesCard(
  data: ManagerShiftReportData,
  sections: ExportSections,
  options?: { isExplicitQcOnly?: boolean }
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, CARD_HEIGHT, EXPORT_SCALE);
  drawCardBase(ctx);

  const hasQc = data.qcAvailable && data.qcHasData;
  const showAnomalyStrip =
    sections.anomalies &&
    data.anomalyAvailable &&
    (data.anomalyDealsCount > 0 || data.managerFaultCount > 0);
  const isQcOnly = Boolean(options?.isExplicitQcOnly);

  // Header
  let y = 50;
  const scoreBlockW = hasQc ? 110 : 0;
  setFont(ctx, 34, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(
    ellipsize(ctx, data.managerName, INNER_WIDTH - scoreBlockW - 12),
    CARD_PAD,
    y + 26
  );

  // Top-right big 48px QC score
  if (hasQc) {
    const sc = getScoreColors(data.qcScore);
    ctx.textAlign = 'right';
    setFont(ctx, 48, 800);
    ctx.fillStyle = sc.text;
    ctx.fillText(data.qcScore > 0 ? `${data.qcScore}` : '—', CARD_WIDTH - CARD_PAD, y + 36);
    setFont(ctx, 18, 600);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(L.qcScoreLabel, CARD_WIDTH - CARD_PAD, y + 64);
    ctx.textAlign = 'left';
  }

  y += 50;
  const pillLabel = showAnomalyStrip && hasQc ? L.modulesPill : hasQc || isQcOnly ? L.qcPill : L.anomTitle;
  const pillIcon = hasQc || isQcOnly ? 'shieldCheck' : 'alertTriangle';
  const pillIconColor = hasQc || isQcOnly ? '#059669' : '#dc2626';
  drawMiniIcon(ctx, pillIcon, CARD_PAD + 9, y + 18, 18, pillIconColor, 2.2);
  setFont(ctx, 18, 600);
  ctx.fillStyle = PALETTE.textSecondary;
  ctx.textBaseline = 'middle';
  ctx.fillText(pillLabel, CARD_PAD + 26, y + 19);
  const labelW = ctx.measureText(pillLabel).width + 38;

  drawMiniIcon(ctx, 'calendar', CARD_PAD + labelW + 10, y + 18, 16, PALETTE.textMuted, 2);
  setFont(ctx, 18, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(
    ellipsize(ctx, data.periodLabel, INNER_WIDTH - labelW - scoreBlockW - 28),
    CARD_PAD + labelW + 26,
    y + 19
  );
  ctx.textBaseline = 'alphabetic';

  y += 54;

  // === Empty QC notice (only reachable on explicit qc_only preset) ===
  if (!hasQc && !showAnomalyStrip) {
    const boxY = 270;
    const boxH = 340;
    fillRoundRect(ctx, CARD_PAD, boxY, INNER_WIDTH, boxH, 24, PALETTE.surface);
    strokeRoundRect(ctx, CARD_PAD, boxY, INNER_WIDTH, boxH, 24, PALETTE.border, 1.25);

    setFont(ctx, 26, 700);
    ctx.fillStyle = PALETTE.text;
    ctx.textAlign = 'center';
    const titleLines = wrapLines(ctx, L.qcNoDataTitle, INNER_WIDTH - 96, 2);
    titleLines.forEach((line, i) => {
      ctx.fillText(line, CARD_WIDTH / 2, boxY + 132 + i * 36);
    });

    setFont(ctx, 19, 500);
    ctx.fillStyle = PALETTE.textMuted;
    const hintLines = wrapLines(ctx, L.qcNoDataHint, INNER_WIDTH - 96, 2);
    hintLines.forEach((line, i) => {
      ctx.fillText(line, CARD_WIDTH / 2, boxY + 218 + i * 28);
    });
    ctx.textAlign = 'left';

    drawCleanFooter(ctx, data.brandName, data.showFooterDate ? data.generatedAt : null);
    return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
  }

  // === Anomaly-only card (if client has anomalies > 0 without QC) ===
  if (!hasQc && showAnomalyStrip) {
    const tileGap = 18;
    const tw = (INNER_WIDTH - tileGap) / 2;
    drawCleanTile(ctx, CARD_PAD, y + 16, tw, 178, {
      id: 'anom_deals',
      label: L.lblAnomalies,
      value: String(data.anomalyDealsCount),
      status: data.anomalyDealsCount > 0 ? 'risk' : 'good',
    });
    drawCleanTile(ctx, CARD_PAD + tw + tileGap, y + 16, tw, 178, {
      id: 'anom_fault',
      label: L.lblFault,
      value: String(data.managerFaultCount),
      status: data.managerFaultCount > 0 ? 'risk' : 'good',
    });
    drawCleanTile(ctx, CARD_PAD, y + 214, tw, 178, {
      id: 'anom_stale',
      label: L.lblStale,
      value: String(data.staleLeads),
      status: data.staleLeads > 0 ? 'warn' : 'good',
    });
    drawCleanTile(ctx, CARD_PAD + tw + tileGap, y + 214, tw, 178, {
      id: 'anom_skips',
      label: L.lblSkips,
      value: String(data.stageSkipsCount),
      status: data.stageSkipsCount > 0 ? 'warn' : 'good',
    });

    drawCleanFooter(ctx, data.brandName, data.showFooterDate ? data.generatedAt : null);
    return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
  }

  // === QC Radar Chart ===
  const hasRadar = sections.qcRules && data.radarAxes.length >= 3;
  const anomalyStripH = showAnomalyStrip ? 104 : 0;

  if (hasRadar) {
    const radarBoxH = showAnomalyStrip ? 378 : 426;
    fillRoundRect(ctx, CARD_PAD, y, INNER_WIDTH, radarBoxH, 22, PALETTE.surface);
    strokeRoundRect(ctx, CARD_PAD, y, INNER_WIDTH, radarBoxH, 22, PALETTE.border, 1.25);

    const legendSpace = 38;
    drawRadarChart(ctx, {
      axes: data.radarAxes.slice(0, 8),
      cx: CARD_WIDTH / 2,
      cy: y + (radarBoxH - legendSpace) / 2 + 4,
      radius: showAnomalyStrip ? 96 : 112,
      boxLeft: CARD_PAD + 14,
      boxRight: CARD_WIDTH - CARD_PAD - 14,
      boxTop: y + 10,
      boxBottom: y + radarBoxH - legendSpace,
      score: data.qcScore,
      showTeamAvg: data.hasTeamAvg,
      maxLabelWidth: 196,
    });

    // Clean legend (18px)
    const ly = y + radarBoxH - 22;
    const sc = getScoreColors(data.qcScore);
    ctx.textBaseline = 'middle';
    setFont(ctx, 18, 600);
    const legText = data.hasTeamAvg ? L.managerLegend : data.managerName;
    const legW1 = ctx.measureText(legText).width + 26;
    const legW2 = data.hasTeamAvg ? ctx.measureText(L.teamAvgLegend).width + 44 : 0;
    const totalLegW = legW1 + (data.hasTeamAvg ? 28 + legW2 : 0);
    let lx = CARD_WIDTH / 2 - totalLegW / 2;

    fillRoundRect(ctx, lx, ly - 7, 14, 14, 4, sc.dot);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(legText, lx + 22, ly + 1);

    if (data.hasTeamAvg) {
      lx += legW1 + 28;
      ctx.beginPath();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 5]);
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 26, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(L.teamAvgLegend, lx + 34, ly + 1);
    }
    ctx.textBaseline = 'alphabetic';

    y += radarBoxH + 28;
  } else if (sections.qcRules && data.radarAxes.length > 0 && data.radarAxes.length < 3) {
    fillRoundRect(ctx, CARD_PAD, y, INNER_WIDTH, 60, 16, PALETTE.surface);
    setFont(ctx, 18, 600);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(ellipsize(ctx, L.qcMinRulesHint, INNER_WIDTH - 40), CARD_PAD + 20, y + 36);
    y += 80;
  } else {
    // No radar (qcRules off): show big audited/low summary tiles
    const gap = 16;
    const tw = (INNER_WIDTH - gap) / 2;
    drawCleanTile(ctx, CARD_PAD, y, tw, 148, {
      id: 'qc_audited',
      label: L.kpiAudited,
      value: String(data.qcAnalyzedCalls),
      status: 'neutral',
    });
    drawCleanTile(ctx, CARD_PAD + tw + gap, y, tw, 148, {
      id: 'qc_low',
      label: L.kpiLowCalls,
      value: String(data.qcLowCalls),
      status: data.qcLowCalls > 0 ? 'risk' : 'good',
    });
    y += 180;
  }

  // === Top 3 Weakest Rules (or top mistakes if no rules) ===
  const sortedWeak = [...data.radarAxes].sort((a, b) => a.percent - b.percent);
  const rulesMaxY = CARD_HEIGHT - 84 - anomalyStripH;

  if (sections.qcRules && sortedWeak.length > 0) {
    setFont(ctx, 18, 600);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(L.qcWeakRulesTitle, CARD_PAD, y);

    const hiddenCount = Math.max(0, sortedWeak.length - 3);
    if (hiddenCount > 0) {
      ctx.textAlign = 'right';
      ctx.fillText(L.moreCount(hiddenCount), CARD_WIDTH - CARD_PAD, y);
      ctx.textAlign = 'left';
    }

    y += 28;
    const shown = sortedWeak.slice(0, 3);
    const step = Math.min(62, Math.floor((rulesMaxY - y) / Math.max(1, shown.length)));

    shown.forEach((ax) => {
      const pc = getScoreColors(ax.percent);
      setFont(ctx, 20, 600);
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(ellipsize(ctx, ax.label, INNER_WIDTH - 96), CARD_PAD, y + 4);

      setFont(ctx, 20, 800);
      ctx.fillStyle = pc.text;
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(ax.percent)}%`, CARD_WIDTH - CARD_PAD, y + 4);
      ctx.textAlign = 'left';

      drawProgressBar(ctx, CARD_PAD, y + 18, INNER_WIDTH, 12, ax.percent, pc.dot, '#f1f5f9', ax.teamAvgPercent);
      y += Math.max(52, step);
    });
  } else if (sections.qcMistakes && data.mistakes.length > 0) {
    setFont(ctx, 18, 600);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(L.qcMistakesTitle, CARD_PAD, y);
    const hiddenCount = Math.max(0, data.mistakes.length - 3);
    if (hiddenCount > 0) {
      ctx.textAlign = 'right';
      ctx.fillText(L.moreCount(hiddenCount), CARD_WIDTH - CARD_PAD, y);
      ctx.textAlign = 'left';
    }
    y += 28;
    data.mistakes.slice(0, 3).forEach((ms) => {
      setFont(ctx, 20, 600);
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(ellipsize(ctx, ms.mistake, INNER_WIDTH - 90), CARD_PAD, y + 8);
      setFont(ctx, 20, 800);
      ctx.fillStyle = PALETTE.risk;
      ctx.textAlign = 'right';
      ctx.fillText(`×${ms.count}`, CARD_WIDTH - CARD_PAD, y + 8);
      ctx.textAlign = 'left';
      y += 48;
    });
  }

  // === Compact Anomaly Footer Strip (ONLY if anomalies enabled & > 0) ===
  if (showAnomalyStrip) {
    const stripY = CARD_HEIGHT - 168;
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(CARD_PAD, stripY);
    ctx.lineTo(CARD_WIDTH - CARD_PAD, stripY);
    ctx.stroke();

    const stripItems = [
      { label: L.lblAnomalies, value: data.anomalyDealsCount, color: data.anomalyDealsCount > 0 ? PALETTE.risk : PALETTE.text },
      { label: L.lblFault, value: data.managerFaultCount, color: data.managerFaultCount > 0 ? PALETTE.risk : PALETTE.text },
      { label: L.lblStale, value: data.staleLeads, color: data.staleLeads > 0 ? PALETTE.warn : PALETTE.textMuted },
    ];
    const colW = INNER_WIDTH / 3;
    stripItems.forEach((it, idx) => {
      const cx = CARD_PAD + idx * colW;
      setFont(ctx, 28, 800);
      ctx.fillStyle = it.color;
      ctx.fillText(String(it.value), cx, stripY + 42);
      setFont(ctx, 18, 600);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(it.label, cx, stripY + 70);
    });
  }

  drawCleanFooter(ctx, data.brandName, data.showFooterDate ? data.generatedAt : null);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}

/**
 * Continuation page for full_report mode — max 6 crisp 19–20px items per 800 × 1000 card.
 */
export function renderQcContinuationPage(
  data: ManagerShiftReportData,
  items: ContinuationItem[],
  pageIndex: number,
  totalExtraPages: number
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const slice = items.slice(
    pageIndex * QC_EXTRA_ITEMS_PER_PAGE,
    (pageIndex + 1) * QC_EXTRA_ITEMS_PER_PAGE
  );

  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, CARD_HEIGHT, EXPORT_SCALE);
  drawCardBase(ctx);

  let y = 52;
  const pageText = L.pageOf(pageIndex + 2, totalExtraPages + 1);
  setFont(ctx, 18, 600);
  const pw = Math.ceil(ctx.measureText(pageText).width + 28);

  setFont(ctx, 34, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(ellipsize(ctx, data.managerName, INNER_WIDTH - pw - 16), CARD_PAD, y + 26);
  drawSimplePill(ctx, CARD_WIDTH - CARD_PAD - pw, y - 2, pageText);

  y += 58;
  const hasRules = slice.some((x) => x.kind === 'rule');
  const hasMistakes = slice.some((x) => x.kind === 'mistake');
  const subLabel =
    hasRules && hasMistakes
      ? `${L.qcRulesTitle} · ${L.qcMistakesTitle}`
      : hasMistakes
      ? L.qcMistakesTitle
      : L.qcRulesTitle;
  setFont(ctx, 20, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(subLabel, CARD_PAD, y);

  y += 38;
  const rowH = 112;

  slice.forEach((item, idx) => {
    const ry = y + idx * rowH;

    if (item.kind === 'rule') {
      const pct = item.percent ?? 0;
      const pc = getScoreColors(pct);

      setFont(ctx, 20, 700);
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(ellipsize(ctx, item.title, INNER_WIDTH - 104), CARD_PAD, ry + 24);

      setFont(ctx, 22, 800);
      ctx.fillStyle = pc.text;
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(pct)}%`, CARD_WIDTH - CARD_PAD, ry + 25);
      ctx.textAlign = 'left';

      drawProgressBar(ctx, CARD_PAD, ry + 42, INNER_WIDTH, 14, pct, pc.dot, '#f1f5f9', item.teamAvgPercent);

      setFont(ctx, 18, 500);
      ctx.fillStyle = PALETTE.textMuted;
      const meta =
        item.teamAvgPercent != null
          ? `${L.passedOf(item.passedCount ?? 0, item.totalCount ?? 0)} · ${L.teamShort(Math.round(item.teamAvgPercent))}`
          : L.passedOf(item.passedCount ?? 0, item.totalCount ?? 0);
      ctx.fillText(meta, CARD_PAD, ry + 82);
    } else {
      fillRoundRect(ctx, CARD_PAD, ry + 6, INNER_WIDTH, 86, 16, PALETTE.surface);
      strokeRoundRect(ctx, CARD_PAD, ry + 6, INNER_WIDTH, 86, 16, PALETTE.border, 1.25);

      const lines = wrapLines(ctx, item.title, INNER_WIDTH - 130, 2);
      setFont(ctx, 20, 600);
      ctx.fillStyle = PALETTE.text;
      const startY = lines.length > 1 ? ry + 40 : ry + 56;
      lines.forEach((line, li) => {
        ctx.fillText(line, CARD_PAD + 24, startY + li * 26);
      });

      setFont(ctx, 22, 800);
      ctx.fillStyle = PALETTE.risk;
      ctx.textAlign = 'right';
      ctx.fillText(`×${item.count ?? 0}`, CARD_WIDTH - CARD_PAD - 24, ry + 56);
      ctx.textAlign = 'left';
    }

    if (idx < slice.length - 1 && item.kind === 'rule') {
      ctx.strokeStyle = PALETTE.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(CARD_PAD, ry + rowH - 8);
      ctx.lineTo(CARD_WIDTH - CARD_PAD, ry + rowH - 8);
      ctx.stroke();
    }
  });

  drawCleanFooter(ctx, data.brandName, data.showFooterDate ? data.generatedAt : null);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}
