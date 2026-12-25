import type { ReactNode } from 'react';
import type { DatePreset } from '../../types/filters';

export type SemanticTreeSource =
  | 'qc_bottleneck'
  | 'call_pins_objections'
  | 'call_pins_request';

export type SemanticTreePeriodDays = 7 | 30 | 90;

export interface SemanticTreeFilterParams {
  periodDays?: SemanticTreePeriodDays;
  dateFrom?: string;
  dateTo?: string;
  pipelineId?: number;
  managers?: number[];
  dealStatus?: string;
  tags?: number[];
  lang?: string;
}

export interface SemanticTreeExample {
  itemId: number;
  callId: number | null;
  leadId: number | null;
  managerName?: string | null;
  callDate?: string | null;
  text: string;
  score?: number | null;
}

export interface SemanticTreeSubcategory {
  key: string;
  title: string;
  count: number;
  percent: number;
  deltaPercent: number | null;
  examples: SemanticTreeExample[];
}

export interface SemanticTreeCategory {
  key: string;
  title: string;
  count: number;
  percent: number;
  deltaPercent: number | null;
  subcategories: SemanticTreeSubcategory[];
}

export interface SemanticTreeSnapshot {
  id: number;
  accountId: number;
  sourceType: SemanticTreeSource;
  periodDays: number;
  periodFrom: string;
  periodTo: string;
  sampleCount: number;
  lowSampleWarning: boolean;
  createdAt: string;
  categories: SemanticTreeCategory[];
}

export interface SemanticTreeResponse {
  snapshot: SemanticTreeSnapshot | null;
  /** Backend readiness flags (never exposed as provider names in client UI). */
  hasOpenaiKey?: boolean;
  hasGeminiKey?: boolean;
  currentSampleCount: number;
  treeEnabled?: boolean;
  unclassifiedCount?: number;
  totalClassifiedCount?: number;
  lastRunAt?: string | null;
  newlyClassified?: number;
  partialError?: string | null;
  treeLanguage?: 'ru' | 'uz';
}

export interface SemanticTreePanelProps {
  title: string;
  subtitle?: string;
  rootTitle?: string;
  unitLabel?: string;
  dateRangeLabel?: string;
  data?: SemanticTreeResponse | null;
  isLoading: boolean;
  isError?: boolean;
  isBuilding?: boolean;
  buildError?: string | null;
  onBuild?: () => void;
  onExampleClick?: (example: SemanticTreeExample) => void;
  headerSlot?: ReactNode;
}

export interface CategoryColorTheme {
  accentBar: string;
  softBg: string;
  borderHover: string;
  barFill: string;
  stroke: string;
  badgeText: string;
  portActive: string;
}

const OTHER_NAMES = new Set(['прочее', 'другое', 'boshqa', 'other', 'misc']);

export const OTHER_COLOR: CategoryColorTheme = {
  accentBar: 'bg-slate-400 dark:bg-slate-500',
  softBg: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  borderHover: 'hover:border-slate-400 dark:hover:border-slate-500',
  barFill: 'bg-slate-400 dark:bg-slate-500',
  stroke: '#94a3b8',
  badgeText: 'text-slate-600 dark:text-slate-300',
  portActive: 'bg-slate-500 text-white border-slate-500',
};

