from typing import Optional, List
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


class ManagerCallsStatsDto(BaseModel):
    totalCalls: int = 0
    inboundCalls: int = 0
    outboundCalls: int = 0
    missedCalls: int = 0
    totalDurationSec: int = 0
    avgDurationSec: int = 0
    # Filled only when QC module is active for account/user
    analyzedCalls: int = 0
    avgScore: float = 0.0
    lowScoreCalls: int = 0
    highScoreCalls: int = 0
    compliancePercent: float = 0.0
    rulesCompliance: List[ManagerRuleComplianceDto] = []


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
    anomalyAvailable: bool = False
    summary: ManagersOverviewSummaryDto
    managers: List[ManagerOverviewItemDto] = []
