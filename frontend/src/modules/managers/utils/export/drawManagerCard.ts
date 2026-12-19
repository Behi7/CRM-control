import {
  CARD_HEIGHT,
  CARD_PAD,
  CARD_WIDTH,
  EXPORT_SCALE,
  INNER_WIDTH,
  MiniIconName,
  PALETTE,
  createHiResCanvas,
  drawBandBox,
  drawCardBase,
  drawCleanFooter,
  drawHairline,
  drawMiniIcon,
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
    labelIcon?: MiniIconName;
    labelIconColor?: string;
  }
) {
  const align = options?.align ?? 'left';
  ctx.textAlign = align;

  setFont(ctx, 18, 500);
  const iconSize = 17;
  const iconGap = 7;

  if (options?.labelIcon && align === 'left') {
    drawMiniIcon(
      ctx,
      options.labelIcon,
      x + iconSize / 2,
      y - 6,
      iconSize,
      options.labelIconColor ?? PALETTE.textMuted,
      2
    );
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(ellipsize(ctx, label, maxW - iconSize - iconGap), x + iconSize + iconGap, y);
  } else {
    ctx.fillStyle = PALETTE.textMuted;
    ctx.fillText(ellipsize(ctx, label, maxW), x, y);
  }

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

function drawSectionLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  icon: MiniIconName,
  text: string,
  color: string
) {
  drawMiniIcon(ctx, icon, x + 9, y - 6, 18, color, 2.2);
  setFont(ctx, 18, 700);
  ctx.fillStyle = color;
  ctx.fillText(text, x + 26, y);
}

