import { Lock, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface SidebarNavItemProps {
  icon: LucideIcon;
  label: string;
  active: boolean;
  collapsed: boolean;
  locked?: boolean;
  proBadge?: string;
  badgeCount?: number;
  title?: string;
  onClick: () => void;
}

export default function SidebarNavItem({
  icon: Icon,
  label,
  active,
  collapsed,
  locked = false,
  proBadge,
  badgeCount,
  title,
  onClick,
}: SidebarNavItemProps) {
  const hasBadge = typeof badgeCount === 'number' && badgeCount > 0;
  const resolvedTitle = title ?? (locked && proBadge ? `${label} (${proBadge})` : label);

  const stateClasses = locked
    ? active
      ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-medium'
      : 'text-slate-400 dark:text-slate-500 opacity-75 hover:opacity-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 font-medium'
    : active
    ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-medium'
    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white font-medium';

  const iconClasses = locked
    ? 'text-slate-400 dark:text-slate-500'
    : active
    ? 'text-indigo-600 dark:text-indigo-400'
    : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300';

  return (
    <button
      type="button"
      onClick={onClick}
      title={resolvedTitle}
      className={cn(
        'group relative cursor-pointer transition-colors shrink-0',
        collapsed
          ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-lg'
          : 'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-left',
        stateClasses,
      )}
    >
      <Icon
        size={collapsed ? 18 : 17}
        className={cn('shrink-0 transition-colors', iconClasses)}
      />

      {collapsed && locked && (
        <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center">
          <Lock size={8} />
        </span>
      )}

      {collapsed && hasBadge && (
        <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
      )}

      {!collapsed && (
        <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
          <span className="truncate">{label}</span>

          {locked && proBadge && (
            <span className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/80 dark:border-slate-700/80 text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0">
              <Lock size={9} />
              <span>{proBadge}</span>
            </span>
          )}

          {!locked && hasBadge && (
            <span className="bg-red-500 text-white text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-full leading-none shrink-0">
              {badgeCount}
            </span>
          )}
        </div>
      )}
    </button>
  );
}
