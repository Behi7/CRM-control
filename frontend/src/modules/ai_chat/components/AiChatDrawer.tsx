import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  History,
  Loader2,
  Send,
  Sparkles,
  SquarePen,
  X,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { TranslationKey } from '@/i18n/translations';
import ModalPortal from '@/shared/components/ModalPortal';
import { useAiChat } from '../context/AiChatContext';
import AiChatHistoryPanel from './AiChatHistoryPanel';
import AiChatMessage from './AiChatMessage';
import { getQuickPrompts } from './quickPrompts';

interface AiChatDrawerProps {
  isAiEnabled?: boolean;
  variant?: 'overlay' | 'docked';
}

const PAGE_CONTEXT_KEY_MAP: Record<string, TranslationKey> = {
  bi_analytics: 'ai_ctx_bi',
  managers: 'ai_ctx_managers',
  manager_detail: 'ai_ctx_manager_profile',
  quality_control: 'ai_ctx_qc',
  anomaly_deals: 'ai_ctx_anomalies',
  lead_detail: 'ai_ctx_lead',
  search: 'ai_ctx_search',
  stage_leads: 'ai_ctx_stages',
  predictions: 'ai_ctx_predictions',
  crm_nodes: 'ai_ctx_crm_nodes',
};

export default function AiChatDrawer({
  isAiEnabled,
  variant = 'overlay',
}: AiChatDrawerProps) {
  const { lang, t } = useLanguage();
  const {
    accountId,
    isOpen,
    closeChat,
    isHistoryOpen,
    setIsHistoryOpen,
    isLoadingMessages,
    pageContext,
    messages,
    sendMessage,
    startNewChat,
    isSending,
  } = useAiChat();

  const [input, setInput] = useState('');
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = (smooth = true) => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && messages.length > 1) {
      scrollToBottom(true);
    }
  }, [messages, isOpen]);

  useEffect(() => {
    if (!isOpen || variant === 'docked') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeChat();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, variant, closeChat]);

  const quickPrompts = useMemo(
    () => getQuickPrompts(lang, pageContext.page, pageContext.lead_id),
    [lang, pageContext.page, pageContext.lead_id]
  );

  const subtitle = useMemo(() => {
    const key = PAGE_CONTEXT_KEY_MAP[pageContext.page];
    if (!key) return t('ai_subtitle_default');
    const label = t(key);
    if (pageContext.page === 'lead_detail' && pageContext.lead_id) {
      return `${label} #${pageContext.lead_id}`;
    }
    return label;
  }, [pageContext.page, pageContext.lead_id, t]);

  const handleSend = (textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || isSending || !accountId) return;
    setInput('');
    sendMessage(text);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  if (!isOpen && variant !== 'docked') return null;

  const chatCard = (
    <div
      className={`h-full bg-white dark:bg-slate-900 flex flex-col relative ${
        variant === 'docked'
          ? 'w-full border-0 overflow-hidden'
          : 'w-screen sm:w-[500px] sm:max-w-[92vw] shadow-2xl border-l border-slate-200/80 dark:border-slate-800'
      }`}
    >
      {/* Header */}
      <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex justify-between items-center shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center relative shrink-0">
            <Sparkles size={18} />
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-50 dark:ring-slate-900 ${
                isAiEnabled ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
            />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-[15px] text-slate-900 dark:text-slate-50 leading-tight truncate">
              {t('ai_title')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={startNewChat}
            title={t('ai_new_chat')}
            aria-label={t('ai_new_chat')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <SquarePen size={16} />
          </button>
          <button
            type="button"
            onClick={() => setIsHistoryOpen(!isHistoryOpen)}
            title={t('ai_history')}
            aria-label={t('ai_history')}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              isHistoryOpen
                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800'
            }`}
          >
            <History size={17} />
          </button>
          <button
            type="button"
            onClick={closeChat}
            title={t('qc_close')}
            aria-label={t('qc_close')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Warning banner if API key/AI is not configured */}
      {isAiEnabled === false && (
        <div className="bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/40 px-4 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2 shrink-0">
          <AlertTriangle size={14} className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            {lang === 'uz'
              ? 'AI analitik yoqilmagan (Gemini API kaliti kiritilmagan).'
              : 'ИИ-Аналитик не активирован (в настройках аккаунта не указан API-ключ Gemini).'}
          </span>
        </div>
      )}

      {isHistoryOpen ? (
        <AiChatHistoryPanel />
      ) : (
        <>
          {/* Messages */}
          <div
            ref={messagesContainerRef}
            className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-slate-50/40 dark:bg-slate-950/40"
          >
            {isLoadingMessages ? (
              <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 size={18} className="animate-spin text-indigo-600 dark:text-indigo-400" />
                <span>{t('loading')}</span>
              </div>
            ) : (
              messages.map((m) => <AiChatMessage key={m.id} message={m} t={t} />)
            )}

            {isSending && (
              <div className="flex items-start gap-2">
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl rounded-tl-sm px-4 py-3 flex items-center gap-2 text-slate-500 dark:text-slate-400 text-[13px]">
                  <Loader2 size={15} className="animate-spin text-indigo-600 dark:text-indigo-400" />
                  <span>{t('ai_analyzing')}</span>
                </div>
              </div>
            )}
          </div>

          {/* Quick prompt suggestions */}
          <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap gap-1.5 shrink-0">
            {quickPrompts.map((qp, i) => {
              const Icon = qp.icon;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSend(qp.query)}
                  disabled={isSending}
                  className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-indigo-50 dark:bg-slate-800/60 dark:hover:bg-indigo-950/40 text-slate-700 hover:text-indigo-700 dark:text-slate-300 dark:hover:text-indigo-300 border border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-200 dark:hover:border-indigo-800/60 font-medium transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Icon size={12} className="text-indigo-500 dark:text-indigo-400" />
                  <span>{qp.label}</span>
                </button>
              );
            })}
          </div>

          {/* Input Box */}
          <div className="p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200/80 dark:border-slate-800 shrink-0">
            <div className="relative flex items-center">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={1}
                placeholder={t('ai_input_placeholder')}
                disabled={isSending}
                className="w-full pr-12 pl-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-[13px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none transition-colors max-h-32 overflow-y-auto"
              />
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={!input.trim() || isSending}
                className="absolute right-2 p-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {isSending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              </button>
            </div>
            <p className="text-[10px] text-slate-400 dark:text-slate-500 text-center mt-1.5">
              {t('ai_footer_hint')}
            </p>
          </div>
        </>
      )}
    </div>
  );

  if (variant === 'docked') {
    return chatCard;
  }

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[60] overflow-hidden">
        <div
          className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
          onClick={closeChat}
        />
        <div className="fixed inset-y-0 right-0 max-w-full flex pl-0 sm:pl-10 h-full">
          {chatCard}
        </div>
      </div>
    </ModalPortal>
  );
}
