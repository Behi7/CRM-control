from typing import Optional, List, Any, Dict
from pydantic import BaseModel
from datetime import datetime

from app.modules.transcription.schemas import AggregatedSpeechMetricsDto

class QcSettingsDto(BaseModel):
    accountId: int
    isEnabled: bool
    aiModel: str
    aiProvider: str = "gemini"
    minDurationSec: int
    maxDurationSec: int
    systemPrompt: Optional[str] = None
    disabledPipelineIds: Optional[List[int]] = []
    inputSource: str = "audio"
    treeEnabled: bool = False
    treeAiProvider: str = "gemini"
    treeAiModel: str = ""
    treePeriodDays: int = 30
    treeSchedule: str = "7d"  # "manual" | "1d" | "7d" | "30d"
    treeLanguage: str = "ru"
    lastCallSyncedAt: Optional[datetime] = None
    activatedAt: Optional[datetime] = None

class UpdateQcSettingsDto(BaseModel):
    isEnabled: Optional[bool] = None
    aiModel: Optional[str] = None
    aiProvider: Optional[str] = None
    minDurationSec: Optional[int] = None
    maxDurationSec: Optional[int] = None
    systemPrompt: Optional[str] = None
    disabledPipelineIds: Optional[List[int]] = None
    inputSource: Optional[str] = None

class QcRuleDto(BaseModel):
    id: int
    accountId: int
    pipelineId: Optional[int] = None
    title: str
    description: Optional[str] = None
    penaltyPoints: int = 10
    sortOrder: int = 0
    isActive: bool = True
    createdAt: datetime
    updatedAt: datetime

class CreateQcRuleDto(BaseModel):
    pipelineId: Optional[int] = None
    title: str
    description: Optional[str] = None
    penaltyPoints: int = 10
    sortOrder: int = 0
    isActive: bool = True

class UpdateQcRuleDto(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    penaltyPoints: Optional[int] = None
    sortOrder: Optional[int] = None
    isActive: Optional[bool] = None

class CallEvaluationItemDto(BaseModel):
    id: int
    externalCallId: str
    leadId: Optional[int] = None
    leadName: Optional[str] = None
    pipelineId: Optional[int] = None
    pipelineName: Optional[str] = None
    managerId: Optional[int] = None
    managerName: Optional[str] = None
    phone: Optional[str] = None
    callDirection: Optional[str] = None
    callDate: datetime
    durationSeconds: int
    recordingUrl: Optional[str] = None
    status: str
    skipReason: Optional[str] = None
    overallScore: Optional[int] = None
    rulesBreakdown: Optional[List[Dict[str, Any]]] = None
    errorsList: Optional[List[str]] = None
    bottleneck: Optional[str] = None
    summary: Optional[str] = None
    anomalyPoints: int = 0
    sourceMode: str = "audio"
    transcriptId: Optional[int] = None
    speechMetrics: Optional[Dict[str, Any]] = None

class CallEvaluationDetailDto(CallEvaluationItemDto):
    transcript: Optional[str] = None
    recommendation: Optional[str] = None

class QcRuleComplianceDto(BaseModel):
    ruleId: Optional[int] = None
    ruleTitle: str
    passedCount: int
    totalCount: int
    compliancePercent: float

class QcManagerStatDto(BaseModel):
    managerId: Optional[int] = None
    managerName: str
    totalCalls: int
    analyzedCalls: int
    totalDurationSec: int
    avgDurationSec: int
    avgScore: float
    lowScoreCalls: int
    highScoreCalls: int
    compliancePercent: float
    rulesCompliance: List[QcRuleComplianceDto] = []
    speechMetrics: Optional[AggregatedSpeechMetricsDto] = None

class QcStatsDto(BaseModel):
    totalCalls: int
    analyzedCalls: int
    avgScore: float
    totalAnomalies: int = 0
    lowScoreCalls: int = 0
    highScoreCalls: int = 0
    topMistakes: List[Dict[str, Any]]
    managersStats: List[QcManagerStatDto] = []
    speechMetrics: Optional[AggregatedSpeechMetricsDto] = None


class BuildSemanticTreeDto(BaseModel):
    periodDays: Optional[int] = None
    dateFrom: Optional[str] = None
    dateTo: Optional[str] = None
    pipelineId: Optional[int] = None
    managers: Optional[List[int]] = None
    dealStatus: Optional[str] = None
    tags: Optional[List[int]] = None
    provider: Optional[str] = None
    lang: Optional[str] = None
    mode: Optional[str] = "incremental"  # "incremental" | "rebuild"

