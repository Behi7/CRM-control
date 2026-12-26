import { BookText } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { SettingsModalShell } from '../../../shared/components/settings';
import SpeechTagsSettingsTab from './SpeechTagsSettingsTab';

interface SpeechTagsModalProps {
  accountId: number;
  onClose: () => void;
}

export default function SpeechTagsModal({ accountId, onClose }: SpeechTagsModalProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  return (
    <SettingsModalShell
      icon={<BookText size={18} />}
      title={isUz ? "Iboralar lug'ati" : 'Словарь фраз'}
      subtitle={
        isUz
          ? "AI token sarflamasdan tez ishlaydi — Transkriptlarda qo'ng'iroqlarni belgilaydi"
          : 'Работает мгновенно без расхода AI-токенов и фильтрует звонки в Транскриптах'
      }
      onClose={onClose}
      closeLabel={isUz ? 'Yopish' : 'Закрыть'}
      sizeClassName="max-w-4xl max-h-[90vh]"
      bodyClassName="flex-1 min-h-0 overflow-y-auto p-5 bg-slate-50/40 dark:bg-slate-950/30"
    >
      <SpeechTagsSettingsTab accountId={accountId} />
    </SettingsModalShell>
  );
}
