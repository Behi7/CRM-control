import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2, Save } from 'lucide-react';
import {
  callPinsApi,
  type CallPinLeadFieldsConfig,
  type CallPinOutputLanguage,
  type UpdateCallPinsSettingsPayload,
} from '../api/callPins.api';
import CallPinsSettingsSection, {
  createCallPinFieldUid,
  remapCallPinFieldLabels,
  resolveCallPinTargetLang,
  type CallPinEditableField,
} from './CallPinsSettingsSection';

interface CallPinsUserSettingsTabProps {
  accountId: number;
  pipelines?: Array<{ id: number; name: string }>;
  isUz: boolean;
}

const DEFAULT_LEAD_FIELDS_CONFIG: CallPinLeadFieldsConfig = {
  enabled: false,
  autoApply: true,
  onlyMeaningful: true,
  disabledPipelineIds: [],
  rules: [],
};

function sanitizeUserPayload(params: {
  autoPostToCrm: boolean;
  outputLanguage: CallPinOutputLanguage;
  minDurationSec: number;
  disabledPipelineIds: number[];
  templateFields: CallPinEditableField[];
  systemPrompt: string;
  leadFieldsConfig: CallPinLeadFieldsConfig;
}): {
  payload: UpdateCallPinsSettingsPayload;
  sanitizedMinDuration: number;
  sanitizedEditableFields: CallPinEditableField[];
  sanitizedLeadFields: CallPinLeadFieldsConfig;
} {
  const sanitizedMinDuration = Math.min(600, Math.max(5, Number(params.minDurationSec) || 30));
  const sanitizedEditableFields = params.templateFields
    .map((f) => ({
      ...f,
      key: f.key.trim().replace(/\s+/g, '_').toLowerCase(),
      label: f.label.trim(),
      instruction: (f.instruction || '').trim(),
    }))
    .filter((f) => f.key && f.label);

  const sanitizedLeadFields: CallPinLeadFieldsConfig = {
    enabled: Boolean(params.leadFieldsConfig.enabled),
    autoApply: Boolean(params.leadFieldsConfig.autoApply),
    onlyMeaningful: Boolean(params.leadFieldsConfig.onlyMeaningful),
    disabledPipelineIds: Array.isArray(params.leadFieldsConfig.disabledPipelineIds)
      ? [...params.leadFieldsConfig.disabledPipelineIds].sort((a, b) => a - b)
      : [],
    rules: (params.leadFieldsConfig.rules || []).map((rule) => {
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

  const payload: UpdateCallPinsSettingsPayload = {
    autoPostToCrm: params.autoPostToCrm,
    outputLanguage: params.outputLanguage,
    minDurationSec: sanitizedMinDuration,
    disabledPipelineIds: [...params.disabledPipelineIds].sort((a, b) => a - b),
    templateFields: sanitizedEditableFields.map(({ _uid, ...rest }) => rest),
    systemPrompt: params.systemPrompt.trim(),
    leadFieldsConfig: sanitizedLeadFields,
  };

  return {
    payload,
    sanitizedMinDuration,
    sanitizedEditableFields,
    sanitizedLeadFields,
  };
}

export default function CallPinsUserSettingsTab({
  accountId,
  pipelines = [],
  isUz,
}: CallPinsUserSettingsTabProps) {
  const qc = useQueryClient();
  const uiLang = isUz ? 'uz' : 'ru';
  const hydratedAccountRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const [autoPostToCrm, setAutoPostToCrm] = useState(true);
  const [outputLanguage, setOutputLanguage] = useState<CallPinOutputLanguage>('auto');
  const [minDurationSec, setMinDurationSec] = useState(30);
  const [disabledPipelineIds, setDisabledPipelineIds] = useState<number[]>([]);
  const [templateFields, setTemplateFields] = useState<CallPinEditableField[]>([]);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [leadFieldsConfig, setLeadFieldsConfig] = useState<CallPinLeadFieldsConfig>(
    DEFAULT_LEAD_FIELDS_CONFIG
  );
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const clearFeedbackTimer = () => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearFeedbackTimer();
  }, []);

  useEffect(() => {
    if (hydratedAccountRef.current !== accountId) {
      hydratedAccountRef.current = null;
      setSavedSnapshot('');
      setFeedback(null);
      clearFeedbackTimer();
    }
  }, [accountId]);

  const settingsQuery = useQuery({
    queryKey: ['call-pins-settings', accountId],
    queryFn: () => callPinsApi.getSettings(accountId),
    enabled: !!accountId,
  });

  useEffect(() => {
    const data = settingsQuery.data;
    if (!data || data.accountId !== accountId) return;
    if (hydratedAccountRef.current === accountId) return;

    const loadedLang: CallPinOutputLanguage = data.outputLanguage || 'auto';
    const loadedAutoPost = Boolean(data.autoPostToCrm);
    const loadedMinDur = data.minDurationSec || 30;
    const loadedDisabledPipes = Array.isArray(data.disabledPipelineIds)
      ? [...data.disabledPipelineIds].sort((a, b) => a - b)
      : [];
    const hydratedFields: CallPinEditableField[] = (data.templateFields || []).map((f) => ({
      _uid: createCallPinFieldUid(),
      key: f.key,
      label: f.label,
      instruction: f.instruction || '',
    }));
    const remappedFields = remapCallPinFieldLabels(
      hydratedFields,
      data.presets || [],
      resolveCallPinTargetLang(loadedLang, uiLang)
    );
    const loadedPrompt = data.systemPrompt || '';
    const rawLf = data.leadFieldsConfig;
    const loadedLeadFields: CallPinLeadFieldsConfig = {
      enabled: Boolean(rawLf?.enabled),
      autoApply: rawLf?.autoApply ?? true,
      onlyMeaningful: rawLf?.onlyMeaningful ?? true,
      disabledPipelineIds: Array.isArray(rawLf?.disabledPipelineIds)
        ? [...rawLf.disabledPipelineIds].sort((a, b) => a - b)
        : [],
      rules: Array.isArray(rawLf?.rules) ? rawLf.rules : [],
    };

    setAutoPostToCrm(loadedAutoPost);
    setOutputLanguage(loadedLang);
    setMinDurationSec(loadedMinDur);
    setDisabledPipelineIds(loadedDisabledPipes);
    setTemplateFields(remappedFields);
    setSystemPrompt(loadedPrompt);
    setLeadFieldsConfig(loadedLeadFields);

    const { payload } = sanitizeUserPayload({
      autoPostToCrm: loadedAutoPost,
      outputLanguage: loadedLang,
      minDurationSec: loadedMinDur,
      disabledPipelineIds: loadedDisabledPipes,
      templateFields: remappedFields,
      systemPrompt: loadedPrompt,
      leadFieldsConfig: loadedLeadFields,
    });
    setSavedSnapshot(JSON.stringify(payload));
    hydratedAccountRef.current = accountId;
  }, [settingsQuery.data, accountId, uiLang]);

  const currentPayloadData = useMemo(
    () =>
      sanitizeUserPayload({
        autoPostToCrm,
        outputLanguage,
        minDurationSec,
        disabledPipelineIds,
        templateFields,
        systemPrompt,
        leadFieldsConfig,
      }),
    [
      autoPostToCrm,
      outputLanguage,
      minDurationSec,
      disabledPipelineIds,
      templateFields,
      systemPrompt,
      leadFieldsConfig,
    ]
  );

  const isDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    return JSON.stringify(currentPayloadData.payload) !== savedSnapshot;
  }, [currentPayloadData.payload, savedSnapshot]);

  const saveMut = useMutation({
    mutationFn: () => callPinsApi.updateSettings(accountId, currentPayloadData.payload),
    onSuccess: (updated) => {
      const nextDisabledPipes = Array.isArray(updated?.disabledPipelineIds)
        ? [...updated.disabledPipelineIds].sort((a, b) => a - b)
        : currentPayloadData.payload.disabledPipelineIds || [];
      const nextLeadFields = updated?.leadFieldsConfig
        ? {
            enabled: Boolean(updated.leadFieldsConfig.enabled),
            autoApply: updated.leadFieldsConfig.autoApply ?? true,
            onlyMeaningful: updated.leadFieldsConfig.onlyMeaningful ?? true,
            disabledPipelineIds: Array.isArray(updated.leadFieldsConfig.disabledPipelineIds)
              ? [...updated.leadFieldsConfig.disabledPipelineIds].sort((a, b) => a - b)
              : [],
            rules: Array.isArray(updated.leadFieldsConfig.rules)
              ? updated.leadFieldsConfig.rules
              : [],
          }
        : currentPayloadData.sanitizedLeadFields;

      setMinDurationSec(currentPayloadData.sanitizedMinDuration);
      setDisabledPipelineIds(nextDisabledPipes);
      setTemplateFields(currentPayloadData.sanitizedEditableFields);
      setLeadFieldsConfig(nextLeadFields);

      const { payload } = sanitizeUserPayload({
        autoPostToCrm,
        outputLanguage,
        minDurationSec: currentPayloadData.sanitizedMinDuration,
        disabledPipelineIds: nextDisabledPipes,
        templateFields: currentPayloadData.sanitizedEditableFields,
        systemPrompt,
        leadFieldsConfig: nextLeadFields,
      });
      setSavedSnapshot(JSON.stringify(payload));
      qc.invalidateQueries({ queryKey: ['call-pins-settings', accountId] });

      clearFeedbackTimer();
      setFeedback({
        type: 'ok',
        text: isUz ? 'Sozlamalar saqlandi' : 'Настройки сохранены',
      });
      feedbackTimerRef.current = window.setTimeout(() => {
        setFeedback(null);
        feedbackTimerRef.current = null;
      }, 3500);
    },
    onError: (e: any) => {
      clearFeedbackTimer();
      setFeedback({
        type: 'err',
        text: e?.message || (isUz ? 'Saqlashda xatolik yuz berdi' : 'Ошибка сохранения настроек'),
      });
    },
  });

  return (
    <div className="space-y-5">
      {/* Top action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          {isUz
            ? "Barcha o'zgarishlar saqlangandan keyin yangi qo'ng'iroqlarga qo'llaniladi"
            : 'Изменения применяются к новым звонкам после сохранения'}
        </div>
        <button
          type="button"
          disabled={!isDirty || saveMut.isPending || settingsQuery.isLoading || settingsQuery.isError}
          onClick={() => saveMut.mutate()}
          className="h-9 px-4 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {saveMut.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          <span>{isUz ? 'Sozlamalarni saqlash' : 'Сохранить настройки'}</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200/80 dark:border-rose-800/70 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 size={14} className="shrink-0" />
          ) : (
            <AlertCircle size={14} className="shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <CallPinsSettingsSection
        mode="user"
        autoPostToCrm={autoPostToCrm}
        onAutoPostToCrmChange={setAutoPostToCrm}
        outputLanguage={outputLanguage}
        onOutputLanguageChange={setOutputLanguage}
        minDurationSec={minDurationSec}
        onMinDurationSecChange={setMinDurationSec}
        disabledPipelineIds={disabledPipelineIds}
        onDisabledPipelineIdsChange={setDisabledPipelineIds}
        templateFields={templateFields}
        onTemplateFieldsChange={setTemplateFields}
        systemPrompt={systemPrompt}
        onSystemPromptChange={setSystemPrompt}
        presets={settingsQuery.data?.presets || []}
        leadFieldsConfig={leadFieldsConfig}
        onLeadFieldsConfigChange={setLeadFieldsConfig}
        availableLeadFields={settingsQuery.data?.availableLeadFields || []}
        pipelines={pipelines}
        isLoading={settingsQuery.isLoading}
        isError={settingsQuery.isError}
      />

      {/* Bottom save bar when content is loaded */}
      {!settingsQuery.isLoading && !settingsQuery.isError && (
        <div className="flex items-center justify-end pt-1">
          <button
            type="button"
            disabled={!isDirty || saveMut.isPending}
            onClick={() => saveMut.mutate()}
            className="h-9 px-4 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {saveMut.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            <span>{isUz ? 'Sozlamalarni saqlash' : 'Сохранить настройки'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
