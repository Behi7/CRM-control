import { useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  AlertCircle,
  Clock,
  PauseCircle,
  ExternalLink,
  Inbox,
} from 'lucide-react';
import { useAuth } from '../../../../auth/AuthContext';
import { useLanguage } from '../../../../i18n/LanguageContext';
import { fmtCount, fmtMoney } from '../../types';

interface RiskAuditTabProps {
  riskDeals: any[];
}

export default function RiskAuditTab({ riskDeals = [] }: RiskAuditTabProps) {
  const { role } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const noTaskDeals = riskDeals.filter((d: any) => d.riskType === 'no_task');
  const overdueDeals = riskDeals.filter((d: any) => d.riskType === 'overdue_task');
  const staleDeals = riskDeals.filter((d: any) => d.riskType === 'stale_deal');

  const noTaskBudget = noTaskDeals.reduce((a: number, d: any) => a + (d.price || 0), 0);
  const overdueBudget = overdueDeals.reduce((a: number, d: any) => a + (d.price || 0), 0);
  const staleBudget = staleDeals.reduce((a: number, d: any) => a + (d.price || 0), 0);

  return (
    <div className="space-y-6">
      {/* Unified 3-column KPI strip */}
      <div className="ui-card grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200/80 dark:divide-slate-800">
        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <AlertCircle size={15} className="text-orange-500 shrink-0" />
            <span>{t('risk_no_task')}</span>
          </div>
          <div className="ui-kpi-value text-orange-600 dark:text-orange-400 mt-3">
            {fmtCount(noTaskDeals.length)}{' '}
            <span className="text-base font-normal text-slate-400">{t('unit_pcs')}</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('risk_budget_label')}{' '}
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {fmtMoney(noTaskBudget)}
            </strong>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Clock size={15} className="text-rose-500 shrink-0" />
            <span>{t('risk_overdue_task')}</span>
          </div>
          <div className="ui-kpi-value text-rose-600 dark:text-rose-400 mt-3">
            {fmtCount(overdueDeals.length)}{' '}
            <span className="text-base font-normal text-slate-400">{t('unit_pcs')}</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('risk_budget_label')}{' '}
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {fmtMoney(overdueBudget)}
            </strong>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <PauseCircle size={15} className="text-amber-500 shrink-0" />
            <span>{t('risk_stale_deal')}</span>
          </div>
          <div className="ui-kpi-value text-amber-600 dark:text-amber-400 mt-3">
            {fmtCount(staleDeals.length)}{' '}
            <span className="text-base font-normal text-slate-400">{t('unit_pcs')}</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('risk_budget_label')}{' '}
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {fmtMoney(staleBudget)}
            </strong>
          </div>
        </div>
      </div>

      {/* TOP-25 Risk Deals Table */}
      <div className="ui-card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-2">
          <ShieldAlert size={16} className="text-slate-400 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t('risk_table_title')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('risk_table_subtitle')}
            </p>
          </div>
        </div>

        {riskDeals.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-[13px]">
            <Inbox size={26} className="opacity-60" />
            <span>{t('risk_empty')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left">{t('risk_col_deal')}</th>
                  <th className="px-4 py-3 text-left">{t('col_stage')}</th>
                  <th className="px-4 py-3 text-left">{t('risk_col_manager')}</th>
                  <th className="px-4 py-3 text-right">{t('risk_col_budget')}</th>
                  <th className="px-4 py-3 text-right">{t('risk_col_idle')}</th>
                  <th className="px-4 py-3 text-left">{t('risk_col_reason')}</th>
                  <th className="px-4 py-3 text-right">{t('risk_col_action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
                {riskDeals.map((deal: any) => (
                  <tr key={deal.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(role === 'admin' ? `/admin/lead/${deal.id}` : `/lead/${deal.id}`)
                        }
                        className="hover:text-indigo-600 dark:hover:text-indigo-400 text-left cursor-pointer"
                      >
                        {deal.name}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{deal.stageName}</td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{deal.managerName}</td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">
                      {fmtMoney(deal.price)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-500">
                      {deal.idleDays} {t('kpi_days_short')}
                    </td>
                    <td className="px-4 py-3">
                      {deal.riskType === 'no_task' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-orange-50 text-orange-700 border border-orange-200/70 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/60">
                          <AlertCircle size={12} />
                          <span>{t('risk_no_task')}</span>
                        </span>
                      )}
                      {deal.riskType === 'overdue_task' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200/70 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60">
                          <Clock size={12} />
                          <span>{t('risk_overdue_task')}</span>
                        </span>
                      )}
                      {deal.riskType === 'stale_deal' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200/70 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60">
                          <PauseCircle size={12} />
                          <span>{t('risk_stale_deal')}</span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <a
                        href={deal.crmUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline text-xs font-medium"
                      >
                        <span>AmoCRM</span>
                        <ExternalLink size={12} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
