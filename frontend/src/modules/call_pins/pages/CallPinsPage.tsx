import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, GitBranch, Loader2, Pin, Search, Settings, X } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { adminApi, py2Api, userApi } from '../../../api/client';
import { useFilterContext } from '../../../shared/context/FilterContext';
import { resolveModuleVisibility } from '../../../shared/lib/moduleVisibility';
import FilterBar from '../../../shared/components/FilterBar';
import SemanticTreePanel, {
  derivePeriodDays,
  formatDateRangeLabel,
  type SemanticTreeFilterParams,
} from '../../../shared/components/SemanticTreePanel';
import ModuleUpsellView from '../../../components/ModuleUpsellView';
import { callPinsApi } from '../api/callPins.api';
import CallPinsListTab from '../components/CallPinsListTab';
import CallPinsUserSettingsTab from '../components/CallPinsUserSettingsTab';

export default function CallPinsPage() {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const params = useParams<{ accountId?: string }>();
  const isUz = lang === 'uz';

  const { effectiveAccountId, applied, applyFilters, pipelines: ctxPipelines } = useFilterContext();
  const hasRouteParam = params.accountId !== undefined;
  const parsedRouteId =
    hasRouteParam && /^\d+$/.test(params.accountId || '') ? Number(params.accountId) : null;
  const isInvalidRouteAccountId =
    hasRouteParam && (parsedRouteId === null || !Number.isInteger(parsedRouteId) || parsedRouteId <= 0);

  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role && !isInvalidRouteAccountId,
    staleTime: 60_000,
  });

  const storedAccountRaw = Number(localStorage.getItem('active_account_id'));
  const storedAccountId =
    Number.isInteger(storedAccountRaw) && storedAccountRaw > 0 ? storedAccountRaw : null;

  const accountId: number | null = isInvalidRouteAccountId
    ? null
    : hasRouteParam
      ? parsedRouteId
      : role === 'admin'
        ? (effectiveAccountId || storedAccountId)
        : accountsQuery.data
          ? (
              (effectiveAccountId && accountsQuery.data.some((a: any) => a.id === effectiveAccountId)
                ? effectiveAccountId
                : null) ??
              (storedAccountId && accountsQuery.data.some((a: any) => a.id === storedAccountId)
                ? storedAccountId
                : null) ??
              accountsQuery.data[0]?.id ??
              null
            )
          : null;

  const tabParam = searchParams.get('tab');
  const sourceParam = searchParams.get('source');
  const [activeTab, setActiveTab] = useState<'list' | 'topics' | 'settings'>(
    tabParam === 'settings'
      ? 'settings'
      : tabParam === 'topics'
        ? 'topics'
        : 'list'
  );
  const [sourceType, setSourceType] = useState<'call_pins_objections' | 'call_pins_request'>(
    sourceParam === 'request' ? 'call_pins_request' : 'call_pins_objections'
  );

  useEffect(() => {
    if (tabParam === 'settings' || tabParam === 'topics' || tabParam === 'list') {
      setActiveTab(tabParam);
    } else if (tabParam === null) {
      setActiveTab('list');
    }
  }, [tabParam]);

  useEffect(() => {
    if (sourceParam === 'request') {
      setSourceType('call_pins_request');
    } else if (sourceParam === 'objections' || sourceParam === null) {
      setSourceType('call_pins_objections');
    }
  }, [sourceParam]);

  const handleSelectTab = (tab: 'list' | 'topics' | 'settings') => {
    setActiveTab(tab);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', tab);
        if (tab !== 'topics') next.delete('source');
        if (tab !== 'settings') next.delete('section');
        return next;
      },
      { replace: true }
    );
  };

  const handleSelectSource = (nextSource: 'call_pins_objections' | 'call_pins_request') => {
    setSourceType(nextSource);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('source', nextSource === 'call_pins_request' ? 'request' : 'objections');
        return next;
      },
      { replace: true }
    );
  };

  // List-tab extra filters wired into shared FilterBar (matching QualityControlPage)
  const [draftStatusFilter, setDraftStatusFilter] = useState<string>('all');
  const [appliedStatusFilter, setAppliedStatusFilter] = useState<string>('all');
  const [draftSearch, setDraftSearch] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');

  useEffect(() => {
    setDraftStatusFilter('all');
    setAppliedStatusFilter('all');
    setDraftSearch('');
    setAppliedSearch('');
  }, [accountId]);

  const isExtraDirty =
    draftStatusFilter !== appliedStatusFilter || draftSearch !== appliedSearch;

  const handleApplyExtra = () => {
    setAppliedStatusFilter(draftStatusFilter);
    setAppliedSearch(draftSearch);
  };

  const handleResetExtra = () => {
    setDraftStatusFilter('all');
    setAppliedStatusFilter('all');
    setDraftSearch('');
    setAppliedSearch('');
  };

  const currentAcc = accountId !== null ? accountsQuery.data?.find((a: any) => a.id === accountId) : undefined;
  const vis = resolveModuleVisibility(role, currentAcc, 'callPins', true);
  const isLocked = role !== 'admin' && vis === 2;
  const isHidden = role !== 'admin' && vis === 1;

  const accountPipelinesQuery = useQuery({
    queryKey: ['pipelines', accountId],
    queryFn: () => userApi.pipelines(accountId!),
    enabled:
      activeTab === 'settings' &&
      accountId !== null &&
      accountId !== effectiveAccountId &&
      !isLocked &&
      !isHidden,
    staleTime: 60_000,
  });

  const rawPipelines =
    accountId !== null && accountId === effectiveAccountId
      ? ctxPipelines
      : accountPipelinesQuery.data?.items || [];
  const pagePipelines: Array<{ id: number; name: string }> = rawPipelines
    .map((p: any) => ({ id: Number(p.id), name: String(p.name || `#${p.id}`) }))
    .filter((p: { id: number; name: string }) => Number.isFinite(p.id) && p.id > 0);

  const hasDateFilter =
    applied.datePreset !== 'all' && Boolean(applied.dateFrom || applied.dateTo);
  const treePeriodDays = hasDateFilter
    ? derivePeriodDays(applied.dateFrom, applied.dateTo, applied.datePreset)
    : undefined;
  const treeDateRangeLabel = hasDateFilter
    ? formatDateRangeLabel(applied.dateFrom, applied.dateTo, isUz)
    : undefined;

  const treeFilterParams: SemanticTreeFilterParams = {
    periodDays: treePeriodDays,
    dateFrom: hasDateFilter ? applied.dateFrom || undefined : undefined,
    dateTo: hasDateFilter ? applied.dateTo || undefined : undefined,
    pipelineId: applied.pipelineId || undefined,
    managers: applied.managerIds.length > 0 ? applied.managerIds : undefined,
    dealStatus: applied.status !== 'all' ? applied.status : undefined,
    tags: applied.tagIds.length > 0 ? applied.tagIds : undefined,
    lang,
  };

  const treeQueryKey = [
    'call-pins-semantic-tree',
    accountId,
    sourceType,
    applied.datePreset,
    treePeriodDays,
    applied.pipelineId,
    applied.managerIds,
    applied.status,
    applied.tagIds,
    hasDateFilter ? applied.dateFrom : undefined,
    hasDateFilter ? applied.dateTo : undefined,
    lang,
  ] as const;

  const semanticTreeQuery = useQuery({
    queryKey: treeQueryKey,
    queryFn: () =>
      callPinsApi.getSemanticTree(accountId!, {
        sourceType,
        ...treeFilterParams,
      }),
    enabled: activeTab === 'topics' && accountId !== null && !isLocked && !isHidden,
  });

  if (isInvalidRouteAccountId) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-card p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/10 text-rose-500 mx-auto flex items-center justify-center mb-4">
            <AlertCircle size={28} />
          </div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">
            {isUz ? 'Noto‘g‘ri hisob identifikatori' : 'Некорректный ID аккаунта'}
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mb-6">
            {isUz
              ? 'Havoladagi accountId musbat butun son bo‘lishi kerak.'
              : 'Параметр accountId в адресе должен быть положительным целым числом.'}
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

  if (role !== 'admin' && accountsQuery.isLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 size={24} className="animate-spin text-indigo-600" />
        <span className="text-[13px]">{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
      </div>
    );
  }

  if (accountId === null) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-card p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-slate-500/10 text-slate-500 mx-auto flex items-center justify-center mb-4">
            <Pin size={28} />
          </div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">
            {isUz ? 'Hisob topilmadi' : 'Аккаунт не найден'}
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mb-6">
            {isUz
              ? 'Sizda faol AmoCRM hisobi tanlanmagan.'
              : 'Нет доступного аккаунта AmoCRM для отображения итогов звонков.'}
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

  if (isLocked) {
    return (
      <ModuleUpsellView
        icon={<Pin size={36} />}
        moduleName={isUz ? "Qo'ng'iroq xulosalari" : 'Итоги звонков'}
        tagline={
          isUz
            ? "Har bir qo'ng'iroqdan keyin qisqa va aniq xulosani avtomatik AmoCRM bitimiga yozib qo'yadi"
            : 'Автоматическая выжимка ключевых фактов из звонка прямо в карточку сделки AmoCRM'
        }
        description={
          isUz
            ? "Menejerlar eslatma yozishga vaqt sarflamaydi: AI suhbatni tinglab, so'rov, byudjet, e'tirozlar, kelishuvlar va keyingi qadamni tayyor eslatma ko'rinishida CRMga yuboradi."
            : 'Менеджеры больше не тратят время на заполнение итогов: AI слушает звонок и сам фиксирует запрос, бюджет, возражения, договорённости и следующий шаг в AmoCRM.'
        }
        features={[
          isUz ? 'RU / UZ (lotin) / aralash nutqni tushunish' : 'Понимание русской, узбекской и смешанной речи',
          isUz ? '5 ta tayyor soha shablonlari' : '5 готовых нишевых шаблонов и свои поля',
          isUz ? 'AmoCRM webhook orqali tezkor yozish' : 'Мгновенная запись в сделку через Fast Bridge',
        ]}
      />
    );
  }

  if (isHidden) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-card p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-500 mx-auto flex items-center justify-center mb-4">
            <Pin size={28} />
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

  return (
    <div className="ui-page">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {isUz ? "Qo'ng'iroq xulosalari" : 'Итоги звонков'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {isUz
              ? "Qo'ng'iroqlardan avtomatik ajratib olingan muhim kelishuvlar va AmoCRMga yuborish lentasi"
              : 'Автоматические выжимки ключевых фактов из звонков с записью примечаний в AmoCRM'}
          </p>
        </div>
      </header>

      {/* Shared FilterBar above underline tabs for both List and Topics tabs */}
      {activeTab !== 'settings' && (
        <FilterBar
          showStatus={true}
          showManagers={true}
          showTags={true}
          isExtraDirty={activeTab === 'list' ? isExtraDirty : false}
          onApplyExtra={activeTab === 'list' ? handleApplyExtra : undefined}
          onResetExtra={activeTab === 'list' ? handleResetExtra : undefined}
        >
          {activeTab === 'list' && (
            <>
              <select
                value={draftStatusFilter}
                onChange={(e) => setDraftStatusFilter(e.target.value)}
                aria-label={isUz ? 'Holat' : 'Статус'}
                className="ui-control px-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
              >
                <option value="all">{isUz ? 'Barcha holatlar' : 'Все статусы'}</option>
                <option value="completed">{isUz ? 'Tayyor' : 'Готовые'}</option>
                <option value="processing">{isUz ? 'Ishlanmoqda' : 'В обработке'}</option>
                <option value="skipped">{isUz ? "O'tkazilgan" : 'Пропущенные'}</option>
                <option value="error">{isUz ? 'Xatolar' : 'Ошибки'}</option>
                <option value="pending">{isUz ? 'Navbatda' : 'В очереди'}</option>
              </select>

              <div className="relative min-w-[220px] max-w-xs flex-1 sm:flex-none">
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
                  placeholder={isUz ? 'Bitim ID yoki sarlavha...' : 'ID сделки или заголовок...'}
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
            </>
          )}
        </FilterBar>
      )}

      {/* Linear Underline Navigation Tabs (matching AnalyticsPage / QualityControlPage) */}
      <div className="flex items-center gap-1 border-b border-slate-200/80 dark:border-slate-800 overflow-x-auto">
        {([
          { id: 'list' as const, label: isUz ? 'Yakunlar' : 'Итоги', icon: Pin },
          { id: 'topics' as const, label: isUz ? 'Mavzular' : 'Темы', icon: GitBranch },
          { id: 'settings' as const, label: isUz ? 'Sozlamalar' : 'Настройки', icon: Settings },
        ]).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon size={15} className={active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'settings' ? (
        <CallPinsUserSettingsTab
          accountId={accountId}
          pipelines={pagePipelines}
          isUz={isUz}
        />
      ) : activeTab === 'topics' ? (
        <SemanticTreePanel
          title={
            sourceType === 'call_pins_objections'
              ? isUz
                ? "E'tirozlar mavzulari daraxti"
                : 'Дерево тем возражений'
              : isUz
                ? "So'rovlar mavzulari daraxti"
                : 'Дерево тем запросов'
          }
          subtitle={
            sourceType === 'call_pins_objections'
              ? isUz
                ? "Mijozlar e'tirozlarini ikki darajali mavzularga guruhlash"
                : 'Двухуровневая кластеризация возражений клиентов из итогов звонков'
              : isUz
                ? "Mijozlar so'rovlarini ikki darajali mavzularga guruhlash"
                : 'Двухуровневая кластеризация запросов и потребностей клиентов из итогов звонков'
          }
          rootTitle={
            sourceType === 'call_pins_objections'
              ? isUz
                ? "Mijozlar e'tirozlari"
                : 'Возражения клиентов'
              : isUz
                ? "Mijozlar so'rovlari"
                : 'Запросы клиентов'
          }
          unitLabel={isUz ? 'ta' : 'зв.'}
          dateRangeLabel={treeDateRangeLabel}
          data={semanticTreeQuery.data}
          isLoading={semanticTreeQuery.isLoading}
          isError={semanticTreeQuery.isError}
          headerSlot={
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
              <button
                type="button"
                onClick={() => handleSelectSource('call_pins_objections')}
                className={`px-2.5 h-7 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  sourceType === 'call_pins_objections'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isUz ? "E'tirozlar" : 'Возражения'}
              </button>
              <button
                type="button"
                onClick={() => handleSelectSource('call_pins_request')}
                className={`px-2.5 h-7 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  sourceType === 'call_pins_request'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isUz ? "So'rovlar" : 'Запросы'}
              </button>
            </div>
          }
        />
      ) : (
        <CallPinsListTab
          accountId={accountId}
          dateFrom={hasDateFilter ? applied.dateFrom || undefined : undefined}
          dateTo={hasDateFilter ? applied.dateTo || undefined : undefined}
          pipelineId={applied.pipelineId || undefined}
          managerIds={applied.managerIds}
          dealStatus={applied.status !== 'all' ? applied.status : undefined}
          tagIds={applied.tagIds}
          statusFilter={appliedStatusFilter}
          search={appliedSearch}
        />
      )}
    </div>
  );
}
