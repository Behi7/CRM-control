import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Clock,
  GitBranch,
  Layers,
  Loader2,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import SemanticTreeCanvas from './semantic_tree/SemanticTreeCanvas';
import SemanticTreeDrawer from './semantic_tree/SemanticTreeDrawer';
import {
  formatDateTime,
  pickCategoryColor,
  type SemanticTreeCategory,
  type SemanticTreePanelProps,
  type SemanticTreeSubcategory,
} from './semantic_tree/types';

export * from './semantic_tree/types';

interface SelectedSubState {
  category: SemanticTreeCategory;
  subcategory: SemanticTreeSubcategory;
  index: number;
}

function formatRecordsLabel(count: number, isUz: boolean): string {
  if (isUz) return `${count} yozuv`;
  const mod100 = Math.abs(count) % 100;
  const mod10 = Math.abs(count) % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} записей`;
  if (mod10 === 1) return `${count} запись`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} записи`;
  return `${count} записей`;
}

function buildInitialExpanded(cats?: SemanticTreeCategory[]): Record<string, boolean> {
  if (!cats?.length) return {};
  const initial: Record<string, boolean> = {};
  const expandCount = cats.length <= 6 ? cats.length : 4;
  cats.slice(0, expandCount).forEach((cat) => {
    if (cat.subcategories?.length) {
      initial[cat.key] = true;
    }
  });
  return initial;
}

