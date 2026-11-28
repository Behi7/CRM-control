import React, { useEffect, useMemo, useState } from 'react';
import { X, Hexagon, Users, CheckCircle2, AlertCircle, Download } from 'lucide-react';
import { QcManagerStat, QcRuleCompliance } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';

interface ManagerRulesRadarModalProps {
  managers: QcManagerStat[];
  initialManagerIndex: number;
  onClose: () => void;
  onExportManager?: (managerIndex: number) => void;
}

function wrapRuleLabel(title: string, maxChars = 20): string[] {
  const clean = title.trim();
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if ((current + ' ' + word).length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === 2) break;
    }
  }

  if (lines.length < 2 && current) {
    lines.push(current);
  }

  if (lines.length === 2) {
    const joinedLen = lines.join(' ').length;
    if (clean.length > joinedLen + 1) {
      lines[1] = lines[1].slice(0, Math.max(3, maxChars - 1)).trimEnd() + '…';
    }
  } else if (lines[0].length > maxChars) {
    lines[0] = lines[0].slice(0, maxChars - 1) + '…';
  }

  return lines;
}

function getTierPalette(score: number) {
  if (score >= 75) {
    return {
      stroke: '#10b981',
      fill: 'rgba(16, 185, 129, 0.24)',
      dot: '#059669',
      badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
      bar: 'bg-emerald-500',
    };
  }
  if (score >= 50) {
    return {
      stroke: '#f59e0b',
      fill: 'rgba(245, 158, 11, 0.24)',
      dot: '#d97706',
      badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
      bar: 'bg-amber-500',
    };
  }
  if (score > 0) {
    return {
      stroke: '#f43f5e',
      fill: 'rgba(244, 63, 94, 0.22)',
      dot: '#e11d48',
      badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
      bar: 'bg-rose-500',
    };
  }
  return {
    stroke: '#6366f1',
    fill: 'rgba(99, 102, 241, 0.22)',
    dot: '#4f46e5',
    badge: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700',
    bar: 'bg-indigo-500',
  };
}

