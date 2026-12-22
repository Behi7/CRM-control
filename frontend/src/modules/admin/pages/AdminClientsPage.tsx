import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { adminApi } from '@/api/client';
import { useLanguage } from '@/i18n/LanguageContext';
import { Bell, Play, Square, Eye, EyeOff, Settings, Trash2, Bot, RefreshCw, X, Send, Webhook } from 'lucide-react';
import AiSettingsModal from '@/components/AiSettingsModal';
import AccountWebhookModal from '@/modules/admin/components/AccountWebhookModal';
import GlobalTelegramBotModal from '@/modules/telegram_bots/components/GlobalTelegramBotModal';
import { telegramBotsApi } from '@/modules/telegram_bots/api/telegramBots.api';

export default function AdminClientsPage() {
  const { t, lang } = useLanguage();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [aiAccount, setAiAccount] = useState<{ id: number; subdomain: string } | null>(null);
  const [webhookAccount, setWebhookAccount] = useState<{ id: number; subdomain: string } | null>(null);
  const [showTgBotModal, setShowTgBotModal] = useState(false);

  const accounts = useQuery({ queryKey: ['accounts'], queryFn: adminApi.listAccounts });
  const notifs = useQuery({ queryKey: ['notifs'], queryFn: () => adminApi.listNotifications(true) });
  const tgGlobalConfig = useQuery({
    queryKey: ['tg-global-config'],
    queryFn: () => telegramBotsApi.getGlobalConfig(),
    staleTime: 30_000,
  });
  const isTgBotHealthy = Boolean(tgGlobalConfig.data?.hasToken && tgGlobalConfig.data?.isActive);
  const createMut = useMutation({
    mutationFn: adminApi.createAccount,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounts'] });
      setShowForm(false);
    },
  });
  const patchMut = useMutation({
    mutationFn: ({ id, data }: any) => adminApi.patchAccount(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounts'] });
      setEditId(null);
    },
  });
  const delMut = useMutation({
    mutationFn: adminApi.deleteAccount,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }),
  });
  const retryMut = useMutation({
    mutationFn: adminApi.retryBackfill,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }),
  });
  const stopSyncMut = useMutation({
    mutationFn: adminApi.stopSync,
    onSuccess: (updated: any) => {
      qc.setQueryData(['accounts'], (old: any[]) =>
        old ? old.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)) : [],
      );
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
  const startSyncMut = useMutation({
    mutationFn: adminApi.startSync,
    onSuccess: (updated: any) => {
      qc.setQueryData(['accounts'], (old: any[]) =>
        old ? old.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)) : [],
      );
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex justify-between items-center">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('admin_clients_title')}</h1>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowTgBotModal(true)}
            className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title={lang === 'uz' ? 'Global Telegram-bot sozlamalari' : 'Настройки глобального Telegram-бота'}
          >
            <Send size={14} className="text-sky-600 dark:text-sky-400" />
            <span>{lang === 'uz' ? 'TG-bot' : 'TG-бот'}</span>
            <span
              className={`w-2 h-2 rounded-full ${
                isTgBotHealthy ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
          </button>
          <button
            onClick={() => nav('/admin/notifications')}
            className="relative p-2 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title={t('nav_notifications')}
          >
            <Bell size={20} />
            {notifs.data && notifs.data.length > 0 && (
              <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center font-bold">
                {notifs.data.length}
              </span>
            )}
          </button>
        </div>
      </header>

      <main className="p-6 max-w-7xl mx-auto">
        <button
          onClick={() => {
            setEditId(null);
            setShowForm(true);
          }}
          className="mb-4 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 font-medium transition-colors cursor-pointer"
        >
          {t('add_client')}
        </button>

        {(showForm || editId) && (
          <AccountForm
            initial={accounts.data?.find((a) => a.id === editId)}
            onCancel={() => {
              setShowForm(false);
              setEditId(null);
            }}
            onSubmit={async (data: any) => {
              if (editId) await patchMut.mutateAsync({ id: editId, data });
              else await createMut.mutateAsync(data);
            }}
          />
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200">
              <tr>
                <th className="p-3 text-left">{t('col_email')}</th>
                <th className="p-3 text-left">{t('col_subdomain')}</th>
                <th className="p-3 text-left">{t('col_external_id')}</th>
                <th className="p-3 text-left">{t('col_token_status')}</th>
                <th className="p-3 text-left">{t('col_backfill')}</th>
                <th className="p-3 text-left">{t('col_sync')}</th>
                <th className="p-3 text-left">{t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {accounts.data?.map((a) => (
                <tr
                  key={a.id}
                  className={`border-t transition-colors ${
                    a.syncStatus === 'stopped'
                      ? 'bg-red-50/80 dark:bg-red-950/30 text-red-900 dark:text-red-200 border-red-200 dark:border-red-900/40 hover:bg-red-100/70 dark:hover:bg-red-950/50'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <td className="p-3 font-medium text-slate-900 dark:text-slate-100">{a.users?.[0]?.email}</td>
                  <td className="p-3 text-slate-700 dark:text-slate-300">{a.subdomain}</td>
                  <td className="p-3 text-slate-600 dark:text-slate-400 font-mono text-xs">
                    {a.externalAccountId?.toString()}
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium ${
                        a.tokenStatus === 'active'
                          ? 'bg-green-100 dark:bg-green-950/70 text-green-800 dark:text-green-300 border border-transparent dark:border-green-800/50'
                          : 'bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-300 border border-transparent dark:border-red-800/50'
                      }`}
                    >
                      {a.tokenStatus === 'active'
                        ? (lang === 'uz' ? 'faol' : 'активен')
                        : (lang === 'uz' ? 'faol emas' : 'неактивен')}
                    </span>
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium ${
                        a.backfillStatus === 'done'
                          ? 'bg-green-100 dark:bg-green-950/70 text-green-800 dark:text-green-300 border border-transparent dark:border-green-800/50'
                          : a.backfillStatus === 'failed'
                          ? 'bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-300 border border-transparent dark:border-red-800/50'
                          : 'bg-yellow-100 dark:bg-yellow-950/70 text-yellow-800 dark:text-yellow-300 border border-transparent dark:border-yellow-800/50'
                      }`}
                    >
                      {a.backfillStatus === 'done'
                        ? t('backfill_completed')
                        : a.backfillStatus === 'failed'
                        ? t('backfill_failed')
                        : t('backfill_running')}
                    </span>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          if (a.syncStatus === 'stopped') {
                            startSyncMut.mutate(a.id);
                          } else {
                            stopSyncMut.mutate(a.id);
                          }
                        }}
                        disabled={stopSyncMut.isPending || startSyncMut.isPending}
                        title={a.syncStatus === 'stopped' ? t('start_sync') : t('stop_sync')}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold shadow-sm transition-colors cursor-pointer ${
                          a.syncStatus === 'stopped'
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'bg-rose-600 text-white hover:bg-rose-700'
                        }`}
                      >
                        {a.syncStatus === 'stopped' ? (
                          <>
                            <Play size={12} className="fill-current" />
                            <span>{lang === 'uz' ? 'Boshlash' : 'Старт'}</span>
                          </>
                        ) : (
                          <>
                            <Square size={12} className="fill-current" />
                            <span>{lang === 'uz' ? 'To‘xtatish' : 'Стоп'}</span>
                          </>
                        )}
                      </button>
                      <span className="text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {a.lastSyncedAt
                          ? new Date(a.lastSyncedAt).toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU')
                          : '—'}
                      </span>
                    </div>
                  </td>
                  <td className="p-3 flex items-center gap-2 flex-wrap">
                    {/* Кнопка Стат. -> Полуквадрат с иконкой Глаз */}
                    <button
                      type="button"
                      onClick={() => nav(`/admin/stats/${a.id}`)}
                      title={lang === 'uz' ? 'Statistika' : 'Статистика'}
                      className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors shadow-2xs cursor-pointer"
                    >
                      <Eye size={16} />
                    </button>

                    {/* Кнопка Редактировать -> Полуквадрат с иконкой Шестеренка */}
                    <button
                      type="button"
                      onClick={() => {
                        setEditId(a.id);
                        setShowForm(false);
                      }}
                      title={t('edit')}
                      className="w-8 h-8 rounded-lg flex items-center justify-center bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-300 border border-blue-200/50 dark:border-blue-800/50 transition-colors shadow-2xs cursor-pointer"
                    >
                      <Settings size={16} />
                    </button>

                    {/* Кнопка Вебхук AmoCRM (Fast Bridge) */}
                    <button
                      type="button"
                      onClick={() => setWebhookAccount({ id: a.id, subdomain: a.subdomain })}
                      title="Вебхук AmoCRM (Fast Bridge)"
                      className="w-8 h-8 rounded-lg flex items-center justify-center bg-cyan-50 hover:bg-cyan-100 dark:bg-cyan-950/60 dark:hover:bg-cyan-900/60 text-cyan-600 dark:text-cyan-300 border border-cyan-200/60 dark:border-cyan-800/60 transition-colors shadow-2xs cursor-pointer relative"
                    >
                      <Webhook size={16} />
                      {a.hasWebhookSecret && (
                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white dark:border-slate-900" />
                      )}
                    </button>

                    {/* Кнопка ИИ -> Полуквадрат с иконкой Робот */}
                    <button
                      type="button"
                      onClick={() => setAiAccount({ id: a.id, subdomain: a.subdomain })}
                      title={
                        a.aiEnabled
                          ? (lang === 'uz' ? 'AI faol (sozlash)' : 'ИИ активен (настройки)')
                          : (lang === 'uz' ? 'AI ulash' : 'Подключить ИИ')
                      }
                      className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shadow-2xs cursor-pointer relative ${
                        a.aiEnabled
                          ? 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-600 dark:text-emerald-300 border border-emerald-300/60 dark:border-emerald-800/60'
                          : 'bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/60 dark:hover:bg-purple-900/60 text-purple-600 dark:text-purple-300 border border-purple-200/50 dark:border-purple-800/50'
                      }`}
                    >
                      <Bot size={16} />
                      {a.aiEnabled && (
                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white dark:border-slate-900" />
                      )}
                    </button>

                    {/* Кнопка повтора backfill (если упал) */}
                    {a.backfillStatus === 'failed' && (
                      <button
                        type="button"
                        onClick={() => retryMut.mutate(a.id)}
                        title={t('backfill_retry')}
                        className="w-8 h-8 rounded-lg flex items-center justify-center bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/60 dark:hover:bg-orange-900/60 text-orange-600 dark:text-orange-300 border border-orange-200/50 dark:border-orange-800/50 transition-colors shadow-2xs cursor-pointer"
                      >
                        <RefreshCw size={15} />
                      </button>
                    )}

                    {/* Кнопка Удалить -> Полуквадрат с иконкой Мусорка */}
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(t('confirm_delete_client', { subdomain: a.subdomain }))) {
                          delMut.mutate(a.id);
                        }
                      }}
                      title={t('delete')}
                      className="w-8 h-8 rounded-lg flex items-center justify-center bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-300 border border-rose-200/50 dark:border-rose-800/50 transition-colors shadow-2xs cursor-pointer"
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {aiAccount && (
          <AiSettingsModal
            accountId={aiAccount.id}
            subdomain={aiAccount.subdomain}
            onClose={() => setAiAccount(null)}
          />
        )}
        {webhookAccount && (
          <AccountWebhookModal
            account={webhookAccount}
            onClose={() => setWebhookAccount(null)}
          />
        )}
        {showTgBotModal && (
          <GlobalTelegramBotModal onClose={() => setShowTgBotModal(false)} />
        )}
      </main>
    </div>
  );
}

