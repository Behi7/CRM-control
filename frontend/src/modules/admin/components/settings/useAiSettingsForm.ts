import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, analyticsApi } from '@/api/client';
import type { AiSettingsResponse, PatchAiSettingsDto } from '@/modules/admin/api/admin.api';
import { useLanguage } from '@/i18n/LanguageContext';
import type { CallPinInputSource } from '@/modules/call_pins/api/callPins.api';
import { normalizeQcTreeSchedule } from './QcTreeSettingsSubTab';
import { parseCustomVocabulary } from './TranscriptionSettingsTab';
import type { AiSettingsDraft, ChatThinkingLevel, VisibilityLevel } from './types';

function createEmptyDraft(): AiSettingsDraft {
  return {
    model: 'gemini-2.5-flash',
    token: '',
    openaiToken: '',
    companyContext: '',
    enabled: false,
    chatEnabled: false,
    chatModel: '',
    chatThinkingLevel: 'low',
    chatSystemPrompt: '',
    chatVisibility: 1,
    qcEnabled: false,
    qcModel: '',
    minDuration: 20,
    maxDuration: 600,
    qcSystemPrompt: '',
    qcInputSource: 'audio',
    qcAiProvider: 'gemini',
    disabledPipelineIds: [],
    qcVisibility: 1,
    qcTreeEnabled: false,
    qcTreeAiProvider: 'gemini',
    qcTreeAiModel: '',
    qcTreeSchedule: '7d',
    qcTreeLanguage: 'ru',
    anomalyEnabled: false,
    anomalyModel: '',
    lossReasonFieldId: '',
    ignoredReasons: [],
    anomalySystemPrompt: '',
    anomalyVisibility: 1,
    predictionsEnabled: false,
    predictionsVisibility: 1,
    crmNodesEnabled: false,
    crmNodesVisibility: 1,
    telegramBotsEnabled: false,
    telegramBotsVisibility: 1,
    callPinsEnabled: false,
    callPinsVisibility: 1,
    callPinsInputSource: 'audio',
    callPinsMinDurationSec: 30,
    callPinsAiProvider: 'gemini',
    callPinsAiModel: '',
    transcriptionEnabled: false,
    transcriptionVisibility: 1,
    transcriptionResetActivatedAt: false,
    transcriptionMinDurationSec: 20,
    transcriptionMaxDurationSec: 900,
    transcriptionMaxDiarizationSec: 900,
    transcriptionDisabledPipelineIds: [],
    transcriptionModel: 'gemini-transcribe-1',
    transcriptionRetranscribeModel: 'gemini-3.8-flash',
    transcriptionMode: 'VERBATIM',
    transcriptionLanguageCodes: ['ru-RU', 'uz-UZ'],
    transcriptionAutoVocabFromCrm: true,
    transcriptionCustomVocabText: '',
  };
}

