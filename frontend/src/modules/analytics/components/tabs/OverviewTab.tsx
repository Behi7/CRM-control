import { useState } from 'react';
import {
  CheckCircle2,
  TrendingUp,
  XCircle,
  DollarSign,
  Target,
  Clock,
  AlertTriangle,
  Repeat,
  BarChart3,
  Table2,
  CalendarRange,
  Inbox,
  ArrowRight,
} from 'lucide-react';
import MountainChart from '../charts/MountainChart';
import { AnalyticsTab, fmtCount, fmtMoney } from '../../types';
import { useLanguage } from '../../../../i18n/LanguageContext';

interface OverviewTabProps {
  kpis: {
    totalRevenue: number;
    wonLeads: number;
    totalLeads: number;
    openPipelineValue: number;
    openLeads: number;
    lostRevenue: number;
    lostLeads: number;
    avgCheck: number;
    medianCheck: number;
    winRateClosed: number;
    winRateTotal: number;
    avgCycleDays: number;
    avgLossDays: number;
    noTaskLeads: number;
    overdueTasksLeads: number;
    [key: string]: any;
  };
  timeseries: any[];
  lossesAndLtv: {
    ltv?: {
      repeatContacts?: number;
      uniqueContacts?: number;
      repeatRatePercent?: number;
      [key: string]: any;
    };
    [key: string]: any;
  };
  onOpenTab?: (tab: AnalyticsTab) => void;
}

