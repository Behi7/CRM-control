import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { FoldVertical, Maximize2, Minus, Plus, UnfoldVertical } from 'lucide-react';
import {
  CategoryTreeNode,
  RootTreeNode,
  SubcategoryTreeNode,
  type MindMapSide,
} from './SemanticTreeNodes';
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

interface BranchEntry {
  cat: SemanticTreeCategory;
  idx: number;
  side: MindMapSide;
}

interface ViewState {
  zoom: number;
  pan: { x: number; y: number };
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

const MIN_ZOOM = 0.42;
const FIT_MAX_ZOOM = 1.05;
const MAX_ZOOM = 1.5;
const ZOOM_STEP = 0.1;
const FIT_PADDING = 48;

function makeBezier(x1: number, y1: number, x2: number, y2: number): string {
  const half = Math.max(30, Math.abs(x2 - x1) * 0.5);
  const cOffset = x2 >= x1 ? half : -half;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + cOffset).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - cOffset).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function calcStrokeWidth(percent: number): number {
  const clamped = Math.max(0, Math.min(100, percent || 0));
  return Math.min(4, Math.max(1.5, 1.5 + (clamped / 100) * 2.5));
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
  const lastFittedKeyRef = useRef<string | number | null>(null);
  const userAdjustedRef = useRef(false);
  const lastVpSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  const [view, setView] = useState<ViewState>({ zoom: 1, pan: { x: 0, y: 0 } });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);

  const [hoveredCatKey, setHoveredCatKey] = useState<string | null>(null);
  const [hoveredSubId, setHoveredSubId] = useState<string | null>(null);

  const [connectors, setConnectors] = useState<ConnectorPath[]>([]);
  const [svgSize, setSvgSize] = useState({ w: 1, h: 1 });

  // Static index-alternating split keeps categories anchored to their side on expand/collapse
  const { leftEntries, rightEntries, allEntries } = useMemo(() => {
    const left: BranchEntry[] = [];
    const right: BranchEntry[] = [];
    categories.forEach((cat, idx) => {
      if (idx % 2 === 0) {
        right.push({ cat, idx, side: 'right' });
      } else {
        left.push({ cat, idx, side: 'left' });
      }
    });
    return { leftEntries: left, rightEntries: right, allEntries: [...right, ...left] };
  }, [categories]);

  const recomputeConnectors = useCallback(() => {
    const stageEl = stageRef.current;
    const rootEl = rootRef.current;
    if (!stageEl || !rootEl) {
      setConnectors([]);
      return;
    }

    const stageRect = stageEl.getBoundingClientRect();
    const baseW = stageEl.offsetWidth;
    const baseH = stageEl.offsetHeight;
    const scale = baseW > 0 ? stageRect.width / baseW : view.zoom || 1;
    if (!Number.isFinite(scale) || scale <= 0) return;

    const width = Math.max(1, baseW || stageRect.width / scale);
    const height = Math.max(1, baseH || stageRect.height / scale);
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;

    const toPort = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return {
        left: (r.left - stageRect.left) / scale,
        right: (r.right - stageRect.left) / scale,
        centerY: (r.top + r.height / 2 - stageRect.top) / scale,
      };
    };

    const rootPort = toPort(rootEl);
    const nextPaths: ConnectorPath[] = [];

    allEntries.forEach(({ cat, idx, side }) => {
      const catEl = catRefs.current[cat.key];
      if (!catEl) return;
      const isLeft = side === 'left';
      const color = pickCategoryColor(cat.title, idx);
      const catPort = toPort(catEl);
      const isCatHovered =
        hoveredCatKey === cat.key ||
        Boolean(hoveredSubId && hoveredSubId.startsWith(`${cat.key}::`));

      const rootStartX = isLeft ? rootPort.left - 4 : rootPort.right + 4;
      const catEndX = isLeft ? catPort.right + 1 : catPort.left - 1;

      nextPaths.push({
        id: `root->${cat.key}`,
        d: makeBezier(rootStartX, rootPort.centerY, catEndX, catPort.centerY),
        color: color.stroke,
        strokeWidth: calcStrokeWidth(cat.percent),
        highlighted: isCatHovered,
        endX: isLeft ? catPort.right : catPort.left,
        endY: catPort.centerY,
      });

      if (expandedCats[cat.key] && cat.subcategories?.length) {
        const pillEl = catEl.querySelector<HTMLElement>('[data-port-pill="true"]');
        const pillPort = pillEl ? toPort(pillEl) : null;
        const subStartX = pillPort
          ? isLeft
            ? pillPort.left - 1
            : pillPort.right + 1
          : isLeft
            ? catPort.left - 1
            : catPort.right + 1;
        const subStartY = pillPort ? pillPort.centerY : catPort.centerY;

        cat.subcategories.forEach((sub) => {
          const subId = `${cat.key}::${sub.key}`;
          const subEl = subRefs.current[subId];
          if (!subEl) return;
          const subPort = toPort(subEl);
          const isSubHovered = hoveredCatKey === cat.key || hoveredSubId === subId;
          const subEndX = isLeft ? subPort.right + 1 : subPort.left - 1;

          nextPaths.push({
            id: `${cat.key}->${subId}`,
            d: makeBezier(subStartX, subStartY, subEndX, subPort.centerY),
            color: color.stroke,
            strokeWidth: calcStrokeWidth(sub.percent),
            highlighted: isSubHovered,
            endX: isLeft ? subPort.right : subPort.left,
            endY: subPort.centerY,
          });
        });
      }
    });

    setSvgSize((prev) =>
      Math.abs(prev.w - width) < 0.5 && Math.abs(prev.h - height) < 0.5 ? prev : { w: width, h: height }
    );
    setConnectors(nextPaths);
  }, [allEntries, expandedCats, hoveredCatKey, hoveredSubId, view.zoom]);

  const computeCenteredView = useCallback((targetZoom: number): ViewState => {
    const vp = viewportRef.current;
    const st = stageRef.current;
    if (!vp || !st || !Number.isFinite(targetZoom) || targetZoom <= 0) {
      return { zoom: 1, pan: { x: 0, y: 0 } };
    }
    const vpW = vp.clientWidth;
    const vpH = vp.clientHeight;
    const stageW = st.offsetWidth;
    const stageH = st.offsetHeight;
    if (
      !Number.isFinite(vpW) ||
      !Number.isFinite(vpH) ||
      !Number.isFinite(stageW) ||
      !Number.isFinite(stageH) ||
      vpW <= 0 ||
      vpH <= 0 ||
      stageW <= 0 ||
      stageH <= 0
    ) {
      return { zoom: targetZoom, pan: { x: 0, y: 0 } };
    }
    const scaledW = stageW * targetZoom;
    const scaledH = stageH * targetZoom;

    let x = (vpW - scaledW) / 2;
    if (scaledW > vpW && rootRef.current) {
      const stageRect = st.getBoundingClientRect();
      const rootRect = rootRef.current.getBoundingClientRect();
      const currentScale = stageW > 0 ? stageRect.width / stageW : 0;
      if (Number.isFinite(currentScale) && currentScale > 0 && rootRect.width > 0) {
        const rootCenterX = (rootRect.left + rootRect.width / 2 - stageRect.left) / currentScale;
        if (Number.isFinite(rootCenterX)) {
          x = vpW / 2 - rootCenterX * targetZoom;
        }
      }
    }

    // stageRef uses items-center so RootTreeNode sits at stageH / 2; centering via
    // (vpH - scaledH) / 2 keeps the root node vertically centered even for tall trees.
    const y = (vpH - scaledH) / 2;

    return {
      zoom: targetZoom,
      pan: { x: Math.round(x), y: Math.round(y) },
    };
  }, []);

  const fitToView = useCallback((): boolean => {
    const vp = viewportRef.current;
    const st = stageRef.current;
    if (!vp || !st) return false;
    const vpW = vp.clientWidth;
    const vpH = vp.clientHeight;
    const stageW = st.offsetWidth;
    const stageH = st.offsetHeight;
    if (
      !Number.isFinite(vpW) ||
      !Number.isFinite(vpH) ||
      !Number.isFinite(stageW) ||
      !Number.isFinite(stageH) ||
      vpW <= 0 ||
      vpH <= 0 ||
      stageW <= 0 ||
      stageH <= 0
    ) {
      return false;
    }

    const availW = Math.max(1, vpW - FIT_PADDING * 2);
    const availH = Math.max(1, vpH - FIT_PADDING * 2);
    const rawZoom = Math.min(availW / stageW, availH / stageH);
    if (!Number.isFinite(rawZoom) || rawZoom <= 0) return false;

    const clamped = Math.min(FIT_MAX_ZOOM, Math.max(MIN_ZOOM, rawZoom));
    const rounded = Math.round(clamped * 100) / 100;
    lastVpSizeRef.current = { w: vpW, h: vpH };
    setView(computeCenteredView(rounded));
    return true;
  }, [computeCenteredView]);

  // Automatically fit & center on mount and whenever tree content signature changes
  useLayoutEffect(() => {
    if (lastFittedKeyRef.current === snapshotKey) return;
    let cancelled = false;
    userAdjustedRef.current = false;

    if (fitToView()) {
      lastFittedKeyRef.current = snapshotKey;
    }

    const raf = requestAnimationFrame(() => {
      if (cancelled || userAdjustedRef.current) return;
      if (fitToView()) {
        lastFittedKeyRef.current = snapshotKey;
      }
      recomputeConnectors();
    });

    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fonts?.ready) {
      fonts.ready.then(() => {
        if (cancelled || userAdjustedRef.current) return;
        if (fitToView()) {
          lastFittedKeyRef.current = snapshotKey;
        }
        recomputeConnectors();
      });
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [snapshotKey, categories.length, fitToView, recomputeConnectors]);

  // Keep SVG connectors crisp and re-fit on viewport resize while user hasn't interacted
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(recomputeConnectors);
    const stageEl = stageRef.current;
    const vpEl = viewportRef.current;
    const onWindowResize = () => {
      if (vpEl && !userAdjustedRef.current) {
        const w = vpEl.clientWidth;
        const h = vpEl.clientHeight;
        if (w !== lastVpSizeRef.current.w || h !== lastVpSizeRef.current.h) {
          fitToView();
        }
      }
      recomputeConnectors();
    };

    if ((!stageEl && !vpEl) || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', onWindowResize);
      return () => {
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', onWindowResize);
      };
    }

    const ro = new ResizeObserver((entries) => {
      let shouldRefit = false;
      for (const entry of entries) {
        if (entry.target === vpEl && vpEl && !userAdjustedRef.current) {
          const w = vpEl.clientWidth;
          const h = vpEl.clientHeight;
          if (w > 0 && h > 0 && (w !== lastVpSizeRef.current.w || h !== lastVpSizeRef.current.h)) {
            shouldRefit = true;
          }
        }
      }
      if (shouldRefit) {
        fitToView();
      }
      recomputeConnectors();
    });
    if (stageEl) ro.observe(stageEl);
    if (vpEl) ro.observe(vpEl);
    window.addEventListener('resize', onWindowResize);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', onWindowResize);
    };
  }, [recomputeConnectors, fitToView, snapshotKey]);

  const applyZoom = (nextZoom: number) => {
    userAdjustedRef.current = true;
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(nextZoom * 100) / 100));
    setView((prev) => {
      const vp = viewportRef.current;
      if (!vp || prev.zoom === clamped) return { ...prev, zoom: clamped };
      const cx = vp.clientWidth / 2;
      const cy = vp.clientHeight / 2;
      const ratio = clamped / prev.zoom;
      return {
        zoom: clamped,
        pan: {
          x: Math.round(cx - (cx - prev.pan.x) * ratio),
          y: Math.round(cy - (cy - prev.pan.y) * ratio),
        },
      };
    });
  };

  const handleFitView = () => {
    userAdjustedRef.current = false;
    fitToView();
  };

  const handleResetView = () => {
    userAdjustedRef.current = false;
    setView(computeCenteredView(1));
  };

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-node-card="true"]') || target.closest('button')) return;
    panStartRef.current = { x: e.clientX, y: e.clientY, originX: view.pan.x, originY: view.pan.y };
    setIsPanning(true);
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const start = panStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (dx !== 0 || dy !== 0) {
      userAdjustedRef.current = true;
    }
    setView((prev) => ({
      ...prev,
      pan: {
        x: start.originX + dx,
        y: start.originY + dy,
      },
    }));
  };

  const endPan = () => {
    panStartRef.current = null;
    setIsPanning(false);
  };

  const renderBranchRow = ({ cat, idx, side }: BranchEntry) => {
    const color = pickCategoryColor(cat.title, idx);
    const isOpen = !!expandedCats[cat.key] && (cat.subcategories?.length ?? 0) > 0;
    const isLeft = side === 'left';

    const categoryNode = (
      <CategoryTreeNode
        ref={(el) => {
          catRefs.current[cat.key] = el;
        }}
        category={cat}
        color={color}
        side={side}
        isExpanded={isOpen}
        isHovered={hoveredCatKey === cat.key}
        onToggle={() => onToggleCategory(cat.key)}
        onHoverChange={(h) => setHoveredCatKey(h ? cat.key : null)}
      />
    );

    const subStack = isOpen ? (
      <div className={`flex flex-col gap-2.5 ${isLeft ? 'items-end' : 'items-start'}`}>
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
              side={side}
              isSelected={selectedSubKey === subId}
              isHovered={hoveredSubId === subId}
              onSelect={() => onSelectSubcategory(cat, sub, idx)}
              onHoverChange={(h) => setHoveredSubId(h ? subId : null)}
            />
          );
        })}
      </div>
    ) : null;

    return (
      <div key={cat.key} className="flex items-center gap-[64px]">
        {isLeft ? (
          <>
            {subStack}
            {categoryNode}
          </>
        ) : (
          <>
            {categoryNode}
            {subStack}
          </>
        )}
      </div>
    );
  };

  const zoomPercent = Math.round(view.zoom * 100);

  return (
    <div className="relative h-[clamp(560px,74vh,880px)] w-full overflow-hidden bg-slate-50/80 dark:bg-slate-950/60 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:20px_20px]">
      {/* Pannable Viewport */}
      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={endPan}
        onMouseLeave={endPan}
        className={`relative h-full w-full overflow-hidden ${isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'}`}
      >
        <div
          ref={stageRef}
          style={{
            transform: `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom})`,
            transformOrigin: '0 0',
          }}
          className={`absolute top-0 left-0 w-max inline-flex items-center gap-[68px] p-6 ${isPanning ? 'will-change-transform' : ''}`}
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
                  strokeOpacity={c.highlighted ? 0.92 : 0.42}
                  className="transition-[stroke-opacity,stroke-width] duration-150"
                />
                <circle
                  cx={c.endX}
                  cy={c.endY}
                  r={c.highlighted ? 3.5 : 2.5}
                  fill={c.color}
                  fillOpacity={c.highlighted ? 0.95 : 0.62}
                />
              </g>
            ))}
          </svg>

          {/* Left Branches (L2 <- L1) */}
          {leftEntries.length > 0 && (
            <div className="relative z-10 flex flex-col gap-5 items-end shrink-0">
              {leftEntries.map(renderBranchRow)}
            </div>
          )}

          {/* Centered Root Node */}
          <div className="relative z-10 shrink-0">
            <RootTreeNode
              ref={rootRef}
              title={rootTitle}
              count={totalCount}
              unitLabel={unitLabel}
              dateRangeLabel={dateRangeLabel}
              categoriesCount={categories.length}
              categoriesLabel={categoriesLabel}
              hasLeft={leftEntries.length > 0}
              hasRight={rightEntries.length > 0}
            />
          </div>

          {/* Right Branches (L1 -> L2) */}
          {rightEntries.length > 0 && (
            <div className="relative z-10 flex flex-col gap-5 items-start shrink-0">
              {rightEntries.map(renderBranchRow)}
            </div>
          )}
        </div>
      </div>

      {/* Floating Zoom & Fit Controls */}
      <div
        role="toolbar"
        aria-label={isUz ? 'Masshtab boshqaruvi' : 'Управление масштабом'}
        className="absolute bottom-4 right-4 z-20 inline-flex items-center gap-0.5 p-1 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200/90 dark:border-slate-700/80 shadow-lg"
      >
        <button
          type="button"
          onClick={() => applyZoom(view.zoom - ZOOM_STEP)}
          disabled={view.zoom <= MIN_ZOOM}
          title={isUz ? 'Kichiklashtirish' : 'Уменьшить'}
          aria-label={isUz ? 'Kichiklashtirish' : 'Уменьшить'}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer transition-colors"
        >
          <Minus size={14} />
        </button>
        <span className="w-11 text-center text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-200 select-none">
          {zoomPercent}%
        </span>
        <button
          type="button"
          onClick={() => applyZoom(view.zoom + ZOOM_STEP)}
          disabled={view.zoom >= MAX_ZOOM}
          title={isUz ? 'Kattalashtirish' : 'Увеличить'}
          aria-label={isUz ? 'Kattalashtirish' : 'Увеличить'}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer transition-colors"
        >
          <Plus size={14} />
        </button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        <button
          type="button"
          onClick={handleFitView}
          title={isUz ? 'Ekranga moslash' : 'Вместить в экран'}
          aria-label={isUz ? 'Ekranga moslash' : 'Вместить в экран'}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
        >
          <Maximize2 size={13} />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          title={isUz ? '100% ga qaytarish' : 'Сбросить масштаб (100%)'}
          aria-label={isUz ? '100% ga qaytarish' : 'Сбросить масштаб (100%)'}
          className="h-7 px-2 rounded-lg inline-flex items-center justify-center text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
        >
          100%
        </button>
        {(onExpandAll || onCollapseAll) && (
          <>
            <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
            <button
              type="button"
              onClick={onExpandAll}
              disabled={!onExpandAll || allExpanded}
              title={isUz ? 'Barchasini yoyish' : 'Развернуть всё'}
              aria-label={isUz ? 'Barchasini yoyish' : 'Развернуть всё'}
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer transition-colors"
            >
              <UnfoldVertical size={13} />
            </button>
            <button
              type="button"
              onClick={onCollapseAll}
              disabled={!onCollapseAll || allCollapsed}
              title={isUz ? "Barchasini yig'ish" : 'Свернуть всё'}
              aria-label={isUz ? "Barchasini yig'ish" : 'Свернуть всё'}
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