function hydrateDraft(d: AiSettingsResponse): AiSettingsDraft {
  const lvl = (d.chatThinkingLevel || 'low').toLowerCase();
  const qcInputSource: 'audio' | 'transcript' =
    d.qcInputSource === 'transcript' ? 'transcript' : 'audio';
  const callPinsInputSource: CallPinInputSource =
    d.callPinsInputSource === 'transcript' ? 'transcript' : 'audio';

  let lossReasonFieldId = d.anomalyLossReasonFieldId || '';
  if (!lossReasonFieldId && d.customFields) {
    const candidate = d.customFields.find((cf) => {
      const n = (cf.name || '').toLowerCase();
      return n.includes('rad') || n.includes('sabab') || n.includes('отказ') || n.includes('причин');
    });
    if (candidate) lossReasonFieldId = candidate.id;
  }

  let anomalyPrompt = d.anomalySystemPrompt || '';
  if (anomalyPrompt.includes('Верни ответ СТРОГО в формате JSON')) {
    anomalyPrompt = anomalyPrompt.split('Верни ответ СТРОГО в формате JSON')[0].trim();
  }

  return {
    model: d.aiModel || 'gemini-2.5-flash',
    token: '',
    openaiToken: '',
    companyContext: d.aiCompanyContext || '',
    enabled: d.aiEnabled ?? false,
    chatEnabled: d.chatEnabled ?? false,
    chatModel: d.chatAiModel || '',
    chatThinkingLevel: (
      ['off', 'minimal', 'low', 'medium', 'high'].includes(lvl) ? lvl : 'low'
    ) as ChatThinkingLevel,
    chatSystemPrompt: d.chatSystemPrompt || '',
    chatVisibility: (d.chatVisibility as VisibilityLevel) || (d.chatEnabled ? 3 : 1),
    qcEnabled: d.qcEnabled ?? false,
    qcModel: d.qcAiModel || '',
    minDuration: d.qcMinDurationSec ?? 20,
    maxDuration: d.qcMaxDurationSec ?? 600,
    qcSystemPrompt: d.qcSystemPrompt || '',
    qcInputSource,
    qcAiProvider: qcInputSource === 'transcript' && d.qcAiProvider === 'openai' ? 'openai' : 'gemini',
    disabledPipelineIds: d.qcDisabledPipelineIds || [],
    qcVisibility: (d.qcVisibility as VisibilityLevel) || (d.qcEnabled ? 3 : 1),
    qcTreeEnabled: d.qcTreeEnabled ?? false,
    qcTreeAiProvider: d.qcTreeAiProvider === 'openai' ? 'openai' : 'gemini',
    qcTreeAiModel: d.qcTreeAiModel || '',
    qcTreeSchedule: normalizeQcTreeSchedule(d.qcTreeSchedule),
    qcTreeLanguage: d.qcTreeLanguage === 'uz' ? 'uz' : 'ru',
    anomalyEnabled: d.anomalyEnabled ?? false,
    anomalyModel: d.anomalyAiModel || '',
    lossReasonFieldId,
    ignoredReasons: d.anomalyIgnoredReasons || [],
    anomalySystemPrompt: anomalyPrompt,
    anomalyVisibility: (d.anomalyVisibility as VisibilityLevel) || (d.anomalyEnabled ? 3 : 1),
    predictionsEnabled: d.predictionsEnabled ?? false,
    predictionsVisibility: (d.predictionsVisibility as VisibilityLevel) || (d.predictionsEnabled ? 3 : 1),
    crmNodesEnabled: d.crmNodesEnabled ?? false,
    crmNodesVisibility: (d.crmNodesVisibility as VisibilityLevel) || (d.crmNodesEnabled ? 3 : 1),
    telegramBotsEnabled: d.telegramBotsEnabled ?? false,
    telegramBotsVisibility: (d.telegramBotsVisibility as VisibilityLevel) || (d.telegramBotsEnabled ? 3 : 1),
    callPinsEnabled: d.callPinsEnabled ?? false,
    callPinsVisibility: (d.callPinsVisibility as VisibilityLevel) || (d.callPinsEnabled ? 3 : 1),
    callPinsInputSource,
    callPinsMinDurationSec: d.callPinsMinDurationSec ?? 30,
    callPinsAiProvider:
      callPinsInputSource === 'transcript' && d.callPinsAiProvider === 'openai' ? 'openai' : 'gemini',
    callPinsAiModel: d.callPinsAiModel || '',
    transcriptionEnabled: d.transcriptionEnabled ?? false,
    transcriptionVisibility: (d.transcriptionVisibility as VisibilityLevel) || (d.transcriptionEnabled ? 3 : 1),
    transcriptionResetActivatedAt: false,
    transcriptionMinDurationSec: d.transcriptionMinDurationSec ?? 20,
    transcriptionMaxDurationSec: d.transcriptionMaxDurationSec ?? 900,
    transcriptionMaxDiarizationSec: d.transcriptionMaxDiarizationSec ?? 900,
    transcriptionDisabledPipelineIds: d.transcriptionDisabledPipelineIds || [],
    transcriptionModel: d.transcriptionModel || 'gemini-transcribe-1',
    transcriptionRetranscribeModel: d.transcriptionRetranscribeModel || 'gemini-3.8-flash',
    transcriptionMode: d.transcriptionMode === 'SMART' ? 'SMART' : 'VERBATIM',
    transcriptionLanguageCodes:
      Array.isArray(d.transcriptionLanguageCodes) && d.transcriptionLanguageCodes.length > 0
        ? d.transcriptionLanguageCodes
        : ['ru-RU', 'uz-UZ'],
    transcriptionAutoVocabFromCrm: d.transcriptionAutoVocabFromCrm ?? true,
    transcriptionCustomVocabText: (d.transcriptionCustomVocabulary || []).join('\n'),
  };
}

