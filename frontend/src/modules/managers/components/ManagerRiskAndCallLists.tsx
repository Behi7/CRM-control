import React from 'react';
import {
  Lock,
  PhoneIncoming,
  PhoneOutgoing,
  ExternalLink,
} from 'lucide-react';
import {
  ManagerCallItem,
  ManagerAnomalyItem,
  fmtMoney,
  fmtAvgCall,
  fmtDate,
} from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';

function getCallDirectionLabel(dir: string | null | undefined, lang: string) {
  const norm = (dir || '').toLowerCase();
  const isIn = norm.includes('in') || norm.includes('вх');
  return isIn
    ? { isIn: true, label: lang === 'uz' ? 'Kiruvchi' : 'Входящий' }
    : { isIn: false, label: lang === 'uz' ? 'Chiquvchi' : 'Исходящий' };
}

function getCallStatusLabel(status: string, lang: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'completed' || s === 'analyzed' || s === 'done') {
    return lang === 'uz' ? 'Baholangan' : 'Оценён';
  }
  if (s === 'pending' || s === 'processing') {
    return lang === 'uz' ? 'Tahlilda' : 'В обработке';
  }
  if (s === 'missed' || s === 'no_answer') {
    return lang === 'uz' ? 'Javobsiz' : 'Пропущен';
  }
  if (s === 'skipped' || s === 'too_short') {
    return lang === 'uz' ? 'Qisqa' : 'Короткий';
  }
  return lang === 'uz' ? 'Saqlangan' : 'Записан';
}

function getAnomalyMeta(level: string, fault: string, lang: string) {
  const lvl = (level || '').toLowerCase();
  const levelLabel =
    lvl === 'critical' || lvl === 'high'
      ? lang === 'uz' ? 'Kritik' : 'Критический'
      : lvl === 'warning' || lvl === 'medium'
      ? lang === 'uz' ? 'Ogohlantirish' : 'Подозрительный'
      : lang === 'uz' ? 'Past' : 'Низкий';

  const levelCls =
    lvl === 'critical' || lvl === 'high'
      ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
      : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60';

  const f = (fault || '').toLowerCase();
  const faultLabel =
    f === 'yes' || f === 'true' || f === 'high' || f === 'manager'
      ? lang === 'uz' ? 'Menejer aybi' : 'Вина менеджера'
      : f === 'partial' || f === 'medium'
      ? lang === 'uz' ? 'Qisman aybi' : 'Частичная вина'
      : f === 'no' || f === 'false' || f === 'none'
      ? lang === 'uz' ? 'Menejer aybi yo‘q' : 'Без вины менеджера'
      : fault;

  return { levelLabel, levelCls, faultLabel };
}

export function CrmExternalLink({ url, label }: { url: string; label: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/70 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-300 dark:border-blue-800/60 transition-colors"
    >
      <span>AmoCRM</span>
      <ExternalLink size={12} />
    </a>
  );
}

