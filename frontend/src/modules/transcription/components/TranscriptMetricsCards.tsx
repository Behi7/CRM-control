import { Bot, Gauge, GitMerge, PauseCircle, Scale, VolumeX } from 'lucide-react';
import type { SpeechMetrics } from '../api/transcriptionApi';

interface TranscriptMetricsCardsProps {
  metrics: SpeechMetrics;
  isUz: boolean;
}

function toPctNumber(val?: number | null): number | null {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  return Math.max(0, Math.min(100, Math.round(val <= 1 ? val * 100 : val)));
}

export default function TranscriptMetricsCards({ metrics, isUz }: TranscriptMetricsCardsProps) {
  const mgrPct = toPctNumber(metrics.talkRatioManager);
  const cliPct = toPctNumber(metrics.talkRatioClient);
  const silencePct = toPctNumber(metrics.silenceRatio);

  const totalTalk = (mgrPct ?? 0) + (cliPct ?? 0);
  const mgrBar = totalTalk > 0 ? Math.round(((mgrPct ?? 0) / totalTalk) * 100) : 50;
  const cliBar = totalTalk > 0 ? 100 - mgrBar : 50;

  const pauseCount = metrics.pauseCount ?? 0;
  const overlapCount = metrics.overlapCount ?? 0;
  const hasOverlaps = overlapCount > 0;
  const ivrSec = metrics.ivrSec != null ? Math.round(metrics.ivrSec) : 0;

  return (
    <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-800/35 border-b border-slate-200/80 dark:border-slate-800 shrink-0 space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {/* Баланс речи */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex flex-col justify-between gap-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <Scale size={13} className="text-indigo-500 shrink-0" />
            <span className="truncate">{isUz ? 'Nutq balansi' : 'Баланс речи'}</span>
          </div>
          <div className="space-y-1">
            <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full bg-indigo-500 transition-all"
                style={{ width: `${mgrBar}%` }}
                title={`${isUz ? 'Menejer' : 'Менеджер'}: ${mgrPct ?? '—'}%`}
              />
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${cliBar}%` }}
                title={`${isUz ? 'Mijoz' : 'Клиент'}: ${cliPct ?? '—'}%`}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-semibold tabular-nums">
              <span className="text-indigo-600 dark:text-indigo-400">
                {isUz ? 'M' : 'М'}: {mgrPct != null ? `${mgrPct}%` : '—'}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {isUz ? 'C' : 'К'}: {cliPct != null ? `${cliPct}%` : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Тишина */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex flex-col justify-between gap-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <VolumeX size={13} className="text-slate-400 shrink-0" />
            <span className="truncate">{isUz ? 'Jimlik' : 'Тишина'}</span>
          </div>
          <div>
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums leading-tight">
              {silencePct != null ? `${silencePct}%` : '—'}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-slate-500">
              {isUz ? 'suhbat ulushi' : 'от разговора'}
            </div>
          </div>
        </div>

        {/* Паузы */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex flex-col justify-between gap-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <PauseCircle size={13} className="text-sky-500 shrink-0" />
            <span className="truncate">{isUz ? 'Pauzalar' : 'Паузы'}</span>
          </div>
          <div>
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums leading-tight">
              {metrics.pauseCount != null ? pauseCount : '—'}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
              {isUz ? 'maks.' : 'макс.'}{' '}
              {metrics.maxPauseSec != null ? `${metrics.maxPauseSec.toFixed(1)} ${isUz ? 's' : 'с'}` : '—'}
            </div>
          </div>
        </div>

        {/* Перебивания */}
        <div
          className={`rounded-xl border px-3 py-2.5 flex flex-col justify-between gap-1 ${
            hasOverlaps
              ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200/80 dark:border-amber-800/60'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <GitMerge
              size={13}
              className={hasOverlaps ? 'text-amber-500 shrink-0' : 'text-slate-400 shrink-0'}
            />
            <span className="truncate">{isUz ? "Bo'lishlar" : 'Перебивания'}</span>
          </div>
          <div>
            <div
              className={`text-base font-semibold tabular-nums leading-tight ${
                hasOverlaps
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {metrics.overlapCount != null ? overlapCount : '—'}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
              {isUz ? 'jami' : 'всего'}{' '}
              {metrics.overlapSec != null ? `${metrics.overlapSec.toFixed(1)} ${isUz ? 's' : 'с'}` : '—'}
            </div>
          </div>
        </div>

        {/* Темп речи */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex flex-col justify-between gap-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <Gauge size={13} className="text-violet-500 shrink-0" />
            <span className="truncate">{isUz ? 'Nutq tezligi' : 'Темп речи'}</span>
          </div>
          <div>
            <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums leading-tight">
              {isUz ? 'M' : 'М'}: {metrics.wpsManager != null ? metrics.wpsManager.toFixed(1) : '—'}
              <span className="text-slate-300 dark:text-slate-600 mx-1">·</span>
              {isUz ? 'C' : 'К'}: {metrics.wpsClient != null ? metrics.wpsClient.toFixed(1) : '—'}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-slate-500">
              {isUz ? "so'z/sek" : 'слов/сек'}
            </div>
          </div>
        </div>

        {/* IVR / Автоответчик */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex flex-col justify-between gap-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <Bot
              size={13}
              className={ivrSec > 0 ? 'text-amber-500 shrink-0' : 'text-slate-400 shrink-0'}
            />
            <span className="truncate">{isUz ? 'IVR / Robot' : 'IVR / Автоответ.'}</span>
          </div>
          <div className="flex items-end justify-between gap-1.5">
            <div
              className={`text-base font-semibold tabular-nums leading-tight ${
                ivrSec > 0
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {ivrSec} {isUz ? 's' : 'с'}
            </div>
            {metrics.diarizationSkipped && (
              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[9px] font-semibold leading-none whitespace-nowrap">
                {isUz ? 'Diar. yo‘q' : 'Без диар.'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