export default function SemanticTreePanel({
  title,
  subtitle,
  rootTitle,
  unitLabel,
  dateRangeLabel,
  data,
  isLoading,
  isError,
  buildError,
  onExampleClick,
  headerSlot,
}: SemanticTreePanelProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  const snapshot = data?.snapshot ?? null;
  const hasAnyKey = Boolean(data?.hasOpenaiKey || data?.hasGeminiKey);
  const currentSampleCount = data?.currentSampleCount ?? 0;
  const categories = snapshot?.categories ?? [];

  const [prevSnapshotId, setPrevSnapshotId] = useState<number | undefined>(snapshot?.id);
  const [expandedCats, setExpandedCats] = useState<Record<string, boolean>>(() =>
    buildInitialExpanded(snapshot?.categories)
  );
  const [selectedSub, setSelectedSub] = useState<SelectedSubState | null>(null);

  // Synchronously reset expanded branches on snapshot change so bilateral auto-fit measures the final layout
  if (snapshot?.id !== prevSnapshotId) {
    setPrevSnapshotId(snapshot?.id);
    setSelectedSub(null);
    setExpandedCats(buildInitialExpanded(snapshot?.categories));
  }

  const expandableCategories = useMemo(
    () => categories.filter((c) => (c.subcategories?.length ?? 0) > 0),
    [categories]
  );

  const allExpanded = useMemo(
    () => expandableCategories.length > 0 && expandableCategories.every((c) => expandedCats[c.key]),
    [expandableCategories, expandedCats]
  );

  const allCollapsed = useMemo(
    () => expandableCategories.length > 0 && expandableCategories.every((c) => !expandedCats[c.key]),
    [expandableCategories, expandedCats]
  );

  const handleExpandAll = () => {
    const next: Record<string, boolean> = {};
    expandableCategories.forEach((c) => {
      next[c.key] = true;
    });
    setExpandedCats(next);
  };

  const handleCollapseAll = () => setExpandedCats({});

  const toggleCategory = (key: string) =>
    setExpandedCats((prev) => ({ ...prev, [key]: !prev[key] }));

  const selectedSubKey = selectedSub
    ? `${selectedSub.category.key}::${selectedSub.subcategory.key}`
    : null;

  const resolvedUnit = unitLabel ?? (isUz ? 'ta' : 'зв.');
  const resolvedCategoriesLabel = isUz ? 'guruh' : 'тем';

  return (
    <section className="ui-card overflow-hidden">
      {/* Compact Toolbar */}
      <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <GitBranch size={16} className="text-indigo-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          {!isLoading && data && (
            <div className="inline-flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Layers size={12} className="text-indigo-500" />
                {formatRecordsLabel(snapshot ? snapshot.sampleCount : currentSampleCount, isUz)}
              </span>
              {snapshot?.createdAt && (
                <>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <Clock size={11} />
                    {formatDateTime(snapshot.createdAt, isUz)}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {headerSlot && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {headerSlot}
          </div>
        )}
      </div>

      {/* Inline Status / Warning Banners */}
      <div className="space-y-2 px-5 py-2.5 empty:hidden border-b border-slate-200/70 dark:border-slate-800/80 bg-white dark:bg-slate-900">
        {(isError || buildError) && (
          <div className="flex items-start gap-2.5 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle size={14} className="shrink-0 mt-0.5" />
            <span>
              {buildError ||
                (isUz
                  ? "Ma'lumotlarni yuklashda xatolik yuz berdi"
                  : 'Не удалось загрузить данные дерева тем')}
            </span>
          </div>
        )}

        {!isLoading && data && !hasAnyKey && (
          <div className="flex items-start gap-2.5 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-500" />
            <span>
              {isUz
                ? "Tahlil vaqtincha mavjud emas — sozlamalarda kalit ko'rsatilmagan."
                : 'Анализ временно недоступен — не настроен ключ в настройках.'}
            </span>
          </div>
        )}
      </div>

      {/* Main Mind-Map Canvas or Empty/Loading States */}
      {isLoading ? (
        <div className="h-[460px] flex flex-col items-center justify-center gap-3 text-slate-400 bg-slate-50/60 dark:bg-slate-950/40 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:20px_20px]">
          <Loader2 size={24} className="animate-spin text-indigo-600" />
          <span className="text-[13px]">{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
        </div>
      ) : !snapshot ? (
        <div className="h-[460px] px-6 flex flex-col items-center justify-center text-center gap-3 bg-slate-50/60 dark:bg-slate-950/40 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:20px_20px]">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <GitBranch size={24} />
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isUz ? 'Mavzular daraxti hali shakllantirilmagan' : 'Дерево тем ещё не сформировано'}
          </h3>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 max-w-md">
            {isUz
              ? "Navbatdagi avtomatik yangilanishdan so'ng bu yerda ko'rinadi"
              : 'Отобразится здесь после очередного автоматического обновления'}
          </p>
        </div>
      ) : categories.length === 0 ? (
        <div className="h-[420px] px-6 flex flex-col items-center justify-center text-center gap-2 text-slate-400 bg-slate-50/60 dark:bg-slate-950/40 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:20px_20px]">
          <GitBranch size={28} className="text-slate-300 dark:text-slate-600" />
          <p className="text-[13px] text-slate-500 dark:text-slate-400">
            {isUz
              ? "Ushbu davr uchun mavzular ajratib bo'lmadi."
              : 'За этот период не удалось выделить устойчивые темы.'}
          </p>
        </div>
      ) : (
        <SemanticTreeCanvas
          rootTitle={rootTitle || title}
          totalCount={snapshot.sampleCount}
          unitLabel={resolvedUnit}
          dateRangeLabel={dateRangeLabel}
          categoriesLabel={resolvedCategoriesLabel}
          categories={categories}
          expandedCats={expandedCats}
          selectedSubKey={selectedSubKey}
          snapshotKey={snapshot.id}
          isUz={isUz}
          onToggleCategory={toggleCategory}
          onSelectSubcategory={(category, subcategory, index) =>
            setSelectedSub({ category, subcategory, index })
          }
          onExpandAll={expandableCategories.length > 0 ? handleExpandAll : undefined}
          onCollapseAll={expandableCategories.length > 0 ? handleCollapseAll : undefined}
          allExpanded={allExpanded}
          allCollapsed={allCollapsed}
        />
      )}

      {/* Right-hand Slide-over Examples Drawer */}
      {selectedSub && (
        <SemanticTreeDrawer
          category={selectedSub.category}
          subcategory={selectedSub.subcategory}
          color={pickCategoryColor(selectedSub.category.title, selectedSub.index)}
          isUz={isUz}
          onClose={() => setSelectedSub(null)}
          onExampleClick={(ex) => {
            if (onExampleClick && ex.callId) {
              setSelectedSub(null);
              onExampleClick(ex);
            }
          }}
        />
      )}
    </section>
  );
}
