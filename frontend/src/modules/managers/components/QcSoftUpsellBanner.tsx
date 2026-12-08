import { ArrowRight, Lock } from 'lucide-react';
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
      className={`rounded-lg border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/80 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2.5 ${
        compact ? 'px-3 py-2.5' : 'px-4 py-3'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div
          className={`rounded-md bg-slate-200/60 dark:bg-slate-700/60 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 ${
            compact ? 'w-7 h-7' : 'w-8 h-8'
          }`}
        >
          <Lock size={compact ? 13 : 15} className="text-indigo-500/80 dark:text-indigo-400/80" />
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
          {t('mgr_qc_upsell_text')}
        </p>
      </div>

      {onOpenQc && (
        <button
          type="button"
          onClick={onOpenQc}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
        >
          <span>{t('mgr_qc_upsell_more')}</span>
          <ArrowRight size={12} className="text-slate-400" />
        </button>
      )}
    </div>
  );
}
