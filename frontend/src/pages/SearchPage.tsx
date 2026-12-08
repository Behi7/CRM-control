import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { Search, Inbox, ChevronLeft, ChevronRight } from 'lucide-react';
import { userApi, FilterParams } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { ManagerFilter } from '../components/ManagerFilter';
import { decodeJwt } from '../lib/jwt';
import { fmtCount, fmtMoney } from '../modules/analytics/types';

export default function SearchPage() {
  const { role } = useAuth();
  const { accountId: paramAccountId } = useParams();
  const { t } = useLanguage();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [page, setPage] = useState(1);
  const [selectedManagers, setSelectedManagers] = useState<number[]>([]);
  const perPage = 50;

  const decodedAccountId = (() => {
    const token = localStorage.getItem('access_token');
    return decodeJwt(token)?.accountId ?? null;
  })();
  const effectiveAccountId = paramAccountId ? parseInt(paramAccountId, 10) : (role === 'viewer' ? decodedAccountId : null);

  useEffect(() => {
    setPage(1);
  }, [submitted]);

  useEffect(() => {
    setPage(1);
    setSelectedManagers([]);
  }, [effectiveAccountId]);

  const managers = useQuery({
    queryKey: ['managers', effectiveAccountId],
    queryFn: () => userApi.managers(effectiveAccountId!),
    enabled: !!effectiveAccountId,
  });

  const filters: FilterParams = { managerIds: selectedManagers };

  const results = useQuery({
    queryKey: ['search', effectiveAccountId, submitted, page, selectedManagers],
    queryFn: () =>
      effectiveAccountId && submitted.length >= 2
        ? userApi.searchLeads(effectiveAccountId, submitted, page, perPage, filters)
        : Promise.resolve({ items: [], total: 0, page: 1, perPage }),
    enabled: !!effectiveAccountId && submitted.length >= 2,
  });

  const totalPages = Math.max(1, Math.ceil((results.data?.total || 0) / perPage));

  return (
    <div className="ui-page max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 flex items-center gap-2.5">
          <Search size={20} className="text-slate-400 shrink-0" />
          <span>{t('search_title')}</span>
        </h1>
      </header>

      <div className="ui-card p-4 flex flex-wrap sm:flex-nowrap gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setSubmitted(q);
                setPage(1);
              }
            }}
            placeholder={t('search_placeholder')}
            className="ui-control w-full pl-9 pr-3 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setSubmitted(q);
            setPage(1);
          }}
          className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
        >
          <Search size={14} />
          <span>{t('search_btn')}</span>
        </button>
      </div>

      <ManagerFilter
        managers={managers.data?.items}
        selectedManagers={selectedManagers}
        onChange={(next) => {
          setSelectedManagers(next);
          setPage(1);
        }}
        showIcon
      />

      {results.data?.items && results.data.items.length > 0 && (
        <div className="ui-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left">{t('col_id')}</th>
                  <th className="px-4 py-3 text-left">{t('col_name')}</th>
                  <th className="px-4 py-3 text-left">{t('col_status')}</th>
                  <th className="px-4 py-3 text-right">{t('col_price')}</th>
                  <th className="px-4 py-3 text-left">{t('col_manager')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
                {results.data.items.map((l: any) => (
                  <tr
                    key={l.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                    onClick={() => nav(role === 'admin' ? `/admin/lead/${l.id}` : `/lead/${l.id}`)}
                  >
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{l.external_id || l.externalId}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{l.name || '—'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-xs font-medium ${
                          l.status === 'won'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : l.status === 'lost'
                            ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                            : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {l.status === 'won'
                          ? t('status_won')
                          : l.status === 'lost'
                          ? t('status_lost')
                          : t('status_open')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800 dark:text-slate-200">
                      {l.price ? fmtMoney(Number(l.price)) : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {l.responsible_name || l.managerName || l.manager_name || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-3.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {t('total_count_label')} {fmtCount(results.data.total)}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage(Math.max(1, page - 1))}
                disabled={page === 1}
                aria-label={t('prev_page')}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums px-1">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage(Math.min(totalPages, page + 1))}
                disabled={page >= totalPages}
                aria-label={t('next_page')}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {results.data && results.data.items?.length === 0 && submitted.length >= 2 && (
        <div className="ui-card py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-[13px]">
          <Inbox size={26} className="opacity-60" />
          <span>{t('not_found')}</span>
        </div>
      )}
    </div>
  );
}