function serializeDraft(d: AiSettingsDraft): string {
  return JSON.stringify({
    ...d,
    model: d.model.trim(),
    companyContext: d.companyContext.trim(),
    chatModel: d.chatModel.trim(),
    chatSystemPrompt: d.chatSystemPrompt.trim(),
    qcModel: d.qcModel.trim(),
    qcSystemPrompt: d.qcSystemPrompt.trim(),
    qcTreeAiModel: d.qcTreeAiModel.trim(),
    anomalyModel: d.anomalyModel.trim(),
    anomalySystemPrompt: d.anomalySystemPrompt.trim(),
    callPinsAiModel: d.callPinsAiModel.trim(),
    transcriptionCustomVocabText: parseCustomVocabulary(d.transcriptionCustomVocabText).join('\n'),
  });
}

export function useAiSettingsForm(accountId: number) {
  const qc = useQueryClient();
  const { lang } = useLanguage();
  const isUz = lang === 'uz';

  const [draft, setDraft] = useState<AiSettingsDraft>(createEmptyDraft);
  const [hasOpenaiToken, setHasOpenaiToken] = useState(false);
  const [transcriptionAutoResetModules, setTranscriptionAutoResetModules] = useState<string[]>([]);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [openaiTestResult, setOpenaiTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isTestingOpenai, setIsTestingOpenai] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [err, setErr] = useState('');

  const hydratedAccountRef = useRef<number | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');

  const settingsQuery = useQuery({
    queryKey: ['ai-settings', accountId],
    queryFn: () => adminApi.getAiSettings(accountId),
    enabled: !!accountId,
  });

  const pipelinesQuery = useQuery({
    queryKey: ['pipelines', accountId],
    queryFn: () => analyticsApi.pipelines(accountId),
    enabled: !!accountId,
  });

  useEffect(() => {
    if (hydratedAccountRef.current !== accountId) {
      hydratedAccountRef.current = null;
      setSavedSnapshot('');
      setTestResult(null);
      setOpenaiTestResult(null);
      setErr('');
      setSaveSuccess(false);
      setTranscriptionAutoResetModules([]);
    }
  }, [accountId]);

  useEffect(() => {
    const d = settingsQuery.data;
    if (!d || d.accountId !== accountId) return;
    if (hydratedAccountRef.current === accountId) return;

    const next = hydrateDraft(d);
    setDraft(next);
    setHasOpenaiToken(Boolean(d.hasOpenaiToken));
    setSavedSnapshot(serializeDraft(next));
    hydratedAccountRef.current = accountId;
  }, [settingsQuery.data, accountId]);

  const patchDraft = useCallback((patch: Partial<AiSettingsDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleQcInputSourceChange = useCallback((next: 'audio' | 'transcript') => {
    setDraft((prev) => ({
      ...prev,
      qcInputSource: next,
      qcAiProvider: next === 'audio' && prev.qcAiProvider === 'openai' ? 'gemini' : prev.qcAiProvider,
    }));
  }, []);

  const handleCallPinsInputSourceChange = useCallback((next: CallPinInputSource) => {
    setDraft((prev) => ({
      ...prev,
      callPinsInputSource: next,
      callPinsAiProvider:
        next === 'audio' && prev.callPinsAiProvider === 'openai' ? 'gemini' : prev.callPinsAiProvider,
    }));
  }, []);

  const handleToggleTranscription = useCallback(() => {
    setDraft((prev) => {
      const nextEnabled = !prev.transcriptionEnabled;
      if (!nextEnabled) {
        const switched: string[] = [];
        const patch: Partial<AiSettingsDraft> = { transcriptionEnabled: false };
        if (prev.qcInputSource === 'transcript') {
          patch.qcInputSource = 'audio';
          patch.qcAiProvider = 'gemini';
          switched.push(isUz ? 'Sifat nazorati' : 'Контроль качества');
        }
        if (prev.callPinsInputSource === 'transcript') {
          patch.callPinsInputSource = 'audio';
          patch.callPinsAiProvider = 'gemini';
          switched.push(isUz ? "Qo'ng'iroq xulosalari" : 'Итоги звонков');
        }
        setTranscriptionAutoResetModules(switched);
        return { ...prev, ...patch };
      }
      setTranscriptionAutoResetModules([]);
      return { ...prev, transcriptionEnabled: true };
    });
  }, [isUz]);

  const saveMut = useMutation({
    mutationFn: (payload: PatchAiSettingsDto) => adminApi.patchAiSettings(accountId, payload),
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

      if (updated && typeof updated.hasOpenaiToken === 'boolean') {
        setHasOpenaiToken(updated.hasOpenaiToken);
      }
      setDraft((prev) => {
        const next: AiSettingsDraft = {
          ...prev,
          token: '',
          openaiToken: '',
          transcriptionResetActivatedAt: false,
        };
        setSavedSnapshot(serializeDraft(next));
        return next;
      });
      setTranscriptionAutoResetModules([]);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    },
    onError: (e: unknown) => {
      setErr(
        e instanceof Error
          ? e.message
          : isUz ? 'Saqlashda xatolik yuz berdi' : 'Ошибка сохранения'
      );
    },
  });

  const handleTest = useCallback(async () => {
    if (!draft.token && !settingsQuery.data?.hasToken) {
      setErr(isUz ? 'Aloqani tekshirish uchun tokenni kiriting' : 'Введите токен для проверки соединения');
      return;
    }
    setErr('');
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await adminApi.testAi({
        model: draft.model || 'gemini-2.5-flash',
        token: draft.token,
      });
      setTestResult(res);
    } catch (e: unknown) {
      setTestResult({
        ok: false,
        message:
          e instanceof Error
            ? e.message
            : isUz ? 'Aloqa tekshirishda xatolik' : 'Ошибка тестирования связи',
      });
    } finally {
      setIsTesting(false);
    }
  }, [draft.model, draft.token, isUz, settingsQuery.data?.hasToken]);

  const handleTestOpenaiConnection = useCallback(async () => {
    if (!draft.openaiToken.trim() && !hasOpenaiToken) {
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
        token: draft.openaiToken.trim() || undefined,
        accountId,
        model: 'gpt-6-luna',
      });
      setOpenaiTestResult(res);
    } catch (e: unknown) {
      setOpenaiTestResult({
        ok: false,
        message:
          e instanceof Error
            ? e.message
            : isUz ? 'Aloqa tekshirishda xatolik' : 'Ошибка тестирования связи',
      });
    } finally {
      setIsTestingOpenai(false);
    }
  }, [accountId, draft.openaiToken, hasOpenaiToken, isUz]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setErr('');
      const payload: PatchAiSettingsDto = {
        aiEnabled: draft.enabled,
        aiModel: draft.model.trim() || 'gemini-2.5-flash',
        aiCompanyContext: draft.companyContext.trim(),
        chatEnabled: draft.chatEnabled,
        chatVisibility: draft.chatVisibility,
        chatAiModel: draft.chatModel.trim() || null,
        chatThinkingLevel: draft.chatThinkingLevel,
        chatSystemPrompt: draft.chatSystemPrompt.trim() || null,
        qcEnabled: draft.qcEnabled,
        qcVisibility: draft.qcVisibility,
        qcAiModel: draft.qcModel.trim() || null,
        qcMinDurationSec: Number(draft.minDuration) || 20,
        qcMaxDurationSec: Number(draft.maxDuration) || 600,
        qcSystemPrompt: draft.qcSystemPrompt.trim() || null,
        qcInputSource: draft.qcInputSource,
        qcAiProvider: draft.qcInputSource === 'audio' ? 'gemini' : draft.qcAiProvider,
        qcDisabledPipelineIds: draft.disabledPipelineIds,
        qcTreeEnabled: draft.qcTreeEnabled,
        qcTreeAiProvider: draft.qcTreeAiProvider,
        qcTreeAiModel: draft.qcTreeAiModel.trim(),
        qcTreeSchedule: draft.qcTreeSchedule,
        qcTreeLanguage: draft.qcTreeLanguage,
        anomalyEnabled: draft.anomalyEnabled,
        anomalyVisibility: draft.anomalyVisibility,
        anomalyAiModel: draft.anomalyModel.trim() || null,
        anomalyLossReasonFieldId: draft.lossReasonFieldId || null,
        anomalyIgnoredReasons: draft.ignoredReasons,
        anomalySystemPrompt: draft.anomalySystemPrompt.trim() || null,
        predictionsEnabled: draft.predictionsEnabled,
        predictionsVisibility: draft.predictionsVisibility,
        crmNodesEnabled: draft.crmNodesEnabled,
        crmNodesVisibility: draft.crmNodesVisibility,
        telegramBotsEnabled: draft.telegramBotsEnabled,
        telegramBotsVisibility: draft.telegramBotsVisibility,
        callPinsEnabled: draft.callPinsEnabled,
        callPinsVisibility: draft.callPinsVisibility,
        callPinsInputSource: draft.callPinsInputSource,
        callPinsMinDurationSec: Math.max(5, Math.min(3600, Number(draft.callPinsMinDurationSec) || 30)),
        callPinsAiModel: draft.callPinsAiModel.trim(),
        callPinsAiProvider:
          draft.callPinsInputSource === 'audio' ? 'gemini' : draft.callPinsAiProvider,
        transcriptionEnabled: draft.transcriptionEnabled,
        transcriptionVisibility: draft.transcriptionVisibility,
        transcriptionMinDurationSec: Number(draft.transcriptionMinDurationSec) || 20,
        transcriptionMaxDurationSec: Number(draft.transcriptionMaxDurationSec) || 900,
        transcriptionMaxDiarizationSec: Number(draft.transcriptionMaxDiarizationSec) || 900,
        transcriptionDisabledPipelineIds: draft.transcriptionDisabledPipelineIds,
        transcriptionModel: draft.transcriptionModel,
        transcriptionRetranscribeModel: draft.transcriptionRetranscribeModel,
        transcriptionMode: draft.transcriptionMode,
        transcriptionLanguageCodes: draft.transcriptionLanguageCodes,
        transcriptionAutoVocabFromCrm: draft.transcriptionAutoVocabFromCrm,
        transcriptionCustomVocabulary: parseCustomVocabulary(draft.transcriptionCustomVocabText),
        ...(draft.transcriptionResetActivatedAt ? { transcriptionResetActivatedAt: true } : {}),
        ...(draft.token.trim() ? { aiToken: draft.token.trim() } : {}),
        ...(draft.openaiToken.trim() ? { openaiToken: draft.openaiToken.trim() } : {}),
      };
      try {
        await saveMut.mutateAsync(payload);
      } catch {
        // handled by mutation onError
      }
    },
    [draft, saveMut]
  );

  const isDirty = useMemo(
    () => Boolean(savedSnapshot) && serializeDraft(draft) !== savedSnapshot,
    [draft, savedSnapshot]
  );

  const qcTreeIsDirty = useMemo(() => {
    const d = settingsQuery.data;
    if (!d) return false;
    return (
      draft.qcTreeEnabled !== (d.qcTreeEnabled ?? false) ||
      draft.qcTreeAiProvider !== (d.qcTreeAiProvider === 'openai' ? 'openai' : 'gemini') ||
      draft.qcTreeAiModel.trim() !== (d.qcTreeAiModel || '') ||
      draft.qcTreeSchedule !== normalizeQcTreeSchedule(d.qcTreeSchedule) ||
      draft.qcTreeLanguage !== (d.qcTreeLanguage === 'uz' ? 'uz' : 'ru')
    );
  }, [draft, settingsQuery.data]);

  const hasOpenaiKey = hasOpenaiToken || Boolean(draft.openaiToken.trim());
  const pipelines = pipelinesQuery.data?.items || [];

  return {
    draft,
    patchDraft,
    settingsData: settingsQuery.data,
    isLoading: settingsQuery.isLoading,
    pipelines,
    pipelinesLoading: pipelinesQuery.isLoading,
    hasOpenaiToken,
    hasOpenaiKey,
    isDirty,
    qcTreeIsDirty,
    isSaving: saveMut.isPending,
    saveSuccess,
    err,
    isTesting,
    testResult,
    isTestingOpenai,
    openaiTestResult,
    transcriptionAutoResetModules,
    handleTest,
    handleTestOpenaiConnection,
    handleQcInputSourceChange,
    handleCallPinsInputSourceChange,
    handleToggleTranscription,
    handleSubmit,
  };
}
