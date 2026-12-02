import React from 'react';
import {
  Briefcase,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  AlertOctagon,
  ListChecks,
  FileCheck2,
  GitCommitHorizontal,
  TrendingUp,
} from 'lucide-react';
import { QcManagerStat } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { fmtMoney } from '../../analytics/types';

interface QcManagerExpandedInfoProps {
  manager: QcManagerStat;
}

export default function QcManagerExpandedInfo({ manager }: QcManagerExpandedInfoProps) {
  const { lang } = useLanguage();
  const crm = manager.crmStats;

  if (!crm) {
    return (
      <div className="pt-3 mt-1 border-t border-slate-200/80 dark:border-slate-800 text-xs text-slate-400 text-center py-4">
        {lang === 'uz'
          ? 'Tanlangan filtrlar bo‘yicha menejerning bitimlari haqida ma’lumot topilmadi'
          : 'Нет данных по сделкам и дисциплине менеджера по выбранным фильтрам'}
      </div>
    );
  }

  const totalDeals = Math.max(crm.totalLeads, 1);
  const wonShare = Math.round((crm.wonLeads / totalDeals) * 100);
  const openShare = Math.round((crm.openLeads / totalDeals) * 100);
  const lostShare = Math.max(0, 100 - wonShare - openShare);

  const openTot = Math.max(crm.openLeads, 1);
  const healthyPct = crm.openLeads > 0 ? Math.round((crm.healthyLeads / openTot) * 100) : 100;
  const noTaskPct = crm.openLeads > 0 ? Math.round((crm.noTaskLeads / openTot) * 100) : 0;
  const overduePct = crm.openLeads > 0 ? Math.max(0, 100 - healthyPct - noTaskPct) : 0;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="pt-3 mt-1 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs cursor-default"
    >
      {/* 1. Deals & Funnel */}
      <div className="bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Briefcase size={14} className="text-blue-600 dark:text-blue-400" />
            {lang === 'uz' ? 'Bitimlar va voronka' : 'Сделки и воронка'}
          </span>
          <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60">
            {lang === 'uz' ? 'Konversiya' : 'Конверсия'} {crm.winRate}%
          </span>
        </div>

        {/* Stacked bar: Won / Open / Lost */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {lang === 'uz' ? 'Jami bitimlar:' : 'Всего сделок:'}{' '}
              <strong className="text-slate-800 dark:text-slate-200">{crm.totalLeads}</strong>
            </span>
            <span>
              {lang === 'uz' ? 'Yopilgan:' : 'Закрыто:'}{' '}
              <strong className="text-slate-800 dark:text-slate-200">{crm.closedLeads}</strong>
            </span>
          </div>
          <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden flex">
            {crm.totalLeads > 0 && (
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
              {lang === 'uz' ? 'Muvaffaqiyatli' : 'Успешные'}
            </span>
            <div className="font-bold text-emerald-600 dark:text-emerald-400 text-sm mt-0.5">
              {crm.wonLeads}
            </div>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate" title={fmtMoney(crm.revenue)}>
              {fmtMoney(crm.revenue)}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[10px]">
              <TrendingUp size={11} className="text-blue-500" />
              {lang === 'uz' ? 'Faol (ishda)' : 'Активные'}
            </span>
            <div className="font-bold text-blue-600 dark:text-blue-400 text-sm mt-0.5">
              {crm.openLeads}
            </div>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate" title={fmtMoney(crm.openValue)}>
              {fmtMoney(crm.openValue)}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[10px]">
              <XCircle size={11} className="text-rose-500" />
              {lang === 'uz' ? 'Rad etilgan' : 'Отказы'}
            </span>
            <div className="font-bold text-rose-600 dark:text-rose-400 text-sm mt-0.5">
              {crm.lostLeads}
            </div>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate" title={fmtMoney(crm.lostValue)}>
              {fmtMoney(crm.lostValue)}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[10px]">
              <Clock size={11} className="text-indigo-500" />
              {lang === 'uz' ? 'O‘rt. chek / Sikl' : 'Ср. чек / Цикл'}
            </span>
            <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5 truncate" title={fmtMoney(crm.avgCheck)}>
              {fmtMoney(crm.avgCheck)}
            </div>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
              {crm.avgCycleDays} {lang === 'uz' ? 'kun' : 'дн.'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. CRM Discipline & Tasks */}
      <div className="bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <ListChecks size={14} className="text-amber-600 dark:text-amber-400" />
            {lang === 'uz' ? 'Vazifalar intizomi' : 'Дисциплина и задачи'}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
              crm.noTaskLeads + crm.overdueTasksLeads === 0
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-800/60'
                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-800/60'
            }`}
          >
            {lang === 'uz' ? 'Me’yor' : 'Норма'} {healthyPct}%
          </span>
        </div>

        {/* Open deals health bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {lang === 'uz' ? 'Faol bitimlar holati' : 'Активные сделки по задачам'}
            </span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {crm.openLeads} {lang === 'uz' ? 'ta' : 'шт.'}
            </span>
          </div>
          <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden flex">
            <div style={{ width: `${healthyPct}%` }} className="bg-emerald-500 h-full" />
            <div style={{ width: `${noTaskPct}%` }} className="bg-orange-500 h-full" />
            <div style={{ width: `${overduePct}%` }} className="bg-rose-500 h-full" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div
            className={`rounded-lg p-2 border ${
              crm.noTaskLeads > 0
                ? 'bg-orange-50/90 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800/60'
                : 'bg-white dark:bg-slate-900/70 border-slate-200/60 dark:border-slate-700/50'
            }`}
          >
            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1 text-[10px]">
              <AlertTriangle size={11} className="text-orange-500" />
              {lang === 'uz' ? 'Vazifasiz bitimlar' : 'Без задачи'}
            </span>
            <div
              className={`font-bold text-sm mt-0.5 ${
                crm.noTaskLeads > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {crm.noTaskLeads}
            </div>
            <span className="text-[10px] text-slate-400 block">
              {lang === 'uz' ? 'ochiq bitimlardan' : 'из активных'}
            </span>
          </div>

          <div
            className={`rounded-lg p-2 border ${
              crm.overdueTasksLeads > 0
                ? 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
                : 'bg-white dark:bg-slate-900/70 border-slate-200/60 dark:border-slate-700/50'
            }`}
          >
            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1 text-[10px]">
              <AlertOctagon size={11} className="text-rose-500" />
              {lang === 'uz' ? 'Muddati o‘tgan' : 'Просрочено'}
            </span>
            <div
              className={`font-bold text-sm mt-0.5 ${
                crm.overdueTasksLeads > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {crm.overdueTasksLeads}
            </div>
            <span className="text-[10px] text-slate-400 block">
              {lang === 'uz' ? 'bitimda kechikish' : 'сделок с просрочкой'}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50 col-span-2 flex items-center justify-between gap-2">
            <div>
              <span className="text-slate-400 block text-[10px]">
                {lang === 'uz' ? 'Vazifalar (bajarilgan / jami)' : 'Задачи (выполнено / всего)'}
              </span>
              <div className="font-bold text-slate-800 dark:text-slate-200 text-xs mt-0.5">
                {crm.tasksCompleted} / {crm.tasksTotal}
              </div>
            </div>
            <div className="text-right">
              <span className="text-slate-400 block text-[10px]">
                {lang === 'uz' ? 'Ochiq muddati o‘tgan' : 'Просроч. задач'}
              </span>
              <div className={`font-bold text-xs mt-0.5 ${crm.tasksOverdue > 0 ? 'text-rose-500' : 'text-slate-500'}`}>
                {crm.tasksOverdue}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. CRM Hygiene & Risks */}
      <div className="bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <FileCheck2 size={14} className="text-indigo-600 dark:text-indigo-400" />
            {lang === 'uz' ? 'Yuritish sifati va xatarlar' : 'Качество ведения и риски'}
          </span>
        </div>

        {/* Fields Fill Percent */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">
              {lang === 'uz' ? 'Maydonlar to‘ldirilishi' : 'Заполненность полей'}
            </span>
            <span className="font-bold text-indigo-600 dark:text-indigo-400">
              {crm.fieldsFillPercent}%
            </span>
          </div>
          <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
            <div
              style={{ width: `${Math.min(100, Math.max(0, crm.fieldsFillPercent))}%` }}
              className="bg-indigo-500 h-full rounded-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[10px]">
              <GitCommitHorizontal size={11} className="text-amber-500" />
              {lang === 'uz' ? 'Bosqich sakrashlari' : 'Пропуски этапов'}
            </span>
            <div className={`font-bold text-sm mt-0.5 ${crm.stageSkipsCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'}`}>
              {crm.stageSkipsCount}
            </div>
            <span className="text-[10px] text-slate-400 block">
              {lang === 'uz' ? 'voronkada' : 'перепрыгиваний'}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50">
            <span className="text-slate-400 flex items-center gap-1 text-[10px]">
              <AlertTriangle size={11} className="text-rose-500" />
              {lang === 'uz' ? 'Anomal radlar' : 'Аномальные отказы'}
            </span>
            <div className={`font-bold text-sm mt-0.5 ${crm.anomalyDealsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'}`}>
              {crm.anomalyDealsCount}
            </div>
            <span className="text-[10px] text-slate-400 block">
              {lang === 'uz' ? 'shubhali bitim' : 'сделок с риском'}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/60 dark:border-slate-700/50 col-span-2 flex items-center justify-between gap-2">
            <div>
              <span className="text-slate-400 block text-[10px]">
                {lang === 'uz' ? 'Sifatli qo‘ng‘iroqlar (> 75)' : 'Отличные звонки (> 75)'}
              </span>
              <div className="font-bold text-emerald-600 dark:text-emerald-400 text-xs mt-0.5">
                {manager.highScoreCalls} / {manager.analyzedCalls}
              </div>
            </div>
            <div className="text-right">
              <span className="text-slate-400 block text-[10px]">
                {lang === 'uz' ? 'O‘rt. suhbat' : 'Ср. длит. звонка'}
              </span>
              <div className="font-bold text-slate-700 dark:text-slate-200 text-xs mt-0.5">
                {Math.floor(manager.avgDurationSec / 60)}:{(manager.avgDurationSec % 60).toString().padStart(2, '0')}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
