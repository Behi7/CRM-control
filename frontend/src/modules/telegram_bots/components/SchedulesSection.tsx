import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Clock, Save, Send, Loader2, RotateCcw, Edit3, CheckCircle2, AlertCircle } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { telegramBotsApi, TgManagerScheduleItemDto } from '../api/telegramBots.api';

interface SchedulesSectionProps {
  accountId: number;
}

const DAY_LABELS_RU = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const DAY_LABELS_UZ = ['', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];

export default function SchedulesSection({ accountId }: SchedulesSectionProps) {
  const { lang } = useLanguage();
  const qc = useQueryClient();
  const dayLabels = lang === 'uz' ? DAY_LABELS_UZ : DAY_LABELS_RU;

  // Global schedule form
  const [gTopicId, setGTopicId] = useState<string>('');
  const [gTime, setGTime] = useState('20:00');
  const [gDays, setGDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [gTz, setGTz] = useState('Asia/Tashkent');

  // Manager override editor state
  const [editingMgr, setEditingMgr] = useState<TgManagerScheduleItemDto | null>(null);
  const [mTopicId, setMTopicId] = useState<string>('');
  const [mTime, setMTime] = useState<string>('');
  const [mDays, setMDays] = useState<number[]>([]);
  const [mEnabled, setMEnabled] = useState(true);

  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingMgrId, setTestingMgrId] = useState<number | null>(null);
  const [togglingMgrId, setTogglingMgrId] = useState<number | null>(null);

  const topicsQuery = useQuery({
    queryKey: ['tg-topics', accountId],
    queryFn: () => telegramBotsApi.listTopics(accountId),
    enabled: !!accountId,
  });
  const activeTopics = (topicsQuery.data || []).filter((t) => t.status === 'active');

  const schedQuery = useQuery({
    queryKey: ['tg-schedules', accountId],
    queryFn: () => telegramBotsApi.getSchedules(accountId),
    enabled: !!accountId,
  });

  useEffect(() => {
    const g = schedQuery.data?.global;
    if (g) {
      setGTopicId(g.topicId ? String(g.topicId) : '');
      setGTime(g.sendTime || '20:00');
      setGDays(g.daysOfWeek || [1, 2, 3, 4, 5, 6]);
      setGTz(g.timezone || 'Asia/Tashkent');
    }
  }, [schedQuery.data]);

  const showToast = (ok: boolean, text: string) => {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 4000);
  };

  const saveGlobalMut = useMutation({
    mutationFn: () =>
      telegramBotsApi.updateGlobalSchedule(accountId, {
        topicId: gTopicId ? parseInt(gTopicId, 10) : null,
        sendTime: gTime,
        daysOfWeek: gDays,
        timezone: gTz || 'Asia/Tashkent',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tg-schedules', accountId] });
      showToast(true, lang === 'uz' ? 'Umumiy jadval saqlandi' : 'Общее расписание сохранено');
    },
    onError: (e: any) => showToast(false, e?.message || 'Error'),
  });

  const saveMgrMut = useMutation({
    mutationFn: () => {
      if (!editingMgr) throw new Error('No manager selected');
      return telegramBotsApi.upsertManagerSchedule(accountId, editingMgr.amoUserId, {
        topicId: mTopicId ? parseInt(mTopicId, 10) : null,
        sendTime: mTime.trim() || null,
        daysOfWeek: mDays.length > 0 ? mDays : null,
        isEnabled: mEnabled,
      });
    },
    onSuccess: () => {
      setEditingMgr(null);
      qc.invalidateQueries({ queryKey: ['tg-schedules', accountId] });
      showToast(true, lang === 'uz' ? 'Menejer jadvali saqlandi' : 'Расписание менеджера сохранено');
    },
    onError: (e: any) => showToast(false, e?.message || 'Error'),
  });

  const resetMgrMut = useMutation({
    mutationFn: (amoUserId: number) => telegramBotsApi.resetManagerSchedule(accountId, amoUserId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tg-schedules', accountId] });
      showToast(true, lang === 'uz' ? 'Umumiy jadvalga qaytarildi' : 'Сброшено к общему расписанию');
    },
  });

  const handleTestSend = async (mgr: TgManagerScheduleItemDto) => {
    setTestingMgrId(mgr.amoUserId);
    try {
      const res = await telegramBotsApi.testSend(accountId, {
        amoUserId: mgr.amoUserId,
        topicId: mgr.effective.topicId || (gTopicId ? parseInt(gTopicId, 10) : undefined),
      });
      if (res.ok) {
        showToast(
          true,
          lang === 'uz'
            ? `${mgr.managerName}: ${res.cardsCount} ta kartochka yuborildi`
            : `${mgr.managerName}: отправлено карточек — ${res.cardsCount}`
        );
      } else {
        showToast(false, res.error || 'Error');
      }
      qc.invalidateQueries({ queryKey: ['tg-logs', accountId] });
    } catch (e: any) {
      showToast(false, e?.message || 'Error');
    } finally {
      setTestingMgrId(null);
    }
  };

  const handleToggleManager = async (m: TgManagerScheduleItemDto) => {
    const nextEnabled = Boolean(m.effective.paused);
    setTogglingMgrId(m.amoUserId);
    try {
      if (!nextEnabled) {
        await telegramBotsApi.upsertManagerSchedule(accountId, m.amoUserId, { isEnabled: false });
      } else {
        const hasCustomFields = Boolean(
          m.override?.topicId ||
            m.override?.sendTime ||
            (m.override?.daysOfWeek && m.override.daysOfWeek.length > 0)
        );
        if (!hasCustomFields) {
          await telegramBotsApi.resetManagerSchedule(accountId, m.amoUserId);
        } else {
          await telegramBotsApi.upsertManagerSchedule(accountId, m.amoUserId, { isEnabled: true });
        }
      }
      qc.invalidateQueries({ queryKey: ['tg-schedules', accountId] });
      showToast(
        true,
        nextEnabled
          ? lang === 'uz'
            ? `${m.managerName}: yoqildi`
            : `${m.managerName}: включён`
          : lang === 'uz'
          ? `${m.managerName}: to‘xtatildi`
          : `${m.managerName}: на паузе`
      );
    } catch (e: any) {
      showToast(false, e?.message || 'Error');
    } finally {
      setTogglingMgrId(null);
    }
  };

  const toggleDay = (list: number[], setList: (v: number[]) => void, d: number) => {
    if (list.includes(d)) setList(list.filter((x) => x !== d));
    else setList([...list, d].sort((a, b) => a - b));
  };

  const openEditor = (mgr: TgManagerScheduleItemDto) => {
    setEditingMgr(mgr);
    setMTopicId(mgr.override?.topicId ? String(mgr.override.topicId) : '');
    setMTime(mgr.override?.sendTime || '');
    setMDays(mgr.override?.daysOfWeek ? [...mgr.override.daysOfWeek] : []);
    setMEnabled(mgr.override ? Boolean(mgr.override.isEnabled) : true);
  };

  const managers = schedQuery.data?.managers || [];
  const savedGlobal = schedQuery.data?.global;
  const savedTopicId = savedGlobal?.topicId ? String(savedGlobal.topicId) : '';
  const savedTime = savedGlobal?.sendTime || '20:00';
  const savedDays = [...(savedGlobal?.daysOfWeek || [1, 2, 3, 4, 5, 6])].sort((a, b) => a - b);
  const savedTz = savedGlobal?.timezone || 'Asia/Tashkent';
  const normGDays = [...gDays].sort((a, b) => a - b);
  const isDirty = Boolean(
    savedGlobal &&
      (gTopicId !== savedTopicId ||
        gTime !== savedTime ||
        gTz !== savedTz ||
        normGDays.length !== savedDays.length ||
        normGDays.some((d, i) => d !== savedDays[i]))
  );
  const isGlobalReady = Boolean(gTopicId && gTime && gDays.length > 0);

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
            toast.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50'
              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/50'
          }`}
        >
          {toast.ok ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Global schedule card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock size={17} className="text-sky-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'uz' ? 'Umumiy yuborish jadvali' : 'Общее расписание рассылки'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {lang === 'uz'
                  ? 'Barcha faol menejerlar uchun standart sozlama (Asia/Tashkent)'
                  : 'Применяется ко всем активным менеджерам без индивидуального переопределения (Asia/Tashkent)'}
              </p>
            </div>
          </div>

          {isGlobalReady ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50">
              <CheckCircle2 size={13} />
              <span>{lang === 'uz' ? 'Avtoyuborishga tayyor' : 'Готово к автоотправке'}</span>
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900/50"
              title={
                lang === 'uz'
                  ? 'Mavzu, vaqt va hafta kunlarini tanlang'
                  : 'Укажите топик, время и дни недели'
              }
            >
              <AlertCircle size={13} />
              <span>
                {lang === 'uz'
                  ? 'To‘liq sozlanmagan (mavzu, vaqt, kunlar)'
                  : 'Не настроено (нужны топик, время, дни)'}
              </span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {lang === 'uz' ? 'Mavzu (Topic)' : 'Топик'}
            </label>
            <select
              value={gTopicId}
              onChange={(e) => setGTopicId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            >
              <option value="">{lang === 'uz' ? '— Tanlang —' : '— Не выбран —'}</option>
              {activeTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.topicName} ({t.chatTitle || t.chatId})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {lang === 'uz' ? 'Yuborish vaqti' : 'Время отправки'}
            </label>
            <input
              type="time"
              value={gTime}
              onChange={(e) => setGTime(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {lang === 'uz' ? 'Vaqt zonasi' : 'Часовой пояс'}
            </label>
            <input
              type="text"
              value={gTz}
              onChange={(e) => setGTz(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const active = gDays.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(gDays, setGDays, d)}
                  className={`w-9 h-8 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {dayLabels[d]}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2.5">
            {isDirty && (
              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                {lang === 'uz' ? 'Saqlanmagan' : 'Не сохранено'}
              </span>
            )}
            <button
              type="button"
              onClick={() => saveGlobalMut.mutate()}
              disabled={saveGlobalMut.isPending}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {saveGlobalMut.isPending ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              <span>{lang === 'uz' ? 'Saqlash' : 'Сохранить'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Managers table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {lang === 'uz' ? `Menejerlar (${managers.length})` : `Менеджеры (${managers.length})`}
        </h3>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Menejer' : 'Менеджер'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Status' : 'Статус'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Mavzu' : 'Топик'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Vaqt' : 'Время'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'uz' ? 'Kunlar' : 'Дни'}</th>
                <th className="py-2 text-right font-semibold">{lang === 'uz' ? 'Amallar' : 'Действия'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {managers.map((m) => {
                const isPaused = Boolean(m.effective.paused);
                const isToggling = togglingMgrId === m.amoUserId;
                const dimmed = isPaused ? 'opacity-60' : '';
                return (
                <tr
                  key={m.amoUserId}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className={`py-2.5 pr-3 font-semibold text-slate-900 dark:text-white transition-opacity ${dimmed}`}>
                    {m.managerName}
                  </td>
                  <td className="py-2.5 pr-3">
                    {isPaused ? (
                      <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] font-bold">
                        {lang === 'uz' ? 'To‘xtatilgan' : 'Пауза'}
                      </span>
                    ) : m.effective.isActive ? (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                        {m.effective.isOverridden ? (lang === 'uz' ? 'Shaxsiy' : 'Индив.') : (lang === 'uz' ? 'Umumiy' : 'Общее')}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                        {lang === 'uz' ? 'Sozlanmagan' : 'Не настроено'}
                      </span>
                    )}
                  </td>
                  <td className={`py-2.5 pr-3 text-slate-600 dark:text-slate-300 transition-opacity ${dimmed}`}>
                    {m.effective.topicName || '—'}
                  </td>
                  <td className={`py-2.5 pr-3 font-mono text-slate-700 dark:text-slate-200 transition-opacity ${dimmed}`}>
                    {m.effective.sendTime || '—'}
                  </td>
                  <td className={`py-2.5 pr-3 text-slate-600 dark:text-slate-300 transition-opacity ${dimmed}`}>
                    {m.effective.daysOfWeek.length > 0
                      ? m.effective.daysOfWeek.map((d) => dayLabels[d]).join(', ')
                      : '—'}
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openEditor(m)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 size={12} />
                        <span>{lang === 'uz' ? 'Tahrir' : 'Изм.'}</span>
                      </button>
                      {m.effective.isOverridden && (
                        <button
                          type="button"
                          onClick={() => resetMgrMut.mutate(m.amoUserId)}
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 inline-flex items-center cursor-pointer"
                          title={lang === 'uz' ? 'Umumiyga qaytarish' : 'Сбросить к общему'}
                        >
                          <RotateCcw size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleTestSend(m)}
                        disabled={testingMgrId === m.amoUserId || (!m.effective.topicId && !gTopicId)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        {testingMgrId === m.amoUserId ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                        <span>{lang === 'uz' ? 'Test' : 'Тест'}</span>
                      </button>
                      <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!isPaused}
                        aria-label={
                          isPaused
                            ? lang === 'uz'
                              ? `${m.managerName}: kunlik hisobotlarni yoqish`
                              : `${m.managerName}: включить ежедневные отчёты`
                            : lang === 'uz'
                            ? `${m.managerName}: kunlik hisobotlarni to‘xtatish`
                            : `${m.managerName}: поставить ежедневные отчёты на паузу`
                        }
                        title={
                          isPaused
                            ? lang === 'uz'
                              ? 'Ushbu menejer uchun kunlik hisobotlarni yoqish'
                              : 'Включить ежедневные отчёты для этого менеджера'
                            : lang === 'uz'
                            ? 'Ushbu menejer uchun kunlik hisobotlarni vaqtincha to‘xtatish'
                            : 'Отключить ежедневные отчёты для этого менеджера'
                        }
                        disabled={isToggling}
                        onClick={() => handleToggleManager(m)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-wait ${
                          isPaused
                            ? 'bg-slate-300 dark:bg-slate-700'
                            : 'bg-emerald-500 hover:bg-emerald-600'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            isPaused ? 'translate-x-0.5' : 'translate-x-4'
                          }`}
                        />
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline modal for manager override */}
      {editingMgr && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-xl">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingMgr.managerName}
            </h4>

            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={mEnabled}
                onChange={(e) => setMEnabled(e.target.checked)}
                className="rounded border-slate-300 text-sky-600"
              />
              <span>
                {mEnabled
                  ? lang === 'uz'
                    ? 'Yuborish yoqilgan (bo‘sh maydonlar umumiydan olinadi)'
                    : 'Включено (пустые поля наследуются от общего)'
                  : lang === 'uz'
                  ? 'Ushbu menejerni pauzaga qo‘yish'
                  : 'Поставить этого менеджера на паузу'}
              </span>
            </label>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                {lang === 'uz' ? 'Mavzu (bo‘sh = umumiy)' : 'Топик (пусто = общий)'}
              </label>
              <select
                value={mTopicId}
                onChange={(e) => setMTopicId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
              >
                <option value="">{lang === 'uz' ? '— Umumiydan meros —' : '— Как в общем —'}</option>
                {activeTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.topicName} ({t.chatTitle || t.chatId})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                {lang === 'uz' ? 'Vaqt (bo‘sh = umumiy)' : 'Время (пусто = общее)'}
              </label>
              <input
                type="time"
                value={mTime}
                onChange={(e) => setMTime(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1.5">
                {lang === 'uz' ? 'Kunlar (hech biri = umumiy)' : 'Дни (не выбрано = как в общем)'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                  const active = mDays.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => toggleDay(mDays, setMDays, d)}
                      className={`w-9 h-8 rounded-lg text-xs font-bold border cursor-pointer ${
                        active
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {dayLabels[d]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMgr(null)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                {lang === 'uz' ? 'Bekor' : 'Отмена'}
              </button>
              <button
                type="button"
                onClick={() => saveMgrMut.mutate()}
                disabled={saveMgrMut.isPending}
                className="px-4 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {lang === 'uz' ? 'Saqlash' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
