import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bot, CheckCircle2, AlertCircle, Loader2, Save, Wifi } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { telegramBotsApi, AccountTgSettingsDto } from '../api/telegramBots.api';

interface TelegramBotsSettingsTabProps {
  accountId: number;
  showGlobalConfig?: boolean;
}

export default function TelegramBotsSettingsTab({
  accountId,
  showGlobalConfig = true,
}: TelegramBotsSettingsTabProps) {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const qc = useQueryClient();
  const isAdmin = role === 'admin';

  // Global bot config state (admin only)
  const [botToken, setBotToken] = useState('');
  const [botActive, setBotActive] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [globalMsg, setGlobalMsg] = useState<string | null>(null);

  const globalQuery = useQuery({
    queryKey: ['tg-global-config'],
    queryFn: () => telegramBotsApi.getGlobalConfig(),
    enabled: isAdmin && showGlobalConfig,
  });

  useEffect(() => {
    if (globalQuery.data) {
      setBotActive(Boolean(globalQuery.data.isActive));
    }
  }, [globalQuery.data]);

  const saveGlobalMut = useMutation({
    mutationFn: () =>
      telegramBotsApi.updateGlobalConfig({
        token: botToken.trim() || undefined,
        isActive: botActive,
      }),
    onSuccess: (res) => {
      setBotToken('');
      setGlobalMsg(
        lang === 'uz'
          ? `Saqlandi (${res.botUsername ? '@' + res.botUsername : 'token'})`
          : `Сохранено (${res.botUsername ? '@' + res.botUsername : 'токен'})`
      );
      qc.invalidateQueries({ queryKey: ['tg-global-config'] });
      qc.invalidateQueries({ queryKey: ['tg-settings', accountId] });
      setTimeout(() => setGlobalMsg(null), 3500);
    },
    onError: (e: any) => {
      setTestResult({ ok: false, message: e?.message || 'Error' });
    },
  });

  const testMut = useMutation({
    mutationFn: () => telegramBotsApi.testGlobalToken(botToken.trim() || undefined),
    onSuccess: (res) => setTestResult({ ok: res.ok, message: res.message }),
    onError: (e: any) => setTestResult({ ok: false, message: e?.message || 'Error' }),
  });

  // Per-account card settings
  const settingsQuery = useQuery({
    queryKey: ['tg-settings', accountId],
    queryFn: () => telegramBotsApi.getSettings(accountId),
    enabled: !!accountId,
  });

  const patchMut = useMutation({
    mutationFn: (patch: Partial<AccountTgSettingsDto>) =>
      telegramBotsApi.patchSettings(accountId, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tg-settings', accountId] });
    },
  });

  const s = settingsQuery.data;

  const toggles: Array<{ key: keyof AccountTgSettingsDto; ru: string; uz: string }> = [
    { key: 'includeSales', ru: 'Продажи', uz: 'Sotuvlar' },
    { key: 'includeCalls', ru: 'Звонки', uz: "Qo'ng'iroqlar" },
    { key: 'includeTasks', ru: 'Задачи и дисциплина', uz: 'Vazifalar va intizom' },
    { key: 'includeLossReasons', ru: 'Причины отказа (отд. карточка)', uz: 'Rad etish sabablari' },
    { key: 'includeQc', ru: 'Контроль качества (радар)', uz: 'Sifat nazorati (radar)' },
    { key: 'includeAnomalies', ru: 'Аномальные сделки', uz: 'Anomal bitimlar' },
  ];

  return (
    <div className="space-y-4">
      {isAdmin && showGlobalConfig && (
        <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400">
                <Bot size={18} />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {lang === 'uz' ? 'Global Telegram-bot' : 'Глобальный Telegram-бот'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {globalQuery.data?.botUsername
                    ? `@${globalQuery.data.botUsername} · ${globalQuery.data.isActive ? (lang === 'uz' ? 'Faol' : 'Активен') : (lang === 'uz' ? 'To‘xtatilgan' : 'На паузе')}`
                    : lang === 'uz'
                    ? 'Token kiritilmagan'
                    : 'Токен не задан'}
                </div>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={botActive}
                onChange={(e) => setBotActive(e.target.checked)}
                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span>{lang === 'uz' ? 'Polling faol' : 'Опрос и рассылка активны'}</span>
            </label>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder={
                globalQuery.data?.hasToken
                  ? lang === 'uz'
                    ? '•••••••••••••••• (yangi token kiritish uchun yozing)'
                    : '•••••••••••••••• (введите новый токен для замены)'
                  : '123456789:ABCdefGHIjklMNOpqrsTUVwxyz'
              }
              className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-sky-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => testMut.mutate()}
              disabled={testMut.isPending}
              className="px-3 py-2 text-xs font-semibold rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Wifi size={13} />}
              <span>{lang === 'uz' ? 'Tekshirish' : 'Проверить'}</span>
            </button>
            <button
              type="button"
              onClick={() => saveGlobalMut.mutate()}
              disabled={saveGlobalMut.isPending}
              className="px-3 py-2 text-xs font-semibold rounded-xl bg-sky-600 hover:bg-sky-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {saveGlobalMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              <span>{lang === 'uz' ? 'Saqlash' : 'Сохранить'}</span>
            </button>
          </div>

          {globalQuery.data?.lastError && (
            <div className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <AlertCircle size={13} />
              <span>{globalQuery.data.lastError}</span>
            </div>
          )}

          {testResult && (
            <div
              className={`text-xs px-3 py-2 rounded-xl flex items-center gap-2 ${
                testResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
              }`}
            >
              {testResult.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
              <span>{testResult.message}</span>
            </div>
          )}

          {globalMsg && (
            <div className="text-xs px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 size={14} />
              <span>{globalMsg}</span>
            </div>
          )}
        </div>
      )}

      {/* Account report card format / language / sections */}
      <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {lang === 'uz' ? 'Hisobot kartochkalari sozlamalari' : 'Настройки карточек отчёта'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {lang === 'uz'
                ? 'Har bir menejer uchun yuboriladigan bloklar, format va til'
                : 'Блоки, формат изображения и язык карточек по каждому менеджеру'}
            </div>
          </div>

          {settingsQuery.isLoading && <Loader2 size={16} className="animate-spin text-sky-600" />}
        </div>

        {s && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  {lang === 'uz' ? 'Rasm formati' : 'Формат изображений'}
                </div>
                <div className="flex gap-2">
                  {(['png', 'jpg'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => patchMut.mutate({ format: fmt })}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold uppercase border cursor-pointer transition-colors ${
                        s.format === fmt
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  {lang === 'uz' ? 'Kartochka tili' : 'Язык карточек'}
                </div>
                <div className="flex gap-2">
                  {(
                    [
                      { id: 'ru', label: 'Русский (RU)' },
                      { id: 'uz', label: "O'zbekcha (UZ)" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => patchMut.mutate({ language: item.id })}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                        s.language === item.id
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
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
                const checked = Boolean(s[item.key]);
                return (
                  <label
                    key={item.key}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                      checked
                        ? 'border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        patchMut.mutate({ [item.key]: e.target.checked } as Partial<AccountTgSettingsDto>)
                      }
                      className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    <span>{lang === 'uz' ? item.uz : item.ru}</span>
                  </label>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
