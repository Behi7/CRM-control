import {
  CARD_HEIGHT,
  CARD_PAD,
  CARD_WIDTH,
  EXPORT_SCALE,
  INNER_WIDTH,
  PALETTE,
  createHiResCanvas,
  drawBandBox,
  drawCardBase,
  drawCleanFooter,
  drawHairline,
  drawProgressBar,
  ellipsize,
  getStatusColors,
  setFont,
} from './drawHelpers';
import { getReportLabels } from './reportData';
import { ExportSections, ManagerShiftReportData } from './types';

function drawGridCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  maxW: number,
  label: string,
  value: string,
  options?: {
    valueSize?: number;
    valueColor?: string;
    subtitle?: string;
    subtitleColor?: string;
    align?: CanvasTextAlign;
  }
) {
  const align = options?.align ?? 'left';
  ctx.textAlign = align;

  setFont(ctx, 18, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(ellipsize(ctx, label, maxW), x, y);

  let valSize = options?.valueSize ?? 30;
  setFont(ctx, valSize, 800);
  while (valSize > 22 && ctx.measureText(value).width > maxW) {
    valSize -= 2;
    setFont(ctx, valSize, 800);
  }
  ctx.fillStyle = options?.valueColor ?? PALETTE.text;
  ctx.fillText(ellipsize(ctx, value, maxW), x, y + (valSize >= 36 ? 42 : 34));

  if (options?.subtitle) {
    setFont(ctx, 18, 500);
    ctx.fillStyle = options.subtitleColor ?? PALETTE.textMuted;
    ctx.fillText(ellipsize(ctx, options.subtitle, maxW), x, y + (valSize >= 36 ? 68 : 60));
  }

  ctx.textAlign = 'left';
}

/**
 * Per-Manager Pure CRM Card — strictly 800 × 1000 (4:5).
 * 3 clean rounded bands: SALES, CALLS, TASKS & DISCIPLINE.
 * Zero Diqqat/Внимание pill, zero logo, zero icon spam, min font 18px.
 */
export function renderManagerCrmCard(
  data: ManagerShiftReportData,
  sections: ExportSections
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, CARD_HEIGHT, EXPORT_SCALE);
  drawCardBase(ctx);

  // === Header (~88px) ===
  setFont(ctx, 18, 500);
  const periodW = Math.min(250, ctx.measureText(data.periodLabel).width + 8);
  const maxNameW = INNER_WIDTH - periodW - 18;

  setFont(ctx, 36, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(ellipsize(ctx, data.managerName, maxNameW), CARD_PAD, 66);

  setFont(ctx, 18, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.textAlign = 'right';
  ctx.fillText(ellipsize(ctx, data.periodLabel, 250), CARD_WIDTH - CARD_PAD, 64);
  ctx.textAlign = 'left';

  drawHairline(ctx, CARD_PAD, 88, CARD_WIDTH - CARD_PAD, 88);

  // Determine which bands are enabled
  const bands: Array<'sales' | 'calls' | 'tasks'> = [];
  if (sections.sales) bands.push('sales');
  if (sections.calls) bands.push('calls');
  if (sections.tasks) bands.push('tasks');

  const topY = 108;
  const bottomLimit = CARD_HEIGHT - 84; // leaves crisp gap above footer at 932
  const availH = bottomLimit - topY; // 808px
  const bandGap = 18;
  const innerPadX = 24;

  // Compute balanced band heights (exact default: 266 + 248 + 254 + 36 gap = 804px!)
  const defaultHeights: Record<'sales' | 'calls' | 'tasks', number> = {
    sales: 266,
    calls: 248,
    tasks: 254,
  };

  let curY = topY;
  const totalDefault = bands.reduce((acc, b) => acc + defaultHeights[b], 0) + Math.max(0, bands.length - 1) * bandGap;
  const extraSpace = bands.length > 0 && bands.length < 3 ? Math.floor((availH - totalDefault) / bands.length) : 0;

  bands.forEach((band) => {
    const bandH = defaultHeights[band] + Math.min(80, Math.max(0, extraSpace));
    drawBandBox(ctx, CARD_PAD, curY, INNER_WIDTH, bandH);

    const x0 = CARD_PAD + innerPadX;
    const xRight = CARD_WIDTH - CARD_PAD - innerPadX;
    const contentW = INNER_WIDTH - innerPadX * 2; // 680px

    if (band === 'sales') {
      // Section header: indigo accent + Avg cycle on right
      setFont(ctx, 18, 700);
      ctx.fillStyle = '#4f46e5';
      ctx.fillText(L.bandSales, x0, curY + 34);

      setFont(ctx, 18, 500);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.textAlign = 'right';
      ctx.fillText(L.avgCycleInline(data.sales.avgCycleDays), xRight, curY + 34);
      ctx.textAlign = 'left';

      // Hero row: Revenue (40px) | Conversion (34px colored) | Avg check (26px)
      const heroY = curY + 72;
      drawGridCell(ctx, x0, heroY, 310, L.lblRevenue, data.sales.revenueText, {
        valueSize: 40,
        valueColor: PALETTE.text,
      });

      const convColors = getStatusColors(data.sales.winRateStatus);
      const convColor = data.sales.winRateStatus === 'neutral' ? PALETTE.text : convColors.text;
      drawGridCell(ctx, x0 + 324, heroY, 170, L.lblConversion, `${data.sales.winRate}%`, {
        valueSize: 34,
        valueColor: convColor,
      });

      drawGridCell(ctx, xRight, heroY, 180, L.lblAvgCheck, data.sales.avgCheckText, {
        valueSize: 26,
        valueColor: PALETTE.textSecondary,
        align: 'right',
      });

      // Divider
      const divY = curY + 148;
      drawHairline(ctx, x0, divY, xRight, divY);

      // 4-column sub-row: Total | Won | Closed (+lost sub) | In work (+openValue sub)
      const subY = divY + 32;
      const colW4 = contentW / 4;

      drawGridCell(ctx, x0, subY, colW4 - 10, L.lblTotal, String(data.sales.totalLeads), {
        valueSize: 30,
      });

      drawGridCell(ctx, x0 + colW4, subY, colW4 - 10, L.lblWon, String(data.sales.wonLeads), {
        valueSize: 30,
        valueColor: data.sales.wonLeads > 0 ? PALETTE.good : PALETTE.text,
      });

      drawGridCell(
        ctx,
        x0 + colW4 * 2,
        subY,
        colW4 - 10,
        L.lblClosed,
        String(data.sales.closedLeads),
        {
          valueSize: 30,
          subtitle: L.subLostCount(data.sales.lostLeads),
          subtitleColor: PALETTE.textMuted,
        }
      );

      drawGridCell(
        ctx,
        x0 + colW4 * 3,
        subY,
        colW4 - 4,
        L.lblInWork,
        String(data.sales.openLeads),
        {
          valueSize: 30,
          subtitle: data.sales.openValueText,
          subtitleColor: PALETTE.textMuted,
        }
      );
    }

    if (band === 'calls') {
      // Section header: sky accent
      setFont(ctx, 18, 700);
      ctx.fillStyle = '#0284c7';
      ctx.fillText(L.bandCalls, x0, curY + 34);

      const colW3 = contentW / 3;
      const r1Y = curY + 72;

      drawGridCell(ctx, x0, r1Y, colW3 - 12, L.lblTotal, String(data.calls.totalCalls), {
        valueSize: 30,
      });
      drawGridCell(ctx, x0 + colW3, r1Y, colW3 - 12, L.lblInbound, String(data.calls.inboundCalls), {
        valueSize: 30,
      });
      drawGridCell(
        ctx,
        x0 + colW3 * 2,
        r1Y,
        colW3 - 4,
        L.lblOutbound,
        String(data.calls.outboundCalls),
        { valueSize: 30 }
      );

      const divY = curY + 134;
      drawHairline(ctx, x0, divY, xRight, divY);

      const r2Y = divY + 32;
      drawGridCell(
        ctx,
        x0,
        r2Y,
        colW3 - 12,
        L.lblAnswered,
        String(data.calls.answeredCalls),
        {
          valueSize: 30,
          valueColor: data.calls.answeredCalls > 0 ? PALETTE.good : PALETTE.text,
        }
      );

      const missedColor =
        data.calls.missedCalls >= 5
          ? PALETTE.risk
          : data.calls.missedCalls > 0
          ? PALETTE.warn
          : PALETTE.text;
      drawGridCell(
        ctx,
        x0 + colW3,
        r2Y,
        colW3 - 12,
        L.lblMissed,
        String(data.calls.missedCalls),
        {
          valueSize: 30,
          valueColor: missedColor,
        }
      );

      drawGridCell(
        ctx,
        x0 + colW3 * 2,
        r2Y,
        colW3 - 4,
        L.lblOnLine,
        data.calls.totalDurationText,
        {
          valueSize: 28,
          subtitle: L.subAvgTalk(data.calls.avgTalkText),
          subtitleColor: PALETTE.textMuted,
        }
      );
    }

    if (band === 'tasks') {
      const hasTaskIssues =
        data.tasks.noTaskLeads > 0 || data.tasks.tasksOverdue > 0 || data.tasks.overdueTasksLeads > 0;
      setFont(ctx, 18, 700);
      ctx.fillStyle = hasTaskIssues ? '#dc2626' : '#059669';
      ctx.fillText(L.bandTasks, x0, curY + 34);

      const colW3 = contentW / 3;
      const r1Y = curY + 72;

      // Row 1: Pain points — rose #dc2626 when > 0!
      drawGridCell(ctx, x0, r1Y, colW3 - 12, L.lblNoTask, String(data.tasks.noTaskLeads), {
        valueSize: 30,
        valueColor: data.tasks.noTaskLeads > 0 ? '#dc2626' : PALETTE.good,
      });

      const overdueLeadsAlert = data.tasks.overdueTasksLeads > 0;
      drawGridCell(
        ctx,
        x0 + colW3,
        r1Y,
        colW3 - 12,
        L.lblTasksOverdue,
        String(data.tasks.tasksOverdue),
        {
          valueSize: 30,
          valueColor: data.tasks.tasksOverdue > 0 ? '#dc2626' : PALETTE.good,
          subtitle: L.subDealsCount(data.tasks.overdueTasksLeads),
          subtitleColor: overdueLeadsAlert ? '#dc2626' : PALETTE.textMuted,
        }
      );

      drawGridCell(
        ctx,
        x0 + colW3 * 2,
        r1Y,
        colW3 - 4,
        L.lblStale,
        String(data.tasks.staleLeads),
        {
          valueSize: 30,
          valueColor: data.tasks.staleLeads > 0 ? '#d97706' : PALETTE.good,
        }
      );

      const divY = curY + 148;
      drawHairline(ctx, x0, divY, xRight, divY);

      const r2Y = divY + 32;
      drawGridCell(
        ctx,
        x0,
        r2Y,
        colW3 - 12,
        L.lblTasks,
        `${data.tasks.tasksCompleted} / ${data.tasks.tasksTotal}`,
        { valueSize: 28 }
      );

      drawGridCell(
        ctx,
        x0 + colW3,
        r2Y,
        colW3 - 12,
        L.lblStageSkips,
        String(data.tasks.stageSkipsCount),
        {
          valueSize: 30,
          valueColor:
            data.tasks.stageSkipsCount >= 4
              ? '#dc2626'
              : data.tasks.stageSkipsCount > 0
              ? '#d97706'
              : PALETTE.text,
        }
      );

      const fieldsColor =
        data.tasks.fieldsFillPercent >= 80
          ? PALETTE.good
          : data.tasks.fieldsFillPercent >= 50
          ? PALETTE.text
          : PALETTE.warn;
      drawGridCell(
        ctx,
        x0 + colW3 * 2,
        r2Y,
        colW3 - 4,
        L.lblFields,
        `${data.tasks.fieldsFillPercent}%`,
        {
          valueSize: 30,
          valueColor: fieldsColor,
        }
      );
    }

    curY += bandH + bandGap;
  });

  drawCleanFooter(ctx, data.brandName, data.generatedAt);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}

/**
 * Optional Loss Reasons Card — strictly 800 × 1000, ONLY rendered when user explicitly
 * enables `lossReasons` checkbox or selects `full_report`.
 */
export function renderLossReasonsCard(
  data: ManagerShiftReportData
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const L = getReportLabels(data.lang);
  const { canvas, ctx } = createHiResCanvas(CARD_WIDTH, CARD_HEIGHT, EXPORT_SCALE);
  drawCardBase(ctx);

  setFont(ctx, 36, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(ellipsize(ctx, data.managerName, INNER_WIDTH), CARD_PAD, 66);

  setFont(ctx, 20, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(`${L.lossReasonsTitle} · ${data.periodLabel}`, CARD_PAD, 102);

  drawHairline(ctx, CARD_PAD, 122, CARD_WIDTH - CARD_PAD, 122);

  const maxShow = 7;
  const shown = data.lossReasons.slice(0, maxShow);
  const maxCount = Math.max(1, ...data.lossReasons.map((r) => r.count));
  let y = 166;

  shown.forEach((lr) => {
    setFont(ctx, 20, 700);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(ellipsize(ctx, lr.reason, INNER_WIDTH - 190), CARD_PAD, y);

    setFont(ctx, 20, 700);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.textAlign = 'right';
    ctx.fillText(`${lr.count} ${L.unitPcs} · ${lr.valueText}`, CARD_WIDTH - CARD_PAD, y);
    ctx.textAlign = 'left';

    drawProgressBar(
      ctx,
      CARD_PAD,
      y + 14,
      INNER_WIDTH,
      14,
      Math.max(4, (lr.count / maxCount) * 100),
      PALETTE.riskBar,
      '#f1f5f9'
    );

    setFont(ctx, 18, 500);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(`${lr.sharePercent}%`, CARD_PAD, y + 54);
    y += 96;
  });

  const rem = data.lossReasons.length - maxShow;
  if (rem > 0) {
    setFont(ctx, 18, 600);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(L.moreCount(rem), CARD_PAD, y + 10);
  }

  drawCleanFooter(ctx, data.brandName, data.generatedAt);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}
