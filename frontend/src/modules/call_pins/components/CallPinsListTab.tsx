import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Loader2,
  PhoneIncoming,
  PhoneOutgoing,
  RefreshCw,
  Search,
  Send,
  SkipForward,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { callPinsApi, type CallPinItem } from '../api/callPins.api';

interface CallPinsListTabProps {
  accountId: number;
}

const DEFAULT_FIELD_LABELS: Record<string, { ru: string; uz: string }> = {
  request: { ru: 'Запрос / потребность', uz: "So'rov / ehtiyoj" },
  location: { ru: 'Район / локация', uz: 'Tuman / lokatsiya' },
  doctor_branch: { ru: 'Врач / филиал', uz: 'Shifokor / filial' },
  decision_maker: { ru: 'ЛПР / компания', uz: 'Qaror qabul qiluvchi' },
  budget_terms: { ru: 'Бюджет / условия', uz: 'Byudjet / shartlar' },
  objections: { ru: 'Возражения', uz: "E'tirozlar" },
  agreements: { ru: 'Договорённости', uz: 'Kelishuvlar' },
  next_step: { ru: 'Следующий шаг', uz: 'Keyingi qadam' },
  next_step_date: { ru: 'Дата / срок', uz: 'Sana / muddat' },
};

function formatDuration(sec?: number | null): string {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export default function CallPinsListTab({ accountId }: CallPinsListTabProps) {
  const { lang } = useLanguage();
  const qc = useQueryClient();
  const isUz = lang === 'uz';

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [expandedNotes, setExpandedNotes] = useState<Record<number, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const listQuery = useQuery({
    queryKey: ['call-pins-list', accountId, statusFilter, search, page],
    queryFn: () =>
      callPinsApi.listPins(accountId, {
        status: statusFilter,
        search,
        page,
        pageSize: 20,
      }),
    enabled: !!accountId,
  });

  const regenMut = useMutation({
    mutationFn: (callId: number) => callPinsApi.generatePin(accountId, callId, { force: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['call-pins-list', accountId] });
      setFeedback({
        type: 'ok',
        text: isUz ? 'AI-Xulosa qayta yaratildi' : 'Закреп успешно пересоздан',
      });
      setTimeout(() => setFeedback(null), 3500);
    },
    onError: (e: any) => {
      setFeedback({
        type: 'err',
        text: e?.message || (isUz ? 'Qayta yaratishda xatolik' : 'Ошибка пересоздания'),
      });
    },
  });

  const pushMut = useMutation({
    mutationFn: (pinId: number) => callPinsApi.pushPin(accountId, pinId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['call-pins-list', accountId] });
      setFeedback({
        type: 'ok',
        text: isUz ? 'CRM navbatiga yuborildi' : 'Поставлено в очередь отправки в AmoCRM',
      });
      setTimeout(() => setFeedback(null), 3500);
    },
    onError: (e: any) => {
      setFeedback({
        type: 'err',
        text: e?.message || (isUz ? 'CRMga yuborishda xatolik' : 'Ошибка отправки в CRM'),
      });
    },
  });

  const items = listQuery.data?.items || [];
  const total = listQuery.data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / 20));

  const statusBadge = (status: string) => {
    const map: Record<string, { cls: string; label: string; icon: React.ReactNode }> = {
      completed: {
        cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
        label: isUz ? 'Tayyor' : 'Готово',
        icon: <CheckCircle2 size={12} />,
      },
      skipped: {
        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
        label: isUz ? "O'tkazib yuborildi" : 'Пропущен',
        icon: <SkipForward size={12} />,
      },
      error: {
        cls: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
        label: isUz ? 'Xatolik' : 'Ошибка',
        icon: <AlertCircle size={12} />,
      },
      processing: {
        cls: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
        label: isUz ? 'Ishlanmoqda' : 'В обработке',
        icon: <Loader2 size={12} className="animate-spin" />,
      },
      pending: {
        cls: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
        label: isUz ? 'Navbatda' : 'Ожидает',
        icon: <Clock size={12} />,
      },
    };
    const spec = map[status] || map.pending;
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${spec.cls}`}>
        {spec.icon}
        <span>{spec.label}</span>
      </span>
    );
  };

  const outboxBadge = (pin: CallPinItem) => {
    const st = pin.outboxStatus;
    if (!st && !pin.externalNoteId) return null;
    const cls =
      st === 'sent'
        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
        : st === 'failed'
        ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    const label =
      st === 'sent'
        ? `CRM: ${isUz ? 'Yuborildi' : 'Записано'}${pin.externalNoteId ? ` #${pin.externalNoteId}` : ''}`
        : st === 'failed'
        ? `CRM: ${isUz ? 'Xato' : 'Ошибка'}`
        : st === 'retry'
        ? `CRM: ${isUz ? 'Qayta urinish' : 'Повтор'}`
        : `CRM: ${isUz ? 'Navbatda' : 'В очереди'}`;
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${cls}`}>
        <Send size={11} />
        <span>{label}</span>
      </span>
    );
  };

  const statuses = [
    { id: 'all', label: isUz ? 'Barchasi' : 'Все' },
    { id: 'completed', label: isUz ? 'Tayyor' : 'Готовые' },
    { id: 'skipped', label: isUz ? "O'tkazilgan" : 'Пропущенные' },
    { id: 'error', label: isUz ? 'Xatolar' : 'Ошибки' },
    { id: 'pending', label: isUz ? 'Navbatda' : 'В очереди' },
  ];

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {statuses.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setStatusFilter(s.id);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                statusFilter === s.id
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={isUz ? 'Bitim ID yoki sarlavha...' : 'ID сделки или заголовок...'}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <button
            type="button"
            onClick={() => listQuery.refetch()}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title={isUz ? 'Yangilash' : 'Обновить'}
          >
            <RefreshCw size={14} className={listQuery.isFetching ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* List */}
      {listQuery.isLoading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex items-center justify-center gap-2 text-slate-500">
          <Loader2 size={20} className="animate-spin text-emerald-600" />
          <span className="text-sm">{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
          <FileText size={32} className="mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            {isUz ? 'Hozircha AI-Xulosalar yo‘q' : 'Пока нет AI-Закрепов'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isUz
              ? 'Webhook ulangandan keyin har bir mazmunli qo‘ng‘iroq bo‘yicha kartochka shu yerda paydo bo‘ladi.'
              : 'После подключения вебхука карточки по содержательным звонкам будут появляться здесь автоматически.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((pin) => {
            const fields = pin.pinData?.fields || {};
            const customExtracted = Array.isArray(pin.pinData?.custom_extracted)
              ? pin.pinData!.custom_extracted!.filter((x) => x && x.label && x.value)
              : [];
            const isExpanded = !!expandedNotes[pin.id];
            const dateStr = pin.callDate
              ? new Date(pin.callDate).toLocaleString(isUz ? 'uz-UZ' : 'ru-RU')
              : new Date(pin.createdAt).toLocaleString(isUz ? 'uz-UZ' : 'ru-RU');

            return (
              <div
                key={pin.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 shadow-2xs"
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {statusBadge(pin.status)}
                      {pin.language && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          {pin.language}
                        </span>
                      )}
                      {outboxBadge(pin)}
                      {pin.aiModel && (
                        <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                          {pin.aiModel}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                      {pin.title || (isUz ? "Qo'ng'iroq natijasi" : 'Итоги звонка')}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        {pin.callDirection === 'in' ? <PhoneIncoming size={12} /> : <PhoneOutgoing size={12} />}
                        {pin.callDirection === 'in'
                          ? isUz ? 'Kiruvchi' : 'Входящий'
                          : isUz ? 'Chiquvchi' : 'Исходящий'}
                      </span>
                      <span>{formatDuration(pin.callDurationSec)}</span>
                      <span>{dateStr}</span>
                      {(pin.leadName || pin.leadExternalId) && (
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {isUz ? 'Bitim' : 'Сделка'}: {pin.leadName || `#${pin.leadExternalId}`}
                          {pin.leadExternalId ? ` (${pin.leadExternalId})` : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {pin.callId && (
                      <button
                        type="button"
                        disabled={regenMut.isPending}
                        onClick={() => regenMut.mutate(pin.callId!)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={13} className={regenMut.isPending && regenMut.variables === pin.callId ? 'animate-spin' : ''} />
                        <span>{isUz ? 'Qayta yaratish' : 'Пересоздать'}</span>
                      </button>
                    )}
                    {pin.formattedNote && pin.leadId && (
                      <button
                        type="button"
                        disabled={pushMut.isPending}
                        onClick={() => pushMut.mutate(pin.id)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Send size={13} />
                        <span>
                          {pin.outboxStatus === 'sent'
                            ? isUz ? 'Qayta yuborish' : 'Переотправить'
                            : isUz ? 'CRMga yuborish' : 'Отправить в CRM'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Error or skip reason */}
                {pin.errorMessage && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300">
                    {pin.errorMessage}
                  </div>
                )}
                {pin.status === 'skipped' && pin.skipReason && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                    {isUz ? 'Sabab' : 'Причина пропуска'}: {pin.skipReason}
                  </div>
                )}

                {/* Summary */}
                {pin.pinData?.summary && (
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-200/70 dark:border-slate-700/50">
                    {pin.pinData.summary}
                  </p>
                )}

                {/* Structured fields */}
                {(Object.values(fields).some((v) => v && String(v).trim()) || customExtracted.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {Object.entries(fields).map(([key, val]) => {
                      if (!val || !String(val).trim()) return null;
                      const lbl = DEFAULT_FIELD_LABELS[key]?.[isUz ? 'uz' : 'ru'] || key;
                      return (
                        <div
                          key={key}
                          className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-700/60 bg-slate-50/70 dark:bg-slate-800/40"
                        >
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {lbl}
                          </div>
                          <div className="text-xs text-slate-800 dark:text-slate-100 mt-0.5 leading-snug">
                            {String(val)}
                          </div>
                        </div>
                      );
                    })}
                    {customExtracted.map((item, idx) => (
                      <div
                        key={`ext-${idx}`}
                        className="p-2.5 rounded-xl border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/30"
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                          {item.label}
                        </div>
                        <div className="text-xs text-slate-800 dark:text-slate-100 mt-0.5 leading-snug">
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Collapsible AmoCRM exact note preview */}
                {pin.formattedNote && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setExpandedNotes((prev) => ({ ...prev, [pin.id]: !prev[pin.id] }))}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 flex items-center gap-1 cursor-pointer"
                    >
                      {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      <span>{isUz ? 'AmoCRM eslatma matni' : 'Текст примечания в AmoCRM'}</span>
                    </button>
                    {isExpanded && (
                      <pre className="mt-2 p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] leading-relaxed whitespace-pre-wrap font-mono overflow-x-auto border border-slate-700">
                        {pin.formattedNote}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {isUz ? `Jami: ${total}` : `Всего: ${total}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              {isUz ? 'Oldingi' : 'Назад'}
            </button>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              {isUz ? 'Keyingi' : 'Вперёд'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
