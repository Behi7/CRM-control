import React, { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { ManagerTimeseriesPoint, fmtMoney } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';

interface ManagerDynamicsChartProps {
  timeseries: ManagerTimeseriesPoint[];
}

export default function ManagerDynamicsChart({ timeseries }: ManagerDynamicsChartProps) {
  const { lang } = useLanguage();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const activePoint =
    hoveredIdx !== null && timeseries[hoveredIdx]
      ? timeseries[hoveredIdx]
      : timeseries[timeseries.length - 1] || null;

  if (!timeseries || timeseries.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs">
        <div className="flex items-center gap-2 mb-3">
          <BarChart3 size={18} className="text-blue-600 dark:text-blue-400" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {lang === 'uz' ? 'Davrlar bo‘yicha dinamika' : 'Динамика по периодам'}
          </h3>
        </div>
        <div className="py-10 text-center text-xs text-slate-400">
          {lang === 'uz'
            ? 'Tanlangan davr uchun dinamika ma’lumotlari topilmadi'
            : 'За выбранный период нет данных для графика динамики'}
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
  const chartH = 220;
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
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <BarChart3 size={17} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'uz' ? 'Davrlar bo‘yicha dinamika' : 'Динамика по периодам'}
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 mt-0.5">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                {lang === 'uz' ? 'Tushum' : 'Выручка'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block" />
                {lang === 'uz' ? 'Bitimlar (yutilgan / jami)' : 'Сделки (успешные / всего)'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-indigo-500 inline-block" />
                {lang === 'uz' ? 'Qo‘ng‘iroqlar' : 'Звонки'}
              </span>
            </div>
          </div>
        </div>

        {activePoint && (
          <div className="flex flex-wrap items-center gap-3 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-100">
              {activePoint.period}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
              {lang === 'uz' ? 'Tushum:' : 'Выручка:'} {fmtMoney(activePoint.revenue)}
            </span>
            <span className="text-blue-600 dark:text-blue-400 font-semibold">
              {lang === 'uz' ? 'Bitimlar:' : 'Сделки:'} {activePoint.wonLeads}/{activePoint.totalLeads}
            </span>
            <span className="text-rose-500 font-semibold">
              {lang === 'uz' ? 'Rad:' : 'Отк.:'} {activePoint.lostLeads}
            </span>
            <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
              {lang === 'uz' ? 'Qo‘ng‘iroq:' : 'Звонки:'} {activePoint.callsCount}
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

                {/* Revenue bar */}
                <rect
                  x={cx - barW - 2}
                  y={padT + plotH - revH}
                  width={barW}
                  height={revH}
                  rx={4}
                  className="fill-emerald-500/85 hover:fill-emerald-500 transition-all"
                />

                {/* Total deals bar */}
                <rect
                  x={cx + 2}
                  y={padT + plotH - dealsH}
                  width={barW}
                  height={dealsH}
                  rx={4}
                  className="fill-blue-200 dark:fill-blue-900/70"
                />

                {/* Won deals overlay inside deals bar */}
                <rect
                  x={cx + 2}
                  y={padT + plotH - wonH}
                  width={barW}
                  height={wonH}
                  rx={4}
                  className="fill-blue-600 dark:fill-blue-400"
                />

                {/* Period label */}
                {idx % labelStep === 0 && (
                  <text
                    x={cx}
                    y={chartH - 10}
                    textAnchor="middle"
                    className={`text-[11px] font-medium ${
                      isActive
                        ? 'fill-slate-900 dark:fill-white font-bold'
                        : 'fill-slate-400 dark:fill-slate-500'
                    }`}
                  >
                    {p.period}
                  </text>
                )}
              </g>
            );
          })}

          {/* Calls line */}
          {timeseries.length > 1 && (
            <path
              d={callsPath}
              fill="none"
              className="stroke-indigo-500 dark:stroke-indigo-400 pointer-events-none"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Calls dots */}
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
