import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Send, Clock, LayoutGrid, History } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { adminApi, py2Api } from '../../../api/client';
import { resolveModuleVisibility } from '../../../shared/lib/moduleVisibility';
import ModuleUpsellView from '../../../components/ModuleUpsellView';
import SchedulesSection from '../components/SchedulesSection';
import TelegramBotsSettingsTab from '../components/TelegramBotsSettingsTab';
import DeliveryLogsSection from '../components/DeliveryLogsSection';

type TgTab = 'schedules' | 'cards' | 'logs';

function parseTgTab(value: string | null): TgTab {
  if (value === 'cards' || value === 'logs' || value === 'schedules') return value;
  return 'schedules';
}

export default function TelegramBotsPage() {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const params = useParams<{ accountId?: string }>();
  const storedAccountId = Number(localStorage.getItem('active_account_id')) || 1;
  const accountId = params.accountId ? parseInt(params.accountId, 10) : storedAccountId;

  const tab = parseTgTab(searchParams.get('tab'));
  const handleSelectTab = (nextTab: TgTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', nextTab);
        return next;
      },
      { replace: true }
    );
  };

  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role,
    staleTime: 60_000,
  });
  const currentAcc = accountsQuery.data?.find((a: any) => a.id === accountId);
  const vis = resolveModuleVisibility(role, currentAcc, 'telegramBots', false);
  const isLocked = role !== 'admin' && vis === 2;
  const isHidden = role !== 'admin' && vis === 1;

  if (isLocked) {
    return (
      <ModuleUpsellView
        icon={<Send size={36} />}
        moduleName={lang === 'uz' ? 'Telegram-botlar (Kunlik hisobotlar)' : 'Telegram-боты (Ежедневные отчёты)'}
        tagline={
          lang === 'uz'
            ? 'Menejerlar bo‘yicha kunlik kartochkalarni Telegram guruhlarga avtomatik yuborish'
            : 'Автоматическая рассылка аналитических карточек по менеджерам в Telegram-топики'
        }
        description={
          lang === 'uz'
            ? 'Sotuvlar, qo‘ng‘iroqlar, vazifalar, sifat nazorati radari va anomaliyalarni chiroyli kartochkalar ko‘rinishida har kuni avtomatik oling.'
            : 'Получайте ежедневные карточки по каждому менеджеру (продажи, звонки, задачи, радар качества и аномалии) прямо в нужные топики Telegram.'
        }
        features={[
          lang === 'uz'
            ? 'Har bir menejer uchun individual va umumiy jadval'
            : 'Гибкое общее и индивидуальное расписание по каждому менеджеру',
          lang === 'uz'
            ? 'Allowlist orqali xavfsiz /start ulash'
            : 'Безопасное подключение топиков через /start и список доступа',
          lang === 'uz'
            ? 'PNG/JPG yuqori sifatli kartochkalar (RU/UZ)'
            : 'Высокочёткие карточки 1600×2000px в форматах PNG/JPG (RU/UZ)',
        ]}
      />
    );
  }

  if (isHidden) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-500 mx-auto flex items-center justify-center mb-4">
            <Send size={32} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
            {lang === 'uz' ? 'Modul mavjud emas' : 'Модуль недоступен'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
            {lang === 'uz'
              ? 'Ushbu modul sizning hisobingiz uchun ulanmagan.'
              : 'Этот модуль в данный момент не подключен для вашего аккаунта.'}
          </p>
          <button
            onClick={() => navigate('/bi')}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
          >
            {lang === 'uz' ? 'Tahlil bo‘limiga qaytish' : 'Перейти в Аналитику продаж'}
          </button>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: TgTab; label: string; icon: React.ReactNode }> = [
    { id: 'schedules', label: lang === 'uz' ? 'Jadval' : 'Расписание', icon: <Clock size={14} /> },
    { id: 'cards', label: lang === 'uz' ? 'Kartochkalar' : 'Карточки', icon: <LayoutGrid size={14} /> },
    { id: 'logs', label: lang === 'uz' ? 'Jurnal' : 'Журнал', icon: <History size={14} /> },
  ];

  return (
    <div className="p-4 lg:p-6 mx-auto max-w-[1600px] space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Send size={24} />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white">
              {lang === 'uz' ? 'Telegram-botlar' : 'Telegram-боты'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'uz'
                ? 'Menejerlar bo‘yicha avtomatik kunlik tahlil kartochkalari'
                : 'Автоматические ежедневные карточки аналитики по менеджерам'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'schedules' && <SchedulesSection accountId={accountId} />}
      {tab === 'cards' && <TelegramBotsSettingsTab accountId={accountId} />}
      {tab === 'logs' && <DeliveryLogsSection accountId={accountId} />}
    </div>
  );
}
