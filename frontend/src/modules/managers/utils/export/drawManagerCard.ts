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
  drawStatusPill,
  ellipsize,
  fillRoundRect,
  getScoreColor,
  getStatusColors,
  setFont,
  strokeRoundRect,
  wrapLines,
} from './drawHelpers';
import { getReportLabels } from './reportData';
import { ExportSections, ManagerShiftReportData } from './types';

function measureManagerCardHeight(
  data: ManagerShiftReportData,
  sections: ExportSections
): {
  totalH: number;
  showSales: boolean;
  showCalls: boolean;
  showTasks: boolean;
  showQc: boolean;
  showRisks: boolean;
  showLoss: boolean;
  salesH: number;
  activityH: number;
  qcH: number;
  bottomH: number;
} {
  const showSales = sections.sales;
  const showCalls = sections.calls;
  const showTasks = sections.tasks;
  const showQc =
    data.qcAvailable &&
    data.qcHasData &&
    (sections.qcSummary || sections.qcRules || sections.qcMistakes);
  const showRisks = sections.anomalies;
  const showLoss = sections.lossReasons;

  const salesH = showSales ? 50 + 28 + 206 : 0; // header + stacked bar + 3x2 tiles

  let activityH = 0;
  if (showCalls && showTasks) {
    activityH = 50 + 204; // side-by-side 2x2 grids!
  } else if (showCalls || showTasks) {
    activityH = 50 + 102; // full-width 4-tile row
  }

  let qcH = 0;
  if (showQc) {
    const hasRadar = sections.qcRules && data.radarAxes.length >= 3;
    qcH = hasRadar ? 50 + 276 : 50 + 224;
  }

  let bottomH = 0;
  if (showRisks && showLoss) {
    const riskRows = Math.ceil(data.riskTiles.length / 2);
    const leftH = riskRows * 84 + Math.max(0, riskRows - 1) * 10;
    const shownReasons = Math.min(data.lossReasons.length, 3);
    const rightH = Math.max(150, shownReasons * 56 + (data.lossReasons.length > 3 ? 28 : 0));
    bottomH = 50 + Math.max(leftH, rightH);
  } else if (showRisks) {
    const cols = Math.min(3, Math.max(1, data.riskTiles.length));
    const rows = Math.ceil(data.riskTiles.length / cols);
    bottomH = 50 + rows * 94 + Math.max(0, rows - 1) * 12;
  } else if (showLoss) {
    const shown = Math.min(data.lossReasons.length, 4);
    bottomH = 50 + Math.max(70, shown * 56 + (data.lossReasons.length > 4 ? 30 : 0));
  }

  const sectionsList = [salesH, activityH, qcH, bottomH].filter((h) => h > 0);
  const gap = 26;
  const headerH = 152;
  const footerH = 74;
  const bodyH =
    sectionsList.reduce((acc, h) => acc + h, 0) +
    Math.max(0, sectionsList.length - 1) * gap;

  // Keep full cards crisp around 1350px (4:5 portrait) and fewer-section cards naturally tight
  const totalH = Math.max(sectionsList.length >= 3 ? 1280 : 640, headerH + bodyH + 26 + footerH);

  return {
    totalH,
    showSales,
    showCalls,
    showTasks,
    showQc,
    showRisks,
    showLoss,
    salesH,
    activityH,
    qcH,
    bottomH,
  };
}

