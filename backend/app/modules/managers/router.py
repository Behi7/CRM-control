from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal
from app.core.security import get_current_user
from app.modules.managers.schemas import (
    ManagersOverviewResponseDto,
    ManagerDetailResponseDto,
    ManagerTabListResponseDto,
    ManagerCallDetailDto,
)
from app.modules.managers.service import (
    get_managers_overview,
    get_manager_detail,
    get_manager_tab_list,
    get_manager_call_detail,
)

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


@router.get("/accounts/{account_id}/managers/{manager_id}/detail", response_model=ManagerDetailResponseDto)
async def manager_detail(
    account_id: int,
    manager_id: int,
    pipeline_id: Optional[int] = Query(default=None),
    pipelineId: Optional[int] = Query(default=None),
    tags: Optional[str] = Query(default=None),
    dealStatus: Optional[str] = Query(default=None),
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    eff_pipeline_id = pipeline_id or pipelineId
    return await get_manager_detail(
        db=db,
        account_id=account_id,
        manager_id=manager_id,
        user=user,
        pipeline_id=eff_pipeline_id,
        tags=tags,
        deal_status=dealStatus,
        date_from=dateFrom,
        date_to=dateTo,
    )


@router.get("/accounts/{account_id}/managers/{manager_id}/list", response_model=ManagerTabListResponseDto)
async def manager_tab_list(
    account_id: int,
    manager_id: int,
    tab: str = Query(...),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=25, ge=1, le=100),
    pipeline_id: Optional[int] = Query(default=None),
    pipelineId: Optional[int] = Query(default=None),
    tags: Optional[str] = Query(default=None),
    dealStatus: Optional[str] = Query(default=None),
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    scoreFilter: Optional[str] = Query(default=None),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    eff_pipeline_id = pipeline_id or pipelineId
    return await get_manager_tab_list(
        db=db,
        account_id=account_id,
        manager_id=manager_id,
        user=user,
        tab=tab,
        page=page,
        limit=limit,
        pipeline_id=eff_pipeline_id,
        tags=tags,
        deal_status=dealStatus,
        date_from=dateFrom,
        date_to=dateTo,
        score_filter=scoreFilter,
    )


@router.get("/accounts/{account_id}/managers/{manager_id}/calls/{call_id}", response_model=ManagerCallDetailDto)
async def manager_call_detail(
    account_id: int,
    manager_id: int,
    call_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await get_manager_call_detail(
        db=db,
        account_id=account_id,
        manager_id=manager_id,
        call_id=call_id,
        user=user,
    )
