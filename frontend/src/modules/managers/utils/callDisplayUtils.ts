import { TranslationKey } from '../../../i18n/translations';

type TranslateFn = (key: TranslationKey) => string;

export function isInboundCall(dir: string | null | undefined): boolean {
  const norm = (dir || '').toLowerCase();
  return norm.includes('in') || norm.includes('вх');
}

export function getCallDirectionMeta(dir: string | null | undefined, t: TranslateFn) {
  const isIn = isInboundCall(dir);
  return {
    isIn,
    label: isIn ? t('qc_dir_in') : t('qc_dir_out'),
  };
}

export function getScoreBadgeColor(score: number): string {
  if (score >= 75) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60';
  }
  if (score >= 50) {
    return 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60';
  }
  return 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60';
}

export function getNonQcStatusLabel(status: string | null | undefined, t: TranslateFn): string {
  const s = (status || '').toLowerCase();
  if (s === 'missed' || s === 'no_answer' || s === 'skipped_not_answered') {
    return t('mgr_nonqc_missed');
  }
  if (s === 'skipped_duration' || s === 'too_short' || s === 'skipped') {
    return t('mgr_nonqc_short');
  }
  if (s === 'pending' || s === 'processing') {
    return t('mgr_nonqc_processing');
  }
  if (s === 'skipped_no_audio') {
    return t('mgr_nonqc_no_audio');
  }
  return t('mgr_nonqc_recorded');
}

export function getQcSkipStatusLabel(
  status: string | null | undefined,
  skipReason: string | null | undefined,
  t: TranslateFn,
  compactPending = false
): string {
  const s = (status || '').toLowerCase();
  if (s === 'skipped_duration') {
    return t('qc_status_skipped_duration');
  }
  if (s === 'skipped_historical') {
    return t('qc_status_skipped_historical');
  }
  if (s === 'skipped_no_audio') {
    return t('qc_status_skipped_no_audio');
  }
  if (s === 'failed') {
    return t('qc_status_failed');
  }
  if (s === 'pending' || s === 'processing') {
    return compactPending ? t('qc_status_pending_short') : t('qc_status_pending_badge');
  }
  if (s === 'missed' || s === 'no_answer' || s === 'skipped_not_answered') {
    return skipReason || t('qc_status_skipped_not_answered');
  }
  return skipReason || t('qc_status_skipped_generic');
}
