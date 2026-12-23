import type { SpeechMetrics } from '../api/transcriptionApi';

interface TranscriptMetricsCardsProps {
  metrics: SpeechMetrics;
  isUz: boolean;
}

function toPct(val?: number | null): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const normalized = Math.max(0, Math.min(100, Math.round(val <= 1 ? val * 100 : val)));
  return `${normalized}%`;
}

export default function TranscriptMetricsCards({ metrics, isUz }: TranscriptMetricsCardsProps) {
  const items: Array<{ label: string; value: string }> = [
    {
      label: isUz ? 'Menejer / Mijoz' : 'Менеджер / Клиент',
      value: `${toPct(metrics.talkRatioManager)} / ${toPct(metrics.talkRatioClient)}`,
    },
    {
      label: isUz ? 'Jimlik' : 'Тишина',
      value: toPct(metrics.silenceRatio),
    },
    {
      label: isUz ? 'Pauzalar' : 'Паузы',
      value:
        metrics.pauseCount != null
          ? `${metrics.pauseCount}${metrics.maxPauseSec != null ? ` (${isUz ? 'maks.' : 'макс.'} ${metrics.maxPauseSec.toFixed(1)} ${isUz ? 's' : 'с'})` : ''}`
          : '—',
    },
    {
      label: isUz ? "Bo'lishlar" : 'Перебивания',
      value:
        metrics.overlapCount != null
          ? `${metrics.overlapCount}${metrics.overlapSec != null ? ` (${metrics.overlapSec.toFixed(1)} ${isUz ? 's' : 'с'})` : ''}`
          : '—',
    },
    {
      label: isUz ? 'Nutq tezligi' : 'Темп речи',
      value: `${metrics.wpsManager != null ? metrics.wpsManager.toFixed(1) : '—'} / ${metrics.wpsClient != null ? metrics.wpsClient.toFixed(1) : '—'} ${isUz ? "so'z/s" : 'сл/с'}`,
    },
    {
      label: 'IVR',
      value: `${metrics.ivrSec != null ? Math.round(metrics.ivrSec) : 0} ${isUz ? 's' : 'с'}${metrics.diarizationSkipped ? (isUz ? ' · diar. yo‘q' : ' · без диар.') : ''}`,
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">{item.label}</div>
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
            {item.value}
          </div>
        </div>
      ))}
    </div>
  );
}
