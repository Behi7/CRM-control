import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { AiChatSessionItem } from '../api/ai-chat.api';
import { useAiChat } from '../context/AiChatContext';

type GroupBucket = 'today' | 'yesterday' | 'earlier';

function getSessionBucket(iso: string | null): GroupBucket {
  if (!iso) return 'earlier';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'earlier';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const t = d.getTime();

  if (t >= startOfToday) return 'today';
  if (t >= startOfYesterday) return 'yesterday';
  return 'earlier';
}

function formatSessionDate(iso: string | null, lang: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const locale = lang === 'uz' ? 'uz-UZ' : 'ru-RU';
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

export default function AiChatHistoryPanel() {
  const { lang, t } = useLanguage();
  const {
    sessions,
    activeSessionId,
    isLoadingSessions,
    selectSession,
    startNewChat,
    renameSession,
    deleteSession,
    setIsHistoryOpen,
  } = useAiChat();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const grouped = useMemo(() => {
    const groups: Record<GroupBucket, AiChatSessionItem[]> = {
      today: [],
      yesterday: [],
      earlier: [],
    };
    for (const s of sessions) {
      groups[getSessionBucket(s.updatedAt || s.createdAt)].push(s);
    }
    return groups;
  }, [sessions]);

  const startEdit = (e: React.MouseEvent, session: AiChatSessionItem) => {
    e.stopPropagation();
    setEditingId(session.id);
    setDraftTitle(session.title);
  };

  const cancelEdit = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingId(null);
    setDraftTitle('');
  };

  const commitEdit = async (e: React.MouseEvent | React.FormEvent, sessionId: number) => {
    e.stopPropagation();
    e.preventDefault();
    const clean = draftTitle.trim();
    if (!clean || busyId) return;
    setBusyId(sessionId);
    try {
      await renameSession(sessionId, clean);
      setEditingId(null);
      setDraftTitle('');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (e: React.MouseEvent, sessionId: number) => {
    e.stopPropagation();
    if (busyId) return;
    setBusyId(sessionId);
    try {
      await deleteSession(sessionId);
    } finally {
      setBusyId(null);
    }
  };

  const bucketLabels: Record<GroupBucket, string> = {
    today: t('ai_history_today'),
    yesterday: t('ai_history_yesterday'),
    earlier: t('ai_history_earlier'),
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-slate-50/40 dark:bg-slate-950/40">
      {/* Sub-header */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setIsHistoryOpen(false)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft size={14} />
          <span>{t('ai_history_back')}</span>
        </button>

        <button
          type="button"
          onClick={startNewChat}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer"
        >
          <Plus size={13} />
          <span>{t('ai_new_chat')}</span>
        </button>
      </div>

      {/* Sessions list */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
        {isLoadingSessions ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 size={16} className="animate-spin text-indigo-600 dark:text-indigo-400" />
            <span>{t('loading')}</span>
          </div>
        ) : sessions.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <MessageSquare size={26} className="mx-auto text-slate-300 dark:text-slate-600" />
            <p className="text-[13px] text-slate-500 dark:text-slate-400">{t('ai_history_empty')}</p>
          </div>
        ) : (
          (['today', 'yesterday', 'earlier'] as const).map((bucket) => {
            const list = grouped[bucket];
            if (list.length === 0) return null;
            return (
              <div key={bucket} className="space-y-1.5">
                <div className="ui-section-label px-2">
                  {bucketLabels[bucket]}
                </div>
                <div className="space-y-1">
                  {list.map((s) => {
                    const isActive = s.id === activeSessionId;
                    const isEditing = s.id === editingId;
                    const isBusy = s.id === busyId;

                    return (
                      <div
                        key={s.id}
                        onClick={() => {
                          if (!isEditing) selectSession(s.id);
                        }}
                        className={`group rounded-xl px-3 py-2.5 border transition-colors flex items-center justify-between gap-2 ${
                          isEditing ? '' : 'cursor-pointer'
                        } ${
                          isActive
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/70 text-indigo-900 dark:text-indigo-200'
                            : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        {isEditing ? (
                          <form
                            onSubmit={(e) => commitEdit(e, s.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="flex-1 flex items-center gap-1.5 min-w-0"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') cancelEdit();
                              }}
                              className="flex-1 min-w-0 px-2 py-1 text-xs rounded-lg border border-indigo-500 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                            />
                            <button
                              type="submit"
                              disabled={isBusy}
                              className="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded cursor-pointer"
                            >
                              <Check size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={cancelEdit}
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
                            >
                              <X size={14} />
                            </button>
                          </form>
                        ) : (
                          <>
                            <div className="min-w-0 flex-1">
                              <div
                                className={`text-xs font-medium truncate ${
                                  isActive
                                    ? 'text-indigo-900 dark:text-indigo-200'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {s.title}
                              </div>
                              <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
                                {formatSessionDate(s.updatedAt || s.createdAt, lang)}
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                              <button
                                type="button"
                                onClick={(e) => startEdit(e, s)}
                                title={t('ai_history_rename')}
                                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleDelete(e, s.id)}
                                disabled={isBusy}
                                title={t('ai_history_delete')}
                                className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                              >
                                {isBusy ? (
                                  <Loader2 size={13} className="animate-spin" />
                                ) : (
                                  <Trash2 size={13} />
                                )}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
