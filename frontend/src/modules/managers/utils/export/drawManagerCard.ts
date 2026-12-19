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
  drawStatusPill,
  ellipsize,
  setFont,
} from './drawHelpers';
import { getReportLabels } from './reportData';
import { ExportSections, ManagerShiftReportData, MetricTileData } from './types';

/**
 * Per-Manager Pure CRM Card — strictly 800 × 1000 (4:5).
 * Zero QC, zero anomalies, zero icons, zero Marketing Markazi logo clutter.
 */
export function renderManagerCrmCard(
  data: ManagerShiftReportData,
  sections: ExportSections
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, CARD_HEIGHT, EXPORT_SCALE);
  drawCardBase(ctx);

  // Header
  let y = 56;
  setFont(ctx, 18, 700);
  const pillEstW = Math.ceil(ctx.measureText(data.statusLabel).width + 48);

  setFont(ctx, 40, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(
    ellipsize(ctx, data.managerName, INNER_WIDTH - pillEstW - 20),
    CARD_PAD,
    y + 30
  );

  // Single clean status pill aligned right
  drawStatusPill(ctx, CARD_WIDTH - CARD_PAD - pillEstW, y - 2, data.statusLabel, data.overallStatus);

  y += 64;
  setFont(ctx, 20, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, data.periodLabel, INNER_WIDTH), CARD_PAD, y);

  // Collect enabled pure CRM tiles
  const tiles: MetricTileData[] = [];
  if (sections.sales) {
    tiles.push(
      data.crmTiles.revenue,
      data.crmTiles.won,
      data.crmTiles.open,
      data.crmTiles.lost
    );
  }
  if (sections.calls) {
    tiles.push(data.crmTiles.calls);
  }
  if (sections.tasks) {
    tiles.push(data.crmTiles.tasks);
  }

  const showLoss = sections.lossReasons && data.lossReasons.length > 0;
  y += 44;

  // Dynamic spacious 2-column grid (default 6 tiles WITHOUT loss reasons -> 348 × 214px each!)
  if (tiles.length > 0) {
    const gapX = 24;
    const gapY = 24;
    const cols = tiles.length === 1 ? 1 : 2;
    const rows = Math.ceil(tiles.length / cols);
    const tileW = (INNER_WIDTH - gapX * (cols - 1)) / cols;
    const maxGridH = showLoss ? 560 : 704;
    const rawTileH = Math.floor((maxGridH - gapY * (rows - 1)) / rows);
    const tileH = Math.min(rows <= 2 ? 250 : 216, Math.max(152, rawTileH));

    tiles.forEach((tile, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const tx = CARD_PAD + col * (tileW + gapX);
      const ty = y + row * (tileH + gapY);
      drawCleanTile(ctx, tx, ty, tileW, tileH, tile, {
        valueSize: tileH >= 200 ? 50 : tileH >= 165 ? 46 : 42,
        labelSize: tileH >= 200 ? 20 : 18,
      });
    });

    y += rows * tileH + Math.max(0, rows - 1) * gapY;
  }

  // Bottom quiet strip: top 2 loss reasons (if enabled & non-empty)
  if (showLoss) {
    const lossTopY = Math.max(y + 42, CARD_HEIGHT - 246);

    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(CARD_PAD, lossTopY);
    ctx.lineTo(CARD_WIDTH - CARD_PAD, lossTopY);
    ctx.stroke();

    let ly = lossTopY + 34;
    setFont(ctx, 18, 600);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(L.lossReasonsTitle, CARD_PAD, ly);

    const hiddenCount = Math.max(0, data.lossReasons.length - 2);
    if (hiddenCount > 0) {
      setFont(ctx, 18, 600);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.textAlign = 'right';
      ctx.fillText(L.moreCount(hiddenCount), CARD_WIDTH - CARD_PAD, ly);
      ctx.textAlign = 'left';
    }

    ly += 30;
    const shown = data.lossReasons.slice(0, 2);
    const maxCount = Math.max(1, ...data.lossReasons.map((r) => r.count));

    shown.forEach((lr) => {
      setFont(ctx, 20, 600);
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(ellipsize(ctx, lr.reason, INNER_WIDTH - 130), CARD_PAD, ly);

      setFont(ctx, 20, 700);
      ctx.fillStyle = PALETTE.textSecondary;
      ctx.textAlign = 'right';
      ctx.fillText(`${lr.count} ${L.unitPcs}`, CARD_WIDTH - CARD_PAD, ly);
      ctx.textAlign = 'left';

      drawProgressBar(
        ctx,
        CARD_PAD,
        ly + 12,
        INNER_WIDTH,
        10,
        Math.max(4, (lr.count / maxCount) * 100),
        PALETTE.riskBar,
        '#f1f5f9'
      );

      ly += 52;
    });
  }

  drawCleanFooter(ctx, data.brandName, data.generatedAt);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}
