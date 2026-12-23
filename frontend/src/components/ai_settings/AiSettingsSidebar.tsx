import {
  AlertTriangle,
  Captions,
  Cpu,
  Headphones,
  MessageSquare,
  Network,
  Pin,
  Send,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import type { translations } from '@/i18n/translations';
import type { ModuleTabId, VisibilityLevel } from './types';

type TKey = keyof typeof translations.ru;

export interface ModuleTabStatus {
  enabled: boolean;
  visibility?: VisibilityLevel;
}

interface AiSettingsSidebarProps {
  activeTab: ModuleTabId;
  onSelectTab: (tab: ModuleTabId) => void;
  statuses: Record<ModuleTabId, ModuleTabStatus>;
}

interface TabItemDef {
  id: ModuleTabId;
  labelKey: TKey;
  Icon: LucideIcon;
}

const GROUPS: Array<{ titleKey: TKey; items: TabItemDef[] }> = [
  {
    titleKey: 'settings_group_core',
    items: [{ id: 'general', labelKey: 'ai_tab_general', Icon: Sparkles }],
  },
  {
    titleKey: 'settings_group_ai',
    items: [
      { id: 'chat', labelKey: 'ai_tab_chat', Icon: MessageSquare },
      { id: 'transcription', labelKey: 'ai_tab_transcription', Icon: Captions },
      { id: 'qc', labelKey: 'ai_tab_qc', Icon: Headphones },
      { id: 'anomalies', labelKey: 'ai_tab_anomalies', Icon: AlertTriangle },
      { id: 'call_pins', labelKey: 'ai_tab_call_pins', Icon: Pin },
    ],
  },
  {
    titleKey: 'settings_group_platform',
    items: [
      { id: 'predictions', labelKey: 'ai_tab_predictions', Icon: Cpu },
      { id: 'crm_nodes', labelKey: 'ai_tab_crm_nodes', Icon: Network },
      { id: 'telegram_bots', labelKey: 'ai_tab_telegram_bots', Icon: Send },
    ],
  },
];

export default function AiSettingsSidebar({
  activeTab,
  onSelectTab,
  statuses,
}: AiSettingsSidebarProps) {
  const { t } = useLanguage();
  const flatItems = GROUPS.flatMap((g) => g.items);

  return (
    <>
      {/* Mobile horizontal pill bar */}
      <nav
        aria-label="Modules navigation"
        className="md:hidden shrink-0 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3 py-2 flex items-center gap-1.5 overflow-x-auto"
      >
        {flatItems.map(({ id, labelKey, Icon }) => {
          const isActive = activeTab === id;
          const st = statuses[id];
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-medium'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              <Icon size={14} />
              <span>{t(labelKey)}</span>
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  st?.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              />
            </button>
          );
        })}
      </nav>

      {/* Desktop grouped vertical sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-60 lg:w-64 shrink-0 border-r border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-3 space-y-5 overflow-y-auto">
        {GROUPS.map((group) => (
          <div key={group.titleKey} className="space-y-1">
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t(group.titleKey)}
            </div>
            {group.items.map(({ id, labelKey, Icon }) => {
              const isActive = activeTab === id;
              const st = statuses[id];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] transition-colors cursor-pointer text-left ${
                    isActive
                      ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-medium'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      size={15}
                      className={
                        isActive
                          ? 'text-indigo-600 dark:text-indigo-400 shrink-0'
                          : 'text-slate-400 dark:text-slate-500 shrink-0'
                      }
                    />
                    <span className="truncate">{t(labelKey)}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {st?.visibility !== undefined && (
                      <span
                        className="text-[10px] font-medium tabular-nums text-slate-400 dark:text-slate-500"
                        title={`Visibility: ${st.visibility}/3`}
                      >
                        {st.visibility}
                      </span>
                    )}
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        st?.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </aside>
    </>
  );
}
