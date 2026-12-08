import { Filter, Users, Tag as TagIcon, Check, X } from 'lucide-react';
import { useFilterContext } from '../context/FilterContext';
import { useLanguage } from '../../i18n/LanguageContext';
import MultiSelectDropdown from './MultiSelectDropdown';
import { ReactNode } from 'react';
import { DatePreset } from '../types/filters';

interface FilterBarProps {
  showStatus?: boolean;
  showManagers?: boolean;
  showTags?: boolean;
  className?: string;
  children?: ReactNode;
  extraBadges?: ReactNode;
  onApplyExtra?: () => void;
  onResetExtra?: () => void;
  isExtraDirty?: boolean;
}

export default function FilterBar({
  showStatus = true,
  showManagers = true,
  showTags = true,
  className = '',
  children,
  extraBadges,
  onApplyExtra,
  onResetExtra,
  isExtraDirty = false,
}: FilterBarProps) {
  const { t } = useLanguage();
  const {
    pipelineId,
    setPipelineId,
    pipelines,
    selectedStatus,
    setSelectedStatus,
    selectedManagers,
    setSelectedManagers,
    managers,
    selectedTags,
    setSelectedTags,
    tags,
    datePreset,
    setDatePreset,
    dateFrom,
    dateTo,
    setCustomDates,
    applyFilters,
    resetFilters,
    isDirty,
  } = useFilterContext();

  const datePresets: { id: DatePreset; label: string }[] = [
    { id: 'all', label: t('preset_all') },
    { id: 'today', label: t('preset_today') },
    { id: 'yesterday', label: t('preset_yesterday') },
    { id: '7days', label: t('preset_7days') },
    { id: '30days', label: t('preset_30days') },
    { id: 'thismonth', label: t('preset_thismonth') },
    { id: 'custom', label: t('preset_custom') },
  ];

  const dirty = isDirty || isExtraDirty;

  return (
    <div className={`ui-card p-4 space-y-3 ${className}`}>
      {/* Row 1: Core & Module-specific Filter Controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        <Filter size={15} className="text-slate-400 shrink-0" />

        {/* Pipeline selector */}
        <select
          value={pipelineId ? String(pipelineId) : 'all'}
          onChange={(e) => {
            const val = e.target.value;
            const nextPipelineId = val === 'all' || !val ? null : parseInt(val, 10);
            setPipelineId(nextPipelineId);
          }}
          className="ui-control px-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
        >
          <option value="all">{t('pipeline_all')}</option>
          {pipelines.map((p) => (
            <option key={p.id} value={p.id}>
              {t('pipeline')}: {p.name}
            </option>
          ))}
        </select>

        {/* Deal status selector */}
        {showStatus && (
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="ui-control px-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
          >
            <option value="all">{t('status_all')}</option>
            <option value="won">{t('status_won')}</option>
            <option value="lost">{t('status_lost')}</option>
            <option value="open">{t('status_open')}</option>
          </select>
        )}

        {/* Multi-select Managers */}
        {showManagers && (
          <MultiSelectDropdown
            label={t('filter_managers_label')}
            placeholder={t('filter_managers_all')}
            options={managers}
            selectedIds={selectedManagers}
            icon={<Users size={14} />}
            onChange={(nextIds) => setSelectedManagers(nextIds)}
          />
        )}

        {/* Multi-select Tags */}
        {showTags && (
          <MultiSelectDropdown
            label={t('filter_tags_label')}
            placeholder={t('filter_tags_all')}
            options={tags}
            selectedIds={selectedTags}
            prefix="#"
            icon={<TagIcon size={14} />}
            onChange={(nextIds) => setSelectedTags(nextIds)}
          />
        )}

        {/* Optional Module-specific Extra Filters */}
        {children}
      </div>

      {/* Row 2: Period Presets + Custom Dates & Reset/Apply Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex flex-wrap items-center gap-0.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg">
            {datePresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setDatePreset(preset.id)}
                className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  datePreset === preset.id
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setCustomDates(e.target.value, dateTo)}
                className="ui-control px-2.5 tabular-nums focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <span className="text-slate-400 text-xs">—</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setCustomDates(dateFrom, e.target.value)}
                className="ui-control px-2.5 tabular-nums focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              resetFilters();
              onResetExtra?.();
            }}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <X size={14} />
            <span>{t('reset')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              applyFilters();
              onApplyExtra?.();
            }}
            className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Check size={14} />
            <span>{t('filter_apply')}</span>
            {dirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0" />}
          </button>
        </div>
      </div>

      {/* Active multi-select chips */}
      {(selectedManagers.length > 0 || selectedTags.length > 0 || Boolean(extraBadges)) && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
          {selectedManagers.map((id) => {
            const m = managers.find((x) => x.id === id);
            if (!m) return null;
            return (
              <span
                key={`m-${id}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-xs font-medium"
              >
                <Users size={12} className="text-slate-400" />
                <span>{m.name}</span>
                <button
                  type="button"
                  onClick={() => setSelectedManagers(selectedManagers.filter((x) => x !== id))}
                  className="text-slate-400 hover:text-rose-500 cursor-pointer"
                  aria-label={t('reset')}
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
          {selectedTags.map((id) => {
            const tg = tags.find((x) => x.id === id);
            if (!tg) return null;
            return (
              <span
                key={`t-${id}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 text-xs font-medium"
              >
                <span>#{tg.name}</span>
                <button
                  type="button"
                  onClick={() => setSelectedTags(selectedTags.filter((x) => x !== id))}
                  className="text-indigo-400 hover:text-rose-500 cursor-pointer"
                  aria-label={t('reset')}
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
          {extraBadges}
        </div>
      )}
    </div>
  );
}
