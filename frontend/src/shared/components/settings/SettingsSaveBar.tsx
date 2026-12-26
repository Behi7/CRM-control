import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Save } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';

export interface SettingsSaveBarProps {
  isDirty: boolean;
  isSaving?: boolean;
  saveSuccess?: boolean;
  error?: string | null;
  onSave?: () => void;
  submitType?: 'button' | 'submit';
  disabled?: boolean;
  secondaryAction?: ReactNode;
  statusContent?: ReactNode;
  saveLabel?: string;
  savingLabel?: string;
  savedLabel?: string;
  unsavedLabel?: string;
  className?: string;
}

export default function SettingsSaveBar({
  isDirty,
  isSaving = false,
  saveSuccess = false,
  error = null,
  onSave,
  submitType = 'button',
  disabled = false,
  secondaryAction,
  statusContent,
  saveLabel,
  savingLabel,
  savedLabel,
  unsavedLabel,
  className = '',
}: SettingsSaveBarProps) {
  const { t } = useLanguage();

  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 w-full ${className}`}>
      <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2 text-xs">
        {error ? (
          <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-medium">
            <AlertCircle size={14} className="shrink-0" />
            <span className="truncate">{error}</span>
          </span>
        ) : saveSuccess ? (
          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
            <CheckCircle2 size={14} className="shrink-0" />
            <span>{savedLabel || t('settings_saved')}</span>
          </span>
        ) : isDirty ? (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-amber-700 dark:text-amber-300 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
            <span>{unsavedLabel || t('settings_unsaved')}</span>
          </span>
        ) : null}
        {statusContent}
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {secondaryAction}
        <button
          type={submitType}
          onClick={submitType === 'button' ? onSave : undefined}
          disabled={disabled || isSaving}
          className="h-9 px-4 text-[13px] bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg shadow-xs transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
          <span>
            {isSaving ? savingLabel || t('settings_saving') : saveLabel || t('settings_save')}
          </span>
        </button>
      </div>
    </div>
  );
}
