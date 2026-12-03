from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal
from app.core.security import get_current_user
from app.modules.managers.schemas import ManagersOverviewResponseDto
from app.modules.managers.service import get_managers_overview

router = APIRouter(prefix="", tags=["Managers"])


async def get_db():
    async with AsyncSessionLocal() as session:
        yield session


@router.get("/accounts/{account_id}/managers/overview", response_model=ManagersOverviewResponseDto)
async def managers_overview(
    account_id: int,
    pipeline_id: Optional[int] = Query(default=None),
    pipelineId: Optional[int] = Query(default=None),
    managers: Optional[str] = Query(default=None),
    tags: Optional[str] = Query(default=None),
    dealStatus: Optional[str] = Query(default=None),
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    eff_pipeline_id = pipeline_id or pipelineId
    return await get_managers_overview(
        db=db,
        account_id=account_id,
        user=user,
        pipeline_id=eff_pipeline_id,
        managers=managers,
        tags=tags,
        deal_status=dealStatus,
        date_from=dateFrom,
        date_to=dateTo,
    )
