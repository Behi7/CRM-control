import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Captions,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../../../auth/AuthContext';
import { useLanguage } from '../../../i18n/LanguageContext';
import { adminApi, py2Api } from '../../../api/client';
import { useFilterContext } from '../../../shared/context/FilterContext';
import { resolveModuleVisibility } from '../../../shared/lib/moduleVisibility';
import ModuleUpsellView from '../../../components/ModuleUpsellView';
import { transcriptionApi } from '../api/transcriptionApi';
import TranscriptsTable from '../components/TranscriptsTable';
import TranscriptViewer from '../components/TranscriptViewer';

const PAGE_SIZE = 30;

export default function TranscriptionPage() {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const navigate = useNavigate();
  const params = useParams<{ accountId?: string }>();
  const isUz = lang === 'uz';

  const { effectiveAccountId } = useFilterContext();
  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId
    ? parseInt(params.accountId, 10)
    : effectiveAccountId || storedAccountId;

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  useEffect(() => {
    setSelectedId(null);
    setPage(1);
  }, [accountId]);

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

  const listQuery = useQuery({
    queryKey: ['transcription-calls', accountId, statusFilter, appliedSearch, page],
    queryFn: () =>
      transcriptionApi.listTranscripts(accountId, {
        status: statusFilter,
        search: appliedSearch,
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
            : 'Читайте диалоги с разделением на роли (IVR, Менеджер, Клиент), мгновенной перемоткой аудио по клику на реплику и точными метриками речи.'
        }
        features={[
          isUz ? 'RU / UZ (lotin) / aralash nutq' : 'Поддержка русского, узбекского и смешанной речи',
          isUz ? 'Audio bilan sinxron taymkodlar' : 'Интерактивные таймкоды, синхронизированные с аудио',
          isUz ? 'Pauzalar, ustma-ustlik va nutq tezligi' : 'Метрики речи: доля речи, паузы, наложения и темп',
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
  const total = listQuery.data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const applySearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const resetFilters = () => {
    setStatusFilter('all');
    setSearchInput('');
    setAppliedSearch('');
    setPage(1);
  };

  return (
    <div className="ui-page">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {isUz ? 'Transkriptlar' : 'Транскрипты'}
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            {isUz
              ? "Qo'ng'iroqlarning diarizatsiyalangan matnlari, audio pleyer va nutq metrikalari"
              : 'Расшифровки звонков с разделением по ролям, аудиоплеером и метриками речи'}
          </p>
        </div>
      </header>

      <section className="ui-card overflow-hidden">
        {/* Filters bar */}
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
          <form onSubmit={applySearch} className="relative flex-1 min-w-[210px] max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={isUz ? 'Telefon, menejer yoki matn...' : 'Поиск по телефону, менеджеру или тексту...'}
              className="ui-control w-full h-9 pl-8 pr-8 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </form>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="ui-control h-9 px-3 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          >
            <option value="all">{isUz ? 'Barcha holatlar' : 'Все статусы'}</option>
            <option value="completed">{isUz ? 'Tayyor' : 'Готово'}</option>
            <option value="processing">{isUz ? 'Ishlanmoqda' : 'В работе'}</option>
            <option value="pending">{isUz ? 'Navbatda' : 'В очереди'}</option>
            <option value="failed">{isUz ? 'Xatolik' : 'Ошибка'}</option>
            <option value="skipped">{isUz ? "O'tkazildi" : 'Пропущен'}</option>
          </select>

          <button
            type="button"
            onClick={resetFilters}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700/80 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>{isUz ? 'Tozalash' : 'Сброс'}</span>
          </button>

          <button
            type="button"
            onClick={() => listQuery.refetch()}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700/80 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer ml-auto"
          >
            <RefreshCw size={13} className={listQuery.isFetching ? 'animate-spin' : ''} />
            <span>{isUz ? 'Yangilash' : 'Обновить'}</span>
          </button>
        </div>

        <TranscriptsTable
          items={items}
          isLoading={listQuery.isLoading}
          isError={listQuery.isError}
          errorMessage={(listQuery.error as any)?.message}
          onSelect={(item) => setSelectedId(item.id)}
        />

        {/* Pagination */}
        {total > 0 && (
          <div className="px-5 py-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {isUz ? `Jami: ${total}` : `Всего: ${total}`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
              >
                <ChevronLeft size={14} />
                <span>{isUz ? 'Oldingi' : 'Назад'}</span>
              </button>
              <span className="tabular-nums px-1">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
              >
                <span>{isUz ? 'Keyingi' : 'Вперёд'}</span>
                <ChevronRight size={14} />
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
    </div>
  );
}
