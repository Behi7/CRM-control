import { Check, GitBranch, Loader2 } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import ToggleSwitch from './ToggleSwitch';

export interface PipelineOption {
  id: number;
  name: string;
}

export interface PipelineToggleGridProps {
  pipelines: PipelineOption[];
  disabledPipelineIds: number[];
  onDisabledPipelineIdsChange: (ids: number[]) => void;
  variant?: 'card' | 'chip';
  loading?: boolean;
  label?: string;
  description?: string;
  emptyText?: string;
  loadingText?: string;
  className?: string;
}

export default function PipelineToggleGrid({
  pipelines,
  disabledPipelineIds,
  onDisabledPipelineIdsChange,
  variant = 'card',
  loading = false,
  label,
  description,
  emptyText,
  loadingText,
  className = '',
}: PipelineToggleGridProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  const handleToggle = (pipeId: number, active: boolean) => {
    if (active) {
      onDisabledPipelineIdsChange(disabledPipelineIds.filter((id) => id !== pipeId));
    } else if (!disabledPipelineIds.includes(pipeId)) {
      onDisabledPipelineIdsChange([...disabledPipelineIds, pipeId]);
    }
  };

  return (
    <div className={`space-y-3 ${className}`}>
      {(label || description) && (
        <div>
          {label && (
            <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <GitBranch size={14} className="text-indigo-600 dark:text-indigo-400" />
              {label}
            </span>
          )}
          {description && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {description}
            </p>
          )}
        </div>
      )}

      {pipelines.length === 0 ? (
        <p className="text-xs text-slate-400 italic inline-flex items-center gap-1.5">
          {loading && <Loader2 size={12} className="animate-spin" />}
          <span>
            {loading
              ? loadingText || (isUz ? 'Voronkalar yuklanmoqda...' : 'Загрузка списка воронок...')
              : emptyText || (isUz ? 'Voronkalar topilmadi' : 'Воронки не найдены')}
          </span>
        </p>
      ) : variant === 'chip' ? (
        <div className="flex flex-wrap gap-2">
          {pipelines.map((pipe) => {
            const isActive = !disabledPipelineIds.includes(pipe.id);
            return (
              <button
                key={pipe.id}
                type="button"
                onClick={() => handleToggle(pipe.id, !isActive)}
                aria-pressed={isActive}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/70'
                    : 'bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isActive ? (
                  <Check size={12} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600 shrink-0" />
                )}
                <span className="truncate max-w-[200px]">{pipe.name}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {pipelines.map((pipe) => {
            const isActive = !disabledPipelineIds.includes(pipe.id);
            return (
              <div
                key={pipe.id}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-slate-50/70 dark:bg-slate-800/50 border-indigo-200/70 dark:border-indigo-900/40'
                    : 'bg-slate-50/30 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800 opacity-65'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isActive ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {pipe.name}
                  </span>
                </div>
                <ToggleSwitch
                  size="sm"
                  checked={isActive}
                  label={pipe.name}
                  onChange={(checked) => handleToggle(pipe.id, checked)}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
