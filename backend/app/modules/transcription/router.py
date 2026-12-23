from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.module_access import require_module_access_async
from app.core.security import get_current_user
from app.models import CallTranscript
from app.modules.transcription.schemas import (
    CallTranscriptDetailDto,
    CallTranscriptListResponseDto,
    RetranscribeRequestDto,
)
from app.modules.transcription.service import (
    get_transcript_detail,
    list_transcripts,
    retranscribe_call,
)

router = APIRouter(tags=["Transcription"])


def _resolve_list_account_id(user: dict, account_id: Optional[int]) -> Optional[int]:
    if user.get("role") == "admin":
        return account_id
    user_acc_id = user.get("accountId")
    if user_acc_id is None:
        raise HTTPException(status_code=403, detail="Access denied")
    if account_id is not None and account_id != user_acc_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")
    return user_acc_id


@router.get("/transcription/calls", response_model=CallTranscriptListResponseDto)
async def list_transcription_calls(
    account_id: Optional[int] = Query(None),
    accountId: Optional[int] = Query(None),
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: Optional[int] = Query(None),
    pageSize: Optional[int] = Query(None),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    eff_account_id = account_id if account_id is not None else accountId
    raw_page_size = page_size if page_size is not None else (pageSize if pageSize is not None else 30)
    eff_page_size = max(1, min(100, raw_page_size))

    target_account_id = _resolve_list_account_id(user, eff_account_id)
    if target_account_id is not None:
        await require_module_access_async(session, target_account_id, user, "transcription")

    data = await list_transcripts(
        session,
        account_id=target_account_id,
        status=status,
        search=search,
        page=page,
        page_size=eff_page_size,
    )
    return CallTranscriptListResponseDto(**data)


@router.get("/transcription/calls/{transcript_id}", response_model=CallTranscriptDetailDto)
async def get_transcription_call_detail(
    transcript_id: int,
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    acc_id = (
        await session.execute(select(CallTranscript.account_id).where(CallTranscript.id == transcript_id))
    ).scalar_one_or_none()
    if acc_id is None:
        raise HTTPException(status_code=404, detail="Transcript not found")

    if user.get("role") != "admin" and user.get("accountId") != acc_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")
    await require_module_access_async(session, acc_id, user, "transcription")

    _, detail = await get_transcript_detail(session, transcript_id)
    return CallTranscriptDetailDto(**detail)


@router.post("/transcription/calls/{transcript_id}/retranscribe", response_model=CallTranscriptDetailDto)
async def retranscribe_call_endpoint(
    transcript_id: int,
    body: RetranscribeRequestDto = RetranscribeRequestDto(),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can retranscribe calls")

    detail = await retranscribe_call(session, transcript_id, model_override=body.model)
    return CallTranscriptDetailDto(**detail)