export default function OverviewTab({
  kpis,
  timeseries = [],
  lossesAndLtv,
  onOpenTab,
}: OverviewTabProps) {
  const { t } = useLanguage();
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');

  if (!kpis) return null;

  const isDaily = timeseries.length > 0 && String(timeseries[0]?.period || '').length > 7;

  const viewSwitcher = (
    <div className="inline-flex items-center gap-0.5 bg-slate-100/80 dark:bg-slate-800/70 p-0.5 rounded-lg">
      <button
        type="button"
        onClick={() => setViewMode('chart')}
        className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
          viewMode === 'chart'
            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <BarChart3 size={13} />
        <span>{t('analytics_view_chart')}</span>
      </button>
      <button
        type="button"
        onClick={() => setViewMode('table')}
        className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
          viewMode === 'table'
            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Table2 size={13} />
        <span>{t('analytics_view_table')}</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Strip 1: Money & Potential */}
      <div className="ui-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800">
        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
            <span>{t('kpi_revenue')}</span>
          </div>
          <div className="ui-kpi-value text-emerald-600 dark:text-emerald-400 mt-3">
            {fmtMoney(kpis.totalRevenue)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('kpi_sales_of_deals', { won: fmtCount(kpis.wonLeads), total: fmtCount(kpis.totalLeads) })}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <TrendingUp size={15} className="text-blue-500 shrink-0" />
            <span>{t('kpi_open_pipeline')}</span>
          </div>
          <div className="ui-kpi-value text-blue-600 dark:text-blue-400 mt-3">
            {fmtMoney(kpis.openPipelineValue)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('kpi_active_deals', { count: fmtCount(kpis.openLeads) })} {t('unit_pcs')}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <XCircle size={15} className="text-rose-500 shrink-0" />
            <span>{t('kpi_lost_revenue')}</span>
          </div>
          <div className="ui-kpi-value text-rose-600 dark:text-rose-400 mt-3">
            {fmtMoney(kpis.lostRevenue)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('kpi_lost_deals', { count: fmtCount(kpis.lostLeads) })} {t('unit_pcs')}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <DollarSign size={15} className="text-indigo-500 shrink-0" />
            <span>{t('kpi_avg_median_check')}</span>
          </div>
          <div className="ui-kpi-value text-slate-900 dark:text-slate-50 mt-3">
            {fmtMoney(kpis.avgCheck)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('kpi_median_check')}{' '}
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {fmtMoney(kpis.medianCheck)}
            </strong>
          </div>
        </div>
      </div>

      {/* Strip 2: Conversion & Discipline */}
      <div className="ui-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800">
        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Target size={15} className="text-purple-500 shrink-0" />
            <span>{t('kpi_win_rate')}</span>
          </div>
          <div className="ui-kpi-value text-purple-600 dark:text-purple-400 mt-3">
            {kpis.winRateClosed}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('kpi_from_all_leads', { rate: kpis.winRateTotal })}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Clock size={15} className="text-amber-500 shrink-0" />
            <span>{t('kpi_avg_cycle')}</span>
          </div>
          <div className="ui-kpi-value text-slate-900 dark:text-slate-50 mt-3">
            {kpis.avgCycleDays}{' '}
            <span className="text-base font-normal text-slate-400">{t('kpi_days_short')}</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('kpi_avg_loss_days')}{' '}
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {kpis.avgLossDays} {t('kpi_days_short')}
            </strong>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenTab?.('risk_audit')}
          className="p-5 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <AlertTriangle size={15} className="text-orange-500 shrink-0" />
              <span>{t('kpi_crm_discipline')}</span>
            </span>
            {onOpenTab && (
              <ArrowRight
                size={13}
                className="text-slate-400 opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0"
              />
            )}
          </div>
          <div className="ui-kpi-value text-orange-600 dark:text-orange-400 mt-3">
            {fmtCount(kpis.noTaskLeads)}{' '}
            <span className="text-base font-normal text-slate-400">
              {t('unit_pcs')} {t('kpi_no_task')}
            </span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('kpi_overdue_task')}{' '}
            <strong className="font-medium text-rose-500">
              {fmtCount(kpis.overdueTasksLeads)} {t('unit_pcs')}
            </strong>
          </div>
        </button>

        <div className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Repeat size={15} className="text-teal-500 shrink-0" />
            <span>{t('kpi_repeat_sales')}</span>
          </div>
          <div className="ui-kpi-value text-teal-600 dark:text-teal-400 mt-3">
            {fmtCount(lossesAndLtv?.ltv?.repeatContacts || 0)}{' '}
            <span className="text-base font-normal text-slate-400">
              {t('unit_pcs')} ({lossesAndLtv?.ltv?.repeatRatePercent || 0}%)
            </span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {t('kpi_total_contacts', {
              total: fmtCount(lossesAndLtv?.ltv?.uniqueContacts || 0),
              rate: lossesAndLtv?.ltv?.repeatRatePercent || 0,
            })}
          </div>
        </div>
      </div>

      {/* Dynamics: Chart or Table view */}
      {viewMode === 'chart' ? (
        <MountainChart timeseries={timeseries} viewSwitcher={viewSwitcher} />
      ) : (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarRange size={16} className="text-slate-400 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {isDaily ? t('timeseries_title_days') : t('timeseries_title_months')}
              </h2>
            </div>
            {viewSwitcher}
          </div>

          {timeseries.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-[13px]">
              <Inbox size={26} className="opacity-60" />
              <span>{t('chart_no_data')}</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/60 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 text-left">
                      {isDaily ? t('col_period_day') : t('col_period_month')}
                    </th>
                    <th className="px-4 py-3 text-right">{t('col_new_deals')}</th>
                    <th className="px-4 py-3 text-right">{t('col_won')}</th>
                    <th className="px-4 py-3 text-right">{t('col_lost')}</th>
                    <th className="px-4 py-3 text-right">{t('col_open')}</th>
                    <th className="px-4 py-3 text-right">{t('col_conversion_pct')}</th>
                    <th className="px-4 py-3 text-right">{t('col_revenue')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px] tabular-nums">
                  {timeseries.map((row: any) => {
                    const wr = row.totalLeads > 0 ? ((row.wonLeads / row.totalLeads) * 100).toFixed(1) : '0.0';
                    return (
                      <tr key={row.period} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{row.period}</td>
                        <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">{fmtCount(row.totalLeads)}</td>
                        <td className="px-4 py-3 text-right text-emerald-600 dark:text-emerald-400 font-medium">
                          {fmtCount(row.wonLeads)}
                        </td>
                        <td className="px-4 py-3 text-right text-rose-500">{fmtCount(row.lostLeads)}</td>
                        <td className="px-4 py-3 text-right text-blue-600 dark:text-blue-400">{fmtCount(row.openLeads)}</td>
                        <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-300">{wr}%</td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">
                          {fmtMoney(row.revenue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
