import { forwardRef } from 'react';
import { Calendar, ChevronDown, ChevronRight, GitBranch, MessageSquareQuote } from 'lucide-react';
import {
  formatPercent,
  type CategoryColorTheme,
  type SemanticTreeCategory,
  type SemanticTreeSubcategory,
} from './types';

export function DeltaBadge({ delta }: { delta: number | null | undefined }) {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return null;
  const rounded = Math.round(delta * 10) / 10;
  if (rounded === 0) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium tabular-nums bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 shrink-0">
        0%
      </span>
    );
  }
  const isUp = rounded > 0;
  const cls = isUp
    ? 'bg-rose-50 text-rose-700 border-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900/60'
    : 'bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900/60';
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold tabular-nums shrink-0 ${cls}`}
    >
      {isUp ? `↑ +${formatPercent(rounded)}%` : `↓ ${formatPercent(rounded)}%`}
    </span>
  );
}

interface RootTreeNodeProps {
  title: string;
  count: number;
  unitLabel: string;
  dateRangeLabel?: string;
  categoriesCount: number;
  categoriesLabel: string;
}

export const RootTreeNode = forwardRef<HTMLDivElement, RootTreeNodeProps>(function RootTreeNode(
  { title, count, unitLabel, dateRangeLabel, categoriesCount, categoriesLabel },
  ref
) {
  return (
    <div
      ref={ref}
      data-node-card="true"
      className="relative w-[224px] rounded-2xl bg-white dark:bg-slate-900 border-2 border-indigo-200 dark:border-indigo-500/40 shadow-[0_6px_24px_-8px_rgba(79,70,229,0.22)] dark:shadow-[0_6px_24px_-8px_rgba(0,0,0,0.55)] p-4 select-none"
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shrink-0 shadow-sm">
          <GitBranch size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-semibold text-slate-900 dark:text-slate-50 leading-snug">
            {title}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60">
              {count} {unitLabel}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {categoriesCount} {categoriesLabel}
            </span>
          </div>
        </div>
      </div>

      {dateRangeLabel && (
        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          <Calendar size={12} className="shrink-0 text-indigo-500/80" />
          <span className="truncate">{dateRangeLabel}</span>
        </div>
      )}

      {/* Right output port */}
      <span
        aria-hidden="true"
        className="w-2.5 h-2.5 rounded-full bg-indigo-500 border-2 border-white dark:border-slate-900 absolute -right-[5px] top-1/2 -translate-y-1/2 shadow-sm"
      />
    </div>
  );
});

interface CategoryTreeNodeProps {
  category: SemanticTreeCategory;
  color: CategoryColorTheme;
  isExpanded: boolean;
  isHovered: boolean;
  onToggle: () => void;
  onHoverChange: (hovered: boolean) => void;
}

export const CategoryTreeNode = forwardRef<HTMLDivElement, CategoryTreeNodeProps>(
  function CategoryTreeNode(
    { category, color, isExpanded, isHovered, onToggle, onHoverChange },
    ref
  ) {
    const childCount = category.subcategories?.length ?? 0;

    return (
      <div
        ref={ref}
        data-node-card="true"
        onMouseEnter={() => onHoverChange(true)}
        onMouseLeave={() => onHoverChange(false)}
        onClick={childCount > 0 ? onToggle : undefined}
        role={childCount > 0 ? 'button' : undefined}
        tabIndex={childCount > 0 ? 0 : undefined}
        onKeyDown={(e) => {
          if (childCount > 0 && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onToggle();
          }
        }}
        className={`relative w-[276px] rounded-xl bg-white dark:bg-slate-900 border transition-all duration-150 select-none ${
          isHovered
            ? 'border-slate-300 dark:border-slate-600 shadow-md -translate-y-0.5'
            : 'border-slate-200/90 dark:border-slate-800 shadow-[0_3px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_4px_16px_-6px_rgba(0,0,0,0.45)]'
        } ${color.borderHover} ${childCount > 0 ? 'cursor-pointer' : ''}`}
      >
        {/* Left colored accent bar */}
        <span
          aria-hidden="true"
          className={`absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full ${color.accentBar}`}
        />

        <div className="pl-4 pr-3.5 py-3">
          <div className="flex items-start justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
              {category.title}
            </h4>
            <span
              className={`text-[15px] font-bold tabular-nums leading-none shrink-0 ${color.badgeText}`}
            >
              {formatPercent(category.percent)}%
            </span>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${color.softBg}`}
              >
                {category.count}
              </span>
              <DeltaBadge delta={category.deltaPercent} />
            </div>
          </div>

          {/* Slim progress bar */}
          <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${color.barFill}`}
              style={{ width: `${Math.min(100, Math.max(0, category.percent))}%` }}
            />
          </div>
        </div>

        {/* Interactive right-edge expand/collapse connector pill */}
        {childCount > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            aria-label={isExpanded ? 'Collapse branch' : 'Expand branch'}
            className={`absolute -right-[22px] top-1/2 -translate-y-1/2 h-6 min-w-[38px] px-1.5 rounded-full border text-[10px] font-semibold tabular-nums inline-flex items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer z-10 ${
              isExpanded
                ? color.portActive
                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-indigo-400 dark:hover:border-indigo-400'
            }`}
          >
            <span>{childCount}</span>
            {isExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
        )}
      </div>
    );
  }
);

interface SubcategoryTreeNodeProps {
  subcategory: SemanticTreeSubcategory;
  color: CategoryColorTheme;
  isSelected: boolean;
  isHovered: boolean;
  onSelect: () => void;
  onHoverChange: (hovered: boolean) => void;
}

export const SubcategoryTreeNode = forwardRef<HTMLButtonElement, SubcategoryTreeNodeProps>(
  function SubcategoryTreeNode(
    { subcategory, color, isSelected, isHovered, onSelect, onHoverChange },
    ref
  ) {
    const exampleCount = subcategory.examples?.length ?? 0;

    return (
      <button
        ref={ref}
        type="button"
        data-node-card="true"
        onMouseEnter={() => onHoverChange(true)}
        onMouseLeave={() => onHoverChange(false)}
        onClick={onSelect}
        className={`relative w-[256px] text-left rounded-xl bg-white dark:bg-slate-900 border transition-all duration-150 cursor-pointer select-none ${
          isSelected
            ? 'border-indigo-500 ring-2 ring-indigo-500/20 shadow-md'
            : isHovered
              ? 'border-slate-300 dark:border-slate-600 shadow-md -translate-y-0.5'
              : 'border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.1)] dark:shadow-[0_3px_12px_-5px_rgba(0,0,0,0.4)]'
        } ${color.borderHover}`}
      >
        <span
          aria-hidden="true"
          className={`absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full opacity-75 ${color.accentBar}`}
        />

        <div className="pl-3.5 pr-3 py-2.5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12.5px] font-medium text-slate-800 dark:text-slate-100 leading-snug line-clamp-2">
              {subcategory.title}
            </span>
            <span className="text-[12px] font-semibold tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
              {formatPercent(subcategory.percent)}%
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                {subcategory.count}
              </span>
              <DeltaBadge delta={subcategory.deltaPercent} />
            </div>

            {exampleCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                <MessageSquareQuote size={11} />
                {exampleCount}
              </span>
            )}
          </div>

          <div className="mt-2 h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full opacity-80 transition-all duration-300 ${color.barFill}`}
              style={{ width: `${Math.min(100, Math.max(0, subcategory.percent))}%` }}
            />
          </div>
        </div>
      </button>
    );
  }
);
