from typing import Optional, List, Any, Dict
from pydantic import BaseModel
from datetime import datetime

class QcSettingsDto(BaseModel):
    accountId: int
    isEnabled: bool
    aiModel: str
    minDurationSec: int
    maxDurationSec: int
    systemPrompt: Optional[str] = None
    disabledPipelineIds: Optional[List[int]] = []
    lastCallSyncedAt: Optional[datetime] = None
    activatedAt: Optional[datetime] = None

class UpdateQcSettingsDto(BaseModel):
    isEnabled: Optional[bool] = None
    aiModel: Optional[str] = None
    minDurationSec: Optional[int] = None
    maxDurationSec: Optional[int] = None
    systemPrompt: Optional[str] = None
    disabledPipelineIds: Optional[List[int]] = None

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

class CallEvaluationDetailDto(CallEvaluationItemDto):
    transcript: Optional[str] = None
    recommendation: Optional[str] = None

class QcRuleComplianceDto(BaseModel):
    ruleId: Optional[int] = None
    ruleTitle: str
    passedCount: int
    totalCount: int
    compliancePercent: float

class QcManagerCrmStatsDto(BaseModel):
    totalLeads: int = 0
    openLeads: int = 0
    closedLeads: int = 0
    wonLeads: int = 0
    lostLeads: int = 0
    winRate: float = 0.0
    revenue: float = 0.0
    openValue: float = 0.0
    lostValue: float = 0.0
    avgCheck: float = 0.0
    avgCycleDays: float = 0.0
    noTaskLeads: int = 0
    overdueTasksLeads: int = 0
    healthyLeads: int = 0
    tasksTotal: int = 0
    tasksCompleted: int = 0
    tasksOverdue: int = 0
    stageSkipsCount: int = 0
    fieldsFillPercent: float = 0.0
    anomalyDealsCount: int = 0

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
    crmStats: Optional[QcManagerCrmStatsDto] = None

class QcStatsDto(BaseModel):
    totalCalls: int
    analyzedCalls: int
    avgScore: float
    totalAnomalies: int = 0
    lowScoreCalls: int = 0
    highScoreCalls: int = 0
    topMistakes: List[Dict[str, Any]]
    managersStats: List[QcManagerStatDto] = []

