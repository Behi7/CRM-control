import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import desc, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.jsonb_utils import merge_jsonb_column, parse_json_dict
from app.core.module_access import require_module_access_async
from app.core.security import get_current_user
from app.models import Account, CallPin, CustomFieldDefinition, Lead, LeadTag, QcCallEvaluation
from app.modules.call_pins.schemas import (
    CallPinFieldOptionDto,
    CallPinLeadFieldsConfigDto,
    CallPinListResponseDto,
    CallPinPresetDto,
    CallPinsSettingsDto,
    GeneratePinRequestDto,
    GeneratePinResponseDto,
    PushPinFieldsRequestDto,
    PushPinFieldsResponseDto,
    PushPinResponseDto,
    UpdateCallPinsSettingsDto,
)
from app.modules.call_pins.service import (
    NICHE_PRESETS,
    _get_effective_model,
    generate_pin_for_call,
    push_pin_fields_to_crm,
    push_pin_to_crm,
    serialize_pin,
    serialize_pins_batch,
)
from app.modules.call_pins.settings import (
    apply_call_pins_settings_update,
    build_call_pins_settings_patch,
    load_supported_custom_fields,
    normalize_lead_fields_config_input,
    parse_call_pins_settings,
)

router = APIRouter(tags=["Call Pins"])


def check_account_access(user: dict, account_id: int) -> None:
    if user.get("role") != "admin" and user.get("accountId") != account_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")


def _parse_date_param(raw: Optional[str], end_of_day: bool = False) -> Optional[datetime]:
    if not raw:
        return None
    s = str(raw).strip()
    if not s:
        return None
    try:
        if "T" in s:
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        else:
            time_part = "23:59:59.999999+00:00" if end_of_day else "00:00:00+00:00"
            dt = datetime.fromisoformat(f"{s}T{time_part}")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        return dt
    except Exception:
        return None


def _parse_int_ids(raw: Optional[str]) -> List[int]:
    if not raw:
        return []
    result: List[int] = []
    for part in raw.split(","):
        s = part.strip()
        if s.isdigit():
            val = int(s)
            if val > 0:
                result.append(val)
    return result


def _parse_str_list(raw: Optional[str]) -> List[str]:
    if not raw:
        return []
    return [s for part in raw.split(",") if (s := part.strip().lower()) and s != "all"]


_WEBHOOK_HOST_RE = re.compile(r"^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$")


def _build_webhook_url(request: Request, account_id: int, secret: str) -> str:
    raw_proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",", 1)[0].strip().lower()
    proto = raw_proto if raw_proto in ("https", "http") else "https"
    raw_host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",", 1)[0].strip()
    if _WEBHOOK_HOST_RE.match(raw_host):
        host = raw_host
    else:
        fallback_host = (request.url.netloc or "").strip()
        host = fallback_host if _WEBHOOK_HOST_RE.match(fallback_host) else "localhost"
    return f"{proto}://{host}/webhooks/amocrm/{account_id}/{secret}"


async def _load_available_lead_fields(
    session: AsyncSession,
    account_id: int,
) -> List[CallPinFieldOptionDto]:
    options: List[CallPinFieldOptionDto] = [
        CallPinFieldOptionDto(
            targetType="system",
            systemField="name",
            fieldId=None,
            name="Название сделки",
            code="NAME",
            fieldType="text",
            enums=None,
        ),
        CallPinFieldOptionDto(
            targetType="system",
            systemField="price",
            fieldId=None,
            name="Бюджет",
            code="PRICE",
            fieldType="numeric",
            enums=None,
        ),
    ]
    cfs = await load_supported_custom_fields(session, account_id)
    for cf in cfs:
        options.append(
            CallPinFieldOptionDto(
                targetType="custom",
                systemField=None,
                fieldId=int(cf.external_id),
                name=cf.name,
                code=cf.code,
                fieldType=cf.field_type,
                enums=cf.enums if isinstance(cf.enums, list) else None,
            )
        )
    return options


def _serialize_settings(
    request: Request,
    acc: Account,
    is_admin: bool,
    available_lead_fields: Optional[List[CallPinFieldOptionDto]] = None,
) -> CallPinsSettingsDto:
    cfg = parse_json_dict(acc.call_pins_settings)
    s = parse_call_pins_settings(cfg)
    secret = str(acc.webhook_secret or "").strip()
    webhook_url = _build_webhook_url(request, acc.id, secret) if (is_admin and secret) else None
    return CallPinsSettingsDto(
        accountId=acc.id,
        isEnabled=s["is_enabled"],
        visibilityLevel=s["visibility_level"],
        autoPostToCrm=s["auto_post_to_crm"],
        outputLanguage=s["output_language"],
        inputSource=s["input_source"],
        aiProvider=s["ai_provider"],
        aiModel=s["ai_model"],
        effectiveAiModel=_get_effective_model(acc, cfg),
        minDurationSec=s["min_duration_sec"],
        disabledPipelineIds=s["disabled_pipeline_ids"],
        templateFields=s["template_fields"],
        presets=[CallPinPresetDto(**p) for p in NICHE_PRESETS],
        leadFieldsConfig=CallPinLeadFieldsConfigDto(**s["lead_fields_config"]),
        availableLeadFields=available_lead_fields or [],
        systemPrompt=s["system_prompt"],
        startedAt=s["started_at"],
        webhookUrl=webhook_url,
        hasWebhookSecret=bool(secret),
    )


