import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search } from 'lucide-react';

export interface PickerOption {
  value: string;
  label: string;
  group: string;
  meta?: string;
  description?: string;
  disabled?: boolean;
}

export interface FieldOptionPickerProps {
  value: string;
  onChange: (option: PickerOption) => void;
  options: PickerOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  fallbackLabel?: string;
  footerAction?: { label: string; onClick: () => void };
  className?: string;
  ariaLabel?: string;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

const MENU_GAP = 6;
const VIEWPORT_PADDING = 12;
const PREFERRED_MAX_HEIGHT = 320;
const MIN_OPEN_HEIGHT = 180;

export default function FieldOptionPicker({
  value,
  onChange,
  options,
  placeholder = 'Выберите...',
  searchPlaceholder = 'Поиск...',
  emptyText = 'Ничего не найдено',
  fallbackLabel,
  footerAction,
  className = '',
  ariaLabel,
}: FieldOptionPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const groupedOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? options.filter((opt) => {
          return (
            opt.label.toLowerCase().includes(q) ||
            opt.group.toLowerCase().includes(q) ||
            (opt.meta || '').toLowerCase().includes(q) ||
            (opt.description || '').toLowerCase().includes(q)
          );
        })
      : options;

    const groups: Array<{ name: string; items: PickerOption[] }> = [];
    const indexByName = new Map<string, number>();

    for (const opt of filtered) {
      const idx = indexByName.get(opt.group);
      if (idx === undefined) {
        indexByName.set(opt.group, groups.length);
        groups.push({ name: opt.group, items: [opt] });
      } else {
        groups[idx].items.push(opt);
      }
    }

    return groups;
  }, [options, query]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const width = Math.min(Math.max(rect.width, 260), vw - VIEWPORT_PADDING * 2);
    const left = Math.min(
      Math.max(VIEWPORT_PADDING, rect.left),
      Math.max(VIEWPORT_PADDING, vw - width - VIEWPORT_PADDING)
    );

    const spaceBelow = vh - rect.bottom - MENU_GAP - VIEWPORT_PADDING;
    const spaceAbove = rect.top - MENU_GAP - VIEWPORT_PADDING;
    const flipUp = spaceBelow < Math.min(PREFERRED_MAX_HEIGHT, 260) && spaceAbove > spaceBelow;

    if (flipUp) {
      setPosition({
        bottom: vh - rect.top + MENU_GAP,
        left,
        width,
        maxHeight: Math.max(MIN_OPEN_HEIGHT, Math.min(PREFERRED_MAX_HEIGHT, spaceAbove)),
      });
    } else {
      setPosition({
        top: rect.bottom + MENU_GAP,
        left,
        width,
        maxHeight: Math.max(MIN_OPEN_HEIGHT, Math.min(PREFERRED_MAX_HEIGHT, spaceBelow)),
      });
    }
  }, []);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    setQuery('');
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const rafId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      closeMenu(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
      }
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition, closeMenu]);

  const displayLabel = selectedOption?.label || fallbackLabel || '';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? closeMenu(false) : setOpen(true))}
        className={`ui-control w-full px-3 inline-flex items-center justify-between gap-2 text-left cursor-pointer focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none transition-colors ${
          open ? 'ring-2 ring-indigo-500/40 border-indigo-500' : ''
        } ${className}`}
      >
        <span
          className={`truncate ${
            displayLabel
              ? 'text-slate-900 dark:text-slate-100'
              : 'text-slate-400 dark:text-slate-500'
          }`}
        >
          {displayLabel || placeholder}
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {selectedOption?.meta && (
            <span className="text-xs text-slate-400 dark:text-slate-500 font-normal">
              {selectedOption.meta}
            </span>
          )}
          <ChevronDown
            size={14}
            className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {open &&
        position &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: position.top,
              bottom: position.bottom,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              zIndex: 9999,
            }}
            className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/10 dark:shadow-black/40 overflow-hidden"
          >
            {/* Sticky search input */}
            <div className="p-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full h-8 pl-8 pr-3 rounded-lg text-[13px] bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Grouped options list */}
            <div className="overflow-y-auto flex-1 py-1">
              {groupedOptions.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {emptyText}
                </div>
              ) : (
                groupedOptions.map((group) => (
                  <div key={group.name} className="mb-1 last:mb-0">
                    <div className="sticky top-0 z-10 px-3 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/95 dark:bg-slate-800/95 backdrop-blur-sm border-y border-slate-100/80 dark:border-slate-800 first:border-t-0">
                      {group.name}
                    </div>
                    <div className="px-1 py-0.5 space-y-0.5">
                      {group.items.map((opt) => {
                        const isSelected = opt.value === value;
                        const isDisabled = Boolean(opt.disabled && !isSelected);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            disabled={isDisabled}
                            onClick={() => {
                              if (isDisabled) return;
                              onChange(opt);
                              closeMenu(true);
                            }}
                            className={`w-full px-2.5 py-2 rounded-lg text-left flex items-start justify-between gap-2 transition-colors ${
                              isSelected
                                ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 cursor-pointer'
                                : isDisabled
                                  ? 'opacity-45 cursor-not-allowed text-slate-500 dark:text-slate-400'
                                  : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 cursor-pointer'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[13px] font-medium truncate">
                                  {opt.label}
                                </span>
                                {opt.meta && (
                                  <span className="text-xs text-slate-400 dark:text-slate-500 shrink-0 font-normal">
                                    {opt.meta}
                                  </span>
                                )}
                              </div>
                              {opt.description && (
                                <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {opt.description}
                                </div>
                              )}
                            </div>
                            {isSelected && (
                              <Check
                                size={14}
                                className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Optional footer action */}
            {footerAction && (
              <div className="p-1.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    closeMenu(false);
                    footerAction.onClick();
                  }}
                  className="w-full h-8 px-2.5 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus size={13} />
                  <span>{footerAction.label.replace(/^\+\s*/, '')}</span>
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
