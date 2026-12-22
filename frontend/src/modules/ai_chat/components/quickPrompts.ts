import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  Clock,
  Headphones,
  Lightbulb,
  ShieldAlert,
  TrendingDown,
  Users,
} from 'lucide-react';

export interface QuickPromptItem {
  icon: LucideIcon;
  label: string;
  query: string;
}

export function getQuickPrompts(
  lang: string,
  page: string,
  leadId?: number
): QuickPromptItem[] {
  const isUz = lang === 'uz';

  if (page === 'managers' || page === 'manager_detail') {
    return [
      {
        icon: Users,
        label: isUz ? 'Menejerlar reytingi' : 'Рейтинг менеджеров',
        query: isUz
          ? 'Menejerlar samaradorligi, tushumi va CRM intizomini solishtirib ber.'
          : 'Сравни эффективность, выручку и CRM-дисциплину менеджеров за текущий период.',
      },
      {
        icon: AlertTriangle,
        label: isUz ? 'Vazifasiz bitimlar' : 'Сделки без задач',
        query: isUz
          ? 'Qaysi menejerlarda vazifasiz yoki muddati o‘tgan bitimlar ko‘p?'
          : 'У кого из менеджеров больше всего сделок без задач и с просрочками?',
      },
      {
        icon: Lightbulb,
        label: isUz ? 'ROP uchun tavsiyalar' : 'Советы РОПу',
        query: isUz
          ? 'Jamoa bo‘yicha 3-4 ta aniq boshqaruv tavsiyasini ber.'
          : 'Дай 3-4 конкретные управленческие рекомендации для РОПа по команде.',
      },
    ];
  }

  if (page === 'quality_control') {
    return [
      {
        icon: Headphones,
        label: isUz ? 'Asosiy xatolar' : 'Главные ошибки в звонках',
        query: isUz
          ? 'Qo‘ng‘iroqlar sifat nazorati bo‘yicha eng ko‘p uchrayotgan xatolarni tahlil qil.'
          : 'Проанализируй статистику контроля качества и главные нарушения скриптов.',
      },
      {
        icon: TrendingDown,
        label: isUz ? 'Past balli qo‘ng‘iroqlar' : 'Звонки с низким баллом',
        query: isUz
          ? 'Oxirgi past baholangan qo‘ng‘iroqlarni ko‘rib chiq va muammolarni ayt.'
          : 'Разбери последние звонки с низким баллом и назови ключевые проблемы.',
      },
    ];
  }

  if (page === 'anomaly_deals') {
    return [
      {
        icon: ShieldAlert,
        label: isUz ? 'Soxta rad sabablari' : 'Спорные отказы',
        query: isUz
          ? 'Menejer aybi bilan boy berilgan anomal bitimlar va soxta sabablarni ko‘rsat.'
          : 'Покажи аномальные слитые сделки по вине менеджеров и расхождения в причинах отказа.',
      },
      {
        icon: Lightbulb,
        label: isUz ? 'Qutqarish rejasi' : 'План спасения',
        query: isUz
          ? 'Qaysi yo‘qotilgan bitimlarni qayta tiklash mumkin va qanday?'
          : 'Какие из потерянных сделок стоит попытаться реанимировать и как?',
      },
    ];
  }

  if (page === 'lead_detail' && leadId) {
    return [
      {
        icon: Clock,
        label: isUz ? 'Bitim tahlili' : 'Разбор сделки',
        query: isUz
          ? `Joriy #${leadId} bitim tarixi, bosqichlari va keyingi qadamlarni tahlil qil.`
          : `Разбери текущую сделку #${leadId}: историю этапов, задержки, задачи и риски.`,
      },
    ];
  }

  return [
    {
      icon: Clock,
      label: isUz ? 'Tor joylar va bosqichlar' : 'Узкие места на этапах',
      query: isUz
        ? 'Voronka bosqichlari vaqtini tahlil qil va eng katta tor joylar qayerdaligini ko‘rsat.'
        : 'Проанализируй время на этапах воронок и покажи, где самые сильные узкие места.',
    },
    {
      icon: AlertTriangle,
      label: isUz ? 'Byudjet yo‘qotishlari' : 'Утечки и риски',
      query: isUz
        ? 'Qayerda eng ko‘p pul yo‘qotyapmiz va qaysi bitimlar xavf ostida?'
        : 'Где мы теряем больше всего выручки и какие открытые сделки сейчас в зоне риска?',
    },
    {
      icon: Users,
      label: isUz ? 'Menejerlar samaradorligi' : 'Эффективность команды',
      query: isUz
        ? 'Menejerlar ishi, konversiyasi va CRM intizomini qisqacha bahola.'
        : 'Оцени работу менеджеров, конверсию и соблюдение CRM-дисциплины.',
    },
  ];
}
