import { useQuery } from '@tanstack/react-query';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Briefcase,
  Calendar,
  DollarSign,
  User,
  Layers,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { userApi } from '../api/client';
import { formatDate } from '../lib/utils';
import { useLanguage } from '../i18n/LanguageContext';
import { fmtMoney } from '../modules/analytics/types';

export default function LeadDetailPage() {
  const { leadId } = useParams();
  const nav = useNavigate();
  const { t, formatDuration } = useLanguage();

  const data = useQuery({
    queryKey: ['lead', leadId],
    queryFn: () => userApi.leadHistory(parseInt(leadId!, 10)),
  });

  const getStatusLabel = (st: string | undefined) => {
    if (st === 'open') return t('status_open');
    if (st === 'won') return t('status_won');
    if (st === 'lost') return t('status_lost');
    return st || '—';
  };

  if (data.isLoading) {
    return (
      <div className="ui-page max-w-4xl py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 size={24} className="animate-spin text-indigo-600" />
        <div className="text-[13px]">{t('loading')}</div>
      </div>
    );
  }

  if (data.isError || !data.data) {
    return (
      <div className="ui-page max-w-4xl py-20 flex flex-col items-center justify-center gap-4">
        <div className="flex items-center gap-2 text-rose-500 text-sm font-medium">
          <AlertCircle size={18} />
          <span>{t('lead_load_error')}</span>
        </div>
        <button
          type="button"
          onClick={() => nav(-1)}
          className="ui-control px-3.5 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <ArrowLeft size={15} className="text-slate-400" />
          <span>{t('back_label')}</span>
        </button>
      </div>
    );
  }

  const lead = data.data.lead || {};
  const history = Array.isArray(data.data.history) ? data.data.history : [];
  const skips = Array.isArray(data.data.skips) ? data.data.skips : [];
  const tags = Array.isArray(lead.leadTags) ? lead.leadTags : Array.isArray(lead.tags) ? lead.tags : [];

  return (
    <div className="ui-page max-w-4xl space-y-6">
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

      {/* Lead card */}
      <div className="ui-card p-6">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight mb-4 text-slate-900 dark:text-slate-50 flex items-center gap-2.5">
          <Briefcase size={20} className="text-slate-400 shrink-0" />
          <span>{lead.name || '—'}</span>
        </h1>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px] tabular-nums">
          <div>
            <span className="text-slate-500 dark:text-slate-400">{t('lead_id')} </span>
            <span className="font-mono text-slate-800 dark:text-slate-200">
              {(lead.external_id || lead.externalId)?.toString() || '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">{t('lead_status')} </span>
            <span
              className={`inline-flex px-2 py-0.5 rounded-md text-xs font-medium ${
                lead.status === 'won'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                  : lead.status === 'lost'
                  ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                  : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
              }`}
            >
              {getStatusLabel(lead.status)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <DollarSign size={14} className="text-slate-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400">{t('lead_price')} </span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {lead.price ? fmtMoney(Number(lead.price)) : '—'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Calendar size={14} className="text-slate-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400">{t('lead_created')} </span>
            <span className="text-slate-800 dark:text-slate-200">
              {formatDate(lead.crm_created_at || lead.crmCreatedAt, 'dd.MM.yyyy HH:mm')}
            </span>
          </div>
          <div className="sm:col-span-2 flex items-center gap-1.5">
            <User size={14} className="text-slate-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400">{t('lead_manager')} </span>
            <span className="text-slate-800 dark:text-slate-200">
              {lead.responsibleUser?.name || lead.managerName || lead.manager_name || lead.responsible_name || '—'}
            </span>
          </div>
        </div>
        {tags.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex gap-1.5 flex-wrap">
            {tags.map((lt: any, idx: number) => {
              const tagName = lt.tag?.name || lt.name || String(lt);
              const tagKey = lt.tagId || lt.tag_id || lt.id || idx;
              return (
                <span
                  key={tagKey}
                  className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 text-xs rounded-md font-medium"
                >
                  #{tagName}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Stage history */}
      <div className="ui-card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-2">
          <Layers size={16} className="text-slate-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('stage_history_title')}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="px-4 py-3 text-left">{t('col_stage')}</th>
                <th className="px-4 py-3 text-left">{t('col_entered')}</th>
                <th className="px-4 py-3 text-left">{t('col_exited')}</th>
                <th className="px-4 py-3 text-left">{t('col_duration')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
              {history.map((h: any, i: number) => {
                const stageName = h.stage_name || h.stageName || '—';
                const enteredAt = h.entered_at || h.enteredAt;
                const exitedAt = h.exited_at || h.exitedAt;
                const duration = h.duration_seconds ?? h.durationSeconds;
                return (
                  <tr
                    key={h.id || i}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{stageName}</td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{formatDate(enteredAt, 'dd.MM.yyyy HH:mm')}</td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {exitedAt ? formatDate(exitedAt, 'dd.MM.yyyy HH:mm') : t('current_stage')}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {formatDuration(duration)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Skips */}
      {skips.length > 0 && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('skipped_stages_title')}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left">{t('col_when')}</th>
                  <th className="px-4 py-3 text-left">{t('col_from')}</th>
                  <th className="px-4 py-3 text-left">{t('col_to')}</th>
                  <th className="px-4 py-3 text-left">{t('col_skipped')}</th>
                  <th className="px-4 py-3 text-left">{t('col_direction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
                {skips.map((s: any, i: number) => {
                  const transAt = s.transition_at || s.transitionAt;
                  const fromStage = s.from_stage_name || s.fromStageName || '—';
                  const toStage = s.to_stage_name || s.toStageName || '—';
                  const skippedStage = s.skipped_stage_name || s.skippedStageName || '—';
                  return (
                    <tr
                      key={s.id || i}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{formatDate(transAt, 'dd.MM.yyyy HH:mm')}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{fromStage}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{toStage}</td>
                      <td className="px-4 py-3 font-medium text-amber-600 dark:text-amber-400">{skippedStage}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {s.direction === 'forward'
                          ? t('dir_forward')
                          : s.direction === 'backward'
                          ? t('dir_backward')
                          : s.direction}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