export function renderManagerCard(
  data: ManagerShiftReportData,
  sections: ExportSections,
  logoImg: HTMLImageElement | null,
  options?: { isExpandedMode?: boolean }
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const layout = measureManagerCardHeight(data, sections);
  const { totalH } = layout;

  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, totalH, EXPORT_SCALE);

  const headerGrad: [string, string] =
    data.overallStatus === 'risk'
      ? ['#dc2626', '#f59e0b']
      : data.overallStatus === 'good'
      ? ['#4f46e5', '#059669']
      : ['#4f46e5', '#0284c7'];

  drawCardChrome(ctx, CARD_WIDTH, totalH, headerGrad);

  // === Header ===
  let curY = 34;
  const avatarR = 38;
  const avatarAccent =
    data.overallStatus === 'risk'
      ? 'risk'
      : data.overallStatus === 'good'
      ? 'good'
      : 'sales';
  drawAvatarCircle(ctx, CARD_PAD + avatarR, curY + avatarR, avatarR, data.initials, avatarAccent);

  const nameX = CARD_PAD + avatarR * 2 + 22;
  const heroBoxW = 166;
  const maxNameW = INNER_WIDTH - (avatarR * 2 + 22) - heroBoxW - 24;

  // Name (38px bold!)
  setFont(ctx, 38, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(ellipsize(ctx, data.managerName, maxNameW), nameX, curY + 38);

  // Pills row under name
  let pillX = nameX;
  const pillY = curY + 50;
  pillX += drawStatusPill(ctx, pillX, pillY, data.statusLabel, data.overallStatus, 15) + 10;
  drawInfoPill(ctx, pillX, pillY, data.periodLabel, 'calendar', PALETTE.surfaceAlt, PALETTE.textSecondary, 15);

  // Small brand note under pills
  if (logoImg) {
    drawSmallLogo(ctx, logoImg, nameX, pillY + 38, 18, 80);
  }

  // Hero Badge top-right (QC Score or Conversion — super legible!)
  const hbx = CARD_WIDTH - CARD_PAD - heroBoxW;
  const hby = curY - 2;
  const hbh = 90;
  const hColors = getStatusColors(data.heroBadgeStatus);
  fillRoundRect(ctx, hbx, hby, heroBoxW, hbh, 20, hColors.soft);
  strokeRoundRect(ctx, hbx, hby, heroBoxW, hbh, 20, hColors.border, 2);

  setFont(ctx, 14, 700);
  ctx.fillStyle = hColors.text;
  ctx.textAlign = 'center';
  ctx.fillText(data.heroBadgeLabel.toUpperCase(), hbx + heroBoxW / 2, hby + 26);

  setFont(ctx, 40, 800);
  ctx.fillStyle = hColors.text;
  ctx.fillText(data.heroBadgeValue, hbx + heroBoxW / 2, hby + 68);
  ctx.textAlign = 'left';

  curY = 148;

  // Soft header separator
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CARD_PAD, curY);
  ctx.lineTo(CARD_WIDTH - CARD_PAD, curY);
  ctx.stroke();
  curY += 22;

  const sectionGap = 26;

  // === 1. Sales & Funnel ===
  if (layout.showSales) {
    curY = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      INNER_WIDTH,
      L.secSales,
      'sales',
      'trending_up',
      data.revenueShareText
    );

    // Compact stacked deals distribution bar + clean inline legend
    const barW = INNER_WIDTH - 430;
    drawStackedBar(
      ctx,
      CARD_PAD,
      curY + 4,
      barW,
      12,
      data.dealSegments.map((s) => ({ percent: s.percent, color: s.color }))
    );

    let legX = CARD_PAD + barW + 20;
    data.dealSegments.forEach((seg) => {
      ctx.beginPath();
      ctx.arc(legX + 5, curY + 10, 5, 0, Math.PI * 2);
      ctx.fillStyle = seg.color;
      ctx.fill();
      setFont(ctx, 14, 600);
      ctx.fillStyle = PALETTE.textSecondary;
      const txt = `${seg.label} ${seg.percent}%`;
      ctx.fillText(txt, legX + 15, curY + 15);
      legX += ctx.measureText(txt).width + 30;
    });
    curY += 28;

    // 3x2 clean single-value tiles
    const tGap = 14;
    const cols = 3;
    const tileW = (INNER_WIDTH - tGap * (cols - 1)) / cols;
    const tileH = 98;
    data.salesTiles.slice(0, 6).forEach((tile, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      drawMetricTile(
        ctx,
        CARD_PAD + col * (tileW + tGap),
        curY + row * (tileH + 10),
        tileW,
        tileH,
        tile,
        { valueSize: 29, emphasized: idx === 0 }
      );
    });
    curY += tileH * 2 + 10 + sectionGap;
  }

  // === 2. Activity & Discipline (Calls + Tasks side-by-side when both enabled!) ===
  if (layout.showCalls && layout.showTasks) {
    const colGap = 24;
    const halfW = (INNER_WIDTH - colGap) / 2;

    // Left: Calls
    let leftY = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      halfW,
      L.secCalls,
      'calls',
      'phone_call',
      `${data.answerRate}%`
    );
    const tGap = 12;
    const tileW = (halfW - tGap) / 2;
    const tileH = 96;
    data.callTiles.slice(0, 4).forEach((tile, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      drawMetricTile(
        ctx,
        CARD_PAD + col * (tileW + tGap),
        leftY + row * (tileH + 12),
        tileW,
        tileH,
        tile,
        { valueSize: 28 }
      );
    });

    // Right: Tasks
    const rightX = CARD_PAD + halfW + colGap;
    drawSectionHeader(
      ctx,
      rightX,
      curY,
      halfW,
      L.secTasks,
      'tasks',
      'check_square',
      L.normSub(data.healthyPct)
    );
    data.taskTiles.slice(0, 4).forEach((tile, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      drawMetricTile(
        ctx,
        rightX + col * (tileW + tGap),
        leftY + row * (tileH + 12),
        tileW,
        tileH,
        tile,
        { valueSize: 28 }
      );
    });

    curY = leftY + tileH * 2 + 12 + sectionGap;
  } else if (layout.showCalls || layout.showTasks) {
    const isCalls = layout.showCalls;
    curY = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      INNER_WIDTH,
      isCalls ? L.secCalls : L.secTasks,
      isCalls ? 'calls' : 'tasks',
      isCalls ? 'phone_call' : 'check_square',
      isCalls ? L.answerRateSub(data.answerRate) : L.normSub(data.healthyPct)
    );
    const tiles = (isCalls ? data.callTiles : data.taskTiles).slice(0, 4);
    const tGap = 14;
    const tileW = (INNER_WIDTH - tGap * 3) / 4;
    tiles.forEach((tile, idx) => {
      drawMetricTile(ctx, CARD_PAD + idx * (tileW + tGap), curY, tileW, 102, tile, {
        valueSize: 28,
      });
    });
    curY += 102 + sectionGap;
  }

  // === 3. Quality Control (compact band on manager card) ===
  if (layout.showQc) {
    const badge = data.qcScore > 0 ? `${data.qcScore} / 100` : undefined;
    curY = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      INNER_WIDTH,
      L.secQc,
      'qc',
      'shield_check',
      badge
    );

    const hasRadar = sections.qcRules && data.radarAxes.length >= 3;
    const boxH = hasRadar ? 276 : 224;
    fillRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, boxH, 18, PALETTE.surface);
    strokeRoundRect(ctx, CARD_PAD, curY, INNER_WIDTH, boxH, 18, PALETTE.border, 1.5);

    if (hasRadar) {
      // Left: compact crisp radar chart (generous box padding so labels never clip!)
      const radarBoxW = 430;
      drawRadarChart(ctx, {
        axes: data.radarAxes.slice(0, 8),
        cx: CARD_PAD + radarBoxW / 2,
        cy: curY + boxH / 2 - 4,
        radius: 74,
        boxLeft: CARD_PAD + 6,
        boxRight: CARD_PAD + radarBoxW - 6,
        boxTop: curY + 8,
        boxBottom: curY + boxH - 28,
        score: data.qcScore,
        showTeamAvg: data.hasTeamAvg,
        labelFontSize: 13.5,
        maxLabelWidth: 118,
      });

      // Tiny clean legend at bottom of radar box
      const ly = curY + boxH - 18;
      setFont(ctx, 13.5, 600);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.textAlign = 'center';
      ctx.fillText(
        data.hasTeamAvg ? `● ${L.managerLegend}   --- ${L.teamAvgLegend}` : `● ${L.managerLegend}`,
        CARD_PAD + radarBoxW / 2,
        ly
      );
      ctx.textAlign = 'left';

      // Vertical divider
      ctx.strokeStyle = PALETTE.border;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(CARD_PAD + radarBoxW + 8, curY + 20);
      ctx.lineTo(CARD_PAD + radarBoxW + 8, curY + boxH - 20);
      ctx.stroke();

      // Right: key stats + top 3 weak rules OR top 3 mistakes
      const rx = CARD_PAD + radarBoxW + 28;
      const rw = INNER_WIDTH - radarBoxW - 48;
      let ry = curY + 22;

      if (sections.qcSummary) {
        setFont(ctx, 15, 600);
        ctx.fillStyle = PALETTE.textMuted;
        ctx.fillText(
          `${L.tileQcCompliance}: ${data.qcCompliancePercent}%  ·  ${L.tileQcAnalyzed}: ${data.qcAnalyzedCalls}  ·  ${L.qcLowLabel}: ${data.qcLowCalls}`,
          rx,
          ry + 12
        );
        // Score distribution stacked bar
        const totalA = Math.max(1, data.qcAnalyzedCalls);
        drawStackedBar(ctx, rx, ry + 24, rw, 9, [
          { percent: (data.qcHighCalls / totalA) * 100, color: '#10b981' },
          { percent: (data.qcMediumCalls / totalA) * 100, color: '#f59e0b' },
          { percent: (data.qcLowCalls / totalA) * 100, color: '#ef4444' },
        ]);
        ry += 50;
      }

      // Prefer weakest rules or mistakes
      if (sections.qcMistakes && data.mistakes.length > 0) {
        setFont(ctx, 15, 700);
        ctx.fillStyle = ACCENTS.qc.text;
        ctx.fillText(L.secMistakes, rx, ry + 14);
        ry += 28;

        const maxShow = 3;
        data.mistakes.slice(0, maxShow).forEach((ms) => {
          const itemH = 44;
          fillRoundRect(ctx, rx, ry, rw, itemH, 10, '#ffffff');
          strokeRoundRect(ctx, rx, ry, rw, itemH, 10, PALETTE.border, 1.2);
          drawCardIcon(ctx, 'alert_circle', rx + 12, ry + 12, 18, '#dc2626', 2);

          setFont(ctx, 15, 600);
          ctx.fillStyle = PALETTE.textSecondary;
          ctx.fillText(ellipsize(ctx, ms.mistake, rw - 92), rx + 38, ry + 27);

          const cntText = `×${ms.count}`;
          fillRoundRect(ctx, rx + rw - 52, ry + 10, 42, 24, 8, '#fef2f2');
          setFont(ctx, 14, 800);
          ctx.fillStyle = '#b91c1c';
          ctx.textAlign = 'center';
          ctx.fillText(cntText, rx + rw - 31, ry + 27);
          ctx.textAlign = 'left';

          ry += itemH + 8;
        });

        const rem = data.mistakes.length - maxShow;
        if (rem > 0 && !options?.isExpandedMode) {
          setFont(ctx, 14, 700);
          ctx.fillStyle = ACCENTS.qc.main;
          ctx.fillText(L.moreCount(rem), rx, ry + 16);
        }
      } else if (sections.qcRules && data.radarAxes.length > 0) {
        const sortedWeak = [...data.radarAxes].sort((a, b) => a.percent - b.percent);
        setFont(ctx, 15, 700);
        ctx.fillStyle = ACCENTS.qc.text;
        ctx.fillText(L.secRules, rx, ry + 14);
        ry += 28;

        const maxShow = 3;
        sortedWeak.slice(0, maxShow).forEach((ax) => {
          const pc = getScoreColor(ax.percent);
          setFont(ctx, 15, 600);
          ctx.fillStyle = PALETTE.textSecondary;
          ctx.fillText(ellipsize(ctx, ax.label, rw - 64), rx, ry + 16);
          setFont(ctx, 15, 800);
          ctx.fillStyle = pc.text;
          ctx.textAlign = 'right';
          ctx.fillText(`${Math.round(ax.percent)}%`, rx + rw, ry + 16);
          ctx.textAlign = 'left';
          drawProgressBar(ctx, rx, ry + 24, rw, 8, ax.percent, pc.main, '#e2e8f0', ax.teamAvgPercent);
          ry += 46;
        });

        const rem = sortedWeak.length - maxShow;
        if (rem > 0) {
          setFont(ctx, 14, 700);
          ctx.fillStyle = ACCENTS.qc.main;
          ctx.fillText(L.moreCount(rem), rx, ry + 12);
        }
      }
    } else {
      // No radar (<3 rules or qcRules disabled): clean horizontal summary + weak rules/mistakes
      let qx = CARD_PAD + 22;
      const qw = INNER_WIDTH - 44;
      let qy = curY + 20;

      if (sections.qcSummary) {
        const tGap = 12;
        const tw = (qw - tGap * 3) / 4;
        data.qcSummaryTiles.forEach((tile, idx) => {
          drawMetricTile(ctx, qx + idx * (tw + tGap), qy, tw, 92, tile, { valueSize: 26 });
        });
        qy += 108;
      }

      if (sections.qcRules && data.radarAxes.length > 0) {
        data.radarAxes.slice(0, 2).forEach((ax) => {
          const pc = getScoreColor(ax.percent);
          setFont(ctx, 16, 600);
          ctx.fillStyle = PALETTE.textSecondary;
          ctx.fillText(ellipsize(ctx, ax.label, qw - 80), qx, qy + 16);
          setFont(ctx, 16, 800);
          ctx.fillStyle = pc.text;
          ctx.textAlign = 'right';
          ctx.fillText(`${Math.round(ax.percent)}%`, qx + qw, qy + 16);
          ctx.textAlign = 'left';
          drawProgressBar(ctx, qx, qy + 24, qw, 9, ax.percent, pc.main, '#e2e8f0');
          qy += 42;
        });
      } else if (sections.qcMistakes && data.mistakes.length > 0) {
        data.mistakes.slice(0, 2).forEach((ms) => {
          setFont(ctx, 16, 600);
          ctx.fillStyle = PALETTE.textSecondary;
          ctx.fillText(`• ${ellipsize(ctx, ms.mistake, qw - 70)}`, qx, qy + 18);
          setFont(ctx, 15, 800);
          ctx.fillStyle = '#b91c1c';
          ctx.textAlign = 'right';
          ctx.fillText(`×${ms.count}`, qx + qw, qy + 18);
          ctx.textAlign = 'left';
          qy += 32;
        });
      }
    }

    curY += boxH + sectionGap;
  }

  // === 4. Risks & Loss Reasons ===
  if (layout.showRisks && layout.showLoss) {
    const colGap = 24;
    const leftW = 480;
    const rightW = INNER_WIDTH - leftW - colGap;
    const rightX = CARD_PAD + leftW + colGap;

    // Left: Risks / Anomalies tiles (2-col compact)
    const rStart = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      leftW,
      L.secRisks,
      'risk',
      'alert_triangle'
    );
    const rGap = 10;
    const rTileW = (leftW - rGap) / 2;
    const rTileH = 84;
    data.riskTiles.slice(0, 6).forEach((tile, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      drawMetricTile(
        ctx,
        CARD_PAD + col * (rTileW + rGap),
        rStart + row * (rTileH + 10),
        rTileW,
        rTileH,
        tile,
        { valueSize: 25 }
      );
    });

    // Right: Loss reasons bars
    drawSectionHeader(
      ctx,
      rightX,
      curY,
      rightW,
      L.secLossReasons,
      'warn',
      'x_circle'
    );

    if (data.lossReasons.length === 0) {
      fillRoundRect(ctx, rightX, rStart, rightW, 110, 16, PALETTE.surface);
      strokeRoundRect(ctx, rightX, rStart, rightW, 110, 16, PALETTE.border, 1.4);
      drawCardIcon(ctx, 'check_circle', rightX + rightW / 2 - 14, rStart + 24, 28, '#10b981', 2.2);
      setFont(ctx, 16, 600);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.textAlign = 'center';
      ctx.fillText(L.noLossReasons, rightX + rightW / 2, rStart + 76);
      ctx.textAlign = 'left';
    } else {
      const maxShown = 3;
      const shown = data.lossReasons.slice(0, maxShown);
      const maxCount = Math.max(1, ...data.lossReasons.map((r) => r.count));
      let ly = rStart;

      shown.forEach((lr) => {
        const lines = wrapLines(ctx, lr.reason, rightW - 110, 1);
        setFont(ctx, 16, 700);
        ctx.fillStyle = PALETTE.text;
        ctx.fillText(lines[0], rightX, ly + 18);

        setFont(ctx, 15, 700);
        ctx.fillStyle = ACCENTS.risk.text;
        ctx.textAlign = 'right';
        ctx.fillText(`${lr.count} ${L.unitPcs}`, rightX + rightW, ly + 18);
        ctx.textAlign = 'left';

        const pct = Math.max(4, Math.round((lr.count / maxCount) * 100));
        drawProgressBar(ctx, rightX, ly + 26, rightW, 10, pct, '#f43f5e', '#fee2e2');

        setFont(ctx, 14, 500);
        ctx.fillStyle = PALETTE.textMuted;
        ctx.fillText(`${lr.valueText} · ${lr.sharePercent}%`, rightX, ly + 52);
        ly += 62;
      });

      const rem = data.lossReasons.length - maxShown;
      if (rem > 0) {
        setFont(ctx, 15, 700);
        ctx.fillStyle = ACCENTS.warn.text;
        ctx.fillText(L.moreCount(rem), rightX, ly + 14);
      }
    }
  } else if (layout.showRisks) {
    const rStart = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      INNER_WIDTH,
      L.secRisks,
      'risk',
      'alert_triangle'
    );
    const cols = Math.min(3, Math.max(1, data.riskTiles.length));
    const tGap = 14;
    const tw = (INNER_WIDTH - tGap * (cols - 1)) / cols;
    data.riskTiles.forEach((tile, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      drawMetricTile(ctx, CARD_PAD + col * (tw + tGap), rStart + row * 106, tw, 94, tile, {
        valueSize: 27,
      });
    });
  } else if (layout.showLoss) {
    const rStart = drawSectionHeader(
      ctx,
      CARD_PAD,
      curY,
      INNER_WIDTH,
      L.secLossReasons,
      'warn',
      'x_circle'
    );
    if (data.lossReasons.length === 0) {
      setFont(ctx, 17, 600);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(L.noLossReasons, CARD_PAD, rStart + 28);
    } else {
      const maxShown = 4;
      const shown = data.lossReasons.slice(0, maxShown);
      const maxCount = Math.max(1, ...data.lossReasons.map((r) => r.count));
      let ly = rStart;
      shown.forEach((lr) => {
        setFont(ctx, 17, 700);
        ctx.fillStyle = PALETTE.text;
        ctx.fillText(ellipsize(ctx, lr.reason, INNER_WIDTH - 220), CARD_PAD, ly + 20);
        setFont(ctx, 16, 700);
        ctx.fillStyle = ACCENTS.risk.text;
        ctx.textAlign = 'right';
        ctx.fillText(`${lr.count} ${L.unitPcs} · ${lr.valueText}`, CARD_PAD + INNER_WIDTH, ly + 20);
        ctx.textAlign = 'left';
        drawProgressBar(ctx, CARD_PAD, ly + 29, INNER_WIDTH, 11, (lr.count / maxCount) * 100, '#f43f5e', '#fee2e2');
        ly += 56;
      });
      const rem = data.lossReasons.length - maxShown;
      if (rem > 0) {
        setFont(ctx, 15, 700);
        ctx.fillStyle = ACCENTS.warn.text;
        ctx.fillText(L.moreCount(rem), CARD_PAD, ly + 16);
      }
    }
  }

  drawCardFooter(
    ctx,
    CARD_WIDTH,
    totalH,
    data.brandName,
    data.generatedAt,
    L.shiftSummary,
    logoImg
  );

  return { canvas, width: CARD_WIDTH, height: totalH };
}
