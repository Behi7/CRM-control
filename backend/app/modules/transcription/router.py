from typing import List, Optional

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
    ReassignRolesRequestDto,
    RetranscribeRequestDto,
    SpeechTagCreateDto,
    SpeechTagDto,
    SpeechTagUpdateDto,
)
from app.modules.transcription.service import (
    create_speech_tag,
    delete_speech_tag,
    get_transcript_detail,
    list_speech_tags,
    list_transcripts,
    reassign_transcript_roles,
    retag_account_transcripts,
    retranscribe_call,
    update_speech_tag,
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


def _resolve_required_account_id(user: dict, account_id: Optional[int]) -> int:
    target = _resolve_list_account_id(user, account_id)
    if target is None:
        raise HTTPException(status_code=400, detail="account_id is required")
    return target


def _parse_multi_int_query(values: Optional[List[str]]) -> Optional[List[int]]:
    if not values:
        return None
    out: List[int] = []
    seen: set[int] = set()
    for v in values:
        if not v:
            continue
        for token in str(v).split(","):
            t = token.strip()
            if t.isdigit():
                val = int(t)
                if val not in seen:
                    seen.add(val)
                    out.append(val)
    return out or None


@router.get("/transcription/calls", response_model=CallTranscriptListResponseDto)
async def list_transcription_calls(
    account_id: Optional[int] = Query(None),
    accountId: Optional[int] = Query(None),
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    amo_user_id: Optional[int] = Query(None),
    amoUserId: Optional[int] = Query(None),
    manager_ids: Optional[List[str]] = Query(None),
    managerIds: Optional[List[str]] = Query(None),
    pipeline_ids: Optional[List[str]] = Query(None),
    pipelineIds: Optional[List[str]] = Query(None),
    date_from: Optional[str] = Query(None),
    dateFrom: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    dateTo: Optional[str] = Query(None),
    direction: Optional[str] = Query(None),
    detected_language: Optional[str] = Query(None),
    detectedLanguage: Optional[str] = Query(None),
    tag_id: Optional[int] = Query(None),
    tagId: Optional[int] = Query(None),
    page: int = Query(1, ge=1),
    page_size: Optional[int] = Query(None),
    pageSize: Optional[int] = Query(None),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    eff_account_id = account_id if account_id is not None else accountId
    eff_amo_user_id = amo_user_id if amo_user_id is not None else amoUserId
    eff_manager_ids = _parse_multi_int_query((manager_ids or []) + (managerIds or []))
    eff_pipeline_ids = _parse_multi_int_query((pipeline_ids or []) + (pipelineIds or []))
    eff_date_from = date_from if date_from is not None else dateFrom
    eff_date_to = date_to if date_to is not None else dateTo
    eff_lang = detected_language if detected_language is not None else detectedLanguage
    eff_tag_id = tag_id if tag_id is not None else tagId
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
        amo_user_id=eff_amo_user_id,
        manager_ids=eff_manager_ids,
        pipeline_ids=eff_pipeline_ids,
        date_from=eff_date_from,
        date_to=eff_date_to,
        direction=direction,
        detected_language=eff_lang,
        tag_id=eff_tag_id,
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


@router.post("/transcription/calls/{transcript_id}/reassign-roles", response_model=CallTranscriptDetailDto)
async def reassign_roles_endpoint(
    transcript_id: int,
    body: ReassignRolesRequestDto,
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can reassign speaker roles")

    detail = await reassign_transcript_roles(
        session,
        account_id=None,
        transcript_id=transcript_id,
        manager_speaker=body.managerSpeaker,
    )
    return CallTranscriptDetailDto(**detail)


@router.get("/transcription/tags", response_model=List[SpeechTagDto])
async def list_transcription_tags_endpoint(
    account_id: Optional[int] = Query(None),
    accountId: Optional[int] = Query(None),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    target_account_id = _resolve_required_account_id(user, account_id if account_id is not None else accountId)
    await require_module_access_async(session, target_account_id, user, "transcription")
    items = await list_speech_tags(session, target_account_id)
    return [SpeechTagDto(**item) for item in items]


@router.post("/transcription/tags", response_model=SpeechTagDto)
async def create_transcription_tag_endpoint(
    body: SpeechTagCreateDto,
    account_id: Optional[int] = Query(None),
    accountId: Optional[int] = Query(None),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can manage speech tags")
    target_account_id = _resolve_required_account_id(user, account_id if account_id is not None else accountId)
    await require_module_access_async(session, target_account_id, user, "transcription")
    item = await create_speech_tag(
        session,
        target_account_id,
        name=body.name,
        color=body.color,
        category=body.category,
        speaker_role=body.speakerRole,
        include_phrases=body.includePhrases,
        exclude_phrases=body.excludePhrases,
        is_active=body.isActive,
    )
    return SpeechTagDto(**item)


@router.put("/transcription/tags/{tag_id}", response_model=SpeechTagDto)
async def update_transcription_tag_endpoint(
    tag_id: int,
    body: SpeechTagUpdateDto,
    account_id: Optional[int] = Query(None),
    accountId: Optional[int] = Query(None),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can manage speech tags")
    target_account_id = _resolve_required_account_id(user, account_id if account_id is not None else accountId)
    await require_module_access_async(session, target_account_id, user, "transcription")
    item = await update_speech_tag(
        session,
        target_account_id,
        tag_id,
        name=body.name,
        color=body.color,
        category=body.category,
        speaker_role=body.speakerRole,
        include_phrases=body.includePhrases,
        exclude_phrases=body.excludePhrases,
        is_active=body.isActive,
    )
    return SpeechTagDto(**item)


@router.delete("/transcription/tags/{tag_id}")
async def delete_transcription_tag_endpoint(
    tag_id: int,
    account_id: Optional[int] = Query(None),
    accountId: Optional[int] = Query(None),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can manage speech tags")
    target_account_id = _resolve_required_account_id(user, account_id if account_id is not None else accountId)
    await require_module_access_async(session, target_account_id, user, "transcription")
    await delete_speech_tag(session, target_account_id, tag_id)
    return {"ok": True}


@router.post("/transcription/tags/retag")
async def retag_transcription_tags_endpoint(
    account_id: Optional[int] = Query(None),
    accountId: Optional[int] = Query(None),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can retag calls")
    target_account_id = _resolve_required_account_id(user, account_id if account_id is not None else accountId)
    await require_module_access_async(session, target_account_id, user, "transcription")
    stats = await retag_account_transcripts(session, target_account_id)
    return {"ok": True, **stats}
