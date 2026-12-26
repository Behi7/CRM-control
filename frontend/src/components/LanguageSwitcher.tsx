import { useLanguage } from '../i18n/LanguageContext';
import { Globe } from 'lucide-react';
import { cn } from '../lib/utils';

interface LanguageSwitcherProps {
  className?: string;
  showIcon?: boolean;
}

export default function LanguageSwitcher({ className = '', showIcon = false }: LanguageSwitcherProps) {
  const { lang, setLang } = useLanguage();

  return (
    <div
      className={cn(
        'h-8 inline-flex items-center rounded-lg p-0.5 bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/60 text-xs font-medium',
        className,
      )}
    >
      {showIcon && <Globe size={13} className="ml-1.5 mr-0.5 text-slate-500 dark:text-slate-400" />}
      <button
        type="button"
        onClick={() => setLang('ru')}
        className={cn(
          'h-full px-2 rounded-md transition-colors cursor-pointer',
          lang === 'ru'
            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm font-medium'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
        )}
      >
        RU
      </button>
      <button
        type="button"
        onClick={() => setLang('uz')}
        className={cn(
          'h-full px-2 rounded-md transition-colors cursor-pointer',
          lang === 'uz'
            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm font-medium'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
        )}
      >
        UZ
      </button>
    </div>
  );
}
