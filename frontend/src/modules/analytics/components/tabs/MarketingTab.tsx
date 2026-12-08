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
      <div className="ui-card overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe size={16} className="text-slate-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t('marketing_sources_title')}
            </h3>
          </div>
          <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium tabular-nums shrink-0">
            {t('marketing_sources_count', { count: fmtCount(sourcesArr.length) })}
          </span>
        </div>

        {sourcesArr.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-[13px]">
            <Inbox size={26} className="opacity-60" />
            <span>{t('marketing_no_sources')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left">{t('marketing_col_source')}</th>
                  <th className="px-4 py-3 text-right">{t('marketing_col_leads')}</th>
                  <th className="px-4 py-3 text-right">{t('marketing_col_share')}</th>
                  <th className="px-4 py-3 text-right">{t('marketing_col_sales')}</th>
                  <th className="px-4 py-3 text-right">{t('col_lost')}</th>
                  <th className="px-4 py-3 text-right">{t('col_conversion_pct')}</th>
                  <th className="px-4 py-3 text-right">{t('col_revenue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
                {sourcesArr.map((u: any) => (
                  <tr key={u.source} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{u.source}</td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-800 dark:text-slate-200">{fmtCount(u.totalLeads)}</td>
                    <td className="px-4 py-3 text-right text-slate-500">{u.sharePercent ?? 0}%</td>
                    <td className="px-4 py-3 text-right text-emerald-600 dark:text-emerald-400 font-medium">{fmtCount(u.wonLeads)}</td>
                    <td className="px-4 py-3 text-right text-rose-500">{fmtCount(u.lostLeads)}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-700 dark:text-slate-300">{u.winRate}%</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">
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
      <div className="ui-card overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Tag size={16} className="text-slate-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t('marketing_tags_title')}
            </h3>
          </div>
          <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium tabular-nums shrink-0">
            {fmtCount(tagsArr.length)}
          </span>
        </div>

        {tagsArr.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-[13px]">
            <Inbox size={26} className="opacity-60" />
            <span>{t('marketing_no_tags')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 text-left">{t('marketing_col_tag')}</th>
                  <th className="px-4 py-3 text-right">{t('marketing_col_leads')}</th>
                  <th className="px-4 py-3 text-right">{t('marketing_col_sales')}</th>
                  <th className="px-4 py-3 text-right">{t('col_conversion_pct')}</th>
                  <th className="px-4 py-3 text-right">{t('col_revenue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
                {tagsArr.map((tag: any) => (
                  <tr key={tag.tagId} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">#{tag.tagName}</td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">{fmtCount(tag.totalLeads)}</td>
                    <td className="px-4 py-3 text-right text-emerald-600 dark:text-emerald-400 font-medium">{fmtCount(tag.wonLeads)}</td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">{tag.winRate}%</td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">{fmtMoney(tag.revenue)}</td>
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
