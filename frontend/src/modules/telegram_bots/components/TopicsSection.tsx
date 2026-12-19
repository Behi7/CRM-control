import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Check,
  RefreshCw,
  Plus,
  Trash2,
  UserCheck,
  ShieldAlert,
  MessageSquare,
  CheckCircle2,
  X,
  RotateCcw,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { telegramBotsApi, TgTopicDto } from '../api/telegramBots.api';

interface TopicsSectionProps {
  accountId: number;
}

export default function TopicsSection({ accountId }: TopicsSectionProps) {
  const { lang } = useLanguage();
  const qc = useQueryClient();

  const [copied, setCopied] = useState(false);
  const [pollMsg, setPollMsg] = useState<string | null>(null);

  // Allowlist form
  const [auTgId, setAuTgId] = useState('');
  const [auUsername, setAuUsername] = useState('');
  const [auName, setAuName] = useState('');
  const [auErr, setAuErr] = useState('');

  // Manual topic form
  const [mChatId, setMChatId] = useState('');
  const [mChatTitle, setMChatTitle] = useState('');
  const [mThreadId, setMThreadId] = useState('');
  const [mTopicName, setMTopicName] = useState('General');
  const [mErr, setMErr] = useState('');

  // Inline rename
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');

  const settingsQuery = useQuery({
    queryKey: ['tg-settings', accountId],
    queryFn: () => telegramBotsApi.getSettings(accountId),
    enabled: !!accountId,
  });

  const allowedQuery = useQuery({
    queryKey: ['tg-allowed', accountId],
    queryFn: () => telegramBotsApi.listAllowedUsers(accountId),
    enabled: !!accountId,
  });

  const topicsQuery = useQuery({
    queryKey: ['tg-topics', accountId],
    queryFn: () => telegramBotsApi.listTopics(accountId),
    enabled: !!accountId,
  });

  const regenMut = useMutation({
    mutationFn: () => telegramBotsApi.regenerateCode(accountId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tg-settings', accountId] }),
  });

  const pollMut = useMutation({
    mutationFn: () => telegramBotsApi.pollUpdates(accountId),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['tg-topics', accountId] });
      qc.invalidateQueries({ queryKey: ['tg-allowed', accountId] });
      setPollMsg(
        res.ok
          ? lang === 'uz'
            ? `Yangilandi: ${res.connected || 0} ulandi, ${res.pendingAdded || 0} kutilmoqda`
            : `Обновлено: подключено ${res.connected || 0}, заявок ${res.pendingAdded || 0}`
          : res.reason || 'Error'
      );
      setTimeout(() => setPollMsg(null), 4000);
    },
  });

  const addAllowedMut = useMutation({
    mutationFn: () =>
      telegramBotsApi.addAllowedUser(accountId, {
        telegramUserId: auTgId.trim() || undefined,
        username: auUsername.trim() || undefined,
        displayName: auName.trim() || undefined,
      }),
    onSuccess: () => {
      setAuTgId('');
      setAuUsername('');
      setAuName('');
      setAuErr('');
      qc.invalidateQueries({ queryKey: ['tg-allowed', accountId] });
    },
    onError: (e: any) => setAuErr(e?.message || 'Error'),
  });

  const delAllowedMut = useMutation({
    mutationFn: (id: number) => telegramBotsApi.deleteAllowedUser(accountId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tg-allowed', accountId] }),
  });

  const addTopicMut = useMutation({
    mutationFn: () =>
      telegramBotsApi.createTopic(accountId, {
        chatId: mChatId.trim(),
        chatTitle: mChatTitle.trim() || undefined,
        threadId: mThreadId.trim() ? parseInt(mThreadId.trim(), 10) : null,
        topicName: mTopicName.trim() || 'General',
        isActive: true,
      }),
    onSuccess: () => {
      setMChatId('');
      setMChatTitle('');
      setMThreadId('');
      setMTopicName('General');
      setMErr('');
      qc.invalidateQueries({ queryKey: ['tg-topics', accountId] });
    },
    onError: (e: any) => setMErr(e?.message || 'Error'),
  });

  const approveMut = useMutation({
    mutationFn: (id: number) => telegramBotsApi.approveTopic(accountId, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tg-topics', accountId] });
      qc.invalidateQueries({ queryKey: ['tg-allowed', accountId] });
    },
  });

  const updateTopicMut = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Pick<TgTopicDto, 'topicName' | 'isActive'>> }) =>
      telegramBotsApi.updateTopic(accountId, id, data),
    onSuccess: () => {
      setEditingId(null);
      qc.invalidateQueries({ queryKey: ['tg-topics', accountId] });
      qc.invalidateQueries({ queryKey: ['tg-schedules', accountId] });
    },
  });

  const deleteTopicMut = useMutation({
    mutationFn: (id: number) => telegramBotsApi.deleteTopic(accountId, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tg-topics', accountId] });
      qc.invalidateQueries({ queryKey: ['tg-schedules', accountId] });
    },
  });

  const connectCmd = settingsQuery.data?.connectCommand || '';
  const botUsername = settingsQuery.data?.botUsername;
  const fullCmd = botUsername && connectCmd ? `/start@${botUsername} ${settingsQuery.data?.connectCode}` : connectCmd;

  const handleCopy = () => {
    if (!fullCmd) return;
    navigator.clipboard.writeText(fullCmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const topics = topicsQuery.data || [];
  const pendingTopics = topics.filter((t) => t.status === 'pending');
  const activeTopics = topics.filter((t) => t.status === 'active');
  const allowed = allowedQuery.data || [];

  return (
    <div className="space-y-5">
      {/* Connect command card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'uz' ? 'Guruh yoki mavzuni ulash' : 'Подключение группы или топика'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lang === 'uz'
                ? 'Botni Telegram guruhiga qo‘shing va kerakli mavzuga quyidagi buyruqni yuboring.'
                : 'Добавьте бота в Telegram-группу и отправьте эту команду внутри нужного топика (или General).'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => pollMut.mutate()}
              disabled={pollMut.isPending}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} className={pollMut.isPending ? 'animate-spin' : ''} />
              <span>{lang === 'uz' ? 'Yangilash' : 'Обновить'}</span>
            </button>
            <button
              type="button"
              onClick={() => regenMut.mutate()}
              disabled={regenMut.isPending}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
              title={lang === 'uz' ? 'Kodni yangilash' : 'Сгенерировать новый код'}
            >
              <RotateCcw size={13} />
              <span>{lang === 'uz' ? 'Yangi kod' : 'Новый код'}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5">
          <code className="text-sm font-mono font-semibold text-sky-700 dark:text-sky-300 flex-1 break-all">
            {fullCmd || '...'}
          </code>
          <button
            type="button"
            onClick={handleCopy}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
            <span>{copied ? (lang === 'uz' ? 'Nusxalandi' : 'Скопировано') : (lang === 'uz' ? 'Nusxalash' : 'Копировать')}</span>
          </button>
        </div>

        {pollMsg && (
          <div className="text-xs text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 px-3 py-2 rounded-xl">
            {pollMsg}
          </div>
        )}
      </div>

      {/* Pending approvals */}
      {pendingTopics.length > 0 && (
        <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 text-sm font-bold">
            <ShieldAlert size={16} />
            <span>
              {lang === 'uz'
                ? `Tasdiqlash kutilayotgan mavzular (${pendingTopics.length})`
                : `Ожидают подтверждения (${pendingTopics.length})`}
            </span>
          </div>
          <div className="space-y-2">
            {pendingTopics.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-900/40 rounded-xl px-4 py-3"
              >
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {t.topicName}{' '}
                    <span className="font-normal text-slate-500">
                      ({t.chatTitle || t.chatId}{t.threadId != null ? ` · #${t.threadId}` : ''})
                    </span>
                  </div>
                  <div className="text-slate-500">
                    {lang === 'uz' ? 'Yuboruvchi:' : 'Отправитель:'}{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {t.requestedByName || '—'}
                      {t.requestedByUsername ? ` (@${t.requestedByUsername})` : ''}
                      {t.requestedByTgId ? ` · ID ${t.requestedByTgId}` : ''}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => approveMut.mutate(t.id)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 size={13} />
                    <span>{lang === 'uz' ? 'Tasdiqlash' : 'Одобрить'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTopicMut.mutate(t.id)}
                    className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <X size={13} />
                    <span>{lang === 'uz' ? 'Rad etish' : 'Отклонить'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active topics */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <MessageSquare size={16} className="text-sky-600" />
          <span>{lang === 'uz' ? `Ulangan mavzular (${activeTopics.length})` : `Активные топики (${activeTopics.length})`}</span>
        </div>

        {activeTopics.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            {lang === 'uz' ? 'Hozircha ulangan mavzular yo‘q' : 'Подключённых топиков пока нет'}
          </div>
        ) : (
          <div className="space-y-2">
            {activeTopics.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3"
              >
                <div className="text-xs space-y-0.5 flex-1 min-w-[200px]">
                  {editingId === t.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => updateTopicMut.mutate({ id: t.id, data: { topicName: editingName } })}
                        className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        OK
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2 py-1 text-slate-500 cursor-pointer"
                      >
                        {lang === 'uz' ? 'Bekor' : 'Отмена'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(t.id);
                        setEditingName(t.topicName);
                      }}
                      className="font-bold text-slate-900 dark:text-white hover:text-sky-600 cursor-pointer text-left"
                      title={lang === 'uz' ? 'Nomini o‘zgartirish' : 'Нажмите, чтобы переименовать'}
                    >
                      {t.topicName}
                    </button>
                  )}
                  <div className="text-slate-500">
                    {t.chatTitle || 'Group'} · chat_id: <code>{t.chatId}</code>
                    {t.threadId != null ? <> · thread_id: <code>{t.threadId}</code></> : ' · General'}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={t.isActive}
                      onChange={(e) => updateTopicMut.mutate({ id: t.id, data: { isActive: e.target.checked } })}
                      className="rounded border-slate-300 text-sky-600"
                    />
                    <span>{t.isActive ? (lang === 'uz' ? 'Faol' : 'Вкл') : (lang === 'uz' ? 'O‘ch' : 'Выкл')}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => deleteTopicMut.mutate(t.id)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Manual add topic */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-semibold text-slate-500">
            {lang === 'uz' ? 'Qo‘lda mavzu qo‘shish' : 'Добавить топик вручную'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              value={mChatId}
              onChange={(e) => setMChatId(e.target.value)}
              placeholder="chat_id (-100...)"
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            />
            <input
              type="text"
              value={mThreadId}
              onChange={(e) => setMThreadId(e.target.value)}
              placeholder={lang === 'uz' ? 'thread_id (ixtiyoriy)' : 'thread_id (необяз.)'}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            />
            <input
              type="text"
              value={mTopicName}
              onChange={(e) => setMTopicName(e.target.value)}
              placeholder={lang === 'uz' ? 'Mavzu nomi' : 'Название топика'}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            />
            <button
              type="button"
              onClick={() => addTopicMut.mutate()}
              disabled={!mChatId.trim() || addTopicMut.isPending}
              className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus size={13} />
              <span>{lang === 'uz' ? 'Qo‘shish' : 'Добавить'}</span>
            </button>
          </div>
          {mErr && <div className="text-xs text-rose-600">{mErr}</div>}
        </div>
      </div>

      {/* Allowed Users */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <UserCheck size={16} className="text-emerald-600" />
          <span>{lang === 'uz' ? 'Ruxsat etilgan foydalanuvchilar (Allowlist)' : 'Разрешённые пользователи (Allowlist)'}</span>
        </div>
        <p className="text-xs text-slate-500">
          {lang === 'uz'
            ? 'Ushbu foydalanuvchilar guruhda /start buyrug‘ini yuborganda mavzu darhol tasdiqlanadi.'
            : 'Их команды /start будут подключать топик сразу. Остальные попадут в очередь «Ожидают подтверждения».'}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            type="text"
            value={auTgId}
            onChange={(e) => setAuTgId(e.target.value)}
            placeholder="Telegram User ID"
            className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
          />
          <input
            type="text"
            value={auUsername}
            onChange={(e) => setAuUsername(e.target.value)}
            placeholder="@username"
            className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
          />
          <input
            type="text"
            value={auName}
            onChange={(e) => setAuName(e.target.value)}
            placeholder={lang === 'uz' ? 'Izoh / Ism' : 'Имя / комментарий'}
            className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
          />
          <button
            type="button"
            onClick={() => addAllowedMut.mutate()}
            disabled={(!auTgId.trim() && !auUsername.trim()) || addAllowedMut.isPending}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus size={13} />
            <span>{lang === 'uz' ? 'Qo‘shish' : 'Добавить'}</span>
          </button>
        </div>
        {auErr && <div className="text-xs text-rose-600">{auErr}</div>}

        {allowed.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {allowed.map((u) => (
              <div key={u.id} className="flex items-center justify-between py-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-slate-900 dark:text-white">{u.displayName || '—'}</span>
                  {u.username && <span className="text-sky-600 dark:text-sky-400">@{u.username}</span>}
                  {u.telegramUserId && <code className="text-slate-500">ID {u.telegramUserId}</code>}
                </div>
                <button
                  type="button"
                  onClick={() => delAllowedMut.mutate(u.id)}
                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
