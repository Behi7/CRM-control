import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Loader2,
  Network,
  Pin,
  Save,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { adminApi, analyticsApi } from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import ModalPortal from '../shared/components/ModalPortal';
import TopicsSection from '../modules/telegram_bots/components/TopicsSection';
import CallPinsSettingsSection, {
  createCallPinFieldUid,
  remapCallPinFieldLabels,
  resolveCallPinTargetLang,
  type CallPinEditableField,
} from '../modules/call_pins/components/CallPinsSettingsSection';
import {
  callPinsApi,
  type CallPinInputSource,
  type CallPinLeadFieldsConfig,
  type CallPinOutputLanguage,
} from '../modules/call_pins/api/callPins.api';

const DEFAULT_CALL_PINS_LEAD_FIELDS_CONFIG: CallPinLeadFieldsConfig = {
  enabled: false,
  autoApply: true,
  onlyMeaningful: true,
  disabledPipelineIds: [],
  rules: [],
};
import type { AiProvider } from './ai_settings/AiProviderToggle';
import AiSettingsSidebar from './ai_settings/AiSettingsSidebar';
import AnomaliesSettingsTab from './ai_settings/AnomaliesSettingsTab';
import ChatAiTab from './ai_settings/ChatAiTab';
import GeneralAiTab from './ai_settings/GeneralAiTab';
import ModuleStatusCard from './ai_settings/ModuleStatusCard';
import QcSettingsTab from './ai_settings/QcSettingsTab';
import {
  normalizeQcTreeSchedule,
  type QcTreeSchedule,
} from './ai_settings/QcTreeSettingsSubTab';
import TranscriptionSettingsTab, { parseCustomVocabulary } from './ai_settings/TranscriptionSettingsTab';
import type {
  AiSettingsModalProps,
  ChatThinkingLevel,
  ModuleTabId,
  VisibilityLevel,
} from './ai_settings/types';

