import { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Clock,
  BarChart3,
  Search,
  Users,
  Bell,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Building2,
  Cpu,
  Menu,
  X,
  Headphones,
  Network,
  AlertTriangle,
  Captions,
  Send,
  Pin,
  Lock,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { adminApi, py2Api, userApi } from '../api/client';
import { decodeJwt } from '../lib/jwt';
import { resolveModuleVisibility } from '../shared/lib/moduleVisibility';
import { useAiChat } from '../modules/ai_chat/context/AiChatContext';
import AiChatDrawer from '../modules/ai_chat/components/AiChatDrawer';
import ModuleUpsellView from './ModuleUpsellView';
import ThemeToggle from './ThemeToggle';
import LanguageSwitcher from './LanguageSwitcher';

interface AppShellProps {
  children: React.ReactNode;
}

export default function AppSidebarLayout({ children }: AppShellProps) {
  const { role, logout } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams<{ accountId?: string }>();
  const [searchParams] = useSearchParams();
  const {
    isGlobalAdminRoute,
    isOpen: isChatOpen,
    openChat,
    upsellOpen,
    setUpsellOpen,
  } = useAiChat();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('sidebar_collapsed') === 'true';
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem('sidebar_collapsed', String(next));
  };

  const decodedAccountId = (() => {
    const token = localStorage.getItem('access_token');
    return decodeJwt(token)?.accountId ?? null;
  })();

  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role,
    staleTime: 60_000,
  });

  const notifsQuery = useQuery({
    queryKey: ['notifs-unread'],
    queryFn: () => adminApi.listNotifications(true),
    enabled: role === 'admin',
    refetchInterval: 60_000,
  });

  const accounts = accountsQuery.data || [];

  const routeAccountId = params.accountId ? parseInt(params.accountId, 10) : null;
  const [storedAccountId, setStoredAccountId] = useState<number | null>(() => {
    const val = Number(localStorage.getItem('active_account_id'));
    return val > 0 ? val : null;
  });
  const fallbackAccountId =
    role === 'viewer'
      ? decodedAccountId
      : accounts.find((a: any) => a.status === 'connected')?.id || accounts[0]?.id || 1;

  const activeAccountId = routeAccountId || storedAccountId || fallbackAccountId || 1;

  useEffect(() => {
    if (routeAccountId && !isNaN(routeAccountId)) {
      localStorage.setItem('active_account_id', String(routeAccountId));
      setStoredAccountId(routeAccountId);
    }
  }, [routeAccountId]);

  const buildSharedQuery = (includeTab = false) => {
    const next = new URLSearchParams();
    const keys = includeTab ? ['preset', 'dateFrom', 'dateTo', 'tab'] : ['preset', 'dateFrom', 'dateTo'];
    keys.forEach((k) => {
      const v = searchParams.get(k);
      if (v) next.set(k, v);
    });
    const str = next.toString();
    return str ? `?${str}` : '';
  };

  const handleAccountChange = (newAccId: number) => {
    localStorage.setItem('active_account_id', String(newAccId));
    setStoredAccountId(newAccId);
    const p = location.pathname;

    // Keep the admin on the current account-scoped module instead of always redirecting to /admin/bi
    const accountModulePrefixes = [
      '/admin/bi',
      '/admin/analytics',
      '/admin/managers',
      '/admin/stats',
      '/admin/search',
      '/admin/qc',
      '/admin/quality',
      '/admin/predictions',
      '/admin/crm-nodes',
      '/admin/anomaly-deals',
      '/admin/telegram-bots',
      '/admin/call-pins',
      '/admin/transcription',
    ];
    const matchedPrefix = accountModulePrefixes.find(
      (prefix) => p === prefix || p.startsWith(`${prefix}/`),
    );

    if (matchedPrefix) {
      navigate(`${matchedPrefix}/${newAccId}${buildSharedQuery(true)}`);
      return;
    }

    if (p.startsWith('/admin/clients') || p.startsWith('/admin/notifications')) {
      return;
    }

    navigate(`/admin/bi/${newAccId}${buildSharedQuery()}`);
  };

  const isPathActive = (prefix: string) => location.pathname.startsWith(prefix);

  const analyticsUrl =
    role === 'admin' ? `/admin/bi/${activeAccountId}${buildSharedQuery()}` : `/bi${buildSharedQuery()}`;
  const managersUrl =
    role === 'admin' ? `/admin/managers/${activeAccountId}${buildSharedQuery()}` : `/managers${buildSharedQuery()}`;
  const isManagersActive = isPathActive('/admin/managers') || isPathActive('/managers');
  const searchUrl =
    role === 'admin' ? `/admin/search/${activeAccountId}` : `/search`;

  const isAnalyticsActive =
    isPathActive('/admin/bi') ||
    isPathActive('/bi') ||
    isPathActive('/admin/analytics') ||
    isPathActive('/analytics') ||
    isPathActive('/admin/stats') ||
    isPathActive('/stats') ||
    isPathActive('/admin/stage') ||
    isPathActive('/stage') ||
    isPathActive('/admin/lead') ||
    isPathActive('/lead');

  const isSearchActive = isPathActive('/admin/search') || isPathActive('/search');
  const isClientsActive = isPathActive('/admin/clients');
  const isNotifsActive = isPathActive('/admin/notifications');

  const qcUrl =
    role === 'admin' ? `/admin/qc/${activeAccountId}` : `/qc`;
  const isQcActive = isPathActive('/admin/qc') || isPathActive('/qc') || isPathActive('/admin/quality') || isPathActive('/quality');

  const predictionsUrl =
    role === 'admin' ? `/admin/predictions/${activeAccountId}` : `/predictions`;
  const isPredictionsActive = isPathActive('/admin/predictions') || isPathActive('/predictions');

  const crmNodesUrl =
    role === 'admin' ? `/admin/crm-nodes/${activeAccountId}` : `/crm-nodes`;
  const isCrmNodesActive = isPathActive('/admin/crm-nodes') || isPathActive('/crm-nodes');

  const anomalyDealsUrl =
    role === 'admin' ? `/admin/anomaly-deals/${activeAccountId}` : `/anomaly-deals`;
  const isAnomalyDealsActive = isPathActive('/admin/anomaly-deals') || isPathActive('/anomaly-deals');

  const tgBotsUrl =
    role === 'admin' ? `/admin/telegram-bots/${activeAccountId}` : `/telegram-bots`;
  const isTgBotsActive = isPathActive('/admin/telegram-bots') || isPathActive('/telegram-bots');

  const callPinsUrl =
    role === 'admin' ? `/admin/call-pins/${activeAccountId}` : `/call-pins`;
  const isCallPinsActive = isPathActive('/admin/call-pins') || isPathActive('/call-pins');

  const transcriptionUrl =
    role === 'admin' ? `/admin/transcription/${activeAccountId}` : `/transcription`;
  const isTranscriptionActive = isPathActive('/admin/transcription') || isPathActive('/transcription');

  const currentAccObj = accounts.find((a: any) => a.id === activeAccountId) || accounts[0];

  // 3-Level Visibility Resolution (1: Hidden, 2: Gray / Locked Teaser, 3: Active)
  // Admin always has full access (Level 3)
  const qcVis = resolveModuleVisibility(role, currentAccObj, 'qc', true);
  const showQcItem = qcVis >= 2;
  const isQcLocked = role !== 'admin' && qcVis === 2;

  const predVis = resolveModuleVisibility(role, currentAccObj, 'predictions', true);
  const showPredictionsItem = predVis >= 2;
  const isPredictionsLocked = role !== 'admin' && predVis === 2;

  const nodesVis = resolveModuleVisibility(role, currentAccObj, 'crmNodes', false);
  const showCrmNodesItem = nodesVis >= 2;
  const isCrmNodesLocked = role !== 'admin' && nodesVis === 2;

  const anomalyVis = resolveModuleVisibility(role, currentAccObj, 'anomaly', true);
  const showAnomalyItem = anomalyVis >= 2;
  const isAnomalyLocked = role !== 'admin' && anomalyVis === 2;

  const tgBotsVis = resolveModuleVisibility(role, currentAccObj, 'telegramBots', false);
  const showTgBotsItem = tgBotsVis >= 2;
  const isTgBotsLocked = role !== 'admin' && tgBotsVis === 2;

  const callPinsVis = resolveModuleVisibility(role, currentAccObj, 'callPins', true);
  const showCallPinsItem = callPinsVis >= 2;
  const isCallPinsLocked = role !== 'admin' && callPinsVis === 2;

  const transcriptionVis = resolveModuleVisibility(role, currentAccObj, 'transcription', true);
  const showTranscriptionItem =
    role === 'admin'
      ? Boolean(currentAccObj?.transcriptionEnabled) || isTranscriptionActive
      : transcriptionVis >= 2;
  const isTranscriptionLocked = role !== 'admin' && transcriptionVis === 2;

  const chatAccVis = resolveModuleVisibility(role, currentAccObj, 'chat', true);
  const aiStatusQuery = useQuery({
    queryKey: ['ai-status', activeAccountId],
    queryFn: () => userApi.getAiStatus(activeAccountId),
    enabled: !!activeAccountId && !isGlobalAdminRoute && chatAccVis >= 2,
    staleTime: 60_000,
  });
  const effectiveChatVis =
    role === 'admin'
      ? 3
      : Math.min(
          chatAccVis,
          Number(aiStatusQuery.data?.visibility ?? chatAccVis)
        );
  const showGlobalChatBtn = !isGlobalAdminRoute && !!activeAccountId && effectiveChatVis >= 2;
  const isChatLocked = role !== 'admin' && effectiveChatVis === 2;

  const amoAccountName = currentAccObj?.subdomain || 'AmoCRM';
  const fullDomain = currentAccObj?.subdomain
    ? `${currentAccObj.subdomain}.${currentAccObj.baseDomain || 'amocrm.ru'}`
    : 'AmoCRM';

  const proBadge = lang === 'uz' ? 'Maxsus' : 'ПРО';
  const labels = {
    appAnalytics: lang === 'uz' ? 'Savdo tahlili' : 'Аналитика продаж',
    appAnalyticsSub: lang === 'uz' ? 'Moliya, Vaqt, Voronka, Manbalar' : 'Финансы, Время, Воронка, Источники',
    managersApp: lang === 'uz' ? 'Menejerlar' : 'Менеджеры',
    qcApp: lang === 'uz' ? 'Sifat nazorati' : 'Контроль качества',
    search: lang === 'uz' ? 'Bitimlarni qidirish' : 'Поиск сделок',
    app03: lang === 'uz' ? 'SI-Prognozlar' : 'ИИ-Прогнозы',
    crmNodes: lang === 'uz' ? 'CRM Tugunlari' : 'CRM Ноды',
    anomalyDeals: lang === 'uz' ? 'Anomal bitimlar' : 'Аномальные сделки',
    tgBots: lang === 'uz' ? 'Telegram-botlar' : 'Telegram-боты',
    callPins: lang === 'uz' ? "Qo'ng'iroq xulosalari" : 'Итоги звонков',
    transcription: lang === 'uz' ? 'Transkriptlar' : 'Транскрипты',
    clients: lang === 'uz' ? 'AmoCRM Mijozlar' : 'Клиенты AmoCRM',
    notifs: lang === 'uz' ? 'Bildirishnomalar' : 'Уведомления',
    activeAccount: lang === 'uz' ? 'Faol AmoCRM hisobi' : 'Активный аккаунт AmoCRM',
    appsSection: lang === 'uz' ? 'Tahlil ilovalari' : 'Приложения аналитики',
    adminSection: lang === 'uz' ? 'Boshqaruv' : 'Администрирование',
    logout: lang === 'uz' ? 'Chiqish' : 'Выйти',
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 select-none">
      {/* Brand header */}
      <div className="h-16 px-3 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80">
        {!collapsed && (
          <div className="flex items-center gap-2 overflow-hidden pl-1 flex-1 min-w-0 mr-2">
            <div
              className="font-bold text-sm tracking-tight text-slate-900 dark:text-white leading-tight truncate capitalize"
              title={role === 'admin' ? (lang === 'uz' ? 'Analitika' : 'Аналитика') : fullDomain}
            >
              {role === 'admin' ? (lang === 'uz' ? 'Analitika' : 'Аналитика') : amoAccountName}
            </div>
            {role !== 'admin' && currentAccObj && (() => {
              const lastSync = currentAccObj.lastSyncedAt;
              const isStale = !lastSync || (Date.now() - new Date(lastSync).getTime() > 30 * 60 * 1000);
              return (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${isStale ? 'bg-amber-400' : 'bg-emerald-400'}`}
                  title={isStale ? (lang === 'uz' ? '⚠️ Ma’lumotlar eskirgan' : '⚠️ Данные устарели') : (lang === 'uz' ? '✓ Ma’lumotlar yangi' : '✓ Данные актуальны')}
                />
              );
            })()}
          </div>
        )}
        <button
          onClick={toggleCollapsed}
          className={`hidden lg:flex w-10 h-10 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors cursor-pointer items-center justify-center shrink-0 ${
            collapsed ? 'mx-auto' : ''
          }`}
        >
          {collapsed ? <ChevronRight size={20} className="shrink-0" /> : <ChevronLeft size={20} className="shrink-0" />}
        </button>
      </div>

      {/* Account Switcher (only for admin) */}
      {role === 'admin' && accounts.length > 0 && (
        <div className="p-3 border-b border-slate-200 dark:border-slate-800/80">
          {!collapsed ? (
            <div>
              <select
                value={activeAccountId}
                onChange={(e) => handleAccountChange(Number(e.target.value))}
                className="w-full bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200/80 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-medium rounded-lg px-2.5 py-2 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-500 transition-colors cursor-pointer truncate"
              >
                {accounts.map((acc: any) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.subdomain ? `${acc.subdomain}.${acc.baseDomain || 'amocrm.ru'}` : (acc.name || 'Аккаунт')}
                  </option>
                ))}
              </select>

              {currentAccObj && (() => {
                const lastSync = currentAccObj.lastSyncedAt;
                const isStale = !lastSync || (Date.now() - new Date(lastSync).getTime() > 30 * 60 * 1000);
                const syncDateStr = lastSync
                  ? new Date(lastSync).toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU')
                  : (lang === 'uz' ? 'hech qachon' : 'никогда');
                return (
                  <div
                    className={`mt-2.5 p-2.5 rounded-xl text-[11px] leading-snug border ${
                      isStale
                        ? 'bg-yellow-500/10 text-yellow-800 dark:text-yellow-200 border-yellow-500/30'
                        : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 border-emerald-500/30'
                    }`}
                  >
                    <div className="font-semibold">
                      {isStale
                        ? (lang === 'uz' ? "⚠️ Ma'lumotlar eskirgan." : '⚠️ Данные устарели.')
                        : (lang === 'uz' ? '✓ Maʼlumotlar yangi' : '✓ Данные актуальны')}
                    </div>
                    <div className="mt-0.5 text-[10px] opacity-90">
                      {lang === 'uz' ? 'Oxirgi sinxronizatsiya: ' : 'Последняя синхронизация: '}
                      <span className="font-medium">{syncDateStr}</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            (() => {
              const lastSync = currentAccObj?.lastSyncedAt;
              const isStale = !lastSync || (Date.now() - new Date(lastSync).getTime() > 30 * 60 * 1000);
              const accDomain = currentAccObj?.subdomain
                ? `${currentAccObj.subdomain}.${currentAccObj.baseDomain || 'amocrm.ru'}`
                : 'Аккаунт';
              const syncDateStr = lastSync
                ? new Date(lastSync).toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU')
                : (lang === 'uz' ? 'hech qachon' : 'никогда');
              const statusStr = isStale ? (lang === 'uz' ? '⚠️ Ma’lumotlar eskirgan' : '⚠️ Данные устарели') : (lang === 'uz' ? '✓ Ma’lumotlar yangi' : '✓ Данные актуальны');
              const syncLabel = lang === 'uz' ? 'sinxron' : 'синхр';
              const tip = `${accDomain} (${statusStr}, ${syncLabel}: ${syncDateStr})`;

              return (
                <div className="flex justify-center">
                  <div
                    className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center relative cursor-pointer transition-colors shrink-0"
                    title={tip}
                    onClick={
                      accounts.length > 1
                        ? () => {
                            const nextIdx = (accounts.findIndex((a: any) => a.id === activeAccountId) + 1) % accounts.length;
                            handleAccountChange(accounts[nextIdx].id);
                          }
                        : undefined
                    }
                  >
                    <Building2 size={18} className="text-blue-500 dark:text-blue-400 shrink-0" />
                    {currentAccObj && (
                      <span
                        className={`absolute top-1 right-1 w-2.5 h-2.5 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                          isStale ? 'bg-amber-400' : 'bg-emerald-400'
                        }`}
                      />
                    )}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* Navigation links */}
      <div className="flex-1 overflow-y-auto py-4 px-3 space-y-6">
        <div>
          {!collapsed && role === 'admin' && (
            <div className="px-2 mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {labels.appsSection}
            </div>
          )}
          <nav className="space-y-1.5">
            <button
              onClick={() => {
                setMobileOpen(false);
                navigate(analyticsUrl);
              }}
              className={`${
                collapsed
                  ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                  : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
              } transition-all cursor-pointer ${
                isAnalyticsActive
                  ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-950/50'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
              }`}
              title={labels.appAnalytics}
            >
              <BarChart3 size={20} className="shrink-0" />
              {!collapsed && (
                <div className="overflow-hidden flex-1">
                  <span className="text-xs font-semibold truncate">{labels.appAnalytics}</span>
                </div>
              )}
            </button>

            <button
              onClick={() => {
                setMobileOpen(false);
                navigate(managersUrl);
              }}
              className={`${
                collapsed
                  ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                  : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
              } transition-all cursor-pointer ${
                isManagersActive
                  ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-950/50'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
              }`}
              title={labels.managersApp}
            >
              <Users size={20} className="shrink-0" />
              {!collapsed && (
                <div className="overflow-hidden flex-1">
                  <span className="text-xs font-semibold truncate">{labels.managersApp}</span>
                </div>
              )}
            </button>

            {showQcItem && (
              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate(qcUrl);
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isQcLocked
                    ? isQcActive
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-600 dark:hover:text-slate-300 opacity-75 hover:opacity-100'
                    : isQcActive
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-md shadow-blue-950/50'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={isQcLocked ? `${labels.qcApp} (${proBadge})` : labels.qcApp}
              >
                <div className="relative">
                  <Headphones size={20} className={`shrink-0 ${isQcLocked ? 'grayscale opacity-70' : ''}`} />
                  {collapsed && isQcLocked && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                      <Lock size={8} />
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <div className="overflow-hidden flex-1 flex items-center justify-between gap-1.5">
                    <span className={`text-xs font-semibold truncate ${isQcLocked ? 'text-slate-500 dark:text-slate-400' : ''}`}>
                      {labels.qcApp}
                    </span>
                    {isQcLocked && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700">
                        <Lock size={10} />
                        <span>{proBadge}</span>
                      </span>
                    )}
                  </div>
                )}
              </button>
            )}

            {showPredictionsItem && (
              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate(predictionsUrl);
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isPredictionsLocked
                    ? isPredictionsActive
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-600 dark:hover:text-slate-300 opacity-75 hover:opacity-100'
                    : isPredictionsActive
                    ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-950/50'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={isPredictionsLocked ? `${labels.app03} (${proBadge})` : labels.app03}
              >
                <div className="relative">
                  <Cpu size={20} className={`shrink-0 ${isPredictionsLocked ? 'grayscale opacity-70' : ''}`} />
                  {collapsed && isPredictionsLocked && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                      <Lock size={8} />
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <div className="overflow-hidden flex-1 flex items-center justify-between gap-1.5">
                    <span className={`text-xs font-semibold truncate ${isPredictionsLocked ? 'text-slate-500 dark:text-slate-400' : ''}`}>
                      {labels.app03}
                    </span>
                    {isPredictionsLocked && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700">
                        <Lock size={10} />
                        <span>{proBadge}</span>
                      </span>
                    )}
                  </div>
                )}
              </button>
            )}

            {showCrmNodesItem && (
              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate(crmNodesUrl);
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isCrmNodesLocked
                    ? isCrmNodesActive
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-600 dark:hover:text-slate-300 opacity-75 hover:opacity-100'
                    : isCrmNodesActive
                    ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-md shadow-teal-950/50'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={isCrmNodesLocked ? `${labels.crmNodes} (${proBadge})` : labels.crmNodes}
              >
                <div className="relative">
                  <Network size={20} className={`shrink-0 ${isCrmNodesLocked ? 'grayscale opacity-70' : ''}`} />
                  {collapsed && isCrmNodesLocked && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                      <Lock size={8} />
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <div className="overflow-hidden flex-1 flex items-center justify-between gap-1.5">
                    <span className={`text-xs font-semibold truncate ${isCrmNodesLocked ? 'text-slate-500 dark:text-slate-400' : ''}`}>
                      {labels.crmNodes}
                    </span>
                    {isCrmNodesLocked && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700">
                        <Lock size={10} />
                        <span>{proBadge}</span>
                      </span>
                    )}
                  </div>
                )}
              </button>
            )}

            {showTgBotsItem && (
              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate(tgBotsUrl);
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isTgBotsLocked
                    ? isTgBotsActive
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-600 dark:hover:text-slate-300 opacity-75 hover:opacity-100'
                    : isTgBotsActive
                    ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-md shadow-sky-950/50'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={isTgBotsLocked ? `${labels.tgBots} (${proBadge})` : labels.tgBots}
              >
                <div className="relative">
                  <Send size={20} className={`shrink-0 ${isTgBotsLocked ? 'grayscale opacity-70' : ''}`} />
                  {collapsed && isTgBotsLocked && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                      <Lock size={8} />
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <div className="overflow-hidden flex-1 flex items-center justify-between gap-1.5">
                    <span className={`text-xs font-semibold truncate ${isTgBotsLocked ? 'text-slate-500 dark:text-slate-400' : ''}`}>
                      {labels.tgBots}
                    </span>
                    {isTgBotsLocked && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700">
                        <Lock size={10} />
                        <span>{proBadge}</span>
                      </span>
                    )}
                  </div>
                )}
              </button>
            )}

            {showCallPinsItem && (
              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate(callPinsUrl);
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isCallPinsLocked
                    ? isCallPinsActive
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-600 dark:hover:text-slate-300 opacity-75 hover:opacity-100'
                    : isCallPinsActive
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-950/50'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={isCallPinsLocked ? `${labels.callPins} (${proBadge})` : labels.callPins}
              >
                <div className="relative">
                  <Pin size={20} className={`shrink-0 ${isCallPinsLocked ? 'grayscale opacity-70' : ''}`} />
                  {collapsed && isCallPinsLocked && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                      <Lock size={8} />
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <div className="overflow-hidden flex-1 flex items-center justify-between gap-1.5">
                    <span className={`text-xs font-semibold truncate ${isCallPinsLocked ? 'text-slate-500 dark:text-slate-400' : ''}`}>
                      {labels.callPins}
                    </span>
                    {isCallPinsLocked && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700">
                        <Lock size={10} />
                        <span>{proBadge}</span>
                      </span>
                    )}
                  </div>
                )}
              </button>
            )}

            {showTranscriptionItem && (
              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate(transcriptionUrl);
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isTranscriptionLocked
                    ? isTranscriptionActive
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-600 dark:hover:text-slate-300 opacity-75 hover:opacity-100'
                    : isTranscriptionActive
                    ? 'bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-950/50'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={isTranscriptionLocked ? `${labels.transcription} (${proBadge})` : labels.transcription}
              >
                <div className="relative">
                  <Captions size={20} className={`shrink-0 ${isTranscriptionLocked ? 'grayscale opacity-70' : ''}`} />
                  {collapsed && isTranscriptionLocked && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                      <Lock size={8} />
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <div className="overflow-hidden flex-1 flex items-center justify-between gap-1.5">
                    <span className={`text-xs font-semibold truncate ${isTranscriptionLocked ? 'text-slate-500 dark:text-slate-400' : ''}`}>
                      {labels.transcription}
                    </span>
                    {isTranscriptionLocked && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700">
                        <Lock size={10} />
                        <span>{proBadge}</span>
                      </span>
                    )}
                  </div>
                )}
              </button>
            )}

            {showAnomalyItem && (
              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate(anomalyDealsUrl);
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isAnomalyLocked
                    ? isAnomalyDealsActive
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-600 dark:hover:text-slate-300 opacity-75 hover:opacity-100'
                    : isAnomalyDealsActive
                    ? 'bg-gradient-to-r from-amber-600 to-rose-600 text-white shadow-md shadow-amber-950/50'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={isAnomalyLocked ? `${labels.anomalyDeals} (${proBadge})` : labels.anomalyDeals}
              >
                <div className="relative">
                  <AlertTriangle size={20} className={`shrink-0 ${isAnomalyLocked ? 'grayscale opacity-70' : ''}`} />
                  {collapsed && isAnomalyLocked && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                      <Lock size={8} />
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <div className="overflow-hidden flex-1 flex items-center justify-between gap-1.5">
                    <span className={`text-xs font-semibold truncate ${isAnomalyLocked ? 'text-slate-500 dark:text-slate-400' : ''}`}>
                      {labels.anomalyDeals}
                    </span>
                    {isAnomalyLocked && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700">
                        <Lock size={10} />
                        <span>{proBadge}</span>
                      </span>
                    )}
                  </div>
                )}
              </button>
            )}
          </nav>
        </div>

        {role === 'admin' && (
          <div>
            {!collapsed && (
              <div className="px-2 mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {labels.adminSection}
              </div>
            )}
            <nav className="space-y-1">
              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate('/admin/clients');
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl shrink-0'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isClientsActive
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={labels.clients}
              >
                <Users size={19} className="shrink-0" />
                {!collapsed && <span className="text-xs truncate">{labels.clients}</span>}
              </button>

              <button
                onClick={() => {
                  setMobileOpen(false);
                  navigate('/admin/notifications');
                }}
                className={`${
                  collapsed
                    ? 'w-10 h-10 mx-auto flex items-center justify-center rounded-xl relative shrink-0'
                    : 'w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left'
                } transition-all cursor-pointer ${
                  isNotifsActive
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
                title={labels.notifs}
              >
                <div className="flex items-center gap-3 overflow-hidden">
                  <Bell size={19} className="shrink-0" />
                  {!collapsed && <span className="text-xs truncate">{labels.notifs}</span>}
                </div>
                {notifsQuery.data && notifsQuery.data.length > 0 && (
                  collapsed ? (
                    <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-red-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
                  ) : (
                    <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                      {notifsQuery.data.length}
                    </span>
                  )
                )}
              </button>
            </nav>
          </div>
        )}
      </div>

      {/* Footer controls */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800/80">
        {!collapsed ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
            <button
              onClick={logout}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 hover:text-red-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-red-400 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              title={labels.logout}
            >
              <LogOut size={15} className="shrink-0" />
              <span>{labels.logout}</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setLang(lang === 'ru' ? 'uz' : 'ru')}
              className="w-10 h-10 mx-auto rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              {lang.toUpperCase()}
            </button>
            <ThemeToggle className="w-10 h-10 rounded-xl shrink-0" />
            <button
              onClick={logout}
              className="w-10 h-10 mx-auto rounded-xl flex items-center justify-center text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              <LogOut size={18} className="shrink-0" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-64'
        }`}
      >
        <div className={`fixed top-0 left-0 bottom-0 z-30 transition-all duration-200 ${collapsed ? 'w-16' : 'w-64'}`}>
          {sidebarContent}
        </div>
      </aside>

      <div className="lg:hidden fixed top-0 left-0 right-0 h-14 bg-white dark:bg-slate-900 text-slate-900 dark:text-white z-40 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Menu size={22} />
          </button>
          <span className="font-bold text-sm truncate max-w-[200px]">
            {role === 'admin' ? (lang === 'uz' ? 'Analitika' : 'Аналитика') : amoAccountName}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          >
            <button
              onClick={() => setMobileOpen(false)}
              className="m-4 p-2 rounded-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800 shadow-md cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 min-w-0 pt-14 lg:pt-0 relative">
        {/* Фоновый брендовый логотип (водяной знак) во всех модулях */}
        <div
          aria-hidden="true"
          className={`fixed inset-y-0 right-0 pointer-events-none select-none flex items-center justify-center z-0 overflow-hidden transition-all duration-200 ${
            collapsed ? 'left-16' : 'left-0 lg:left-64'
          }`}
        >
          <img
            src="/logo.png"
            alt=""
            className="w-[65vw] max-w-4xl max-h-[75vh] object-contain opacity-50 dark:opacity-[0.22] filter select-none transition-opacity"
          />
        </div>

        <div className="relative min-h-full">
          {children}
        </div>
      </div>

      {/* Floating Global AI Chat Trigger (semi-transparent circle -> expands on hover) */}
      {showGlobalChatBtn && !isChatOpen && (
        <button
          type="button"
          onClick={() => (isChatLocked ? setUpsellOpen(true) : openChat())}
          title={isChatLocked ? t('analytics_ai_upsell_title') : t('analytics_ai_btn')}
          aria-label={isChatLocked ? t('analytics_ai_upsell_title') : t('analytics_ai_btn')}
          className={`group fixed bottom-5 right-5 z-40 h-11 min-w-[44px] w-11 hover:w-auto px-0 hover:px-4 rounded-full shadow-lg inline-flex items-center justify-center text-xs font-semibold transition-all duration-200 cursor-pointer backdrop-blur-md opacity-75 hover:opacity-100 ${
            isChatLocked
              ? 'bg-white/65 dark:bg-slate-900/65 hover:bg-white dark:hover:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80'
              : 'bg-indigo-600/90 hover:bg-indigo-600 text-white shadow-lg shadow-slate-900/15 border border-indigo-500/40'
          }`}
        >
          {isChatLocked ? (
            <>
              <Lock size={16} className="shrink-0 text-slate-500 dark:text-slate-300" />
              <span className="max-w-0 overflow-hidden opacity-0 group-hover:max-w-[240px] group-hover:opacity-100 group-hover:ml-2 transition-all duration-200 whitespace-nowrap flex items-center gap-1.5">
                <span>{t('analytics_ai_btn')}</span>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                  {proBadge}
                </span>
              </span>
            </>
          ) : (
            <>
              <Sparkles size={17} className="shrink-0 text-white" />
              <span className="max-w-0 overflow-hidden opacity-0 group-hover:max-w-[240px] group-hover:opacity-100 group-hover:ml-2 transition-all duration-200 whitespace-nowrap">
                {t('analytics_ai_btn')}
              </span>
            </>
          )}
        </button>
      )}

      {/* Global AI Chat Drawer (Active Level 3) */}
      {showGlobalChatBtn && !isChatLocked && (
        <AiChatDrawer isAiEnabled={aiStatusQuery.data?.enabled} />
      )}

      {/* AI Chat Upsell Modal (Level 2 Teaser) */}
      {upsellOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setUpsellOpen(false)}
        >
          <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setUpsellOpen(false)}
              className="absolute top-6 right-6 z-10 p-2 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white transition-colors cursor-pointer"
            >
              <XCircle size={20} />
            </button>
            <ModuleUpsellView
              icon={<Sparkles size={36} />}
              moduleName={t('analytics_ai_upsell_name')}
              tagline={t('analytics_ai_upsell_tagline')}
              description={t('analytics_ai_upsell_desc')}
              features={[
                t('analytics_ai_upsell_f1'),
                t('analytics_ai_upsell_f2'),
                t('analytics_ai_upsell_f3'),
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
}
