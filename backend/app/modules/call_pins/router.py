import re
import secrets
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import desc, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.database import get_db
from app.core.module_access import parse_module_settings, require_module_access_async
from app.core.openai_client import normalize_ai_provider
from app.core.security import get_current_user
from app.models import Account, CallPin
from app.modules.call_pins.schemas import (
    BuildCallPinSemanticTreeDto,
    CallPinListResponseDto,
    CallPinPresetDto,
    CallPinsSettingsDto,
    GeneratePinRequestDto,
    GeneratePinResponseDto,
    PushPinResponseDto,
    UpdateCallPinsSettingsDto,
)
from app.core.semantic_clusters import (
    SemanticClusterError,
    build_semantic_tree,
    get_latest_semantic_tree,
)
from app.modules.call_pins.service import (
    NICHE_PRESETS,
    _get_effective_model,
    _get_template_fields,
    ensure_webhook_secret,
    generate_pin_for_call,
    normalize_input_source,
    normalize_output_language,
    push_pin_to_crm,
    serialize_pin,
    serialize_pins_batch,
)

router = APIRouter(tags=["Call Pins"])


def check_account_access(user: dict, account_id: int) -> None:
    if user.get("role") != "admin" and user.get("accountId") != account_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")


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


def _serialize_settings(request: Request, acc: Account, is_admin: bool) -> CallPinsSettingsDto:
    cfg = dict(acc.call_pins_settings or {})
    is_enabled, vis = parse_module_settings(cfg)
    secret = str(acc.webhook_secret or "").strip()
    webhook_url = _build_webhook_url(request, acc.id, secret) if (is_admin and secret) else None
    return CallPinsSettingsDto(
        accountId=acc.id,
        isEnabled=is_enabled,
        visibilityLevel=vis,
        autoPostToCrm=bool(cfg.get("auto_post_to_crm", True)),
        outputLanguage=normalize_output_language(cfg.get("output_language")),
        inputSource=normalize_input_source(cfg.get("input_source")),
        aiProvider=normalize_ai_provider(cfg.get("ai_provider")),
        aiModel=str(cfg.get("ai_model") or ""),
        effectiveAiModel=_get_effective_model(acc, cfg),
        minDurationSec=int(cfg.get("min_duration_sec") or 30),
        disabledPipelineIds=[int(x) for x in (cfg.get("disabled_pipeline_ids") or []) if str(x).isdigit()],
        templateFields=_get_template_fields(cfg),
        presets=[CallPinPresetDto(**p) for p in NICHE_PRESETS],
        systemPrompt=cfg.get("system_prompt"),
        startedAt=cfg.get("activated_at") or cfg.get("started_at"),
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
    return _serialize_settings(request, acc, is_admin)


def apply_call_pins_settings_update(
    acc: Account,
    *,
    is_enabled: Optional[bool] = None,
    visibility_level: Optional[int] = None,
    auto_post_to_crm: Optional[bool] = None,
    output_language: Optional[str] = None,
    input_source: Optional[str] = None,
    ai_provider: Optional[str] = None,
    ai_model: Optional[str] = None,
    min_duration_sec: Optional[int] = None,
    disabled_pipeline_ids: Optional[list[int]] = None,
    template_fields: Optional[list[dict]] = None,
    system_prompt: Optional[str] = None,
    regenerate_secret: bool = False,
    now_utc: Optional[datetime] = None,
) -> dict:
    """Applies partial updates to acc.call_pins_settings while preserving untouched fields."""
    cfg = dict(acc.call_pins_settings or {})
    ts = now_utc or datetime.now(timezone.utc)

    if is_enabled is not None:
        if is_enabled and not cfg.get("is_enabled", False):
            ts_iso = ts.isoformat()
            cfg["activated_at"] = ts_iso
            cfg["started_at"] = ts_iso
        cfg["is_enabled"] = is_enabled
    if visibility_level is not None:
        cfg["visibility_level"] = max(1, min(3, visibility_level))
    if auto_post_to_crm is not None:
        cfg["auto_post_to_crm"] = auto_post_to_crm
    if output_language is not None:
        cfg["output_language"] = normalize_output_language(output_language)
    if input_source is not None:
        norm_input_source = str(input_source).strip().lower()
        if norm_input_source not in ("audio", "transcript"):
            raise HTTPException(
                status_code=400,
                detail="Invalid input_source. Allowed values: 'audio', 'transcript'",
            )
        if norm_input_source == "transcript":
            if not bool((acc.transcription_settings or {}).get("is_enabled")):
                raise HTTPException(
                    status_code=400,
                    detail="Transcription module must be enabled before switching input_source to 'transcript'",
                )
        cfg["input_source"] = norm_input_source

    effective_input_source = normalize_input_source(cfg.get("input_source"))
    if ai_provider is not None:
        norm_provider = str(ai_provider).strip().lower()
        if norm_provider not in ("gemini", "openai"):
            raise HTTPException(
                status_code=400,
                detail="Invalid ai_provider. Allowed values: 'gemini', 'openai'",
            )
        if norm_provider == "openai":
            if effective_input_source != "transcript":
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI (GPT) provider is supported only in 'transcript' mode",
                )
            if not acc.openai_encrypted_token:
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI API key must be configured first",
                )
        cfg["ai_provider"] = norm_provider
    elif input_source is not None and effective_input_source == "audio":
        cfg["ai_provider"] = "gemini"

    if ai_model is not None:
        cfg["ai_model"] = ai_model.strip() or None
    if min_duration_sec is not None:
        cfg["min_duration_sec"] = max(5, min(3600, int(min_duration_sec)))
    if disabled_pipeline_ids is not None:
        coerced: list[int] = []
        for x in disabled_pipeline_ids:
            if isinstance(x, bool):
                continue
            s = str(x).strip()
            if s.isdigit():
                coerced.append(int(s))
        cfg["disabled_pipeline_ids"] = coerced
    if template_fields is not None:
        cleaned_fields: list[dict[str, str]] = []
        seen_keys: set[str] = set()
        for f in template_fields:
            if not isinstance(f, dict):
                continue
            key = "_".join(str(f.get("key") or "").strip().split()).lower()
            label = str(f.get("label") or "").strip()[:80]
            if not key or not label or key in seen_keys:
                continue
            seen_keys.add(key)
            cleaned_fields.append(
                {
                    "key": key,
                    "label": label,
                    "instruction": str(f.get("instruction") or "").strip()[:300],
                }
            )
            if len(cleaned_fields) >= 20:
                break
        if not cleaned_fields:
            raise HTTPException(
                status_code=400,
                detail="At least one valid template field is required",
            )
        cfg["template_fields"] = cleaned_fields
    if system_prompt is not None:
        cfg["system_prompt"] = system_prompt.strip() or None

    acc.call_pins_settings = cfg
    flag_modified(acc, "call_pins_settings")

    if regenerate_secret or (is_enabled and not str(acc.webhook_secret or "").strip()):
        ensure_webhook_secret(acc, force_regenerate=regenerate_secret)

    return dict(acc.call_pins_settings or {})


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

    apply_call_pins_settings_update(
        acc,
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
        system_prompt=dto.systemPrompt,
        regenerate_secret=bool(dto.regenerateSecret),
    )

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


