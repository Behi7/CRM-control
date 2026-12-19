import { useQuery } from '@tanstack/react-query';
import { RefreshCw, CheckCircle2, XCircle, MinusCircle } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { telegramBotsApi } from '../api/telegramBots.api';

interface DeliveryLogsSectionProps {
  accountId: number;
}

export default function DeliveryLogsSection({ accountId }: DeliveryLogsSectionProps) {
  const { lang } = useLanguage();
  const logsQuery = useQuery({
    queryKey: ['tg-logs', accountId],
    queryFn: () => telegramBotsApi.listLogs(accountId, 100),
    enabled: !!accountId,
  });

  const logs = logsQuery.data || [];

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {lang === 'uz' ? 'Yuborish jurnali' : 'Журнал отправок'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'uz' ? 'Oxirgi 100 ta yetkazib berish urinishi' : 'Последние 100 попыток отправки карточек'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => logsQuery.refetch()}
          className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw size={13} className={logsQuery.isFetching ? 'animate-spin' : ''} />
          <span>{lang === 'uz' ? 'Yangilash' : 'Обновить'}</span>
        </button>
      </div>

      {logs.length === 0 ? (
        <div className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
          {lang === 'uz' ? 'Hozircha yuborishlar yo‘q' : 'Отправок пока нет'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Vaqt' : 'Время'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Menejer' : 'Менеджер'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Hisobot sanasi' : 'Дата отчёта'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Mavzu' : 'Топик'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Manba' : 'Источник'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Status' : 'Статус'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Kartochka' : 'Карточек'}</th>
                <th className="py-2 font-semibold">{lang === 'uz' ? 'Xato' : 'Ошибка'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {logs.map((row) => (
                <tr key={row.id} className="text-slate-700 dark:text-slate-200">
                  <td className="py-2.5 pr-3 whitespace-nowrap text-slate-500">
                    {row.createdAt ? new Date(row.createdAt).toLocaleString() : '—'}
                  </td>
                  <td className="py-2.5 pr-3 font-medium">{row.managerName || '—'}</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">{row.reportDate}</td>
                  <td className="py-2.5 pr-3">{row.topicName || '—'}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        row.triggerSource === 'test'
                          ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {row.triggerSource}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    {row.status === 'sent' && (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                        <CheckCircle2 size={13} />
                        {lang === 'uz' ? 'Yuborildi' : 'Отправлено'}
                      </span>
                    )}
                    {row.status === 'failed' && (
                      <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                        <XCircle size={13} />
                        {lang === 'uz' ? 'Xato' : 'Ошибка'}
                      </span>
                    )}
                    {row.status === 'skipped' && (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                        <MinusCircle size={13} />
                        {lang === 'uz' ? 'O‘tkazildi' : 'Пропущено'}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">{row.cardsCount}</td>
                  <td className="py-2.5 text-rose-600 dark:text-rose-400 max-w-[260px] truncate" title={row.errorMessage || ''}>
                    {row.errorMessage || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
