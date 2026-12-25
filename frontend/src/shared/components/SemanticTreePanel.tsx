import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  GitBranch,
  Layers,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';

export type SemanticTreeSource =
  | 'qc_bottleneck'
  | 'call_pins_objections'
  | 'call_pins_request';

export type SemanticTreeProvider = 'openai' | 'gemini';
export type SemanticTreePeriodDays = 7 | 30 | 90;

export interface SemanticTreeExample {
  itemId: number;
  callId: number | null;
  leadId: number | null;
  managerName?: string | null;
  callDate?: string | null;
  text: string;
  score?: number | null;
}

export interface SemanticTreeSubcategory {
  key: string;
  title: string;
  count: number;
  percent: number;
  deltaPercent: number | null;
  examples: SemanticTreeExample[];
}

export interface SemanticTreeCategory {
  key: string;
  title: string;
  count: number;
  percent: number;
  deltaPercent: number | null;
  subcategories: SemanticTreeSubcategory[];
}

export interface SemanticTreeSnapshot {
  id: number;
  accountId: number;
  sourceType: SemanticTreeSource;
  periodDays: number;
  periodFrom: string;
  periodTo: string;
  provider: SemanticTreeProvider;
  aiModel: string | null;
  sampleCount: number;
  lowSampleWarning: boolean;
  createdAt: string;
  categories: SemanticTreeCategory[];
}

export interface SemanticTreeResponse {
  snapshot: SemanticTreeSnapshot | null;
  hasOpenaiKey: boolean;
  hasGeminiKey: boolean;
  currentSampleCount: number;
  recommendedProvider: SemanticTreeProvider;
}

export interface SemanticTreePanelProps {
  title: string;
  subtitle?: string;
  data?: SemanticTreeResponse | null;
  isLoading: boolean;
  isError?: boolean;
  isBuilding: boolean;
  buildError?: string | null;
  periodDays: SemanticTreePeriodDays;
  onPeriodDaysChange: (days: SemanticTreePeriodDays) => void;
  selectedProvider: SemanticTreeProvider;
  onSelectedProviderChange: (provider: SemanticTreeProvider) => void;
  onBuild: () => void;
  onExampleClick?: (example: SemanticTreeExample) => void;
  headerSlot?: ReactNode;
}

const PERIOD_OPTIONS: SemanticTreePeriodDays[] = [7, 30, 90];

