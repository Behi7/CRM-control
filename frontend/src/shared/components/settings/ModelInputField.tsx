import { useId, type ReactNode } from 'react';

export interface ModelInputFieldProps {
  value: string;
  onChange: (value: string) => void;
  label?: ReactNode;
  placeholder?: string;
  helperText?: ReactNode;
  presetPills?: readonly string[];
  presetsLabel?: string;
  suggestions?: readonly string[];
  datalistId?: string;
  required?: boolean;
  disabled?: boolean;
  inputClassName?: string;
  className?: string;
}

export default function ModelInputField({
  value,
  onChange,
  label,
  placeholder,
  helperText,
  presetPills,
  presetsLabel,
  suggestions,
  datalistId,
  required = false,
  disabled = false,
  inputClassName = '',
  className = '',
}: ModelInputFieldProps) {
  const autoId = useId();
  const resolvedListId = suggestions && suggestions.length > 0 ? datalistId || `model-list-${autoId}` : undefined;

  return (
    <div className={className}>
      {label && (
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
          {label}
        </label>
      )}

      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        list={resolvedListId}
        required={required}
        disabled={disabled}
        className={`ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none ${inputClassName}`}
      />

      {resolvedListId && suggestions && (
        <datalist id={resolvedListId}>
          {suggestions.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
      )}

      {presetPills && presetPills.length > 0 && (
        <div className="mt-2.5 space-y-1.5">
          {presetsLabel && (
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
              {presetsLabel}
            </span>
          )}
          <div className="flex flex-wrap gap-1.5">
            {presetPills.map((preset) => {
              const isActive = value.trim() === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                    isActive
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {helperText && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
          {helperText}
        </p>
      )}
    </div>
  );
}
