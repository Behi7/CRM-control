import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '@/i18n/LanguageContext';
import { useFilterContext } from '@/shared/context/FilterContext';
import {
  aiChatApi,
  AiChatMessageDto,
  AiChatSessionDetailResponse,
  AiChatSessionItem,
} from '../api/ai-chat.api';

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
  isHistoryOpen: boolean;
  setIsHistoryOpen: (open: boolean) => void;
  sessions: AiChatSessionItem[];
  activeSessionId: number | null;
  isLoadingSessions: boolean;
  isLoadingMessages: boolean;
  pageContext: GlobalPageContext;
  messages: ChatMessage[];
  sendMessage: (text: string) => void;
  startNewChat: () => void;
  selectSession: (sessionId: number) => void;
  renameSession: (sessionId: number, title: string) => Promise<void>;
  deleteSession: (sessionId: number) => Promise<void>;
  isSending: boolean;
}

const AiChatContext = createContext<AiChatContextValue | null>(null);

function formatClock(iso?: string | null): string {
  if (!iso) {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const d = new Date(iso);
  if (isNaN(d.getTime())) {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function makeWelcomeMessage(text: string): ChatMessage {
  return {
    id: 'welcome',
    role: 'model',
    text,
    timestamp: formatClock(),
  };
}

function dtoToChatMessage(dto: AiChatMessageDto): ChatMessage {
  return {
    id: String(dto.id),
    role: dto.role,
    text: dto.text,
    timestamp: formatClock(dto.createdAt),
    usedTools: Array.isArray(dto.usedTools) && dto.usedTools.length > 0 ? dto.usedTools : undefined,
  };
}

function sessionStorageKey(accountId: number | null): string {
  return `amocrm_ai_active_session_${accountId || 'default'}`;
}

function readStoredSessionId(accountId: number | null): number | null {
  if (!accountId) return null;
  try {
    const raw = sessionStorage.getItem(sessionStorageKey(accountId));
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredSessionId(accountId: number | null, sessionId: number | null): void {
  if (!accountId) return;
  try {
    const key = sessionStorageKey(accountId);
    if (sessionId && sessionId > 0) {
      sessionStorage.setItem(key, String(sessionId));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // ignore storage quota errors
  }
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
  const queryClient = useQueryClient();
  const location = useLocation();
  const params = useParams<{ accountId?: string; leadId?: string; stageId?: string }>();
  const [searchParams] = useSearchParams();
  const { effectiveAccountId, applied } = useFilterContext();

  const [isOpen, setIsOpen] = useState(false);
  const [upsellOpen, setUpsellOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  const isGlobalAdminRoute =
    location.pathname.startsWith('/admin/clients') ||
    location.pathname.startsWith('/admin/notifications');

  const accountId = effectiveAccountId || null;
  const [activeSessionId, setActiveSessionId] = useState<number | null>(() =>
    readStoredSessionId(accountId)
  );
  const [optimisticMessages, setOptimisticMessages] = useState<ChatMessage[]>([]);

  // Switch active session cleanly when account changes
  useEffect(() => {
    setIsHistoryOpen(false);
    setOptimisticMessages([]);
    setActiveSessionId(readStoredSessionId(accountId));
  }, [accountId]);

  const sessionsQuery = useQuery({
    queryKey: ['ai-chat-sessions', accountId],
    queryFn: () => aiChatApi.listSessions(accountId!),
    enabled: !!accountId && !isGlobalAdminRoute && (isOpen || isHistoryOpen),
    staleTime: 30_000,
  });

  const sessionDetailQuery = useQuery({
    queryKey: ['ai-chat-session', accountId, activeSessionId],
    queryFn: () => aiChatApi.getSession(accountId!, activeSessionId!),
    enabled: !!accountId && !isGlobalAdminRoute && !!activeSessionId && isOpen,
    staleTime: 30_000,
    retry: false,
  });

  // If stored sessionId no longer exists on server (404), reset to new chat cleanly
  useEffect(() => {
    if (sessionDetailQuery.isError && activeSessionId) {
      setActiveSessionId(null);
      writeStoredSessionId(accountId, null);
    }
  }, [sessionDetailQuery.isError, activeSessionId, accountId]);

  const sessions = sessionsQuery.data?.sessions ?? [];

  const serverMessages = useMemo<ChatMessage[]>(() => {
    if (!activeSessionId || !sessionDetailQuery.data?.messages) return [];
    return sessionDetailQuery.data.messages.map(dtoToChatMessage);
  }, [activeSessionId, sessionDetailQuery.data]);

  const messages = useMemo<ChatMessage[]>(() => {
    const combined = [...serverMessages, ...optimisticMessages];
    if (combined.length === 0) {
      return [makeWelcomeMessage(t('ai_welcome_text'))];
    }
    return combined;
  }, [serverMessages, optimisticMessages, t]);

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
    mutationFn: ({ userText, targetSessionId }: { userText: string; targetSessionId: number | null }) => {
      if (!accountId) {
        return Promise.reject(new Error('Account is not selected'));
      }
      return aiChatApi.sendMessage(accountId, {
        message: userText,
        sessionId: targetSessionId,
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
    onSuccess: (data, variables) => {
      if (!accountId) return;
      const nowIso = new Date().toISOString();
      const baseId = Date.now();
      const newUserDto: AiChatMessageDto = {
        id: baseId,
        role: 'user',
        text: variables.userText,
        usedTools: null,
        createdAt: nowIso,
      };
      const newModelDto: AiChatMessageDto = {
        id: baseId + 1,
        role: 'model',
        text: data.reply,
        usedTools: data.usedTools || [],
        createdAt: nowIso,
      };

      queryClient.setQueryData<AiChatSessionDetailResponse>(
        ['ai-chat-session', accountId, data.sessionId],
        (prev) => ({
          session: prev?.session ?? {
            id: data.sessionId,
            accountId,
            title: data.sessionTitle,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          messages: [...(prev?.messages ?? []), newUserDto, newModelDto],
        })
      );

      setOptimisticMessages([]);
      setActiveSessionId(data.sessionId);
      writeStoredSessionId(accountId, data.sessionId);
      queryClient.invalidateQueries({ queryKey: ['ai-chat-sessions', accountId] });
    },
    onError: (err: any) => {
      const errMsg: ChatMessage = {
        id: `err-${Date.now()}`,
        role: 'model',
        text: t('ai_error_prefix', { msg: err?.message || t('error') }),
        timestamp: formatClock(),
      };
      setOptimisticMessages((prev) => [...prev, errMsg]);
    },
  });

  const sendMessage = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text || sendMut.isPending || !accountId) return;
      setIsHistoryOpen(false);
      const userMsg: ChatMessage = {
        id: `opt-${Date.now()}`,
        role: 'user',
        text,
        timestamp: formatClock(),
      };
      setOptimisticMessages((prev) => [...prev, userMsg]);
      sendMut.mutate({ userText: text, targetSessionId: activeSessionId });
    },
    [accountId, activeSessionId, sendMut]
  );

  const startNewChat = useCallback(() => {
    setIsHistoryOpen(false);
    setOptimisticMessages([]);
    setActiveSessionId(null);
    writeStoredSessionId(accountId, null);
  }, [accountId]);

  const selectSession = useCallback(
    (sessionId: number) => {
      setIsHistoryOpen(false);
      setOptimisticMessages([]);
      setActiveSessionId(sessionId);
      writeStoredSessionId(accountId, sessionId);
    },
    [accountId]
  );

  const renameSession = useCallback(
    async (sessionId: number, title: string) => {
      if (!accountId) return;
      const clean = title.trim();
      if (!clean) return;
      const res = await aiChatApi.renameSession(accountId, sessionId, clean);
      queryClient.setQueryData<{ sessions: AiChatSessionItem[] }>(
        ['ai-chat-sessions', accountId],
        (prev) => ({
          sessions: (prev?.sessions ?? []).map((s) => (s.id === sessionId ? res.session : s)),
        })
      );
      queryClient.setQueryData<AiChatSessionDetailResponse>(
        ['ai-chat-session', accountId, sessionId],
        (prev) => (prev ? { ...prev, session: res.session } : prev)
      );
    },
    [accountId, queryClient]
  );

  const deleteSession = useCallback(
    async (sessionId: number) => {
      if (!accountId) return;
      await aiChatApi.deleteSession(accountId, sessionId);
      queryClient.setQueryData<{ sessions: AiChatSessionItem[] }>(
        ['ai-chat-sessions', accountId],
        (prev) => ({
          sessions: (prev?.sessions ?? []).filter((s) => s.id !== sessionId),
        })
      );
      queryClient.removeQueries({ queryKey: ['ai-chat-session', accountId, sessionId] });
      if (activeSessionId === sessionId) {
        setOptimisticMessages([]);
        setActiveSessionId(null);
        writeStoredSessionId(accountId, null);
      }
    },
    [accountId, activeSessionId, queryClient]
  );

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
        isHistoryOpen,
        setIsHistoryOpen,
        sessions,
        activeSessionId,
        isLoadingSessions: sessionsQuery.isLoading,
        isLoadingMessages: !!activeSessionId && sessionDetailQuery.isLoading,
        pageContext,
        messages,
        sendMessage,
        startNewChat,
        selectSession,
        renameSession,
        deleteSession,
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
