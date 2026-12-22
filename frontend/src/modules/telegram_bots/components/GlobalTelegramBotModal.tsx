import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  Wifi,
  UserCheck,
  Plus,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import ModalPortal from '../../../shared/components/ModalPortal';
import { telegramBotsApi } from '../api/telegramBots.api';

interface GlobalTelegramBotModalProps {
  onClose: () => void;
}

export default function GlobalTelegramBotModal({ onClose }: GlobalTelegramBotModalProps) {
  const { lang } = useLanguage();
  const qc = useQueryClient();

  const [botToken, setBotToken] = useState('');
  const [botActive, setBotActive] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [globalMsg, setGlobalMsg] = useState<string | null>(null);

  // Global allowlist form
  const [auTgId, setAuTgId] = useState('');
  const [auUsername, setAuUsername] = useState('');
  const [auName, setAuName] = useState('');
  const [auErr, setAuErr] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
      setBotActive(globalQuery.data.hasToken ? Boolean(globalQuery.data.isActive) : true);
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
      setTestResult(null);
      setGlobalMsg(
        lang === 'uz'
          ? `Saqlandi (${res.botUsername ? '@' + res.botUsername : 'token'})`
          : `Сохранено (${res.botUsername ? '@' + res.botUsername : 'токен'})`
      );
      qc.invalidateQueries({ queryKey: ['tg-global-config'] });
      qc.invalidateQueries({ queryKey: ['tg-settings'] });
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
    <ModalPortal>
    <div
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col border border-slate-200 dark:border-slate-800 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-sky-600 to-indigo-600 text-white flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/15 rounded-xl">
              <Bot size={20} />
            </div>
            <div>
              <h2 className="font-bold text-base leading-tight">
                {lang === 'uz' ? 'Global Telegram-bot' : 'Глобальный Telegram-бот'}
              </h2>
              <p className="text-xs text-sky-100">
                {lang === 'uz'
                  ? 'Yagona platforma boti va ruxsat etilgan foydalanuvchilar'
                  : 'Единый бот платформы и глобальный список доступа для /start'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-white/75 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Section 1: Bot connection */}
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {lang === 'uz' ? 'Botni ulash' : 'Подключение общего бота'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      isHealthy
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${isHealthy ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                    {cfg?.botUsername
                      ? `@${cfg.botUsername} · ${cfg.isActive ? (lang === 'uz' ? 'Faol' : 'Активен') : (lang === 'uz' ? 'Pauzada' : 'На паузе')}`
                      : cfg?.hasToken
                      ? lang === 'uz' ? 'Token bor' : 'Токен сохранён'
                      : lang === 'uz' ? 'Token yo‘q' : 'Токен не задан'}
                  </span>
                </div>
                {cfg?.lastPolledAt && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'uz' ? 'Oxirgi so‘rov:' : 'Последний опрос:'}{' '}
                    {new Date(cfg.lastPolledAt).toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU')}
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={botActive}
                  onChange={(e) => setBotActive(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                <span>{lang === 'uz' ? 'So‘rov va yuborish faol' : 'Опрос и рассылка активны'}</span>
              </label>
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
                onChange={(e) => setBotToken(e.target.value)}
                placeholder={
                  cfg?.hasToken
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
                className="px-3 py-2 text-xs font-semibold rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {testMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Wifi size={13} />}
                <span>{lang === 'uz' ? 'Tekshirish' : 'Проверить'}</span>
              </button>
              <button
                type="button"
                onClick={() => saveGlobalMut.mutate()}
                disabled={saveGlobalMut.isPending}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-sky-600 hover:bg-sky-700 text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {saveGlobalMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                <span>{lang === 'uz' ? 'Saqlash' : 'Сохранить'}</span>
              </button>
            </form>

            {cfg?.lastError && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/50 rounded-xl px-3 py-2 flex items-center gap-1.5">
                <AlertCircle size={13} className="shrink-0" />
                <span className="break-words">{cfg.lastError}</span>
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
                {testResult.ok ? <CheckCircle2 size={14} className="shrink-0" /> : <AlertCircle size={14} className="shrink-0" />}
                <span>{testResult.message}</span>
              </div>
            )}

            {globalMsg && (
              <div className="text-xs px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 size={14} className="shrink-0" />
                <span>{globalMsg}</span>
              </div>
            )}
          </div>

          {/* Section 2: Global Allowed Users */}
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3.5">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <UserCheck size={16} className="text-emerald-600" />
              <span>
                {lang === 'uz'
                  ? `Tasdiqlangan foydalanuvchilar (${allowed.length})`
                  : `Подтверждённые пользователи (${allowed.length})`}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'uz'
                ? 'Faqat ushbu foydalanuvchilar istalgan guruhda /start <kod> buyrug‘i bilan mavzularni avtomatik ulaydi.'
                : 'Только эти пользователи автоматически подключают топики по команде /start <код> в любой группе.'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                name="tg_allow_id"
                type="text"
                autoComplete="off"
                value={auTgId}
                onChange={(e) => setAuTgId(e.target.value)}
                placeholder="Telegram ID"
                className="px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              <input
                name="tg_allow_username"
                type="text"
                autoComplete="off"
                value={auUsername}
                onChange={(e) => setAuUsername(e.target.value)}
                placeholder="@username"
                className="px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              <input
                name="tg_allow_name"
                type="text"
                autoComplete="off"
                value={auName}
                onChange={(e) => setAuName(e.target.value)}
                placeholder={lang === 'uz' ? 'Ism / Izoh' : 'Имя / комментарий'}
                className="px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => addAllowedMut.mutate()}
                disabled={(!auTgId.trim() && !auUsername.trim()) || addAllowedMut.isPending}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {addAllowedMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                <span>{lang === 'uz' ? 'Qo‘shish' : 'Добавить'}</span>
              </button>
            </div>
            {auErr && <div className="text-xs text-rose-600 dark:text-rose-400">{auErr}</div>}

            {allowedQuery.isLoading ? (
              <div className="py-4 flex justify-center">
                <Loader2 size={18} className="animate-spin text-sky-600" />
              </div>
            ) : allowed.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center bg-slate-50 dark:bg-slate-800/40 rounded-xl">
                {lang === 'uz'
                  ? 'Ro‘yxat bo‘sh — barcha /start so‘rovlari tasdiqlashga tushadi'
                  : 'Список пуст — все команды /start будут попадать в очередь подтверждения'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {allowed.map((u) => (
                  <div key={u.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-900 dark:text-white">{u.displayName || '—'}</span>
                      {u.username && <span className="text-sky-600 dark:text-sky-400">@{u.username}</span>}
                      {u.telegramUserId && <code className="text-slate-500">ID {u.telegramUserId}</code>}
                    </div>
                    <button
                      type="button"
                      onClick={() => delAllowedMut.mutate(u.id)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      title={lang === 'uz' ? 'O‘chirish' : 'Удалить'}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50/80 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
          >
            {lang === 'uz' ? 'Yopish' : 'Закрыть'}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