export default function ManagerRulesRadarModal({
  managers,
  initialManagerIndex,
  onClose,
  onExportManager,
}: ManagerRulesRadarModalProps) {
  const { lang } = useLanguage();
  const safeInitial = initialManagerIndex >= 0 && initialManagerIndex < managers.length ? initialManagerIndex : 0;
  const [activeIndex, setActiveIndex] = useState<number>(safeInitial);
  const [hoveredRuleIdx, setHoveredRuleIdx] = useState<number | null>(null);
  const [showTeamAvg, setShowTeamAvg] = useState<boolean>(managers.length > 1);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const manager = managers[activeIndex] || managers[0];
  const rules: QcRuleCompliance[] = manager?.rulesCompliance || [];
  const palette = getTierPalette(manager?.avgScore ?? 0);

  // Team average per rule for optional comparison polygon
  const teamAverageMap = useMemo(() => {
    const acc = new Map<string, { passed: number; total: number }>();
    for (const m of managers) {
      for (const r of m.rulesCompliance || []) {
        const key = r.ruleId ? `id:${r.ruleId}` : `title:${r.ruleTitle.toLowerCase()}`;
        const prev = acc.get(key) || { passed: 0, total: 0 };
        prev.passed += r.passedCount;
        prev.total += r.totalCount;
        acc.set(key, prev);
      }
    }
    return acc;
  }, [managers]);

  const teamAvgPercents = useMemo(() => {
    return rules.map((r) => {
      const key = r.ruleId ? `id:${r.ruleId}` : `title:${r.ruleTitle.toLowerCase()}`;
      const agg = teamAverageMap.get(key);
      if (!agg || agg.total === 0) return 0;
      return Math.round((agg.passed / agg.total) * 1000) / 10;
    });
  }, [rules, teamAverageMap]);

  if (!manager) return null;

  // Radar SVG geometry
  const width = 580;
  const height = 430;
  const cx = width / 2;
  const cy = height / 2;
  const radius = 132;
  const levels = [25, 50, 75, 100];
  const count = rules.length;

  const getPoint = (idx: number, pct: number, rScale = radius) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * idx) / count;
    const dist = (Math.max(0, Math.min(100, pct)) / 100) * rScale;
    return {
      x: cx + dist * Math.cos(angle),
      y: cy + dist * Math.sin(angle),
      angle,
    };
  };

  const managerPoints =
    count >= 3
      ? rules.map((r, i) => getPoint(i, r.compliancePercent))
      : [];

  const teamPoints =
    count >= 3 && showTeamAvg
      ? teamAvgPercents.map((pct, i) => getPoint(i, pct))
      : [];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-5xl w-full border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-800/30">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs">
              <Hexagon size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 truncate">
                  {manager.managerName}
                </h3>
                <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border ${palette.badge}`}>
                  {lang === 'uz' ? 'Ball' : 'Балл'} {manager.avgScore > 0 ? manager.avgScore : '—'} / 100
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {lang === 'uz'
                  ? `Qoidalar bajarilishi profili • ${manager.analyzedCalls} ta tahlil qilingan qo‘ng‘iroq`
                  : `Профиль соблюдения правил • ${manager.analyzedCalls} проанализированных звонков`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onExportManager && (
              <button
                type="button"
                onClick={() => onExportManager(activeIndex)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800/60 bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-300 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Download size={13} />
                {lang === 'uz' ? 'Eksport' : 'Экспорт'}
              </button>
            )}
            {managers.length > 1 && count >= 3 && (
              <button
                type="button"
                onClick={() => setShowTeamAvg((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                  showTeamAvg
                    ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Users size={13} />
                {lang === 'uz' ? 'Jamoa o‘rtachasi' : 'Среднее по команде'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              aria-label="Close"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Manager Switcher Bar */}
        {managers.length > 1 && (
          <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center gap-1.5 overflow-x-auto bg-white dark:bg-slate-900">
            {managers.map((m, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={`${m.managerId ?? 'none'}-${m.managerName}-${idx}`}
                  type="button"
                  onClick={() => {
                    setActiveIndex(idx);
                    setHoveredRuleIdx(null);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{m.managerName}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                      isActive ? 'bg-white/20 text-white' : 'bg-white/70 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {m.avgScore > 0 ? m.avgScore : '—'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1">
          {count === 0 ? (
            <div className="py-16 text-center space-y-2 text-slate-400">
              <AlertCircle size={32} className="mx-auto opacity-70" />
              <div className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                {lang === 'uz'
                  ? 'Ushbu menejerda qoidalar bo‘yicha ma’lumot yo‘q'
                  : 'Нет данных по выполнению правил у этого менеджера'}
              </div>
              <p className="text-xs max-w-md mx-auto">
                {lang === 'uz'
                  ? 'Tanlangan filtrlar bo‘yicha tahlil qilingan qo‘ng‘iroqlar topilmadi.'
                  : 'Для построения многоугольника нужен хотя бы один завершённый ИИ-анализ звонка по выбранным фильтрам.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              {/* Left: FIFA-style Radar Polygon */}
              <div className="lg:col-span-7 flex flex-col items-center justify-center bg-slate-50/70 dark:bg-slate-800/30 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3">
                {count >= 3 ? (
                  <>
                    <svg
                      viewBox={`0 0 ${width} ${height}`}
                      className="w-full max-w-[580px] h-auto select-none overflow-visible"
                    >
                      {/* Concentric grid polygons */}
                      {levels.map((lvl) => {
                        const pts = rules
                          .map((_, i) => {
                            const p = getPoint(i, lvl);
                            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                          })
                          .join(' ');
                        return (
                          <g key={lvl}>
                            <polygon
                              points={pts}
                              fill={lvl === 100 ? 'rgba(148, 163, 184, 0.05)' : 'none'}
                              stroke="currentColor"
                              className="text-slate-200 dark:text-slate-700"
                              strokeWidth={lvl === 100 ? 1.5 : 1}
                              strokeDasharray={lvl === 100 ? undefined : '3 3'}
                            />
                            <text
                              x={cx + 4}
                              y={cy - (radius * lvl) / 100 - 3}
                              className="fill-slate-400 dark:fill-slate-500 text-[10px] font-medium"
                            >
                              {lvl}%
                            </text>
                          </g>
                        );
                      })}

                      {/* Radial axis lines */}
                      {rules.map((r, i) => {
                        const outer = getPoint(i, 100);
                        const isHovered = hoveredRuleIdx === i;
                        return (
                          <line
                            key={`axis-${r.ruleId ?? i}`}
                            x1={cx}
                            y1={cy}
                            x2={outer.x}
                            y2={outer.y}
                            stroke="currentColor"
                            className={
                              isHovered
                                ? 'text-indigo-400 dark:text-indigo-500'
                                : 'text-slate-200 dark:text-slate-700'
                            }
                            strokeWidth={isHovered ? 1.8 : 1}
                          />
                        );
                      })}

                      {/* Team average polygon (optional comparison) */}
                      {teamPoints.length >= 3 && (
                        <polygon
                          points={teamPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                          fill="rgba(100, 116, 139, 0.10)"
                          stroke="#64748b"
                          strokeWidth={1.75}
                          strokeDasharray="5 4"
                        />
                      )}

                      {/* Manager compliance polygon */}
                      <polygon
                        points={managerPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                        fill={palette.fill}
                        stroke={palette.stroke}
                        strokeWidth={2.5}
                        strokeLinejoin="round"
                      />

                      {/* Vertex dots & labels */}
                      {rules.map((r, i) => {
                        const pt = managerPoints[i];
                        const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
                        const cos = Math.cos(angle);
                        const sin = Math.sin(angle);
                        const labelRadius = radius + 22;
                        const lx = cx + labelRadius * cos;
                        const ly = cy + labelRadius * sin + (sin < -0.65 ? -8 : sin > 0.65 ? 8 : 0);

                        const textAnchor: 'start' | 'middle' | 'end' =
                          Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';

                        const wrapped = wrapRuleLabel(r.ruleTitle, 21);
                        const isHovered = hoveredRuleIdx === i;
                        const pctColor =
                          r.compliancePercent >= 75
                            ? 'fill-emerald-600 dark:fill-emerald-400'
                            : r.compliancePercent >= 50
                            ? 'fill-amber-600 dark:fill-amber-400'
                            : 'fill-rose-600 dark:fill-rose-400';

                        return (
                          <g
                            key={`vertex-${r.ruleId ?? i}-${r.ruleTitle}`}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredRuleIdx(i)}
                            onMouseLeave={() => setHoveredRuleIdx(null)}
                          >
                            <title>{`${r.ruleTitle}: ${r.compliancePercent}% (${r.passedCount}/${r.totalCount})`}</title>

                            {/* Interactive hit target */}
                            <circle cx={pt.x} cy={pt.y} r={12} fill="transparent" />

                            {/* Visible dot */}
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={isHovered ? 6.5 : 4.5}
                              fill={palette.dot}
                              stroke="#ffffff"
                              strokeWidth={2}
                            />

                            {/* Rule title & % label around vertex */}
                            <text
                              x={lx}
                              y={ly}
                              textAnchor={textAnchor}
                              className={`text-[11px] font-semibold transition-colors ${
                                isHovered
                                  ? 'fill-indigo-600 dark:fill-indigo-400'
                                  : 'fill-slate-700 dark:fill-slate-200'
                              }`}
                            >
                              {wrapped.map((line, lineIdx) => (
                                <tspan
                                  key={lineIdx}
                                  x={lx}
                                  dy={lineIdx === 0 ? 0 : 13}
                                >
                                  {line}
                                </tspan>
                              ))}
                              <tspan
                                x={lx}
                                dy={14}
                                className={`text-[11px] font-extrabold ${pctColor}`}
                              >
                                {r.compliancePercent}%
                              </tspan>
                            </text>
                          </g>
                        );
                      })}
                    </svg>

                    {/* Legend */}
                    <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 mt-1 pb-1">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="w-3 h-3 rounded-xs border-2 inline-block"
                          style={{ backgroundColor: palette.fill, borderColor: palette.stroke }}
                        />
                        {manager.managerName}
                      </span>
                      {showTeamAvg && managers.length > 1 && (
                        <span className="flex items-center gap-1.5">
                          <span className="w-4 border-t-2 border-dashed border-slate-500 inline-block" />
                          {lang === 'uz' ? 'Jamoa o‘rtachasi' : 'Среднее по команде'}
                        </span>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="py-10 px-4 text-center space-y-2 text-slate-500 dark:text-slate-400">
                    <Hexagon size={36} className="mx-auto text-indigo-500 opacity-70" />
                    <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      {lang === 'uz'
                        ? 'Ko‘pburchak uchun kamida 3 ta qoida kerak'
                        : 'Для многоугольника нужно минимум 3 правила'}
                    </div>
                    <p className="text-xs max-w-xs mx-auto">
                      {lang === 'uz'
                        ? `Hozircha ${count} ta qoida bo‘yicha ma’lumot bor — o‘ng tomonda batafsil ko‘rsatkichlar keltirilgan.`
                        : `Сейчас проверено ${count} правил(а) — детальные проценты показаны в списке справа.`}
                    </p>
                  </div>
                )}
              </div>

              {/* Right: Rules Breakdown Table */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  <span>{lang === 'uz' ? 'Qoidalar bo‘yicha bajarilish' : 'Выполнение по правилам'}</span>
                  <span>{lang === 'uz' ? 'Foiz' : 'Процент'}</span>
                </div>

                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {rules.map((r, i) => {
                    const isHovered = hoveredRuleIdx === i;
                    const pct = r.compliancePercent;
                    const barColor =
                      pct >= 75
                        ? 'bg-emerald-500'
                        : pct >= 50
                        ? 'bg-amber-500'
                        : 'bg-rose-500';
                    const textColor =
                      pct >= 75
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : pct >= 50
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400';
                    const teamPct = teamAvgPercents[i];

                    return (
                      <div
                        key={`row-${r.ruleId ?? i}-${r.ruleTitle}`}
                        onMouseEnter={() => setHoveredRuleIdx(i)}
                        onMouseLeave={() => setHoveredRuleIdx(null)}
                        className={`p-3 rounded-xl border transition-all ${
                          isHovered
                            ? 'border-indigo-400 dark:border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30 shadow-xs'
                            : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/70'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <CheckCircle2
                              size={14}
                              className={`shrink-0 mt-0.5 ${
                                pct >= 75
                                  ? 'text-emerald-500'
                                  : pct >= 50
                                  ? 'text-amber-500'
                                  : 'text-rose-500'
                              }`}
                            />
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                              {r.ruleTitle}
                            </span>
                          </div>
                          <span className={`text-xs font-extrabold shrink-0 ${textColor}`}>
                            {pct}%
                          </span>
                        </div>

                        <div className="mt-2 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            style={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
                          />
                        </div>

                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            {lang === 'uz'
                              ? `Bajarildi: ${r.passedCount} / ${r.totalCount}`
                              : `Выполнено: ${r.passedCount} из ${r.totalCount} звонков`}
                          </span>
                          {showTeamAvg && managers.length > 1 && (
                            <span>
                              {lang === 'uz' ? 'Jamoa:' : 'Команда:'} {teamPct}%
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
