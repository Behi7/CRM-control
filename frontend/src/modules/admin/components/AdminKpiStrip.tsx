import { useLanguage } from '@/i18n/LanguageContext';

export type AdminAccountFilter = 'all' | 'active' | 'stopped' | 'issues' | 'ai';

export function isAccountIssue(a: any): boolean {
  return (
    a.syncStatus !== 'active' ||
    a.status === 'disconnected' ||
    a.tokenStatus === 'expired' ||
    a.backfillStatus === 'failed'
  );
}

interface AdminKpiStripProps {
  accounts: any[];
  activeFilter: AdminAccountFilter;
  onSelectFilter: (filter: AdminAccountFilter) => void;
}

export default function AdminKpiStrip({
  accounts,
  activeFilter,
  onSelectFilter,
}: AdminKpiStripProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  const total = accounts.length;
  const activeSync = accounts.filter((a) => a.syncStatus === 'active').length;
  const stoppedSync = total - activeSync;
  const issues = accounts.filter(isAccountIssue).length;
  const withAi = accounts.filter((a) => Boolean(a.aiEnabled)).length;
  const withWebhook = accounts.filter((a) => Boolean(a.hasWebhookSecret)).length;

  const items: Array<{
    key: AdminAccountFilter;
    label: string;
    value: number;
    hint: string;
    valueClass: string;
  }> = [
    {
      key: 'all',
      label: isUz ? 'Jami akkauntlar' : 'Всего аккаунтов',
      value: total,
      hint: isUz ? 'Ulangan mijozlar' : 'Подключённых клиентов',
      valueClass: 'text-slate-900 dark:text-slate-50',
    },
    {
      key: 'active',
      label: isUz ? 'Faol sinxronizatsiya' : 'Активный синк',
      value: activeSync,
      hint: stoppedSync > 0
        ? (isUz ? `${stoppedSync} to‘xtatilgan` : `${stoppedSync} на паузе`)
        : (isUz ? 'Barchasi ishlamoqda' : 'Все работают'),
      valueClass: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      key: 'issues',
      label: isUz ? 'E’tibor talab qiladi' : 'Требуют внимания',
      value: issues,
      hint: isUz ? 'Stop / token / backfill xato' : 'Стоп / токен / сбой backfill',
      valueClass: issues > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-50',
    },
    {
      key: 'ai',
      label: isUz ? 'AI / Webhooklar' : 'ИИ / Вебхуки',
      value: withAi,
      hint: isUz ? `Webhook faol: ${withWebhook}` : `Вебхук настроен: ${withWebhook}`,
      valueClass: 'text-indigo-600 dark:text-indigo-400',
    },
  ];

  return (
    <div className="ui-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800 overflow-hidden">
      {items.map((item) => {
        const isActive = activeFilter === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelectFilter(isActive && item.key !== 'all' ? 'all' : item.key)}
            className={`text-left px-5 py-4 transition-colors cursor-pointer relative focus:outline-none ${
              isActive
                ? 'bg-indigo-50/60 dark:bg-indigo-950/30 ring-1 ring-inset ring-indigo-500/40'
                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className={`text-xs font-medium ${isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'}`}>
              {item.label}
            </div>
            <div className={`ui-kpi-value mt-2.5 ${item.valueClass}`}>{item.value}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
              {item.hint}
            </div>
          </button>
        );
      })}
    </div>
  );
}
