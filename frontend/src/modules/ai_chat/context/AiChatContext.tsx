import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { userApi } from '@/api/client';
import { useLanguage } from '@/i18n/LanguageContext';
import { useFilterContext } from '@/shared/context/FilterContext';

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  usedTools?: string[];
}

export interface GlobalPageContext {
  page: string;
  active_tab?: string;
  pipeline_id?: number;
  manager_id?: number;
  lead_id?: number;
  stage_id?: number;
  filters?: {
    manager_ids?: number[];
    tag_ids?: number[];
    status?: string;
    date_from?: string;
    date_to?: string;
  };
}

interface AiChatContextValue {
  accountId: number | null;
  isGlobalAdminRoute: boolean;
  isOpen: boolean;
  openChat: () => void;
  closeChat: () => void;
  toggleChat: () => void;
  upsellOpen: boolean;
  setUpsellOpen: (open: boolean) => void;
  pageContext: GlobalPageContext;
  messages: ChatMessage[];
  sendMessage: (text: string) => void;
  clearHistory: () => void;
  isSending: boolean;
}

const AiChatContext = createContext<AiChatContextValue | null>(null);

function makeWelcomeMessage(text: string): ChatMessage {
  return {
    id: 'welcome',
    role: 'model',
    text,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

function loadMessages(storageKey: string, welcomeText: string): ChatMessage[] {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore corrupted localStorage
  }
  return [makeWelcomeMessage(welcomeText)];
}

function resolvePageName(pathname: string, hasManagerId: boolean): string {
  if (pathname.startsWith('/admin/managers') || pathname.startsWith('/managers')) {
    return hasManagerId ? 'manager_detail' : 'managers';
  }
  if (
    pathname.startsWith('/admin/qc') ||
    pathname.startsWith('/qc') ||
    pathname.startsWith('/admin/quality') ||
    pathname.startsWith('/quality')
  ) {
    return 'quality_control';
  }
  if (pathname.startsWith('/admin/anomaly-deals') || pathname.startsWith('/anomaly-deals')) {
    return 'anomaly_deals';
  }
  if (pathname.startsWith('/admin/lead') || pathname.startsWith('/lead')) {
    return 'lead_detail';
  }
  if (pathname.startsWith('/admin/stage') || pathname.startsWith('/stage')) {
    return 'stage_leads';
  }
  if (pathname.startsWith('/admin/search') || pathname.startsWith('/search')) {
    return 'search';
  }
  if (pathname.startsWith('/admin/predictions') || pathname.startsWith('/predictions')) {
    return 'predictions';
  }
  if (pathname.startsWith('/admin/crm-nodes') || pathname.startsWith('/crm-nodes')) {
    return 'crm_nodes';
  }
  return 'bi_analytics';
}

export function AiChatProvider({ children }: { children: React.ReactNode }) {
  const { lang, t } = useLanguage();
  const location = useLocation();
  const params = useParams<{ accountId?: string; leadId?: string; stageId?: string }>();
  const [searchParams] = useSearchParams();
  const { effectiveAccountId, applied } = useFilterContext();

  const [isOpen, setIsOpen] = useState(false);
  const [upsellOpen, setUpsellOpen] = useState(false);

  const isGlobalAdminRoute =
    location.pathname.startsWith('/admin/clients') ||
    location.pathname.startsWith('/admin/notifications');

  const accountId = effectiveAccountId || null;
  const storageKey = `amocrm_ai_chat_global_${accountId || 'default'}`;

  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    loadMessages(storageKey, t('ai_welcome_text'))
  );

  // Reload chat history when switching accounts
  useEffect(() => {
    setMessages(loadMessages(storageKey, t('ai_welcome_text')));
  }, [storageKey]);

  // Persist messages per account
  useEffect(() => {
    try {
      if (messages.length > 0) {
        localStorage.setItem(storageKey, JSON.stringify(messages));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [messages, storageKey]);

  // Keep welcome text synced with language change when no conversation yet
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id === 'welcome') {
        return [makeWelcomeMessage(t('ai_welcome_text'))];
      }
      return prev;
    });
  }, [lang, t]);

  const pageContext = useMemo<GlobalPageContext>(() => {
    const rawMgrId = Number(searchParams.get('managerId'));
    const managerId = Number.isInteger(rawMgrId) && rawMgrId > 0 ? rawMgrId : undefined;
    const rawLeadId = params.leadId ? Number(params.leadId) : NaN;
    const leadId = Number.isInteger(rawLeadId) && rawLeadId > 0 ? rawLeadId : undefined;
    const rawStageId = params.stageId ? Number(params.stageId) : NaN;
    const stageId = Number.isInteger(rawStageId) && rawStageId > 0 ? rawStageId : undefined;
    const activeTab = searchParams.get('tab') || undefined;

    const compactFilters: GlobalPageContext['filters'] = {};
    if (applied.managerIds.length > 0) compactFilters.manager_ids = applied.managerIds;
    if (applied.tagIds.length > 0) compactFilters.tag_ids = applied.tagIds;
    if (applied.status && applied.status !== 'all') compactFilters.status = applied.status;
    if (applied.dateFrom) compactFilters.date_from = applied.dateFrom;
    if (applied.dateTo) compactFilters.date_to = applied.dateTo;

    return {
      page: resolvePageName(location.pathname, Boolean(managerId)),
      ...(activeTab ? { active_tab: activeTab } : {}),
      ...(applied.pipelineId ? { pipeline_id: applied.pipelineId } : {}),
      ...(managerId ? { manager_id: managerId } : {}),
      ...(leadId ? { lead_id: leadId } : {}),
      ...(stageId ? { stage_id: stageId } : {}),
      ...(Object.keys(compactFilters).length > 0 ? { filters: compactFilters } : {}),
    };
  }, [location.pathname, searchParams, params.leadId, params.stageId, applied]);

  const sendMut = useMutation({
    mutationFn: (userText: string) => {
      if (!accountId) {
        return Promise.reject(new Error('Account is not selected'));
      }
      const history = messages
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({ role: m.role, text: m.text }));

      return userApi.sendAiChat(accountId, {
        message: userText,
        history,
        pipelineId: applied.pipelineId || undefined,
        filters: {
          managerIds: applied.managerIds.length > 0 ? applied.managerIds : undefined,
          tagIds: applied.tagIds.length > 0 ? applied.tagIds : undefined,
          status: applied.status !== 'all' ? applied.status : undefined,
          dateFrom: applied.dateFrom || undefined,
          dateTo: applied.dateTo || undefined,
        },
        lang,
        pageContext,
      });
    },
    onSuccess: (data) => {
      const modelMsg: ChatMessage = {
        id: String(Date.now()),
        role: 'model',
        text: data.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        usedTools: Array.isArray(data.usedTools) ? data.usedTools : undefined,
      };
      setMessages((prev) => [...prev, modelMsg]);
    },
    onError: (err: any) => {
      const errMsg: ChatMessage = {
        id: String(Date.now()),
        role: 'model',
        text: t('ai_error_prefix', { msg: err?.message || t('error') }),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errMsg]);
    },
  });

  const sendMessage = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text || sendMut.isPending || !accountId) return;
      const userMsg: ChatMessage = {
        id: String(Date.now()),
        role: 'user',
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, userMsg]);
      sendMut.mutate(text);
    },
    [accountId, sendMut]
  );

  const clearHistory = useCallback(() => {
    const cleared = [makeWelcomeMessage(t('ai_dialog_cleared'))];
    setMessages(cleared);
    try {
      localStorage.setItem(storageKey, JSON.stringify(cleared));
    } catch {
      // ignore
    }
  }, [storageKey, t]);

  const openChat = useCallback(() => setIsOpen(true), []);
  const closeChat = useCallback(() => setIsOpen(false), []);
  const toggleChat = useCallback(() => setIsOpen((prev) => !prev), []);

  return (
    <AiChatContext.Provider
      value={{
        accountId,
        isGlobalAdminRoute,
        isOpen,
        openChat,
        closeChat,
        toggleChat,
        upsellOpen,
        setUpsellOpen,
        pageContext,
        messages,
        sendMessage,
        clearHistory,
        isSending: sendMut.isPending,
      }}
    >
      {children}
    </AiChatContext.Provider>
  );
}

export function useAiChat(): AiChatContextValue {
  const ctx = useContext(AiChatContext);
  if (!ctx) {
    throw new Error('useAiChat must be used inside AiChatProvider');
  }
  return ctx;
}