export default function AiSettingsModal({
  accountId,
  subdomain = 'amoCRM',
  onClose,
}: AiSettingsModalProps) {
  const qc = useQueryClient();
  const { t, lang } = useLanguage();
  const isUz = lang === 'uz';

  const [activeTab, setActiveTab] = useState<ModuleTabId>('general');

  // General AI settings (Base Fallback model)
  const [model, setModel] = useState('gemini-2.5-flash');
  const [token, setToken] = useState('');
  const [openaiToken, setOpenaiToken] = useState('');
  const [hasOpenaiToken, setHasOpenaiToken] = useState(false);
  const [companyContext, setCompanyContext] = useState('');
  const [enabled, setEnabled] = useState(false);

  // AI Chat settings
  const [chatEnabled, setChatEnabled] = useState(false);
  const [chatModel, setChatModel] = useState('');
  const [chatThinkingLevel, setChatThinkingLevel] = useState<ChatThinkingLevel>('low');
  const [chatSystemPrompt, setChatSystemPrompt] = useState('');

  // QC settings
  const [qcSubTab, setQcSubTab] = useState<'settings' | 'rules' | 'tree'>('settings');
  const [qcEnabled, setQcEnabled] = useState(false);
  const [qcModel, setQcModel] = useState('');
  const [minDuration, setMinDuration] = useState(20);
  const [maxDuration, setMaxDuration] = useState(600);
  const [qcSystemPrompt, setQcSystemPrompt] = useState('');
  const [qcInputSource, setQcInputSource] = useState<'audio' | 'transcript'>('audio');
  const [qcAiProvider, setQcAiProvider] = useState<AiProvider>('gemini');
  const [disabledPipelineIds, setDisabledPipelineIds] = useState<number[]>([]);
  const [qcTreeEnabled, setQcTreeEnabled] = useState(false);
  const [qcTreeAiProvider, setQcTreeAiProvider] = useState<AiProvider>('gemini');
  const [qcTreeAiModel, setQcTreeAiModel] = useState('');
  const [qcTreeSchedule, setQcTreeSchedule] = useState<QcTreeSchedule>('7d');
  const [qcTreeLanguage, setQcTreeLanguage] = useState<'ru' | 'uz'>('ru');

  // Anomaly Deals settings
  const [anomalyEnabled, setAnomalyEnabled] = useState(false);
  const [anomalyModel, setAnomalyModel] = useState('');
  const [lossReasonFieldId, setLossReasonFieldId] = useState('');
  const [ignoredReasons, setIgnoredReasons] = useState<string[]>([]);
  const [anomalySystemPrompt, setAnomalySystemPrompt] = useState('');

  // Platform & Channels settings
  const [predictionsEnabled, setPredictionsEnabled] = useState(false);
  const [crmNodesEnabled, setCrmNodesEnabled] = useState(false);
  const [telegramBotsEnabled, setTelegramBotsEnabled] = useState(false);

  // Call Pins settings
  const [callPinsEnabled, setCallPinsEnabled] = useState(false);
  const [callPinsAutoPostToCrm, setCallPinsAutoPostToCrm] = useState(true);
  const [callPinsOutputLanguage, setCallPinsOutputLanguage] = useState<CallPinOutputLanguage>('auto');
  const [callPinsInputSource, setCallPinsInputSource] = useState<CallPinInputSource>('audio');
  const [callPinsAiProvider, setCallPinsAiProvider] = useState<AiProvider>('gemini');
  const [callPinsMinDurationSec, setCallPinsMinDurationSec] = useState(30);
  const [callPinsAiModel, setCallPinsAiModel] = useState('');
  const [callPinsTemplateFields, setCallPinsTemplateFields] = useState<CallPinEditableField[]>([]);
  const [callPinsSystemPrompt, setCallPinsSystemPrompt] = useState('');
  const [callPinsLeadFieldsConfig, setCallPinsLeadFieldsConfig] = useState<CallPinLeadFieldsConfig>(
    DEFAULT_CALL_PINS_LEAD_FIELDS_CONFIG
  );
  const callPinsHydratedForAccountRef = useRef<number | null>(null);

  // 3-Level Visibility settings (1: Hidden, 2: Teaser, 3: Active)
  const [chatVisibility, setChatVisibility] = useState<VisibilityLevel>(1);
  const [qcVisibility, setQcVisibility] = useState<VisibilityLevel>(1);
  const [anomalyVisibility, setAnomalyVisibility] = useState<VisibilityLevel>(1);
  const [predictionsVisibility, setPredictionsVisibility] = useState<VisibilityLevel>(1);
  const [crmNodesVisibility, setCrmNodesVisibility] = useState<VisibilityLevel>(1);
  const [telegramBotsVisibility, setTelegramBotsVisibility] = useState<VisibilityLevel>(1);
  const [callPinsVisibility, setCallPinsVisibility] = useState<VisibilityLevel>(1);

  // Transcription settings
  const [transcriptionEnabled, setTranscriptionEnabled] = useState(false);
  const [transcriptionVisibility, setTranscriptionVisibility] = useState<VisibilityLevel>(1);
  const [transcriptionActivatedAt, setTranscriptionActivatedAt] = useState<string | null>(null);
  const [transcriptionResetActivatedAt, setTranscriptionResetActivatedAt] = useState(false);
  const [transcriptionMinDurationSec, setTranscriptionMinDurationSec] = useState(20);
  const [transcriptionMaxDurationSec, setTranscriptionMaxDurationSec] = useState(900);
  const [transcriptionMaxDiarizationSec, setTranscriptionMaxDiarizationSec] = useState(900);
  const [transcriptionDisabledPipelineIds, setTranscriptionDisabledPipelineIds] = useState<number[]>([]);
  const [transcriptionModel, setTranscriptionModel] = useState('gemini-transcribe-1');
  const [transcriptionRetranscribeModel, setTranscriptionRetranscribeModel] = useState('gemini-3.8-flash');
  const [transcriptionMode, setTranscriptionMode] = useState<'VERBATIM' | 'SMART'>('VERBATIM');
  const [transcriptionLanguageCodes, setTranscriptionLanguageCodes] = useState<string[]>(['ru-RU', 'uz-UZ']);
  const [transcriptionAutoVocabFromCrm, setTranscriptionAutoVocabFromCrm] = useState(true);
  const [transcriptionCustomVocabText, setTranscriptionCustomVocabText] = useState('');
  const [transcriptionAutoResetModules, setTranscriptionAutoResetModules] = useState<string[]>([]);

  // Status & connection test
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [openaiTestResult, setOpenaiTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isTestingOpenai, setIsTestingOpenai] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const settingsQuery = useQuery({
    queryKey: ['ai-settings', accountId],
    queryFn: () => adminApi.getAiSettings(accountId),
  });

  const pipelinesQuery = useQuery({
    queryKey: ['pipelines', accountId],
    queryFn: () => analyticsApi.pipelines(accountId),
    enabled: !!accountId,
  });

  const callPinsSettingsQuery = useQuery({
    queryKey: ['call-pins-settings', accountId],
    queryFn: () => callPinsApi.getSettings(accountId),
    enabled: !!accountId,
  });

  useEffect(() => {
    if (callPinsHydratedForAccountRef.current !== accountId) {
      callPinsHydratedForAccountRef.current = null;
    }
  }, [accountId]);

  useEffect(() => {
    const data = callPinsSettingsQuery.data;
    if (!data || data.accountId !== accountId) return;
    if (callPinsHydratedForAccountRef.current === accountId) return;

    setCallPinsAutoPostToCrm(data.autoPostToCrm);
    const loadedOutputLang = data.outputLanguage || 'auto';
    setCallPinsOutputLanguage(loadedOutputLang);
    setCallPinsInputSource(data.inputSource === 'transcript' ? 'transcript' : 'audio');
    setCallPinsMinDurationSec(data.minDurationSec || 30);
    setCallPinsAiModel(data.aiModel || '');
    const hydratedFields: CallPinEditableField[] = (data.templateFields || []).map((f) => ({
      _uid: createCallPinFieldUid(),
      key: f.key,
      label: f.label,
      instruction: f.instruction || '',
    }));
    setCallPinsTemplateFields(
      remapCallPinFieldLabels(
        hydratedFields,
        data.presets || [],
        resolveCallPinTargetLang(loadedOutputLang, lang)
      )
    );
    setCallPinsSystemPrompt(data.systemPrompt || '');
    const rawLeadFields = data.leadFieldsConfig;
    setCallPinsLeadFieldsConfig({
      enabled: Boolean(rawLeadFields?.enabled),
      autoApply: rawLeadFields?.autoApply ?? true,
      onlyMeaningful: rawLeadFields?.onlyMeaningful ?? true,
      disabledPipelineIds: Array.isArray(rawLeadFields?.disabledPipelineIds)
        ? rawLeadFields.disabledPipelineIds
        : [],
      rules: Array.isArray(rawLeadFields?.rules) ? rawLeadFields.rules : [],
    });
    callPinsHydratedForAccountRef.current = accountId;
  }, [callPinsSettingsQuery.data, accountId, lang]);

  useEffect(() => {
    const d = settingsQuery.data;
    if (!d) return;

    setModel(d.aiModel || 'gemini-2.5-flash');
    setOpenaiToken('');
    setHasOpenaiToken(Boolean(d.hasOpenaiToken));
    setCompanyContext(d.aiCompanyContext || '');
    setEnabled(d.aiEnabled ?? false);

    setChatEnabled(d.chatEnabled ?? false);
    setChatModel(d.chatAiModel || '');
    const lvl = (d.chatThinkingLevel || 'low').toLowerCase();
    setChatThinkingLevel(
      (['off', 'minimal', 'low', 'medium', 'high'].includes(lvl) ? lvl : 'low') as ChatThinkingLevel
    );
    setChatSystemPrompt(d.chatSystemPrompt || '');

    setQcEnabled(d.qcEnabled ?? false);
    setQcModel(d.qcAiModel || '');
    setMinDuration(d.qcMinDurationSec ?? 20);
    setMaxDuration(d.qcMaxDurationSec ?? 600);
    setQcSystemPrompt(d.qcSystemPrompt || '');
    const loadedQcInputSource = d.qcInputSource === 'transcript' ? 'transcript' : 'audio';
    setQcInputSource(loadedQcInputSource);
    setQcAiProvider(
      loadedQcInputSource === 'transcript' && d.qcAiProvider === 'openai' ? 'openai' : 'gemini'
    );
    setDisabledPipelineIds(d.qcDisabledPipelineIds || []);
    setQcTreeEnabled(d.qcTreeEnabled ?? false);
    setQcTreeAiProvider(d.qcTreeAiProvider === 'openai' ? 'openai' : 'gemini');
    setQcTreeAiModel(d.qcTreeAiModel || '');
    setQcTreeSchedule(normalizeQcTreeSchedule(d.qcTreeSchedule));
    setQcTreeLanguage(d.qcTreeLanguage === 'uz' ? 'uz' : 'ru');

    setAnomalyEnabled(d.anomalyEnabled ?? false);
    setAnomalyModel(d.anomalyAiModel || '');
    const savedFieldId = d.anomalyLossReasonFieldId || '';
    setLossReasonFieldId(savedFieldId);
    setIgnoredReasons(d.anomalyIgnoredReasons || []);
    let promptVal = d.anomalySystemPrompt || '';
    if (promptVal.includes('Верни ответ СТРОГО в формате JSON')) {
      promptVal = promptVal.split('Верни ответ СТРОГО в формате JSON')[0].trim();
    }
    setAnomalySystemPrompt(promptVal);

    if (!savedFieldId && d.customFields) {
      const candidate = d.customFields.find((cf: any) => {
        const n = (cf.name || '').toLowerCase();
        return n.includes('rad') || n.includes('sabab') || n.includes('отказ') || n.includes('причин');
      });
      if (candidate) setLossReasonFieldId(candidate.id);
    }

    setPredictionsEnabled(d.predictionsEnabled ?? false);
    setCrmNodesEnabled(d.crmNodesEnabled ?? false);
    setTelegramBotsEnabled(d.telegramBotsEnabled ?? false);
    setCallPinsEnabled(d.callPinsEnabled ?? false);
    if (d.callPinsInputSource === 'audio' || d.callPinsInputSource === 'transcript') {
      setCallPinsInputSource(d.callPinsInputSource);
      setCallPinsAiProvider(
        d.callPinsInputSource === 'transcript' && d.callPinsAiProvider === 'openai'
          ? 'openai'
          : 'gemini'
      );
    } else {
      setCallPinsAiProvider(d.callPinsAiProvider === 'openai' ? 'openai' : 'gemini');
    }

    setChatVisibility((d.chatVisibility as VisibilityLevel) || (d.chatEnabled ? 3 : 1));
    setQcVisibility((d.qcVisibility as VisibilityLevel) || (d.qcEnabled ? 3 : 1));
    setAnomalyVisibility((d.anomalyVisibility as VisibilityLevel) || (d.anomalyEnabled ? 3 : 1));
    setPredictionsVisibility((d.predictionsVisibility as VisibilityLevel) || (d.predictionsEnabled ? 3 : 1));
    setCrmNodesVisibility((d.crmNodesVisibility as VisibilityLevel) || (d.crmNodesEnabled ? 3 : 1));
    setTelegramBotsVisibility((d.telegramBotsVisibility as VisibilityLevel) || (d.telegramBotsEnabled ? 3 : 1));
    setCallPinsVisibility((d.callPinsVisibility as VisibilityLevel) || (d.callPinsEnabled ? 3 : 1));

    setTranscriptionEnabled(d.transcriptionEnabled ?? false);
    setTranscriptionVisibility((d.transcriptionVisibility as VisibilityLevel) || (d.transcriptionEnabled ? 3 : 1));
    setTranscriptionActivatedAt(d.transcriptionActivatedAt ?? null);
    setTranscriptionResetActivatedAt(false);
    setTranscriptionMinDurationSec(d.transcriptionMinDurationSec ?? 20);
    setTranscriptionMaxDurationSec(d.transcriptionMaxDurationSec ?? 900);
    setTranscriptionMaxDiarizationSec(d.transcriptionMaxDiarizationSec ?? 900);
    setTranscriptionDisabledPipelineIds(d.transcriptionDisabledPipelineIds || []);
    setTranscriptionModel(d.transcriptionModel || 'gemini-transcribe-1');
    setTranscriptionRetranscribeModel(d.transcriptionRetranscribeModel || 'gemini-3.8-flash');
    setTranscriptionMode(d.transcriptionMode === 'SMART' ? 'SMART' : 'VERBATIM');
    setTranscriptionLanguageCodes(
      Array.isArray(d.transcriptionLanguageCodes) && d.transcriptionLanguageCodes.length > 0
        ? d.transcriptionLanguageCodes
        : ['ru-RU', 'uz-UZ']
    );
    setTranscriptionAutoVocabFromCrm(d.transcriptionAutoVocabFromCrm ?? true);
    setTranscriptionCustomVocabText((d.transcriptionCustomVocabulary || []).join('\n'));
    setTranscriptionAutoResetModules([]);
  }, [settingsQuery.data]);

  const saveMut = useMutation({
    mutationFn: (data: any) => adminApi.patchAiSettings(accountId, data),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ['accounts'] });
      qc.invalidateQueries({ queryKey: ['sidebar-accounts'] });
      qc.invalidateQueries({ queryKey: ['ai-status'] });
      qc.invalidateQueries({ queryKey: ['ai-settings', accountId] });
      qc.invalidateQueries({ queryKey: ['managers-overview'] });
      qc.invalidateQueries({ queryKey: ['manager-detail'] });
      qc.invalidateQueries({ queryKey: ['manager-tab-list'] });
      qc.invalidateQueries({ queryKey: ['qc-stats'] });
      qc.invalidateQueries({ queryKey: ['qc-calls'] });
      qc.invalidateQueries({ queryKey: ['qc-settings', accountId] });
      qc.invalidateQueries({ queryKey: ['qc-semantic-tree', accountId] });
      qc.invalidateQueries({ queryKey: ['admin-qc-tree-status', accountId] });
      qc.invalidateQueries({ queryKey: ['anomaly-stats'] });
      qc.invalidateQueries({ queryKey: ['anomaly-deals-list'] });
      qc.invalidateQueries({ queryKey: ['call-pins-settings', accountId] });
      qc.invalidateQueries({ queryKey: ['call-pins-list', accountId] });
      qc.invalidateQueries({ queryKey: ['transcription-calls', accountId] });
      setOpenaiToken('');
      if (updated && typeof updated.hasOpenaiToken === 'boolean') {
        setHasOpenaiToken(updated.hasOpenaiToken);
      }
      setTranscriptionResetActivatedAt(false);
      setTranscriptionAutoResetModules([]);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    },
    onError: (e: any) => {
      setErr(e?.message || (isUz ? 'Saqlashda xatolik yuz berdi' : 'Ошибка сохранения'));
    },
  });

  const handleTest = async () => {
    if (!token && !settingsQuery.data?.hasToken) {
      setErr(isUz ? 'Aloqani tekshirish uchun tokenni kiriting' : 'Введите токен для проверки соединения');
      return;
    }
    setErr('');
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await adminApi.testAi({
        model: model || 'gemini-2.5-flash',
        token,
      });
      setTestResult(res);
    } catch (e: any) {
      setTestResult({
        ok: false,
        message: e?.message || (isUz ? 'Aloqa tekshirishda xatolik' : 'Ошибка тестирования связи'),
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleTestOpenaiConnection = async () => {
    if (!openaiToken.trim() && !hasOpenaiToken) {
      setErr(
        isUz
          ? 'Aloqani tekshirish uchun OpenAI API kalitini kiriting'
          : 'Введите OpenAI API Key для проверки соединения'
      );
      return;
    }
    setErr('');
    setIsTestingOpenai(true);
    setOpenaiTestResult(null);
    try {
      const res = await adminApi.testAi({
        provider: 'openai',
        token: openaiToken.trim() || undefined,
        accountId,
        model: 'gpt-6-luna',
      });
      setOpenaiTestResult(res);
    } catch (e: any) {
      setOpenaiTestResult({
        ok: false,
        message: e?.message || (isUz ? 'Aloqa tekshirishda xatolik' : 'Ошибка тестирования связи'),
      });
    } finally {
      setIsTestingOpenai(false);
    }
  };

  const handleQcInputSourceChange = (next: 'audio' | 'transcript') => {
    setQcInputSource(next);
    if (next === 'audio' && qcAiProvider === 'openai') {
      setQcAiProvider('gemini');
    }
  };

  const handleCallPinsInputSourceChange = (next: CallPinInputSource) => {
    setCallPinsInputSource(next);
    if (next === 'audio' && callPinsAiProvider === 'openai') {
      setCallPinsAiProvider('gemini');
    }
  };

  const handleToggleTranscription = () => {
    const nextEnabled = !transcriptionEnabled;
    setTranscriptionEnabled(nextEnabled);
    if (!nextEnabled) {
      const switched: string[] = [];
      if (qcInputSource === 'transcript') {
        setQcInputSource('audio');
        setQcAiProvider('gemini');
        switched.push(isUz ? 'Sifat nazorati' : 'Контроль качества');
      }
      if (callPinsInputSource === 'transcript') {
        setCallPinsInputSource('audio');
        setCallPinsAiProvider('gemini');
        switched.push(isUz ? "Qo'ng'iroq xulosalari" : 'Итоги звонков');
      }
      if (switched.length > 0) {
        setTranscriptionAutoResetModules(switched);
      }
    } else {
      setTranscriptionAutoResetModules([]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const payload: any = {
        aiEnabled: enabled,
        aiModel: model.trim() || 'gemini-2.5-flash',
        aiCompanyContext: companyContext.trim(),
        chatEnabled,
        chatVisibility,
        chatAiModel: chatModel.trim() || null,
        chatThinkingLevel,
        chatSystemPrompt: chatSystemPrompt.trim() || null,
        qcEnabled,
        qcVisibility,
        qcAiModel: qcModel.trim() || null,
        qcMinDurationSec: Number(minDuration) || 20,
        qcMaxDurationSec: Number(maxDuration) || 600,
        qcSystemPrompt: qcSystemPrompt.trim() || null,
        qcInputSource,
        qcAiProvider: qcInputSource === 'audio' ? 'gemini' : qcAiProvider,
        qcDisabledPipelineIds: disabledPipelineIds,
        qcTreeEnabled,
        qcTreeAiProvider,
        qcTreeAiModel: qcTreeAiModel.trim(),
        qcTreeSchedule,
        qcTreeLanguage,
        anomalyEnabled,
        anomalyVisibility,
        anomalyAiModel: anomalyModel.trim() || null,
        anomalyLossReasonFieldId: lossReasonFieldId || null,
        anomalyIgnoredReasons: ignoredReasons,
        anomalySystemPrompt: anomalySystemPrompt.trim() || null,
        predictionsEnabled,
        predictionsVisibility,
        crmNodesEnabled,
        crmNodesVisibility,
        telegramBotsEnabled,
        telegramBotsVisibility,
        callPinsEnabled,
        callPinsVisibility,
        callPinsAiProvider: callPinsInputSource === 'audio' ? 'gemini' : callPinsAiProvider,
        transcriptionEnabled,
        transcriptionVisibility,
        transcriptionMinDurationSec: Number(transcriptionMinDurationSec) || 20,
        transcriptionMaxDurationSec: Number(transcriptionMaxDurationSec) || 900,
        transcriptionMaxDiarizationSec: Number(transcriptionMaxDiarizationSec) || 900,
        transcriptionDisabledPipelineIds,
        transcriptionModel,
        transcriptionRetranscribeModel,
        transcriptionMode,
        transcriptionLanguageCodes,
        transcriptionAutoVocabFromCrm,
        transcriptionCustomVocabulary: parseCustomVocabulary(transcriptionCustomVocabText),
        ...(transcriptionResetActivatedAt ? { transcriptionResetActivatedAt: true } : {}),
      };
      if (callPinsHydratedForAccountRef.current === accountId) {
        const sanitizedMinDuration = Math.max(5, Number(callPinsMinDurationSec) || 30);
        const sanitizedEditableFields = callPinsTemplateFields
          .map((f) => ({
            ...f,
            key: f.key.trim().replace(/\s+/g, '_').toLowerCase(),
            label: f.label.trim(),
            instruction: (f.instruction || '').trim(),
          }))
          .filter((f) => f.key && f.label);

        payload.callPinsAutoPostToCrm = callPinsAutoPostToCrm;
        payload.callPinsOutputLanguage = callPinsOutputLanguage;
        payload.callPinsInputSource = callPinsInputSource;
        payload.callPinsMinDurationSec = sanitizedMinDuration;
        payload.callPinsAiModel = callPinsAiModel.trim();
        payload.callPinsTemplateFields = sanitizedEditableFields.map(({ _uid, ...rest }) => rest);
        payload.callPinsSystemPrompt = callPinsSystemPrompt.trim();
        const sanitizedLeadFieldsConfig: CallPinLeadFieldsConfig = {
          enabled: Boolean(callPinsLeadFieldsConfig.enabled),
          autoApply: Boolean(callPinsLeadFieldsConfig.autoApply),
          onlyMeaningful: Boolean(callPinsLeadFieldsConfig.onlyMeaningful),
          disabledPipelineIds: Array.isArray(callPinsLeadFieldsConfig.disabledPipelineIds)
            ? callPinsLeadFieldsConfig.disabledPipelineIds
            : [],
          rules: (callPinsLeadFieldsConfig.rules || []).map((rule) => {
            const ft = (rule.fieldType || '').toLowerCase();
            const canAppend = ft === 'text' || ft === 'textarea';
            return {
              ...rule,
              instruction: (rule.instruction || '').trim().slice(0, 400),
              policy: rule.policy === 'append' && !canAppend ? 'fill_if_empty' : rule.policy,
              appendSeparator: rule.appendSeparator || '\n',
            };
          }),
        };
        payload.callPinsLeadFieldsConfig = sanitizedLeadFieldsConfig;

        setCallPinsMinDurationSec(sanitizedMinDuration);
        setCallPinsTemplateFields(sanitizedEditableFields);
        setCallPinsLeadFieldsConfig(sanitizedLeadFieldsConfig);
      } else if (settingsQuery.data?.callPinsInputSource !== undefined) {
        payload.callPinsInputSource = callPinsInputSource;
      }
      if (token.trim()) {
        payload.aiToken = token.trim();
      }
      payload.openaiToken = openaiToken.trim() || undefined;
      await saveMut.mutateAsync(payload);
    } catch {
      // handled by mutation onError
    }
  };

  const pipelines = pipelinesQuery.data?.items || [];
  const hasOpenaiKey = hasOpenaiToken || Boolean(openaiToken.trim());
  const qcTreeSettingsData = settingsQuery.data;
  const savedTreeSchedule: QcTreeSchedule = normalizeQcTreeSchedule(
    qcTreeSettingsData?.qcTreeSchedule
  );
  const savedTreeLanguage: 'ru' | 'uz' =
    qcTreeSettingsData?.qcTreeLanguage === 'uz' ? 'uz' : 'ru';
  const qcTreeIsDirty =
    Boolean(qcTreeSettingsData) &&
    (qcTreeEnabled !== (qcTreeSettingsData?.qcTreeEnabled ?? false) ||
      qcTreeAiProvider !== (qcTreeSettingsData?.qcTreeAiProvider === 'openai' ? 'openai' : 'gemini') ||
      qcTreeAiModel.trim() !== (qcTreeSettingsData?.qcTreeAiModel || '') ||
      qcTreeSchedule !== savedTreeSchedule ||
      qcTreeLanguage !== savedTreeLanguage);
  const showsImmediateSaveNote =
    (activeTab === 'qc' && qcSubTab === 'rules') || activeTab === 'telegram_bots';

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-hidden"
        onClick={onClose}
      >
        <div
          className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-5xl xl:max-w-6xl h-[92vh] max-h-[880px] flex flex-col border border-slate-200/80 dark:border-slate-800 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-6 py-4 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <SlidersHorizontal size={18} />
              </div>
              <div className="min-w-0">
                <h2 className="font-semibold text-base text-slate-900 dark:text-slate-50 leading-tight truncate">
                  {t('ai_settings_title', { subdomain })}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {t('ai_settings_subtitle')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              aria-label={t('cancel')}
            >
              <X size={18} />
            </button>
          </div>

          {settingsQuery.isLoading ? (
            <div className="flex-1 flex items-center justify-center gap-2 text-slate-500 dark:text-slate-400 text-sm">
              <Loader2 size={22} className="animate-spin text-indigo-600" />
              <span>{t('loading')}</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
                <AiSettingsSidebar
                  activeTab={activeTab}
                  onSelectTab={setActiveTab}
                  statuses={{
                    general: { enabled },
                    chat: { enabled: chatEnabled, visibility: chatVisibility },
                    transcription: { enabled: transcriptionEnabled, visibility: transcriptionVisibility },
                    qc: { enabled: qcEnabled, visibility: qcVisibility },
                    anomalies: { enabled: anomalyEnabled, visibility: anomalyVisibility },
                    call_pins: { enabled: callPinsEnabled, visibility: callPinsVisibility },
                    predictions: { enabled: predictionsEnabled, visibility: predictionsVisibility },
                    crm_nodes: { enabled: crmNodesEnabled, visibility: crmNodesVisibility },
                    telegram_bots: { enabled: telegramBotsEnabled, visibility: telegramBotsVisibility },
                  }}
                />

                <div className="flex-1 min-w-0 overflow-y-auto p-5 lg:p-6 bg-slate-50/40 dark:bg-slate-950/30 space-y-5">
                  {activeTab === 'general' && (
                    <GeneralAiTab
                      enabled={enabled}
                      onToggleEnabled={() => setEnabled(!enabled)}
                      model={model}
                      onModelChange={setModel}
                      token={token}
                      onTokenChange={setToken}
                      hasToken={Boolean(settingsQuery.data?.hasToken)}
                      companyContext={companyContext}
                      onCompanyContextChange={setCompanyContext}
                      isTesting={isTesting}
                      testResult={testResult}
                      onTestConnection={handleTest}
                      openaiToken={openaiToken}
                      onOpenaiTokenChange={setOpenaiToken}
                      hasOpenaiToken={hasOpenaiToken}
                      isTestingOpenai={isTestingOpenai}
                      openaiTestResult={openaiTestResult}
                      onTestOpenaiConnection={handleTestOpenaiConnection}
                    />
                  )}

                  {activeTab === 'chat' && (
                    <ChatAiTab
                      baseModel={model}
                      enabled={chatEnabled}
                      onToggleEnabled={() => setChatEnabled(!chatEnabled)}
                      visibility={chatVisibility}
                      onVisibilityChange={setChatVisibility}
                      model={chatModel}
                      onModelChange={setChatModel}
                      thinkingLevel={chatThinkingLevel}
                      onThinkingLevelChange={setChatThinkingLevel}
                      systemPrompt={chatSystemPrompt}
                      onSystemPromptChange={setChatSystemPrompt}
                    />
                  )}

                  {activeTab === 'transcription' && (
                    <TranscriptionSettingsTab
                      enabled={transcriptionEnabled}
                      onToggleEnabled={handleToggleTranscription}
                      visibility={transcriptionVisibility}
                      onVisibilityChange={setTranscriptionVisibility}
                      activatedAt={transcriptionActivatedAt}
                      resetActivatedAt={transcriptionResetActivatedAt}
                      onResetActivatedAtChange={setTranscriptionResetActivatedAt}
                      minDurationSec={transcriptionMinDurationSec}
                      onMinDurationSecChange={setTranscriptionMinDurationSec}
                      maxDurationSec={transcriptionMaxDurationSec}
                      onMaxDurationSecChange={setTranscriptionMaxDurationSec}
                      disabledPipelineIds={transcriptionDisabledPipelineIds}
                      onDisabledPipelineIdsChange={setTranscriptionDisabledPipelineIds}
                      pipelines={pipelines}
                      pipelinesLoading={pipelinesQuery.isLoading}
                      model={transcriptionModel}
                      onModelChange={setTranscriptionModel}
                      retranscribeModel={transcriptionRetranscribeModel}
                      onRetranscribeModelChange={setTranscriptionRetranscribeModel}
                      mode={transcriptionMode}
                      onModeChange={setTranscriptionMode}
                      languageCodes={transcriptionLanguageCodes}
                      onLanguageCodesChange={setTranscriptionLanguageCodes}
                      autoVocabFromCrm={transcriptionAutoVocabFromCrm}
                      onAutoVocabFromCrmChange={setTranscriptionAutoVocabFromCrm}
                      customVocabText={transcriptionCustomVocabText}
                      onCustomVocabTextChange={setTranscriptionCustomVocabText}
                    />
                  )}

                  {activeTab === 'qc' && (
                    <QcSettingsTab
                      accountId={accountId}
                      baseModel={model}
                      subTab={qcSubTab}
                      onSubTabChange={setQcSubTab}
                      enabled={qcEnabled}
                      onToggleEnabled={() => setQcEnabled(!qcEnabled)}
                      visibility={qcVisibility}
                      onVisibilityChange={setQcVisibility}
                      model={qcModel}
                      onModelChange={setQcModel}
                      aiProvider={qcAiProvider}
                      onAiProviderChange={setQcAiProvider}
                      hasOpenaiKey={hasOpenaiKey}
                      minDuration={minDuration}
                      onMinDurationChange={setMinDuration}
                      maxDuration={maxDuration}
                      onMaxDurationChange={setMaxDuration}
                      systemPrompt={qcSystemPrompt}
                      onSystemPromptChange={setQcSystemPrompt}
                      disabledPipelineIds={disabledPipelineIds}
                      onDisabledPipelineIdsChange={setDisabledPipelineIds}
                      inputSource={qcInputSource}
                      onInputSourceChange={handleQcInputSourceChange}
                      transcriptionEnabled={transcriptionEnabled}
                      pipelines={pipelines}
                      pipelinesLoading={pipelinesQuery.isLoading}
                      treeEnabled={qcTreeEnabled}
                      onTreeEnabledChange={setQcTreeEnabled}
                      treeAiProvider={qcTreeAiProvider}
                      onTreeAiProviderChange={setQcTreeAiProvider}
                      treeAiModel={qcTreeAiModel}
                      onTreeAiModelChange={setQcTreeAiModel}
                      treeSchedule={qcTreeSchedule}
                      onTreeScheduleChange={setQcTreeSchedule}
                      treeLanguage={qcTreeLanguage}
                      onTreeLanguageChange={setQcTreeLanguage}
                      treeLastRunAt={qcTreeSettingsData?.qcTreeLastRunAt}
                      treeIsDirty={qcTreeIsDirty}
                    />
                  )}

                  {activeTab === 'anomalies' && (
                    <AnomaliesSettingsTab
                      baseModel={model}
                      enabled={anomalyEnabled}
                      onToggleEnabled={() => setAnomalyEnabled(!anomalyEnabled)}
                      visibility={anomalyVisibility}
                      onVisibilityChange={setAnomalyVisibility}
                      model={anomalyModel}
                      onModelChange={setAnomalyModel}
                      lossReasonFieldId={lossReasonFieldId}
                      onLossReasonFieldIdChange={setLossReasonFieldId}
                      ignoredReasons={ignoredReasons}
                      onIgnoredReasonsChange={setIgnoredReasons}
                      systemPrompt={anomalySystemPrompt}
                      onSystemPromptChange={setAnomalySystemPrompt}
                      customFields={settingsQuery.data?.customFields || []}
                    />
                  )}

                  {activeTab === 'predictions' && (
                    <ModuleStatusCard
                      icon={<Cpu size={18} />}
                      title={t('ai_tab_predictions')}
                      description={t('ai_module_predictions_desc')}
                      enabled={predictionsEnabled}
                      onToggle={() => setPredictionsEnabled(!predictionsEnabled)}
                      visibilityLevel={predictionsVisibility}
                      onVisibilityChange={setPredictionsVisibility}
                      activeText={t('ai_status_active')}
                      disabledText={t('ai_status_disabled')}
                      disabledNotice={t('ai_module_disabled_hint')}
                    />
                  )}

                  {activeTab === 'crm_nodes' && (
                    <ModuleStatusCard
                      icon={<Network size={18} />}
                      title={t('ai_tab_crm_nodes')}
                      description={t('ai_module_crm_nodes_desc')}
                      enabled={crmNodesEnabled}
                      onToggle={() => setCrmNodesEnabled(!crmNodesEnabled)}
                      visibilityLevel={crmNodesVisibility}
                      onVisibilityChange={setCrmNodesVisibility}
                      activeText={t('ai_status_active')}
                      disabledText={t('ai_status_disabled')}
                      disabledNotice={t('ai_module_disabled_hint')}
                    />
                  )}

                  {activeTab === 'telegram_bots' && (
                    <div className="space-y-5">
                      <ModuleStatusCard
                        icon={<Send size={18} />}
                        title={t('ai_tab_telegram_bots')}
                        description={t('ai_module_telegram_bots_desc')}
                        enabled={telegramBotsEnabled}
                        onToggle={() => setTelegramBotsEnabled(!telegramBotsEnabled)}
                        visibilityLevel={telegramBotsVisibility}
                        onVisibilityChange={setTelegramBotsVisibility}
                        activeText={t('ai_status_active')}
                        disabledText={t('ai_status_disabled')}
                        disabledNotice={t('ai_module_disabled_hint')}
                      />
                      <div className="px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                        {isUz
                          ? 'Token va ruxsat etilgan foydalanuvchilar — admin yuqori panelidagi «Telegram-botlar» tugmasida. Mavzular shu yerda sozlanadi. Jadval, kartochkalar va jurnal — «Telegram-botlar» bo‘limida.'
                          : 'Токен и подтверждённые пользователи настраиваются кнопкой «Telegram-боты» в админке. Топики настраиваются здесь. Расписание, состав карточек и журнал — на странице модуля «Telegram-боты».'}
                      </div>
                      <TopicsSection accountId={accountId} />
                    </div>
                  )}

                  {activeTab === 'call_pins' && (
                    <div className="space-y-5">
                      <ModuleStatusCard
                        icon={<Pin size={18} />}
                        title={t('ai_tab_call_pins')}
                        description={t('ai_module_call_pins_desc')}
                        enabled={callPinsEnabled}
                        onToggle={() => setCallPinsEnabled(!callPinsEnabled)}
                        visibilityLevel={callPinsVisibility}
                        onVisibilityChange={setCallPinsVisibility}
                        activeText={t('ai_status_active')}
                        disabledText={t('ai_status_disabled')}
                        disabledNotice={t('ai_module_disabled_hint')}
                      />
                      <CallPinsSettingsSection
                        autoPostToCrm={callPinsAutoPostToCrm}
                        onAutoPostToCrmChange={setCallPinsAutoPostToCrm}
                        outputLanguage={callPinsOutputLanguage}
                        onOutputLanguageChange={setCallPinsOutputLanguage}
                        inputSource={callPinsInputSource}
                        onInputSourceChange={handleCallPinsInputSourceChange}
                        transcriptionEnabled={transcriptionEnabled}
                        minDurationSec={callPinsMinDurationSec}
                        onMinDurationSecChange={setCallPinsMinDurationSec}
                        aiModel={callPinsAiModel}
                        onAiModelChange={setCallPinsAiModel}
                        aiProvider={callPinsAiProvider}
                        onAiProviderChange={setCallPinsAiProvider}
                        hasOpenaiKey={hasOpenaiKey}
                        templateFields={callPinsTemplateFields}
                        onTemplateFieldsChange={setCallPinsTemplateFields}
                        systemPrompt={callPinsSystemPrompt}
                        onSystemPromptChange={setCallPinsSystemPrompt}
                        effectiveAiModel={callPinsSettingsQuery.data?.effectiveAiModel || model || 'gemini-2.5-flash'}
                        presets={callPinsSettingsQuery.data?.presets || []}
                        leadFieldsConfig={callPinsLeadFieldsConfig}
                        onLeadFieldsConfigChange={setCallPinsLeadFieldsConfig}
                        availableLeadFields={callPinsSettingsQuery.data?.availableLeadFields || []}
                        pipelines={pipelines}
                        isLoading={callPinsSettingsQuery.isLoading}
                        isError={callPinsSettingsQuery.isError}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Fixed Footer */}
              <div className="px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="min-w-0 flex-1 text-xs">
                  {err ? (
                    <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-medium">
                      <AlertCircle size={14} className="shrink-0" />
                      <span className="truncate">{err}</span>
                    </span>
                  ) : saveSuccess ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                      <CheckCircle2 size={14} className="shrink-0" />
                      <span>{t('ai_saved_success')}</span>
                    </span>
                  ) : transcriptionAutoResetModules.length > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
                      <AlertCircle size={14} className="shrink-0" />
                      <span>
                        {isUz
                          ? `Transkribatsiya o'chirilgani sababli «${transcriptionAutoResetModules.join(', ')}» manbai «audio» ga qaytarildi.`
                          : `Источник данных для «${transcriptionAutoResetModules.join(', ')}» автоматически переключён на «Прямое аудио» (транскрибация выключена).`}
                      </span>
                    </span>
                  ) : showsImmediateSaveNote ? (
                    <span className="text-slate-500 dark:text-slate-400">
                      {isUz
                        ? activeTab === 'telegram_bots'
                          ? "Mavzular o'zgarishi darhol saqlanadi; modul holati «Saqlash» tugmasi bilan qo'llanadi."
                          : "Qoidalar o'zgarishi darhol saqlanadi; modul holati «Saqlash» tugmasi bilan qo'llanadi."
                        : activeTab === 'telegram_bots'
                        ? 'Изменения топиков сохраняются сразу; переключатели модуля — кнопкой «Сохранить».'
                        : 'Изменения правил сохраняются сразу; переключатели модуля — кнопкой «Сохранить».'}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-9 px-4 text-[13px] font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={saveMut.isPending}
                    className="h-9 px-4 text-[13px] bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg shadow-xs transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {saveMut.isPending ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                    <span>{saveMut.isPending ? t('ai_saving') : t('ai_save_btn')}</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
