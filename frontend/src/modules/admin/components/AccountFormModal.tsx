import { useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2, Settings, X } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import ModalPortal from '@/shared/components/ModalPortal';

interface AccountFormModalProps {
  initial?: any;
  onCancel: () => void;
  onSubmit: (data: any) => Promise<void>;
}

export default function AccountFormModal({ initial, onCancel, onSubmit }: AccountFormModalProps) {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';

  const [email, setEmail] = useState(initial?.users?.[0]?.email || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [subdomain, setSubdomain] = useState(initial?.subdomain || '');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [tokenExpiresAt, setTokenExpiresAt] = useState(initial?.tokenExpiresAt?.split('T')[0] || '');
  const [baseDomain, setBaseDomain] = useState(initial?.baseDomain || 'amocrm.ru');
  const [err, setErr] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setIsSubmitting(true);
    try {
      const data: any = {};
      if (!initial) {
        if (!email || !password || !subdomain || !token) {
          setErr(isUz ? 'Barcha maydonlarni to‘ldirish majburiy' : 'Все поля обязательны');
          setIsSubmitting(false);
          return;
        }

        let cleanSub = subdomain.trim();
        let cleanBase = baseDomain;
        if (cleanSub.includes('://')) cleanSub = cleanSub.split('://')[1];
        cleanSub = cleanSub.split('/')[0].split('?')[0];
        if (cleanSub.endsWith('.kommo.com')) {
          cleanSub = cleanSub.slice(0, -10);
          cleanBase = 'kommo.com';
        } else if (cleanSub.endsWith('.amocrm.ru')) {
          cleanSub = cleanSub.slice(0, -10);
          cleanBase = 'amocrm.ru';
        } else if (cleanSub.endsWith('.amocrm.com')) {
          cleanSub = cleanSub.slice(0, -11);
          cleanBase = 'amocrm.ru';
        }

        data.email = email.trim();
        data.password = password.trim();
        data.subdomain = cleanSub;
        data.token = token.trim();
        data.baseDomain = cleanBase;
        if (tokenExpiresAt) data.tokenExpiresAt = tokenExpiresAt + 'T00:00:00Z';
      } else {
        if (email && email.trim() !== initial.users?.[0]?.email) data.email = email.trim();
        if (password && password.trim()) data.password = password.trim();
        const cleanToken = token.trim();
        if (cleanToken && cleanToken !== password.trim()) {
          data.token = cleanToken;
        }
        const initialDate = initial.tokenExpiresAt ? initial.tokenExpiresAt.split('T')[0] : '';
        if (tokenExpiresAt && tokenExpiresAt !== initialDate) {
          data.tokenExpiresAt = tokenExpiresAt + 'T00:00:00Z';
        }
      }
      await onSubmit(data);
    } catch (e: any) {
      setErr(e?.message || t('error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={onCancel}
      >
        <div
          className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200/80 dark:border-slate-800 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/40 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Settings size={18} />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-slate-900 dark:text-white text-base truncate">
                  {initial
                    ? (isUz ? `Mijozni sozlash (${initial.subdomain})` : `Редактирование клиента (${initial.subdomain})`)
                    : (isUz ? 'Yangi AmoCRM mijozini ulash' : 'Подключение нового клиента AmoCRM')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {initial
                    ? (isUz ? 'Kirish ma‘lumotlari va API tokenini yangilash' : 'Обновление учетных данных и токена авторизации')
                    : (isUz ? 'AmoCRM integratsiyasi parametrlarini kiriting' : 'Параметры интеграции и доступа к AmoCRM')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <form onSubmit={submit} className="p-6 space-y-4 overflow-y-auto" autoComplete="off">
            {err && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs rounded-lg font-medium">
                {err}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="client_user_email" className="block text-xs font-medium mb-1.5 text-slate-600 dark:text-slate-300">
                  {t('client_form_email')}
                </label>
                <input
                  id="client_user_email"
                  name="client_user_email"
                  type="email"
                  autoComplete="off"
                  data-lpignore="true"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="client@company.com"
                  className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                />
              </div>

              <div>
                <label htmlFor="client_user_password" className="block text-xs font-medium mb-1.5 text-slate-600 dark:text-slate-300">
                  {t('client_form_password')} {initial ? `(${t('client_form_password_hint')})` : '(min 12)'}
                </label>
                <div className="relative">
                  <input
                    id="client_user_password"
                    name="client_user_password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    data-lpignore="true"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={initial ? '••••••••••••' : (isUz ? 'Kirish paroli' : 'Пароль для входа')}
                    className="ui-control w-full pl-3 pr-9 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    tabIndex={-1}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="client_crm_subdomain" className="block text-xs font-medium mb-1.5 text-slate-600 dark:text-slate-300">
                  {t('client_form_subdomain')} {initial && (isUz ? '(o‘zgarmaydi)' : '(не изменяется)')}
                </label>
                <input
                  id="client_crm_subdomain"
                  name="client_crm_subdomain"
                  type="text"
                  autoComplete="off"
                  data-lpignore="true"
                  value={subdomain}
                  onChange={(e) => {
                    let val = e.target.value.trim();
                    if (val.includes('://')) val = val.split('://')[1];
                    val = val.split('/')[0].split('?')[0];
                    if (val.endsWith('.kommo.com')) {
                      val = val.slice(0, -10);
                      setBaseDomain('kommo.com');
                    } else if (val.endsWith('.amocrm.ru')) {
                      val = val.slice(0, -10);
                      setBaseDomain('amocrm.ru');
                    } else if (val.endsWith('.amocrm.com')) {
                      val = val.slice(0, -11);
                      setBaseDomain('amocrm.ru');
                    }
                    setSubdomain(val);
                  }}
                  disabled={!!initial}
                  placeholder="mycompany"
                  className="ui-control w-full px-3 disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-400 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                />
              </div>

              <div>
                <label htmlFor="client_base_domain" className="block text-xs font-medium mb-1.5 text-slate-600 dark:text-slate-300">
                  Base Domain
                </label>
                <select
                  id="client_base_domain"
                  name="client_base_domain"
                  value={baseDomain}
                  onChange={(e) => setBaseDomain(e.target.value)}
                  disabled={!!initial}
                  className="ui-control w-full px-3 disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-400 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                >
                  <option value="amocrm.ru">amocrm.ru</option>
                  <option value="kommo.com">kommo.com</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="amocrm_api_token" className="block text-xs font-medium mb-1.5 text-slate-600 dark:text-slate-300">
                  {t('client_form_token')}
                </label>
                <div className="relative">
                  <input
                    id="amocrm_api_token"
                    name="amocrm_api_token"
                    type={showToken ? 'text' : 'password'}
                    autoComplete="off"
                    data-lpignore="true"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder={
                      initial
                        ? (isUz ? 'O‘zgartirish uchun yangi tokenni kiriting (ixtiyoriy)' : 'Введите новый токен для замены (необязательно)')
                        : 'eyJhbGciOi...'
                    }
                    className="ui-control w-full pl-3 pr-9 font-mono text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken(!showToken)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    tabIndex={-1}
                    title={showToken ? 'Hide token' : 'Show token'}
                  >
                    {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="amocrm_token_expires_at" className="block text-xs font-medium mb-1.5 text-slate-600 dark:text-slate-300">
                  {isUz ? 'Token muddati tugashi' : 'Истечение токена (срок действия)'}
                </label>
                <input
                  id="amocrm_token_expires_at"
                  name="amocrm_token_expires_at"
                  type="date"
                  autoComplete="off"
                  value={tokenExpiresAt}
                  onChange={(e) => setTokenExpiresAt(e.target.value)}
                  className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={onCancel}
                className="h-9 px-4 rounded-lg text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="h-9 px-4 rounded-lg text-[13px] font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              >
                {isSubmitting && <Loader2 size={14} className="animate-spin" />}
                <span>{isSubmitting ? (isUz ? 'Saqlanmoqda...' : 'Сохранение...') : t('save')}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  );
}
