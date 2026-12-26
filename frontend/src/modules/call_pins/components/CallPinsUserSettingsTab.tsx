import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SettingsSaveBar } from '../../../shared/components/settings';
import {
  callPinsApi,
  type CallPinLeadFieldsConfig,
  type CallPinOutputLanguage,
  type UpdateCallPinsSettingsPayload,
} from '../api/callPins.api';
import CallPinsSettingsSection, {
  createCallPinFieldUid,
  remapCallPinFieldLabels,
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
  disabledPipelineIds: number[];
  templateFields: CallPinEditableField[];
  systemPrompt: string;
  leadFieldsConfig: CallPinLeadFieldsConfig;
}): {
  payload: UpdateCallPinsSettingsPayload;
  sanitizedEditableFields: CallPinEditableField[];
  sanitizedLeadFields: CallPinLeadFieldsConfig;
} {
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
    disabledPipelineIds: [...params.disabledPipelineIds].sort((a, b) => a - b),
    templateFields: sanitizedEditableFields.map(({ _uid, ...rest }) => rest),
    systemPrompt: params.systemPrompt.trim(),
    leadFieldsConfig: sanitizedLeadFields,
  };

  return {
    payload,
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
  const hydratedAccountRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const [autoPostToCrm, setAutoPostToCrm] = useState(true);
  const [outputLanguage, setOutputLanguage] = useState<CallPinOutputLanguage>('auto');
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
    const loadedDisabledPipes = Array.isArray(data.disabledPipelineIds)
      ? [...data.disabledPipelineIds].sort((a, b) => a - b)
      : [];
    const hydratedFields: CallPinEditableField[] = (data.templateFields || []).map((f) => ({
      _uid: createCallPinFieldUid(),
      key: f.key,
      label: f.label,
      instruction: f.instruction || '',
    }));
    const remappedFields =
      loadedLang === 'ru' || loadedLang === 'uz'
        ? remapCallPinFieldLabels(hydratedFields, data.presets || [], loadedLang)
        : hydratedFields;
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
    setDisabledPipelineIds(loadedDisabledPipes);
    setTemplateFields(remappedFields);
    setSystemPrompt(loadedPrompt);
    setLeadFieldsConfig(loadedLeadFields);

    const { payload } = sanitizeUserPayload({
      autoPostToCrm: loadedAutoPost,
      outputLanguage: loadedLang,
      disabledPipelineIds: loadedDisabledPipes,
      templateFields: remappedFields,
      systemPrompt: loadedPrompt,
      leadFieldsConfig: loadedLeadFields,
    });
    setSavedSnapshot(JSON.stringify(payload));
    hydratedAccountRef.current = accountId;
  }, [settingsQuery.data, accountId]);

  const currentPayloadData = useMemo(
    () =>
      sanitizeUserPayload({
        autoPostToCrm,
        outputLanguage,
        disabledPipelineIds,
        templateFields,
        systemPrompt,
        leadFieldsConfig,
      }),
    [
      autoPostToCrm,
      outputLanguage,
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

      setDisabledPipelineIds(nextDisabledPipes);
      setTemplateFields(currentPayloadData.sanitizedEditableFields);
      setLeadFieldsConfig(nextLeadFields);

      const { payload } = sanitizeUserPayload({
        autoPostToCrm,
        outputLanguage,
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
      {/* Single cohesive top header bar with SettingsSaveBar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 shrink-0">
          {isUz ? 'Modul sozlamalari' : 'Настройки модуля'}
        </h2>
        <SettingsSaveBar
          className="sm:!w-auto sm:flex-1 min-w-0"
          isDirty={isDirty}
          isSaving={saveMut.isPending}
          saveSuccess={feedback?.type === 'ok'}
          error={feedback?.type === 'err' ? feedback.text : null}
          onSave={() => saveMut.mutate()}
          disabled={!isDirty || settingsQuery.isLoading || settingsQuery.isError}
          savedLabel={feedback?.type === 'ok' ? feedback.text : undefined}
        />
      </div>

      <CallPinsSettingsSection
        mode="user"
        autoPostToCrm={autoPostToCrm}
        onAutoPostToCrmChange={setAutoPostToCrm}
        outputLanguage={outputLanguage}
        onOutputLanguageChange={setOutputLanguage}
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
    </div>
  );
}
