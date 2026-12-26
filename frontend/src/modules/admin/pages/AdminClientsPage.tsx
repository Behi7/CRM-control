import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Plus, Send } from 'lucide-react';
import { adminApi } from '@/api/client';
import { useLanguage } from '@/i18n/LanguageContext';
import AiSettingsModal from '@/modules/admin/components/settings/AiSettingsModal';
import AccountWebhookModal from '@/modules/admin/components/AccountWebhookModal';
import AccountFormModal from '@/modules/admin/components/AccountFormModal';
import AdminKpiStrip, { type AdminAccountFilter } from '@/modules/admin/components/AdminKpiStrip';
import AdminClientsTable from '@/modules/admin/components/AdminClientsTable';
import GlobalTelegramBotModal from '@/modules/telegram_bots/components/GlobalTelegramBotModal';
import { telegramBotsApi } from '@/modules/telegram_bots/api/telegramBots.api';

export default function AdminClientsPage() {
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';
  const nav = useNavigate();
  const qc = useQueryClient();

  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [aiAccount, setAiAccount] = useState<{ id: number; subdomain: string } | null>(null);
  const [webhookAccount, setWebhookAccount] = useState<{ id: number; subdomain: string } | null>(null);
  const [showTgBotModal, setShowTgBotModal] = useState(false);
  const [filter, setFilter] = useState<AdminAccountFilter>('all');

  const accounts = useQuery({ queryKey: ['accounts'], queryFn: adminApi.listAccounts });
  const tgGlobalConfig = useQuery({
    queryKey: ['tg-global-config'],
    queryFn: () => telegramBotsApi.getGlobalConfig(),
    staleTime: 30_000,
  });
  const isTgBotHealthy = Boolean(tgGlobalConfig.data?.hasToken && tgGlobalConfig.data?.isActive);

  const createMut = useMutation({
    mutationFn: adminApi.createAccount,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounts'] });
      setShowForm(false);
    },
  });
  const patchMut = useMutation({
    mutationFn: ({ id, data }: any) => adminApi.patchAccount(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounts'] });
      setEditId(null);
    },
  });
  const delMut = useMutation({
    mutationFn: adminApi.deleteAccount,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }),
  });
  const retryMut = useMutation({
    mutationFn: adminApi.retryBackfill,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }),
  });
  const stopSyncMut = useMutation({
    mutationFn: adminApi.stopSync,
    onSuccess: (updated: any) => {
      qc.setQueryData(['accounts'], (old: any[] | undefined) => {
        if (!updated?.id) return old;
        return old ? old.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)) : [];
      });
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
  const startSyncMut = useMutation({
    mutationFn: adminApi.startSync,
    onSuccess: (updated: any) => {
      qc.setQueryData(['accounts'], (old: any[] | undefined) => {
        if (!updated?.id) return old;
        return old ? old.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)) : [];
      });
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });

  const accountList = accounts.data || [];

  return (
    <div className="ui-page">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {t('admin_clients_title')}
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            {isUz
              ? 'AmoCRM mijozlari, sinxronizatsiya, AI modullari va webhooklarni boshqarish'
              : 'Управление клиентами AmoCRM, синхронизацией, ИИ-модулями и вебхуками'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowTgBotModal(true)}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 transition-colors cursor-pointer"
            title={isUz ? 'Global Telegram-bot sozlamalari' : 'Настройки глобального Telegram-бота'}
          >
            <Send size={14} className="text-sky-600 dark:text-sky-400" />
            <span>{isUz ? 'Telegram-botlar' : 'Telegram-боты'}</span>
            <span
              className={`w-2 h-2 rounded-full ${
                isTgBotHealthy ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => {
              setEditId(null);
              setShowForm(true);
            }}
            className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
          >
            <Plus size={15} />
            <span>{isUz ? 'Akkaunt qo‘shish' : 'Добавить аккаунт'}</span>
          </button>
        </div>
      </header>

      <AdminKpiStrip
        accounts={accountList}
        activeFilter={filter}
        onSelectFilter={setFilter}
      />

      <AdminClientsTable
        accounts={accountList}
        isLoading={accounts.isLoading}
        filter={filter}
        onFilterChange={setFilter}
        isSyncPending={stopSyncMut.isPending || startSyncMut.isPending}
        onOpenStats={(id) => nav(`/admin/stats/${id}`)}
        onEdit={(id) => {
          setEditId(id);
          setShowForm(false);
        }}
        onOpenWebhook={setWebhookAccount}
        onOpenAi={setAiAccount}
        onRetryBackfill={(id) => retryMut.mutate(id)}
        onToggleSync={(a) => {
          if (a.syncStatus === 'stopped' || a.status === 'disconnected') startSyncMut.mutate(a.id);
          else stopSyncMut.mutate(a.id);
        }}
        onDelete={(a) => {
          if (confirm(t('confirm_delete_client', { subdomain: a.subdomain }))) {
            delMut.mutate(a.id);
          }
        }}
      />

      {(showForm || editId !== null) && (
        <AccountFormModal
          initial={accountList.find((a) => a.id === editId)}
          onCancel={() => {
            setShowForm(false);
            setEditId(null);
          }}
          onSubmit={async (data: any) => {
            if (editId !== null) await patchMut.mutateAsync({ id: editId, data });
            else await createMut.mutateAsync(data);
          }}
        />
      )}
      {aiAccount && (
        <AiSettingsModal
          accountId={aiAccount.id}
          subdomain={aiAccount.subdomain}
          onClose={() => setAiAccount(null)}
          onOpenWebhook={() => {
            if (!aiAccount) return;
            const acc = aiAccount;
            setAiAccount(null);
            setWebhookAccount(acc);
          }}
        />
      )}
      {webhookAccount && (
        <AccountWebhookModal
          account={webhookAccount}
          onClose={() => setWebhookAccount(null)}
        />
      )}
      {showTgBotModal && (
        <GlobalTelegramBotModal onClose={() => setShowTgBotModal(false)} />
      )}
    </div>
  );
}
