import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Layers, Inbox, ChevronLeft, ChevronRight } from 'lucide-react';
import { userApi, FilterParams } from '../api/client';
import { formatDate } from '../lib/utils';
import { useAuth } from '../auth/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { fmtCount, fmtMoney } from '../modules/analytics/types';

export default function StageLeadsPage() {
  const { stageId } = useParams();
  const nav = useNavigate();
  const { role } = useAuth();
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const tagIds = (searchParams.get('tags') || '').split(',').filter(Boolean).map(Number).filter((n) => !isNaN(n));
  const managerIds = (searchParams.get('managers') || '').split(',').filter(Boolean).map(Number).filter((n) => !isNaN(n) && n > 0);
  const status = searchParams.get('status') || undefined;
  const dateFrom = searchParams.get('dateFrom') || undefined;
  const dateTo = searchParams.get('dateTo') || undefined;
  const [page, setPage] = useState(1);
  const perPage = 50;

  const filters: FilterParams = { tagIds, managerIds, status, dateFrom, dateTo };

  const leads = useQuery({
    queryKey: ['stageLeads', stageId, page, filters],
    queryFn: () => userApi.activeLeads(parseInt(stageId!, 10), page, perPage, filters),
  });

  const getStatusLabel = (st: string) => {
    if (st === 'open') return t('status_open');
    if (st === 'won') return t('status_won');
    if (st === 'lost') return t('status_lost');
    return st;
  };

  const totalPages = Math.max(1, Math.ceil((leads.data?.total || 0) / perPage));

  return (
    <div className="ui-page max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => nav(-1)}
          className="ui-control px-3.5 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <ArrowLeft size={15} className="text-slate-400" />
          <span>{t('back_label')}</span>
        </button>
      </div>

      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 flex items-center gap-2.5">
          <Layers size={20} className="text-slate-400 shrink-0" />
          <span>
            {leads.data?.stage?.name
              ? `${t('stage_leads_title')}: ${leads.data.stage.name}`
              : t('stage_leads_title')}
          </span>
        </h1>
        {leads.data?.total !== undefined && (
          <span className="text-[13px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {t('total_count_label')}{' '}
            <strong className="font-semibold text-slate-800 dark:text-slate-200">
              {fmtCount(leads.data.total)} {t('unit_pcs')}
            </strong>
          </span>
        )}
      </header>

      {(managerIds.length > 0 || dateFrom || dateTo) && (
        <div className="flex flex-wrap gap-2">
          {managerIds.length > 0 && (
            <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 px-2.5 py-1 rounded-md font-medium">
              {t('filter_managers_count', { count: managerIds.length })}
            </span>
          )}
          {(dateFrom || dateTo) && (
            <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 px-2.5 py-1 rounded-md font-medium tabular-nums">
              {t('filter_period', { from: dateFrom || '...', to: dateTo || '...' })}
            </span>
          )}
        </div>
      )}

      <div className="ui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="px-4 py-3 text-left">{t('col_id')}</th>
                <th className="px-4 py-3 text-left">{t('col_name')}</th>
                <th className="px-4 py-3 text-right">{t('col_price')}</th>
                <th className="px-4 py-3 text-left">{t('col_entered_at')}</th>
                <th className="px-4 py-3 text-left">{t('col_manager')}</th>
                <th className="px-4 py-3 text-left">{t('col_status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
              {leads.data?.items?.map((l: any) => (
                <tr
                  key={l.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  onClick={() => nav(role === 'admin' ? `/admin/lead/${l.id}` : `/lead/${l.id}`)}
                >
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{l.external_id || l.externalId}</td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{l.name || '—'}</td>
                  <td className="px-4 py-3 text-right font-medium text-slate-800 dark:text-slate-200">
                    {l.price ? fmtMoney(Number(l.price)) : '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    {formatDate(l.entered_at || l.enteredAt, 'dd.MM.yyyy HH:mm')}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    {l.responsible_name || l.managerName || l.manager_name || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-md text-xs font-medium ${
                        l.status === 'open'
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : l.status === 'won'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {getStatusLabel(l.status)}
                    </span>
                  </td>
                </tr>
              ))}
              {leads.data && leads.data.items?.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <Inbox size={26} className="opacity-60" />
                      <span>{t('stage_leads_empty')}</span>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {leads.data && (leads.data.total || 0) > perPage && (
          <div className="px-5 py-3.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {t('total_count_label')} {fmtCount(leads.data.total)}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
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
                onClick={() => setPage((p) => p + 1)}
                disabled={page * perPage >= (leads.data.total || 0)}
                aria-label={t('next_page')}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