@router.get("/accounts/{account_id}/call-pins/settings", response_model=CallPinsSettingsDto)
async def get_call_pins_settings(
    account_id: int,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    acc, _, _ = await require_module_access_async(session, account_id, user, "call_pins")
    is_admin = user.get("role") == "admin"
    if is_admin and not str(acc.webhook_secret or "").strip():
        candidate = secrets.token_urlsafe(24)
        await session.execute(
            text("""
                UPDATE accounts
                SET webhook_secret = :secret
                WHERE id = :account_id
                  AND (webhook_secret IS NULL OR btrim(webhook_secret) = '')
            """),
            {"secret": candidate, "account_id": acc.id},
        )
        await session.commit()
        refreshed_secret = (
            await session.execute(select(Account.webhook_secret).where(Account.id == acc.id))
        ).scalar_one_or_none()
        acc.webhook_secret = refreshed_secret
    available_fields = await _load_available_lead_fields(session, acc.id)
    return _serialize_settings(request, acc, is_admin, available_lead_fields=available_fields)


@router.patch("/accounts/{account_id}/call-pins/settings", response_model=CallPinsSettingsDto)
async def update_call_pins_settings(
    account_id: int,
    dto: UpdateCallPinsSettingsDto,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    is_admin = user.get("role") == "admin"
    if not is_admin:
        if (
            dto.isEnabled is not None
            or dto.visibilityLevel is not None
            or dto.inputSource is not None
            or dto.aiProvider is not None
            or dto.aiModel is not None
            or dto.minDurationSec is not None
            or bool(dto.regenerateSecret)
        ):
            raise HTTPException(
                status_code=403,
                detail="Only admin can modify system call pins settings",
            )
    acc, _, _ = await require_module_access_async(session, account_id, user, "call_pins")

    valid_cf_map: Optional[Dict[int, CustomFieldDefinition]] = None
    if dto.leadFieldsConfig is not None:
        cfs = await load_supported_custom_fields(session, acc.id)
        valid_cf_map = {int(cf.external_id): cf for cf in cfs}

    pins_patch = build_call_pins_settings_patch(
        acc.call_pins_settings,
        has_openai_token=bool(acc.openai_encrypted_token),
        transcription_enabled=bool(parse_json_dict(acc.transcription_settings).get("is_enabled")),
        is_enabled=dto.isEnabled,
        visibility_level=dto.visibilityLevel,
        auto_post_to_crm=dto.autoPostToCrm,
        output_language=dto.outputLanguage,
        input_source=dto.inputSource,
        ai_provider=dto.aiProvider,
        ai_model=dto.aiModel,
        min_duration_sec=dto.minDurationSec,
        disabled_pipeline_ids=dto.disabledPipelineIds,
        template_fields=dto.templateFields,
        lead_fields_config=dto.leadFieldsConfig,
        valid_custom_fields_map=valid_cf_map,
        system_prompt=dto.systemPrompt,
    )

    if dto.regenerateSecret or (dto.isEnabled and not str(acc.webhook_secret or "").strip()):
        acc.webhook_secret = secrets.token_urlsafe(24)

    pins_remove_keys = (
        ("webhook_secret",)
        if str(acc.webhook_secret or "").strip()
        and "webhook_secret" in parse_json_dict(acc.call_pins_settings)
        else ()
    )

    await merge_jsonb_column(
        session,
        "accounts",
        "call_pins_settings",
        acc.id,
        pins_patch,
        remove_keys=pins_remove_keys,
    )
    await session.commit()
    await session.refresh(acc)
    available_fields = await _load_available_lead_fields(session, acc.id)
    return _serialize_settings(request, acc, is_admin=is_admin, available_lead_fields=available_fields)


@router.get("/accounts/{account_id}/call-pins/list", response_model=CallPinListResponseDto)
async def list_call_pins(
    account_id: int,
    status: Optional[str] = Query(None),
    lead_id: Optional[int] = Query(None, alias="leadId"),
    search: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None, alias="dateFrom"),
    date_to: Optional[str] = Query(None, alias="dateTo"),
    pipeline_id: Optional[int] = Query(None, alias="pipelineId"),
    managers: Optional[str] = Query(None),
    deal_status: Optional[str] = Query(None, alias="dealStatus"),
    tags: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100, alias="pageSize"),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    await require_module_access_async(session, account_id, user, "call_pins")

    filters = [CallPin.account_id == account_id]
    if status and status != "all":
        filters.append(CallPin.status == status)
    if lead_id is not None:
        filters.append(CallPin.lead_id == lead_id)

    pin_dt = func.coalesce(QcCallEvaluation.call_date, CallPin.created_at)
    dt_from = _parse_date_param(date_from, end_of_day=False)
    dt_to = _parse_date_param(date_to, end_of_day=True)
    if dt_from is not None:
        filters.append(pin_dt >= dt_from)
    if dt_to is not None:
        filters.append(pin_dt <= dt_to)
    if pipeline_id is not None:
        filters.append(
            or_(QcCallEvaluation.pipeline_id == pipeline_id, Lead.pipeline_id == pipeline_id)
        )
    manager_ids = _parse_int_ids(managers)
    if manager_ids:
        filters.append(
            func.coalesce(QcCallEvaluation.amo_user_id, Lead.responsible_user_id).in_(manager_ids)
        )
    statuses = _parse_str_list(deal_status)
    if statuses:
        filters.append(Lead.status.in_(statuses))
    tag_ids = _parse_int_ids(tags)
    if tag_ids:
        filters.append(Lead.id.in_(select(LeadTag.lead_id).where(LeadTag.tag_id.in_(tag_ids))))

    if search and search.strip():
        q = f"%{search.strip()}%"
        filters.append(
            or_(
                CallPin.title.ilike(q),
                CallPin.lead_external_id.ilike(q),
                CallPin.external_call_id.ilike(q),
                CallPin.formatted_note.ilike(q),
                Lead.name.ilike(q),
                QcCallEvaluation.phone.ilike(q),
            )
        )

    total = int(
        (
            await session.execute(
                select(func.count(CallPin.id))
                .select_from(CallPin)
                .outerjoin(QcCallEvaluation, CallPin.call_id == QcCallEvaluation.id)
                .outerjoin(Lead, CallPin.lead_id == Lead.id)
                .where(*filters)
            )
        ).scalar()
        or 0
    )
    rows = (
        await session.execute(
            select(CallPin)
            .outerjoin(QcCallEvaluation, CallPin.call_id == QcCallEvaluation.id)
            .outerjoin(Lead, CallPin.lead_id == Lead.id)
            .where(*filters)
            .order_by(desc(CallPin.created_at), desc(CallPin.id))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).scalars().all()

    items = await serialize_pins_batch(session, list(rows))
    return CallPinListResponseDto(items=items, total=total, page=page, pageSize=page_size)


@router.post("/accounts/{account_id}/call-pins/calls/{call_id}/generate", response_model=GeneratePinResponseDto)
async def generate_call_pin_endpoint(
    account_id: int,
    call_id: int,
    body: GeneratePinRequestDto = GeneratePinRequestDto(),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can generate call summaries")
    await require_module_access_async(session, account_id, user, "call_pins")

    pin, outbox = await generate_pin_for_call(
        session,
        call_id,
        account_id=account_id,
        force=body.force,
        auto_post_override=body.autoPost,
    )
    item = await serialize_pin(session, pin)
    return GeneratePinResponseDto(
        ok=pin.status in ("completed", "skipped"),
        pin=item,
        outboxId=outbox.id if outbox else pin.outbox_id,
        outboxStatus=outbox.status if outbox else item.get("outboxStatus"),
    )


@router.post("/accounts/{account_id}/call-pins/{pin_id}/push", response_model=PushPinResponseDto)
async def push_call_pin_endpoint(
    account_id: int,
    pin_id: int,
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    await require_module_access_async(session, account_id, user, "call_pins")

    pin, outbox = await push_pin_to_crm(session, account_id, pin_id)
    return PushPinResponseDto(
        ok=True,
        pinId=pin.id,
        outboxId=outbox.id,
        outboxStatus=outbox.status,
    )


@router.post("/accounts/{account_id}/call-pins/{pin_id}/push-fields", response_model=PushPinFieldsResponseDto)
async def push_call_pin_fields_endpoint(
    account_id: int,
    pin_id: int,
    dto: PushPinFieldsRequestDto = PushPinFieldsRequestDto(),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    acc, _, _ = await require_module_access_async(session, account_id, user, "call_pins")

    pin = (
        await session.execute(
            select(CallPin)
            .where(CallPin.id == pin_id, CallPin.account_id == account_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if not pin:
        raise HTTPException(status_code=404, detail="Call pin not found")

    result = await push_pin_fields_to_crm(
        session,
        acc,
        pin,
        force_overwrite=dto.forceOverwrite,
    )
    return PushPinFieldsResponseDto(**result)
