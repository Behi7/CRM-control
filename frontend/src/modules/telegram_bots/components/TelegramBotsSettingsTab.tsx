import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { SettingsSaveBar, ToggleSwitch } from '../../../shared/components/settings';
import { telegramBotsApi, AccountTgSettingsDto } from '../api/telegramBots.api';

interface TelegramBotsSettingsTabProps {
  accountId: number;
}

type TgCardsDraft = Pick<
  AccountTgSettingsDto,
  | 'format'
  | 'language'
  | 'includeSales'
  | 'includeCalls'
  | 'includeTasks'
  | 'includeLossReasons'
  | 'includeQc'
  | 'includeAnomalies'
  | 'includeQcDetails'
>;

type TgToggleKey =
  | 'includeSales'
  | 'includeCalls'
  | 'includeTasks'
  | 'includeLossReasons'
  | 'includeQc'
  | 'includeAnomalies'
  | 'includeQcDetails';

function pickCardsDraft(s: AccountTgSettingsDto): TgCardsDraft {
  return {
    format: s.format,
    language: s.language,
    includeSales: Boolean(s.includeSales),
    includeCalls: Boolean(s.includeCalls),
    includeTasks: Boolean(s.includeTasks),
    includeLossReasons: Boolean(s.includeLossReasons),
    includeQc: Boolean(s.includeQc),
    includeAnomalies: Boolean(s.includeAnomalies),
    includeQcDetails: Boolean(s.includeQcDetails),
  };
}

export default function TelegramBotsSettingsTab({
  accountId,
}: TelegramBotsSettingsTabProps) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const hydratedAccountRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const [draft, setDraft] = useState<TgCardsDraft | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const clearFeedbackTimer = () => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearFeedbackTimer();
  }, []);

  useEffect(() => {
    if (hydratedAccountRef.current !== accountId) {
      hydratedAccountRef.current = null;
      setDraft(null);
      setSavedSnapshot('');
      setSaveSuccess(false);
      setSaveError(null);
      clearFeedbackTimer();
    }
  }, [accountId]);

  const settingsQuery = useQuery({
    queryKey: ['tg-settings', accountId],
    queryFn: () => telegramBotsApi.getSettings(accountId),
    enabled: !!accountId,
  });

  useEffect(() => {
    const s = settingsQuery.data;
    if (!s || hydratedAccountRef.current === accountId) return;
    const initial = pickCardsDraft(s);
    setDraft(initial);
    setSavedSnapshot(JSON.stringify(initial));
    hydratedAccountRef.current = accountId;
  }, [settingsQuery.data, accountId]);

  const isDirty = useMemo(() => {
    if (!draft || !savedSnapshot) return false;
    return JSON.stringify(draft) !== savedSnapshot;
  }, [draft, savedSnapshot]);

  const patchDraft = (patch: Partial<TgCardsDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setSaveSuccess(false);
    setSaveError(null);
  };

  const saveMut = useMutation({
    mutationFn: (payload: TgCardsDraft) =>
      telegramBotsApi.patchSettings(accountId, payload),
    onSuccess: (updated) => {
      const next = updated ? pickCardsDraft(updated) : draft;
      if (next) {
        setDraft(next);
        setSavedSnapshot(JSON.stringify(next));
      }
      setSaveError(null);
      setSaveSuccess(true);
      qc.invalidateQueries({ queryKey: ['tg-settings', accountId] });
      clearFeedbackTimer();
      feedbackTimerRef.current = window.setTimeout(() => {
        setSaveSuccess(false);
        feedbackTimerRef.current = null;
      }, 3500);
    },
    onError: (e: any) => {
      setSaveSuccess(false);
      setSaveError(e?.message || t('settings_save_error'));
    },
  });

  type TgTranslationKey = Parameters<typeof t>[0];

  const toggles: Array<{
    key: TgToggleKey;
    labelKey: TgTranslationKey;
    hintKey?: TgTranslationKey;
  }> = [
    { key: 'includeSales', labelKey: 'tg_cards_include_sales' },
    { key: 'includeCalls', labelKey: 'tg_cards_include_calls' },
    { key: 'includeTasks', labelKey: 'tg_cards_include_tasks' },
    { key: 'includeLossReasons', labelKey: 'tg_cards_include_loss_reasons' },
    { key: 'includeQc', labelKey: 'tg_cards_include_qc' },
    { key: 'includeAnomalies', labelKey: 'tg_cards_include_anomalies' },
    {
      key: 'includeQcDetails',
      labelKey: 'tg_cards_include_qc_details',
      hintKey: 'tg_cards_include_qc_details_hint',
    },
  ];

  return (
    <div className="ui-card p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('tg_cards_title')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t('tg_cards_subtitle')}
          </p>
        </div>

        {settingsQuery.isLoading && <Loader2 size={16} className="animate-spin text-indigo-600" />}
      </div>

      {draft && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                {t('tg_cards_format_label')}
              </div>
              <div className="inline-flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
                {(['png', 'jpg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => patchDraft({ format: fmt })}
                    className={`h-8 px-4 rounded-md text-xs font-semibold uppercase cursor-pointer transition-colors ${
                      draft.format === fmt
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                {t('tg_cards_language_label')}
              </div>
              <div className="inline-flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
                {(
                  [
                    { id: 'ru', label: 'Русский (RU)' },
                    { id: 'uz', label: "O'zbekcha (UZ)" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => patchDraft({ language: item.id })}
                    className={`h-8 px-3.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                      draft.language === item.id
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
            {toggles.map((item) => {
              const checked = Boolean(draft[item.key]);
              const label = t(item.labelKey);
              return (
                <div
                  key={item.key}
                  className={`flex items-start justify-between gap-3 px-3.5 py-3 rounded-lg border text-xs font-medium transition-colors ${
                    checked
                      ? 'border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/25 text-slate-900 dark:text-slate-100'
                      : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <div className="min-w-0">
                    <div>{label}</div>
                    {item.hintKey && (
                      <div className="text-[11px] font-normal text-slate-400 dark:text-slate-500 leading-snug mt-0.5">
                        {t(item.hintKey)}
                      </div>
                    )}
                  </div>
                  <ToggleSwitch
                    size="sm"
                    checked={checked}
                    label={label}
                    onChange={(nextChecked) =>
                      patchDraft({ [item.key]: nextChecked } as Partial<TgCardsDraft>)
                    }
                  />
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800">
            <SettingsSaveBar
              isDirty={isDirty}
              isSaving={saveMut.isPending}
              saveSuccess={saveSuccess}
              error={saveError}
              onSave={() => saveMut.mutate(draft)}
              disabled={!isDirty || settingsQuery.isLoading || settingsQuery.isError}
            />
          </div>
        </>
      )}
    </div>
  );
}
