import React, { useEffect, useState } from 'react';
import { X, Download, FileText, Image as ImageIcon, CheckSquare, Square, Loader2, Users } from 'lucide-react';
import { ManagerOverviewItem, fmtMoney } from '../api/managersApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import {
  exportManagersDossierReport,
  ManagersExportFormat,
} from '../utils/managersExportGenerator';

interface ExportManagersModalProps {
  managers: ManagerOverviewItem[];
  initialSelectedIds: number[];
  qcAvailable: boolean;
  anomalyAvailable: boolean;
  accountName?: string;
  periodLabel?: string;
  onClose: () => void;
}

export default function ExportManagersModal({
  managers,
  initialSelectedIds,
  qcAvailable,
  anomalyAvailable,
  accountName,
  periodLabel,
  onClose,
}: ExportManagersModalProps) {
  const { lang, t } = useLanguage();
  const [format, setFormat] = useState<ManagersExportFormat>('pdf');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(
    () => new Set(initialSelectedIds)
  );
  const [includeTeamAvg, setIncludeTeamAvg] = useState<boolean>(
    qcAvailable && managers.length > 1
  );
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, isExporting]);

  const toggleId = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedManagers = managers.filter((m) => selectedIds.has(m.managerId));

  const handleExport = async () => {
    if (selectedManagers.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      await exportManagersDossierReport(format, {
        managers: selectedManagers,
        allManagersForAvg: managers,
        qcAvailable,
        anomalyAvailable,
        accountName,
        periodLabel,
        lang,
        includeTeamAvg: qcAvailable ? includeTeamAvg : false,
      });
      onClose();
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      onClick={() => !isExporting && onClose()}
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/60 dark:bg-slate-800/30">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center">
              <Download size={18} />
            </div>
            <div>
              <h3 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-slate-100">
                {t('mgr_export_title')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('qc_export_subtitle')}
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

        <div className="p-5 space-y-5 overflow-y-auto">
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
              {t('qc_export_format')}
            </span>
            <div className="grid grid-cols-3 gap-2.5">
              {(['pdf', 'jpg', 'png'] as ManagersExportFormat[]).map((fmt) => {
                const active = format === fmt;
                const Icon = fmt === 'pdf' ? FileText : ImageIcon;
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormat(fmt)}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-center gap-2 ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30 ring-2 ring-indigo-500/20 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon size={18} className={active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'} />
                    <span className="text-xs sm:text-sm font-bold uppercase">{fmt}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {t('qc_export_managers_count', { selected: selectedIds.size, total: managers.length })}
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(managers.map((m) => m.managerId)))}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer"
                >
                  {t('select_all')}
                </button>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-slate-500 hover:underline cursor-pointer"
                >
                  {t('reset')}
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1 border border-slate-200/80 dark:border-slate-800 rounded-xl p-2 bg-slate-50/50 dark:bg-slate-800/20">
              {managers.map((m) => {
                const isChecked = selectedIds.has(m.managerId);
                return (
                  <button
                    key={m.managerId}
                    type="button"
                    onClick={() => toggleId(m.managerId)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isChecked
                        ? 'bg-white dark:bg-slate-800 border border-blue-200 dark:border-blue-800/60 shadow-2xs'
                        : 'hover:bg-white/70 dark:hover:bg-slate-800/50 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isChecked ? (
                        <CheckSquare size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : (
                        <Square size={16} className="text-slate-400 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {m.managerName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums">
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

          {qcAvailable && managers.length > 1 && (
            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeTeamAvg}
                onChange={(e) => setIncludeTeamAvg(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <Users size={14} className="text-slate-400" />
              <span>{t('qc_export_include_team')}</span>
            </label>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="h-9 px-4 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={selectedManagers.length === 0 || isExporting}
            onClick={handleExport}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white shadow-xs transition-colors cursor-pointer"
          >
            {isExporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            <span>
              {isExporting
                ? t('qc_export_generating')
                : t('qc_export_download_count', { count: selectedManagers.length })}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