_ALLOWED_CALL_PIN_SOURCE_TYPES = ("call_pins_objections", "call_pins_request")


def _parse_ids_list(ids_str: Optional[str]) -> List[int]:
    if not ids_str:
        return []
    return [int(x.strip()) for x in ids_str.split(",") if x.strip().isdigit()]


@router.get("/accounts/{account_id}/call-pins/semantic-tree")
async def get_call_pins_semantic_tree(
    account_id: int,
    sourceType: str = Query(default="call_pins_objections"),
    periodDays: Optional[int] = Query(default=None),
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    pipelineId: Optional[int] = Query(default=None),
    managers: Optional[str] = Query(default=None),
    dealStatus: Optional[str] = Query(default=None),
    tags: Optional[str] = Query(default=None),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    await require_module_access_async(session, account_id, user, "call_pins")
    norm_source = str(sourceType or "").strip().lower()
    if norm_source not in _ALLOWED_CALL_PIN_SOURCE_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"sourceType must be one of: {', '.join(_ALLOWED_CALL_PIN_SOURCE_TYPES)}",
        )
    try:
        return await get_latest_semantic_tree(
            session,
            account_id=account_id,
            source_type=norm_source,
            period_days=periodDays,
            date_from=dateFrom,
            date_to=dateTo,
            pipeline_id=pipelineId,
            manager_ids=_parse_ids_list(managers) or None,
            deal_status=dealStatus,
            tag_ids=_parse_ids_list(tags) or None,
        )
    except SemanticClusterError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/accounts/{account_id}/call-pins/semantic-tree/build")
async def build_call_pins_semantic_tree(
    account_id: int,
    dto: BuildCallPinSemanticTreeDto = BuildCallPinSemanticTreeDto(),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can build semantic tree")
    await require_module_access_async(session, account_id, user, "call_pins")
    norm_source = str(dto.sourceType or "").strip().lower()
    if norm_source not in _ALLOWED_CALL_PIN_SOURCE_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"sourceType must be one of: {', '.join(_ALLOWED_CALL_PIN_SOURCE_TYPES)}",
        )
    try:
        return await build_semantic_tree(
            session,
            account_id=account_id,
            source_type=norm_source,
            period_days=dto.periodDays,
            date_from=dto.dateFrom,
            date_to=dto.dateTo,
            pipeline_id=dto.pipelineId,
            manager_ids=dto.managers,
            deal_status=dto.dealStatus,
            tag_ids=dto.tags,
            provider=dto.provider,
            lang=dto.lang,
        )
    except SemanticClusterError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))
