import { jsPDF } from 'jspdf';
import { loadLogoImage } from './drawHelpers';
import { renderManagerCard } from './drawManagerCard';
import { countQcCardPages, renderQcCardPage } from './drawQcCard';
import { buildShiftReportBundle, getReportLabels } from './reportData';
import { countTeamSummaryPages, renderTeamSummaryPage } from './drawSummaryCard';
import {
  ExportFormat,
  ExportGenerationOptions,
  ExportSections,
  RenderedExportCard,
  cardToBlob,
  getDefaultPreset,
  getPresetSections,
} from './types';

const CYRILLIC_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
  з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu',
  я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

export function slugifyFilePart(input: string, fallback = 'item'): string {
  const lower = (input || '').toLowerCase().trim();
  let translit = '';
  for (const ch of lower) {
    if (CYRILLIC_MAP[ch] !== undefined) translit += CYRILLIC_MAP[ch];
    else translit += ch;
  }
  const clean = translit
    .replace(/[ʻʼ‘’'`"]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 36);
  return clean || fallback;
}

export function resolveEffectiveSections(options: ExportGenerationOptions): {
  preset: NonNullable<ExportGenerationOptions['preset']>;
  sections: ExportSections;
} {
  const preset = options.preset ?? getDefaultPreset(options.managers.length);
  const base = options.sections ?? getPresetSections(preset, options);
  // Enforce capability guards so disabled modules never produce empty sections
  const sections: ExportSections = {
    ...base,
    anomalies: base.anomalies && options.anomalyAvailable,
    qcSummary: base.qcSummary && options.qcAvailable,
    qcRules: base.qcRules && options.qcAvailable,
    qcMistakes: base.qcMistakes && options.qcAvailable,
  };
  return { preset, sections };
}

function hasAnyManagerSection(sections: ExportSections): boolean {
  return (
    sections.sales ||
    sections.tasks ||
    sections.calls ||
    sections.anomalies ||
    sections.lossReasons ||
    sections.qcSummary ||
    sections.qcRules ||
    sections.qcMistakes
  );
}

export interface PlannedCardCount {
  teamCards: number;
  managerCards: number;
  qcCards: number;
  total: number;
}

export function countPlannedCards(options: ExportGenerationOptions): PlannedCardCount {
  if (options.managers.length === 0) {
    return { teamCards: 0, managerCards: 0, qcCards: 0, total: 0 };
  }
  const { preset, sections } = resolveEffectiveSections(options);

  const teamCards = sections.teamSummary ? countTeamSummaryPages(options.managers.length) : 0;

  let managerCards = 0;
  let qcCards = 0;

  if (preset === 'qc_only') {
    for (const m of options.managers) {
      const rulesCount = m.calls?.rulesCompliance?.length || 0;
      if (rulesCount > 0 || options.qcAvailable) {
        qcCards += 1;
      }
    }
  } else if (hasAnyManagerSection(sections)) {
    const anyQcEnabled = sections.qcSummary || sections.qcRules || sections.qcMistakes;
    for (const m of options.managers) {
      managerCards += 1;
      if (preset === 'full_report' && options.qcAvailable && anyQcEnabled) {
        const rulesLen = m.calls?.rulesCompliance?.length || 0;
        const hasMistakes = (m.calls?.topMistakes?.length || 0) > 0;
        if (rulesLen > 0 || hasMistakes) {
          qcCards += sections.qcRules ? Math.max(1, Math.ceil(rulesLen / 8)) : 1;
        }
      }
    }
  }

  return {
    teamCards,
    managerCards,
    qcCards,
    total: teamCards + managerCards + qcCards,
  };
}

function makeCardRecord(
  id: string,
  baseName: string,
  title: string,
  subtitle: string,
  kind: RenderedExportCard['kind'],
  rendered: { canvas: HTMLCanvasElement; width: number; height: number }
): RenderedExportCard {
  const dataUrl = rendered.canvas.toDataURL('image/jpeg', 0.9);
  return {
    id,
    fileName: baseName,
    title,
    subtitle,
    kind,
    width: rendered.width,
    height: rendered.height,
    canvas: rendered.canvas,
    dataUrl,
    mimeType: 'image/jpeg',
  };
}

/**
 * Generates crisp standalone cards in exact Telegram sendMediaGroup album order:
 * 00_komanda_<date>, 01_<slug>_<date>, 02_<slug>_<date>, ...
 */
export async function generateExportCards(
  options: ExportGenerationOptions
): Promise<RenderedExportCard[]> {
  if (!options.managers.length) return [];

  const { preset, sections } = resolveEffectiveSections(options);
  const bundle = buildShiftReportBundle(options);
  const L = getReportLabels(bundle.lang);
  const logoImg = await loadLogoImage();
  const dateStamp = bundle.dateStamp;
  const cards: RenderedExportCard[] = [];

  // 1. Team summary leaderboard card(s)
  if (sections.teamSummary) {
    const teamPages = countTeamSummaryPages(bundle.team.rows.length);
    for (let p = 0; p < teamPages; p++) {
      const rendered = renderTeamSummaryPage(bundle.team, p, teamPages, logoImg);
      const baseName =
        teamPages > 1
          ? `00_komanda_${p + 1}_${dateStamp}`
          : `00_komanda_${dateStamp}`;
      cards.push(
        makeCardRecord(
          `team-${p}`,
          baseName,
          teamPages > 1 ? `00 ${L.shiftSummary} (${p + 1}/${teamPages})` : `00 ${L.shiftSummary}`,
          bundle.periodLabel,
          'team',
          rendered
        )
      );
    }
  }

  // Sort managers identically to team leaderboard so numbering matches 01, 02, ...
  const rankOrder = new Map<number, number>();
  bundle.team.rows.forEach((r) => rankOrder.set(r.managerId, r.rank));
  const orderedManagers = [...bundle.managers].sort(
    (a, b) => (rankOrder.get(a.managerId) ?? 999) - (rankOrder.get(b.managerId) ?? 999)
  );

  // 2. Per-manager cards & dedicated QC cards
  orderedManagers.forEach((mData, idx) => {
    const numPrefix = String(idx + 1).padStart(2, '0');
    const slug = slugifyFilePart(mData.managerName, `manager_${mData.managerId}`);

    if (preset === 'qc_only') {
      const rendered = renderQcCardPage(mData, sections, logoImg, {
        pageIndex: 0,
        totalPages: 1,
        paginateAllRules: false,
      });
      cards.push(
        makeCardRecord(
          `qc-${mData.managerId}-0`,
          `${numPrefix}_${slug}_okk_${dateStamp}`,
          `${numPrefix} ${mData.managerName}`,
          L.secQc,
          'qc',
          rendered
        )
      );
      return;
    }

    if (hasAnyManagerSection(sections)) {
      const rendered = renderManagerCard(mData, sections, logoImg, {
        isExpandedMode: preset === 'full_report',
      });
      cards.push(
        makeCardRecord(
          `mgr-${mData.managerId}`,
          `${numPrefix}_${slug}_${dateStamp}`,
          `${numPrefix} ${mData.managerName}`,
          mData.statusLabel,
          'manager',
          rendered
        )
      );
    }

    const anyQcEnabled = sections.qcSummary || sections.qcRules || sections.qcMistakes;
    if (
      preset === 'full_report' &&
      mData.qcAvailable &&
      anyQcEnabled &&
      (mData.radarAxes.length > 0 || mData.mistakes.length > 0)
    ) {
      const qcPages = countQcCardPages(mData, sections, true);
      for (let p = 0; p < qcPages; p++) {
        const rendered = renderQcCardPage(mData, sections, logoImg, {
          pageIndex: p,
          totalPages: qcPages,
          paginateAllRules: true,
        });
        const suffix = qcPages > 1 ? `okk_${p + 1}` : 'okk';
        cards.push(
          makeCardRecord(
            `qc-${mData.managerId}-${p}`,
            `${numPrefix}_${slug}_${suffix}_${dateStamp}`,
            `${numPrefix} ${mData.managerName} · ОКК${qcPages > 1 ? ` (${p + 1}/${qcPages})` : ''}`,
            L.secQc,
            'qc',
            rendered
          )
        );
      }
    }
  });

  return cards;
}

function triggerBlobDownload(blob: Blob, fullFileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fullFileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function downloadSingleCard(
  card: RenderedExportCard,
  format: 'png' | 'jpg' = 'png'
): Promise<boolean> {
  const blob = await cardToBlob(card, format);
  if (!blob) return false;
  triggerBlobDownload(blob, `${card.fileName}.${format}`);
  return true;
}

export async function downloadAllCards(
  cards: RenderedExportCard[],
  format: 'png' | 'jpg' = 'png',
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  for (let i = 0; i < cards.length; i++) {
    onProgress?.(i + 1, cards.length);
    await downloadSingleCard(cards[i], format);
    if (i < cards.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 260));
    }
  }
}

export async function copyCardToClipboard(
  card: RenderedExportCard
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.write !== 'function' ||
      typeof ClipboardItem === 'undefined'
    ) {
      return { ok: false, error: 'unavailable' };
    }
    const blob = await cardToBlob(card, 'png');
    if (!blob) {
      return { ok: false, error: 'blob_failed' };
    }
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': blob }),
    ]);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'copy_failed',
    };
  }
}

export function exportCardsToPdf(
  cards: RenderedExportCard[],
  fileName: string
): void {
  if (!cards.length) return;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const a4W = 210;
  const a4H = 297;
  const margin = 8;
  const maxW = a4W - margin * 2;
  const maxH = a4H - margin * 2;

  cards.forEach((card, idx) => {
    if (idx > 0) pdf.addPage();

    const ratio = card.width / card.height;
    let drawW = maxW;
    let drawH = drawW / ratio;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH * ratio;
    }
    const x = (a4W - drawW) / 2;
    const y = (a4H - drawH) / 2;

    const imgData = card.canvas.toDataURL('image/jpeg', 0.93);
    pdf.addImage(imgData, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
  });

  const safeName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  pdf.save(safeName);
}

export function buildPdfFileName(
  accountName: string | undefined,
  preset: ExportFormat | string,
  count: number
): string {
  const prefix = accountName ? slugifyFilePart(accountName, 'crm') : 'managers';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const tag = count === 1 ? 'card' : `${count}_cards`;
  return `${prefix}_${slugifyFilePart(String(preset), 'report')}_${tag}_${dateStamp}.pdf`;
}
