from typing import Any, Optional
from pydantic import BaseModel, EmailStr

from app.modules.call_pins.schemas import CallPinLeadFieldsConfigDto

class CreateAccountDto(BaseModel):
    email: str
    password: str
    subdomain: str
    token: str
    tokenExpiresAt: Optional[str] = None
    baseDomain: str = "amocrm.ru"

class PatchAccountDto(BaseModel):
    email: Optional[str] = None
    password: Optional[str] = None
    token: Optional[str] = None
    tokenExpiresAt: Optional[str] = None

class UpdateAiSettingsDto(BaseModel):
    aiEnabled: Optional[bool] = None
    aiModel: Optional[str] = None
    aiToken: Optional[str] = None
    openaiToken: Optional[str] = None
    aiCompanyContext: Optional[str] = None
    chatEnabled: Optional[bool] = None
    chatVisibility: Optional[int] = None
    chatAiModel: Optional[str] = None
    chatThinkingLevel: Optional[str] = None
    chatSystemPrompt: Optional[str] = None
    qcEnabled: Optional[bool] = None
    qcVisibility: Optional[int] = None
    qcAiModel: Optional[str] = None
    qcAiProvider: Optional[str] = None
    qcMinDurationSec: Optional[int] = None
    qcMaxDurationSec: Optional[int] = None
    qcSystemPrompt: Optional[str] = None
    qcDisabledPipelineIds: Optional[list[int]] = None
    qcInputSource: Optional[str] = None
    qcTreeEnabled: Optional[bool] = None
    qcTreeAiProvider: Optional[str] = None
    qcTreeAiModel: Optional[str] = None
    qcTreePeriodDays: Optional[int] = None
    qcTreeSchedule: Optional[str] = None  # "manual" | "1d" | "7d" | "30d" (legacy aliases accepted)
    qcTreeLanguage: Optional[str] = None  # "ru" | "uz"
    anomalyEnabled: Optional[bool] = None
    anomalyVisibility: Optional[int] = None
    anomalyAiModel: Optional[str] = None
    anomalyLossReasonFieldId: Optional[str] = None
    anomalyIgnoredReasons: Optional[list[str]] = None
    anomalySystemPrompt: Optional[str] = None
    predictionsEnabled: Optional[bool] = None
    predictionsVisibility: Optional[int] = None
    crmNodesEnabled: Optional[bool] = None
    crmNodesVisibility: Optional[int] = None
    telegramBotsEnabled: Optional[bool] = None
    telegramBotsVisibility: Optional[int] = None
    callPinsEnabled: Optional[bool] = None
    callPinsVisibility: Optional[int] = None
    callPinsAutoPostToCrm: Optional[bool] = None
    callPinsOutputLanguage: Optional[str] = None
    callPinsInputSource: Optional[str] = None
    callPinsMinDurationSec: Optional[int] = None
    callPinsAiModel: Optional[str] = None
    callPinsAiProvider: Optional[str] = None
    callPinsDisabledPipelineIds: Optional[list[int]] = None
    callPinsTemplateFields: Optional[list[dict[str, Any]]] = None
    callPinsLeadFieldsConfig: Optional[CallPinLeadFieldsConfigDto] = None
    callPinsSystemPrompt: Optional[str] = None
    transcriptionEnabled: Optional[bool] = None
    transcriptionVisibility: Optional[int] = None
    transcriptionResetActivatedAt: Optional[bool] = None
    transcriptionMinDurationSec: Optional[int] = None
    transcriptionMaxDurationSec: Optional[int] = None
    transcriptionDisabledPipelineIds: Optional[list[int]] = None
    transcriptionModel: Optional[str] = None
    transcriptionRetranscribeModel: Optional[str] = None
    transcriptionLanguageCodes: Optional[list[str]] = None
    transcriptionCustomVocabulary: Optional[list[str]] = None
    transcriptionAutoVocabFromCrm: Optional[bool] = None
    transcriptionMaxDiarizationSec: Optional[int] = None
    transcriptionMode: Optional[str] = None

class TestAiDto(BaseModel):
    model: Optional[str] = None
    token: Optional[str] = None
    provider: Optional[str] = "gemini"
    accountId: Optional[int] = None
