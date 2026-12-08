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
    <div className="space-y-5">
      {/* 3 Compact Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-orange-200/70 dark:border-orange-900/40 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
              <AlertCircle size={18} />
            </div>
            <div>
              <div className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                {t('risk_no_task')}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {fmtCount(noTaskDeals.length)} {t('unit_deals_short')}
              </div>
            </div>
          </div>
          <div className="text-sm font-extrabold text-slate-900 dark:text-white">
            {fmtMoney(noTaskBudget)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-rose-200/70 dark:border-rose-900/40 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Clock size={18} />
            </div>
            <div>
              <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {t('risk_overdue_task')}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {fmtCount(overdueDeals.length)} {t('unit_deals_short')}
              </div>
            </div>
          </div>
          <div className="text-sm font-extrabold text-slate-900 dark:text-white">
            {fmtMoney(overdueBudget)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-amber-900/40 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <PauseCircle size={18} />
            </div>
            <div>
              <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                {t('risk_stale_deal')}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {fmtCount(staleDeals.length)} {t('unit_deals_short')}
              </div>
            </div>
          </div>
          <div className="text-sm font-extrabold text-slate-900 dark:text-white">
            {fmtMoney(staleBudget)}
          </div>
        </div>
      </div>

      {/* TOP-25 Risk Deals Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <ShieldAlert size={18} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t('risk_table_title')}
            </h3>
            <p className="text-xs text-slate-500">
              {t('risk_table_subtitle')}
            </p>
          </div>
        </div>

        {riskDeals.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
            <Inbox size={28} className="opacity-60" />
            <span>{t('risk_empty')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="p-3 text-left rounded-l-lg">{t('risk_col_deal')}</th>
                  <th className="p-3 text-left">{t('col_stage')}</th>
                  <th className="p-3 text-left">{t('risk_col_manager')}</th>
                  <th className="p-3 text-right">{t('risk_col_budget')}</th>
                  <th className="p-3 text-right">{t('risk_col_idle')}</th>
                  <th className="p-3 text-left">{t('risk_col_reason')}</th>
                  <th className="p-3 text-right rounded-r-lg">{t('risk_col_action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {riskDeals.map((deal: any) => (
                  <tr key={deal.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-3 font-semibold text-slate-900 dark:text-white">
                      <button
                        onClick={() =>
                          navigate(role === 'admin' ? `/admin/lead/${deal.id}` : `/lead/${deal.id}`)
                        }
                        className="hover:text-blue-500 text-left cursor-pointer"
                      >
                        {deal.name}
                      </button>
                    </td>
                    <td className="p-3 text-slate-600 dark:text-slate-300">{deal.stageName}</td>
                    <td className="p-3 font-medium">{deal.managerName}</td>
                    <td className="p-3 text-right font-bold text-slate-900 dark:text-white">
                      {fmtMoney(deal.price)}
                    </td>
                    <td className="p-3 text-right text-slate-500">
                      {deal.idleDays} {t('kpi_days_short')}
                    </td>
                    <td className="p-3">
                      {deal.riskType === 'no_task' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-500/10 text-orange-600 dark:text-orange-400 font-semibold">
                          <AlertCircle size={12} />
                          <span>{t('risk_no_task')}</span>
                        </span>
                      )}
                      {deal.riskType === 'overdue_task' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold">
                          <Clock size={12} />
                          <span>{t('risk_overdue_task')}</span>
                        </span>
                      )}
                      {deal.riskType === 'stale_deal' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold">
                          <PauseCircle size={12} />
                          <span>{t('risk_stale_deal')}</span>
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <a
                        href={deal.crmUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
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