/**
 * Per-Manager Pure CRM Card — strictly 800 × 1000 (4:5).
 * 3 clean rounded bands: SALES, CALLS, TASKS & DISCIPLINE.
 * Mutually exclusive numbers, consistent overdue count, tasteful inline icons, min font 18px.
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
  const periodText = data.periodLabel;
  const periodTextW = Math.min(250, ctx.measureText(periodText).width);
  const periodTotalW = periodTextW + 26; // icon + gap
  const maxNameW = INNER_WIDTH - periodTotalW - 18;

  setFont(ctx, 36, 800);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(ellipsize(ctx, data.managerName, maxNameW), CARD_PAD, 66);

  // Single header period date with subtle calendar icon
  const periodRightX = CARD_WIDTH - CARD_PAD;
  const periodIconX = periodRightX - periodTextW - 16;
  drawMiniIcon(ctx, 'calendar', periodIconX, 58, 17, PALETTE.textMuted, 2);
  setFont(ctx, 18, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.textAlign = 'right';
  ctx.fillText(ellipsize(ctx, periodText, 250), periodRightX, 64);
  ctx.textAlign = 'left';

  drawHairline(ctx, CARD_PAD, 88, CARD_WIDTH - CARD_PAD, 88);

  // Enabled bands
  const bands: Array<'sales' | 'calls' | 'tasks'> = [];
  if (sections.sales) bands.push('sales');
  if (sections.calls) bands.push('calls');
  if (sections.tasks) bands.push('tasks');

  const topY = 108;
  const bottomLimit = CARD_HEIGHT - 84;
  const availH = bottomLimit - topY;
  const bandGap = 18;
  const innerPadX = 24;

  const defaultHeights: Record<'sales' | 'calls' | 'tasks', number> = {
    sales: 266,
    calls: 248,
    tasks: 254,
  };

  let curY = topY;
  const totalDefault =
    bands.reduce((acc, b) => acc + defaultHeights[b], 0) +
    Math.max(0, bands.length - 1) * bandGap;
  const extraSpace =
    bands.length > 0 && bands.length < 3 ? Math.floor((availH - totalDefault) / bands.length) : 0;

  bands.forEach((band) => {
    const bandH = defaultHeights[band] + Math.min(80, Math.max(0, extraSpace));
    drawBandBox(ctx, CARD_PAD, curY, INNER_WIDTH, bandH);

    const x0 = CARD_PAD + innerPadX;
    const xRight = CARD_WIDTH - CARD_PAD - innerPadX;
    const contentW = INNER_WIDTH - innerPadX * 2; // 680px

    if (band === 'sales') {
      drawSectionLabel(ctx, x0, curY + 34, 'trendingUp', L.bandSales, '#4f46e5');

      const cycleStr = L.avgCycleInline(data.sales.avgCycleDays);
      setFont(ctx, 18, 500);
      const cycleW = ctx.measureText(cycleStr).width;
      drawMiniIcon(ctx, 'clock', xRight - cycleW - 15, curY + 28, 16, PALETTE.textMuted, 2);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.textAlign = 'right';
      ctx.fillText(cycleStr, xRight, curY + 34);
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

      const divY = curY + 148;
      drawHairline(ctx, x0, divY, xRight, divY);

      // Mutually exclusive 4-col sub-row: Deals | Won | Lost | In Work (Won + Lost + InWork = Deals!)
      const subY = divY + 32;
      const colW4 = contentW / 4;

      drawGridCell(ctx, x0, subY, colW4 - 10, L.lblDealsTotal, String(data.sales.totalLeads), {
        valueSize: 30,
      });

      drawGridCell(ctx, x0 + colW4, subY, colW4 - 10, L.lblWon, String(data.sales.wonLeads), {
        valueSize: 30,
        valueColor: data.sales.wonLeads > 0 ? PALETTE.good : PALETTE.text,
      });

      drawGridCell(ctx, x0 + colW4 * 2, subY, colW4 - 10, L.lblLost, String(data.sales.lostLeads), {
        valueSize: 30,
        valueColor: data.sales.lostLeads > 0 ? '#dc2626' : PALETTE.text,
        subtitle: data.sales.lostValue > 0 ? data.sales.lostValueText : undefined,
        subtitleColor: PALETTE.textMuted,
      });

      drawGridCell(
        ctx,
        x0 + colW4 * 3,
        subY,
        colW4 - 4,
        L.lblInWork,
        String(data.sales.openLeads),
        {
          valueSize: 30,
          subtitle: data.sales.openValue > 0 ? data.sales.openValueText : undefined,
          subtitleColor: PALETTE.textMuted,
        }
      );
    }

    if (band === 'calls') {
      drawSectionLabel(ctx, x0, curY + 34, 'phone', L.bandCalls, '#0284c7');

      const colW3 = contentW / 3;
      const r1Y = curY + 72;

      drawGridCell(ctx, x0, r1Y, colW3 - 12, L.lblCallsTotal, String(data.calls.totalCalls), {
        valueSize: 30,
      });
      drawGridCell(ctx, x0 + colW3, r1Y, colW3 - 12, L.lblInbound, String(data.calls.inboundCalls), {
        valueSize: 30,
        labelIcon: 'phoneIncoming',
        labelIconColor: '#0284c7',
      });
      drawGridCell(
        ctx,
        x0 + colW3 * 2,
        r1Y,
        colW3 - 4,
        L.lblOutbound,
        String(data.calls.outboundCalls),
        {
          valueSize: 30,
          labelIcon: 'phoneOutgoing',
          labelIconColor: '#4f46e5',
        }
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
          labelIcon: 'phoneCall',
          labelIconColor: '#059669',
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
          labelIcon: 'phoneMissed',
          labelIconColor: data.calls.missedCalls > 0 ? '#dc2626' : PALETTE.textMuted,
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
          labelIcon: 'clock',
          labelIconColor: PALETTE.textMuted,
        }
      );
    }

    if (band === 'tasks') {
      const hasTaskIssues =
        data.tasks.noTaskLeads > 0 || data.tasks.overdueTasksLeads > 0;
      const bandColor = hasTaskIssues ? '#dc2626' : '#059669';
      drawSectionLabel(ctx, x0, curY + 34, 'checkSquare', L.bandTasks, bandColor);

      const r1Y = curY + 76;

      if (data.isSingleDay) {
        // Single-day: hide meaningless 14-day Stale counter -> 2 wide balanced columns!
        const colW2 = contentW / 2;
        drawGridCell(ctx, x0, r1Y, colW2 - 16, L.lblNoTask, String(data.tasks.noTaskLeads), {
          valueSize: 34,
          valueColor: data.tasks.noTaskLeads > 0 ? '#dc2626' : PALETTE.good,
          labelIcon: data.tasks.noTaskLeads > 0 ? 'alertTriangle' : undefined,
          labelIconColor: '#dc2626',
        });
        drawGridCell(
          ctx,
          x0 + colW2,
          r1Y,
          colW2 - 8,
          L.lblOverdueDeals,
          String(data.tasks.overdueTasksLeads),
          {
            valueSize: 34,
            valueColor: data.tasks.overdueTasksLeads > 0 ? '#dc2626' : PALETTE.good,
            labelIcon: data.tasks.overdueTasksLeads > 0 ? 'alertTriangle' : undefined,
            labelIconColor: '#dc2626',
          }
        );
      } else {
        // Multi-day: 3 crisp columns (No task | Overdue deals | Stale)
        const colW3 = contentW / 3;
        drawGridCell(ctx, x0, r1Y, colW3 - 12, L.lblNoTask, String(data.tasks.noTaskLeads), {
          valueSize: 30,
          valueColor: data.tasks.noTaskLeads > 0 ? '#dc2626' : PALETTE.good,
          labelIcon: data.tasks.noTaskLeads > 0 ? 'alertTriangle' : undefined,
          labelIconColor: '#dc2626',
        });
        drawGridCell(
          ctx,
          x0 + colW3,
          r1Y,
          colW3 - 12,
          L.lblOverdueDeals,
          String(data.tasks.overdueTasksLeads),
          {
            valueSize: 30,
            valueColor: data.tasks.overdueTasksLeads > 0 ? '#dc2626' : PALETTE.good,
            labelIcon: data.tasks.overdueTasksLeads > 0 ? 'alertTriangle' : undefined,
            labelIconColor: '#dc2626',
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
      }

      const divY = curY + 148;
      drawHairline(ctx, x0, divY, xRight, divY);

      const colW3 = contentW / 3;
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

  drawCleanFooter(ctx, data.brandName, data.showFooterDate ? data.generatedAt : null);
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

  drawMiniIcon(ctx, 'calendar', CARD_PAD + 9, 96, 17, PALETTE.textMuted, 2);
  setFont(ctx, 20, 500);
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(`${L.lossReasonsTitle} · ${data.periodLabel}`, CARD_PAD + 26, 102);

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

  drawCleanFooter(ctx, data.brandName, data.showFooterDate ? data.generatedAt : null);
  return { canvas, width: CARD_WIDTH, height: CARD_HEIGHT };
}
