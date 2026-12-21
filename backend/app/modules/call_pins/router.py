from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.database import get_db
from app.core.module_access import parse_module_settings, require_module_access_async
from app.core.security import get_current_user
from app.models import Account, CallPin
from app.modules.call_pins.schemas import (
    CallPinListResponseDto,
    CallPinPresetDto,
    CallPinsSettingsDto,
    GeneratePinRequestDto,
    GeneratePinResponseDto,
    PushPinResponseDto,
    UpdateCallPinsSettingsDto,
)
from app.modules.call_pins.service import (
    NICHE_PRESETS,
    _get_effective_model,
    _get_template_fields,
    ensure_webhook_secret,
    generate_pin_for_call,
    normalize_output_language,
    push_pin_to_crm,
    serialize_pin,
)

router = APIRouter(tags=["Call Pins"])


def check_account_access(user: dict, account_id: int) -> None:
    if user.get("role") != "admin" and user.get("accountId") != account_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")


def _build_webhook_url(request: Request, account_id: int, secret: str) -> str:
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "https"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}/webhooks/amocrm/{account_id}/{secret}"


def _serialize_settings(request: Request, acc: Account, is_admin: bool) -> CallPinsSettingsDto:
    cfg = dict(acc.call_pins_settings or {})
    is_enabled, vis = parse_module_settings(cfg)
    secret = str(cfg.get("webhook_secret") or "").strip()
    webhook_url = _build_webhook_url(request, acc.id, secret) if (is_admin and secret) else None
    return CallPinsSettingsDto(
        accountId=acc.id,
        isEnabled=is_enabled,
        visibilityLevel=vis,
        autoPostToCrm=bool(cfg.get("auto_post_to_crm", True)),
        outputLanguage=normalize_output_language(cfg.get("output_language")),
        aiModel=str(cfg.get("ai_model") or ""),
        effectiveAiModel=_get_effective_model(acc, cfg),
        minDurationSec=int(cfg.get("min_duration_sec") or 30),
        disabledPipelineIds=[int(x) for x in (cfg.get("disabled_pipeline_ids") or []) if str(x).isdigit()],
        templateFields=_get_template_fields(cfg),
        presets=[CallPinPresetDto(**p) for p in NICHE_PRESETS],
        systemPrompt=cfg.get("system_prompt"),
        startedAt=cfg.get("started_at"),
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
    if is_admin and not (acc.call_pins_settings or {}).get("webhook_secret"):
        ensure_webhook_secret(acc)
        await session.commit()
    return _serialize_settings(request, acc, is_admin)


@router.patch("/accounts/{account_id}/call-pins/settings", response_model=CallPinsSettingsDto)
async def update_call_pins_settings(
    account_id: int,
    dto: UpdateCallPinsSettingsDto,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can update call pins settings")

    acc = (await session.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    cfg = dict(acc.call_pins_settings or {})
    if dto.isEnabled is not None:
        if dto.isEnabled and not cfg.get("is_enabled", False):
            cfg["started_at"] = datetime.now(timezone.utc).isoformat()
        cfg["is_enabled"] = dto.isEnabled
    if dto.visibilityLevel is not None:
        cfg["visibility_level"] = max(1, min(3, dto.visibilityLevel))
    if dto.autoPostToCrm is not None:
        cfg["auto_post_to_crm"] = dto.autoPostToCrm
    if dto.outputLanguage is not None:
        cfg["output_language"] = normalize_output_language(dto.outputLanguage)
    if dto.aiModel is not None:
        cfg["ai_model"] = dto.aiModel.strip() or None
    if dto.minDurationSec is not None:
        cfg["min_duration_sec"] = max(5, dto.minDurationSec)
    if dto.disabledPipelineIds is not None:
        cfg["disabled_pipeline_ids"] = dto.disabledPipelineIds
    if dto.templateFields is not None:
        cfg["template_fields"] = [
            {
                "key": str(f["key"]).strip(),
                "label": str(f["label"]).strip(),
                "instruction": str(f.get("instruction") or "").strip(),
            }
            for f in dto.templateFields
            if isinstance(f, dict) and f.get("key") and f.get("label")
        ]
    if dto.systemPrompt is not None:
        cfg["system_prompt"] = dto.systemPrompt.strip() or None

    acc.call_pins_settings = cfg
    flag_modified(acc, "call_pins_settings")

    if dto.regenerateSecret or (dto.isEnabled and not cfg.get("webhook_secret")):
        ensure_webhook_secret(acc, force_regenerate=bool(dto.regenerateSecret))

    await session.commit()
    return _serialize_settings(request, acc, is_admin=True)


@router.get("/accounts/{account_id}/call-pins/list", response_model=CallPinListResponseDto)
async def list_call_pins(
    account_id: int,
    status: Optional[str] = Query(None),
    lead_id: Optional[int] = Query(None, alias="leadId"),
    search: Optional[str] = Query(None),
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
    if search and search.strip():
        q = f"%{search.strip()}%"
        filters.append(
            or_(
                CallPin.title.ilike(q),
                CallPin.lead_external_id.ilike(q),
                CallPin.external_call_id.ilike(q),
                CallPin.formatted_note.ilike(q),
            )
        )

    total = int(
        (await session.execute(select(func.count(CallPin.id)).where(*filters))).scalar() or 0
    )
    rows = (
        await session.execute(
            select(CallPin)
            .where(*filters)
            .order_by(desc(CallPin.created_at), desc(CallPin.id))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).scalars().all()

    items = [await serialize_pin(session, p) for p in rows]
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
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can push call summaries to CRM")
    await require_module_access_async(session, account_id, user, "call_pins")

    pin, outbox = await push_pin_to_crm(session, account_id, pin_id)
    return PushPinResponseDto(
        ok=True,
        pinId=pin.id,
        outboxId=outbox.id,
        outboxStatus=outbox.status,
    )
