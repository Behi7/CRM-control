import React from 'react';
import {
  User,
  Briefcase,
  CheckCircle2,
  XCircle,
  TrendingUp,
  Clock,
  AlertTriangle,
  AlertOctagon,
  ListChecks,
  Headphones,
  ShieldAlert,
  Lock,
  Download,
  Info,
  ChevronUp,
  GitCommitHorizontal,
  FileCheck2,
} from 'lucide-react';
import {
  ManagerOverviewItem,
  fmtMoney,
  fmtDuration,
  fmtAvgCall,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';

interface ManagerDossierCardProps {
  manager: ManagerOverviewItem;
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onExport: () => void;
}

export default function ManagerDossierCard({
  manager: m,
  qcAvailable,
  anomalyAvailable,
  isExpanded,
  onToggleExpand,
  onExport,
}: ManagerDossierCardProps) {
  const { lang } = useLanguage();

  const totalDeals = Math.max(m.totalLeads, 1);
  const wonShare = Math.round((m.wonLeads / totalDeals) * 100);
  const openShare = Math.round((m.openLeads / totalDeals) * 100);
  const lostShare = Math.max(0, 100 - wonShare - openShare);

  const openTot = Math.max(m.openLeads, 1);
  const healthyPct = m.openLeads > 0 ? Math.round((m.healthyLeads / openTot) * 100) : 100;
  const noTaskPct = m.openLeads > 0 ? Math.round((m.noTaskLeads / openTot) * 100) : 0;
  const overduePct = m.openLeads > 0 ? Math.max(0, 100 - healthyPct - noTaskPct) : 0;

  const hasTaskIssues = m.noTaskLeads + m.overdueTasksLeads > 0;
  const qcScore = m.calls.avgScore;
  const qcBadgeClass =
    qcScore >= 75
      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/60'
      : qcScore >= 50
      ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/60'
      : qcScore > 0
      ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/60'
      : 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';

  return (
    <div
      className={`p-4 rounded-2xl border transition-all bg-white dark:bg-slate-900 flex flex-col justify-between gap-3 shadow-xs hover:shadow-md ${
        isExpanded
          ? 'sm:col-span-2 lg:col-span-3 xl:col-span-4 border-blue-500/70 ring-1 ring-blue-500/20'
          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      {/* Header */}
      <div
        onClick={onToggleExpand}
        className="flex items-start justify-between gap-2.5 cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
            {m.managerName ? (
              m.managerName
                .split(' ')
                .map((n) => n[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()
            ) : (
              <User size={16} />
            )}
          </div>
          <div className="min-w-0">
            <h3
              className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 truncate"
              title={m.managerName}
            >
              {m.managerName}
            </h3>
            <span className="text-[10px] text-slate-400 block truncate">
              {m.revenueSharePercent > 0
                ? `${m.revenueSharePercent}% ${lang === 'uz' ? 'bo‘lim tushumidan' : 'выручки отдела'}`
                : m.email || (lang === 'uz' ? 'Savdo menejeri' : 'Менеджер отдела')}
            </span>
          </div>
        </div>

        <div className="px-2.5 py-1 rounded-xl font-bold text-xs border shrink-0 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60">
          {m.winRate}%
        </div>
      </div>

      {/* Compact Metrics Grid */}
      <div
        onClick={onToggleExpand}
        className={`grid gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px] cursor-pointer ${
          isExpanded ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'
        }`}
      >
        {/* Выручка */}
        <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-xl">
          <span className="text-slate-400 text-[10px] flex items-center gap-1">
            <TrendingUp size={11} className="text-emerald-500" />
            {lang === 'uz' ? 'Tushum' : 'Выручка'}
          </span>
          <div className="font-bold text-emerald-600 dark:text-emerald-400 text-xs mt-0.5 truncate" title={fmtMoney(m.revenue)}>
            {fmtMoney(m.revenue)}
          </div>
          <span className="text-[9px] text-slate-400 block">
            {m.wonLeads} {lang === 'uz' ? 'yutilgan' : 'успешных'}
          </span>
        </div>

        {/* Сделки */}
        <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-xl">
          <span className="text-slate-400 text-[10px] flex items-center gap-1">
            <Briefcase size={11} className="text-blue-500" />
            {lang === 'uz' ? 'Bitimlar' : 'Сделки'}
          </span>
          <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5">
            {m.openLeads} <span className="text-[10px] font-normal text-slate-400">/ {m.totalLeads}</span>
          </div>
          <span className="text-[9px] text-slate-400 block">
            {lang === 'uz' ? 'faol / jami' : 'актив. / всего'}
          </span>
        </div>

        {/* Без задач / Просрочка */}
        <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-xl">
          <span className="text-slate-400 text-[10px] flex items-center gap-1">
            <AlertTriangle size={11} className={hasTaskIssues ? 'text-orange-500' : 'text-slate-400'} />
            {lang === 'uz' ? 'Vazifasiz' : 'Без задач'}
          </span>
          <div
            className={`font-bold text-xs mt-0.5 ${
              m.noTaskLeads > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {m.noTaskLeads}{' '}
            {m.overdueTasksLeads > 0 && (
              <span className="text-[10px] text-rose-500">
                (+{m.overdueTasksLeads} {lang === 'uz' ? 'kechik.' : 'проср.'})
              </span>
            )}
          </div>
        </div>

        {/* Звонки */}
        <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-xl">
          <span className="text-slate-400 text-[10px] flex items-center gap-1">
            <Headphones size={11} className="text-indigo-500" />
            {lang === 'uz' ? 'Qo‘ng‘iroqlar' : 'Звонки'}
          </span>
          <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5">
            {m.calls.totalCalls}{' '}
            <span className="text-[10px] font-normal text-slate-400">
              ({fmtDuration(m.calls.totalDurationSec, lang)})
            </span>
          </div>
        </div>
      </div>

      {/* Expanded 360 Dossier */}
      {isExpanded && (
        <div className="pt-3 mt-1 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          {/* 1. Продажи и воронка (всегда бесплатно) */}
          <div className="bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Briefcase size={14} className="text-blue-600 dark:text-blue-400" />
                {lang === 'uz' ? 'Sotuvlar va voronka' : 'Продажи и воронка'}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60">
                {lang === 'uz' ? 'Konversiya' : 'Конверсия'} {m.winRate}%
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {lang === 'uz' ? 'Jami:' : 'Всего:'} <strong className="text-slate-800 dark:text-slate-200">{m.totalLeads}</strong>
                </span>
                <span>
                  {lang === 'uz' ? 'Yopilgan:' : 'Закрыто:'} <strong className="text-slate-800 dark:text-slate-200">{m.closedLeads}</strong>
                </span>
              </div>
              <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden flex">
                {m.totalLeads > 0 && (
                  <>
                    <div style={{ width: `${wonShare}%` }} className="bg-emerald-500 h-full" />
                    <div style={{ width: `${openShare}%` }} className="bg-blue-500 h-full" />
                    <div style={{ width: `${lostShare}%` }} className="bg-rose-400 h-full" />
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 flex items-center gap-1 text-[10px]">
                  <CheckCircle2 size={11} className="text-emerald-500" />
                  {lang === 'uz' ? 'Yutilgan' : 'Успешные'}
                </span>
                <div className="font-bold text-emerald-600 dark:text-emerald-400 text-sm mt-0.5">{m.wonLeads}</div>
                <span className="text-[10px] text-slate-500 block truncate">{fmtMoney(m.revenue)}</span>
              </div>

              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 flex items-center gap-1 text-[10px]">
                  <TrendingUp size={11} className="text-blue-500" />
                  {lang === 'uz' ? 'Faol' : 'Активные'}
                </span>
                <div className="font-bold text-blue-600 dark:text-blue-400 text-sm mt-0.5">{m.openLeads}</div>
                <span className="text-[10px] text-slate-500 block truncate">{fmtMoney(m.openValue)}</span>
              </div>

              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 flex items-center gap-1 text-[10px]">
                  <XCircle size={11} className="text-rose-500" />
                  {lang === 'uz' ? 'Rad etilgan' : 'Отказы'}
                </span>
                <div className="font-bold text-rose-600 dark:text-rose-400 text-sm mt-0.5">{m.lostLeads}</div>
                <span className="text-[10px] text-slate-500 block truncate">{fmtMoney(m.lostValue)}</span>
              </div>

              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 flex items-center gap-1 text-[10px]">
                  <Clock size={11} className="text-indigo-500" />
                  {lang === 'uz' ? 'O‘rt. chek / Sikl' : 'Ср. чек / Цикл'}
                </span>
                <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5 truncate">{fmtMoney(m.avgCheck)}</div>
                <span className="text-[10px] text-slate-500 block">{m.avgCycleDays} {lang === 'uz' ? 'kun' : 'дн.'}</span>
              </div>
            </div>
          </div>

          {/* 2. Задачи и дисциплина (всегда бесплатно) */}
          <div className="bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <ListChecks size={14} className="text-amber-600 dark:text-amber-400" />
                {lang === 'uz' ? 'Vazifalar va intizom' : 'Задачи и дисциплина'}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
                {lang === 'uz' ? 'Me’yor' : 'Норма'} {healthyPct}%
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>{lang === 'uz' ? 'Faol bitimlar holati' : 'Здоровье открытых сделок'}</span>
                <span>{m.openLeads} {lang === 'uz' ? 'ta' : 'шт.'}</span>
              </div>
              <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden flex">
                <div style={{ width: `${healthyPct}%` }} className="bg-emerald-500 h-full" />
                <div style={{ width: `${noTaskPct}%` }} className="bg-orange-500 h-full" />
                <div style={{ width: `${overduePct}%` }} className="bg-rose-500 h-full" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className={`rounded-lg p-2 border ${m.noTaskLeads > 0 ? 'bg-orange-50/90 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800/60' : 'bg-white dark:bg-slate-900/70 border-slate-200/60 dark:border-slate-700/50'}`}>
                <span className="text-slate-500 flex items-center gap-1 text-[10px]">
                  <AlertTriangle size={11} className="text-orange-500" />
                  {lang === 'uz' ? 'Vazifasiz' : 'Без задачи'}
                </span>
                <div className={`font-bold text-sm mt-0.5 ${m.noTaskLeads > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-slate-700 dark:text-slate-200'}`}>
                  {m.noTaskLeads}
                </div>
              </div>

              <div className={`rounded-lg p-2 border ${m.overdueTasksLeads > 0 ? 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60' : 'bg-white dark:bg-slate-900/70 border-slate-200/60 dark:border-slate-700/50'}`}>
                <span className="text-slate-500 flex items-center gap-1 text-[10px]">
                  <AlertOctagon size={11} className="text-rose-500" />
                  {lang === 'uz' ? 'Muddati o‘tgan' : 'Просрочено'}
                </span>
                <div className={`font-bold text-sm mt-0.5 ${m.overdueTasksLeads > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'}`}>
                  {m.overdueTasksLeads}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 flex items-center gap-1 text-[10px]">
                  <FileCheck2 size={11} className="text-indigo-500" />
                  {lang === 'uz' ? 'Maydonlar' : 'Заполнено полей'}
                </span>
                <div className="font-bold text-indigo-600 dark:text-indigo-400 text-sm mt-0.5">
                  {m.fieldsFillPercent}%
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 flex items-center gap-1 text-[10px]">
                  <GitCommitHorizontal size={11} className="text-amber-500" />
                  {lang === 'uz' ? 'Sakrashlar' : 'Пропуски этапов'}
                </span>
                <div className={`font-bold text-sm mt-0.5 ${m.stageSkipsCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'}`}>
                  {m.stageSkipsCount}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50 col-span-2 flex items-center justify-between">
                <span className="text-slate-400 text-[10px]">
                  {lang === 'uz' ? 'Vazifalar (bajarilgan / jami)' : 'Задачи (выполнено / всего)'}
                </span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {m.tasksCompleted} / {m.tasksTotal}
                </span>
              </div>
            </div>
          </div>

          {/* 3. Звонки (факт бесплатно + ИИ-оценка при наличии КК) */}
          <div className="bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Headphones size={14} className="text-indigo-600 dark:text-indigo-400" />
                {lang === 'uz' ? 'Qo‘ng‘iroqlar' : 'Звонки'}
              </span>
              {qcAvailable ? (
                <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${qcBadgeClass}`}>
                  {qcScore > 0 ? `${qcScore} / 100` : '—'}
                </span>
              ) : (
                <span className="text-[10px] text-slate-400 font-semibold">
                  {lang === 'uz' ? 'Fakt' : 'Факт'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 text-[10px] block">{lang === 'uz' ? 'Jami / Tushgan-Chiq.' : 'Всего (Вх / Исх)'}</span>
                <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5">
                  {m.calls.totalCalls}{' '}
                  <span className="text-[10px] font-normal text-slate-400">
                    ({m.calls.inboundCalls}/{m.calls.outboundCalls})
                  </span>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                <span className="text-slate-400 text-[10px] block">{lang === 'uz' ? 'Liniyada / O‘rt.' : 'На линии / Ср.'}</span>
                <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5 truncate">
                  {fmtDuration(m.calls.totalDurationSec, lang)}
                </div>
                <span className="text-[10px] text-slate-400 block">{fmtAvgCall(m.calls.avgDurationSec)}</span>
              </div>
            </div>

            {qcAvailable ? (
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                  <span className="text-slate-400 text-[10px] block">{lang === 'uz' ? 'Reglament' : 'Регламент'}</span>
                  <div className="font-bold text-emerald-600 dark:text-emerald-400 text-xs mt-0.5">
                    {m.calls.compliancePercent}%
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                  <span className="text-slate-400 text-[10px] block">{lang === 'uz' ? 'Xatolar (< 50)' : 'С ошибками'}</span>
                  <div className={`font-bold text-xs mt-0.5 ${m.calls.lowScoreCalls > 0 ? 'text-rose-500' : 'text-slate-500'}`}>
                    {m.calls.lowScoreCalls} / {m.calls.analyzedCalls}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg p-2.5 bg-slate-100/80 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <Lock size={13} className="shrink-0 mt-0.5 text-slate-400" />
                <span>
                  {lang === 'uz'
                    ? 'Skriptlar bo‘yicha ball va qoida nazorati «Sifat nazorati» modulida mavjud'
                    : 'ИИ-оценка звонков (0–100) и разбор по скриптам доступны при подключении модуля «Контроль качества»'}
                </span>
              </div>
            )}
          </div>

          {/* 4. Риски и аномалии (бесплатные флаги + ИИ-аудит отказов при наличии модуля) */}
          <div className="bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldAlert size={14} className="text-rose-500" />
                {lang === 'uz' ? 'Xatarlar va rad sabablari' : 'Риски и отказы'}
              </span>
              {m.staleLeads > 0 && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
                  {m.staleLeads} {lang === 'uz' ? 'harakatsiz' : 'зависших'}
                </span>
              )}
            </div>

            {m.topLossReasons.length > 0 ? (
              <div className="space-y-1.5 text-[11px]">
                <span className="text-[10px] text-slate-400 block">
                  {lang === 'uz' ? 'Asosiy rad sabablari:' : 'Топ причины отказов:'}
                </span>
                {m.topLossReasons.map((lr, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900/70 px-2.5 py-1.5 rounded-lg border border-slate-200/60 dark:border-slate-700/50"
                  >
                    <span className="truncate text-slate-700 dark:text-slate-300" title={lr.reason}>
                      {lr.reason}
                    </span>
                    <span className="font-bold text-rose-500 shrink-0">{lr.count}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-slate-400 py-1">
                {lang === 'uz' ? 'Rad etilgan bitimlar yo‘q' : 'Отказов за выбранный период нет'}
              </div>
            )}

            {anomalyAvailable && m.anomalies ? (
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                  <span className="text-slate-400 text-[10px] block">{lang === 'uz' ? 'Anomal radlar' : 'Аномальные отказы'}</span>
                  <div className={`font-bold text-xs mt-0.5 ${m.anomalies.anomalyDealsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600'}`}>
                    {m.anomalies.anomalyDealsCount}{' '}
                    <span className="text-[10px] font-normal text-slate-400">
                      ({lang === 'uz' ? 'aybi:' : 'вина:'} {m.anomalies.managerFaultCount})
                    </span>
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
                  <span className="text-slate-400 text-[10px] block">{lang === 'uz' ? 'Shubhali summa' : 'Спорный бюджет'}</span>
                  <div className="font-bold text-rose-600 dark:text-rose-400 text-xs mt-0.5 truncate">
                    {fmtMoney(m.anomalies.anomalyLostValue)}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg p-2.5 bg-slate-100/80 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <Lock size={13} className="shrink-0 mt-0.5 text-slate-400" />
                <span>
                  {lang === 'uz'
                    ? 'Shubhali radlarni chuqur tahlil qilish «Anomal bitimlar» modulida mavjud'
                    : 'ИИ-проверка честности отказов и вины менеджера доступна в модуле «Аномальные сделки»'}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="text-[10px] text-slate-400 flex items-center justify-between gap-1.5 pt-0.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand();
            }}
            title={lang === 'uz' ? 'Batafsil' : 'Подробная статистика'}
            className={`inline-flex items-center justify-center p-1.5 rounded-lg border transition-colors cursor-pointer ${
              isExpanded
                ? 'text-white bg-slate-800 dark:bg-slate-100 dark:text-slate-900 border-slate-800 dark:border-slate-100'
                : 'text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200/70 dark:border-slate-700'
            }`}
          >
            {isExpanded ? <ChevronUp size={14} /> : <Info size={14} />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExport();
            }}
            title={lang === 'uz' ? 'Hisobotni eksport qilish' : 'Экспорт отчёта'}
            className="inline-flex items-center justify-center p-1.5 rounded-lg text-blue-600 dark:text-blue-400 bg-blue-50/80 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200/60 dark:border-blue-800/50 transition-colors cursor-pointer"
          >
            <Download size={14} />
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleExpand}
          className="text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 font-medium cursor-pointer"
        >
          {isExpanded
            ? lang === 'uz'
              ? 'Yig‘ish ↑'
              : 'Свернуть ↑'
            : lang === 'uz'
            ? 'Batafsil ↓'
            : 'Подробнее ↓'}
        </button>
      </div>
    </div>
  );
}
