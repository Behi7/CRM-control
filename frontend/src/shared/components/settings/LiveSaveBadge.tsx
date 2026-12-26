import { Zap } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';

export interface LiveSaveBadgeProps {
  label?: string;
  className?: string;
}

export default function LiveSaveBadge({ label, className = '' }: LiveSaveBadgeProps) {
  const { t } = useLanguage();

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0 ${className}`}
    >
      <Zap size={11} className="text-emerald-500 shrink-0" />
      <span>{label || t('settings_live_save')}</span>
    </span>
  );
}
