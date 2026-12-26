import { useMemo, useState } from 'react';
import {
  Bot,
  Eye,
  Play,
  RefreshCw,
  Search,
  Settings,
  Square,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { isAccountIssue, type AdminAccountFilter } from './AdminKpiStrip';

interface AdminClientsTableProps {
  accounts: any[];
  isLoading: boolean;
  filter: AdminAccountFilter;
  onFilterChange: (filter: AdminAccountFilter) => void;
  isSyncPending: boolean;
  onOpenStats: (id: number) => void;
  onEdit: (id: number) => void;
  onOpenWebhook: (account: { id: number; subdomain: string }) => void;
  onOpenAi: (account: { id: number; subdomain: string }) => void;
  onRetryBackfill: (id: number) => void;
  onToggleSync: (account: any) => void;
  onDelete: (account: any) => void;
}

export default function AdminClientsTable({
  accounts,
  isLoading,
  filter,
  onFilterChange,
  isSyncPending,
  onOpenStats,
  onEdit,
  onOpenWebhook,
  onOpenAi,
  onRetryBackfill,
  onToggleSync,
  onDelete,
}: AdminClientsTableProps) {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';
  const [search, setSearch] = useState('');

  const filterTabs: Array<{ id: AdminAccountFilter; label: string }> = [
    { id: 'all', label: isUz ? 'Barchasi' : 'Все' },
    { id: 'active', label: isUz ? 'Faol' : 'Активные' },
    { id: 'stopped', label: isUz ? 'To‘xtatilgan' : 'Остановленные' },
    { id: 'issues', label: isUz ? 'Muammolar' : 'Проблемы' },
    { id: 'ai', label: isUz ? 'AI bilan' : 'С ИИ' },
  ];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (filter === 'active' && (a.syncStatus !== 'active' || a.status === 'disconnected')) return false;
      if (filter === 'stopped' && a.syncStatus === 'active') return false;
      if (filter === 'issues' && !isAccountIssue(a)) return false;
      if (filter === 'ai' && !a.aiEnabled) return false;
      if (!q) return true;
      const email = String(a.users?.[0]?.email || '').toLowerCase();
      const sub = String(a.subdomain || '').toLowerCase();
      const base = String(a.baseDomain || '').toLowerCase();
      const extId = String(a.externalAccountId || '').toLowerCase();
      const idStr = String(a.id || '');
      return (
        sub.includes(q) ||
        base.includes(q) ||
        email.includes(q) ||
        extId.includes(q) ||
        idStr === q
      );
    });
  }, [accounts, filter, search]);

  return (
    <section className="ui-card overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isUz ? 'Mijoz akkauntlari' : 'Аккаунты клиентов'}
          </h2>
          <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {filtered.length} / {accounts.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              id="admin-clients-search"
              name="admin-clients-search"
              type="search"
              autoComplete="off"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isUz ? 'Subdomen, email, ID...' : 'Поиск: субдомен, email, ID...'}
              className="ui-control w-full pl-9 pr-8 font-normal placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="inline-flex flex-wrap items-center gap-0.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800">
            <tr>
              <th className="px-5 py-3 text-left font-medium">{isUz ? 'Akkaunt' : 'Аккаунт'}</th>
              <th className="px-4 py-3 text-left font-medium">{isUz ? 'Holat / Token' : 'Статус / Токен'}</th>
              <th className="px-4 py-3 text-left font-medium">{isUz ? 'Sinxronizatsiya' : 'Синхронизация'}</th>
              <th className="px-4 py-3 text-left font-medium">{isUz ? 'Modullar' : 'Модули / Интеграции'}</th>
              <th className="px-5 py-3 text-right font-medium">{t('actions')}</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={5} className="px-5 py-12 text-center text-slate-500 dark:text-slate-400 text-xs">
                  {isUz ? 'Yuklanmoqda...' : 'Загрузка аккаунтов...'}
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-12 text-center">
                  <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    {isUz ? 'Akkauntlar topilmadi' : 'Аккаунты не найдены'}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isUz
                      ? 'Qidiruv yoki filtr shartlarini o‘zgartirib ko‘ring.'
                      : 'Попробуйте изменить поисковый запрос или сбросить фильтр.'}
                  </p>
                  {(search || filter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        onFilterChange('all');
                      }}
                      className="mt-3 h-8 px-3 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {isUz ? 'Filtrlarni tozalash' : 'Сбросить фильтры'}
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              filtered.map((a) => {
                const isStopped = a.syncStatus === 'stopped';
                const isDisconnected = a.status === 'disconnected';
                const canStart = isStopped || isDisconnected;
                const hasIssue = isAccountIssue(a);
                const isTokenActive = a.tokenStatus === 'active';
                return (
                  <tr
                    key={a.id}
                    className={`border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                      hasIssue ? 'border-l-2 border-l-rose-400 dark:border-l-rose-500' : ''
                    }`}
                  >
                    <td className="px-5 py-3.5 align-middle">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {a.subdomain}
                        </span>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          .{a.baseDomain || 'amocrm.ru'}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          #{a.id}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>{a.users?.[0]?.email || '—'}</span>
                        {a.externalAccountId && (
                          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                            ID: {a.externalAccountId.toString()}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isDisconnected && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/60">
                            {isUz ? 'Uzilgan' : 'Отключён'}
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                            isTokenActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
                              : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/60'
                          }`}
                        >
                          {isTokenActive
                            ? (isUz ? 'Token faol' : 'Токен активен')
                            : (isUz ? 'Token eskirgan' : 'Токен неактивен')}
                        </span>
                        <span
                          title={a.backfillStatus === 'failed' && a.backfillError ? String(a.backfillError) : undefined}
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                            a.backfillStatus === 'done'
                              ? 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700'
                              : a.backfillStatus === 'failed'
                              ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/60 cursor-help'
                              : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                          }`}
                        >
                          {a.backfillStatus === 'done'
                            ? t('backfill_completed')
                            : a.backfillStatus === 'failed'
                            ? t('backfill_failed')
                            : t('backfill_running')}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleSync(a)}
                          disabled={isSyncPending}
                          title={canStart ? t('start_sync') : t('stop_sync')}
                          className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                            canStart
                              ? 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                              : 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                          }`}
                        >
                          {canStart ? (
                            <>
                              <Play size={11} className="fill-current" />
                              <span>{isUz ? 'Boshlash' : 'Старт'}</span>
                            </>
                          ) : (
                            <>
                              <Square size={10} className="fill-current" />
                              <span>{isUz ? 'To‘xtatish' : 'Стоп'}</span>
                            </>
                          )}
                        </button>
                        <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                          {a.lastSyncedAt
                            ? new Date(a.lastSyncedAt).toLocaleString(isUz ? 'uz-UZ' : 'ru-RU')
                            : '—'}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                            a.aiEnabled
                              ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60'
                              : 'bg-slate-50 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-slate-200/80 dark:border-slate-700/70'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${a.aiEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} />
                          <span>{isUz ? 'AI' : 'ИИ'}</span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                            a.hasWebhookSecret
                              ? 'bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 border-cyan-200/80 dark:border-cyan-800/60'
                              : 'bg-slate-50 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-slate-200/80 dark:border-slate-700/70'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${a.hasWebhookSecret ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} />
                          <span>{isUz ? 'Webhook' : 'Вебхук'}</span>
                        </span>
                      </div>
                    </td>

                    <td className="px-5 py-3.5 align-middle">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenStats(a.id)}
                          title={isUz ? 'Statistika' : 'Статистика'}
                          className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80 transition-colors cursor-pointer"
                        >
                          <Eye size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(a.id)}
                          title={t('edit')}
                          className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80 transition-colors cursor-pointer"
                        >
                          <Settings size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenWebhook({ id: a.id, subdomain: a.subdomain })}
                          title="Вебхук AmoCRM (Fast Bridge)"
                          className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-50 hover:bg-cyan-50 dark:bg-slate-800 dark:hover:bg-cyan-950/60 text-cyan-600 dark:text-cyan-400 border border-slate-200/80 dark:border-slate-700/80 transition-colors cursor-pointer relative"
                        >
                          <Webhook size={15} />
                          {a.hasWebhookSecret && (
                            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-emerald-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAi({ id: a.id, subdomain: a.subdomain })}
                          title={
                            a.aiEnabled
                              ? (isUz ? 'Modullar sozlamalari (AI faol)' : 'Настройки модулей (ИИ активен)')
                              : (isUz ? 'Modullar sozlamalari' : 'Настройки модулей')
                          }
                          className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-50 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-slate-200/80 dark:border-slate-700/80 transition-colors cursor-pointer relative"
                        >
                          <Bot size={15} />
                          {a.aiEnabled && (
                            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-emerald-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
                          )}
                        </button>
                        {a.backfillStatus === 'failed' && (
                          <button
                            type="button"
                            onClick={() => onRetryBackfill(a.id)}
                            title={t('backfill_retry')}
                            className="w-8 h-8 rounded-lg flex items-center justify-center bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-600 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 transition-colors cursor-pointer"
                          >
                            <RefreshCw size={14} />
                          </button>
                        )}
                        <span className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={() => onDelete(a)}
                          title={t('delete')}
                          className="w-8 h-8 rounded-lg flex items-center justify-center bg-rose-50/70 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-800/60 transition-colors cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
