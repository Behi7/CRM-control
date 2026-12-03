import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  TrendingUp,
  XCircle,
  Clock,
  ListChecks,
  AlertTriangle,
  AlertOctagon,
  FileCheck2,
  GitCommitHorizontal,
  Headphones,
  Hexagon,
  ShieldAlert,
  Lock,
} from 'lucide-react';
import {
  ManagerOverviewItem,
  fmtMoney,
  fmtDuration,
  fmtAvgCall,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import ManagerCallsRadarModal from './ManagerCallsRadarModal';

interface ManagerProfileKpisProps {
  manager: ManagerOverviewItem;
  allManagers?: ManagerOverviewItem[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
}

export default function ManagerProfileKpis({
  manager: m,
  allManagers,
  qcAvailable,
  anomalyAvailable,
}: ManagerProfileKpisProps) {
  const { lang } = useLanguage();
  const [radarOpen, setRadarOpen] = useState(false);

  const totalDeals = Math.max(m.totalLeads, 1);
  const wonShare = Math.round((m.wonLeads / totalDeals) * 100);
  const openShare = Math.round((m.openLeads / totalDeals) * 100);
  const lostShare = Math.max(0, 100 - wonShare - openShare);

  const openTot = Math.max(m.openLeads, 1);
  const healthyPct = m.openLeads > 0 ? Math.round((m.healthyLeads / openTot) * 100) : 100;
  const noTaskPct = m.openLeads > 0 ? Math.round((m.noTaskLeads / openTot) * 100) : 0;
  const overduePct = m.openLeads > 0 ? Math.max(0, 100 - healthyPct - noTaskPct) : 0;

  const qcScore = m.calls.avgScore;
  const qcBadgeClass =
    qcScore >= 75
      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/60'
      : qcScore >= 50
      ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/60'
      : qcScore > 0
      ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/60'
      : 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';

  const answeredCalls = m.calls.answeredCalls ?? Math.max(0, m.calls.totalCalls - m.calls.missedCalls);
  const answerRate = m.calls.totalCalls > 0 ? Math.round((answeredCalls / m.calls.totalCalls) * 100) : 0;
  const missedShare = m.calls.totalCalls > 0 ? Math.max(0, 100 - answerRate) : 0;
  const answeredAvgSec = m.calls.answeredAvgDurationSec ?? m.calls.avgDurationSec;

  const dirTotal = Math.max(m.calls.inboundCalls + m.calls.outboundCalls, m.calls.totalCalls, 0);
  const inShare = dirTotal > 0 ? Math.round((m.calls.inboundCalls / dirTotal) * 100) : 0;
  const outShare = dirTotal > 0 ? Math.max(0, 100 - inShare) : 0;

  const mediumScoreCalls =
    m.calls.mediumScoreCalls ??
    Math.max(0, m.calls.analyzedCalls - m.calls.highScoreCalls - m.calls.lowScoreCalls);
  const analyzedTot = Math.max(m.calls.analyzedCalls, 1);
  const highShare = m.calls.analyzedCalls > 0 ? Math.round((m.calls.highScoreCalls / analyzedTot) * 100) : 0;
  const mediumShare = m.calls.analyzedCalls > 0 ? Math.round((mediumScoreCalls / analyzedTot) * 100) : 0;
  const lowShare = m.calls.analyzedCalls > 0 ? Math.max(0, 100 - highShare - mediumShare) : 0;

  const sortedRules = useMemo(
    () =>
      [...(m.calls.rulesCompliance || [])].sort(
        (a, b) => a.compliancePercent - b.compliancePercent
      ),
    [m.calls.rulesCompliance]
  );
  const previewRules = sortedRules.slice(0, 4);
  const topMistakes = m.calls.topMistakes || [];

  return (
    <>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 1. Продажи и воронка */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Briefcase size={16} className="text-blue-600 dark:text-blue-400" />
            {lang === 'uz' ? 'Sotuvlar va voronka' : 'Продажи и воронка'}
          </span>
          <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60">
            {lang === 'uz' ? 'Konversiya' : 'Конверсия'} {m.winRate}%
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              {lang === 'uz' ? 'Jami:' : 'Всего:'} <strong className="text-slate-800 dark:text-slate-200">{m.totalLeads}</strong>
            </span>
            <span>
              {lang === 'uz' ? 'Yopilgan:' : 'Закрыто:'} <strong className="text-slate-800 dark:text-slate-200">{m.closedLeads}</strong>
            </span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
            {m.totalLeads > 0 && (
              <>
                <div style={{ width: `${wonShare}%` }} className="bg-emerald-500 h-full" />
                <div style={{ width: `${openShare}%` }} className="bg-blue-500 h-full" />
                <div style={{ width: `${lostShare}%` }} className="bg-rose-400 h-full" />
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[11px]">
              <CheckCircle2 size={12} className="text-emerald-500" />
              {lang === 'uz' ? 'Yutilgan' : 'Успешные'}
            </span>
            <div className="font-extrabold text-emerald-600 dark:text-emerald-400 text-base mt-0.5">{m.wonLeads}</div>
            <span className="text-[11px] text-slate-500 block truncate">{fmtMoney(m.revenue)}</span>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[11px]">
              <TrendingUp size={12} className="text-blue-500" />
              {lang === 'uz' ? 'Faol' : 'Активные'}
            </span>
            <div className="font-extrabold text-blue-600 dark:text-blue-400 text-base mt-0.5">{m.openLeads}</div>
            <span className="text-[11px] text-slate-500 block truncate">{fmtMoney(m.openValue)}</span>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[11px]">
              <XCircle size={12} className="text-rose-500" />
              {lang === 'uz' ? 'Rad etilgan' : 'Отказы'}
            </span>
            <div className="font-extrabold text-rose-600 dark:text-rose-400 text-base mt-0.5">{m.lostLeads}</div>
            <span className="text-[11px] text-slate-500 block truncate">{fmtMoney(m.lostValue)}</span>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[11px]">
              <Clock size={12} className="text-indigo-500" />
              {lang === 'uz' ? 'O‘rt. chek / Sikl' : 'Ср. чек / Цикл'}
            </span>
            <div className="font-extrabold text-slate-800 dark:text-slate-200 text-sm mt-0.5 truncate">{fmtMoney(m.avgCheck)}</div>
            <span className="text-[11px] text-slate-500 block">{m.avgCycleDays} {lang === 'uz' ? 'kun' : 'дн.'}</span>
          </div>
        </div>
      </div>

      {/* 2. Задачи и дисциплина */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <ListChecks size={16} className="text-amber-600 dark:text-amber-400" />
            {lang === 'uz' ? 'Vazifalar va intizom' : 'Задачи и дисциплина'}
          </span>
          <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
            {lang === 'uz' ? 'Me’yor' : 'Норма'} {healthyPct}%
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{lang === 'uz' ? 'Faol bitimlar holati' : 'Здоровье открытых сделок'}</span>
            <span>{m.openLeads} {lang === 'uz' ? 'ta' : 'шт.'}</span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
            <div style={{ width: `${healthyPct}%` }} className="bg-emerald-500 h-full" />
            <div style={{ width: `${noTaskPct}%` }} className="bg-orange-500 h-full" />
            <div style={{ width: `${overduePct}%` }} className="bg-rose-500 h-full" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className={`rounded-xl p-3 border ${m.noTaskLeads > 0 ? 'bg-orange-50/90 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800/60' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/60 dark:border-slate-700/50'}`}>
            <span className="text-slate-500 flex items-center gap-1 text-[11px]">
              <AlertTriangle size={12} className="text-orange-500" />
              {lang === 'uz' ? 'Vazifasiz' : 'Без задачи'}
            </span>
            <div className={`font-extrabold text-base mt-0.5 ${m.noTaskLeads > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-slate-700 dark:text-slate-200'}`}>
              {m.noTaskLeads}
            </div>
          </div>

          <div className={`rounded-xl p-3 border ${m.overdueTasksLeads > 0 ? 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/60 dark:border-slate-700/50'}`}>
            <span className="text-slate-500 flex items-center gap-1 text-[11px]">
              <AlertOctagon size={12} className="text-rose-500" />
              {lang === 'uz' ? 'Muddati o‘tgan' : 'Просрочено'}
            </span>
            <div className={`font-extrabold text-base mt-0.5 ${m.overdueTasksLeads > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'}`}>
              {m.overdueTasksLeads}
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[11px]">
              <FileCheck2 size={12} className="text-indigo-500" />
              {lang === 'uz' ? 'Maydonlar' : 'Заполнено полей'}
            </span>
            <div className="font-extrabold text-indigo-600 dark:text-indigo-400 text-base mt-0.5">
              {m.fieldsFillPercent}%
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[11px]">
              <GitCommitHorizontal size={12} className="text-amber-500" />
              {lang === 'uz' ? 'Sakrashlar' : 'Пропуски этапов'}
            </span>
            <div className={`font-extrabold text-base mt-0.5 ${m.stageSkipsCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'}`}>
              {m.stageSkipsCount}
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2.5 border border-slate-200/60 dark:border-slate-700/50 col-span-2 flex items-center justify-between">
            <span className="text-slate-500 text-[11px]">
              {lang === 'uz' ? 'Vazifalar (bajarilgan / jami)' : 'Задачи (выполнено / всего)'}
            </span>
            <span className="font-bold text-slate-800 dark:text-slate-200">
              {m.tasksCompleted} / {m.tasksTotal}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Звонки */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Headphones size={16} className="text-indigo-600 dark:text-indigo-400" />
            {lang === 'uz' ? 'Qo‘ng‘iroqlar' : 'Звонки'}
          </span>
          {qcAvailable ? (
            <div className="flex items-center gap-1.5">
              <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border ${qcBadgeClass}`}>
                {qcScore > 0 ? `${qcScore} / 100` : '—'}
              </span>
              {sortedRules.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRadarOpen(true)}
                  title={lang === 'uz' ? 'Qoidalar radari' : 'Радар правил'}
                  aria-label={lang === 'uz' ? 'Qoidalar radari' : 'Радар правил'}
                  className="p-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/80 hover:bg-indigo-100 text-indigo-600 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 dark:text-indigo-400 transition-colors cursor-pointer"
                >
                  <Hexagon size={14} />
                </button>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-slate-400 font-semibold">
              {lang === 'uz' ? 'Fakt' : 'Факт'}
            </span>
          )}
        </div>

        {/* Base Telephony Bars (always shown) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Inbound vs Outbound bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {lang === 'uz' ? 'Kiruvchi:' : 'Входящие:'}{' '}
                <strong className="text-blue-600 dark:text-blue-400">{m.calls.inboundCalls}</strong> ({inShare}%)
              </span>
              <span>
                {lang === 'uz' ? 'Chiquvchi:' : 'Исходящие:'}{' '}
                <strong className="text-indigo-600 dark:text-indigo-400">{m.calls.outboundCalls}</strong> ({outShare}%)
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
              {dirTotal > 0 && (
                <>
                  <div style={{ width: `${inShare}%` }} className="bg-blue-500 h-full" />
                  <div style={{ width: `${outShare}%` }} className="bg-indigo-500 h-full" />
                </>
              )}
            </div>
          </div>

          {/* Answered vs Missed bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {lang === 'uz' ? 'Bo‘lib o‘tgan:' : 'Состоялось:'}{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">{answeredCalls}</strong> ({answerRate}%)
              </span>
              <span>
                {lang === 'uz' ? 'Javobsiz:' : 'Недозвоны:'}{' '}
                <strong className="text-rose-500 dark:text-rose-400">{m.calls.missedCalls}</strong>
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
              {m.calls.totalCalls > 0 && (
                <>
                  <div style={{ width: `${answerRate}%` }} className="bg-emerald-500 h-full" />
                  <div style={{ width: `${missedShare}%` }} className="bg-rose-400 dark:bg-rose-500/80 h-full" />
                </>
              )}
            </div>
          </div>
        </div>

        {/* 4 Base Telephony Tiles (always shown regardless of QC) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 text-[11px] block">{lang === 'uz' ? 'Jami / Bo‘lib o‘t.' : 'Всего / Сост.'}</span>
            <div className="font-extrabold text-slate-800 dark:text-slate-200 text-base mt-0.5">
              {m.calls.totalCalls}
            </div>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
              {answeredCalls} {lang === 'uz' ? 'ta suhbat' : 'сост.'}
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 text-[11px] block">{lang === 'uz' ? 'Kir. / Chiq.' : 'Вх. / Исх.'}</span>
            <div className="font-extrabold text-slate-800 dark:text-slate-200 text-sm mt-0.5">
              <span className="text-blue-600 dark:text-blue-400">{m.calls.inboundCalls}</span>
              <span className="text-slate-400 mx-1">/</span>
              <span className="text-indigo-600 dark:text-indigo-400">{m.calls.outboundCalls}</span>
            </div>
            <span className="text-[11px] text-slate-400 block">
              {inShare}% / {outShare}%
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 text-[11px] block">{lang === 'uz' ? 'Liniyada jami' : 'На линии всего'}</span>
            <div className="font-extrabold text-slate-800 dark:text-slate-200 text-sm mt-0.5 truncate">
              {fmtDuration(m.calls.totalDurationSec, lang)}
            </div>
            <span className="text-[11px] text-slate-400 block">
              {lang === 'uz' ? 'umum. o‘rt.' : 'общ. ср.'} {fmtAvgCall(m.calls.avgDurationSec)}
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 text-[11px] block">{lang === 'uz' ? 'Suhbat / Javobsiz' : 'Ср. разг. / Недозв.'}</span>
            <div className="font-extrabold text-slate-800 dark:text-slate-200 text-base mt-0.5">
              {fmtAvgCall(answeredAvgSec)}
            </div>
            <span className={`text-[11px] font-semibold block ${m.calls.missedCalls > 0 ? 'text-rose-500' : 'text-slate-400'}`}>
              {m.calls.missedCalls} {lang === 'uz' ? 'javobsiz' : 'недозв.'}
            </span>
          </div>
        </div>

        {qcAvailable ? (
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            {/* Score distribution bar across analyzedCalls */}
            <div className="space-y-1.5">
              <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                {m.calls.analyzedCalls > 0 && (
                  <>
                    <div style={{ width: `${highShare}%` }} className="bg-emerald-500 h-full" />
                    <div style={{ width: `${mediumShare}%` }} className="bg-amber-400 h-full" />
                    <div style={{ width: `${lowShare}%` }} className="bg-rose-500 h-full" />
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
                  {lang === 'uz' ? 'A’lo (≥75):' : 'Отличные (≥75):'}{' '}
                  <strong className="text-slate-700 dark:text-slate-200">{m.calls.highScoreCalls}</strong>
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" />
                  {lang === 'uz' ? 'O‘rta (50–74):' : 'Средние (50–74):'}{' '}
                  <strong className="text-slate-700 dark:text-slate-200">{mediumScoreCalls}</strong>
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block" />
                  {lang === 'uz' ? 'Xatolar (<50):' : 'Ошибки (<50):'}{' '}
                  <strong className="text-rose-500">{m.calls.lowScoreCalls}</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2.5 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 text-[11px] block">{lang === 'uz' ? 'Reglament' : 'Регламент'}</span>
                <div className="font-extrabold text-emerald-600 dark:text-emerald-400 text-base mt-0.5">
                  {m.calls.compliancePercent}%
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2.5 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 text-[11px] block">{lang === 'uz' ? 'Tahlil qilingan' : 'Оценено ИИ'}</span>
                <div className="font-extrabold text-indigo-600 dark:text-indigo-400 text-base mt-0.5">
                  {m.calls.analyzedCalls}
                </div>
              </div>
            </div>

            {/* Compact rules compliance preview */}
            {previewRules.length > 0 && (
              <div className="space-y-1.5 pt-0.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>{lang === 'uz' ? 'Qoidalar bajarilishi' : 'Выполнение правил'}</span>
                  {sortedRules.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setRadarOpen(true)}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                    >
                      {lang === 'uz'
                        ? `+ yana ${sortedRules.length - 4} / Radar`
                        : `+ ещё ${sortedRules.length - 4} / Радар`}
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {previewRules.map((rule, idx) => {
                    const pct = rule.compliancePercent;
                    const barCls =
                      pct >= 75
                        ? 'bg-emerald-500'
                        : pct >= 50
                        ? 'bg-amber-500'
                        : 'bg-rose-500';
                    const txtCls =
                      pct >= 75
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : pct >= 50
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-500 dark:text-rose-400';

                    return (
                      <div key={`${rule.ruleId ?? idx}-${rule.ruleTitle}`} className="space-y-0.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-slate-600 dark:text-slate-300" title={rule.ruleTitle}>
                            {rule.ruleTitle}
                          </span>
                          <span className={`font-bold shrink-0 ${txtCls}`}>{pct}%</span>
                        </div>
                        <div className="h-1 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${barCls}`}
                            style={{ width: `${Math.max(3, Math.min(100, pct))}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Frequent mistakes tags */}
            {topMistakes.length > 0 && (
              <div className="space-y-1.5 pt-0.5">
                <span className="text-[11px] text-slate-400 block">
                  {lang === 'uz' ? 'Ko‘p uchraydigan xatolar:' : 'Частые ошибки:'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {topMistakes.slice(0, 4).map((item, idx) => (
                    <span
                      key={idx}
                      title={item.mistake}
                      className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-lg text-[10px] font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/50"
                    >
                      <span className="truncate">{item.mistake}</span>
                      <span className="font-bold shrink-0">×{item.count}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
            <Lock size={15} className="shrink-0 mt-0.5 text-slate-400" />
            <span>
              {lang === 'uz'
                ? 'Skriptlar bo‘yicha ball va qoida nazorati «Sifat nazorati» modulida mavjud'
                : 'ИИ-оценка звонков (0–100) и разбор по скриптам доступны при подключении модуля «Контроль качества»'}
            </span>
          </div>
        )}
      </div>

      {/* 4. Риски и аномалии */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert size={16} className="text-rose-500" />
            {lang === 'uz' ? 'Xatarlar va anomaliyalar' : 'Риски и аномалии'}
          </span>
          {m.staleLeads > 0 && (
            <span className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
              {m.staleLeads} {lang === 'uz' ? 'harakatsiz' : 'зависших'}
            </span>
          )}
        </div>

        {m.topLossReasons.length > 0 ? (
          <div className="space-y-1.5 text-xs">
            <span className="text-[11px] text-slate-400 block">
              {lang === 'uz' ? 'Asosiy rad sabablari:' : 'Топ причины отказов:'}
            </span>
            {m.topLossReasons.slice(0, 3).map((lr, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/50 px-3 py-1.5 rounded-lg border border-slate-200/60 dark:border-slate-700/50"
              >
                <span className="truncate text-slate-700 dark:text-slate-300" title={lr.reason}>
                  {lr.reason}
                </span>
                <span className="font-bold text-rose-500 shrink-0">{lr.count}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-400 py-1">
            {lang === 'uz' ? 'Rad etilgan bitimlar yo‘q' : 'Отказов за выбранный период нет'}
          </div>
        )}

        {anomalyAvailable && m.anomalies ? (
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
              <span className="text-slate-400 text-[11px] block">{lang === 'uz' ? 'Anomal radlar' : 'Аномальные отказы'}</span>
              <div className={`font-extrabold text-base mt-0.5 ${m.anomalies.anomalyDealsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300'}`}>
                {m.anomalies.anomalyDealsCount}
              </div>
              <span className="text-[11px] text-slate-400">
                {lang === 'uz' ? 'aybi:' : 'вина:'} {m.anomalies.managerFaultCount}
              </span>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/60 dark:border-slate-700/50">
              <span className="text-slate-400 text-[11px] block">{lang === 'uz' ? 'Shubhali summa' : 'Спорный бюджет'}</span>
              <div className="font-extrabold text-rose-600 dark:text-rose-400 text-sm mt-0.5 truncate">
                {fmtMoney(m.anomalies.anomalyLostValue)}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
            <Lock size={15} className="shrink-0 mt-0.5 text-slate-400" />
            <span>
              {lang === 'uz'
                ? 'Shubhali radlarni chuqur tahlil qilish «Anomal bitimlar» modulida mavjud'
                : 'ИИ-проверка честности отказов и вины менеджера доступна в модуле «Аномальные сделки»'}
            </span>
          </div>
        )}
      </div>
    </div>

    {radarOpen && (
      <ManagerCallsRadarModal
        managers={allManagers && allManagers.length > 0 ? allManagers : [m]}
        activeManagerId={m.managerId}
        onClose={() => setRadarOpen(false)}
      />
    )}
    </>
  );
}
