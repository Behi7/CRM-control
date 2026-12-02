import React, { useState } from 'react';
import { Headphones, Clock, AlertTriangle, CheckCircle2, User, Hexagon, Download, FileText, Image as ImageIcon, Info, ChevronUp } from 'lucide-react';
import { QcManagerStat } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import ManagerRulesRadarModal from './ManagerRulesRadarModal';
import ExportQcModal from './ExportQcModal';
import QcManagerExpandedInfo from './QcManagerExpandedInfo';

interface QcManagerCardsProps {
  managers?: QcManagerStat[];
  selectedManagerId?: number | null;
  onSelectManager: (id: number | null) => void;
  isLoading?: boolean;
  accountName?: string;
  periodLabel?: string;
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0 мин';
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours > 0) {
    return `${hours} ч ${mins} мин`;
  }
  return `${mins} мин`;
}

function formatAvgCall(seconds: number): string {
  if (!seconds || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function QcManagerCards({
  managers = [],
  selectedManagerId,
  onSelectManager,
  isLoading = false,
  accountName,
  periodLabel,
}: QcManagerCardsProps) {
  const { lang } = useLanguage();
  const [radarManagerIndex, setRadarManagerIndex] = useState<number | null>(null);
  const [exportInitialIndices, setExportInitialIndices] = useState<number[] | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 mb-6">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-44 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (managers.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-slate-400 text-xs mb-6">
        {lang === 'uz'
          ? 'Menejerlar bo‘yicha qo‘ng‘iroqlar statistikasi topilmadi'
          : 'По выбранным фильтрам нет статистики звонков по менеджерам'}
      </div>
    );
  }

  const selectedIdx =
    selectedManagerId != null
      ? managers.findIndex((m) => m.managerId === selectedManagerId)
      : -1;

  return (
    <div className="mb-6">
      {/* Section Header with quick Radar & Export buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
          {lang === 'uz' ? 'Menejerlar reytingi' : 'Показатели менеджеров'}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRadarManagerIndex(selectedIdx >= 0 ? selectedIdx : 0)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 dark:text-indigo-300 dark:border-indigo-800/60 transition-colors cursor-pointer"
          >
            <Hexagon size={14} />
            {lang === 'uz' ? 'Qoidalar ko‘pburchagi' : 'Радар правил'}
          </button>
          <button
            type="button"
            onClick={() =>
              setExportInitialIndices(
                selectedIdx >= 0 ? [selectedIdx] : managers.map((_, i) => i)
              )
            }
            title={lang === 'uz' ? 'Hisobotni eksport qilish' : 'Экспорт отчёта'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-300 dark:border-blue-800/60 transition-colors cursor-pointer"
          >
            <Download size={14} />
            <span>{lang === 'uz' ? 'Eksport' : 'Экспорт'}</span>
            <ImageIcon size={12} className="opacity-70" />
            <FileText size={12} className="opacity-70" />
          </button>
        </div>
      </div>

      {/* Grid of Manager Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {managers.map((m, idx) => {
          const isSelected = selectedManagerId === m.managerId;
          const cardKey = `${m.managerId ?? 'none'}-${m.managerName}-${idx}`;
          const isExpanded = expandedKey === cardKey;
          const score = m.avgScore;
          const scoreColor =
            score >= 75
              ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/60'
              : score >= 50
              ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/60'
              : score > 0
              ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/60'
              : 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';

          return (
            <div
              key={cardKey}
              onClick={() => onSelectManager(isSelected ? null : (m.managerId ?? null))}
              className={`p-4 rounded-2xl border transition-all cursor-pointer bg-white dark:bg-slate-900 flex flex-col justify-between gap-3 shadow-xs hover:shadow-md ${
                isExpanded ? 'sm:col-span-2 lg:col-span-3 xl:col-span-4' : ''
              } ${
                isSelected
                  ? 'border-blue-500 ring-2 ring-blue-500/30 bg-blue-50/20 dark:bg-blue-950/20'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {/* Header: Name, Avatar & QC Score */}
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                    {m.managerName
                      ? m.managerName
                          .split(' ')
                          .map((n) => n[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase()
                      : <User size={16} />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 truncate" title={m.managerName}>
                      {m.managerName}
                    </h3>
                    <span className="text-[10px] text-slate-400 block">
                      {lang === 'uz' ? 'Qo‘ng‘iroqlar nazorati' : 'Контроль качества'}
                    </span>
                  </div>
                </div>

                <div className={`px-2.5 py-1 rounded-xl font-bold text-xs border shrink-0 flex items-baseline gap-1 ${scoreColor}`}>
                  <span>{score > 0 ? score : '—'}</span>
                  <span className="text-[10px] opacity-70">/ 100</span>
                </div>
              </div>

              {/* Metrics Grid */}
              <div className={`grid gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px] ${isExpanded ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'}`}>
                {/* 1. Разговоры */}
                <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-xl">
                  <span className="text-slate-400 block text-[10px] flex items-center gap-1">
                    <Headphones size={11} className="text-blue-500" />
                    {lang === 'uz' ? 'Suhbatlar' : 'Разговоры'}
                  </span>
                  <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5">
                    {m.totalCalls}{' '}
                    <span className="text-[10px] font-normal text-slate-400">
                      ({m.analyzedCalls} {lang === 'uz' ? 'tahlil' : 'ИИ'})
                    </span>
                  </div>
                </div>

                {/* 2. Время на линии */}
                <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-xl">
                  <span className="text-slate-400 block text-[10px] flex items-center gap-1">
                    <Clock size={11} className="text-purple-500" />
                    {lang === 'uz' ? 'Liniyadagi vaqt' : 'На линии'}
                  </span>
                  <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5 truncate" title={formatDuration(m.totalDurationSec)}>
                    {formatDuration(m.totalDurationSec)}
                  </div>
                  <span className="text-[9px] text-slate-400 block">
                    {lang === 'uz' ? 'o‘rtacha' : 'ср.'} {formatAvgCall(m.avgDurationSec)}
                  </span>
                </div>

                {/* 3. Соблюдение регламента */}
                <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-xl">
                  <span className="text-slate-400 block text-[10px] flex items-center gap-1">
                    <CheckCircle2 size={11} className="text-emerald-500" />
                    {lang === 'uz' ? 'Reglament' : 'Регламент'}
                  </span>
                  <div className="font-bold text-emerald-600 dark:text-emerald-400 text-xs mt-0.5">
                    {m.compliancePercent}%
                  </div>
                </div>

                {/* 4. Ошибки (< 50) */}
                <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-xl">
                  <span className="text-slate-400 block text-[10px] flex items-center gap-1">
                    <AlertTriangle size={11} className="text-rose-500" />
                    {lang === 'uz' ? 'Xatolar (< 50)' : 'С ошибками'}
                  </span>
                  <div className={`font-bold text-xs mt-0.5 ${m.lowScoreCalls > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`}>
                    {m.lowScoreCalls} {lang === 'uz' ? 'ta' : 'звонков'}
                  </div>
                </div>
              </div>

              {/* Expanded CRM & Manager 360 Info */}
              {isExpanded && <QcManagerExpandedInfo manager={m} />}

              {/* Footer actions */}
              <div className="text-[10px] text-slate-400 flex items-center justify-between gap-1.5 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedKey(isExpanded ? null : cardKey);
                    }}
                    title={lang === 'uz' ? 'Menejer haqida batafsil' : 'Подробная информация о менеджере'}
                    className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border transition-colors cursor-pointer font-semibold ${
                      isExpanded
                        ? 'text-white bg-slate-800 dark:bg-slate-100 dark:text-slate-900 border-slate-800 dark:border-slate-100'
                        : 'text-slate-700 dark:text-slate-200 bg-slate-100/90 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200/80 dark:border-slate-700'
                    }`}
                  >
                    {isExpanded ? <ChevronUp size={13} /> : <Info size={13} />}
                    <span>{lang === 'uz' ? 'Info' : 'Инфо'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRadarManagerIndex(idx);
                    }}
                    title={lang === 'uz' ? 'Qoidalar ko‘pburchagi' : 'Радар правил'}
                    className="inline-flex items-center justify-center p-1.5 rounded-lg text-indigo-600 dark:text-indigo-400 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200/60 dark:border-indigo-800/50 transition-colors cursor-pointer"
                  >
                    <Hexagon size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExportInitialIndices([idx]);
                    }}
                    title={lang === 'uz' ? 'Hisobotni eksport qilish' : 'Экспорт отчёта'}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-blue-600 dark:text-blue-400 bg-blue-50/80 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200/60 dark:border-blue-800/50 transition-colors cursor-pointer"
                  >
                    <Download size={13} />
                    <ImageIcon size={12} className="opacity-75" />
                    <FileText size={12} className="opacity-75" />
                  </button>
                </div>
                <span className={`truncate ${isSelected ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''}`}>
                  {isSelected
                    ? (lang === 'uz' ? '✓ Tanlangan' : '✓ Выбран')
                    : (lang === 'uz' ? 'Qo‘ng‘iroqlar →' : 'Звонки →')}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {radarManagerIndex !== null && (
        <ManagerRulesRadarModal
          managers={managers}
          initialManagerIndex={radarManagerIndex}
          onClose={() => setRadarManagerIndex(null)}
          onExportManager={(idx) => {
            setRadarManagerIndex(null);
            setExportInitialIndices([idx]);
          }}
        />
      )}

      {exportInitialIndices !== null && (
        <ExportQcModal
          managers={managers}
          initialSelectedIndices={exportInitialIndices}
          accountName={accountName}
          periodLabel={periodLabel}
          onClose={() => setExportInitialIndices(null)}
        />
      )}
    </div>
  );
}

