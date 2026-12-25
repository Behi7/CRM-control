import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Clock, ExternalLink, MessageSquareQuote, User, X } from 'lucide-react';
import { DeltaBadge } from './SemanticTreeNodes';
import {
  formatDateTime,
  formatPercent,
  type CategoryColorTheme,
  type SemanticTreeCategory,
  type SemanticTreeExample,
  type SemanticTreeSubcategory,
} from './types';

interface SemanticTreeDrawerProps {
  category: SemanticTreeCategory;
  subcategory: SemanticTreeSubcategory;
  color: CategoryColorTheme;
  isUz: boolean;
  isOverlayOpen?: boolean;
  onClose: () => void;
  onExampleClick?: (example: SemanticTreeExample) => void;
}

export default function SemanticTreeDrawer({
  category,
  subcategory,
  color,
  isUz,
  isOverlayOpen = false,
  onClose,
  onExampleClick,
}: SemanticTreeDrawerProps) {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isOverlayOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, isOverlayOpen]);

  const examples = subcategory.examples ?? [];

  const scoreBadgeClass = (score: number) => {
    if (score >= 80) {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900/60';
    }
    if (score >= 50) {
      return 'bg-amber-50 text-amber-700 border-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900/60';
    }
    return 'bg-rose-50 text-rose-700 border-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900/60';
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={subcategory.title}
        className="relative z-10 w-full max-w-lg h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1.5">
              <span className={`w-2 h-2 rounded-full shrink-0 ${color.accentBar}`} />
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                {category.title}
              </span>
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50 leading-snug">
              {subcategory.title}
            </h3>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${color.softBg}`}
              >
                {subcategory.count} · {formatPercent(subcategory.percent)}%
              </span>
              <DeltaBadge delta={subcategory.deltaPercent} />
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isUz ? 'Yopish' : 'Закрыть'}
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Subheader count */}
        <div className="px-5 py-2.5 bg-slate-50/70 dark:bg-slate-800/30 border-b border-slate-200/70 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <MessageSquareQuote size={14} className="text-slate-400" />
          <span className="tabular-nums">
            {isUz ? `Misollar: ${examples.length}` : `Примеры из звонков: ${examples.length}`}
          </span>
        </div>

        {/* Scrollable Examples List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {examples.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-[13px]">
              {isUz ? 'Misollar topilmadi' : 'Для этой подтемы пока нет примеров'}
            </div>
          ) : (
            examples.map((ex, idx) => {
              const clickable = Boolean(onExampleClick && ex.callId);
              const body = (
                <>
                  <p className="text-[13px] text-slate-800 dark:text-slate-200 leading-relaxed">
                    «{ex.text}»
                  </p>
                  <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {ex.managerName && (
                      <span className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300">
                        <User size={11} />
                        {ex.managerName}
                      </span>
                    )}
                    {ex.callDate && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock size={11} />
                        {formatDateTime(ex.callDate, isUz)}
                      </span>
                    )}
                    {ex.score !== null && ex.score !== undefined && (
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded border font-semibold tabular-nums ${scoreBadgeClass(
                          ex.score
                        )}`}
                      >
                        {isUz ? 'Ball' : 'Балл'}: {ex.score}
                      </span>
                    )}
                    {clickable && (
                      <span className="ml-auto inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium">
                        <span>{isUz ? "Qo'ng'iroqni ochish" : 'Открыть звонок'}</span>
                        <ExternalLink size={11} />
                      </span>
                    )}
                  </div>
                </>
              );

              return clickable ? (
                <button
                  key={`${ex.itemId}-${idx}`}
                  type="button"
                  onClick={() => onExampleClick?.(ex)}
                  className="w-full text-left p-3.5 rounded-xl bg-slate-50/60 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-600 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/25 transition-colors cursor-pointer"
                >
                  {body}
                </button>
              ) : (
                <div
                  key={`${ex.itemId}-${idx}`}
                  className="p-3.5 rounded-xl bg-slate-50/60 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800"
                >
                  {body}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>,
    document.body
  );
}
