import React, { useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  TrendingUp,
  XCircle,
  Receipt,
  Clock,
  ListChecks,
  AlertTriangle,
  AlertOctagon,
  CheckSquare,
  FileCheck2,
  Hourglass,
  Headphones,
  Hexagon,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneCall,
  PhoneMissed,
  Timer,
  ShieldAlert,
  DollarSign,
  GitCommitHorizontal,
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

interface KpiCellProps {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  tooltip: string;
  valueClassName?: string;
  bgClassName?: string;
}

function KpiCell({
  icon,
  label,
  value,
  tooltip,
  valueClassName = 'text-slate-800 dark:text-slate-100',
  bgClassName = 'bg-slate-50/60 dark:bg-slate-800/30',
}: KpiCellProps) {
  return (
    <div title={tooltip} className={`rounded-xl px-3 py-2.5 ${bgClassName}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
        <span className="shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className={`font-extrabold text-sm sm:text-base mt-1 truncate ${valueClassName}`}>
        {value}
      </div>
    </div>
  );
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

  const hasRules = (m.calls.rulesCompliance?.length ?? 0) > 0;

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Продажи и воронка */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col gap-4">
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
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {lang === 'uz' ? 'Jami:' : 'Всего:'}{' '}
                <strong className="text-slate-800 dark:text-slate-200">{m.totalLeads}</strong>
              </span>
              <span>
                {lang === 'uz' ? 'Yopilgan:' : 'Закрыто:'}{' '}
                <strong className="text-slate-800 dark:text-slate-200">{m.closedLeads}</strong>
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
              {m.totalLeads > 0 && (
                <>
                  <div
                    style={{ width: `${wonShare}%` }}
                    title={`${lang === 'uz' ? 'Yutilgan' : 'Успешные'}: ${m.wonLeads} (${wonShare}%)`}
                    className="bg-emerald-500 h-full"
                  />
                  <div
                    style={{ width: `${openShare}%` }}
                    title={`${lang === 'uz' ? 'Faol' : 'Активные'}: ${m.openLeads} (${openShare}%)`}
                    className="bg-blue-500 h-full"
                  />
                  <div
                    style={{ width: `${lostShare}%` }}
                    title={`${lang === 'uz' ? 'Radlar' : 'Отказы'}: ${m.lostLeads} (${lostShare}%)`}
                    className="bg-rose-400 h-full"
                  />
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <KpiCell
              icon={<TrendingUp size={13} className="text-emerald-500" />}
              label={lang === 'uz' ? 'Tushum' : 'Выручка'}
              value={fmtMoney(m.revenue)}
              valueClassName="text-emerald-600 dark:text-emerald-400"
              tooltip={
                lang === 'uz'
                  ? 'Tanlangan davrdagi muvaffaqiyatli yopilgan bitimlar summasi'
                  : 'Сумма успешно закрытых сделок за выбранный период'
              }
            />
            <KpiCell
              icon={<CheckCircle2 size={13} className="text-emerald-500" />}
              label={lang === 'uz' ? 'Yutilgan' : 'Успешные'}
              value={m.wonLeads}
              valueClassName="text-emerald-600 dark:text-emerald-400"
              tooltip={
                lang === 'uz'
                  ? 'Muvaffaqiyatli yopilgan bitimlar soni'
                  : 'Количество успешно реализованных сделок'
              }
            />
            <KpiCell
              icon={<Briefcase size={13} className="text-blue-500" />}
              label={lang === 'uz' ? 'Faol' : 'Активные'}
              value={m.openLeads}
              valueClassName="text-blue-600 dark:text-blue-400"
              tooltip={
                lang === 'uz'
                  ? `Jarayondagi ochiq bitimlar (summa: ${fmtMoney(m.openValue)})`
                  : `Открытые сделки в работе (на сумму ${fmtMoney(m.openValue)})`
              }
            />
            <KpiCell
              icon={<XCircle size={13} className="text-rose-500" />}
              label={lang === 'uz' ? 'Radlar' : 'Отказы'}
              value={m.lostLeads}
              valueClassName="text-rose-600 dark:text-rose-400"
              tooltip={
                lang === 'uz'
                  ? 'Rad etilgan (yopilmagan) bitimlar soni'
                  : 'Количество сделок, закрытых в отказ'
              }
            />
            <KpiCell
              icon={<Receipt size={13} className="text-indigo-500" />}
              label={lang === 'uz' ? 'O‘rt. chek' : 'Ср. чек'}
              value={fmtMoney(m.avgCheck)}
              tooltip={
                lang === 'uz'
                  ? 'Yutilgan bitimning o‘rtacha summasi'
                  : 'Средний бюджет успешно закрытой сделки'
              }
            />
            <KpiCell
              icon={<Clock size={13} className="text-slate-500" />}
              label={lang === 'uz' ? 'Sikl' : 'Цикл'}
              value={`${m.avgCycleDays} ${lang === 'uz' ? 'kun' : 'дн.'}`}
              tooltip={
                lang === 'uz'
                  ? 'Bitim yaratilganidan yopilgunigacha o‘rtacha muddat'
                  : 'Среднее время от создания до закрытия сделки'
              }
            />
          </div>
        </div>

        {/* 2. Задачи и дисциплина */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col gap-4">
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
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>{lang === 'uz' ? 'Faol bitimlar holati' : 'Здоровье открытых сделок'}</span>
              <span>
                {m.openLeads} {lang === 'uz' ? 'ta' : 'шт.'}
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
              <div
                style={{ width: `${healthyPct}%` }}
                title={`${lang === 'uz' ? 'Me’yor' : 'Норма'}: ${m.healthyLeads} (${healthyPct}%)`}
                className="bg-emerald-500 h-full"
              />
              <div
                style={{ width: `${noTaskPct}%` }}
                title={`${lang === 'uz' ? 'Vazifasiz' : 'Без задач'}: ${m.noTaskLeads} (${noTaskPct}%)`}
                className="bg-orange-500 h-full"
              />
              <div
                style={{ width: `${overduePct}%` }}
                title={`${lang === 'uz' ? 'Muddati o‘tgan' : 'Просрочено'}: ${m.overdueTasksLeads} (${overduePct}%)`}
                className="bg-rose-500 h-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <KpiCell
              icon={<AlertTriangle size={13} className="text-orange-500" />}
              label={lang === 'uz' ? 'Vazifasiz' : 'Без задач'}
              value={m.noTaskLeads}
              valueClassName={
                m.noTaskLeads > 0
                  ? 'text-orange-600 dark:text-orange-400'
                  : 'text-slate-800 dark:text-slate-100'
              }
              bgClassName={
                m.noTaskLeads > 0
                  ? 'bg-orange-50/70 dark:bg-orange-950/25'
                  : 'bg-slate-50/60 dark:bg-slate-800/30'
              }
              tooltip={
                lang === 'uz'
                  ? 'Faol vazifasi belgilanmagan ochiq bitimlar'
                  : 'Открытые сделки без назначенной активной задачи'
              }
            />
            <KpiCell
              icon={<AlertOctagon size={13} className="text-rose-500" />}
              label={lang === 'uz' ? 'Muddati o‘tgan' : 'Просрочено'}
              value={m.overdueTasksLeads}
              valueClassName={
                m.overdueTasksLeads > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-800 dark:text-slate-100'
              }
              bgClassName={
                m.overdueTasksLeads > 0
                  ? 'bg-rose-50/70 dark:bg-rose-950/25'
                  : 'bg-slate-50/60 dark:bg-slate-800/30'
              }
              tooltip={
                lang === 'uz'
                  ? 'Muddati o‘tgan vazifali ochiq bitimlar'
                  : 'Открытые сделки с просроченными задачами'
              }
            />
            <KpiCell
              icon={<CheckSquare size={13} className="text-emerald-500" />}
              label={lang === 'uz' ? 'Bajarilgan' : 'Выполнено'}
              value={m.tasksCompleted}
              valueClassName="text-emerald-600 dark:text-emerald-400"
              tooltip={
                lang === 'uz'
                  ? 'Tanlangan davrda bajarilgan vazifalar soni'
                  : 'Количество выполненных задач за период'
              }
            />
            <KpiCell
              icon={<ListChecks size={13} className="text-blue-500" />}
              label={lang === 'uz' ? 'Jami vazifa' : 'Всего задач'}
              value={m.tasksTotal}
              tooltip={
                lang === 'uz'
                  ? 'Tanlangan davrdagi jami vazifalar soni'
                  : 'Общее количество задач менеджера за период'
              }
            />
            <KpiCell
              icon={<FileCheck2 size={13} className="text-indigo-500" />}
              label={lang === 'uz' ? 'Maydonlar' : 'Поля'}
              value={`${m.fieldsFillPercent}%`}
              valueClassName="text-indigo-600 dark:text-indigo-400"
              tooltip={
                lang === 'uz'
                  ? 'Bitim kartochkasidagi maydonlarning o‘rtacha to‘ldirilish foizi'
                  : 'Средняя заполненность полей в карточках сделок'
              }
            />
            <KpiCell
              icon={<Hourglass size={13} className="text-amber-500" />}
              label={lang === 'uz' ? 'Harakatsiz' : 'Зависшие'}
              value={m.staleLeads}
              valueClassName={
                m.staleLeads > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-800 dark:text-slate-100'
              }
              tooltip={
                lang === 'uz'
                  ? '14 kundan ortiq harakatsiz turgan ochiq bitimlar'
                  : 'Открытые сделки без движения более 14 дней'
              }
            />
          </div>
        </div>

        {/* 3. Звонки */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col gap-4">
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
                {hasRules && (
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
                {lang === 'uz' ? 'Telefoniya' : 'Телефония'}
              </span>
            )}
          </div>

          {/* 2 compact thin bars side by side */}
          <div className="grid grid-cols-2 gap-3">
            <div
              className="space-y-1.5"
              title={`${lang === 'uz' ? 'Kiruvchi / Chiquvchi' : 'Входящие / Исходящие'}: ${inShare}% / ${outShare}%`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {lang === 'uz' ? 'Kir.' : 'Входящие'}{' '}
                  <strong className="text-blue-600 dark:text-blue-400">{inShare}%</strong>
                </span>
                <span>
                  {lang === 'uz' ? 'Chiq.' : 'Исходящие'}{' '}
                  <strong className="text-indigo-600 dark:text-indigo-400">{outShare}%</strong>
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

            <div
              className="space-y-1.5"
              title={`${lang === 'uz' ? 'Bo‘lib o‘tgan / Javobsiz' : 'Состоялось / Недозвоны'}: ${answerRate}% / ${missedShare}%`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {lang === 'uz' ? 'Bo‘lib o‘t.' : 'Состоялось'}{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">{answerRate}%</strong>
                </span>
                <span>
                  {lang === 'uz' ? 'Javobsiz' : 'Недозвоны'}{' '}
                  <strong className="text-rose-500 dark:text-rose-400">{missedShare}%</strong>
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

          {/* 6 telephony cells (always shown regardless of QC) */}
          <div className="grid grid-cols-3 gap-2.5">
            <KpiCell
              icon={<PhoneIncoming size={13} className="text-blue-500" />}
              label={lang === 'uz' ? 'Kiruvchi' : 'Входящие'}
              value={m.calls.inboundCalls}
              valueClassName="text-blue-600 dark:text-blue-400"
              tooltip={
                lang === 'uz'
                  ? `Kiruvchi qo‘ng‘iroqlar soni (${inShare}%)`
                  : `Количество входящих звонков (${inShare}%)`
              }
            />
            <KpiCell
              icon={<PhoneOutgoing size={13} className="text-indigo-500" />}
              label={lang === 'uz' ? 'Chiquvchi' : 'Исходящие'}
              value={m.calls.outboundCalls}
              valueClassName="text-indigo-600 dark:text-indigo-400"
              tooltip={
                lang === 'uz'
                  ? `Chiquvchi qo‘ng‘iroqlar soni (${outShare}%)`
                  : `Количество исходящих звонков (${outShare}%)`
              }
            />
            <KpiCell
              icon={<PhoneCall size={13} className="text-emerald-500" />}
              label={lang === 'uz' ? 'Bo‘lib o‘tgan' : 'Состоялось'}
              value={answeredCalls}
              valueClassName="text-emerald-600 dark:text-emerald-400"
              tooltip={
                lang === 'uz'
                  ? `Suhbat bo‘lib o‘tgan qo‘ng‘iroqlar (${m.calls.totalCalls} tadan ${answerRate}%)`
                  : `Состоявшиеся разговоры (${answerRate}% из ${m.calls.totalCalls})`
              }
            />
            <KpiCell
              icon={<PhoneMissed size={13} className="text-rose-500" />}
              label={lang === 'uz' ? 'Javobsiz' : 'Недозвоны'}
              value={m.calls.missedCalls}
              valueClassName={
                m.calls.missedCalls > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-800 dark:text-slate-100'
              }
              tooltip={
                lang === 'uz'
                  ? 'Javobsiz va bog‘lanib bo‘lmagan qo‘ng‘iroqlar'
                  : 'Недозвоны и пропущенные звонки'
              }
            />
            <KpiCell
              icon={<Clock size={13} className="text-slate-500" />}
              label={lang === 'uz' ? 'Liniyada' : 'На линии'}
              value={fmtDuration(m.calls.totalDurationSec, lang)}
              tooltip={
                lang === 'uz'
                  ? 'Barcha suhbatlarning umumiy davomiyligi'
                  : 'Суммарная длительность всех разговоров'
              }
            />
            <KpiCell
              icon={<Timer size={13} className="text-slate-500" />}
              label={lang === 'uz' ? 'O‘rt. suhbat' : 'Ср. разговор'}
              value={fmtAvgCall(answeredAvgSec)}
              tooltip={
                lang === 'uz'
                  ? 'Bo‘lib o‘tgan suhbatning o‘rtacha davomiyligi'
                  : 'Средняя длительность состоявшегося разговора'
              }
            />
          </div>

          <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800/80">
            {qcAvailable ? (
              <div className="space-y-2.5">
                <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                  {m.calls.analyzedCalls > 0 && (
                    <>
                      <div
                        style={{ width: `${highShare}%` }}
                        title={`${lang === 'uz' ? 'A’lo (≥75)' : 'Отличные (≥75)'}: ${m.calls.highScoreCalls} (${highShare}%)`}
                        className="bg-emerald-500 h-full"
                      />
                      <div
                        style={{ width: `${mediumShare}%` }}
                        title={`${lang === 'uz' ? 'O‘rta (50–74)' : 'Средние (50–74)'}: ${mediumScoreCalls} (${mediumShare}%)`}
                        className="bg-amber-400 h-full"
                      />
                      <div
                        style={{ width: `${lowShare}%` }}
                        title={`${lang === 'uz' ? 'Xatolar (<50)' : 'Ошибки (<50)'}: ${m.calls.lowScoreCalls} (${lowShare}%)`}
                        className="bg-rose-500 h-full"
                      />
                    </>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div
                    title={lang === 'uz' ? 'Skript qoidalariga rioya qilish darajasi' : 'Соблюдение регламента продаж'}
                    className="rounded-xl px-3 py-2 bg-slate-50/60 dark:bg-slate-800/30"
                  >
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      {lang === 'uz' ? 'Reglament' : 'Регламент'}
                    </span>
                    <span className="font-extrabold text-sm text-emerald-600 dark:text-emerald-400">
                      {m.calls.compliancePercent}%
                    </span>
                  </div>
                  <div
                    title={lang === 'uz' ? 'SI tomonidan baholangan qo‘ng‘iroqlar soni' : 'Количество звонков, оценённых ИИ'}
                    className="rounded-xl px-3 py-2 bg-slate-50/60 dark:bg-slate-800/30"
                  >
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      {lang === 'uz' ? 'Tahlil' : 'Оценено'}
                    </span>
                    <span className="font-extrabold text-sm text-indigo-600 dark:text-indigo-400">
                      {m.calls.analyzedCalls}
                    </span>
                  </div>
                  <div
                    title={lang === 'uz' ? 'Balli 50 dan past qo‘ng‘iroqlar' : 'Звонки с оценкой ниже 50 баллов'}
                    className="rounded-xl px-3 py-2 bg-slate-50/60 dark:bg-slate-800/30"
                  >
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      {lang === 'uz' ? 'Xatolar' : 'Ошибки'}
                    </span>
                    <span className={`font-extrabold text-sm ${m.calls.lowScoreCalls > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-slate-100'}`}>
                      {m.calls.lowScoreCalls}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl px-3 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Lock size={14} className="shrink-0 text-slate-400" />
                <span className="truncate">
                  {lang === 'uz'
                    ? 'SI-baho (0–100) va skript nazorati «Sifat nazorati» modulida'
                    : 'ИИ-оценка (0–100) и чек-лист доступны в «Контроле качества»'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 4. Риски и аномалии */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert size={16} className="text-rose-500" />
              {lang === 'uz' ? 'Xatarlar va anomaliyalar' : 'Риски и аномалии'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <KpiCell
              icon={<XCircle size={13} className="text-rose-500" />}
              label={lang === 'uz' ? 'Radlar' : 'Отказы'}
              value={m.lostLeads}
              valueClassName={
                m.lostLeads > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-800 dark:text-slate-100'
              }
              tooltip={
                lang === 'uz'
                  ? 'Rad etilgan bitimlar soni'
                  : 'Количество сделок, закрытых в отказ'
              }
            />
            <KpiCell
              icon={<DollarSign size={13} className="text-rose-500" />}
              label={lang === 'uz' ? 'Yo‘qotilgan' : 'Упущено'}
              value={fmtMoney(m.lostValue)}
              valueClassName={
                m.lostValue > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-800 dark:text-slate-100'
              }
              tooltip={
                lang === 'uz'
                  ? 'Rad etilgan bitimlar bo‘yicha yo‘qotilgan byudjet'
                  : 'Сумма упущенного бюджета по отказным сделкам'
              }
            />
            <KpiCell
              icon={<GitCommitHorizontal size={13} className="text-amber-500" />}
              label={lang === 'uz' ? 'Sakrashlar' : 'Пропуски'}
              value={m.stageSkipsCount}
              valueClassName={
                m.stageSkipsCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-800 dark:text-slate-100'
              }
              tooltip={
                lang === 'uz'
                  ? 'Voronka bosqichlaridan sakrab o‘tishlar soni'
                  : 'Количество перескоков обязательных этапов воронки'
              }
            />
            <KpiCell
              icon={<Clock size={13} className="text-amber-500" />}
              label={lang === 'uz' ? 'Harakatsiz' : 'Зависшие'}
              value={m.staleLeads}
              valueClassName={
                m.staleLeads > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-800 dark:text-slate-100'
              }
              tooltip={
                lang === 'uz'
                  ? '14 kundan ortiq harakatsiz turgan ochiq bitimlar'
                  : 'Открытые сделки без движения более 14 дней'
              }
            />
          </div>

          <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800/80">
            {anomalyAvailable && m.anomalies ? (
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div
                  title={lang === 'uz' ? 'Shubhali deb topilgan radlar soni' : 'Количество аномальных отказных сделок'}
                  className="rounded-xl px-3 py-2 bg-slate-50/60 dark:bg-slate-800/30"
                >
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    {lang === 'uz' ? 'Anomal' : 'Аномальных'}
                  </span>
                  <span
                    className={`font-extrabold text-sm ${
                      m.anomalies.anomalyDealsCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {m.anomalies.anomalyDealsCount}
                  </span>
                </div>
                <div
                  title={lang === 'uz' ? 'Menejer aybi aniqlangan holatlar' : 'Сделки с выявленной виной менеджера'}
                  className="rounded-xl px-3 py-2 bg-slate-50/60 dark:bg-slate-800/30"
                >
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    {lang === 'uz' ? 'Aybi bilan' : 'По вине'}
                  </span>
                  <span
                    className={`font-extrabold text-sm ${
                      m.anomalies.managerFaultCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {m.anomalies.managerFaultCount}
                  </span>
                </div>
                <div
                  title={lang === 'uz' ? 'Shubhali radlar umumiy summasi' : 'Спорный бюджет по аномальным сделкам'}
                  className="rounded-xl px-3 py-2 bg-slate-50/60 dark:bg-slate-800/30"
                >
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    {lang === 'uz' ? 'Shubhali' : 'Спорно'}
                  </span>
                  <span className="font-extrabold text-sm text-rose-600 dark:text-rose-400 truncate block">
                    {fmtMoney(m.anomalies.anomalyLostValue)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl px-3 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Lock size={14} className="shrink-0 text-slate-400" />
                <span className="truncate">
                  {lang === 'uz'
                    ? 'Shubhali radlar tahlili «Anomal bitimlar» modulida'
                    : 'ИИ-проверка отказов доступна в «Аномальных сделках»'}
                </span>
              </div>
            )}
          </div>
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
