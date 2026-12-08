import { ArrowRight, Headphones, Lock } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';

interface QcSoftUpsellBannerProps {
  onOpenQc?: () => void;
  compact?: boolean;
}

export default function QcSoftUpsellBanner({
  onOpenQc,
  compact = false,
}: QcSoftUpsellBannerProps) {
  const { t } = useLanguage();

  return (
    <div
      className={`rounded-xl border border-indigo-200/60 dark:border-indigo-900/40 bg-indigo-50/40 dark:bg-indigo-950/20 flex flex-wrap items-center justify-between gap-3 ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div
          className={`rounded-lg bg-indigo-100/80 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0 ${
            compact ? 'w-7 h-7' : 'w-8 h-8'
          }`}
        >
          {compact ? <Lock size={14} /> : <Headphones size={16} />}
        </div>
        <p
          className={`text-slate-700 dark:text-slate-200 leading-snug ${
            compact ? 'text-xs' : 'text-[13px]'
          }`}
        >
          {t('mgr_qc_upsell_text')}
        </p>
      </div>

      {onOpenQc && (
        <button
          type="button"
          onClick={onOpenQc}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-xs font-medium text-indigo-700 dark:text-indigo-300 transition-colors cursor-pointer shrink-0"
        >
          <span>{t('mgr_qc_upsell_more')}</span>
          <ArrowRight size={13} />
        </button>
      )}
    </div>
  );
}
