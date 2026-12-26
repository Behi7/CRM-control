import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, Check, Copy, Loader2, RefreshCw, Webhook, X } from 'lucide-react';
import { adminApi } from '@/api/client';
import type { RegisterAccountWebhookResponse } from '../api/admin.api';
import { useLanguage } from '@/i18n/LanguageContext';
import ModalPortal from '@/shared/components/ModalPortal';

interface AccountWebhookModalProps {
  account: { id: number; subdomain: string };
  onClose: () => void;
}

const AMO_WEBHOOK_EVENTS = [
  { code: 'leads[add]', ru: 'Сделка добавлена', uz: 'Bitim qo‘shildi' },
  { code: 'leads[update]', ru: 'Сделка изменена', uz: 'Bitim o‘zgartirildi' },
  { code: 'leads[status]', ru: 'Статус сделки изменён', uz: 'Bitim holati o‘zgardi' },
  { code: 'leads[note]', ru: 'Примечание сделки (звонки)', uz: 'Bitim izohi (qo‘ng‘iroqlar)' },
  { code: 'task[add], task[update], task[delete]', ru: 'Задача добавлена / изменена / удалена', uz: 'Vazifa qo‘shildi / o‘zgartirildi / o‘chirildi' },
] as const;

export default function AccountWebhookModal({ account, onClose }: AccountWebhookModalProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';
  const qc = useQueryClient();

  const [copied, setCopied] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [actionErr, setActionErr] = useState('');
  const [registerResult, setRegisterResult] = useState<RegisterAccountWebhookResponse | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const webhookQuery = useQuery({
    queryKey: ['account-webhook', account.id],
    queryFn: () => adminApi.getWebhook(account.id),
  });

  const regenerateMut = useMutation({
    mutationFn: () => adminApi.regenerateWebhook(account.id),
    onSuccess: (updated) => {
      setActionErr('');
      setConfirmRegenerate(false);
      setRegisterResult(null);
      qc.setQueryData(['account-webhook', account.id], updated);
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
    onError: (e: any) => {
      setActionErr(
        e?.message || (isUz ? 'Maxfiy kalitni yangilashda xatolik' : 'Ошибка смены секрета webhook')
      );
    },
  });

  const registerMut = useMutation({
    mutationFn: () => adminApi.registerWebhook(account.id),
    onSuccess: (res) => {
      setActionErr('');
      setRegisterResult(res);
    },
    onError: (e: any) => {
      setRegisterResult(null);
      setActionErr(
        e?.message ||
          (isUz
            ? "Webhookni AmoCRM'da ro'yxatdan o'tkazib bo'lmadi"
            : 'Ошибка регистрации вебхука в AmoCRM')
      );
    },
  });

  const webhookUrl = webhookQuery.data?.webhookUrl || '';

  const handleCopy = async () => {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = webhookUrl;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.focus();
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        setActionErr(isUz ? 'Nusxalab bo‘lmadi' : 'Не удалось скопировать URL');
      }
    }
  };

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden my-auto animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/40">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/10 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
              <Webhook size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
                {isUz ? `Webhook AmoCRM (${account.subdomain})` : `Вебхук AmoCRM (${account.subdomain})`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isUz
                  ? 'Fast Bridge — bitimlar, qo‘ng‘iroqlar va vazifalarni tezkor qabul qilish'
                  : 'Fast Bridge — мгновенный приём событий сделок, звонков и задач'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {webhookQuery.isLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-slate-500 text-xs">
              <Loader2 size={18} className="animate-spin text-cyan-600" />
              <span>{isUz ? 'Yuklanmoqda...' : 'Загрузка Webhook URL...'}</span>
            </div>
          ) : webhookQuery.isError ? (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>
                {isUz ? 'Webhook ma’lumotlarini yuklab bo‘lmadi.' : 'Не удалось загрузить настройки вебхука.'}
              </span>
            </div>
          ) : (
            <>
              {actionErr && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{actionErr}</span>
                </div>
              )}

              {registerResult && (
                <div
                  className={
                    registerResult.status === 'already_registered'
                      ? 'p-3 bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-200 dark:border-cyan-800 text-cyan-800 dark:text-cyan-200 text-xs rounded-xl flex items-start gap-2'
                      : 'p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs rounded-xl flex items-start gap-2'
                  }
                >
                  <Check size={15} className="shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      {registerResult.status === 'created'
                        ? isUz
                          ? 'Webhook AmoCRM’da muvaffaqiyatli ro‘yxatdan o‘tkazildi'
                          : 'Вебхук успешно зарегистрирован в AmoCRM'
                        : registerResult.status === 'updated'
                          ? isUz
                            ? 'Webhook AmoCRM’da yangilandi'
                            : 'Вебхук обновлён в AmoCRM'
                          : isUz
                            ? 'Webhook barcha hodisalar bilan AmoCRM’da allaqachon faol'
                            : 'Вебхук уже активен в AmoCRM со всеми событиями'}
                    </div>
                    <div className="text-[11px] opacity-90">
                      {registerResult.webhookId !== null && (
                        <span>ID: {registerResult.webhookId} · </span>
                      )}
                      <span>
                        {isUz
                          ? `Hodisalar: ${registerResult.events.length}`
                          : `Событий: ${registerResult.events.length}`}
                      </span>
                      {registerResult.status === 'updated' && registerResult.removedCount > 0 && (
                        <span>
                          {' · '}
                          {isUz
                            ? `eski o‘chirildi: ${registerResult.removedCount}`
                            : `удалено старых: ${registerResult.removedCount}`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Webhook URL
                  </label>
                  <button
                    type="button"
                    disabled={regenerateMut.isPending || registerMut.isPending}
                    onClick={() => setConfirmRegenerate((v) => !v)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={11} />
                    <span>{isUz ? 'Kalitni yangilash' : 'Сменить секрет'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={webhookUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 px-3 py-2.5 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-cyan-600 hover:bg-cyan-700 text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copied ? (isUz ? 'Nusxalandi' : 'Скопировано') : (isUz ? 'Nusxalash' : 'Копировать')}</span>
                  </button>
                </div>
              </div>

              {confirmRegenerate && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
                    <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>
                      {isUz
                        ? 'Maxfiy kalit yangilanganda AmoCRM’dagi eski URL barcha hodisalar (bitimlar, qo‘ng‘iroqlar, vazifalar) uchun ishlamay qoladi. Yangi URL’ni AmoCRM sozlamalariga kiritish kerak bo‘ladi.'
                        : 'При смене секрета старый URL перестанет работать в AmoCRM для всех событий (сделки, звонки, задачи). Потребуется обновить URL в настройках AmoCRM.'}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmRegenerate(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {isUz ? 'Bekor qilish' : 'Отмена'}
                    </button>
                    <button
                      type="button"
                      disabled={regenerateMut.isPending}
                      onClick={() => regenerateMut.mutate()}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {regenerateMut.isPending && <Loader2 size={12} className="animate-spin" />}
                      <span>{isUz ? 'Tasdiqlash va almashtirish' : 'Подтвердить смену'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {isUz
                    ? 'AmoCRM sozlamalari (Sozlamalar → Integratsiyalar → Webhooks)'
                    : 'Настройка в AmoCRM (Настройки → Интеграции → Webhooks)'}
                </div>
                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {AMO_WEBHOOK_EVENTS.map((ev) => (
                    <li key={ev.code} className="flex flex-wrap items-center justify-between gap-2">
                      <span>{isUz ? ev.uz : ev.ru}</span>
                      <code className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-900/70 text-[10px] font-mono text-slate-700 dark:text-slate-300">
                        {ev.code}
                      </code>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={registerMut.isPending || regenerateMut.isPending || !webhookUrl}
              onClick={() => registerMut.mutate()}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {registerMut.isPending ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Webhook size={14} />
              )}
              <span>
                {isUz
                  ? "AmoCRM'ga ro'yxatdan o'tkazish / yangilash"
                  : 'Зарегистрировать / Обновить в AmoCRM'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
            >
              {isUz ? 'Yopish' : 'Закрыть'}
            </button>
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
