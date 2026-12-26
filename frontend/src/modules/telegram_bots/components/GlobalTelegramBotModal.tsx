import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Wifi,
  UserCheck,
  Plus,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import {
  LiveSaveBadge,
  SettingsModalShell,
  SettingsSaveBar,
  ToggleSwitch,
} from '../../../shared/components/settings';
import { telegramBotsApi } from '../api/telegramBots.api';

interface GlobalTelegramBotModalProps {
  onClose: () => void;
}

export default function GlobalTelegramBotModal({ onClose }: GlobalTelegramBotModalProps) {
  const { lang, t } = useLanguage();
  const qc = useQueryClient();
  const savedTimerRef = useRef<number | null>(null);

  const [botToken, setBotToken] = useState('');
  const [botActive, setBotActive] = useState(false);
  const [savedBotActive, setSavedBotActive] = useState<boolean | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Global allowlist form
  const [auTgId, setAuTgId] = useState('');
  const [auUsername, setAuUsername] = useState('');
  const [auName, setAuName] = useState('');
  const [auErr, setAuErr] = useState('');

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const globalQuery = useQuery({
    queryKey: ['tg-global-config'],
    queryFn: () => telegramBotsApi.getGlobalConfig(),
  });

  const allowedQuery = useQuery({
    queryKey: ['tg-global-allowed'],
    queryFn: () => telegramBotsApi.listAllowedUsers(),
  });

  useEffect(() => {
    if (globalQuery.data) {
      const nextActive = globalQuery.data.hasToken ? Boolean(globalQuery.data.isActive) : true;
      setBotActive(nextActive);
      setSavedBotActive(nextActive);
    }
  }, [globalQuery.data]);

  const isBotDirty =
    botToken.trim().length > 0 || (savedBotActive !== null && botActive !== savedBotActive);

  const saveGlobalMut = useMutation({
    mutationFn: () =>
      telegramBotsApi.updateGlobalConfig({
        token: botToken.trim() || undefined,
        isActive: botActive,
      }),
    onSuccess: (res) => {
      setBotToken('');
      setSavedBotActive(botActive);
      setTestResult(null);
      setSaveError(null);
      setSavedMsg(
        t('tg_global_saved_msg').replace(
          '{target}',
          res.botUsername ? `@${res.botUsername}` : lang === 'uz' ? 'token' : 'токен'
        )
      );
      setSaveSuccess(true);
      qc.invalidateQueries({ queryKey: ['tg-global-config'] });
      qc.invalidateQueries({ queryKey: ['tg-settings'] });
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
      savedTimerRef.current = window.setTimeout(() => {
        setSaveSuccess(false);
        setSavedMsg(null);
        savedTimerRef.current = null;
      }, 3500);
    },
    onError: (e: any) => {
      setSaveSuccess(false);
      setSavedMsg(null);
      setSaveError(e?.message || t('settings_save_error'));
    },
  });

  const testMut = useMutation({
    mutationFn: () => telegramBotsApi.testGlobalToken(botToken.trim() || undefined),
    onSuccess: (res) => setTestResult({ ok: res.ok, message: res.message }),
    onError: (e: any) => setTestResult({ ok: false, message: e?.message || 'Error' }),
  });

  const addAllowedMut = useMutation({
    mutationFn: () =>
      telegramBotsApi.addAllowedUser({
        telegramUserId: auTgId.trim() || undefined,
        username: auUsername.trim() || undefined,
        displayName: auName.trim() || undefined,
      }),
    onSuccess: () => {
      setAuTgId('');
      setAuUsername('');
      setAuName('');
      setAuErr('');
      qc.invalidateQueries({ queryKey: ['tg-global-allowed'] });
    },
    onError: (e: any) => setAuErr(e?.message || 'Error'),
  });

  const delAllowedMut = useMutation({
    mutationFn: (id: number) => telegramBotsApi.deleteAllowedUser(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tg-global-allowed'] }),
  });

  const cfg = globalQuery.data;
  const isHealthy = Boolean(cfg?.hasToken && cfg?.isActive);
  const allowed = allowedQuery.data || [];

  return (
    <SettingsModalShell
      icon={<Bot size={18} />}
      title={t('tg_global_title')}
      subtitle={t('tg_global_subtitle')}
      onClose={onClose}
      closeLabel={t('tg_global_close')}
      sizeClassName="max-w-2xl max-h-[90vh]"
      bodyClassName="flex-1 min-h-0 overflow-y-auto p-6 space-y-5 bg-slate-50/40 dark:bg-slate-950/30"
      footer={
        <div className="flex justify-end w-full">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            {t('tg_global_close')}
          </button>
        </div>
      }
    >
      {/* Section 1: Bot connection */}
      <div className="ui-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('tg_global_connect_title')}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                  isHealthy
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60'
                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isHealthy ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {cfg?.botUsername
                  ? `@${cfg.botUsername} · ${cfg.isActive ? t('tg_global_status_active') : t('tg_global_status_paused')}`
                  : cfg?.hasToken
                  ? t('tg_global_status_saved')
                  : t('tg_global_status_missing')}
              </span>
            </div>
            {cfg?.lastPolledAt && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('tg_global_last_poll')}:{' '}
                {new Date(cfg.lastPolledAt).toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU')}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            <span>{t('tg_global_active_toggle')}</span>
            <ToggleSwitch
              size="sm"
              checked={botActive}
              label={t('tg_global_active_toggle')}
              onChange={(checked) => {
                setBotActive(checked);
                setSaveSuccess(false);
                setSaveError(null);
              }}
            />
          </div>
        </div>

        <form
          autoComplete="off"
          onSubmit={(e) => e.preventDefault()}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            id="tg-global-bot-token"
            name="tg-global-bot-token"
            type="password"
            autoComplete="new-password"
            value={botToken}
            onChange={(e) => {
              setBotToken(e.target.value);
              setSaveSuccess(false);
              setSaveError(null);
            }}
            placeholder={
              cfg?.hasToken
                ? t('tg_global_token_saved_placeholder')
                : '123456789:ABCdefGHIjklMNOpqrsTUVwxyz'
            }
            className="ui-control flex-1 px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          />
          <button
            type="button"
            onClick={() => testMut.mutate()}
            disabled={testMut.isPending}
            className="h-9 px-3.5 text-xs font-medium rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shrink-0"
          >
            {testMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Wifi size={13} />}
            <span>{t('tg_global_test_btn')}</span>
          </button>
        </form>

        {cfg?.lastError && (
          <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/50 rounded-lg px-3 py-2 flex items-center gap-1.5">
            <AlertCircle size={13} className="shrink-0" />
            <span className="break-words">{cfg.lastError}</span>
          </div>
        )}

        {testResult && (
          <div
            className={`text-xs px-3 py-2 rounded-lg border flex items-center gap-2 ${
              testResult.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/70 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200/70 dark:border-rose-800/60 text-rose-700 dark:text-rose-300'
            }`}
          >
            {testResult.ok ? <CheckCircle2 size={14} className="shrink-0" /> : <AlertCircle size={14} className="shrink-0" />}
            <span>{testResult.message}</span>
          </div>
        )}

        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800">
          <SettingsSaveBar
            isDirty={isBotDirty}
            isSaving={saveGlobalMut.isPending}
            saveSuccess={saveSuccess}
            error={saveError}
            onSave={() => saveGlobalMut.mutate()}
            disabled={!isBotDirty || globalQuery.isLoading}
            saveLabel={t('tg_global_save_btn')}
            savedLabel={savedMsg || t('settings_saved')}
          />
        </div>
      </div>

      {/* Section 2: Global Allowed Users */}
      <div className="ui-card p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <UserCheck size={16} className="text-indigo-600 dark:text-indigo-400" />
            <span>
              {t('tg_global_allowed_title').replace('{count}', String(allowed.length))}
            </span>
          </div>
          <LiveSaveBadge />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('tg_global_allowed_desc')}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            name="tg_allow_id"
            type="text"
            autoComplete="off"
            value={auTgId}
            onChange={(e) => setAuTgId(e.target.value)}
            placeholder="Telegram ID"
            className="ui-control px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          />
          <input
            name="tg_allow_username"
            type="text"
            autoComplete="off"
            value={auUsername}
            onChange={(e) => setAuUsername(e.target.value)}
            placeholder="@username"
            className="ui-control px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          />
          <input
            name="tg_allow_name"
            type="text"
            autoComplete="off"
            value={auName}
            onChange={(e) => setAuName(e.target.value)}
            placeholder={t('tg_global_allowed_name_placeholder')}
            className="ui-control px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          />
          <button
            type="button"
            onClick={() => addAllowedMut.mutate()}
            disabled={(!auTgId.trim() && !auUsername.trim()) || addAllowedMut.isPending}
            className="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
          >
            {addAllowedMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
            <span>{t('tg_global_allowed_add')}</span>
          </button>
        </div>
        {auErr && <div className="text-xs text-rose-600 dark:text-rose-400">{auErr}</div>}

        {allowedQuery.isLoading ? (
          <div className="py-4 flex justify-center">
            <Loader2 size={18} className="animate-spin text-indigo-600" />
          </div>
        ) : allowed.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center bg-slate-50 dark:bg-slate-800/40 rounded-lg border border-slate-200/70 dark:border-slate-800">
            {t('tg_global_allowed_empty')}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {allowed.map((u) => (
              <div key={u.id} className="flex items-center justify-between py-2.5 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-slate-900 dark:text-white">{u.displayName || '—'}</span>
                  {u.username && <span className="text-indigo-600 dark:text-indigo-400">@{u.username}</span>}
                  {u.telegramUserId && <code className="text-slate-500">ID {u.telegramUserId}</code>}
                </div>
                <button
                  type="button"
                  onClick={() => delAllowedMut.mutate(u.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                  title={t('tg_global_allowed_delete')}
                  aria-label={t('tg_global_allowed_delete')}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </SettingsModalShell>
  );
}
