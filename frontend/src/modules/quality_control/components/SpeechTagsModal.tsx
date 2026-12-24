import { useEffect } from 'react';
import { BookText, X } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import ModalPortal from '../../../shared/components/ModalPortal';
import SpeechTagsSettingsTab from './SpeechTagsSettingsTab';

interface SpeechTagsModalProps {
  accountId: number;
  onClose: () => void;
}

export default function SpeechTagsModal({ accountId, onClose }: SpeechTagsModalProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <ModalPortal>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-hidden"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col border border-slate-200/80 dark:border-slate-800 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        >
          {/* Header */}
          <div className="px-6 py-4 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <BookText size={18} />
              </div>
              <div className="min-w-0">
                <h2 className="font-semibold text-base text-slate-900 dark:text-slate-50 leading-tight truncate">
                  {isUz ? "Iboralar lug'ati" : 'Словарь фраз'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {isUz
                    ? "AI token sarflamasdan tez ishlaydi — Sifat nazorati va Transkriptlarda qo'ng'iroqlarni belgilaydi"
                    : 'Работает мгновенно без расхода AI-токенов и фильтрует звонки в КК и Транскриптах'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              aria-label={isUz ? 'Yopish' : 'Закрыть'}
            >
              <X size={18} />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-slate-50/40 dark:bg-slate-950/30">
            <SpeechTagsSettingsTab accountId={accountId} />
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