export function CallsTabList({
  calls,
  qcAvailable,
  crmLinkLabel,
}: {
  calls: ManagerCallItem[];
  qcAvailable: boolean;
  crmLinkLabel: string;
}) {
  const { lang } = useLanguage();

  return (
    <div className="space-y-4">
      {!qcAvailable && (
        <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <Lock size={16} className="shrink-0 text-slate-400" />
          <span>
            {lang === 'uz'
              ? 'Qo‘ng‘iroqlarni SI bilan tahlil qilish, ball (0–100) va qisqa mazmun «Sifat nazorati» modulida ochiladi'
              : 'ИИ-оценка звонков (0–100) и краткий итог разговора доступны при подключении модуля «Контроль качества»'}
          </span>
        </div>
      )}

      {calls.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">
          {lang === 'uz' ? 'Qo‘ng‘iroqlar topilmadi' : 'Звонков за выбранный период нет'}
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {calls.map((c) => {
            const dir = getCallDirectionLabel(c.callDirection, lang);
            const score = c.overallScore ?? null;
            return (
              <div key={c.id} className="py-3.5 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                        dir.isIn
                          ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60'
                          : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60'
                      }`}
                    >
                      {dir.isIn ? <PhoneIncoming size={11} /> : <PhoneOutgoing size={11} />}
                      {dir.label}
                    </span>
                    <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                      {c.phone || (lang === 'uz' ? 'Raqam ko‘rsatilmagan' : 'Номер не указан')}
                    </span>
                    <span className="text-xs text-slate-500">{fmtDate(c.callDate, lang, true)}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-semibold">
                      {fmtAvgCall(c.durationSeconds)}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {getCallStatusLabel(c.status, lang)}
                    </span>
                  </div>
                  {c.leadName && (
                    <div className="text-xs text-slate-500">
                      {lang === 'uz' ? 'Bitim:' : 'Сделка:'}{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-300">{c.leadName}</span>
                    </div>
                  )}
                  {qcAvailable && c.summary && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded-lg px-3 py-2 border border-slate-200/60 dark:border-slate-700/50">
                      {c.summary}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {qcAvailable && score !== null && (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border ${
                        score >= 75
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
                          : score >= 50
                          ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60'
                          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
                      }`}
                    >
                      {score} / 100
                    </span>
                  )}
                  {c.crmUrl && <CrmExternalLink url={c.crmUrl} label={crmLinkLabel} />}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AnomaliesTabList({
  anomalies,
  anomalyAvailable,
  crmLinkLabel,
}: {
  anomalies: ManagerAnomalyItem[];
  anomalyAvailable: boolean;
  crmLinkLabel: string;
}) {
  const { lang } = useLanguage();

  if (!anomalyAvailable) {
    return (
      <div className="rounded-xl p-6 bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center text-center gap-2.5">
        <div className="w-10 h-10 rounded-full bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center text-slate-500">
          <Lock size={18} />
        </div>
        <div className="font-bold text-sm text-slate-800 dark:text-slate-100">
          {lang === 'uz' ? '«Anomal bitimlar» moduli ulanmagan' : 'Модуль «Аномальные сделки» не подключён'}
        </div>
        <p className="text-xs text-slate-500 max-w-md">
          {lang === 'uz'
            ? 'Shubhali radlarni tekshirish, haqiqiy sababni aniqlash va menejer aybini baholash ushbu modul ulanganda ko‘rinadi'
            : 'ИИ-проверка честности отказов, выявление реальной причины и оценка вины менеджера будут доступны после подключения модуля'}
        </p>
      </div>
    );
  }

  if (anomalies.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-400">
        {lang === 'uz' ? 'Anomal bitimlar aniqlanmadi' : 'Аномальных сделок за период не выявлено'}
      </div>
    );
  }

  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {anomalies.map((a) => {
        const meta = getAnomalyMeta(a.anomalyLevel, a.managerFault, lang);
        return (
          <div key={a.id} className="py-4 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${meta.levelCls}`}>
                  {meta.levelLabel} ({a.anomalyScore})
                </span>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {meta.faultLabel}
                </span>
                <span className="font-bold text-sm text-slate-900 dark:text-slate-100">{a.leadName}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 dark:bg-slate-800/50 rounded-lg px-3 py-2">
                  <span className="text-slate-400 block text-[11px]">
                    {lang === 'uz' ? 'Ko‘rsatilgan sabab:' : 'Заявленная причина:'}
                  </span>
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {a.statedLossReason || '—'}
                  </span>
                </div>
                <div className="bg-rose-50/60 dark:bg-rose-950/20 rounded-lg px-3 py-2 border border-rose-200/50 dark:border-rose-900/40">
                  <span className="text-rose-500 block text-[11px]">
                    {lang === 'uz' ? 'Haqiqiy sabab (SI):' : 'Реальная причина (ИИ):'}
                  </span>
                  <span className="font-medium text-slate-800 dark:text-slate-100">
                    {a.realLossReason || '—'}
                  </span>
                </div>
              </div>

              {a.forensicSummary && (
                <p className="text-xs text-slate-600 dark:text-slate-300">{a.forensicSummary}</p>
              )}
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <span className="font-extrabold text-sm text-rose-600 dark:text-rose-400">
                {fmtMoney(a.price)}
              </span>
              <CrmExternalLink url={a.crmUrl} label={crmLinkLabel} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