function formatPercent(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatDateTime(iso: string | null | undefined, isUz: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(isUz ? 'uz-UZ' : 'ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function DeltaBadge({ delta }: { delta: number | null | undefined }) {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return null;
  const rounded = Math.round(delta * 10) / 10;
  if (rounded === 0) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium tabular-nums bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        0%
      </span>
    );
  }
  const isUp = rounded > 0;
  const cls = isUp
    ? 'bg-rose-50 text-rose-700 border-rose-200/70 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60'
    : 'bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60';
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[11px] font-medium tabular-nums ${cls}`}>
      {isUp ? `↑ +${formatPercent(rounded)}%` : `↓ ${formatPercent(rounded)}%`}
    </span>
  );
}

export default function SemanticTreePanel({
  title,
  subtitle,
  data,
  isLoading,
  isError,
  isBuilding,
  buildError,
  periodDays,
  onPeriodDaysChange,
  selectedProvider,
  onSelectedProviderChange,
  onBuild,
  onExampleClick,
  headerSlot,
}: SemanticTreePanelProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  const snapshot = data?.snapshot ?? null;
  const hasOpenaiKey = data?.hasOpenaiKey ?? false;
  const hasGeminiKey = data?.hasGeminiKey ?? false;
  const hasAnyKey = hasOpenaiKey || hasGeminiKey;
  const currentSampleCount = data?.currentSampleCount ?? 0;

  const [expandedCats, setExpandedCats] = useState<Record<string, boolean>>({});
  const [expandedSubs, setExpandedSubs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!snapshot?.categories) {
      setExpandedCats({});
      setExpandedSubs({});
      return;
    }
    const initial: Record<string, boolean> = {};
    snapshot.categories.slice(0, 2).forEach((cat) => {
      initial[cat.key] = true;
    });
    setExpandedCats(initial);
    setExpandedSubs({});
  }, [snapshot?.id]);

  const categories = snapshot?.categories ?? [];
  const allExpanded = useMemo(
    () => categories.length > 0 && categories.every((c) => expandedCats[c.key]),
    [categories, expandedCats]
  );

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedCats({});
    } else {
      const next: Record<string, boolean> = {};
      categories.forEach((c) => {
        next[c.key] = true;
      });
      setExpandedCats(next);
    }
  };

  const toggleCategory = (key: string) =>
    setExpandedCats((prev) => ({ ...prev, [key]: !prev[key] }));

  const toggleSubcategory = (catKey: string, subKey: string) => {
    const id = `${catKey}::${subKey}`;
    setExpandedSubs((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const selectedKeyMissing =
    (selectedProvider === 'openai' && !hasOpenaiKey) ||
    (selectedProvider === 'gemini' && !hasGeminiKey);

  const buildDisabled = isBuilding || isLoading || currentSampleCount === 0 || !hasAnyKey || selectedKeyMissing;
  const showLowSampleBanner =
    !isLoading &&
    ((snapshot?.lowSampleWarning ?? false) || (currentSampleCount > 0 && currentSampleCount < 30));

  const providerLabel = (p: SemanticTreeProvider) => (p === 'openai' ? 'GPT' : 'Gemini');

  return (
    <section className="ui-card overflow-hidden">
      {/* Header & Controls Toolbar */}
      <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <GitBranch size={16} className="text-indigo-500 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
          </div>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {headerSlot}

          {/* Period Pills */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
            {PERIOD_OPTIONS.map((days) => {
              const active = periodDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  onClick={() => onPeriodDaysChange(days)}
                  className={`px-2.5 h-7 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {isUz ? `${days} kun` : `${days} дн.`}
                </button>
              );
            })}
          </div>

          {/* Provider Selector */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
            {(['openai', 'gemini'] as SemanticTreeProvider[]).map((prov) => {
              const available = prov === 'openai' ? hasOpenaiKey : hasGeminiKey;
              const active = selectedProvider === prov;
              const missingTitle =
                prov === 'openai'
                  ? isUz
                    ? 'OpenAI API kaliti sozlanmagan'
                    : 'API-ключ OpenAI не настроен'
                  : isUz
                    ? 'Gemini API kaliti sozlanmagan'
                    : 'API-ключ Gemini не настроен';
              return (
                <button
                  key={prov}
                  type="button"
                  disabled={!available && !isLoading}
                  onClick={() => onSelectedProviderChange(prov)}
                  title={!available && !isLoading ? missingTitle : providerLabel(prov)}
                  className={`px-2.5 h-7 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    !available && !isLoading
                      ? 'opacity-40 cursor-not-allowed text-slate-400 dark:text-slate-500'
                      : active
                        ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm cursor-pointer'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer'
                  }`}
                >
                  {providerLabel(prov)}
                </button>
              );
            })}
          </div>

          {/* Build / Refresh Button */}
          <button
            type="button"
            disabled={buildDisabled}
            onClick={onBuild}
            className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isBuilding ? (
              <Loader2 size={13} className="animate-spin" />
            ) : snapshot ? (
              <RefreshCw size={13} />
            ) : (
              <Sparkles size={13} />
            )}
            <span>
              {isBuilding
                ? isUz
                  ? 'Qurilmoqda...'
                  : 'Построение...'
                : snapshot
                  ? isUz
                    ? 'Yangilash'
                    : 'Обновить'
                  : isUz
                    ? 'Daraxt qurish'
                    : 'Построить'}
            </span>
          </button>
        </div>
      </div>

      {/* Meta & Live Count Strip */}
      {!isLoading && data && (
        <div className="px-5 py-2.5 bg-slate-50/70 dark:bg-slate-800/30 border-b border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Layers size={13} className="text-slate-400" />
              {isUz
                ? `${periodDays} kun uchun yozuvlar: ${currentSampleCount}`
                : `Доступно записей за ${periodDays} дн.: ${currentSampleCount}`}
            </span>

            {snapshot && (
              <>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/50 font-medium">
                  {providerLabel(snapshot.provider)}
                  {snapshot.aiModel ? ` · ${snapshot.aiModel}` : ''}
                </span>
                <span className="tabular-nums">
                  {isUz
                    ? `Tahlil: ${snapshot.sampleCount} ta`
                    : `В снимке: ${snapshot.sampleCount}`}
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock size={12} className="text-slate-400" />
                  {formatDateTime(snapshot.createdAt, isUz)}
                </span>
              </>
            )}
          </div>

          {categories.length > 0 && (
            <button
              type="button"
              onClick={toggleAll}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              {allExpanded
                ? isUz
                  ? 'Barchasini yig‘ish'
                  : 'Свернуть всё'
                : isUz
                  ? 'Barchasini yoyish'
                  : 'Развернуть всё'}
            </button>
          )}
        </div>
      )}

      {/* Alerts */}
      <div className="space-y-2.5 px-5 empty:hidden pt-3">
        {(isError || buildError) && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>
              {buildError ||
                (isUz
                  ? "Ma'lumotlarni yuklashda xatolik yuz berdi"
                  : 'Не удалось загрузить данные дерева тем')}
            </span>
          </div>
        )}

        {!isLoading && data && !hasAnyKey && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>
              {isUz
                ? "Hisob uchun OpenAI yoki Gemini API kaliti sozlanmagan. Mavzular daraxtini qurish uchun admin sozlamalarida kalit qo'shing."
                : 'Для аккаунта не настроен API-ключ OpenAI или Gemini. Добавьте ключ в настройках, чтобы построить дерево тем.'}
            </span>
          </div>
        )}

        {showLowSampleBanner && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-500" />
            <span>
              {isUz
                ? "Yozuvlar soni kam (30 tadan kam). Mavzular daraxti 30–50+ qo'ng'iroqda eng aniq ishlaydi, lekin hozir ham qurish mumkin."
                : 'Мало данных (меньше 30 записей). Дерево тем точнее всего работает на 30–50+ звонках, но построить его можно уже сейчас.'}
            </span>
          </div>
        )}
      </div>

      {/* Body */}
      {isLoading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 size={24} className="animate-spin text-indigo-600" />
          <span className="text-[13px]">{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
        </div>
      ) : !snapshot ? (
        <div className="p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-500 mx-auto flex items-center justify-center">
            <GitBranch size={24} />
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isUz ? 'Mavzular daraxti hali qurilmagan' : 'Дерево тем ещё не построено'}
          </h3>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {currentSampleCount === 0
              ? isUz
                ? `Tanlangan ${periodDays} kunlik davr uchun tahlil qilingan yozuvlar topilmadi.`
                : `За выбранный период (${periodDays} дн.) нет данных для кластеризации.`
              : isUz
                ? `AI ${currentSampleCount} ta yozuvni ikki darajali mavzular daraxtiga guruhlaydi.`
                : `AI сгруппирует ${currentSampleCount} записей в двухуровневое дерево тем с примерами.`}
          </p>
          <div className="pt-1">
            <button
              type="button"
              disabled={buildDisabled}
              onClick={onBuild}
              className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[13px] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              {isBuilding ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              <span>
                {isBuilding
                  ? isUz
                    ? 'Qurilmoqda...'
                    : 'Построение...'
                  : isUz
                    ? 'Daraxtni qurish'
                    : 'Построить дерево'}
              </span>
            </button>
          </div>
        </div>
      ) : categories.length === 0 ? (
        <div className="p-12 text-center space-y-2 text-slate-400">
          <GitBranch size={28} className="mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-[13px] text-slate-500 dark:text-slate-400">
            {isUz
              ? "Ushbu davr uchun mavzular ajratib bo'lmadi."
              : 'За этот период не удалось выделить устойчивые темы.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200/80 dark:divide-slate-800 mt-3 border-t border-slate-200/80 dark:border-slate-800">
          {categories.map((cat) => {
            const isCatOpen = !!expandedCats[cat.key];
            return (
              <div key={cat.key}>
                {/* L1 Category Row */}
                <button
                  type="button"
                  onClick={() => toggleCategory(cat.key)}
                  className="w-full px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {isCatOpen ? (
                      <ChevronDown size={16} className="text-slate-400 shrink-0" />
                    ) : (
                      <ChevronRight size={16} className="text-slate-400 shrink-0" />
                    )}
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {cat.title}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                      {cat.count}
                    </span>
                    <DeltaBadge delta={cat.deltaPercent} />
                  </div>

                  <div className="flex items-center gap-3 pl-6 sm:pl-0 sm:w-56 shrink-0">
                    <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, cat.percent))}%` }}
                      />
                    </div>
                    <span className="w-11 text-right text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                      {formatPercent(cat.percent)}%
                    </span>
                  </div>
                </button>

                {/* L2 Subcategories */}
                {isCatOpen && cat.subcategories.length > 0 && (
                  <div className="bg-slate-50/40 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800/70 divide-y divide-slate-100 dark:divide-slate-800/60">
                    {cat.subcategories.map((sub) => {
                      const subId = `${cat.key}::${sub.key}`;
                      const isSubOpen = !!expandedSubs[subId];
                      const hasExamples = sub.examples && sub.examples.length > 0;
                      return (
                        <div key={sub.key} className="pl-8 sm:pl-11 pr-5">
                          <div className="py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 border-l-2 border-indigo-200/80 dark:border-indigo-900/70 pl-3.5">
                            <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                              <span className="text-[13px] font-medium text-slate-800 dark:text-slate-200">
                                {sub.title}
                              </span>
                              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                                {sub.count}
                              </span>
                              <DeltaBadge delta={sub.deltaPercent} />
                            </div>

                            <div className="flex items-center gap-3 sm:w-auto shrink-0">
                              <div className="w-24 sm:w-32 h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-indigo-400 dark:bg-indigo-500/80 transition-all"
                                  style={{ width: `${Math.min(100, Math.max(0, sub.percent))}%` }}
                                />
                              </div>
                              <span className="w-11 text-right text-xs font-medium tabular-nums text-slate-600 dark:text-slate-300">
                                {formatPercent(sub.percent)}%
                              </span>
                              {hasExamples && (
                                <button
                                  type="button"
                                  onClick={() => toggleSubcategory(cat.key, sub.key)}
                                  className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                                    isSubOpen
                                      ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300'
                                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  <MessageSquareQuote size={12} />
                                  <span className="tabular-nums">{sub.examples.length}</span>
                                  {isSubOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Examples List */}
                          {isSubOpen && hasExamples && (
                            <div className="border-l-2 border-indigo-200/80 dark:border-indigo-900/70 pl-3.5 pb-3 pt-1 space-y-2">
                              {sub.examples.map((ex, idx) => {
                                const clickable = Boolean(onExampleClick && ex.callId);
                                const content = (
                                  <>
                                    <p className="text-[13px] text-slate-700 dark:text-slate-200 leading-snug">
                                      «{ex.text}»
                                    </p>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                      {ex.managerName && (
                                        <span className="inline-flex items-center gap-1">
                                          <User size={11} />
                                          {ex.managerName}
                                        </span>
                                      )}
                                      {ex.callDate && (
                                        <span className="inline-flex items-center gap-1 tabular-nums">
                                          <Clock size={11} />
                                          {formatDateTime(ex.callDate, isUz)}
                                        </span>
                                      )}
                                      {ex.score !== null && ex.score !== undefined && (
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium tabular-nums">
                                          {isUz ? 'Ball' : 'Балл'}: {ex.score}
                                        </span>
                                      )}
                                      {clickable && (
                                        <span className="ml-auto inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium">
                                          <span>{isUz ? "Qo'ng'iroqni ochish" : 'Открыть звонок'}</span>
                                          <ExternalLink size={11} />
                                        </span>
                                      )}
                                    </div>
                                  </>
                                );
                                return clickable ? (
                                  <button
                                    key={`${ex.itemId}-${idx}`}
                                    type="button"
                                    onClick={() => onExampleClick?.(ex)}
                                    className="w-full text-left p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/30 dark:hover:bg-indigo-950/20 transition-colors cursor-pointer"
                                  >
                                    {content}
                                  </button>
                                ) : (
                                  <div
                                    key={`${ex.itemId}-${idx}`}
                                    className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
                                  >
                                    {content}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
