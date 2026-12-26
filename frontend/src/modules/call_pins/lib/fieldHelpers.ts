export interface CanonicalNoteItem {
  key: string;
  labelRu: string;
  labelUz: string;
  instructionRu: string;
  instructionUz: string;
}

export const CANONICAL_NOTE_ITEMS: CanonicalNoteItem[] = [
  {
    key: 'request',
    labelRu: 'Запрос клиента',
    labelUz: "Mijoz so'rovi",
    instructionRu: 'Что именно нужно клиенту, какой продукт или услугу обсуждали',
    instructionUz: "Mijozga aynan nima kerak, qaysi mahsulot yoki xizmat muhokama qilindi",
  },
  {
    key: 'budget',
    labelRu: 'Бюджет',
    labelUz: 'Byudjet',
    instructionRu: 'Озвученный бюджет, сумма, условия оплаты или рассрочки',
    instructionUz: "Aytilgan byudjet, summa, to'lov yoki bo'lib to'lash shartlari",
  },
  {
    key: 'objections',
    labelRu: 'Возражения',
    labelUz: "E'tirozlar",
    instructionRu: 'Сомнения, отказы и возражения клиента (цена, сроки, доверие и др.)',
    instructionUz: "Mijozning shubhalari va e'tirozlari (narx, muddat, ishonch va h.k.)",
  },
  {
    key: 'timeline',
    labelRu: 'Сроки / дедлайн',
    labelUz: 'Muddatlar',
    instructionRu: 'Когда клиент планирует покупку, запуск или получение услуги',
    instructionUz: "Mijoz xaridni, ishga tushirishni yoki xizmat olishni qachonga rejalashtirgan",
  },
  {
    key: 'next_step',
    labelRu: 'Следующий шаг',
    labelUz: 'Keyingi qadam',
    instructionRu: 'Конкретное следующее действие, дата и время контакта или отправки материалов',
    instructionUz: "Aniq keyingi harakat, qayta bog'lanish sanasi va vaqti yoki material yuborish",
  },
  {
    key: 'agreements',
    labelRu: 'Договорённости',
    labelUz: 'Kelishuvlar',
    instructionRu: 'Ключевые договорённости между менеджером и клиентом по итогам звонка',
    instructionUz: "Qo'ng'iroq yakuni bo'yicha menejer va mijoz o'rtasidagi asosiy kelishuvlar",
  },
  {
    key: 'decision_maker',
    labelRu: 'ЛПР',
    labelUz: 'Qaror qabul qiluvchi',
    instructionRu: 'Кто принимает финальное решение о покупке и нужно ли согласование с кем-то ещё',
    instructionUz: "Xarid bo'yicha yakuniy qarorni kim qabul qiladi va yana kim bilan kelishish kerak",
  },
  {
    key: 'competitors',
    labelRu: 'Конкуренты',
    labelUz: 'Raqobatchilar',
    instructionRu: 'Упомянутые конкуренты, текущие поставщики или альтернативы клиента',
    instructionUz: "Tilga olingan raqobatchilar, hozirgi yetkazib beruvchilar yoki muqobillar",
  },
  {
    key: 'pain_points',
    labelRu: 'Боли и задачи',
    labelUz: 'Muammolar va vazifalar',
    instructionRu: 'Главные проблемы, задачи и мотивация клиента к обращению',
    instructionUz: "Mijozning asosiy muammolari, vazifalari va murojaat sabablari",
  },
];

export const FIELD_TYPE_LABELS: Record<string, { ru: string; uz: string }> = {
  text: { ru: 'Текст', uz: 'Matn' },
  textarea: { ru: 'Многострочный текст', uz: "Ko'p qatorli matn" },
  numeric: { ru: 'Число', uz: 'Raqam' },
  price: { ru: 'Сумма', uz: 'Summa' },
  select: { ru: 'Список', uz: "Ro'yxat" },
  multiselect: { ru: 'Множ. выбор', uz: "Ko'p tanlov" },
  checkbox: { ru: 'Флажок', uz: 'Belgi' },
  date: { ru: 'Дата', uz: 'Sana' },
  date_time: { ru: 'Дата и время', uz: 'Sana va vaqt' },
  url: { ru: 'Ссылка', uz: 'Havola' },
};

export function formatFieldTypeLabel(fieldType: string, isUz: boolean): string {
  const key = (fieldType || '').toLowerCase();
  const entry = FIELD_TYPE_LABELS[key];
  if (entry) return isUz ? entry.uz : entry.ru;
  return fieldType;
}

export function getSystemFieldLabel(
  systemField: 'name' | 'price' | null | undefined,
  fallbackName: string,
  isUz: boolean
): string {
  if (systemField === 'name') return isUz ? 'Bitim nomi' : 'Название сделки';
  if (systemField === 'price') return isUz ? 'Byudjet' : 'Бюджет';
  return fallbackName;
}

const TECHNICAL_EXACT_NAMES = new Set([
  'INPUT',
  'TRANID',
  'REFERER',
  'REFERRER',
  'COMMENTS',
  'TAGS',
  'FBCLID',
  'GCLID',
  'FORMID',
  'FORMNAME',
  'COOKIE',
  'COOKIES',
  'BUTTON',
  'PAGE_URL',
  'IP_ADDRESS',
  'USER_AGENT',
]);

const TECHNICAL_PREFIXES = ['UTM_', 'INPUT_', 'YM_', 'ROISTAT'];

function isTechnicalToken(raw?: string | null): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toUpperCase();
  if (!normalized) return false;
  if (TECHNICAL_EXACT_NAMES.has(normalized)) return true;
  return TECHNICAL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function isTechnicalField(name?: string | null, code?: string | null): boolean {
  return isTechnicalToken(code) || isTechnicalToken(name);
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  ў: 'o',
  қ: 'q',
  ғ: 'g',
  ҳ: 'h',
};

export function generateTemplateKey(label: string, existingKeys: Iterable<string>): string {
  const transliterated = (label || '')
    .toLowerCase()
    .split('')
    .map((ch) => (ch in CYRILLIC_TO_LATIN ? CYRILLIC_TO_LATIN[ch] : ch))
    .join('');

  const base =
    transliterated
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'custom_item';

  const used = new Set<string>();
  for (const k of existingKeys) {
    const trimmed = (k || '').trim().toLowerCase();
    if (trimmed) used.add(trimmed);
  }

  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  return `${base}_${suffix}`;
}
