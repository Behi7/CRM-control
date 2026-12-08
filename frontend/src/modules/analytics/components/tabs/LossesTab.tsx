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
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <XCircle size={18} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t('losses_title')}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('losses_subtitle')}
            </p>
          </div>
        </div>
        <span className="text-xs px-3 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold border border-rose-500/20">
          {t('losses_count', { count: reasons.length })}
        </span>
      </div>

      {reasons.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
          <Inbox size={28} className="opacity-60" />
          <span>{t('losses_empty')}</span>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="p-3 text-left rounded-l-lg">{t('losses_col_reason')}</th>
                <th className="p-3 text-right">{t('losses_col_lost_deals')}</th>
                <th className="p-3 text-right">{t('losses_col_share')}</th>
                <th className="p-3 text-right">{t('losses_col_lost_sum')}</th>
                <th className="p-3 text-right rounded-r-lg">{t('losses_col_avg_budget')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {reasons.map((lr: any) => (
                <tr key={lr.reason} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="p-3 font-semibold text-slate-900 dark:text-white">{lr.reason}</td>
                  <td className="p-3 text-right font-bold text-rose-500">{fmtCount(lr.lostLeads)}</td>
                  <td className="p-3 text-right">
                    <div className="inline-flex items-center gap-2 justify-end">
                      <div className="w-24 bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-rose-500 h-full rounded-full"
                          style={{ width: `${Math.min(100, lr.sharePercent || 0)}%` }}
                        />
                      </div>
                      <span className="font-semibold w-12 text-right">{lr.sharePercent}%</span>
                    </div>
                  </td>
                  <td className="p-3 text-right font-bold text-rose-600 dark:text-rose-400">
                    {fmtMoney(lr.lostValue)}
                  </td>
                  <td className="p-3 text-right text-slate-600 dark:text-slate-300 font-medium">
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
