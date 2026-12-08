import { XCircle, Inbox } from 'lucide-react';
import { fmtCount, fmtMoney } from '../../types';
import { useLanguage } from '../../../../i18n/LanguageContext';

interface LossesTabProps {
  lossReasons: any[];
}

export default function LossesTab({ lossReasons = [] }: LossesTabProps) {
  const { t } = useLanguage();
  const reasons = lossReasons || [];

  return (
    <div className="ui-card overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <XCircle size={16} className="text-slate-400 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t('losses_title')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('losses_subtitle')}
            </p>
          </div>
        </div>
        <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium tabular-nums">
          {t('losses_count', { count: fmtCount(reasons.length) })}
        </span>
      </div>

      {reasons.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-[13px]">
          <Inbox size={26} className="opacity-60" />
          <span>{t('losses_empty')}</span>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="px-4 py-3 text-left">{t('losses_col_reason')}</th>
                <th className="px-4 py-3 text-right">{t('losses_col_lost_deals')}</th>
                <th className="px-4 py-3 text-right">{t('losses_col_share')}</th>
                <th className="px-4 py-3 text-right">{t('losses_col_lost_sum')}</th>
                <th className="px-4 py-3 text-right">{t('losses_col_avg_budget')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
              {reasons.map((lr: any) => (
                <tr key={lr.reason} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{lr.reason}</td>
                  <td className="px-4 py-3 text-right font-semibold text-rose-600 dark:text-rose-400">
                    {fmtCount(lr.lostLeads)} {t('unit_pcs')}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2 justify-end">
                      <div className="w-24 bg-slate-200/80 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-rose-500 h-full rounded-full"
                          style={{ width: `${Math.min(100, lr.sharePercent || 0)}%` }}
                        />
                      </div>
                      <span className="font-medium w-12 text-right text-slate-700 dark:text-slate-300">
                        {lr.sharePercent}%
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-rose-600 dark:text-rose-400">
                    {fmtMoney(lr.lostValue)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-300 font-medium">
                    {fmtMoney(lr.avgLostCheck ?? (lr.lostLeads > 0 ? Math.round(lr.lostValue / lr.lostLeads) : 0))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
