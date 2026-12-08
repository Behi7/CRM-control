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
} from 'lucide-react';
import MountainChart from '../charts/MountainChart';
import { fmtCount, fmtMoney } from '../../types';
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
}

export default function OverviewTab({ kpis, timeseries = [], lossesAndLtv }: OverviewTabProps) {
  const { t } = useLanguage();
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');

  if (!kpis) return null;

  const isDaily = timeseries.length > 0 && String(timeseries[0]?.period || '').length > 7;

  const viewSwitcher = (
    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
      <button
        type="button"
        onClick={() => setViewMode('chart')}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
          viewMode === 'chart'
            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <BarChart3 size={13} />
        <span>{t('analytics_view_chart')}</span>
      </button>
      <button
        type="button"
        onClick={() => setViewMode('table')}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
          viewMode === 'table'
            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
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
      {/* 8 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>{t('kpi_revenue')}</span>
            <CheckCircle2 size={18} className="text-emerald-500" />
          </div>
          <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
            {fmtMoney(kpis.totalRevenue)}
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            {t('kpi_sales_of_deals', { won: fmtCount(kpis.wonLeads), total: fmtCount(kpis.totalLeads) })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>{t('kpi_open_pipeline')}</span>
            <TrendingUp size={18} className="text-blue-500" />
          </div>
          <div className="text-2xl font-extrabold text-blue-600 dark:text-blue-400">
            {fmtMoney(kpis.openPipelineValue)}
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            {t('kpi_active_deals', { count: fmtCount(kpis.openLeads) })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>{t('kpi_lost_revenue')}</span>
            <XCircle size={18} className="text-rose-500" />
          </div>
          <div className="text-2xl font-extrabold text-rose-600 dark:text-rose-400">
            {fmtMoney(kpis.lostRevenue)}
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            {t('kpi_lost_deals', { count: fmtCount(kpis.lostLeads) })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>{t('kpi_avg_median_check')}</span>
            <DollarSign size={18} className="text-indigo-500" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {fmtMoney(kpis.avgCheck)}
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            {t('kpi_median_check')} <strong>{fmtMoney(kpis.medianCheck)}</strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>{t('kpi_win_rate')}</span>
            <Target size={18} className="text-purple-500" />
          </div>
          <div className="text-2xl font-extrabold text-purple-600 dark:text-purple-400">
            {kpis.winRateClosed}%
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            {t('kpi_from_all_leads', { rate: kpis.winRateTotal })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>{t('kpi_avg_cycle')}</span>
            <Clock size={18} className="text-amber-500" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {kpis.avgCycleDays} {t('kpi_days_short')}
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            {t('kpi_avg_loss_days')} <strong>{kpis.avgLossDays} {t('kpi_days_short')}</strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>{t('kpi_crm_discipline')}</span>
            <AlertTriangle size={18} className="text-orange-500" />
          </div>
          <div className="text-2xl font-extrabold text-orange-600 dark:text-orange-400">
            {kpis.noTaskLeads} {t('kpi_no_task')}
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            {t('kpi_overdue_task')} <strong className="text-rose-500">{kpis.overdueTasksLeads}</strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>{t('kpi_repeat_sales')}</span>
            <Repeat size={18} className="text-teal-500" />
          </div>
          <div className="text-2xl font-extrabold text-teal-600 dark:text-teal-400">
            {fmtCount(lossesAndLtv?.ltv?.repeatContacts || 0)} {t('kpi_repeat_short')}
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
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
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <CalendarRange size={18} />
              </div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {isDaily ? t('timeseries_title_days') : t('timeseries_title_months')}
              </h2>
            </div>
            {viewSwitcher}
          </div>

          {timeseries.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
              <Inbox size={28} className="opacity-60" />
              <span>{t('chart_no_data')}</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="p-3 text-left rounded-l-lg">
                      {isDaily ? t('col_period_day') : t('col_period_month')}
                    </th>
                    <th className="p-3 text-right">{t('col_new_deals')}</th>
                    <th className="p-3 text-right">{t('col_won')}</th>
                    <th className="p-3 text-right">{t('col_lost')}</th>
                    <th className="p-3 text-right">{t('col_open')}</th>
                    <th className="p-3 text-right">{t('col_conversion_pct')}</th>
                    <th className="p-3 text-right rounded-r-lg">{t('col_revenue')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {timeseries.map((row: any) => {
                    const wr = row.totalLeads > 0 ? ((row.wonLeads / row.totalLeads) * 100).toFixed(1) : '0.0';
                    return (
                      <tr key={row.period} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3 font-semibold">{row.period}</td>
                        <td className="p-3 text-right font-medium">{fmtCount(row.totalLeads)}</td>
                        <td className="p-3 text-right text-emerald-600 dark:text-emerald-400 font-semibold">
                          {fmtCount(row.wonLeads)}
                        </td>
                        <td className="p-3 text-right text-rose-500">{fmtCount(row.lostLeads)}</td>
                        <td className="p-3 text-right text-blue-500">{fmtCount(row.openLeads)}</td>
                        <td className="p-3 text-right">{wr}%</td>
                        <td className="p-3 text-right font-bold text-slate-900 dark:text-white">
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
