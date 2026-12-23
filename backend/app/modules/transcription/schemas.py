from typing import Any, Dict, List, Optional
from pydantic import BaseModel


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
