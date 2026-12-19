import { jsPDF } from 'jspdf';
import { renderLossReasonsCard, renderManagerCrmCard } from './drawManagerCard';
import {
  QC_EXTRA_ITEMS_PER_PAGE,
  buildQcContinuationItems,
  renderManagerModulesCard,
  renderQcContinuationPage,
} from './drawQcCard';
import { buildShiftReportBundle, getReportLabels } from './reportData';
import {
  countTeamSummaryPages,
  renderTeamCrmSummaryPage,
  renderTeamQcSummaryPage,
} from './drawSummaryCard';
import {
  ExportFormat,
  ExportGenerationOptions,
  ExportPreset,
  ExportSections,
  ManagerShiftReportData,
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
  preset: ExportPreset;
  sections: ExportSections;
} {
  const preset = options.preset ?? getDefaultPreset(options.managers.length);
  const base = options.sections ?? getPresetSections(preset, options);
  const sections: ExportSections = {
    ...base,
    anomalies: base.anomalies && options.anomalyAvailable,
    qcSummary: base.qcSummary && options.qcAvailable,
    qcRules: base.qcRules && options.qcAvailable,
    qcMistakes: base.qcMistakes && options.qcAvailable,
  };
  return { preset, sections };
}

function hasAnyCrmSection(sections: ExportSections): boolean {
  return sections.sales || sections.tasks || sections.calls;
}

function hasAnyQcSection(sections: ExportSections): boolean {
  return sections.qcSummary || sections.qcRules || sections.qcMistakes;
}

function shouldRenderManagerModuleCard(
  m: ManagerShiftReportData,
  sections: ExportSections,
  preset: ExportPreset
): boolean {
  if (preset === 'qc_only') return true;
  const wantQc = hasAnyQcSection(sections) && m.qcAvailable && m.qcHasData;
  const wantAnom =
    sections.anomalies &&
    m.anomalyAvailable &&
    (m.anomalyDealsCount > 0 || m.managerFaultCount > 0);
  return wantQc || wantAnom;
}

function shouldRenderTeamQcCard(
  preset: ExportPreset,
  sections: ExportSections,
  hasTeamQcData: boolean
): boolean {
  if (!hasTeamQcData || !sections.qcSummary) return false;
  if (preset === 'team_only') return false;
  if (preset === 'managers_only') return false;
  return preset === 'team_and_managers' || preset === 'full_report' || preset === 'qc_only';
}

export interface PlannedCardCount {
  teamCrmCards: number;
  teamQcCards: number;
  managerCrmCards: number;
  moduleCards: number;
  total: number;
}

