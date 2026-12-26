import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  FileText,
  Info,
  Loader2,
  Mic,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  RefreshCw,
  Send,
  SkipForward,
  Wand2,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { callPinsApi, type CallPinItem, type CallPinTemplateField } from '../api/callPins.api';

interface CallPinsListTabProps {
  accountId: number;
  templateFields?: CallPinTemplateField[];
  dateFrom?: string;
  dateTo?: string;
  pipelineId?: number;
  managerIds?: number[];
  dealStatus?: string;
  tagIds?: number[];
  statusFilter: string;
  search: string;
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

const FIELD_REASON_LABELS: Record<string, { ru: string; uz: string }> = {
  already_filled_in_crm: {
    ru: 'уже заполнено в CRM',
    uz: "CRMda allaqachon to'ldirilgan",
  },
  not_mentioned_in_call: {
    ru: 'не упомянуто в звонке',
    uz: "qo'ng'iroqda aytilmagan",
  },
  already_contains_value: {
    ru: 'уже содержится',
    uz: 'allaqachon mavjud',
  },
  field_archived_or_unsupported: {
    ru: 'поле архивировано',
    uz: 'maydon arxivlangan',
  },
  invalid_enum_value: {
    ru: 'нет совпадения в списке',
    uz: "ro'yxatda mos qiymat yo'q",
  },
  invalid_url: {
    ru: 'некорректный URL',
    uz: "noto'g'ri URL",
  },
  not_meaningful: {
    ru: 'незначащий звонок',
    uz: "mazmunsiz qo'ng'iroq",
  },
};

const SKIP_REASON_LABELS: Record<string, { ru: string; uz: string }> = {
  not_meaningful: {
    ru: 'Короткий или несодержательный звонок',
    uz: "Qisqa yoki mazmunsiz qo'ng'iroq",
  },
  no_recording_url: {
    ru: 'Нет записи разговора',
    uz: "Qo'ng'iroq yozuvi mavjud emas",
  },
  transcript_completed_empty: {
    ru: 'В записи не обнаружена речь',
    uz: 'Yozuvda nutq aniqlanmadi',
  },
};

function looksLikeRawCodeOrError(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^[a-z0-9_]+$/i.test(t)) return true;
  if (/^transcript_[a-z_]+/i.test(t)) return true;
  if (
    /(HTTP\s+\d{3}|Traceback|Exception|Error:|Errno|timeout|ECONN|outbox|SQL|psycopg|sqlalchemy|KeyError|ValueError|TypeError|AttributeError)/i.test(
      t
    )
  ) {
    return true;
  }
  return false;
}

function formatSkipReasonForUser(skipReason: string | null | undefined, isUz: boolean): string {
  const fallback = isUz ? "Qo'ng'iroq o'tkazib yuborildi" : 'Звонок пропущен';
  if (!skipReason) return fallback;
  const key = skipReason.trim();
  if (!key) return fallback;
  const mapped = SKIP_REASON_LABELS[key];
  if (mapped) return mapped[isUz ? 'uz' : 'ru'];
  if (key.startsWith('transcript_')) {
    return isUz ? 'Suhbat matni mavjud emas' : 'Не удалось получить текст разговора';
  }
  if (!looksLikeRawCodeOrError(key) && /\s/.test(key)) {
    return key;
  }
  return fallback;
}

function sanitizeErrorForUser(
  rawError: string | null | undefined,
  kind: 'note' | 'fields',
  isUz: boolean
): string {
  if (kind === 'fields') {
    return isUz
      ? "Bitim maydonlarini yangilab bo'lmadi"
      : 'Не удалось обновить поля сделки';
  }
  const lower = (rawError || '').toLowerCase();
  if (lower.includes('outbox') || lower.includes('crm') || lower.includes('amocrm') || lower.includes('http')) {
    return isUz
      ? "CRMga eslatma yuborib bo'lmadi"
      : 'Не удалось отправить примечание в CRM';
  }
  return isUz
    ? "Qo'ng'iroqni qayta ishlab bo'lmadi"
    : 'Не удалось обработать звонок';
}

