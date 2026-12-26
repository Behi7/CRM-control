import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import ModalPortal from '../ModalPortal';

export interface SettingsModalShellProps {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel?: string;
  headerRight?: ReactNode;
  footer?: ReactNode;
  sizeClassName?: string;
  bodyClassName?: string;
  children: ReactNode;
}

export default function SettingsModalShell({
  icon,
  title,
  subtitle,
  onClose,
  closeLabel = 'Close',
  headerRight,
  footer,
  sizeClassName = 'max-w-5xl xl:max-w-6xl h-[92vh] max-h-[880px]',
  bodyClassName = 'flex-1 min-h-0 flex flex-col overflow-hidden',
  children,
}: SettingsModalShellProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-hidden"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className={`bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full flex flex-col border border-slate-200/80 dark:border-slate-800 overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${sizeClassName}`}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          {/* Header */}
          <div className="px-6 py-4 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                {icon}
              </div>
              <div className="min-w-0">
                <h2 className="font-semibold text-base text-slate-900 dark:text-slate-50 leading-tight truncate">
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {headerRight}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                aria-label={closeLabel}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className={bodyClassName}>{children}</div>

          {/* Optional Footer */}
          {footer && (
            <div className="px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
              {footer}
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
