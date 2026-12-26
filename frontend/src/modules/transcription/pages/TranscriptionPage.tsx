import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookText,
  Captions,
  ChevronLeft,
  ChevronRight,
  PhoneCall,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../../../auth/AuthContext';
import { useLanguage } from '../../../i18n/LanguageContext';
import { adminApi, py2Api } from '../../../api/client';
import { useFilterContext } from '../../../shared/context/FilterContext';
import { resolveModuleVisibility } from '../../../shared/lib/moduleVisibility';
import FilterBar from '../../../shared/components/FilterBar';
import ModuleUpsellView from '../../../components/ModuleUpsellView';
import SpeechTagsModal from '../components/SpeechTagsModal';
import { transcriptionApi } from '../api/transcriptionApi';
import TranscriptsTable from '../components/TranscriptsTable';
import TranscriptViewer from '../components/TranscriptViewer';

const PAGE_SIZE = 30;

export default function TranscriptionPage() {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const params = useParams<{ accountId?: string }>();
  const isUz = lang === 'uz';

  const { effectiveAccountId, applied, applyFilters } = useFilterContext();
  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId
    ? parseInt(params.accountId, 10)
    : effectiveAccountId || storedAccountId;

  // Draft vs applied call-specific filters inside FilterBar
  const [draftStatus, setDraftStatus] = useState<string>('completed');
  const [appliedStatus, setAppliedStatus] = useState<string>('completed');

  const [draftDirection, setDraftDirection] = useState<string>('all');
  const [appliedDirection, setAppliedDirection] = useState<string>('all');

  const [draftLanguage, setDraftLanguage] = useState<string>('all');
  const [appliedLanguage, setAppliedLanguage] = useState<string>('all');

  const [draftTagId, setDraftTagId] = useState<string>('');
  const [appliedTagId, setAppliedTagId] = useState<string>('');

  const [draftSearch, setDraftSearch] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');

  const [page, setPage] = useState<number>(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dictModalOpen, setDictModalOpen] = useState(
    () => searchParams.get('modal') === 'speech-tags'
  );
  const prevAccountRef = useRef<number>(accountId);

  const modalParam = searchParams.get('modal');
  useEffect(() => {
    if (modalParam === 'speech-tags') {
      setDictModalOpen(true);
    }
  }, [modalParam]);

  const handleCloseDictModal = () => {
    setDictModalOpen(false);
    if (searchParams.get('modal') === 'speech-tags') {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('modal');
          return next;
        },
        { replace: true }
      );
    }
  };

  useEffect(() => {
    if (prevAccountRef.current !== accountId) {
      prevAccountRef.current = accountId;
      setSelectedId(null);
      setDictModalOpen(false);
      setDraftTagId('');
      setAppliedTagId('');
      setPage(1);
    }
  }, [accountId]);

  // Reset pagination when shared FilterBar applied filters change
  useEffect(() => {
    setPage(1);
  }, [applied.pipelineId, applied.managerIds, applied.dateFrom, applied.dateTo]);

  const isExtraDirty =
    draftStatus !== appliedStatus ||
    draftDirection !== appliedDirection ||
    draftLanguage !== appliedLanguage ||
    draftTagId !== appliedTagId ||
    draftSearch !== appliedSearch;

  const handleApplyExtra = () => {
    setAppliedStatus(draftStatus);
    setAppliedDirection(draftDirection);
    setAppliedLanguage(draftLanguage);
    setAppliedTagId(draftTagId);
    setAppliedSearch(draftSearch.trim());
    setPage(1);
  };

  const handleResetExtra = () => {
    setDraftStatus('completed');
    setAppliedStatus('completed');
    setDraftDirection('all');
    setAppliedDirection('all');
    setDraftLanguage('all');
    setAppliedLanguage('all');
    setDraftTagId('');
    setAppliedTagId('');
    setDraftSearch('');
    setAppliedSearch('');
    setPage(1);
  };

  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role,
    staleTime: 60_000,
  });

  const currentAcc = accountsQuery.data?.find((a: any) => a.id === accountId);
  const vis = resolveModuleVisibility(role, currentAcc, 'transcription', true);
  const isLocked = role !== 'admin' && vis === 2;
  const isHidden = role !== 'admin' && vis === 1;

  const tagsQuery = useQuery({
    queryKey: ['speech-tags', accountId],
    queryFn: () => transcriptionApi.listSpeechTags(accountId),
    enabled: !!accountId && !isLocked && !isHidden,
    staleTime: 60_000,
  });
  const speechTags = tagsQuery.data || [];

  const listQuery = useQuery({
    queryKey: [
      'transcription-calls',
      accountId,
      appliedStatus,
      appliedSearch,
      appliedDirection,
      appliedLanguage,
      appliedTagId,
      applied.pipelineId,
      applied.managerIds,
      applied.dateFrom,
      applied.dateTo,
      page,
    ],
    queryFn: () =>
      transcriptionApi.listTranscripts(accountId, {
        status: appliedStatus,
        search: appliedSearch,
        managerIds: applied.managerIds.length > 0 ? applied.managerIds : undefined,
        pipelineIds: applied.pipelineId ? [applied.pipelineId] : undefined,
        dateFrom: applied.dateFrom || undefined,
        dateTo: applied.dateTo || undefined,
        direction: appliedDirection !== 'all' ? appliedDirection : undefined,
        detectedLanguage: appliedLanguage !== 'all' ? appliedLanguage : undefined,
        tagId: appliedTagId ? Number(appliedTagId) : undefined,
        page,
        pageSize: PAGE_SIZE,
      }),
    enabled: !!accountId && !isLocked && !isHidden,
    refetchInterval: (query) => {
      const items = query.state.data?.items || [];
      const hasInFlight = items.some((i) => i.status === 'pending' || i.status === 'processing');
      return hasInFlight ? 5000 : false;
    },
  });

  if (isLocked) {
    return (
      <ModuleUpsellView
        icon={<Captions size={36} />}
        moduleName={isUz ? 'Transkriptlar' : 'Транскрипты'}
        tagline={
          isUz
            ? "Har bir qo'ng'iroqning rollarga ajratilgan matni va nutq metrikalari"
            : 'Автоматическая расшифровка звонков с диаризацией и метриками речи'
        }
        description={
          isUz
            ? "Qo'ng'iroqlarni audio bilan sinxron matn ko'rinishida o'qing, menejer va mijoz gapirish ulushini, pauzalar va tezlikni kuzating."
            : 'Читайте диалоги с разделением на роли, мгновенной перемоткой аудио по клику на реплику и балансом речи.'
        }
        features={[
          isUz ? 'RU / UZ (lotin) / aralash nutq' : 'Поддержка русского, узбекского и смешанной речи',
          isUz ? 'Audio bilan sinxron taymkodlar' : 'Интерактивные таймкоды, синхронизированные с аудио',
          isUz ? 'Pauzalar, ustma-ustlik va nutq tezligi' : 'Баланс речи, тишина, паузы и перебивания',
        ]}
      />
    );
  }

  if (isHidden) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-card p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-500 mx-auto flex items-center justify-center mb-4">
            <Captions size={28} />
          </div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">
            {isUz ? 'Modul mavjud emas' : 'Модуль недоступен'}
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mb-6">
            {isUz
              ? 'Ushbu modul sizning hisobingiz uchun ulanmagan.'
              : 'Этот модуль в данный момент не подключен для вашего аккаунта.'}
          </p>
          <button
            onClick={() => navigate('/bi')}
            className="w-full h-10 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft size={16} />
            <span>{isUz ? 'Tahlil bo‘limiga qaytish' : 'Перейти в Аналитику продаж'}</span>
          </button>
        </div>
      </div>
    );
  }

  const items = listQuery.data?.items || [];
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="ui-page">
      {/* Page Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {isUz ? 'Transkriptlar' : 'Транскрипты'}
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            {isUz
              ? "Qo'ng'iroqlarning matnlari, audio pleyer va nutq balansi"
              : 'Расшифровки звонков с аудиоплеером, поиском по тексту и балансом речи'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setDictModalOpen(true)}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <BookText size={15} className="text-slate-500 dark:text-slate-400" />
            <span>{isUz ? "Iboralar lug'ati" : 'Словарь фраз'}</span>
          </button>
        </div>
      </header>

      {/* Unified FilterBar with call-specific filters */}
      <FilterBar
        showStatus={false}
        showTags={false}
        isExtraDirty={isExtraDirty}
        onApplyExtra={handleApplyExtra}
        onResetExtra={handleResetExtra}
      >
        <select
          value={draftStatus}
          onChange={(e) => setDraftStatus(e.target.value)}
          aria-label={isUz ? 'Holat' : 'Статус'}
          className="ui-control px-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
        >
          <option value="all">{isUz ? 'Barcha holatlar' : 'Все статусы'}</option>
          <option value="completed">{isUz ? 'Tayyor' : 'Готово'}</option>
          <option value="processing">{isUz ? 'Ishlanmoqda' : 'В работе'}</option>
          <option value="pending">{isUz ? 'Navbatda' : 'В очереди'}</option>
          <option value="failed">{isUz ? 'Xatolik' : 'Ошибка'}</option>
          <option value="skipped">{isUz ? "O'tkazildi" : 'Пропущен'}</option>
        </select>

        <select
          value={draftDirection}
          onChange={(e) => setDraftDirection(e.target.value)}
          aria-label={isUz ? "Yo'nalish" : 'Направление'}
          className="ui-control px-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
        >
          <option value="all">{isUz ? "Barcha qo'ng'iroqlar" : 'Все направления'}</option>
          <option value="in">{isUz ? 'Kiruvchi' : 'Входящие'}</option>
          <option value="out">{isUz ? 'Chiquvchi' : 'Исходящие'}</option>
        </select>

        <select
          value={draftLanguage}
          onChange={(e) => setDraftLanguage(e.target.value)}
          aria-label={isUz ? 'Til' : 'Язык'}
          className="ui-control px-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
        >
          <option value="all">{isUz ? 'Barcha tillar' : 'Все языки'}</option>
          <option value="ru">RU</option>
          <option value="uz">UZ</option>
          <option value="en">EN</option>
        </select>

        {speechTags.length > 0 && (
          <select
            value={draftTagId}
            onChange={(e) => setDraftTagId(e.target.value)}
            aria-label={isUz ? "Iboralar lug'ati" : 'Словарь фраз'}
            className="ui-control px-3 max-w-[190px] focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
          >
            <option value="">{isUz ? "Iboralar lug'ati" : 'Словарь фраз'}</option>
            {speechTags.map((st) => (
              <option key={st.id} value={String(st.id)}>
                {st.name}
              </option>
            ))}
          </select>
        )}

        <div className="relative min-w-[220px] max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={draftSearch}
            onChange={(e) => setDraftSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                applyFilters();
                handleApplyExtra();
              }
            }}
            placeholder={isUz ? 'Telefon, menejer yoki matn...' : 'Телефон, менеджер или текст...'}
            className="ui-control w-full pl-9 pr-8 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          {draftSearch && (
            <button
              type="button"
              onClick={() => setDraftSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label={isUz ? 'Tozalash' : 'Очистить'}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </FilterBar>

      {/* Transcripts Feed inside clean ui-card */}
      <section className="ui-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-2.5">
          <PhoneCall size={16} className="text-slate-500 dark:text-slate-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isUz ? "Qo'ng'iroqlar lentasi" : 'Лента звонков'}
          </h2>
          {listQuery.data?.total !== undefined && (
            <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {isUz ? `Jami: ${total}` : `Всего: ${total}`}
            </span>
          )}
        </div>

        <TranscriptsTable
          items={items}
          isLoading={listQuery.isLoading}
          isError={listQuery.isError}
          errorMessage={(listQuery.error as any)?.message}
          onSelect={(item) => setSelectedId(item.id)}
        />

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
                aria-label={isUz ? 'Oldingi' : 'Назад'}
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
                aria-label={isUz ? 'Keyingi' : 'Вперёд'}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </section>

      {selectedId !== null && (
        <TranscriptViewer
          accountId={accountId}
          transcriptId={selectedId}
          onClose={() => setSelectedId(null)}
        />
      )}

      {dictModalOpen && (
        <SpeechTagsModal
          accountId={accountId}
          onClose={handleCloseDictModal}
        />
      )}
    </div>
  );
}
