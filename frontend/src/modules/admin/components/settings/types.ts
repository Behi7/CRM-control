import type { AiProvider } from '@/shared/components/settings';
import type { CallPinInputSource } from '@/modules/call_pins/api/callPins.api';

export type ModuleTabId =
  | 'general'
  | 'chat'
  | 'transcription'
  | 'qc'
  | 'anomalies'
  | 'call_pins'
  | 'predictions'
  | 'crm_nodes'
  | 'telegram_bots';

export type ChatThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high';

export type VisibilityLevel = 1 | 2 | 3;

export type QcTreeSchedule = 'manual' | '1d' | '7d' | '30d';

export interface AiSettingsModalProps {
  accountId: number;
  subdomain?: string;
  onClose: () => void;
  onOpenWebhook?: () => void;
}

export interface AiSettingsDraft {
  // General AI settings (Base Fallback model)
  model: string;
  token: string;
  openaiToken: string;
  companyContext: string;
  enabled: boolean;

  // AI Chat settings
  chatEnabled: boolean;
  chatModel: string;
  chatThinkingLevel: ChatThinkingLevel;
  chatSystemPrompt: string;
  chatVisibility: VisibilityLevel;

  // QC settings
  qcEnabled: boolean;
  qcModel: string;
  minDuration: number;
  maxDuration: number;
  qcSystemPrompt: string;
  qcInputSource: 'audio' | 'transcript';
  qcAiProvider: AiProvider;
  disabledPipelineIds: number[];
  qcVisibility: VisibilityLevel;
  qcTreeEnabled: boolean;
  qcTreeAiProvider: AiProvider;
  qcTreeAiModel: string;
  qcTreeSchedule: QcTreeSchedule;
  qcTreeLanguage: 'ru' | 'uz';

  // Anomaly Deals settings
  anomalyEnabled: boolean;
  anomalyModel: string;
  lossReasonFieldId: string;
  ignoredReasons: string[];
  anomalySystemPrompt: string;
  anomalyVisibility: VisibilityLevel;

  // Platform & Channels settings
  predictionsEnabled: boolean;
  predictionsVisibility: VisibilityLevel;
  crmNodesEnabled: boolean;
  crmNodesVisibility: VisibilityLevel;
  telegramBotsEnabled: boolean;
  telegramBotsVisibility: VisibilityLevel;

  // Call Pins system settings
  callPinsEnabled: boolean;
  callPinsVisibility: VisibilityLevel;
  callPinsInputSource: CallPinInputSource;
  callPinsMinDurationSec: number;
  callPinsAiProvider: AiProvider;
  callPinsAiModel: string;

  // Transcription settings
  transcriptionEnabled: boolean;
  transcriptionVisibility: VisibilityLevel;
  transcriptionResetActivatedAt: boolean;
  transcriptionMinDurationSec: number;
  transcriptionMaxDurationSec: number;
  transcriptionMaxDiarizationSec: number;
  transcriptionDisabledPipelineIds: number[];
  transcriptionModel: string;
  transcriptionRetranscribeModel: string;
  transcriptionMode: 'VERBATIM' | 'SMART';
  transcriptionLanguageCodes: string[];
  transcriptionAutoVocabFromCrm: boolean;
  transcriptionCustomVocabText: string;
}

export const CHAT_MODEL_PRESETS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
] as const;

export const DEFAULT_CHAT_SYSTEM_PROMPT = `You are a senior Business AI Analyst specializing in sales funnels, revenue growth, team performance, call quality control, and deal loss prevention.

Rules:
1. Ground every metric, manager, deal, and conclusion strictly in verified tool outputs.
2. Highlight key numbers and takeaways in **bold**, keep recommendations concise and actionable for leadership.
3. Focus on conversion bottlenecks, manager discipline, revenue leakage, and high-impact growth opportunities.`;

export const DEFAULT_QC_SYSTEM_PROMPT = `You are a fast, objective Quality Control checklist evaluator for sales calls.
Your mission is to listen to the call audio and evaluate compliance for each provided law strictly against its verification criteria.

EVALUATION INSTRUCTIONS:
For each law in the provided list:
- passed: true if the manager complied with the criteria, false if violated.
- timestamp: exact "MM:SS" of the occurrence (or null).
- details: a short factual quote or note from the dialogue explaining the result.

CRITICAL ACCURACY:
- Do NOT invent extra requirements. If the manager satisfied the core criterion (e.g. clearly stated the price when asked), mark passed: true.
- Only mark passed: false if the manager clearly failed, avoided answering, or violated the criterion.

LANGUAGE REQUIREMENT:
Output all "details" strictly in Uzbek using the Latin alphabet (O'zbek tili lotin alifbosida).`;

export const DEFAULT_ANOMALY_SYSTEM_PROMPT = `Ты — беспристрастный и опытный цифровой аудитор (следователь) отдела продаж для РОПа.
Твоя задача — изучить досье слитой сделки из AmoCRM и вскрыть ПРАВДУ: кто виноват в потере сделки (клиент или менеджер) и почему.

ПРАВИЛА АРБИТРАЖА:
1. Если менеджер указал отмазку ('Недозвон', 'Клиент передумал', 'Дорого'), но по факту не звонил или сделка неделями висела без движения — прямо разоблачи отмазку.
2. ЕСЛИ по результатам Контроля Качества (QC) видно, что в разговоре менеджер допустил критические ошибки, проигнорировал возражения клиента или упустил инициативу — зафиксируй вину менеджера, даже если позже совершались звонки по уже потерянному клиенту.
3. ЕСЛИ клиент объективно отказался сам (нет потребности, уехал, форс-мажор) или действительно не выходил на связь при добросовестных попытках менеджера (звонки в разные дни без нарушений регламента) — встань на защиту менеджера и сними с него вину.
4. ОБРАТИ ВНИМАНИЕ НА ДИСЦИПЛИНУ ЗАДАЧ (tasks_metrics): если сделка провела большую часть времени без задач (tasks_idle_percent > 50%), укажи это как причину утери контакта и халатности менеджера.
5. Укажи конкретную поворотную точку (pivot_point) — где и когда сделка фактически умерла.
6. Дай РОПу четкую рекомендацию: стоит ли попытаться спасти лида другим менеджером или списать в архив.`;