function hasFieldValue(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

function formatFieldValue(val: unknown, isUz: boolean): string {
  if (!hasFieldValue(val)) return '—';
  if (Array.isArray(val)) return val.map((x) => String(x)).join(', ');
  if (typeof val === 'boolean') return val ? (isUz ? 'Ha' : 'Да') : (isUz ? "Yo'q" : 'Нет');
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

function formatDuration(sec?: number | null): string {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export default function CallPinsListTab({
  accountId,
  templateFields,
  dateFrom,
  dateTo,
  pipelineId,
  managerIds,
  dealStatus,
  tagIds,
  statusFilter,
  search,
}: CallPinsListTabProps) {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const qc = useQueryClient();
  const isUz = lang === 'uz';
  const isAdmin = role === 'admin';

  const [page, setPage] = useState<number>(1);
  const [expandedNotes, setExpandedNotes] = useState<Record<number, boolean>>({});
  const [expandedUnmentioned, setExpandedUnmentioned] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'info' | 'warn' | 'err'; text: string } | null>(null);

  const feedbackTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const managerKey = managerIds && managerIds.length > 0 ? managerIds.join(',') : '';
  const tagKey = tagIds && tagIds.length > 0 ? tagIds.join(',') : '';

  const clearFeedbackTimer = () => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  };

  const clearCopiedTimer = () => {
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
  };

  const showFeedback = (type: 'ok' | 'info' | 'warn' | 'err', text: string, autoClearMs?: number) => {
    clearFeedbackTimer();
    setFeedback({ type, text });
    if (autoClearMs && autoClearMs > 0) {
      feedbackTimerRef.current = window.setTimeout(() => {
        setFeedback(null);
        feedbackTimerRef.current = null;
      }, autoClearMs);
    }
  };

  useEffect(() => {
    return () => {
      clearFeedbackTimer();
      clearCopiedTimer();
    };
  }, []);

  useEffect(() => {
    clearFeedbackTimer();
    clearCopiedTimer();
    setPage(1);
    setExpandedNotes({});
    setExpandedUnmentioned({});
    setCopiedId(null);
    setFeedback(null);
  }, [accountId]);

  useEffect(() => {
    setPage(1);
  }, [dateFrom, dateTo, pipelineId, managerKey, dealStatus, tagKey, statusFilter, search]);

  const customFieldLabels = useMemo(() => {
    const map = new Map<string, string>();
    if (!templateFields?.length) return map;
    for (const f of templateFields) {
      if (f.key && f.label) {
        map.set(f.key, f.label);
      }
    }
    return map;
  }, [templateFields]);

  const listQuery = useQuery({
    queryKey: [
      'call-pins-list',
      accountId,
      statusFilter,
      search,
      dateFrom,
      dateTo,
      pipelineId,
      managerKey,
      dealStatus,
      tagKey,
      page,
    ],
    queryFn: () =>
      callPinsApi.listPins(accountId, {
        status: statusFilter,
        search,
        dateFrom,
        dateTo,
        pipelineId,
        managers: managerIds && managerIds.length > 0 ? managerIds : undefined,
        dealStatus,
        tags: tagIds && tagIds.length > 0 ? tagIds : undefined,
        page,
        pageSize: 20,
      }),
    enabled: !!accountId,
    refetchInterval: (query) => {
      const list = query.state.data?.items;
      if (!list?.length) return false;
      const hasActive = list.some(
        (item) =>
          item.status === 'pending' ||
          item.status === 'processing' ||
          item.outboxStatus === 'pending' ||
          item.outboxStatus === 'processing' ||
          item.fieldsOutboxStatus === 'pending' ||
          item.fieldsOutboxStatus === 'processing'
      );
      return hasActive ? 5000 : false;
    },
  });

  const regenMut = useMutation({
    mutationFn: (callId: number) => callPinsApi.generatePin(accountId, callId, { force: true }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['call-pins-list', accountId] });
      const status = res?.pin?.status;
      if (!res?.ok || status === 'error') {
        showFeedback(
          'err',
          res?.pin?.errorMessage ||
            (isUz ? 'Xulosa yaratishda xatolik' : 'Ошибка генерации итога')
        );
      } else if (status === 'completed') {
        showFeedback(
          'ok',
          isUz ? 'Xulosa qayta yaratildi' : 'Итог звонка успешно пересоздан',
          3500
        );
      } else if (status === 'skipped') {
        const reason = res.pin?.skipReason;
        showFeedback(
          'info',
          reason
            ? `${isUz ? "O'tkazib yuborildi" : 'Пропущено'}: ${reason}`
            : isUz
              ? "Qo'ng'iroq o'tkazib yuborildi"
              : 'Звонок пропущен',
          5000
        );
      } else if (status === 'pending' || status === 'processing') {
        showFeedback(
          'warn',
          isUz
            ? 'Xulosa navbatga qo‘yildi (transkript kutilmoqda)'
            : 'Поставлено в очередь (ожидание обработки или транскрипта)',
          4500
        );
      } else {
        showFeedback(
          'info',
          isUz ? 'Holat yangilandi' : 'Статус итога обновлён',
          3500
        );
      }
    },
    onError: (e: any) => {
      showFeedback(
        'err',
        e?.message || (isUz ? 'Qayta yaratishda xatolik' : 'Ошибка пересоздания')
      );
    },
  });

  const pushMut = useMutation({
    mutationFn: (pinId: number) => callPinsApi.pushPin(accountId, pinId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['call-pins-list', accountId] });
      showFeedback(
        'ok',
        isUz ? 'CRM navbatiga yuborildi' : 'Поставлено в очередь отправки в AmoCRM',
        3500
      );
    },
    onError: (e: any) => {
      showFeedback(
        'err',
        isAdmin && e?.message
          ? e.message
          : isUz
            ? "CRMga yuborib bo'lmadi"
            : 'Не удалось отправить примечание в CRM'
      );
    },
  });

  const pushFieldsMut = useMutation({
    mutationFn: ({ pinId, forceOverwrite }: { pinId: number; forceOverwrite: boolean }) =>
      callPinsApi.pushPinFields(accountId, pinId, { forceOverwrite }),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['call-pins-list', accountId] });
      showFeedback(
        'ok',
        vars.forceOverwrite
          ? isUz
            ? "Maydonlarni qayta yozish CRM navbatiga yuborildi"
            : 'Перезапись полей поставлена в очередь AmoCRM'
          : isUz
            ? "Maydonlarni qo'llash CRM navbatiga yuborildi"
            : 'Применение полей поставлено в очередь AmoCRM',
        3500
      );
    },
    onError: (e: any) => {
      showFeedback(
        'err',
        isAdmin && e?.message
          ? e.message
          : isUz
            ? "Bitim maydonlarini yangilab bo'lmadi"
            : 'Не удалось обновить поля сделки'
      );
    },
  });

  const handleForceOverwriteFields = (pinId: number) => {
    const msg = isUz
      ? "CRMda allaqachon to'ldirilgan maydonlar qo'ng'iroqdan olingan qiymatlar bilan qayta yoziladi. Davom etilsinmi?"
      : 'Поля, уже заполненные в CRM, будут перезаписаны значениями из звонка. Продолжить?';
    if (!window.confirm(msg)) return;
    pushFieldsMut.mutate({ pinId, forceOverwrite: true });
  };

  const handleCopyNote = async (pin: CallPinItem) => {
    if (!pin.formattedNote) return;
    try {
      await navigator.clipboard.writeText(pin.formattedNote);
      setCopiedId(pin.id);
      clearCopiedTimer();
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedId((prev) => (prev === pin.id ? null : prev));
        copiedTimerRef.current = null;
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const items = listQuery.data?.items || [];
  const total = listQuery.data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / 20));

  const statusBadge = (status: string) => {
    const map: Record<string, { cls: string; label: string; icon: React.ReactNode }> = {
      completed: {
        cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70',
        label: isUz ? 'Tayyor' : 'Готово',
        icon: <CheckCircle2 size={12} />,
      },
      skipped: {
        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700',
        label: isUz ? "O'tkazildi" : 'Пропущен',
        icon: <SkipForward size={12} />,
      },
      error: {
        cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/70',
        label: isUz ? 'Xatolik' : 'Ошибка',
        icon: <AlertCircle size={12} />,
      },
      processing: {
        cls: 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/70',
        label: isUz ? 'Ishlanmoqda' : 'В обработке',
        icon: <Loader2 size={12} className="animate-spin" />,
      },
      pending: {
        cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/70',
        label: isUz ? 'Navbatda' : 'Ожидает',
        icon: <Clock size={12} />,
      },
    };
    const spec = map[status] || map.pending;
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border ${spec.cls}`}>
        {spec.icon}
        <span>{spec.label}</span>
      </span>
    );
  };

  const outboxBadge = (pin: CallPinItem) => {
    const st = pin.outboxStatus || (pin.externalNoteId ? 'sent' : null);
    if (!st) return null;
    const cls =
      st === 'sent'
        ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200/80 dark:border-sky-800/70'
        : st === 'ambiguous'
        ? 'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 border-orange-200/80 dark:border-orange-800/70'
        : st === 'failed'
        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/70'
        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/70';
    const label =
      st === 'sent'
        ? `${isUz ? 'CRM: Yuborildi' : 'CRM: Записано'}${isAdmin && pin.externalNoteId ? ` #${pin.externalNoteId}` : ''}`
        : st === 'ambiguous'
        ? isUz ? 'CRM: Tekshirish kerak' : 'CRM: Требует проверки'
        : st === 'failed'
        ? isUz ? 'CRM: Xato' : 'CRM: Ошибка'
        : st === 'retry'
        ? isUz ? 'CRM: Qayta urinish' : 'CRM: Повтор'
        : isUz ? 'CRM: Navbatda' : 'CRM: В очереди';
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border tabular-nums ${cls}`}>
        <Send size={11} />
        <span>{label}</span>
      </span>
    );
  };

  const fieldsOverallBadge = (status?: string | null) => {
    if (!status || status === 'not_applicable') return null;
    const map: Record<string, { cls: string; label: string }> = {
      sent: {
        cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70',
        label: isUz ? 'Yuborildi' : 'Записано',
      },
      pending: {
        cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/70',
        label: isUz ? 'Navbatda' : 'В очереди',
      },
      processing: {
        cls: 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/70',
        label: isUz ? 'Ishlanmoqda' : 'В обработке',
      },
      skipped: {
        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700',
        label: isUz ? "O'tkazildi" : 'Пропущено',
      },
      failed: {
        cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/70',
        label: isUz ? 'Xatolik' : 'Ошибка',
      },
    };
    const spec = map[status];
    if (!spec) {
      if (!isAdmin) return null;
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700">
          {status}
        </span>
      );
    }
    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${spec.cls}`}>
        {spec.label}
      </span>
    );
  };

  const fieldItemStatusBadge = (status: string) => {
    const map: Record<string, { cls: string; label: string }> = {
      sent: {
        cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70',
        label: isUz ? 'yozildi' : 'записано',
      },
      queued: {
        cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/70',
        label: isUz ? 'navbatda' : 'в очереди',
      },
      skipped: {
        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700',
        label: isUz ? "o'tkazildi" : 'пропущено',
      },
      error: {
        cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/70',
        label: isUz ? 'xatolik' : 'ошибка',
      },
    };
    const spec = map[status] || map.skipped;
    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border shrink-0 ${spec.cls}`}>
        {spec.label}
      </span>
    );
  };

  return (
    <section className="ui-card overflow-hidden">
      {/* Compact Feed Header (filters live in shared FilterBar above) */}
      <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <PhoneCall size={16} className="text-slate-500 dark:text-slate-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isUz ? 'Xulosalar lentasi' : 'Лента итогов'}
          </h2>
          <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {total}
          </span>
        </div>

        <button
          type="button"
          onClick={() => listQuery.refetch()}
          className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer transition-colors"
          title={isUz ? 'Yangilash' : 'Обновить'}
        >
          <RefreshCw size={13} className={listQuery.isFetching ? 'animate-spin' : ''} />
          <span className="hidden sm:inline">{isUz ? 'Yangilash' : 'Обновить'}</span>
        </button>
      </div>

      {/* Inline feedback banner */}
      {feedback && (
        <div
          className={`mx-5 mt-4 px-3.5 py-2.5 rounded-lg text-xs font-medium border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
              : feedback.type === 'warn'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200/80 dark:border-amber-800/70 text-amber-700 dark:text-amber-300'
              : feedback.type === 'info'
              ? 'bg-slate-50 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200/80 dark:border-rose-800/70 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 size={14} className="shrink-0" />
          ) : feedback.type === 'warn' ? (
            <Clock size={14} className="shrink-0" />
          ) : feedback.type === 'info' ? (
            <Info size={14} className="shrink-0" />
          ) : (
            <AlertCircle size={14} className="shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Feed Content */}
      {listQuery.isLoading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 size={24} className="animate-spin text-indigo-600" />
          <span className="text-[13px]">{isUz ? 'Yuklanmoqda...' : 'Загрузка итогов звонков...'}</span>
        </div>
      ) : items.length === 0 ? (
        <div className="p-14 text-center text-slate-400 space-y-2">
          <FileText size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
          <h3 className="font-semibold text-slate-800 dark:text-slate-200 text-sm">
            {isUz ? "Hozircha qo'ng'iroq xulosalari yo'q" : 'Пока нет итогов звонков'}
          </h3>
          <p className="text-[13px] max-w-md mx-auto">
            {isUz
              ? "Har bir mazmunli qo'ng'iroqdan keyin avtomatik shakllantirilgan xulosa shu yerda ko'rinadi."
              : 'После обработки содержательных звонков структурированные итоги будут появляться здесь автоматически.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {items.map((pin) => {
            const fields = pin.pinData?.fields || {};
            const fieldEntries = Object.entries(fields).filter(([, v]) => v && String(v).trim());
            const customExtracted = Array.isArray(pin.pinData?.custom_extracted)
              ? pin.pinData!.custom_extracted!.filter((x) => x && x.label && x.value)
              : [];
            const isExpanded = !!expandedNotes[pin.id];
            const dateStr = pin.callDate
              ? new Date(pin.callDate).toLocaleString(isUz ? 'uz-UZ' : 'ru-RU')
              : new Date(pin.createdAt).toLocaleString(isUz ? 'uz-UZ' : 'ru-RU');

            return (
              <article
                key={pin.id}
                className="px-5 py-5 space-y-3.5 hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-colors"
              >
                {/* Row header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-50 leading-snug">
                        {pin.title || (isUz ? "Qo'ng'iroq xulosasi" : 'Итог звонка')}
                      </h3>
                      {statusBadge(pin.status)}
                      {outboxBadge(pin)}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        {pin.callDirection === 'in' ? <PhoneIncoming size={12} /> : <PhoneOutgoing size={12} />}
                        {pin.callDirection === 'in'
                          ? isUz ? 'Kiruvchi' : 'Входящий'
                          : isUz ? 'Chiquvchi' : 'Исходящий'}
                      </span>
                      <span className="tabular-nums">{formatDuration(pin.callDurationSec)}</span>
                      <span className="tabular-nums">{dateStr}</span>
                      {(pin.leadName || pin.leadExternalId) && (
                        <span className="text-slate-700 dark:text-slate-300 font-medium">
                          {pin.leadName
                            ? `${isUz ? 'Bitim' : 'Сделка'}: ${pin.leadName}`
                            : isAdmin && pin.leadExternalId
                              ? `${isUz ? 'Bitim' : 'Сделка'}: #${pin.leadExternalId}`
                              : isUz
                                ? 'Bitim'
                                : 'Сделка'}
                          {isAdmin && pin.leadName && pin.leadExternalId ? ` (${pin.leadExternalId})` : ''}
                        </span>
                      )}
                      {isAdmin && pin.sourceMode && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          {pin.sourceMode === 'transcript' ? <FileText size={12} /> : <Mic size={12} />}
                          {pin.sourceMode === 'transcript'
                            ? `${isUz ? 'Transkript' : 'Транскрипт'}${pin.transcriptId ? ` #${pin.transcriptId}` : ''}`
                            : isUz
                              ? 'Audio'
                              : 'Аудио'}
                        </span>
                      )}
                      {isAdmin && pin.language && (
                        <span className="uppercase font-medium text-slate-500 dark:text-slate-400">
                          {pin.language}
                        </span>
                      )}
                      {isAdmin && pin.aiModel && (
                        <span className="font-mono text-slate-400 dark:text-slate-500">
                          {pin.aiModel}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {pin.formattedNote && (
                      <button
                        type="button"
                        onClick={() => handleCopyNote(pin)}
                        className="h-8 px-3 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        {copiedId === pin.id ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                        <span>
                          {copiedId === pin.id
                            ? isUz ? 'Nusxalandi' : 'Скопировано'
                            : isUz ? 'Nusxalash' : 'Копировать'}
                        </span>
                      </button>
                    )}

                    {isAdmin && pin.callId && (
                      <button
                        type="button"
                        disabled={regenMut.isPending}
                        onClick={() => regenMut.mutate(pin.callId!)}
                        className="h-8 px-3 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        <RefreshCw size={12} className={regenMut.isPending && regenMut.variables === pin.callId ? 'animate-spin' : ''} />
                        <span>{isUz ? 'Qayta yaratish' : 'Пересоздать'}</span>
                      </button>
                    )}

                    {pin.formattedNote && pin.leadId && (
                      <button
                        type="button"
                        disabled={
                          pushMut.isPending ||
                          (regenMut.isPending && !!pin.callId && regenMut.variables === pin.callId)
                        }
                        onClick={() => pushMut.mutate(pin.id)}
                        className="h-8 px-3 rounded-lg text-xs font-medium bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-700/70 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        <Send size={12} />
                        <span>
                          {pin.outboxStatus === 'sent' || pin.outboxStatus === 'ambiguous'
                            ? isUz ? 'Qayta yuborish' : 'Переотправить'
                            : isUz ? 'CRMga yuborish' : 'Отправить в CRM'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Error or skip reason */}
                {pin.status === 'skipped'
                  ? (pin.skipReason || pin.errorMessage) && (
                      <div className="px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-300">
                        {isAdmin ? (
                          <>
                            {isUz ? 'Sabab' : 'Причина пропуска'}:{' '}
                            {pin.skipReason && pin.errorMessage && pin.skipReason !== pin.errorMessage
                              ? `${pin.skipReason} (${pin.errorMessage})`
                              : pin.skipReason || pin.errorMessage}
                          </>
                        ) : (
                          formatSkipReasonForUser(pin.skipReason, isUz)
                        )}
                      </div>
                    )
                  : pin.errorMessage && (
                      <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300">
                        {isAdmin ? pin.errorMessage : sanitizeErrorForUser(pin.errorMessage, 'note', isUz)}
                      </div>
                    )}

                {/* Summary */}
                {pin.pinData?.summary && (
                  <p className="text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed max-w-4xl">
                    {pin.pinData.summary}
                  </p>
                )}

                {/* Flat structured key-value grid (no box-in-box clutter) */}
                {(fieldEntries.length > 0 || customExtracted.length > 0) && (
                  <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 pt-1">
                    {fieldEntries.map(([key, val]) => {
                      const lbl =
                        customFieldLabels.get(key) ||
                        DEFAULT_FIELD_LABELS[key]?.[isUz ? 'uz' : 'ru'] ||
                        key;
                      return (
                        <div key={key} className="min-w-0">
                          <dt className="ui-section-label">{lbl}</dt>
                          <dd className="text-[13px] text-slate-800 dark:text-slate-200 mt-0.5 leading-snug">
                            {String(val)}
                          </dd>
                        </div>
                      );
                    })}
                    {customExtracted.map((item, idx) => (
                      <div key={`ext-${idx}`} className="min-w-0">
                        <dt className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                          {item.label}
                        </dt>
                        <dd className="text-[13px] text-slate-800 dark:text-slate-200 mt-0.5 leading-snug">
                          {item.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                {/* Deal card auto-fill fields section */}
                {(() => {
                  const fieldItems = pin.fieldsUpdateData?.items || [];
                  const activeItems = fieldItems.filter((it) => it.reason !== 'not_mentioned_in_call');
                  const unmentionedItems = fieldItems.filter((it) => it.reason === 'not_mentioned_in_call');
                  const hasAlreadyFilledSkip = activeItems.some(
                    (it) => it.status === 'skipped' && it.reason === 'already_filled_in_crm'
                  );
                  const hasExtractedActiveValue = activeItems.some((it) =>
                    hasFieldValue(it.extracted_value)
                  );
                  const hasFieldsError = Boolean(pin.fieldsUpdateData?.error);

                  if (activeItems.length === 0 && !hasAlreadyFilledSkip && !hasFieldsError) {
                    return null;
                  }

                  const overallStatus = pin.fieldsOutboxStatus || pin.fieldsUpdateData?.status;
                  const isBusy = pushFieldsMut.isPending && pushFieldsMut.variables?.pinId === pin.id;
                  const showUnmentioned = !!expandedUnmentioned[pin.id];

                  return (
                    <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-800/35 border border-slate-200/80 dark:border-slate-700/70 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Wand2 size={14} className="text-indigo-600 dark:text-indigo-400" />
                          <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                            {isUz ? 'Bitim maydonlari' : 'Поля сделки'}
                          </span>
                          {fieldsOverallBadge(overallStatus)}
                        </div>

                        {pin.leadId && (hasExtractedActiveValue || hasAlreadyFilledSkip) && (
                          <div className="flex flex-wrap items-center gap-2">
                            {hasExtractedActiveValue && (
                              <button
                                type="button"
                                disabled={pushFieldsMut.isPending}
                                onClick={() => pushFieldsMut.mutate({ pinId: pin.id, forceOverwrite: false })}
                                className="h-8 px-3 rounded-lg text-xs font-medium bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-700/70 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                              >
                                {isBusy && !pushFieldsMut.variables?.forceOverwrite ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <Send size={12} />
                                )}
                                <span>{isUz ? "Maydonlarni qo'llash" : 'Применить поля'}</span>
                              </button>
                            )}

                            {hasAlreadyFilledSkip && (
                              <button
                                type="button"
                                disabled={pushFieldsMut.isPending}
                                onClick={() => handleForceOverwriteFields(pin.id)}
                                className="h-8 px-3 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                              >
                                {isBusy && pushFieldsMut.variables?.forceOverwrite && (
                                  <Loader2 size={12} className="animate-spin" />
                                )}
                                <span>{isUz ? 'Qayta yozish' : 'Перезаписать'}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {hasFieldsError && (
                        <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300">
                          {isAdmin
                            ? pin.fieldsUpdateData!.error
                            : sanitizeErrorForUser(pin.fieldsUpdateData!.error, 'fields', isUz)}
                        </div>
                      )}

                      {activeItems.length > 0 && (
                        <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
                          {activeItems.map((it, idx) => {
                            const isAlreadyFilled =
                              it.status === 'skipped' && it.reason === 'already_filled_in_crm';
                            const reasonLabel = it.reason
                              ? FIELD_REASON_LABELS[it.reason]?.[isUz ? 'uz' : 'ru'] ||
                                (isAdmin ? it.reason : null)
                              : null;
                            const showExtracted = hasFieldValue(it.extracted_value);
                            const showPrev = hasFieldValue(it.previous_value);
                            const showWritten = hasFieldValue(it.written_value);

                            return (
                              <div
                                key={`${it.rule_id || it.field_name}-${idx}`}
                                className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <span className="text-[13px] font-medium text-slate-800 dark:text-slate-100">
                                    {it.field_name}
                                  </span>
                                  {fieldItemStatusBadge(it.status)}
                                  {!isAlreadyFilled && reasonLabel && (
                                    <span className="text-xs text-slate-500 dark:text-slate-400">
                                      {reasonLabel}
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                                  {isAlreadyFilled ? (
                                    <>
                                      {showPrev && (
                                        <span>
                                          <span className="text-slate-500 dark:text-slate-400">
                                            {isUz ? 'CRMda allaqachon:' : 'В CRM уже указано:'}{' '}
                                          </span>
                                          <span className="text-slate-700 dark:text-slate-200">
                                            {formatFieldValue(it.previous_value, isUz)}
                                          </span>
                                        </span>
                                      )}
                                      {showExtracted && (
                                        <span>
                                          <span className="text-slate-500 dark:text-slate-400">
                                            {isUz ? 'Ajratilgan:' : 'Извлечено:'}{' '}
                                          </span>
                                          <span className="font-medium text-slate-800 dark:text-slate-100">
                                            {formatFieldValue(it.extracted_value, isUz)}
                                          </span>
                                        </span>
                                      )}
                                    </>
                                  ) : it.status === 'sent' && showWritten ? (
                                    <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                                      {formatFieldValue(it.written_value, isUz)}
                                    </span>
                                  ) : (
                                    <>
                                      {showExtracted && (
                                        <span className="font-medium text-slate-800 dark:text-slate-100">
                                          {formatFieldValue(it.extracted_value, isUz)}
                                        </span>
                                      )}
                                      {showPrev && (
                                        <span className="text-slate-500 dark:text-slate-400">
                                          ({isUz ? 'CRMda:' : 'в CRM:'}{' '}
                                          {formatFieldValue(it.previous_value, isUz)})
                                        </span>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {unmentionedItems.length > 0 && (
                        <div className="pt-1 space-y-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedUnmentioned((prev) => ({
                                ...prev,
                                [pin.id]: !prev[pin.id],
                              }))
                            }
                            className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer transition-colors"
                          >
                            {showUnmentioned
                              ? isUz
                                ? 'Yashirish'
                                : 'Скрыть'
                              : isUz
                                ? `Yana ${unmentionedItems.length} ta qo'ng'iroqda aytilmagan`
                                : `Ещё ${unmentionedItems.length} не упомянуто в звонке`}
                          </button>

                          {showUnmentioned && (
                            <div className="pt-1 border-t border-slate-200/70 dark:border-slate-700/60 divide-y divide-slate-200/50 dark:divide-slate-700/40">
                              {unmentionedItems.map((it, idx) => (
                                <div
                                  key={`unm-${it.rule_id || it.field_name}-${idx}`}
                                  className="py-1.5 flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400"
                                >
                                  <span className="truncate">{it.field_name}</span>
                                  <span className="shrink-0">
                                    {FIELD_REASON_LABELS.not_mentioned_in_call[isUz ? 'uz' : 'ru']}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Light/dark-aware collapsible AmoCRM note preview */}
                {pin.formattedNote && (
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => setExpandedNotes((prev) => ({ ...prev, [pin.id]: !prev[pin.id] }))}
                      className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      <span>{isUz ? 'AmoCRM eslatma matni' : 'Текст примечания в AmoCRM'}</span>
                    </button>
                    {isExpanded && (
                      <pre className="mt-2 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200 text-xs leading-relaxed whitespace-pre-wrap font-mono overflow-x-auto">
                        {pin.formattedNote}
                      </pre>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Integrated Pagination Footer */}
      {totalPages > 1 && (
        <div className="px-5 py-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            {isUz ? `Jami: ${total}` : `Всего: ${total}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums px-1">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
