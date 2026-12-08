import { Globe, Tag, Inbox } from 'lucide-react';
import { fmtCount, fmtMoney } from '../../types';
import { useLanguage } from '../../../../i18n/LanguageContext';

interface MarketingTabProps {
  marketing: {
    utmSources?: any[];
    tagsBreakdown?: any[];
    [key: string]: any;
  };
}

export default function MarketingTab({ marketing }: MarketingTabProps) {
  const { t } = useLanguage();
  const sourcesArr: any[] = marketing?.utmSources || [];
  const tagsArr: any[] = marketing?.tagsBreakdown || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Lead Sources */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Globe size={18} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t('marketing_sources_title')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {t('marketing_sources_subtitle')}
              </p>
            </div>
          </div>
          <span className="text-xs px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold shrink-0">
            {t('marketing_sources_count', { count: sourcesArr.length })}
          </span>
        </div>

        {sourcesArr.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
            <Inbox size={28} className="opacity-60" />
            <span>{t('marketing_no_sources')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="p-2.5 text-left rounded-l-lg">{t('marketing_col_source')}</th>
                  <th className="p-2.5 text-right">{t('marketing_col_leads')}</th>
                  <th className="p-2.5 text-right">{t('marketing_col_share')}</th>
                  <th className="p-2.5 text-right">{t('marketing_col_sales')}</th>
                  <th className="p-2.5 text-right">{t('col_lost')}</th>
                  <th className="p-2.5 text-right">{t('col_conversion_pct')}</th>
                  <th className="p-2.5 text-right rounded-r-lg">{t('col_revenue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {sourcesArr.map((u: any) => (
                  <tr key={u.source} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-2.5 font-semibold text-slate-900 dark:text-white">{u.source}</td>
                    <td className="p-2.5 text-right font-bold">{fmtCount(u.totalLeads)}</td>
                    <td className="p-2.5 text-right text-slate-500">{u.sharePercent ?? 0}%</td>
                    <td className="p-2.5 text-right text-emerald-600 font-semibold">{fmtCount(u.wonLeads)}</td>
                    <td className="p-2.5 text-right text-rose-500">{fmtCount(u.lostLeads)}</td>
                    <td className="p-2.5 text-right font-semibold">{u.winRate}%</td>
                    <td className="p-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                      {fmtMoney(u.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Tags Breakdown */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Tag size={18} />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {t('marketing_tags_title')}
          </h3>
        </div>

        {tagsArr.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
            <Inbox size={28} className="opacity-60" />
            <span>{t('marketing_no_tags')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="p-2.5 text-left rounded-l-lg">{t('marketing_col_tag')}</th>
                  <th className="p-2.5 text-right">{t('marketing_col_leads')}</th>
                  <th className="p-2.5 text-right">{t('marketing_col_sales')}</th>
                  <th className="p-2.5 text-right">{t('col_conversion_pct')}</th>
                  <th className="p-2.5 text-right rounded-r-lg">{t('col_revenue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {tagsArr.map((tag: any) => (
                  <tr key={tag.tagId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-2.5 font-semibold">#{tag.tagName}</td>
                    <td className="p-2.5 text-right">{fmtCount(tag.totalLeads)}</td>
                    <td className="p-2.5 text-right text-emerald-600 font-semibold">{fmtCount(tag.wonLeads)}</td>
                    <td className="p-2.5 text-right">{tag.winRate}%</td>
                    <td className="p-2.5 text-right font-bold">{fmtMoney(tag.revenue)}</td>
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
