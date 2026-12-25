import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { FoldVertical, Maximize2, Minus, Plus, RotateCcw, UnfoldVertical } from 'lucide-react';
import { CategoryTreeNode, RootTreeNode, SubcategoryTreeNode } from './SemanticTreeNodes';
import {
  pickCategoryColor,
  type SemanticTreeCategory,
  type SemanticTreeSubcategory,
} from './types';

interface ConnectorPath {
  id: string;
  d: string;
  color: string;
  strokeWidth: number;
  highlighted: boolean;
  endX: number;
  endY: number;
}

interface SemanticTreeCanvasProps {
  rootTitle: string;
  totalCount: number;
  unitLabel: string;
  dateRangeLabel?: string;
  categoriesLabel: string;
  categories: SemanticTreeCategory[];
  expandedCats: Record<string, boolean>;
  selectedSubKey: string | null;
  snapshotKey: number | string;
  isUz: boolean;
  onToggleCategory: (catKey: string) => void;
  onSelectSubcategory: (cat: SemanticTreeCategory, sub: SemanticTreeSubcategory, index: number) => void;
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
  allExpanded?: boolean;
  allCollapsed?: boolean;
}

const MIN_ZOOM = 0.55;
const MAX_ZOOM = 1.5;
const ZOOM_STEP = 0.1;

