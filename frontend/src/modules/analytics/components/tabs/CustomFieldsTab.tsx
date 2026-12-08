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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <SlidersHorizontal size={18} />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t('cf_title')}
            </h3>
          </div>
          <span className="text-xs px-3 py-1 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold border border-indigo-500/20 whitespace-nowrap">
            {t('cf_fields_count', { count: listGroups.length })}
          </span>
        </div>

        {listGroups.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            {listGroups.map((g: any) => (
              <button
                key={g.fieldName}
                type="button"
                onClick={() => setSelectedFieldName(g.fieldName)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                  activeGroup?.fieldName === g.fieldName
                    ? 'bg-indigo-600 text-white shadow-xs font-semibold'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {g.fieldName} <span className="opacity-75">({fmtCount(g.totalFilled)})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Selected field table */}
      {activeGroup ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <List size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold">
                {activeGroup.fieldName}
              </span>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {t('cf_options_count')}{' '}
              <strong className="text-slate-800 dark:text-slate-200">{activeGroup.optionsCount}</strong>
            </span>
          </div>

          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 sticky top-0 z-10">
                <tr>
                  <th className="p-3 text-left">{t('cf_col_option')}</th>
                  <th className="p-3 text-right">{t('cf_col_deals')}</th>
                  <th className="p-3 text-right">{t('cf_col_sales')}</th>
                  <th className="p-3 text-right">{t('col_lost')}</th>
                  <th className="p-3 text-right">{t('col_conversion_pct')}</th>
                  <th className="p-3 text-right">{t('col_revenue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(activeGroup.options || []).map((opt: any, idx: number) => (
                  <tr key={`${activeGroup.fieldName}-${opt.fieldValue}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-3 font-semibold text-slate-900 dark:text-white">{opt.fieldValue}</td>
                    <td className="p-3 text-right font-bold">{fmtCount(opt.totalLeads)}</td>
                    <td className="p-3 text-right text-emerald-600 dark:text-emerald-400 font-semibold">
                      {fmtCount(opt.wonLeads)}
                    </td>
                    <td className="p-3 text-right text-rose-500">{fmtCount(opt.lostLeads)}</td>
                    <td className="p-3 text-right">
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          opt.winRate >= 20
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : opt.winRate >= 10
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {opt.winRate}%
                      </span>
                    </td>
                    <td className="p-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
                      {fmtMoney(opt.revenue ?? opt.wonValue ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
          <Inbox size={28} className="opacity-60" />
          <span>{t('cf_empty')}</span>
        </div>
      )}
    </div>
  );
}
