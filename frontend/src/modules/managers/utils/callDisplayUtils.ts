export function isInboundCall(dir: string | null | undefined): boolean {
  const norm = (dir || '').toLowerCase();
  return norm.includes('in') || norm.includes('вх');
}

export function getCallDirectionMeta(dir: string | null | undefined, lang: string) {
  const isIn = isInboundCall(dir);
  return {
    isIn,
    label: isIn
      ? lang === 'uz'
        ? 'Kiruvchi'
        : 'Входящий'
      : lang === 'uz'
      ? 'Chiquvchi'
      : 'Исходящий',
  };
}

export function getScoreBadgeColor(score: number): string {
  if (score >= 75) {
    return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
  }
  if (score >= 50) {
    return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30';
  }
  return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30';
}

export function getNonQcStatusLabel(status: string | null | undefined, lang: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'missed' || s === 'no_answer' || s === 'skipped_not_answered') {
    return lang === 'uz' ? 'Javobsiz' : 'Пропущен';
  }
  if (s === 'skipped_duration' || s === 'too_short' || s === 'skipped') {
    return lang === 'uz' ? 'Qisqa' : 'Короткий';
  }
  if (s === 'pending' || s === 'processing') {
    return lang === 'uz' ? 'Tahlilda' : 'В обработке';
  }
  if (s === 'skipped_no_audio') {
    return lang === 'uz' ? 'Audiosiz' : 'Без аудио';
  }
  return lang === 'uz' ? 'Saqlangan' : 'Записан';
}

export function getQcSkipStatusLabel(
  status: string | null | undefined,
  skipReason: string | null | undefined,
  lang: string,
  compactPending = false
): string {
  const s = (status || '').toLowerCase();
  if (s === 'skipped_duration') {
    return lang === 'uz' ? 'Avto-tahlil oralig‘ida emas' : 'Вне авто-анализа';
  }
  if (s === 'pending' || s === 'processing') {
    if (compactPending) {
      return lang === 'uz' ? 'Kutilmoqda' : 'В очереди';
    }
    return lang === 'uz' ? 'Tahlil kutilmoqda...' : 'В очереди анализа...';
  }
  if (s === 'missed' || s === 'no_answer' || s === 'skipped_not_answered') {
    return skipReason || (lang === 'uz' ? 'Javobsiz' : 'Пропущен');
  }
  return skipReason || (lang === 'uz' ? "O'tkazib yuborilgan" : 'Пропущен');
}
