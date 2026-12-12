import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Headphones,
  History,
  Lightbulb,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
  SquarePen,
  TrendingDown,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { TranslationKey } from '@/i18n/translations';
import { useAiChat } from '../context/AiChatContext';
import AiChatHistoryPanel from './AiChatHistoryPanel';

interface AiChatDrawerProps {
  isAiEnabled?: boolean;
  variant?: 'overlay' | 'docked';
}

const TOOL_KEY_MAP: Record<string, TranslationKey> = {
  reference_data: 'ai_tool_reference_data',
  sales_analytics: 'ai_tool_sales_analytics',
  stage_analytics: 'ai_tool_stage_analytics',
  managers_overview: 'ai_tool_managers_overview',
  manager_detail: 'ai_tool_manager_detail',
  search_leads: 'ai_tool_search_leads',
  lead_detail: 'ai_tool_lead_detail',
  qc_calls: 'ai_tool_qc_calls',
  qc_call_detail: 'ai_tool_qc_call_detail',
  anomaly_deals: 'ai_tool_anomaly_deals',
  deal_forensic: 'ai_tool_deal_forensic',
  predictions: 'ai_tool_predictions',
};

function formatInline(str: string): React.ReactNode[] {
  const parts = str.split(/(\*\*.*?\*\*|`.*?`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900 dark:text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="bg-slate-100 dark:bg-slate-800 text-purple-700 dark:text-purple-300 px-1 py-0.5 rounded text-xs font-mono"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function FormattedMessage({ text }: { text: string }) {
  const lines = text.split('\n');

  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1.5" />;
        }
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="font-bold text-slate-900 dark:text-slate-100 mt-2 text-sm">
              {formatInline(trimmed.replace('### ', ''))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3
              key={idx}
              className="font-bold text-slate-900 dark:text-slate-100 mt-2.5 text-base border-b border-slate-200 dark:border-slate-800 pb-0.5"
            >
              {formatInline(trimmed.replace('## ', ''))}
            </h3>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 ml-1">
              <span className="text-purple-600 dark:text-purple-400 font-bold shrink-0 mt-0.5">•</span>
              <span>{formatInline(trimmed.substring(2))}</span>
            </div>
          );
        }
        const numberedMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
        if (numberedMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 ml-1">
              <span className="text-purple-600 dark:text-purple-400 font-semibold shrink-0 mt-0.5">
                {numberedMatch[1]}.
              </span>
              <span>{formatInline(numberedMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{formatInline(line)}</p>;
      })}
    </div>
  );
}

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

  const quickPrompts = useMemo(() => {
    const isUz = lang === 'uz';
    if (pageContext.page === 'managers' || pageContext.page === 'manager_detail') {
      return [
        {
          icon: Users,
          label: isUz ? 'Menejerlar reytingi' : 'Рейтинг менеджеров',
          query: isUz
            ? 'Menejerlar samaradorligi, tushumi va CRM intizomini solishtirib ber.'
            : 'Сравни эффективность, выручку и CRM-дисциплину менеджеров за текущий период.',
        },
        {
          icon: AlertTriangle,
          label: isUz ? 'Vazifasiz bitimlar' : 'Сделки без задач',
          query: isUz
            ? 'Qaysi menejerlarda vazifasiz yoki muddati o‘tgan bitimlar ko‘p?'
            : 'У кого из менеджеров больше всего сделок без задач и с просрочками?',
        },
        {
          icon: Lightbulb,
          label: isUz ? 'ROP uchun tavsiyalar' : 'Советы РОПу',
          query: isUz
            ? 'Jamoa bo‘yicha 3-4 ta aniq boshqaruv tavsiyasini ber.'
            : 'Дай 3-4 конкретные управленческие рекомендации для РОПа по команде.',
        },
      ];
    }
    if (pageContext.page === 'quality_control') {
      return [
        {
          icon: Headphones,
          label: isUz ? 'Asosiy xatolar' : 'Главные ошибки в звонках',
          query: isUz
            ? 'Qo‘ng‘iroqlar sifat nazorati bo‘yicha eng ko‘p uchrayotgan xatolarni tahlil qil.'
            : 'Проанализируй статистику контроля качества и главные нарушения скриптов.',
        },
        {
          icon: TrendingDown,
          label: isUz ? 'Past balli qo‘ng‘iroqlar' : 'Звонки с низким баллом',
          query: isUz
            ? 'Oxirgi past baholangan qo‘ng‘iroqlarni ko‘rib chiq va muammolarni ayt.'
            : 'Разбери последние звонки с низким баллом и назови ключевые проблемы.',
        },
      ];
    }
    if (pageContext.page === 'anomaly_deals') {
      return [
        {
          icon: ShieldAlert,
          label: isUz ? 'Soxta rad sabablari' : 'Спорные отказы',
          query: isUz
            ? 'Menejer aybi bilan boy berilgan anomal bitimlar va soxta sabablarni ko‘rsat.'
            : 'Покажи аномальные слитые сделки по вине менеджеров и расхождения в причинах отказа.',
        },
        {
          icon: Lightbulb,
          label: isUz ? 'Qutqarish rejasi' : 'План спасения',
          query: isUz
            ? 'Qaysi yo‘qotilgan bitimlarni qayta tiklash mumkin va qanday?'
            : 'Какие из потерянных сделок стоит попытаться реанимировать и как?',
        },
      ];
    }
    if (pageContext.page === 'lead_detail' && pageContext.lead_id) {
      return [
        {
          icon: Clock,
          label: isUz ? 'Bitim tahlili' : 'Разбор сделки',
          query: isUz
            ? `Joriy #${pageContext.lead_id} bitim tarixi, bosqichlari va keyingi qadamlarni tahlil qil.`
            : `Разбери текущую сделку #${pageContext.lead_id}: историю этапов, задержки, задачи и риски.`,
        },
      ];
    }
    return [
      {
        icon: Clock,
        label: isUz ? 'Tor joylar va bosqichlar' : 'Узкие места на этапах',
        query: isUz
          ? 'Voronka bosqichlari vaqtini tahlil qil va eng katta tor joylar qayerdaligini ko‘rsat.'
          : 'Проанализируй время на этапах воронок и покажи, где самые сильные узкие места.',
      },
      {
        icon: AlertTriangle,
        label: isUz ? 'Byudjet yo‘qotishlari' : 'Утечки и риски',
        query: isUz
          ? 'Qayerda eng ko‘p pul yo‘qotyapmiz va qaysi bitimlar xavf ostida?'
          : 'Где мы теряем больше всего выручки и какие открытые сделки сейчас в зоне риска?',
      },
      {
        icon: Users,
        label: isUz ? 'Menejerlar samaradorligi' : 'Эффективность команды',
        query: isUz
          ? 'Menejerlar ishi, konversiyasi va CRM intizomini qisqacha bahola.'
          : 'Оцени работу менеджеров, конверсию и соблюдение CRM-дисциплины.',
      },
    ];
  }, [lang, pageContext.page, pageContext.lead_id]);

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
      className={`w-full h-full bg-white dark:bg-slate-900 flex flex-col relative ${
        variant === 'docked'
          ? 'border-0 overflow-hidden'
          : 'w-screen max-w-lg h-full shadow-2xl border-l border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Header */}
      <div className="px-5 py-4 bg-gradient-to-r from-slate-900 via-purple-950 to-indigo-950 text-white flex justify-between items-center shrink-0 shadow">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            <div className="w-9 h-9 rounded-xl bg-purple-600/30 border border-purple-400/40 flex items-center justify-center text-purple-300">
              <Sparkles size={20} className="fill-yellow-400 text-yellow-400" />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
            </span>
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-base text-white truncate">{t('ai_title')}</h3>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={startNewChat}
            title={t('ai_new_chat')}
            aria-label={t('ai_new_chat')}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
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
                ? 'bg-white/20 text-white'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <History size={17} />
          </button>
          <button
            type="button"
            onClick={closeChat}
            title={t('qc_close')}
            aria-label={t('qc_close')}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Warning banner if API key/AI is not configured */}
      {isAiEnabled === false && (
        <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800/60 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2 shrink-0">
          <AlertTriangle size={15} className="shrink-0 text-amber-600 dark:text-amber-400" />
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
            className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-slate-50/50 dark:bg-slate-950/60"
          >
            {isLoadingMessages ? (
              <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 size={18} className="animate-spin text-purple-600" />
                <span>{t('loading')}</span>
              </div>
            ) : (
              messages.map((m) => {
                const isUser = m.role === 'user';
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-3 shadow-xs ${
                        isUser
                          ? 'bg-blue-600 text-white rounded-tr-xs'
                          : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-tl-xs'
                      }`}
                    >
                      {isUser ? (
                        <p className="text-sm whitespace-pre-wrap">{m.text}</p>
                      ) : (
                        <FormattedMessage text={m.text} />
                      )}
                    </div>

                    {!isUser && m.usedTools && m.usedTools.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 mt-1.5 px-1 max-w-[88%]">
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 mr-0.5">
                          {t('ai_used_tools_label')}:
                        </span>
                        {m.usedTools.map((toolKey) => {
                          const labelKey = TOOL_KEY_MAP[toolKey];
                          return (
                            <span
                              key={toolKey}
                              className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70"
                            >
                              {labelKey ? t(labelKey) : toolKey}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1">
                      {m.timestamp}
                    </span>
                  </div>
                );
              })
            )}

            {isSending && (
              <div className="flex items-start gap-2">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl rounded-tl-xs px-4 py-3 shadow-xs flex items-center gap-2 text-slate-500 dark:text-slate-400 text-sm">
                  <Loader2 size={16} className="animate-spin text-purple-600 dark:text-purple-400" />
                  <span>{t('ai_analyzing')}</span>
                </div>
              </div>
            )}
          </div>

          {/* Quick prompt suggestions */}
          <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex gap-1.5 overflow-x-auto shrink-0 scrollbar-none">
            {quickPrompts.map((qp, i) => {
              const Icon = qp.icon;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSend(qp.query)}
                  disabled={isSending}
                  className="shrink-0 text-xs px-2.5 py-1.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200/60 dark:border-purple-800/60 font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Icon size={12} className="text-purple-600 dark:text-purple-400" />
                  <span>{qp.label}</span>
                </button>
              );
            })}
          </div>

          {/* Input Box */}
          <div className="p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
            <div className="relative flex items-center">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={1}
                placeholder={t('ai_input_placeholder')}
                disabled={isSending}
                className="w-full pr-12 pl-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 focus:bg-white dark:focus:bg-slate-800 resize-none transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={!input.trim() || isSending}
                className="absolute right-2 p-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {isSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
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
    <div className="fixed inset-0 z-50 overflow-hidden">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-xs transition-opacity"
        onClick={closeChat}
      />
      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10 h-full">
        {chatCard}
      </div>
    </div>
  );
}