function makeBezier(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(44, (x2 - x1) * 0.5);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function calcStrokeWidth(percent: number): number {
  const clamped = Math.max(0, Math.min(100, percent || 0));
  return Math.min(4, Math.max(1.5, 1.5 + (clamped / 100) * 3.0));
}

export default function SemanticTreeCanvas({
  rootTitle,
  totalCount,
  unitLabel,
  dateRangeLabel,
  categoriesLabel,
  categories,
  expandedCats,
  selectedSubKey,
  snapshotKey,
  isUz,
  onToggleCategory,
  onSelectSubcategory,
  onExpandAll,
  onCollapseAll,
  allExpanded,
  allCollapsed,
}: SemanticTreeCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const catRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const subRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);

  const [hoveredCatKey, setHoveredCatKey] = useState<string | null>(null);
  const [hoveredSubId, setHoveredSubId] = useState<string | null>(null);

  const [connectors, setConnectors] = useState<ConnectorPath[]>([]);
  const [svgSize, setSvgSize] = useState({ w: 1, h: 1 });

  const recomputeConnectors = useCallback(() => {
    const stageEl = stageRef.current;
    const rootEl = rootRef.current;
    if (!stageEl || !rootEl) {
      setConnectors([]);
      return;
    }

    const stageRect = stageEl.getBoundingClientRect();
    const safeZoom = zoom || 1;
    const width = Math.max(1, stageRect.width / safeZoom);
    const height = Math.max(1, stageRect.height / safeZoom);

    const toPort = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return {
        left: (r.left - stageRect.left) / safeZoom,
        right: (r.right - stageRect.left) / safeZoom,
        centerY: (r.top + r.height / 2 - stageRect.top) / safeZoom,
      };
    };

    const rootPort = toPort(rootEl);
    const nextPaths: ConnectorPath[] = [];

    categories.forEach((cat, idx) => {
      const catEl = catRefs.current[cat.key];
      if (!catEl) return;
      const color = pickCategoryColor(cat.title, idx);
      const catPort = toPort(catEl);
      const isCatHovered =
        hoveredCatKey === cat.key ||
        Boolean(hoveredSubId && hoveredSubId.startsWith(`${cat.key}::`));

      nextPaths.push({
        id: `root->${cat.key}`,
        d: makeBezier(rootPort.right + 4, rootPort.centerY, catPort.left - 1, catPort.centerY),
        color: color.stroke,
        strokeWidth: calcStrokeWidth(cat.percent),
        highlighted: isCatHovered,
        endX: catPort.left,
        endY: catPort.centerY,
      });

      if (expandedCats[cat.key] && cat.subcategories?.length) {
        cat.subcategories.forEach((sub) => {
          const subId = `${cat.key}::${sub.key}`;
          const subEl = subRefs.current[subId];
          if (!subEl) return;
          const subPort = toPort(subEl);
          const isSubHovered = hoveredCatKey === cat.key || hoveredSubId === subId;

          nextPaths.push({
            id: `${cat.key}->${subId}`,
            d: makeBezier(catPort.right + 17, catPort.centerY, subPort.left - 1, subPort.centerY),
            color: color.stroke,
            strokeWidth: calcStrokeWidth(sub.percent),
            highlighted: isSubHovered,
            endX: subPort.left,
            endY: subPort.centerY,
          });
        });
      }
    });

    setSvgSize({ w: width, h: height });
    setConnectors(nextPaths);
  }, [categories, expandedCats, hoveredCatKey, hoveredSubId, zoom]);

  useLayoutEffect(() => {
    const raf = requestAnimationFrame(recomputeConnectors);
    const stageEl = stageRef.current;
    if (!stageEl || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', recomputeConnectors);
      return () => {
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', recomputeConnectors);
      };
    }

    const ro = new ResizeObserver(() => recomputeConnectors());
    ro.observe(stageEl);
    window.addEventListener('resize', recomputeConnectors);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', recomputeConnectors);
    };
  }, [recomputeConnectors, snapshotKey]);

  const handleFitView = useCallback(() => {
    const vp = viewportRef.current;
    const st = stageRef.current;
    if (!vp || !st) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const contentW = st.scrollWidth;
    const contentH = st.scrollHeight;
    if (contentW <= 0 || contentH <= 0) return;
    const fitZoom = Math.min(
      1,
      Math.max(MIN_ZOOM, Math.min((vp.clientWidth - 48) / contentW, (vp.clientHeight - 48) / contentH))
    );
    const rounded = Math.round(fitZoom * 20) / 20;
    setZoom(rounded);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-node-card="true"]') || target.closest('button')) return;
    panStartRef.current = { x: e.clientX, y: e.clientY, originX: pan.x, originY: pan.y };
    setIsPanning(true);
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const start = panStartRef.current;
    if (!start) return;
    setPan({
      x: start.originX + (e.clientX - start.x),
      y: start.originY + (e.clientY - start.y),
    });
  };

  const endPan = () => {
    panStartRef.current = null;
    setIsPanning(false);
  };

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className="relative h-[620px] sm:h-[660px] w-full overflow-hidden bg-slate-50/80 dark:bg-slate-950/60 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:20px_20px]">
      {/* Scrollable & Pannable Viewport */}
      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={endPan}
        onMouseLeave={endPan}
        className={`h-full w-full overflow-auto p-8 ${isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'}`}
      >
        <div
          ref={stageRef}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="relative inline-flex items-center gap-[92px] min-w-[940px] pr-16 pb-12 transition-transform duration-75 ease-out will-change-transform"
        >
          {/* Measured SVG Cubic-Bezier Connectors */}
          <svg
            width={svgSize.w}
            height={svgSize.h}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
          >
            {connectors.map((c) => (
              <g key={c.id}>
                <path
                  d={c.d}
                  fill="none"
                  stroke={c.color}
                  strokeWidth={c.highlighted ? c.strokeWidth + 0.8 : c.strokeWidth}
                  strokeLinecap="round"
                  strokeOpacity={c.highlighted ? 0.9 : 0.4}
                  className="transition-[stroke-opacity,stroke-width] duration-150"
                />
                <circle
                  cx={c.endX}
                  cy={c.endY}
                  r={c.highlighted ? 3.5 : 2.5}
                  fill={c.color}
                  fillOpacity={c.highlighted ? 0.95 : 0.6}
                />
              </g>
            ))}
          </svg>

          {/* Column 0: Root Node */}
          <div className="relative z-10 shrink-0">
            <RootTreeNode
              ref={rootRef}
              title={rootTitle}
              count={totalCount}
              unitLabel={unitLabel}
              dateRangeLabel={dateRangeLabel}
              categoriesCount={categories.length}
              categoriesLabel={categoriesLabel}
            />
          </div>

          {/* Columns 1 & 2: Paired Branch Rows (zero crossing Bezier curves) */}
          <div className="relative z-10 flex flex-col gap-6">
            {categories.map((cat, idx) => {
              const color = pickCategoryColor(cat.title, idx);
              const isOpen = !!expandedCats[cat.key] && (cat.subcategories?.length ?? 0) > 0;

              return (
                <div key={cat.key} className="flex items-center gap-[96px]">
                  <CategoryTreeNode
                    ref={(el) => {
                      catRefs.current[cat.key] = el;
                    }}
                    category={cat}
                    color={color}
                    isExpanded={isOpen}
                    isHovered={hoveredCatKey === cat.key}
                    onToggle={() => onToggleCategory(cat.key)}
                    onHoverChange={(h) => setHoveredCatKey(h ? cat.key : null)}
                  />

                  {isOpen && (
                    <div className="flex flex-col gap-3">
                      {cat.subcategories.map((sub) => {
                        const subId = `${cat.key}::${sub.key}`;
                        return (
                          <SubcategoryTreeNode
                            key={sub.key}
                            ref={(el) => {
                              subRefs.current[subId] = el;
                            }}
                            subcategory={sub}
                            color={color}
                            isSelected={selectedSubKey === subId}
                            isHovered={hoveredSubId === subId}
                            onSelect={() => onSelectSubcategory(cat, sub, idx)}
                            onHoverChange={(h) => setHoveredSubId(h ? subId : null)}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Floating Zoom & Fit Controls */}
      <div className="absolute bottom-4 right-4 z-20 inline-flex items-center gap-0.5 p-1 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200/90 dark:border-slate-700/80 shadow-lg">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - ZOOM_STEP) * 100) / 100))}
          disabled={zoom <= MIN_ZOOM}
          title={isUz ? 'Kichiklashtirish' : 'Уменьшить'}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer transition-colors"
        >
          <Minus size={14} />
        </button>
        <span className="w-11 text-center text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-200 select-none">
          {zoomPercent}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + ZOOM_STEP) * 100) / 100))}
          disabled={zoom >= MAX_ZOOM}
          title={isUz ? 'Kattalashtirish' : 'Увеличить'}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer transition-colors"
        >
          <Plus size={14} />
        </button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        <button
          type="button"
          onClick={handleFitView}
          title={isUz ? 'Ekranga moslash' : 'Вместить в экран'}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
        >
          <Maximize2 size={13} />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          title={isUz ? 'Tiklash' : 'Сбросить масштаб'}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
        >
          <RotateCcw size={13} />
        </button>
        {(onExpandAll || onCollapseAll) && (
          <>
            <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
            <button
              type="button"
              onClick={onExpandAll}
              disabled={!onExpandAll || allExpanded}
              title={isUz ? 'Barchasini yoyish' : 'Развернуть всё'}
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer transition-colors"
            >
              <UnfoldVertical size={13} />
            </button>
            <button
              type="button"
              onClick={onCollapseAll}
              disabled={!onCollapseAll || allCollapsed}
              title={isUz ? "Barchasini yig'ish" : 'Свернуть всё'}
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer transition-colors"
            >
              <FoldVertical size={13} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
