import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  FileText,
  Image as ImageIcon,
  CheckSquare,
  Square,
  Loader2,
  Users,
  User,
  ShieldCheck,
  Layers,
  LayoutGrid,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  PhoneCall,
  AlertTriangle,
  XCircle,
  Target,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { ManagerOverviewItem, fmtMoney } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import {
  EXPORT_PRESETS,
  ExportFormat,
  ExportPreset,
  ExportSections,
  RenderedExportCard,
  buildPdfFileName,
  countPlannedCards,
  downloadAllCards,
  exportCardsToPdf,
  generateExportCards,
  getDefaultPreset,
  getPresetSections,
} from '../utils/managersExportGenerator';
import ExportPreviewCarousel from './ExportPreviewCarousel';

interface ExportManagersModalProps {
  managers: ManagerOverviewItem[];
  initialSelectedIds: number[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  accountName?: string;
  periodLabel?: string;
  initialPreset?: ExportPreset;
  initialMode?: 'default' | 'qc_only';
  onClose: () => void;
}

const AUTO_PREVIEW_CAP = 8;

const PRESET_ICONS: Record<ExportPreset, React.ElementType> = {
  team_and_managers: LayoutGrid,
  managers_only: User,
  team_only: Users,
  qc_only: ShieldCheck,
  full_report: Layers,
};

export default function ExportManagersModal({
  managers,
  initialSelectedIds,
  qcAvailable,
  anomalyAvailable,
  accountName,
  periodLabel,
  initialPreset,
  initialMode = 'default',
  onClose,
}: ExportManagersModalProps) {
  const { lang, t } = useLanguage();

  const startPreset = useMemo(
    () => initialPreset ?? getDefaultPreset(initialSelectedIds.length, initialMode),
    [initialPreset, initialSelectedIds.length, initialMode]
  );

  const [preset, setPreset] = useState<ExportPreset>(startPreset);
  const [format, setFormat] = useState<ExportFormat>('png');
  const [sections, setSections] = useState<ExportSections>(() =>
    getPresetSections(startPreset, { qcAvailable, anomalyAvailable })
  );
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(
    () => new Set(initialSelectedIds)
  );
  const [includeTeamAvg, setIncludeTeamAvg] = useState<boolean>(
    qcAvailable && managers.length > 1
  );

  const [previewCards, setPreviewCards] = useState<RenderedExportCard[]>([]);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{ current: number; total: number } | null>(null);
  const [manualPreviewRequested, setManualPreviewRequested] = useState(false);
  const renderSeqRef = useRef(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, isExporting]);

  const handleSelectPreset = (nextPreset: ExportPreset) => {
    setPreset(nextPreset);
    setSections(getPresetSections(nextPreset, { qcAvailable, anomalyAvailable }));
    setManualPreviewRequested(false);
  };

