from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class TranscriptWordDto(BaseModel):
    word: str
    startSec: float
    endSec: float


class TranscriptSegmentDto(BaseModel):
    role: str
    speakerRaw: str
    startSec: float
    endSec: float
    text: str
    words: List[TranscriptWordDto] = []


class MatchedSpeechTagDto(BaseModel):
    tagId: int
    name: str
    color: str = "indigo"
    category: str = "custom"
    speakerRole: str = "any"
    hitCount: int = 1
    matchedPhrases: List[str] = []
    firstHitSec: Optional[float] = None


class SpeechTagDto(BaseModel):
    id: int
    accountId: int
    name: str
    color: str = "indigo"
    category: str = "custom"
    speakerRole: str = "any"
    includePhrases: List[str] = []
    excludePhrases: List[str] = []
    isActive: bool = True
    hitCallsCount: int = 0
    createdAt: Optional[str] = None
    updatedAt: Optional[str] = None


class SpeechTagCreateDto(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str
    color: str = "indigo"
    category: str = "custom"
    speakerRole: str = Field(default="any", alias="speaker_role")
    includePhrases: List[str] = Field(default_factory=list, alias="include_phrases")
    excludePhrases: List[str] = Field(default_factory=list, alias="exclude_phrases")
    isActive: bool = Field(default=True, alias="is_active")


class SpeechTagUpdateDto(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: Optional[str] = None
    color: Optional[str] = None
    category: Optional[str] = None
    speakerRole: Optional[str] = Field(default=None, alias="speaker_role")
    includePhrases: Optional[List[str]] = Field(default=None, alias="include_phrases")
    excludePhrases: Optional[List[str]] = Field(default=None, alias="exclude_phrases")
    isActive: Optional[bool] = Field(default=None, alias="is_active")


class AggregatedSpeechMetricsDto(BaseModel):
    sampleCount: int = 0
    avgTalkRatioManager: Optional[float] = None
    avgTalkRatioClient: Optional[float] = None
    avgSilenceRatio: Optional[float] = None
    avgPauseCount: Optional[float] = None
    avgMaxPauseSec: Optional[float] = None
    avgOverlapCount: Optional[float] = None
    avgWpsManager: Optional[float] = None


class CallTranscriptListItemDto(BaseModel):
    id: int
    accountId: int
    callId: Optional[int] = None
    externalCallId: str
    status: str
    skipReason: Optional[str] = None
    providerModel: Optional[str] = None
    detectedLanguage: Optional[str] = None
    callDirection: Optional[str] = None
    callDate: Optional[str] = None
    durationSeconds: Optional[int] = None
    phone: Optional[str] = None
    leadId: Optional[int] = None
    leadName: Optional[str] = None
    managerName: Optional[str] = None
    amoUserId: Optional[int] = None
    segmentCount: int = 0
    previewText: Optional[str] = None
    speechMetrics: Optional[Dict[str, Any]] = None
    matchedTags: List[MatchedSpeechTagDto] = []
    errorMessage: Optional[str] = None
    createdAt: Optional[str] = None
    updatedAt: Optional[str] = None


class CallTranscriptListResponseDto(BaseModel):
    items: List[CallTranscriptListItemDto]
    total: int
    page: int
    pageSize: int


class CallTranscriptDetailDto(CallTranscriptListItemDto):
    recordingUrl: Optional[str] = None
    rawText: Optional[str] = None
    segments: Optional[List[Dict[str, Any]]] = None
    speakerMap: Optional[Dict[str, str]] = None
    languageCodes: Optional[List[str]] = None
    mode: Optional[str] = None
    audioDurationSec: Optional[float] = None
    audioMime: Optional[str] = None
    attempts: int = 0


class RetranscribeRequestDto(BaseModel):
    model: Optional[str] = None


class ReassignRolesRequestDto(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    managerSpeaker: str = Field(..., alias="manager_speaker")
