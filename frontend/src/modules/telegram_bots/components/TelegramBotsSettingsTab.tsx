import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import { telegramBotsApi, AccountTgSettingsDto } from '../api/telegramBots.api';

interface TelegramBotsSettingsTabProps {
  accountId: number;
}

export default function TelegramBotsSettingsTab({
  accountId,
}: TelegramBotsSettingsTabProps) {
  const { lang } = useLanguage();
  const qc = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ['tg-settings', accountId],
    queryFn: () => telegramBotsApi.getSettings(accountId),
    enabled: !!accountId,
  });

  const patchMut = useMutation({
    mutationFn: (patch: Partial<AccountTgSettingsDto>) =>
      telegramBotsApi.patchSettings(accountId, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tg-settings', accountId] });
    },
  });

  const s = settingsQuery.data;

  const toggles: Array<{
    key: keyof AccountTgSettingsDto;
    ru: string;
    uz: string;
    hintRu?: string;
    hintUz?: string;
  }> = [
    { key: 'includeSales', ru: 'Продажи', uz: 'Sotuvlar' },
    { key: 'includeCalls', ru: 'Звонки', uz: "Qo'ng'iroqlar" },
    { key: 'includeTasks', ru: 'Задачи и дисциплина', uz: 'Vazifalar va intizom' },
    { key: 'includeLossReasons', ru: 'Причины отказа (отд. карточка)', uz: 'Rad etish sabablari' },
    { key: 'includeQc', ru: 'Контроль качества (радар)', uz: 'Sifat nazorati (radar)' },
    { key: 'includeAnomalies', ru: 'Аномальные сделки', uz: 'Anomal bitimlar' },
    {
      key: 'includeQcDetails',
      ru: 'Подробный отчёт ОКК (доп. страницы)',
      uz: "Batafsil OKK hisoboti (qo'shimcha sahifalar)",
      hintRu: 'Если выключено — отправляются только чистые карточки без простыни правил',
      hintUz: "O'chirilgan bo'lsa — faqat toza kartochkalar yuboriladi",
    },
  ];

  return (
    <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {lang === 'uz' ? 'Hisobot kartochkalari sozlamalari' : 'Настройки карточек отчёта'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {lang === 'uz'
              ? 'Har bir menejer uchun yuboriladigan bloklar, format va til'
              : 'Блоки, формат изображения и язык карточек по каждому менеджеру'}
          </div>
        </div>

        {settingsQuery.isLoading && <Loader2 size={16} className="animate-spin text-sky-600" />}
      </div>

      {s && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                {lang === 'uz' ? 'Rasm formati' : 'Формат изображений'}
              </div>
              <div className="flex gap-2">
                {(['png', 'jpg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => patchMut.mutate({ format: fmt })}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold uppercase border cursor-pointer transition-colors ${
                      s.format === fmt
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                {lang === 'uz' ? 'Kartochka tili' : 'Язык карточек'}
              </div>
              <div className="flex gap-2">
                {(
                  [
                    { id: 'ru', label: 'Русский (RU)' },
                    { id: 'uz', label: "O'zbekcha (UZ)" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => patchMut.mutate({ language: item.id })}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                      s.language === item.id
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
            {toggles.map((item) => {
              const checked = Boolean(s[item.key]);
              return (
                <label
                  key={item.key}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                    checked
                      ? 'border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-slate-900 dark:text-slate-100'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      patchMut.mutate({ [item.key]: e.target.checked } as Partial<AccountTgSettingsDto>)
                    }
                    className="rounded border-slate-300 text-sky-600 focus:ring-sky-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div>{lang === 'uz' ? item.uz : item.ru}</div>
                    {(item.hintRu || item.hintUz) && (
                      <div className="text-[10px] font-normal text-slate-400 dark:text-slate-500 leading-snug mt-0.5">
                        {lang === 'uz' ? item.hintUz : item.hintRu}
                      </div>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
