import { useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, Sparkles } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import ModuleStatusCard from './ModuleStatusCard';

interface GeneralAiTabProps {
  enabled: boolean;
  onToggleEnabled: () => void;
  model: string;
  onModelChange: (value: string) => void;
  token: string;
  onTokenChange: (value: string) => void;
  hasToken: boolean;
  companyContext: string;
  onCompanyContextChange: (value: string) => void;
  isTesting: boolean;
  testResult: { ok: boolean; message: string } | null;
  onTestConnection: () => void;
  openaiToken: string;
  onOpenaiTokenChange: (value: string) => void;
  hasOpenaiToken: boolean;
  isTestingOpenai: boolean;
  openaiTestResult: { ok: boolean; message: string } | null;
  onTestOpenaiConnection: () => void;
}

export default function GeneralAiTab({
  enabled,
  onToggleEnabled,
  model,
  onModelChange,
  token,
  onTokenChange,
  hasToken,
  companyContext,
  onCompanyContextChange,
  isTesting,
  testResult,
  onTestConnection,
  openaiToken,
  onOpenaiTokenChange,
  hasOpenaiToken,
  isTestingOpenai,
  openaiTestResult,
  onTestOpenaiConnection,
}: GeneralAiTabProps) {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';
  const [showToken, setShowToken] = useState(false);
  const [showOpenaiToken, setShowOpenaiToken] = useState(false);

  return (
    <div className="space-y-5">
      <ModuleStatusCard
        icon={<Sparkles size={18} />}
        title={t('ai_tab_general')}
        description={t('ai_module_general_desc')}
        enabled={enabled}
        onToggle={onToggleEnabled}
        activeText={t('ai_status_active')}
        disabledText={t('ai_status_disabled')}
        disabledNotice={t('ai_module_disabled_hint')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="ui-card p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {t('ai_model_label')}{' '}
              <span className="text-slate-400 font-normal">
                ({isUz ? 'Asosiy / Standart' : 'Базовая / По умолчанию'})
              </span>
            </label>
            <input
              type="text"
              value={model}
              onChange={(e) => onModelChange(e.target.value)}
              placeholder="gemini-2.5-flash"
              className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              required
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
              {isUz
                ? 'Barcha modullar uchun umumiy model. Agar boshqa modulda model maydoni bo‘sh qoldirilsa, shu model ishlatiladi.'
                : 'Базовая модель системы. Если в одном из модулей ниже поле модели оставить пустым, будет использоваться эта модель.'}
            </p>
          </div>

          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t('ai_token_label')}
              </label>
              {hasToken && (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                  <CheckCircle2 size={12} />
                  {isUz ? 'Kalit saqlangan' : 'Ключ сохранён'}
                </span>
              )}
            </div>

            <div className="relative">
              <input
                type={showToken ? 'text' : 'password'}
                value={token}
                onChange={(e) => onTokenChange(e.target.value)}
                placeholder={hasToken ? t('ai_token_saved_hint') : t('ai_token_placeholder')}
                className="ui-control w-full pl-3 pr-9 font-mono text-xs placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                tabIndex={-1}
                title={showToken ? 'Hide API key' : 'Show API key'}
              >
                {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            <div className="flex flex-wrap justify-between items-center gap-2 pt-0.5">
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                {isUz ? 'AES-256-GCM bilan shifrlanadi' : 'Шифруется по стандарту AES-256-GCM'}
              </p>
              {(token.trim() || hasToken) && (
                <button
                  type="button"
                  onClick={onTestConnection}
                  disabled={isTesting}
                  className="h-8 px-3 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-500/10 hover:bg-indigo-100/80 dark:hover:bg-indigo-500/20 text-xs font-medium text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isTesting && <Loader2 size={12} className="animate-spin" />}
                  <span>{isTesting ? t('ai_testing') : t('ai_test_btn')}</span>
                </button>
              )}
            </div>

            {testResult && (
              <div
                className={`mt-2 p-2.5 rounded-lg text-xs flex items-center gap-2 border ${
                  testResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-900/50'
                    : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200/80 dark:border-rose-900/50'
                }`}
              >
                {testResult.ok ? <CheckCircle2 size={15} className="shrink-0" /> : <AlertCircle size={15} className="shrink-0" />}
                <span>{testResult.message}</span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                OpenAI API Key (GPT)
              </label>
              {hasOpenaiToken && (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                  <CheckCircle2 size={12} />
                  {isUz ? 'Kalit saqlangan' : 'Ключ сохранён'}
                </span>
              )}
            </div>

            <div className="relative">
              <input
                type={showOpenaiToken ? 'text' : 'password'}
                value={openaiToken}
                onChange={(e) => onOpenaiTokenChange(e.target.value)}
                placeholder={
                  hasOpenaiToken
                    ? isUz
                      ? 'Kalit saqlangan (almashtirish uchun yangisini kiriting)'
                      : 'Ключ сохранён (введите новый для замены)'
                    : 'sk-...'
                }
                className="ui-control w-full pl-3 pr-9 font-mono text-xs placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowOpenaiToken((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                tabIndex={-1}
                title={showOpenaiToken ? 'Hide API key' : 'Show API key'}
              >
                {showOpenaiToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            <div className="flex flex-wrap justify-between items-center gap-2 pt-0.5">
              <div className="text-[11px] text-slate-400 dark:text-slate-500 space-y-0.5">
                <p>AES-256-GCM</p>
                <p>
                  {isUz
                    ? 'SN va Xulosalardagi «Transkript» rejimlari uchun (masalan, gpt-6-luna)'
                    : 'Для режимов «Транскрипт» в КК и Итогах (напр. gpt-6-luna)'}
                </p>
              </div>
              {(openaiToken.trim() || hasOpenaiToken) && (
                <button
                  type="button"
                  onClick={onTestOpenaiConnection}
                  disabled={isTestingOpenai}
                  className="h-8 px-3 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-500/10 hover:bg-indigo-100/80 dark:hover:bg-indigo-500/20 text-xs font-medium text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isTestingOpenai && <Loader2 size={12} className="animate-spin" />}
                  <span>
                    {isTestingOpenai
                      ? isUz
                        ? 'Tekshirilmoqda...'
                        : 'Проверка...'
                      : isUz
                        ? 'Tekshirish'
                        : 'Проверить'}
                  </span>
                </button>
              )}
            </div>

            {openaiTestResult && (
              <div
                className={`mt-2 p-2.5 rounded-lg text-xs flex items-center gap-2 border ${
                  openaiTestResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-900/50'
                    : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200/80 dark:border-rose-900/50'
                }`}
              >
                {openaiTestResult.ok ? (
                  <CheckCircle2 size={15} className="shrink-0" />
                ) : (
                  <AlertCircle size={15} className="shrink-0" />
                )}
                <span>{openaiTestResult.message}</span>
              </div>
            )}
          </div>
        </div>

        <div className="ui-card p-5 space-y-2">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            {t('ai_context_label')}
          </label>
          <textarea
            value={companyContext}
            onChange={(e) => onCompanyContextChange(e.target.value)}
            rows={10}
            placeholder={t('ai_context_placeholder')}
            className="w-full p-3 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs leading-relaxed bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {t('ai_context_hint')}
          </p>
        </div>
      </div>
    </div>
  );
}
