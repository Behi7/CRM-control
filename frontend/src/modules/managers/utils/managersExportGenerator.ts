import {
  buildPdfFileName,
  downloadAllCards,
  exportCardsToPdf,
  generateExportCards,
} from './export/exportRunner';
import {
  ExportFormat,
  ExportGenerationOptions,
  ExportPreset,
  getDefaultPreset,
} from './export/types';

export * from './export/types';
export * from './export/reportData';
export * from './export/exportRunner';

export type ManagersExportFormat = ExportFormat;
export type ManagersExportOptions = ExportGenerationOptions;

/**
 * Backwards-compatible wrapper that renders individual Telegram-ready cards
 * (no giant stitched strips, no ZIP archives) and downloads them or exports a multi-page A4 PDF.
 */
export async function exportManagersDossierReport(
  format: ManagersExportFormat,
  options: ManagersExportOptions
): Promise<void> {
  if (!options.managers.length) return;

  const preset: ExportPreset =
    options.preset ?? getDefaultPreset(options.managers.length);

  const cards = await generateExportCards({
    ...options,
    preset,
    format,
  });
  if (!cards.length) return;

  if (format === 'pdf') {
    const fileName = buildPdfFileName(options.accountName, preset, cards.length);
    exportCardsToPdf(cards, fileName);
    return;
  }

  await downloadAllCards(cards, format);
}
