import React, { useEffect, useState } from 'react';
import { X, Download, FileText, Image as ImageIcon, CheckSquare, Square, Loader2 } from 'lucide-react';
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
  const { lang } = useLanguage();
  const [format, setFormat] = useState<ManagersExportFormat>('pdf');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(
    () => new Set(initialSelectedIds)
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
        qcAvailable,
        anomalyAvailable,
        accountName,
        periodLabel,
        lang,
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
            <div className="w-9 h-9 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Download size={18} />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100">
                {lang === 'uz' ? 'Menejerlar hisobotini eksport qilish' : 'Экспорт отчёта по менеджерам'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'uz'
                  ? 'Rasm (JPG / PNG) yoki PDF hujjat ko‘rinishida yuklab olish'
                  : 'Выгрузка в изображение (JPG / PNG) или PDF-документ'}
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
              {lang === 'uz' ? 'Fayl turi' : 'Формат файла'}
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
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 ring-2 ring-blue-500/20 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon size={18} className={active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'} />
                    <span className="text-xs sm:text-sm font-bold uppercase">{fmt}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {lang === 'uz'
                  ? `Menejerlar (${selectedIds.size} / ${managers.length})`
                  : `Менеджеры (${selectedIds.size} из ${managers.length})`}
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(managers.map((m) => m.managerId)))}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                >
                  {lang === 'uz' ? 'Barchasi' : 'Выбрать всех'}
                </button>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-slate-500 hover:underline cursor-pointer"
                >
                  {lang === 'uz' ? 'Tozalash' : 'Сбросить'}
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
                        <CheckSquare size={16} className="text-blue-600 dark:text-blue-400 shrink-0" />
                      ) : (
                        <Square size={16} className="text-slate-400 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {m.managerName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px]">
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                        {fmtMoney(m.revenue)}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold">
                        {m.winRate}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {lang === 'uz' ? 'Bekor qilish' : 'Отмена'}
          </button>
          <button
            type="button"
            disabled={selectedManagers.length === 0 || isExporting}
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white shadow-xs transition-colors cursor-pointer"
          >
            {isExporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            <span>
              {isExporting
                ? (lang === 'uz' ? 'Yaratilmoqda...' : 'Генерация...')
                : (lang === 'uz'
                    ? `Yuklab olish (${selectedManagers.length})`
                    : `Скачать (${selectedManagers.length})`)}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
