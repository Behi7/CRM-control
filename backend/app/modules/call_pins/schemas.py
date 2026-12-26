from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class CallPinPresetFieldDto(BaseModel):
    key: str
    label: str
    labelUz: str
    instruction: str


class CallPinPresetDto(BaseModel):
    key: str
    nameRu: str
    nameUz: str
    descriptionRu: str
    descriptionUz: str
    fields: List[CallPinPresetFieldDto] = Field(default_factory=list)


class CallPinLeadFieldRuleDto(BaseModel):
    id: str
    enabled: bool = True
    targetType: str  # "system" | "custom"
    systemField: Optional[str] = None  # "name" | "price"
    fieldId: Optional[int] = None
    fieldName: str = ""
    fieldType: str = "text"
    instruction: str = ""
    policy: str = "fill_if_empty"  # "fill_if_empty" | "overwrite" | "append"
    appendSeparator: str = "\n"


class CallPinLeadFieldsConfigDto(BaseModel):
    enabled: bool = False
    autoApply: bool = True
    onlyMeaningful: bool = True
    disabledPipelineIds: List[int] = Field(default_factory=list)
    rules: List[CallPinLeadFieldRuleDto] = Field(default_factory=list)


class CallPinFieldOptionDto(BaseModel):
    targetType: str
    systemField: Optional[str] = None
    fieldId: Optional[int] = None
    name: str
    code: Optional[str] = None
    fieldType: str
    enums: Optional[List[Dict[str, Any]]] = None


class PushPinFieldsRequestDto(BaseModel):
    forceOverwrite: bool = False


class PushPinFieldsResponseDto(BaseModel):
    ok: bool
    pinId: int
    outboxId: Optional[int] = None
    outboxStatus: Optional[str] = None
    fieldsUpdateData: Optional[Dict[str, Any]] = None


class CallPinsSettingsDto(BaseModel):
    accountId: int
    isEnabled: bool = False
    visibilityLevel: int = 1
    autoPostToCrm: bool = True
    outputLanguage: str = "auto"
    inputSource: str = "audio"
    aiProvider: str = "gemini"
    aiModel: str = ""
    effectiveAiModel: str = "gemini-2.5-flash"
    minDurationSec: int = 30
    disabledPipelineIds: List[int] = Field(default_factory=list)
    templateFields: List[Dict[str, str]] = Field(default_factory=list)
    presets: List[CallPinPresetDto] = Field(default_factory=list)
    leadFieldsConfig: CallPinLeadFieldsConfigDto = Field(default_factory=CallPinLeadFieldsConfigDto)
    availableLeadFields: List[CallPinFieldOptionDto] = Field(default_factory=list)
    systemPrompt: Optional[str] = None
    startedAt: Optional[str] = None
    webhookUrl: Optional[str] = None
    hasWebhookSecret: bool = False


class UpdateCallPinsSettingsDto(BaseModel):
    isEnabled: Optional[bool] = None
    visibilityLevel: Optional[int] = None
    autoPostToCrm: Optional[bool] = None
    outputLanguage: Optional[str] = None
    inputSource: Optional[str] = None
    aiProvider: Optional[str] = None
    aiModel: Optional[str] = None
    minDurationSec: Optional[int] = None
    disabledPipelineIds: Optional[List[int]] = None
    templateFields: Optional[List[Dict[str, Any]]] = None
    leadFieldsConfig: Optional[CallPinLeadFieldsConfigDto] = None
    systemPrompt: Optional[str] = None
    regenerateSecret: Optional[bool] = None


class CallPinItemDto(BaseModel):
    id: int
    accountId: int
    callId: Optional[int] = None
    externalCallId: str
    leadId: Optional[int] = None
    leadExternalId: Optional[str] = None
    leadName: Optional[str] = None
    outboxId: Optional[int] = None
    outboxStatus: Optional[str] = None
    externalNoteId: Optional[str] = None
    fieldsOutboxId: Optional[int] = None
    fieldsOutboxStatus: Optional[str] = None
    fieldsUpdateData: Optional[Dict[str, Any]] = None
    status: str
    skipReason: Optional[str] = None
    sourceMode: Optional[str] = None
    transcriptId: Optional[int] = None
    language: Optional[str] = None
    title: Optional[str] = None
    isMeaningful: Optional[bool] = None
    pinData: Optional[Dict[str, Any]] = None
    formattedNote: Optional[str] = None
    aiModel: Optional[str] = None
    errorMessage: Optional[str] = None
    callDirection: Optional[str] = None
    callDurationSec: Optional[int] = None
    callDate: Optional[str] = None
    phone: Optional[str] = None
    createdAt: str
    updatedAt: str


class CallPinListResponseDto(BaseModel):
    items: List[CallPinItemDto]
    total: int
    page: int
    pageSize: int


class GeneratePinRequestDto(BaseModel):
    force: bool = False
    autoPost: Optional[bool] = None


class GeneratePinResponseDto(BaseModel):
    ok: bool
    pin: CallPinItemDto
    outboxId: Optional[int] = None
    outboxStatus: Optional[str] = None


class PushPinResponseDto(BaseModel):
    ok: bool
    pinId: int
    outboxId: int
    outboxStatus: str


class BuildCallPinSemanticTreeDto(BaseModel):
    sourceType: str = "call_pins_objections"
    periodDays: Optional[int] = None
    dateFrom: Optional[str] = None
    dateTo: Optional[str] = None
    pipelineId: Optional[int] = None
    managers: Optional[List[int]] = None
    dealStatus: Optional[str] = None
    tags: Optional[List[int]] = None
    provider: Optional[str] = None
    lang: Optional[str] = "ru"
