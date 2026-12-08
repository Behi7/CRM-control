import { useState, useEffect } from 'react';
import { SlidersHorizontal, List, Inbox } from 'lucide-react';
import { fmtCount, fmtMoney } from '../../types';
import { useLanguage } from '../../../../i18n/LanguageContext';

interface CustomFieldsTabProps {
  customFieldsLists: any[];
}

export default function CustomFieldsTab({ customFieldsLists = [] }: CustomFieldsTabProps) {
  const { t } = useLanguage();
  const listGroups: any[] = customFieldsLists || [];
  const [selectedFieldName, setSelectedFieldName] = useState<string>(
    () => listGroups[0]?.fieldName || '',
  );

  useEffect(() => {
    if (listGroups.length === 0) {
      if (selectedFieldName !== '') setSelectedFieldName('');
      return;
    }
    const exists = listGroups.some((g: any) => g.fieldName === selectedFieldName);
    if (!exists) {
      setSelectedFieldName(listGroups[0].fieldName);
    }
  }, [listGroups, selectedFieldName]);

  const activeGroup = listGroups.find((g: any) => g.fieldName === selectedFieldName) || listGroups[0];

  return (
    <div className="space-y-5">
      {/* Field selector header */}
      <div className="ui-card p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={16} className="text-slate-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t('cf_title')}
            </h3>
          </div>
          <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium tabular-nums whitespace-nowrap">
            {t('cf_fields_count', { count: fmtCount(listGroups.length) })}
          </span>
        </div>

        {listGroups.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-3 border-t border-slate-100 dark:border-slate-800/80">
            {listGroups.map((g: any) => {
              const active = activeGroup?.fieldName === g.fieldName;
              return (
                <button
                  key={g.fieldName}
                  type="button"
                  onClick={() => setSelectedFieldName(g.fieldName)}
                  className={`h-8 px-3 rounded-lg text-[13px] font-medium border transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-300 dark:border-slate-700/80'
                  }`}
                >
                  {g.fieldName} <span className="opacity-75">({fmtCount(g.totalFilled)})</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected field table */}
      {activeGroup ? (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <List size={16} className="text-slate-400 shrink-0" />
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                {activeGroup.fieldName}
              </h4>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {t('cf_options_count')}{' '}
              <strong className="font-medium text-slate-800 dark:text-slate-200">{fmtCount(activeGroup.optionsCount)}</strong>
            </span>
          </div>

          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 text-left">{t('cf_col_option')}</th>
                  <th className="px-4 py-3 text-right">{t('cf_col_deals')}</th>
                  <th className="px-4 py-3 text-right">{t('cf_col_sales')}</th>
                  <th className="px-4 py-3 text-right">{t('col_lost')}</th>
                  <th className="px-4 py-3 text-right">{t('col_conversion_pct')}</th>
                  <th className="px-4 py-3 text-right">{t('col_revenue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
                {(activeGroup.options || []).map((opt: any, idx: number) => (
                  <tr key={`${activeGroup.fieldName}-${opt.fieldValue}-${idx}`} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{opt.fieldValue}</td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-800 dark:text-slate-200">{fmtCount(opt.totalLeads)}</td>
                    <td className="px-4 py-3 text-right text-emerald-600 dark:text-emerald-400 font-medium">
                      {fmtCount(opt.wonLeads)}
                    </td>
                    <td className="px-4 py-3 text-right text-rose-500">{fmtCount(opt.lostLeads)}</td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-xs font-medium ${
                          opt.winRate >= 20
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : opt.winRate >= 10
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {opt.winRate}%
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {fmtMoney(opt.revenue ?? opt.wonValue ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="ui-card p-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-[13px]">
          <Inbox size={26} className="opacity-60" />
          <span>{t('cf_empty')}</span>
        </div>
      )}
    </div>
  );
}
