from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel


class ManagerLossReasonDto(BaseModel):
    reason: str
    count: int
    lostValue: float = 0.0


class ManagerRuleComplianceDto(BaseModel):
    ruleId: Optional[int] = None
    ruleTitle: str
    passedCount: int
    totalCount: int
    compliancePercent: float


class ManagerMistakeCountDto(BaseModel):
    mistake: str
    count: int


class ManagerCallsStatsDto(BaseModel):
    totalCalls: int = 0
    inboundCalls: int = 0
    outboundCalls: int = 0
    missedCalls: int = 0
    answeredCalls: int = 0
    totalDurationSec: int = 0
    avgDurationSec: int = 0
    answeredAvgDurationSec: int = 0
    # Filled only when QC module is active for account/user
    analyzedCalls: int = 0
    avgScore: float = 0.0
    lowScoreCalls: int = 0
    mediumScoreCalls: int = 0
    highScoreCalls: int = 0
    compliancePercent: float = 0.0
    rulesCompliance: List[ManagerRuleComplianceDto] = []
    topMistakes: List[ManagerMistakeCountDto] = []
    speechMetrics: Optional[Dict[str, Any]] = None


class ManagerAnomalyStatsDto(BaseModel):
    anomalyDealsCount: int = 0
    criticalCount: int = 0
    warningCount: int = 0
    anomalyLostValue: float = 0.0
    managerFaultCount: int = 0


class ManagerOverviewItemDto(BaseModel):
    managerId: int
    managerName: str
    email: Optional[str] = None
    # Sales & Funnel (free)
    totalLeads: int = 0
    openLeads: int = 0
    closedLeads: int = 0
    wonLeads: int = 0
    lostLeads: int = 0
    winRate: float = 0.0
    revenue: float = 0.0
    revenueSharePercent: float = 0.0
    openValue: float = 0.0
    lostValue: float = 0.0
    avgCheck: float = 0.0
    avgCycleDays: float = 0.0
    topLossReasons: List[ManagerLossReasonDto] = []
    # Discipline & Tasks (free)
    healthyLeads: int = 0
    noTaskLeads: int = 0
    overdueTasksLeads: int = 0
    staleLeads: int = 0
    tasksTotal: int = 0
    tasksCompleted: int = 0
    tasksOverdue: int = 0
    stageSkipsCount: int = 0
    fieldsFillPercent: float = 0.0
    # Calls (base free + QC AI enrichment)
    calls: ManagerCallsStatsDto
    # Anomalies (present when anomaly module is active)
    anomalies: Optional[ManagerAnomalyStatsDto] = None


class ManagersOverviewSummaryDto(BaseModel):
    managersCount: int = 0
    totalLeads: int = 0
    wonLeads: int = 0
    openLeads: int = 0
    lostLeads: int = 0
    totalRevenue: float = 0.0
    totalOpenValue: float = 0.0
    noTaskLeads: int = 0
    overdueTasksLeads: int = 0
    totalCalls: int = 0
    avgQcScore: float = 0.0
    totalAnomalies: int = 0


class ManagersOverviewResponseDto(BaseModel):
    accountId: int
    accountName: str
    qcAvailable: bool = False
    qcVisibility: int = 1
    anomalyAvailable: bool = False
    anomalyVisibility: int = 1
    summary: ManagersOverviewSummaryDto
    managers: List[ManagerOverviewItemDto] = []


class ManagerTimeseriesPointDto(BaseModel):
    period: str
    totalLeads: int = 0
    wonLeads: int = 0
    lostLeads: int = 0
    revenue: float = 0.0
    callsCount: int = 0


class ManagerAttentionDealDto(BaseModel):
    id: int
    externalId: str
    name: str
    price: float = 0.0
    pipelineName: Optional[str] = None
    stageName: Optional[str] = None
    riskType: str  # "no_task" | "overdue_task" | "stale_deal"
    idleDays: float = 0.0
    closestTaskAt: Optional[datetime] = None
    crmUrl: str


class ManagerClosedDealDto(BaseModel):
    id: int
    externalId: str
    name: str
    status: str
    price: float = 0.0
    lossReason: Optional[str] = None
    cycleDays: float = 0.0
    closedAt: Optional[datetime] = None
    crmUrl: str


class ManagerTaskItemDto(BaseModel):
    id: int
    leadId: Optional[int] = None
    leadExternalId: Optional[str] = None
    leadName: Optional[str] = None
    text: str
    isCompleted: bool = False
    isOverdue: bool = False
    completeTill: Optional[datetime] = None
    crmUrl: Optional[str] = None


class ManagerCallItemDto(BaseModel):
    id: int
    leadId: Optional[int] = None
    leadName: Optional[str] = None
    pipelineName: Optional[str] = None
    managerName: Optional[str] = None
    phone: Optional[str] = None
    callDirection: Optional[str] = None
    callDate: datetime
    durationSeconds: int = 0
    recordingUrl: Optional[str] = None
    status: str
    skipReason: Optional[str] = None
    overallScore: Optional[int] = None
    errorsList: Optional[List[str]] = None
    bottleneck: Optional[str] = None
    summary: Optional[str] = None
    crmUrl: Optional[str] = None
    transcriptId: Optional[int] = None
    speechMetrics: Optional[Dict[str, Any]] = None


class ManagerCallDetailDto(ManagerCallItemDto):
    qcAvailable: bool = False
    qcVisibility: int = 1
    rulesBreakdown: Optional[List[Dict[str, Any]]] = None
    transcript: Optional[str] = None
    recommendation: Optional[str] = None


class ManagerAnomalyItemDto(BaseModel):
    id: int
    leadId: int
    leadExternalId: str
    leadName: str
    price: float = 0.0
    anomalyLevel: str
    anomalyScore: int = 0
    statedLossReason: Optional[str] = None
    realLossReason: Optional[str] = None
    managerFault: str = "none"
    forensicSummary: Optional[str] = None
    crmUrl: str


class ManagerListTotalsDto(BaseModel):
    attention: int = 0
    tasks: int = 0
    closed: int = 0
    calls: int = 0
    anomalies: int = 0


class ManagerDetailResponseDto(BaseModel):
    accountId: int
    managerId: int
    qcAvailable: bool = False
    qcVisibility: int = 1
    anomalyAvailable: bool = False
    anomalyVisibility: int = 1
    timeseries: List[ManagerTimeseriesPointDto] = []
    listTotals: ManagerListTotalsDto = ManagerListTotalsDto()
    attentionDeals: List[ManagerAttentionDealDto] = []
    closedDeals: List[ManagerClosedDealDto] = []
    tasks: List[ManagerTaskItemDto] = []
    calls: List[ManagerCallItemDto] = []
    anomalies: List[ManagerAnomalyItemDto] = []


class ManagerTabListResponseDto(BaseModel):
    tab: str
    total: int
    page: int
    limit: int
    pages: int
    items: List[Any] = []