  const toggleSection = (key: keyof ExportSections) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
    setManualPreviewRequested(false);
  };

  const toggleId = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setManualPreviewRequested(false);
  };

  const selectedManagers = useMemo(
    () => managers.filter((m) => selectedIds.has(m.managerId)),
    [managers, selectedIds]
  );

  const exportOptions = useMemo(
    () => ({
      managers: selectedManagers,
      allManagersForAvg: managers,
      qcAvailable,
      anomalyAvailable,
      accountName,
      periodLabel,
      lang,
      preset,
      sections,
      includeTeamAvg: qcAvailable ? includeTeamAvg : false,
      format,
    }),
    [selectedManagers, managers, qcAvailable, anomalyAvailable, accountName, periodLabel, lang, preset, sections, includeTeamAvg, format]
  );

  const planned = useMemo(() => countPlannedCards(exportOptions), [exportOptions]);
  const needsManualPreview = planned.total > AUTO_PREVIEW_CAP && !manualPreviewRequested;

  const buildPreview = useCallback(async () => {
    const seq = ++renderSeqRef.current;
    if (selectedManagers.length === 0 || planned.total === 0) {
      setPreviewCards([]);
      setIsPreviewLoading(false);
      return;
    }
    setIsPreviewLoading(true);
    try {
      const cards = await generateExportCards(exportOptions);
      if (renderSeqRef.current === seq) {
        setPreviewCards(cards);
      }
    } finally {
      if (renderSeqRef.current === seq) {
        setIsPreviewLoading(false);
      }
    }
  }, [exportOptions, selectedManagers.length, planned.total]);

  // Debounced auto-preview for fast snappy feedback (capped at 8 cards so large teams never lag)
  useEffect(() => {
    if (planned.total === 0) {
      setPreviewCards([]);
      setIsPreviewLoading(false);
      return;
    }
    if (planned.total > AUTO_PREVIEW_CAP && !manualPreviewRequested) {
      setPreviewCards([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void buildPreview();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [buildPreview, planned.total, manualPreviewRequested]);

  const handleExport = async () => {
    if (selectedManagers.length === 0 || planned.total === 0 || isExporting) return;
    setIsExporting(true);
    setDownloadProgress(null);
    try {
      const cards =
        previewCards.length === planned.total && !needsManualPreview
          ? previewCards
          : await generateExportCards(exportOptions);
      if (!cards.length) return;

      if (format === 'pdf') {
        const fileName = buildPdfFileName(accountName, preset, cards.length);
        exportCardsToPdf(cards, fileName);
      } else {
        await downloadAllCards(cards, format, (current, total) => {
          setDownloadProgress({ current, total });
        });
      }
      onClose();
    } finally {
      setIsExporting(false);
      setDownloadProgress(null);
    }
  };

  const planSummaryText = useMemo(() => {
    if (planned.total === 0) return t('mgr_export_plan_empty');
    const parts: string[] = [];
    if (planned.teamCrmCards > 0)
      parts.push(t('mgr_export_plan_team_crm', { count: planned.teamCrmCards }));
    if (planned.teamQcCards > 0)
      parts.push(t('mgr_export_plan_team_qc', { count: planned.teamQcCards }));
    if (planned.managerCrmCards > 0)
      parts.push(t('mgr_export_plan_managers_crm', { count: planned.managerCrmCards }));
    if (planned.moduleCards > 0)
      parts.push(t('mgr_export_plan_modules', { count: planned.moduleCards }));
    const tail =
      format === 'pdf'
        ? t('mgr_export_plan_total_pdf', { count: planned.total })
        : t('mgr_export_plan_total_img', { count: planned.total });
    return t('mgr_export_plan_banner', { detail: `${parts.join(' + ')} ${tail}` });
  }, [planned, format, t]);

  const sectionItems: Array<{
    key: keyof ExportSections;
    label: string;
    icon: React.ElementType;
    disabled?: boolean;
  }> = [
    { key: 'teamSummary', label: t('mgr_export_sec_team'), icon: Users },
    { key: 'sales', label: t('mgr_export_sec_sales'), icon: TrendingUp },
    { key: 'calls', label: t('mgr_export_sec_calls'), icon: PhoneCall },
    { key: 'tasks', label: t('mgr_export_sec_tasks'), icon: CheckSquare },
    { key: 'anomalies', label: t('mgr_export_sec_anomalies'), icon: AlertTriangle, disabled: !anomalyAvailable },
    { key: 'lossReasons', label: t('mgr_export_sec_loss'), icon: XCircle },
    { key: 'qcSummary', label: t('mgr_export_sec_qc_summary'), icon: ShieldCheck, disabled: !qcAvailable },
    { key: 'qcRules', label: t('mgr_export_sec_qc_rules'), icon: Target, disabled: !qcAvailable },
    { key: 'qcMistakes', label: t('mgr_export_sec_qc_mistakes'), icon: AlertCircle, disabled: !qcAvailable },
  ];

  const primaryActionLabel = isExporting
    ? downloadProgress && downloadProgress.total > 1
      ? t('mgr_export_downloading_progress', {
          current: downloadProgress.current,
          total: downloadProgress.total,
        })
      : t('qc_export_generating')
    : format === 'pdf'
    ? t('mgr_export_download_pdf_pages', { count: planned.total })
    : planned.total === 1
    ? t('mgr_export_download_single_img')
    : t('mgr_export_download_all_img', { count: planned.total });

  return (
    <div
      onClick={() => !isExporting && onClose()}
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-[1280px] w-full border border-slate-200 dark:border-slate-800 flex flex-col max-h-[95vh] overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/30 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/70 dark:border-indigo-800/60 flex items-center justify-center shrink-0">
              <Download size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-slate-100 truncate">
                {t('mgr_export_title')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t('mgr_export_subtitle_cards')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Main 2-Column Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Controls */}
            <div className="lg:col-span-4 space-y-4">
              {/* Presets */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                  {t('mgr_export_preset_label')}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
                  {EXPORT_PRESETS.map((p) => {
                    const active = preset === p.id;
                    const Icon = PRESET_ICONS[p.id];
                    const disabled = p.id === 'qc_only' && !qcAvailable;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleSelectPreset(p.id)}
                        className={`w-full text-left px-3 py-2 rounded-xl border transition-all flex items-start gap-2.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          active
                            ? 'border-indigo-500 bg-indigo-50/75 dark:bg-indigo-950/40 ring-2 ring-indigo-500/15'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Icon size={14} />
                        </div>
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-bold ${
                              active
                                ? 'text-indigo-900 dark:text-indigo-200'
                                : 'text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {t(p.labelKey)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                            {disabled ? t('mgr_export_qc_unavailable_note') : t(p.descKey)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Format selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {t('qc_export_format')}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {format === 'pdf'
                      ? t('mgr_export_format_hint_pdf')
                      : t('mgr_export_format_hint_img')}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['png', 'jpg', 'pdf'] as ExportFormat[]).map((fmt) => {
                    const active = format === fmt;
                    const Icon = fmt === 'pdf' ? FileText : ImageIcon;
                    return (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setFormat(fmt)}
                        className={`h-9 rounded-xl border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          active
                            ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/40 ring-2 ring-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <Icon size={15} className={active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'} />
                        <span className="text-xs font-bold uppercase">{fmt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Collapsible Section Checkboxes */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-50/40 dark:bg-slate-800/20">
                <button
                  type="button"
                  onClick={() => setSectionsOpen((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <SlidersHorizontal size={14} className="text-indigo-500" />
                    <span>{t('mgr_export_sections_toggle')}</span>
                  </span>
                  {sectionsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>

                {sectionsOpen && (
                  <div className="px-3 pb-3 pt-1.5 border-t border-slate-200/70 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {sectionItems.map((item) => {
                      const Icon = item.icon;
                      const checked = !item.disabled && sections[item.key];
                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={item.disabled}
                          onClick={() => toggleSection(item.key)}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            checked
                              ? 'bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800/60 text-slate-900 dark:text-slate-100 font-medium'
                              : 'border border-transparent hover:bg-white/60 dark:hover:bg-slate-800/40 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {checked ? (
                            <CheckSquare size={14} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                          ) : (
                            <Square size={14} className="text-slate-400 shrink-0" />
                          )}
                          <Icon size={13} className="shrink-0 opacity-75" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}

                    {qcAvailable && managers.length > 1 && (
                      <label className="sm:col-span-2 flex items-center gap-2 px-2.5 pt-2 mt-1 border-t border-slate-200/70 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={includeTeamAvg}
                          onChange={(e) => {
                            setIncludeTeamAvg(e.target.checked);
                            setManualPreviewRequested(false);
                          }}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <Users size={13} className="text-slate-400 shrink-0" />
                        <span>{t('qc_export_include_team')}</span>
                      </label>
                    )}
                  </div>
                )}
              </div>

              {/* Manager Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {t('qc_export_managers_count', { selected: selectedIds.size, total: managers.length })}
                  </span>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIds(new Set(managers.map((m) => m.managerId)));
                        setManualPreviewRequested(false);
                      }}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer"
                    >
                      {t('select_all')}
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">|</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIds(new Set());
                        setManualPreviewRequested(false);
                      }}
                      className="text-slate-500 hover:underline cursor-pointer"
                    >
                      {t('reset')}
                    </button>
                  </div>
                </div>

                <div className="max-h-44 overflow-y-auto space-y-1 pr-1 border border-slate-200/80 dark:border-slate-800 rounded-xl p-1.5 bg-slate-50/50 dark:bg-slate-800/20">
                  {managers.map((m) => {
                    const isChecked = selectedIds.has(m.managerId);
                    return (
                      <button
                        key={m.managerId}
                        type="button"
                        onClick={() => toggleId(m.managerId)}
                        className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isChecked
                            ? 'bg-white dark:bg-slate-800 border border-indigo-200/80 dark:border-indigo-800/60 shadow-2xs'
                            : 'hover:bg-white/70 dark:hover:bg-slate-800/50 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isChecked ? (
                            <CheckSquare size={15} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                          ) : (
                            <Square size={15} className="text-slate-400 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {m.managerName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 text-[11px] tabular-nums">
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            {fmtMoney(m.revenue)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold">
                            {m.winRate}%
                          </span>
                          {qcAvailable && (
                            <span
                              className={`px-1.5 py-0.5 rounded font-semibold ${
                                m.calls.avgScore >= 75
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : m.calls.avgScore >= 50
                                  ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                                  : m.calls.avgScore > 0
                                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                  : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {m.calls.avgScore > 0 ? m.calls.avgScore : '—'}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: Live Card Preview Carousel */}
            <div className="lg:col-span-8 flex flex-col gap-2">
              <ExportPreviewCarousel
                cards={previewCards}
                format={format}
                isRendering={isPreviewLoading}
                plannedTotal={planned.total}
                needsManualTrigger={needsManualPreview}
                onBuildPreview={() => {
                  setManualPreviewRequested(true);
                  void buildPreview();
                }}
              />
            </div>
          </div>
        </div>

        {/* Footer with Honest Output Count Banner & Primary Action */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                planned.total > 0 ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span>{planSummaryText}</span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {previewCards.length > 0 && (
              <button
                type="button"
                disabled={isPreviewLoading || isExporting}
                onClick={() => void buildPreview()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={isPreviewLoading ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">{t('mgr_export_preview_btn')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={isExporting}
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={selectedManagers.length === 0 || planned.total === 0 || isExporting}
              onClick={handleExport}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white shadow-xs transition-colors cursor-pointer"
            >
              {isExporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>{primaryActionLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
