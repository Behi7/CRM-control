import { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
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
  type LucideIcon,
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
import SidebarNavItem from './sidebar/SidebarNavItem';

interface AppShellProps {
  children: React.ReactNode;
}

interface AppNavItemConfig {
  id: string;
  label: string;
  icon: LucideIcon;
  url: string;
  active: boolean;
  visible: boolean;
  locked: boolean;
  dividerGroup?: 'secondary';
}

const ACCOUNT_MODULE_PREFIXES = [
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

const STALE_SYNC_THRESHOLD_MS = 30 * 60 * 1000;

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
    const matchedPrefix = ACCOUNT_MODULE_PREFIXES.find(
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

  const handleNavigate = (url: string) => {
    setMobileOpen(false);
    navigate(url);
  };

  const isPathActive = (prefix: string) => location.pathname.startsWith(prefix);

  const analyticsUrl =
    role === 'admin' ? `/admin/bi/${activeAccountId}${buildSharedQuery()}` : `/bi${buildSharedQuery()}`;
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

  const managersUrl =
    role === 'admin' ? `/admin/managers/${activeAccountId}${buildSharedQuery()}` : `/managers${buildSharedQuery()}`;
  const isManagersActive = isPathActive('/admin/managers') || isPathActive('/managers');

  const qcUrl = role === 'admin' ? `/admin/qc/${activeAccountId}` : '/qc';
  const isQcActive =
    isPathActive('/admin/qc') ||
    isPathActive('/qc') ||
    isPathActive('/admin/quality') ||
    isPathActive('/quality');

  const callPinsUrl = role === 'admin' ? `/admin/call-pins/${activeAccountId}` : '/call-pins';
  const isCallPinsActive = isPathActive('/admin/call-pins') || isPathActive('/call-pins');

  const transcriptionUrl = role === 'admin' ? `/admin/transcription/${activeAccountId}` : '/transcription';
  const isTranscriptionActive = isPathActive('/admin/transcription') || isPathActive('/transcription');

  const tgBotsUrl = role === 'admin' ? `/admin/telegram-bots/${activeAccountId}` : '/telegram-bots';
  const isTgBotsActive = isPathActive('/admin/telegram-bots') || isPathActive('/telegram-bots');

  const predictionsUrl = role === 'admin' ? `/admin/predictions/${activeAccountId}` : '/predictions';
  const isPredictionsActive = isPathActive('/admin/predictions') || isPathActive('/predictions');

  const crmNodesUrl = role === 'admin' ? `/admin/crm-nodes/${activeAccountId}` : '/crm-nodes';
  const isCrmNodesActive = isPathActive('/admin/crm-nodes') || isPathActive('/crm-nodes');

  const anomalyDealsUrl = role === 'admin' ? `/admin/anomaly-deals/${activeAccountId}` : '/anomaly-deals';
  const isAnomalyDealsActive = isPathActive('/admin/anomaly-deals') || isPathActive('/anomaly-deals');

  const isClientsActive = isPathActive('/admin/clients');
  const isNotifsActive = isPathActive('/admin/notifications');

  const currentAccObj = accounts.find((a: any) => a.id === activeAccountId) || accounts[0];

  // 3-Level Visibility Resolution (1: Hidden, 2: Gray / Locked Teaser, 3: Active)
  // Admin always has full access (Level 3)
  const qcVis = resolveModuleVisibility(role, currentAccObj, 'qc', true);
  const callPinsVis = resolveModuleVisibility(role, currentAccObj, 'callPins', true);
  const transcriptionVis = resolveModuleVisibility(role, currentAccObj, 'transcription', true);
  const tgBotsVis = resolveModuleVisibility(role, currentAccObj, 'telegramBots', false);
  const predVis = resolveModuleVisibility(role, currentAccObj, 'predictions', true);
  const nodesVis = resolveModuleVisibility(role, currentAccObj, 'crmNodes', false);
  const anomalyVis = resolveModuleVisibility(role, currentAccObj, 'anomaly', true);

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
      : Math.min(chatAccVis, Number(aiStatusQuery.data?.visibility ?? chatAccVis));
  const showGlobalChatBtn = !isGlobalAdminRoute && !!activeAccountId && effectiveChatVis >= 2;
  const isChatLocked = role !== 'admin' && effectiveChatVis === 2;

  const amoAccountName = currentAccObj?.subdomain || 'AmoCRM';
  const fullDomain = currentAccObj?.subdomain
    ? `${currentAccObj.subdomain}.${currentAccObj.baseDomain || 'amocrm.ru'}`
    : 'AmoCRM';

  const lastSync = currentAccObj?.lastSyncedAt;
  const isSyncStale = !lastSync || Date.now() - new Date(lastSync).getTime() > STALE_SYNC_THRESHOLD_MS;
  const syncDateStr = lastSync
    ? new Date(lastSync).toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru-RU')
    : lang === 'uz'
    ? 'hech qachon'
    : 'никогда';

  const proBadge = lang === 'uz' ? 'Maxsus' : 'ПРО';
  const labels = {
    appAnalytics: lang === 'uz' ? 'Savdo tahlili' : 'Аналитика продаж',
    managersApp: lang === 'uz' ? 'Menejerlar' : 'Менеджеры',
    qcApp: lang === 'uz' ? 'Sifat nazorati' : 'Контроль качества',
    callPins: lang === 'uz' ? "Qo'ng'iroq xulosalari" : 'Итоги звонков',
    transcription: lang === 'uz' ? 'Transkriptlar' : 'Транскрипты',
    tgBots: lang === 'uz' ? 'Telegram-botlar' : 'Telegram-боты',
    app03: lang === 'uz' ? 'SI-Prognozlar' : 'ИИ-Прогнозы',
    crmNodes: lang === 'uz' ? 'CRM Tugunlari' : 'CRM Ноды',
    anomalyDeals: lang === 'uz' ? 'Anomal bitimlar' : 'Аномальные сделки',
    clients: lang === 'uz' ? 'AmoCRM Mijozlar' : 'Клиенты AmoCRM',
    notifs: lang === 'uz' ? 'Bildirishnomalar' : 'Уведомления',
    appsSection: lang === 'uz' ? 'Tahlil ilovalari' : 'Приложения аналитики',
    adminSection: lang === 'uz' ? 'Boshqaruv' : 'Администрирование',
    logout: lang === 'uz' ? 'Chiqish' : 'Выйти',
    syncStale: lang === 'uz' ? "Ma'lumotlar eskirgan" : 'Данные устарели',
    syncFresh: lang === 'uz' ? "Ma'lumotlar yangi" : 'Данные актуальны',
    syncLabel: lang === 'uz' ? 'Sinxronizatsiya' : 'Синхронизация',
    syncShort: lang === 'uz' ? 'sinxron' : 'синхр',
  };

  const appNavItems: AppNavItemConfig[] = [
    {
      id: 'analytics',
      label: labels.appAnalytics,
      icon: BarChart3,
      url: analyticsUrl,
      active: isAnalyticsActive,
      visible: true,
      locked: false,
    },
    {
      id: 'managers',
      label: labels.managersApp,
      icon: Users,
      url: managersUrl,
      active: isManagersActive,
      visible: true,
      locked: false,
    },
    {
      id: 'qc',
      label: labels.qcApp,
      icon: Headphones,
      url: qcUrl,
      active: isQcActive,
      visible: qcVis >= 2,
      locked: role !== 'admin' && qcVis === 2,
    },
    {
      id: 'callPins',
      label: labels.callPins,
      icon: Pin,
      url: callPinsUrl,
      active: isCallPinsActive,
      visible: callPinsVis >= 2,
      locked: role !== 'admin' && callPinsVis === 2,
    },
    {
      id: 'transcription',
      label: labels.transcription,
      icon: Captions,
      url: transcriptionUrl,
      active: isTranscriptionActive,
      visible: transcriptionVis >= 2,
      locked: role !== 'admin' && transcriptionVis === 2,
    },
    {
      id: 'telegramBots',
      label: labels.tgBots,
      icon: Send,
      url: tgBotsUrl,
      active: isTgBotsActive,
      visible: tgBotsVis >= 2,
      locked: role !== 'admin' && tgBotsVis === 2,
    },
    {
      id: 'predictions',
      label: labels.app03,
      icon: Cpu,
      url: predictionsUrl,
      active: isPredictionsActive,
      visible: predVis >= 2,
      locked: role !== 'admin' && predVis === 2,
      dividerGroup: 'secondary',
    },
    {
      id: 'crmNodes',
      label: labels.crmNodes,
      icon: Network,
      url: crmNodesUrl,
      active: isCrmNodesActive,
      visible: nodesVis >= 2,
      locked: role !== 'admin' && nodesVis === 2,
      dividerGroup: 'secondary',
    },
    {
      id: 'anomaly',
      label: labels.anomalyDeals,
      icon: AlertTriangle,
      url: anomalyDealsUrl,
      active: isAnomalyDealsActive,
      visible: anomalyVis >= 2,
      locked: role !== 'admin' && anomalyVis === 2,
      dividerGroup: 'secondary',
    },
  ];

  const visibleAppNavItems = appNavItems.filter((item) => item.visible);
  const firstSecondaryIdx = visibleAppNavItems.findIndex((item) => item.dividerGroup === 'secondary');
  const unreadNotifsCount = notifsQuery.data?.length ?? 0;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-r border-slate-200/80 dark:border-slate-800 select-none">
      {/* Brand header */}
      <div className="h-14 px-3 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800">
        {!collapsed && (
          <div className="flex items-center gap-2 overflow-hidden pl-1 flex-1 min-w-0 mr-2">
            <div
              className="font-semibold text-[13px] tracking-tight text-slate-900 dark:text-white leading-tight truncate capitalize"
              title={role === 'admin' ? (lang === 'uz' ? 'Analitika' : 'Аналитика') : fullDomain}
            >
              {role === 'admin' ? (lang === 'uz' ? 'Analitika' : 'Аналитика') : amoAccountName}
            </div>
            {role !== 'admin' && currentAccObj && (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${isSyncStale ? 'bg-amber-500' : 'bg-emerald-500'}`}
                title={isSyncStale ? labels.syncStale : labels.syncFresh}
              />
            )}
          </div>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          className={`hidden lg:flex w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-slate-500 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer items-center justify-center shrink-0 ${
            collapsed ? 'mx-auto' : ''
          }`}
        >
          {collapsed ? <ChevronRight size={16} className="shrink-0" /> : <ChevronLeft size={16} className="shrink-0" />}
        </button>
      </div>

      {/* Account Switcher (only for admin) */}
      {role === 'admin' && accounts.length > 0 && (
        <div className="p-3 border-b border-slate-200/80 dark:border-slate-800">
          {!collapsed ? (
            <div>
              <select
                value={activeAccountId}
                onChange={(e) => handleAccountChange(Number(e.target.value))}
                className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 px-2.5 text-[13px] font-medium text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors cursor-pointer truncate"
              >
                {accounts.map((acc: any) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.subdomain ? `${acc.subdomain}.${acc.baseDomain || 'amocrm.ru'}` : acc.name || 'Аккаунт'}
                  </option>
                ))}
              </select>

              {currentAccObj && (
                <div
                  className={`mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
                    isSyncStale
                      ? 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-200/70 dark:border-amber-500/20 text-amber-800 dark:text-amber-200'
                      : 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200/70 dark:border-emerald-500/20 text-emerald-800 dark:text-emerald-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isSyncStale ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                    />
                    <span className="truncate">{isSyncStale ? labels.syncStale : labels.syncFresh}</span>
                  </div>
                  <div className="mt-0.5 pl-3 text-[10px] opacity-80 truncate">
                    {labels.syncLabel}: <span className="font-medium tabular-nums">{syncDateStr}</span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                className="w-10 h-10 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center relative cursor-pointer transition-colors shrink-0"
                title={`${fullDomain} (${isSyncStale ? labels.syncStale : labels.syncFresh}, ${labels.syncShort}: ${syncDateStr})`}
                onClick={
                  accounts.length > 1
                    ? () => {
                        const nextIdx =
                          (accounts.findIndex((a: any) => a.id === activeAccountId) + 1) % accounts.length;
                        handleAccountChange(accounts[nextIdx].id);
                      }
                    : undefined
                }
              >
                <Building2 size={17} className="text-slate-500 dark:text-slate-400 shrink-0" />
                {currentAccObj && (
                  <span
                    className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                      isSyncStale ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                  />
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Navigation links */}
      <div className="flex-1 overflow-y-auto py-3 px-2.5 space-y-5">
        <div>
          {!collapsed && role === 'admin' && (
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {labels.appsSection}
            </div>
          )}
          <nav className="space-y-0.5">
            {visibleAppNavItems.map((item, idx) => (
              <div key={item.id}>
                {idx === firstSecondaryIdx && idx > 0 && (
                  <div className="border-t border-slate-200/80 dark:border-slate-800/80 my-2" />
                )}
                <SidebarNavItem
                  icon={item.icon}
                  label={item.label}
                  active={item.active}
                  collapsed={collapsed}
                  locked={item.locked}
                  proBadge={proBadge}
                  onClick={() => handleNavigate(item.url)}
                />
              </div>
            ))}
          </nav>
        </div>

        {role === 'admin' && (
          <div>
            {!collapsed && (
              <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {labels.adminSection}
              </div>
            )}
            <nav className="space-y-0.5">
              <SidebarNavItem
                icon={Users}
                label={labels.clients}
                active={isClientsActive}
                collapsed={collapsed}
                onClick={() => handleNavigate('/admin/clients')}
              />
              <SidebarNavItem
                icon={Bell}
                label={labels.notifs}
                active={isNotifsActive}
                collapsed={collapsed}
                badgeCount={unreadNotifsCount}
                onClick={() => handleNavigate('/admin/notifications')}
              />
            </nav>
          </div>
        )}
      </div>

      {/* Footer controls */}
      <div className="p-3 border-t border-slate-200/80 dark:border-slate-800">
        {!collapsed ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
            <button
              type="button"
              onClick={logout}
              className="h-8 flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] font-medium text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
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
              className="w-10 h-8 mx-auto rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              {lang.toUpperCase()}
            </button>
            <ThemeToggle className="w-10 h-8 shrink-0" />
            <button
              type="button"
              onClick={logout}
              title={labels.logout}
              className="w-10 h-8 mx-auto rounded-lg flex items-center justify-center text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
            >
              <LogOut size={16} className="shrink-0" />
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
        <div
          className={`fixed top-0 left-0 bottom-0 z-30 transition-all duration-200 ${
            collapsed ? 'w-16' : 'w-64'
          }`}
        >
          {sidebarContent}
        </div>
      </aside>

      <div className="lg:hidden fixed top-0 left-0 right-0 h-14 bg-white dark:bg-slate-900 text-slate-900 dark:text-white z-40 px-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Menu size={20} />
          </button>
          <span className="font-semibold text-[13px] truncate max-w-[200px]">
            {role === 'admin' ? (lang === 'uz' ? 'Analitika' : 'Аналитика') : amoAccountName}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/50 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          >
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="m-4 p-2 rounded-lg bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X size={18} />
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

        <div className="relative min-h-full">{children}</div>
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
