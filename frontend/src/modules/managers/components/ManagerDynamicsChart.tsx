import { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { ManagerTimeseriesPoint, fmtMoney } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';

interface ManagerDynamicsChartProps {
  timeseries: ManagerTimeseriesPoint[];
}

export default function ManagerDynamicsChart({ timeseries }: ManagerDynamicsChartProps) {
  const { t } = useLanguage();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const activePoint =
    hoveredIdx !== null && timeseries[hoveredIdx]
      ? timeseries[hoveredIdx]
      : timeseries[timeseries.length - 1] || null;

  if (!timeseries || timeseries.length === 0) {
    return (
      <div className="ui-card p-6">
        <div className="flex items-center gap-2 mb-3">
          <BarChart3 size={16} className="text-slate-500 dark:text-slate-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t('mgr_dyn_title')}
          </h3>
        </div>
        <div className="py-10 text-center text-[13px] text-slate-400">
          {t('mgr_dyn_no_data')}
        </div>
      </div>
    );
  }

  const maxRevenue = Math.max(...timeseries.map((p) => p.revenue || 0), 1);
  const maxVolume = Math.max(
    ...timeseries.map((p) => Math.max(p.totalLeads || 0, p.callsCount || 0)),
    1
  );

  const chartW = Math.max(720, timeseries.length * 56);
  const chartH = 224;
  const padL = 16;
  const padR = 16;
  const padT = 20;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const slotW = plotW / timeseries.length;
  const barW = Math.min(20, Math.max(8, slotW * 0.28));

  const callsPoints = timeseries.map((p, i) => {
    const x = padL + i * slotW + slotW / 2;
    const y = padT + plotH - ((p.callsCount || 0) / maxVolume) * plotH;
    return { x, y };
  });
  const callsPath = callsPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const labelStep = timeseries.length > 16 ? Math.ceil(timeseries.length / 12) : 1;

  return (
    <div className="ui-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <BarChart3 size={16} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t('mgr_dyn_title')}
            </h3>
            <div className="flex flex-wrap items-center gap-3.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                {t('mgr_col_revenue')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block" />
                {t('mgr_dyn_deals_legend')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-indigo-500 inline-block" />
                {t('mgr_col_calls')}
              </span>
            </div>
          </div>
        </div>

        {activePoint && (
          <div className="flex flex-wrap items-center gap-3.5 px-3.5 py-2 rounded-lg bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 text-xs tabular-nums">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              {activePoint.period}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              {t('mgr_col_revenue')}: {fmtMoney(activePoint.revenue)}
            </span>
            <span className="text-blue-600 dark:text-blue-400 font-medium">
              {t('mgr_col_deals')}: {activePoint.wonLeads}/{activePoint.totalLeads}
            </span>
            <span className="text-rose-500 font-medium">
              {t('col_lost')}: {activePoint.lostLeads}
            </span>
            <span className="text-indigo-600 dark:text-indigo-400 font-medium">
              {t('mgr_col_calls')}: {activePoint.callsCount}
            </span>
          </div>
        )}
      </div>

      <div className="overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="w-full min-w-[640px] h-56 select-none"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
            const y = padT + plotH * (1 - ratio);
            return (
              <line
                key={idx}
                x1={padL}
                y1={y}
                x2={chartW - padR}
                y2={y}
                className="stroke-slate-200/80 dark:stroke-slate-800"
                strokeDasharray={ratio === 0 ? undefined : '4 4'}
              />
            );
          })}

          {/* Bars per period */}
          {timeseries.map((p, idx) => {
            const cx = padL + idx * slotW + slotW / 2;
            const revH = Math.max(p.revenue > 0 ? 4 : 0, ((p.revenue || 0) / maxRevenue) * plotH);
            const dealsH = Math.max(
              p.totalLeads > 0 ? 4 : 0,
              ((p.totalLeads || 0) / maxVolume) * plotH
            );
            const wonH = Math.max(
              p.wonLeads > 0 ? 3 : 0,
              ((p.wonLeads || 0) / maxVolume) * plotH
            );
            const isActive = hoveredIdx === idx;

            return (
              <g
                key={`${p.period}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                className="cursor-pointer"
              >
                <rect
                  x={padL + idx * slotW}
                  y={padT}
                  width={slotW}
                  height={plotH}
                  className={isActive ? 'fill-slate-100/70 dark:fill-slate-800/50' : 'fill-transparent'}
                  rx={6}
                />

                <rect
                  x={cx - barW - 2}
                  y={padT + plotH - revH}
                  width={barW}
                  height={revH}
                  rx={4}
                  className="fill-emerald-500/85 hover:fill-emerald-500 transition-all"
                />

                <rect
                  x={cx + 2}
                  y={padT + plotH - dealsH}
                  width={barW}
                  height={dealsH}
                  rx={4}
                  className="fill-blue-200 dark:fill-blue-900/70"
                />

                <rect
                  x={cx + 2}
                  y={padT + plotH - wonH}
                  width={barW}
                  height={wonH}
                  rx={4}
                  className="fill-blue-600 dark:fill-blue-400"
                />

                {idx % labelStep === 0 && (
                  <text
                    x={cx}
                    y={chartH - 10}
                    textAnchor="middle"
                    className={`text-xs font-medium tabular-nums ${
                      isActive
                        ? 'fill-slate-900 dark:fill-white font-semibold'
                        : 'fill-slate-400 dark:fill-slate-500'
                    }`}
                  >
                    {p.period}
                  </text>
                )}
              </g>
            );
          })}

          {timeseries.length > 1 && (
            <path
              d={callsPath}
              fill="none"
              className="stroke-indigo-500 dark:stroke-indigo-400 pointer-events-none"
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {callsPoints.map((pt, idx) => (
            <circle
              key={`dot-${idx}`}
              cx={pt.x}
              cy={pt.y}
              r={hoveredIdx === idx ? 5 : 3.5}
              className="fill-indigo-600 dark:fill-indigo-400 stroke-white dark:stroke-slate-900 pointer-events-none"
              strokeWidth={1.5}
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
