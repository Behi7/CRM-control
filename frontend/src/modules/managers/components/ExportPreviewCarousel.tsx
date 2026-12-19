import { useState, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Download,
  Loader2,
  Image as ImageIcon,
  AlertCircle,
  Eye,
  Users,
  User,
  ShieldCheck,
  ZoomIn,
  X,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import {
  ExportFormat,
  RenderedExportCard,
  copyCardToClipboard,
  downloadSingleCard,
} from '../utils/managersExportGenerator';

interface ExportPreviewCarouselProps {
  cards: RenderedExportCard[];
  format: ExportFormat;
  isRendering: boolean;
  plannedTotal: number;
  needsManualTrigger: boolean;
  onBuildPreview: () => void;
}

export default function ExportPreviewCarousel({
  cards,
  format,
  isRendering,
  plannedTotal,
  needsManualTrigger,
  onBuildPreview,
}: ExportPreviewCarouselProps) {
  const { t } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(0);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [downloadingOne, setDownloadingOne] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    setActiveIndex(0);
    setCopyState('idle');
    setZoomOpen(false);
  }, [cards]);

  useEffect(() => {
    setCopyState('idle');
  }, [activeIndex]);

  useEffect(() => {
    if (!zoomOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setZoomOpen(false);
      } else if (e.key === 'ArrowLeft' && cards.length > 1) {
        setActiveIndex((i) => (i - 1 + cards.length) % cards.length);
      } else if (e.key === 'ArrowRight' && cards.length > 1) {
        setActiveIndex((i) => (i + 1) % cards.length);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [zoomOpen, cards.length]);

  const activeCard = cards[activeIndex] || null;

  const handleCopy = async () => {
    if (!activeCard) return;
    const res = await copyCardToClipboard(activeCard);
    if (res.ok) {
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 2200);
    } else {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 3500);
    }
  };

  const handleDownloadOne = async () => {
    if (!activeCard || downloadingOne) return;
    setDownloadingOne(true);
    try {
      const imgFormat: 'png' | 'jpg' = format === 'jpg' ? 'jpg' : 'png';
      await downloadSingleCard(activeCard, imgFormat);
    } finally {
      setDownloadingOne(false);
    }
  };

  const getKindIcon = (kind: RenderedExportCard['kind']) => {
    if (kind === 'team') return <Users size={12} />;
    if (kind === 'team_qc' || kind === 'qc') return <ShieldCheck size={12} />;
    return <User size={12} />;
  };

  return (
    <>
      <div className="flex flex-col h-full min-h-[420px] bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
        {/* Preview Top Bar */}
        <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Eye size={15} className="text-indigo-500 shrink-0" />
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
              {activeCard ? activeCard.title : t('mgr_export_preview_title')}
            </span>
            {activeCard && (
              <span className="hidden sm:inline-flex text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                {activeIndex + 1} / {cards.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeCard && !isRendering && (
              <>
                <button
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  title={t('mgr_export_zoom_btn')}
                  aria-label={t('mgr_export_zoom_btn')}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  <ZoomIn size={14} />
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    copyState === 'copied'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-300'
                      : copyState === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-300'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {copyState === 'copied' ? (
                    <>
                      <Check size={13} />
                      <span>{t('mgr_export_copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} />
                      <span>{t('mgr_export_copy_btn')}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadOne}
                  disabled={downloadingOne}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-semibold border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {downloadingOne ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                  <span>{t('mgr_export_download_one')}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Clipboard Fallback Notice */}
        {copyState === 'error' && (
          <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300 shrink-0">
            <AlertCircle size={14} className="shrink-0" />
            <span>{t('mgr_export_copy_failed')}</span>
          </div>
        )}

        {/* Generous Main Preview Stage */}
        <div className="relative flex-1 flex items-center justify-center p-3 sm:p-4 overflow-hidden min-h-[340px]">
          {isRendering ? (
            <div className="flex flex-col items-center justify-center gap-2.5 text-slate-400">
              <Loader2 size={26} className="animate-spin text-indigo-600" />
              <span className="text-xs font-medium">{t('qc_export_generating')}</span>
            </div>
          ) : needsManualTrigger && cards.length === 0 ? (
            <div className="text-center space-y-3 max-w-xs px-4">
              <div className="w-12 h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center mx-auto text-indigo-500 shadow-xs">
                <ImageIcon size={22} />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('mgr_export_preview_large_hint', { count: plannedTotal })}
              </p>
              <button
                type="button"
                onClick={onBuildPreview}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors cursor-pointer"
              >
                <Eye size={13} />
                <span>{t('mgr_export_preview_build', { count: plannedTotal })}</span>
              </button>
            </div>
          ) : !activeCard ? (
            <div className="text-center space-y-2 max-w-xs px-4 text-slate-400">
              <ImageIcon size={28} className="mx-auto opacity-60" />
              <p className="text-xs leading-relaxed">
                {plannedTotal === 0 ? t('mgr_export_plan_empty') : t('mgr_export_preview_empty')}
              </p>
            </div>
          ) : (
            <>
              {cards.length > 1 && (
                <button
                  type="button"
                  aria-label="Previous card"
                  onClick={() => setActiveIndex((i) => (i - 1 + cards.length) % cards.length)}
                  className="absolute left-2 sm:left-3 z-10 w-9 h-9 rounded-full bg-white/95 dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <ChevronLeft size={18} />
                </button>
              )}

              <div className="flex flex-col items-center gap-1.5 max-w-full max-h-full">
                <img
                  src={activeCard.dataUrl}
                  alt={activeCard.title}
                  onClick={() => setZoomOpen(true)}
                  title={t('mgr_export_zoom_btn')}
                  className="max-h-[68vh] lg:max-h-[72vh] w-auto max-w-full rounded-xl shadow-lg border border-slate-200/80 dark:border-slate-700/80 bg-white object-contain select-none cursor-zoom-in transition-transform hover:scale-[1.005]"
                />
                <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate max-w-full">
                  {activeCard.fileName}.{format === 'pdf' ? 'png' : format} · {activeCard.width * 2}×{activeCard.height * 2}px
                </span>
              </div>

              {cards.length > 1 && (
                <button
                  type="button"
                  aria-label="Next card"
                  onClick={() => setActiveIndex((i) => (i + 1) % cards.length)}
                  className="absolute right-2 sm:right-3 z-10 w-9 h-9 rounded-full bg-white/95 dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <ChevronRight size={18} />
                </button>
              )}
            </>
          )}
        </div>

        {/* Numbered Pill Strip for Album Navigation */}
        {cards.length > 1 && (
          <div className="px-3 py-2 border-t border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 flex items-center gap-1.5 overflow-x-auto shrink-0">
            {cards.map((c, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 border ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {getKindIcon(c.kind)}
                  <span className="max-w-[140px] truncate">{c.title}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Viewport Zoom Lightbox */}
      {zoomOpen && activeCard && (
        <div
          onClick={() => setZoomOpen(false)}
          className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label={t('mgr_export_zoom_close')}
            className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-xs cursor-pointer"
          >
            <X size={20} />
          </button>

          {cards.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((i) => (i - 1 + cards.length) % cards.length);
              }}
              aria-label="Previous card"
              className="absolute left-3 sm:left-6 z-10 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-xs cursor-pointer"
            >
              <ChevronLeft size={22} />
            </button>
          )}

          <img
            src={activeCard.dataUrl}
            alt={activeCard.title}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] max-w-[92vw] w-auto h-auto rounded-2xl shadow-2xl bg-white object-contain"
          />

          {cards.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((i) => (i + 1) % cards.length);
              }}
              aria-label="Next card"
              className="absolute right-3 sm:right-6 z-10 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-xs cursor-pointer"
            >
              <ChevronRight size={22} />
            </button>
          )}
        </div>
      )}
    </>
  );
}
