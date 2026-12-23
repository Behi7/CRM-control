import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Loader2, Pin } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { useAuth } from '../../../auth/AuthContext';
import { adminApi, py2Api } from '../../../api/client';
import { useFilterContext } from '../../../shared/context/FilterContext';
import { resolveModuleVisibility } from '../../../shared/lib/moduleVisibility';
import ModuleUpsellView from '../../../components/ModuleUpsellView';
import CallPinsListTab from '../components/CallPinsListTab';

export default function CallPinsPage() {
  const { lang } = useLanguage();
  const { role } = useAuth();
  const navigate = useNavigate();
  const params = useParams<{ accountId?: string }>();
  const isUz = lang === 'uz';

  const { effectiveAccountId } = useFilterContext();
  const hasRouteParam = params.accountId !== undefined;
  const parsedRouteId =
    hasRouteParam && /^\d+$/.test(params.accountId || '') ? Number(params.accountId) : null;
  const isInvalidRouteAccountId =
    hasRouteParam && (parsedRouteId === null || !Number.isInteger(parsedRouteId) || parsedRouteId <= 0);

  const accountsQuery = useQuery({
    queryKey: ['sidebar-accounts', role],
    queryFn: () => (role === 'admin' ? adminApi.listAccounts() : py2Api.accounts()),
    enabled: !!role && !isInvalidRouteAccountId,
    staleTime: 60_000,
  });

  const storedAccountRaw = Number(localStorage.getItem('active_account_id'));
  const storedAccountId =
    Number.isInteger(storedAccountRaw) && storedAccountRaw > 0 ? storedAccountRaw : null;

  const accountId: number | null = isInvalidRouteAccountId
    ? null
    : hasRouteParam
      ? parsedRouteId
      : role === 'admin'
        ? (effectiveAccountId || storedAccountId)
        : accountsQuery.data
          ? (
              (effectiveAccountId && accountsQuery.data.some((a: any) => a.id === effectiveAccountId)
                ? effectiveAccountId
                : null) ??
              (storedAccountId && accountsQuery.data.some((a: any) => a.id === storedAccountId)
                ? storedAccountId
                : null) ??
              accountsQuery.data[0]?.id ??
              null
            )
          : null;

  if (isInvalidRouteAccountId) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-card p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/10 text-rose-500 mx-auto flex items-center justify-center mb-4">
            <AlertCircle size={28} />
          </div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">
            {isUz ? 'Noto‘g‘ri hisob identifikatori' : 'Некорректный ID аккаунта'}
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mb-6">
            {isUz
              ? 'Havoladagi accountId musbat butun son bo‘lishi kerak.'
              : 'Параметр accountId в адресе должен быть положительным целым числом.'}
          </p>
          <button
            onClick={() => navigate('/bi')}
            className="w-full h-10 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft size={16} />
            <span>{isUz ? 'Tahlil bo‘limiga qaytish' : 'Перейти в Аналитику продаж'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (role !== 'admin' && accountsQuery.isLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 size={24} className="animate-spin text-indigo-600" />
        <span className="text-[13px]">{isUz ? 'Yuklanmoqda...' : 'Загрузка...'}</span>
      </div>
    );
  }

  if (accountId === null) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-card p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-slate-500/10 text-slate-500 mx-auto flex items-center justify-center mb-4">
            <Pin size={28} />
          </div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">
            {isUz ? 'Hisob topilmadi' : 'Аккаунт не найден'}
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mb-6">
            {isUz
              ? 'Sizda faol AmoCRM hisobi tanlanmagan.'
              : 'Нет доступного аккаунта AmoCRM для отображения итогов звонков.'}
          </p>
          <button
            onClick={() => navigate('/bi')}
            className="w-full h-10 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft size={16} />
            <span>{isUz ? 'Tahlil bo‘limiga qaytish' : 'Перейти в Аналитику продаж'}</span>
          </button>
        </div>
      </div>
    );
  }

  const currentAcc = accountsQuery.data?.find((a: any) => a.id === accountId);
  const vis = resolveModuleVisibility(role, currentAcc, 'callPins', true);
  const isLocked = role !== 'admin' && vis === 2;
  const isHidden = role !== 'admin' && vis === 1;

  if (isLocked) {
    return (
      <ModuleUpsellView
        icon={<Pin size={36} />}
        moduleName={isUz ? "Qo'ng'iroq xulosalari" : 'Итоги звонков'}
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
        <div className="max-w-md w-full ui-card p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-500 mx-auto flex items-center justify-center mb-4">
            <Pin size={28} />
          </div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">
            {isUz ? 'Modul mavjud emas' : 'Модуль недоступен'}
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mb-6">
            {isUz
              ? 'Ushbu modul sizning hisobingiz uchun ulanmagan.'
              : 'Этот модуль в данный момент не подключен для вашего аккаунта.'}
          </p>
          <button
            onClick={() => navigate('/bi')}
            className="w-full h-10 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft size={16} />
            <span>{isUz ? 'Tahlil bo‘limiga qaytish' : 'Перейти в Аналитику продаж'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="ui-page">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {isUz ? "Qo'ng'iroq xulosalari" : 'Итоги звонков'}
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            {isUz
              ? "Qo'ng'iroqlardan avtomatik ajratib olingan muhim kelishuvlar va AmoCRMga yuborish lentasi"
              : 'Автоматические выжимки ключевых фактов из звонков с записью примечаний в AmoCRM'}
          </p>
        </div>
      </header>

      <CallPinsListTab accountId={accountId} />
    </div>
  );
}
