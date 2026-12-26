import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, EyeOff, Lock } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { ToggleSwitch } from '@/shared/components/settings';
import type { VisibilityLevel } from './types';

interface ModuleStatusCardProps {
  icon: ReactNode;
  title: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
  activeText: string;
  disabledText: string;
  disabledNotice?: string;
  visibilityLevel?: VisibilityLevel;
  onVisibilityChange?: (level: VisibilityLevel) => void;
}

export default function ModuleStatusCard({
  icon,
  title,
  description,
  enabled,
  onToggle,
  activeText,
  disabledText,
  disabledNotice,
  visibilityLevel,
  onVisibilityChange,
}: ModuleStatusCardProps) {
  const { t } = useLanguage();

  return (
    <div className="ui-card p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              enabled
                ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium rounded-md border shrink-0 transition-colors ${
                  enabled
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-slate-700/70'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    enabled ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500'
                  }`}
                />
                {enabled ? activeText : disabledText}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
              {description}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right hidden sm:block">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-tight">
              {enabled ? t('ai_backend_active') : t('ai_backend_disabled')}
            </div>
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              {t('ai_backend_status_title')}
            </div>
          </div>
          <ToggleSwitch
            checked={enabled}
            onChange={onToggle}
            title={enabled ? t('ai_backend_active') : t('ai_backend_disabled')}
          />
        </div>
      </div>

      {visibilityLevel !== undefined && onVisibilityChange && (
        <div className="pt-3.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t('ai_visibility_title')}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {visibilityLevel === 1 && t('ai_vis_hidden_desc')}
              {visibilityLevel === 2 && t('ai_vis_teaser_desc')}
              {visibilityLevel === 3 && t('ai_vis_active_desc')}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {(
              [
                { level: 1 as const, label: t('ai_vis_hidden'), Icon: EyeOff },
                { level: 2 as const, label: t('ai_vis_teaser'), Icon: Lock },
                { level: 3 as const, label: t('ai_vis_active'), Icon: CheckCircle2 },
              ]
            ).map(({ level, label, Icon }) => {
              const isSelected = visibilityLevel === level;
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => onVisibilityChange(level)}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    isSelected
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon size={13} />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!enabled && disabledNotice && (
        <div className="px-3.5 py-2.5 bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 text-xs rounded-lg flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span>{disabledNotice}</span>
        </div>
      )}
    </div>
  );
}
