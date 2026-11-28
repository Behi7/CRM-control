import React, { useEffect, useState } from 'react';
import { X, Download, FileText, Image as ImageIcon, CheckSquare, Square, Loader2, Users } from 'lucide-react';
import { QcManagerStat } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { exportManagersReport, QcExportFormat } from '../utils/qcExportGenerator';

interface ExportQcModalProps {
  managers: QcManagerStat[];
  initialSelectedIndices: number[];
  accountName?: string;
  periodLabel?: string;
  onClose: () => void;
}

export default function ExportQcModal({
  managers,
  initialSelectedIndices,
  accountName,
  periodLabel,
  onClose,
}: ExportQcModalProps) {
  const { lang } = useLanguage();
  const [format, setFormat] = useState<QcExportFormat>('pdf');
  const [selectedSet, setSelectedSet] = useState<Set<number>>(
    () => new Set(initialSelectedIndices.filter((i) => i >= 0 && i < managers.length))
  );
  const [includeTeamAvg, setIncludeTeamAvg] = useState<boolean>(managers.length > 1);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, isExporting]);

  const toggleIndex = (idx: number) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedSet(new Set(managers.map((_, i) => i)));
  };

  const clearAll = () => {
    setSelectedSet(new Set());
  };

  const selectedManagers = managers.filter((_, i) => selectedSet.has(i));

  const handleExport = async () => {
    if (selectedManagers.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      await exportManagersReport(format, {
        managers: selectedManagers,
        allManagersForAvg: managers,
        accountName,
        periodLabel,
        lang,
        includeTeamAvg,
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
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/60 dark:bg-slate-800/30">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Download size={18} />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100">
                {lang === 'uz' ? 'Hisobotni eksport qilish' : 'Экспорт отчёта по правилам'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'uz'
                  ? 'Rasm (PNG) yoki PDF hujjat ko‘rinishida yuklab olish'
                  : 'Выгрузка в изображение (PNG) или PDF-документ'}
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

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Format Selection */}
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
              {lang === 'uz' ? 'Eksport formati' : 'Формат файла'}
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setFormat('pdf')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                  format === 'pdf'
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 ring-2 ring-blue-500/20'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <FileText
                  size={18}
                  className={format === 'pdf' ? 'text-blue-600 dark:text-blue-400 shrink-0 mt-0.5' : 'text-slate-400 shrink-0 mt-0.5'}
                />
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">PDF (.pdf)</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {lang === 'uz'
                      ? 'Har bir menejer uchun alohida A4 sahifa va umumiy jadval'
                      : 'Сводка + страница A4 с радаром на каждого менеджера'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setFormat('png')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                  format === 'png'
                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30 ring-2 ring-indigo-500/20'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <ImageIcon
                  size={18}
                  className={format === 'png' ? 'text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5' : 'text-slate-400 shrink-0 mt-0.5'}
                />
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">PNG (.png)</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {lang === 'uz'
                      ? 'FIFA-radarli rasm (Telegram/taqdimot uchun qulay)'
                      : 'Картинка с FIFA-радаром для мессенджеров и отчётов'}
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Managers Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {lang === 'uz'
                  ? `Menejerlar (${selectedSet.size} / ${managers.length})`
                  : `Менеджеры (${selectedSet.size} из ${managers.length})`}
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAll}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                >
                  {lang === 'uz' ? 'Barchasini tanlash' : 'Выбрать всех'}
                </button>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <button
                  type="button"
                  onClick={clearAll}
                  className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:underline cursor-pointer"
                >
                  {lang === 'uz' ? 'Bekor qilish' : 'Сбросить'}
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1 border border-slate-200/80 dark:border-slate-800 rounded-xl p-2 bg-slate-50/50 dark:bg-slate-800/20">
              {managers.map((m, idx) => {
                const isChecked = selectedSet.has(idx);
                return (
                  <button
                    key={`${m.managerId ?? 'none'}-${m.managerName}-${idx}`}
                    type="button"
                    onClick={() => toggleIndex(idx)}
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
                      <span className="text-slate-400">
                        {m.analyzedCalls} {lang === 'uz' ? 'AI' : 'ИИ'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                        {m.avgScore > 0 ? m.avgScore : '—'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Options */}
          {managers.length > 1 && (
            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeTeamAvg}
                onChange={(e) => setIncludeTeamAvg(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <Users size={14} className="text-slate-400" />
              <span>
                {lang === 'uz'
                  ? 'Radarda jamoa o‘rtacha ko‘rsatkichini ko‘rsatish'
                  : 'Показывать среднее по команде на радаре'}
              </span>
            </label>
          )}
        </div>

        {/* Footer */}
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
                    ? `Yuklab olish (${format.toUpperCase()})`
                    : `Скачать ${format.toUpperCase()} (${selectedManagers.length})`)}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
