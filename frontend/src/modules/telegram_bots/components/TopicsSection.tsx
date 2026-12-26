import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Check,
  RefreshCw,
  Plus,
  Trash2,
  ShieldAlert,
  MessageSquare,
  CheckCircle2,
  X,
  RotateCcw,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { LiveSaveBadge, ToggleSwitch } from '../../../shared/components/settings';
import { telegramBotsApi, TgTopicDto } from '../api/telegramBots.api';

interface TopicsSectionProps {
  accountId: number;
}

export default function TopicsSection({ accountId }: TopicsSectionProps) {
  const { lang } = useLanguage();
  const qc = useQueryClient();

  const [copied, setCopied] = useState(false);
  const [pollMsg, setPollMsg] = useState<string | null>(null);
  const [pollErr, setPollErr] = useState<string | null>(null);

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
      if (res.ok) {
        setPollErr(null);
        setPollMsg(
          lang === 'uz'
            ? `Yangilandi: ${res.connected || 0} ulandi, ${res.pendingAdded || 0} kutilmoqda`
            : `Обновлено: подключено ${res.connected || 0}, заявок ${res.pendingAdded || 0}`
        );
        setTimeout(() => setPollMsg(null), 4000);
      } else {
        setPollMsg(null);
        setPollErr(res.reason || (lang === 'uz' ? 'Yangilashda xatolik' : 'Ошибка при обновлении'));
      }
    },
    onError: (e: any) => {
      setPollMsg(null);
      setPollErr(
        e?.message ||
          (lang === 'uz'
            ? 'Telegram bilan sinxronlashda xatolik yuz berdi'
            : 'Ошибка синхронизации с Telegram')
      );
    },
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
  const botPausedWarning = Boolean(
    settingsQuery.data?.botConfigured && !settingsQuery.data?.botActive
  );

  return (
    <div className="space-y-5">
      {botPausedWarning && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert size={16} className="shrink-0" />
          <span>
            {lang === 'uz'
              ? 'Global bot hozir pauzada — admin paneldagi «TG-bot» tugmasida so‘rovni yoqing.'
              : 'Глобальный бот сейчас на паузе — включите опрос в кнопке «TG-бот» в шапке админки.'}
          </span>
        </div>
      )}

      {/* Connect command card */}
      <div className="ui-card p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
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
              className="h-8 px-3 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} className={pollMut.isPending ? 'animate-spin' : ''} />
              <span>{lang === 'uz' ? 'Yangilash' : 'Обновить'}</span>
            </button>
            <button
              type="button"
              onClick={() => regenMut.mutate()}
              disabled={regenMut.isPending}
              className="h-8 px-3 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
              title={lang === 'uz' ? 'Kodni yangilash' : 'Сгенерировать новый код'}
            >
              <RotateCcw size={13} />
              <span>{lang === 'uz' ? 'Yangi kod' : 'Новый код'}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 rounded-lg px-3.5 py-2.5">
          <code className="text-sm font-mono font-semibold text-indigo-700 dark:text-indigo-300 flex-1 break-all">
            {fullCmd || '...'}
          </code>
          <button
            type="button"
            onClick={handleCopy}
            className="h-8 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
            <span>{copied ? (lang === 'uz' ? 'Nusxalandi' : 'Скопировано') : (lang === 'uz' ? 'Nusxalash' : 'Копировать')}</span>
          </button>
        </div>

        {pollMsg && (
          <div className="text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-900/50 px-3 py-2 rounded-lg">
            {pollMsg}
          </div>
        )}
        {pollErr && (
          <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 px-3 py-2 rounded-lg flex items-center gap-2">
            <ShieldAlert size={14} className="shrink-0" />
            <span>{pollErr}</span>
          </div>
        )}
      </div>

      {/* Pending approvals */}
      {pendingTopics.length > 0 && (
        <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 text-sm font-bold">
            <ShieldAlert size={16} />
            <span>
              {lang === 'uz'
                ? `Tasdiqlash kutilayotgan mavzular (${pendingTopics.length})`
                : `Ожидают подтверждения (${pendingTopics.length})`}
            </span>
          </div>
          <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80">
            {lang === 'uz'
              ? 'Tasdiqlash faqat ushbu mavzuni faollashtiradi (foydalanuvchi global ro‘yxatga qo‘shilmaydi).'
              : 'Одобрение подключает только этот топик и не добавляет отправителя в глобальный список доступа.'}
          </p>
          <div className="space-y-2">
            {pendingTopics.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-900/40 rounded-lg px-4 py-3"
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
                    title={
                      lang === 'uz'
                        ? 'Faqat ushbu mavzuni tasdiqlash'
                        : 'Одобрить только этот топик (без добавления в глобальный список)'
                    }
                    className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <CheckCircle2 size={13} />
                    <span>{lang === 'uz' ? 'Mavzuni tasdiqlash' : 'Одобрить топик'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTopicMut.mutate(t.id)}
                    className="h-8 px-3 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors"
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
      <div className="ui-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <MessageSquare size={16} className="text-indigo-600 dark:text-indigo-400" />
            <span>{lang === 'uz' ? `Ulangan mavzular (${activeTopics.length})` : `Активные топики (${activeTopics.length})`}</span>
          </div>
          <LiveSaveBadge />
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
                className="flex flex-wrap items-center justify-between gap-3 border border-slate-200/80 dark:border-slate-800 rounded-lg px-4 py-3"
              >
                <div className="text-xs space-y-0.5 flex-1 min-w-[200px]">
                  {editingId === t.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.preventDefault();
                        }}
                        className="ui-control px-2.5 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => updateTopicMut.mutate({ id: t.id, data: { topicName: editingName } })}
                        className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
                      >
                        OK
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="h-8 px-2.5 text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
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
                      className="font-semibold text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer text-left"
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
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <ToggleSwitch
                      size="sm"
                      checked={t.isActive}
                      label={t.topicName}
                      onChange={(checked) => updateTopicMut.mutate({ id: t.id, data: { isActive: checked } })}
                    />
                    <span className="w-8">{t.isActive ? (lang === 'uz' ? 'Faol' : 'Вкл') : (lang === 'uz' ? 'O‘ch' : 'Выкл')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteTopicMut.mutate(t.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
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
          <div className="text-[11px] font-medium text-slate-500">
            {lang === 'uz' ? 'Qo‘lda mavzu qo‘shish' : 'Добавить топик вручную'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              value={mChatId}
              onChange={(e) => setMChatId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
              placeholder="chat_id (-100...)"
              className="ui-control px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            />
            <input
              type="text"
              value={mThreadId}
              onChange={(e) => setMThreadId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
              placeholder={lang === 'uz' ? 'thread_id (ixtiyoriy)' : 'thread_id (необяз.)'}
              className="ui-control px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            />
            <input
              type="text"
              value={mTopicName}
              onChange={(e) => setMTopicName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
              placeholder={lang === 'uz' ? 'Mavzu nomi' : 'Название топика'}
              className="ui-control px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            />
            <button
              type="button"
              onClick={() => addTopicMut.mutate()}
              disabled={!mChatId.trim() || addTopicMut.isPending}
              className="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus size={13} />
              <span>{lang === 'uz' ? 'Qo‘shish' : 'Добавить'}</span>
            </button>
          </div>
          {mErr && <div className="text-xs text-rose-600">{mErr}</div>}
        </div>
      </div>
    </div>
  );
}
