import { useState, useRef, useEffect, ReactNode } from 'react';
import { ChevronDown, Search, Check } from 'lucide-react';
import { MultiSelectOption } from '../types/filters';
import { useLanguage } from '../../i18n/LanguageContext';

export interface MultiSelectDropdownProps {
  label: string;
  placeholder: string;
  options: MultiSelectOption[];
  selectedIds: number[];
  onChange: (ids: number[]) => void;
  prefix?: string;
  icon?: ReactNode;
}

export default function MultiSelectDropdown({
  label,
  placeholder,
  options,
  selectedIds,
  onChange,
  prefix = '',
  icon,
}: MultiSelectDropdownProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = options.filter((o) =>
    o.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const toggleId = (id: number) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const selectAllFiltered = () => {
    const next = Array.from(new Set([...selectedIds, ...filtered.map((o) => o.id)]));
    onChange(next);
  };

  const clearAll = () => {
    onChange([]);
  };

  const hasSelection = selectedIds.length > 0;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`h-9 px-3 rounded-lg border text-[13px] font-medium flex items-center gap-2 transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-indigo-500 ${
          hasSelection
            ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
        }`}
      >
        {icon && <span className="shrink-0 opacity-75">{icon}</span>}
        <span className="whitespace-nowrap tabular-nums">
          {hasSelection ? `${label} (${selectedIds.length})` : placeholder}
        </span>
        {hasSelection && (
          <span
            onClick={(e) => {
              e.stopPropagation();
              clearAll();
            }}
            aria-label={t('reset')}
            className="w-4 h-4 rounded-full bg-indigo-600 text-white text-xs leading-none font-semibold inline-flex items-center justify-center hover:bg-rose-500 transition-colors shrink-0"
          >
            ×
          </span>
        )}
        <ChevronDown
          size={14}
          className={`opacity-60 transition-transform shrink-0 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="absolute z-50 mt-1.5 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl p-2.5 space-y-2 animate-in fade-in-50">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('search_placeholder_short')}
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-indigo-500 text-slate-800 dark:text-slate-200"
            />
          </div>

          <div className="flex items-center justify-between text-xs px-1 text-slate-500">
            <button
              type="button"
              onClick={selectAllFiltered}
              className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer tabular-nums"
            >
              {t('select_all')} ({filtered.length})
            </button>
            {hasSelection && (
              <button
                type="button"
                onClick={clearAll}
                className="text-rose-500 hover:underline cursor-pointer"
              >
                {t('reset')}
              </button>
            )}
          </div>

          <div className="max-h-48 overflow-y-auto space-y-0.5 pr-1">
            {filtered.length === 0 ? (
              <div className="text-center py-3 text-xs text-slate-400">
                {t('not_found')}
              </div>
            ) : (
              filtered.map((item) => {
                const checked = selectedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleId(item.id)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-left text-slate-700 dark:text-slate-200 cursor-pointer select-none"
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        checked
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                      }`}
                    >
                      {checked && <Check size={11} strokeWidth={2.5} />}
                    </span>
                    <span className="truncate">
                      {prefix}
                      {item.name}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