export const CATEGORY_PALETTE: CategoryColorTheme[] = [
  {
    accentBar: 'bg-indigo-500',
    softBg: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
    borderHover: 'hover:border-indigo-400 dark:hover:border-indigo-500',
    barFill: 'bg-indigo-500',
    stroke: '#6366f1',
    badgeText: 'text-indigo-600 dark:text-indigo-400',
    portActive: 'bg-indigo-600 text-white border-indigo-600',
  },
  {
    accentBar: 'bg-violet-500',
    softBg: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
    borderHover: 'hover:border-violet-400 dark:hover:border-violet-500',
    barFill: 'bg-violet-500',
    stroke: '#8b5cf6',
    badgeText: 'text-violet-600 dark:text-violet-400',
    portActive: 'bg-violet-600 text-white border-violet-600',
  },
  {
    accentBar: 'bg-sky-500',
    softBg: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
    borderHover: 'hover:border-sky-400 dark:hover:border-sky-500',
    barFill: 'bg-sky-500',
    stroke: '#0ea5e9',
    badgeText: 'text-sky-600 dark:text-sky-400',
    portActive: 'bg-sky-600 text-white border-sky-600',
  },
  {
    accentBar: 'bg-amber-500',
    softBg: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    borderHover: 'hover:border-amber-400 dark:hover:border-amber-500',
    barFill: 'bg-amber-500',
    stroke: '#f59e0b',
    badgeText: 'text-amber-600 dark:text-amber-400',
    portActive: 'bg-amber-500 text-white border-amber-500',
  },
  {
    accentBar: 'bg-rose-500',
    softBg: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    borderHover: 'hover:border-rose-400 dark:hover:border-rose-500',
    barFill: 'bg-rose-500',
    stroke: '#f43f5e',
    badgeText: 'text-rose-600 dark:text-rose-400',
    portActive: 'bg-rose-500 text-white border-rose-500',
  },
  {
    accentBar: 'bg-emerald-500',
    softBg: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    borderHover: 'hover:border-emerald-400 dark:hover:border-emerald-500',
    barFill: 'bg-emerald-500',
    stroke: '#10b981',
    badgeText: 'text-emerald-600 dark:text-emerald-400',
    portActive: 'bg-emerald-600 text-white border-emerald-600',
  },
];

export function pickCategoryColor(title: string, index: number): CategoryColorTheme {
  const norm = title.trim().toLowerCase();
  if (OTHER_NAMES.has(norm) || norm.startsWith('проч') || norm.startsWith('boshqa')) {
    return OTHER_COLOR;
  }
  return CATEGORY_PALETTE[index % CATEGORY_PALETTE.length];
}

export function formatPercent(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatDateTime(iso: string | null | undefined, isUz: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(isUz ? 'uz-UZ' : 'ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string | null | undefined, isUz: boolean): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(isUz ? 'uz-UZ' : 'ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatDateRangeLabel(
  dateFrom: string | undefined,
  dateTo: string | undefined,
  isUz: boolean
): string | undefined {
  if (dateFrom && dateTo) {
    return `${formatShortDate(dateFrom, isUz)} — ${formatShortDate(dateTo, isUz)}`;
  }
  if (dateFrom) {
    return isUz ? `${formatShortDate(dateFrom, isUz)} dan` : `с ${formatShortDate(dateFrom, isUz)}`;
  }
  if (dateTo) {
    return isUz ? `${formatShortDate(dateTo, isUz)} gacha` : `до ${formatShortDate(dateTo, isUz)}`;
  }
  return undefined;
}

/**
 * Snap FilterBar date selection to backend-supported period bucket (7 | 30 | 90).
 */
export function derivePeriodDays(
  dateFrom: string | undefined,
  dateTo: string | undefined,
  preset: DatePreset | undefined
): SemanticTreePeriodDays {
  if (preset === 'today' || preset === 'yesterday' || preset === '7days') {
    return 7;
  }
  if (preset === '30days' || preset === 'thismonth') {
    return 30;
  }
  if (dateFrom && dateTo) {
    const fromMs = Date.parse(dateFrom);
    const toMs = Date.parse(dateTo);
    if (!Number.isNaN(fromMs) && !Number.isNaN(toMs) && toMs >= fromMs) {
      const diffDays = Math.ceil((toMs - fromMs) / (1000 * 60 * 60 * 24)) + 1;
      if (diffDays <= 10) return 7;
      if (diffDays <= 45) return 30;
      return 90;
    }
  }
  return 30;
}
