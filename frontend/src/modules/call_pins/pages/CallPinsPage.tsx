import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ListChecks, Pin, Settings2 } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { adminApi, py2Api } from '../../../api/client';
import { resolveModuleVisibility } from '../../../shared/lib/moduleVisibility';
import ModuleUpsellView from '../../../components/ModuleUpsellView';
import CallPinsListTab from '../components/CallPinsListTab';
import CallPinsSettingsTab from '../components/CallPinsSettingsTab';

type PinsTab = 'feed' | 'settings';

export default function CallPinsPage() {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const navigate = useNavigate();
  const params = useParams<{ accountId?: string }>();
  const isUz = lang === 'uz';

  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId ? parseInt(params.accountId, 10) : storedAccountId;

  const [tab, setTab] = useState<PinsTab>('feed');

  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role,
    staleTime: 60_000,
  });

  const currentAcc = accountsQuery.data?.find((a: any) => a.id === accountId);
  const vis = resolveModuleVisibility(role, currentAcc, 'callPins', true);
  const isLocked = role !== 'admin' && vis === 2;
  const isHidden = role !== 'admin' && vis === 1;

  if (isLocked) {
    return (
      <ModuleUpsellView
        icon={<Pin size={36} />}
        moduleName={isUz ? 'AI-Xulosa (qo‘ng‘iroqdan keyin)' : 'AI-Закреп после звонка'}
        tagline={
          isUz
            ? "Har bir qo'ng'iroqdan keyin qisqa va aniq xulosani avtomatik AmoCRM bitimiga yozib qo'yadi"
            : 'Автоматическая выжимка ключевых фактов из звонка прямо в карточку сделки AmoCRM'
        }
        description={
          isUz
            ? "Menejerlar eslatma yozishga vaqt sarflamaydi: AI suhbatni tinglab, so'rov, byudjet, e'tirozlar, kelishuvlar va keyingi qadamni tayyor eslatma ko'rinishida CRMga yuboradi."
            : 'Менеджеры больше не тратят время на заполнение итогов: AI слушает звонок и сам фиксирует запрос, бюджет, возражения, договорённости и следующий шаг в AmoCRM.'
        }
        features={[
          isUz ? 'RU / UZ (lotin) / aralash nutqni tushunish' : 'Понимание русской, узбекской и смешанной речи',
          isUz ? '5 ta tayyor soha shablonlari' : '5 готовых нишевых шаблонов и свои поля',
          isUz ? 'AmoCRM webhook orqali tezkor yozish' : 'Мгновенная запись в сделку через Fast Bridge',
        ]}
      />
    );
  }

  if (isHidden) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 text-emerald-500 mx-auto flex items-center justify-center mb-4">
            <Pin size={32} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
            {isUz ? 'Modul mavjud emas' : 'Модуль недоступен'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
            {isUz
              ? 'Ushbu modul sizning hisobingiz uchun ulanmagan.'
              : 'Этот модуль в данный момент не подключен для вашего аккаунта.'}
          </p>
          <button
            onClick={() => navigate('/bi')}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
          >
            {isUz ? 'Tahlil bo‘limiga qaytish' : 'Перейти в Аналитику продаж'}
          </button>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: PinsTab; label: string; icon: React.ReactNode }> = [
    { id: 'feed', label: isUz ? 'Xulosalar lentasi' : 'Лента закрепов', icon: <ListChecks size={14} /> },
    { id: 'settings', label: isUz ? 'Sozlamalar va shablon' : 'Настройки и шаблон', icon: <Settings2 size={14} /> },
  ];

  return (
    <div className="p-4 lg:p-6 mx-auto max-w-[1600px] space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Pin size={24} />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white">
              {isUz ? 'AI-Xulosa' : 'AI-Закреп'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {isUz
                ? "Qo'ng'iroqdan keyingi avtomatik qisqa xulosalar (AmoCRM)"
                : 'Автоматические выжимки из звонков с записью в AmoCRM'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'feed' && <CallPinsListTab accountId={accountId} />}
      {tab === 'settings' && <CallPinsSettingsTab accountId={accountId} />}
    </div>
  );
}