export function countPlannedCards(options: ExportGenerationOptions): PlannedCardCount {
  if (options.managers.length === 0) {
    return { teamCrmCards: 0, teamQcCards: 0, managerCrmCards: 0, moduleCards: 0, total: 0 };
  }

  const { preset, sections } = resolveEffectiveSections(options);
  const bundle = buildShiftReportBundle(options);

  const teamCrmCards =
    preset !== 'qc_only' && sections.teamSummary
      ? countTeamSummaryPages(bundle.team.rows.length)
      : 0;

  const teamQcCards = shouldRenderTeamQcCard(preset, sections, bundle.team.hasTeamQcData)
    ? countTeamSummaryPages(bundle.team.qcRows.length)
    : 0;

  let managerCrmCards = 0;
  let moduleCards = 0;

  bundle.managers.forEach((m) => {
    if (preset !== 'qc_only' && hasAnyCrmSection(sections)) {
      managerCrmCards += 1;
    }

    if (preset !== 'qc_only' && sections.lossReasons && m.lossReasons.length > 0) {
      managerCrmCards += 1;
    }

    if (shouldRenderManagerModuleCard(m, sections, preset)) {
      moduleCards += 1;
      if (preset === 'full_report' && m.qcAvailable && m.qcHasData) {
        const contItems = buildQcContinuationItems(m, sections);
        if (contItems.length > 0) {
          moduleCards += Math.ceil(contItems.length / QC_EXTRA_ITEMS_PER_PAGE);
        }
      }
    }
  });

  return {
    teamCrmCards,
    teamQcCards,
    managerCrmCards,
    moduleCards,
    total: teamCrmCards + teamQcCards + managerCrmCards + moduleCards,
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
  const dataUrl = rendered.canvas.toDataURL('image/jpeg', 0.92);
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
 * Generates ultra-clean 800×1000 (1600×2000px) cards split into Pure CRM vs Our Modules,
 * ordered for direct Telegram sendMediaGroup album posting.
 */
export async function generateExportCards(
  options: ExportGenerationOptions
): Promise<RenderedExportCard[]> {
  if (!options.managers.length) return [];

  const { preset, sections } = resolveEffectiveSections(options);
  const bundle = buildShiftReportBundle(options);
  const L = getReportLabels(bundle.lang);
  const dateStamp = bundle.dateStamp;
  const cards: RenderedExportCard[] = [];

  // 1. Team CRM Card(s)
  if (preset !== 'qc_only' && sections.teamSummary) {
    const teamPages = countTeamSummaryPages(bundle.team.rows.length);
    for (let p = 0; p < teamPages; p++) {
      const rendered = renderTeamCrmSummaryPage(bundle.team, p, teamPages);
      const baseName =
        teamPages > 1
          ? `00_komanda_crm_${p + 1}_${dateStamp}`
          : `00_komanda_crm_${dateStamp}`;
      cards.push(
        makeCardRecord(
          `team-crm-${p}`,
          baseName,
          teamPages > 1 ? `00 CRM (${p + 1}/${teamPages})` : '00 CRM',
          bundle.periodLabel,
          'team',
          rendered
        )
      );
    }
  }

  // 2. Team QC Card(s) — ONLY when at least 1 selected manager has QC data
  if (shouldRenderTeamQcCard(preset, sections, bundle.team.hasTeamQcData)) {
    const qcPages = countTeamSummaryPages(bundle.team.qcRows.length);
    for (let p = 0; p < qcPages; p++) {
      const rendered = renderTeamQcSummaryPage(bundle.team, p, qcPages);
      const baseName =
        qcPages > 1
          ? `00_komanda_okk_${p + 1}_${dateStamp}`
          : `00_komanda_okk_${dateStamp}`;
      cards.push(
        makeCardRecord(
          `team-qc-${p}`,
          baseName,
          qcPages > 1 ? `00 ${L.qcScoreLabel} (${p + 1}/${qcPages})` : `00 ${L.qcScoreLabel}`,
          L.qcPill,
          'team_qc',
          rendered
        )
      );
    }
  }

  // Order managers consistently with leaderboard
  const rankOrder = new Map<number, number>();
  bundle.team.rows.forEach((r) => rankOrder.set(r.managerId, r.rank));
  const orderedManagers = [...bundle.managers].sort(
    (a, b) => (rankOrder.get(a.managerId) ?? 999) - (rankOrder.get(b.managerId) ?? 999)
  );

  // 3. Per-Manager CRM + Modules split cards
  orderedManagers.forEach((mData, idx) => {
    const numPrefix = String(idx + 1).padStart(2, '0');
    const slug = slugifyFilePart(mData.managerName, `manager_${mData.managerId}`);

    // Card 1: Pure CRM (3 clean bands: Sales, Calls, Tasks & Discipline)
    if (preset !== 'qc_only' && hasAnyCrmSection(sections)) {
      const rendered = renderManagerCrmCard(mData, sections);
      cards.push(
        makeCardRecord(
          `mgr-crm-${mData.managerId}`,
          `${numPrefix}_${slug}_crm_${dateStamp}`,
          `${numPrefix} ${mData.managerName}`,
          'CRM',
          'manager',
          rendered
        )
      );
    }

    // Optional Loss Reasons Card (ONLY when explicitly enabled & non-empty)
    if (preset !== 'qc_only' && sections.lossReasons && mData.lossReasons.length > 0) {
      const rendered = renderLossReasonsCard(mData);
      cards.push(
        makeCardRecord(
          `mgr-loss-${mData.managerId}`,
          `${numPrefix}_${slug}_loss_${dateStamp}`,
          `${numPrefix} ${mData.managerName} · ${L.lossReasonsTitle}`,
          L.lossReasonsTitle,
          'manager',
          rendered
        )
      );
    }

    // Card 2: Modules / QC (skipped completely if no module data!)
    if (shouldRenderManagerModuleCard(mData, sections, preset)) {
      const hasAnomOnly = !(mData.qcAvailable && mData.qcHasData) && mData.hasAnomalyActivity;
      const suffix = hasAnomOnly ? 'modules' : 'okk';
      const rendered = renderManagerModulesCard(mData, sections, {
        isExplicitQcOnly: preset === 'qc_only',
      });
      cards.push(
        makeCardRecord(
          `mgr-mod-${mData.managerId}-0`,
          `${numPrefix}_${slug}_${suffix}_${dateStamp}`,
          `${numPrefix} ${mData.managerName} · ${hasAnomOnly ? L.modulesPill : L.qcScoreLabel}`,
          L.qcPill,
          'qc',
          rendered
        )
      );

      // Extra continuation pages in full_report mode (max 6 items/page)
      if (preset === 'full_report' && mData.qcAvailable && mData.qcHasData) {
        const contItems = buildQcContinuationItems(mData, sections);
        const extraPages = Math.ceil(contItems.length / QC_EXTRA_ITEMS_PER_PAGE);
        for (let p = 0; p < extraPages; p++) {
          const contRendered = renderQcContinuationPage(mData, contItems, p, extraPages);
          cards.push(
            makeCardRecord(
              `mgr-mod-${mData.managerId}-cont-${p}`,
              `${numPrefix}_${slug}_okk_${p + 2}_${dateStamp}`,
              `${numPrefix} ${mData.managerName} · ${L.qcScoreLabel} (${p + 2}/${extraPages + 1})`,
              L.qcRulesTitle,
              'qc',
              contRendered
            )
          );
        }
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
  const margin = 10;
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