function AccountForm({ initial, onCancel, onSubmit }: any) {
  const { t, lang } = useLanguage();
  const [email, setEmail] = useState(initial?.users?.[0]?.email || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [subdomain, setSubdomain] = useState(initial?.subdomain || '');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [tokenExpiresAt, setTokenExpiresAt] = useState(initial?.tokenExpiresAt?.split('T')[0] || '');
  const [baseDomain, setBaseDomain] = useState(initial?.baseDomain || 'amocrm.ru');
  const [err, setErr] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const submit = async (e: any) => {
    e.preventDefault();
    setErr('');
    setIsSubmitting(true);
    try {
      const data: any = {};
      if (!initial) {
        if (!email || !password || !subdomain || !token) {
          setErr(lang === 'uz' ? 'Barcha maydonlarni to‘ldirish majburiy' : 'Все поля обязательны');
          setIsSubmitting(false);
          return;
        }

        let cleanSub = subdomain.trim();
        let cleanBase = baseDomain;
        if (cleanSub.includes('://')) cleanSub = cleanSub.split('://')[1];
        cleanSub = cleanSub.split('/')[0].split('?')[0];
        if (cleanSub.endsWith('.kommo.com')) {
          cleanSub = cleanSub.slice(0, -10);
          cleanBase = 'kommo.com';
        } else if (cleanSub.endsWith('.amocrm.ru')) {
          cleanSub = cleanSub.slice(0, -10);
          cleanBase = 'amocrm.ru';
        } else if (cleanSub.endsWith('.amocrm.com')) {
          cleanSub = cleanSub.slice(0, -11);
          cleanBase = 'amocrm.ru';
        }

        data.email = email.trim();
        data.password = password.trim();
        data.subdomain = cleanSub;
        data.token = token.trim();
        data.baseDomain = cleanBase;
        if (tokenExpiresAt) data.tokenExpiresAt = tokenExpiresAt + 'T00:00:00Z';
      } else {
        if (email && email.trim() !== initial.users?.[0]?.email) data.email = email.trim();
        if (password && password.trim()) data.password = password.trim();
        // Prevent accidental browser autofill collisions:
        // Only send token if entered by user and NOT identical to the new password
        const cleanToken = token.trim();
        if (cleanToken && cleanToken !== password.trim()) {
          data.token = cleanToken;
        }
        const initialDate = initial.tokenExpiresAt ? initial.tokenExpiresAt.split('T')[0] : '';
        if (tokenExpiresAt && tokenExpiresAt !== initialDate) {
          data.tokenExpiresAt = tokenExpiresAt + 'T00:00:00Z';
        }
      }
      await onSubmit(data);
    } catch (e: any) {
      setErr(e.message || t('error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={onCancel}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden my-auto animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-500/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Settings size={18} />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-base">
                {initial
                  ? (lang === 'uz' ? `Mijozni sozlash (${initial.subdomain})` : `Редактирование клиента (${initial.subdomain})`)
                  : (lang === 'uz' ? 'Yangi AmoCRM mijozini ulash' : 'Подключение нового клиента AmoCRM')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {initial
                  ? (lang === 'uz' ? 'Kirish ma‘lumotlari va API tokenini yangilash' : 'Обновление учетных данных и токена авторизации')
                  : (lang === 'uz' ? 'AmoCRM integratsiyasi parametrlarini kiriting' : 'Параметры интеграции и доступа к AmoCRM')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Form Body */}
        <form onSubmit={submit} className="p-6 space-y-4" autoComplete="off">
          {err && (
            <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 text-xs rounded-xl font-medium">
              {err}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="client_user_email"
                className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300"
              >
                {t('client_form_email')}
              </label>
              <input
                id="client_user_email"
                name="client_user_email"
                type="email"
                autoComplete="off"
                data-lpignore="true"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@company.com"
                className="w-full p-2.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
              />
            </div>

            <div>
              <label
                htmlFor="client_user_password"
                className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300"
              >
                {t('client_form_password')} {initial ? `(${t('client_form_password_hint')})` : '(min 12)'}
              </label>
              <div className="relative">
                <input
                  id="client_user_password"
                  name="client_user_password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  data-lpignore="true"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={initial ? '••••••••••••' : (lang === 'uz' ? 'Kirish paroli' : 'Пароль для входа')}
                  className="w-full p-2.5 pr-9 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  tabIndex={-1}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="client_crm_subdomain"
                className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300"
              >
                {t('client_form_subdomain')} {initial && (lang === 'uz' ? '(o‘zgarmaydi)' : '(не изменяется)')}
              </label>
              <input
                id="client_crm_subdomain"
                name="client_crm_subdomain"
                type="text"
                autoComplete="off"
                data-lpignore="true"
                value={subdomain}
                onChange={(e) => {
                  let val = e.target.value.trim();
                  if (val.includes('://')) val = val.split('://')[1];
                  val = val.split('/')[0].split('?')[0];
                  if (val.endsWith('.kommo.com')) {
                    val = val.slice(0, -10);
                    setBaseDomain('kommo.com');
                  } else if (val.endsWith('.amocrm.ru')) {
                    val = val.slice(0, -10);
                    setBaseDomain('amocrm.ru');
                  } else if (val.endsWith('.amocrm.com')) {
                    val = val.slice(0, -11);
                    setBaseDomain('amocrm.ru');
                  }
                  setSubdomain(val);
                }}
                disabled={!!initial}
                placeholder="mycompany"
                className="w-full p-2.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-xl disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-400 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
              />
            </div>

            <div>
              <label
                htmlFor="client_base_domain"
                className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300"
              >
                Base Domain
              </label>
              <select
                id="client_base_domain"
                name="client_base_domain"
                value={baseDomain}
                onChange={(e) => setBaseDomain(e.target.value)}
                disabled={!!initial}
                className="w-full p-2.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-xl disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-400 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
              >
                <option value="amocrm.ru">amocrm.ru</option>
                <option value="kommo.com">kommo.com</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="amocrm_api_token"
                className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300"
              >
                {t('client_form_token')}
              </label>
              <div className="relative">
                <input
                  id="amocrm_api_token"
                  name="amocrm_api_token"
                  type={showToken ? 'text' : 'password'}
                  autoComplete="off"
                  data-lpignore="true"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={initial ? (lang === 'uz' ? 'O‘zgartirish uchun yangi tokenni kiriting (ixtiyoriy)' : 'Введите новый токен для замены (необязательно)') : 'eyJhbGciOi...'}
                  className="w-full p-2.5 pr-9 text-xs font-mono border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowToken(!showToken)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  tabIndex={-1}
                  title={showToken ? 'Hide token' : 'Show token'}
                >
                  {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="amocrm_token_expires_at"
                className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300"
              >
                {lang === 'uz' ? 'Token muddati tugashi' : 'Истечение токена (срок действия)'}
              </label>
              <input
                id="amocrm_token_expires_at"
                name="amocrm_token_expires_at"
                type="date"
                autoComplete="off"
                value={tokenExpiresAt}
                onChange={(e) => setTokenExpiresAt(e.target.value)}
                className="w-full p-2.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
              />
            </div>
          </div>

          {/* Modal Footer Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer shadow-xs"
            >
              {isSubmitting ? (lang === 'uz' ? 'Saqlanmoqda...' : 'Сохранение...') : t('save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
