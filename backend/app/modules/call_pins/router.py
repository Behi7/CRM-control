import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import desc, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.database import get_db
from app.core.module_access import parse_module_settings, require_module_access_async
from app.core.openai_client import normalize_ai_provider
from app.core.security import get_current_user
from app.models import Account, CallPin, CustomFieldDefinition
from app.modules.call_pins.schemas import (
    BuildCallPinSemanticTreeDto,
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
from app.core.semantic_clusters import (
    SemanticClusterError,
    build_semantic_tree,
    get_latest_semantic_tree,
)
from app.modules.call_pins.service import (
    NICHE_PRESETS,
    SUPPORTED_LEAD_CUSTOM_FIELD_TYPES,
    VALID_LEAD_FIELD_POLICIES,
    VALID_SYSTEM_LEAD_FIELDS,
    _get_effective_model,
    _get_template_fields,
    ensure_webhook_secret,
    generate_pin_for_call,
    normalize_input_source,
    normalize_output_language,
    push_pin_fields_to_crm,
    push_pin_to_crm,
    serialize_lead_fields_config,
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


async def _load_supported_custom_fields(
    session: AsyncSession,
    account_id: int,
) -> List[CustomFieldDefinition]:
    rows = (
        await session.execute(
            select(CustomFieldDefinition)
            .where(
                CustomFieldDefinition.account_id == account_id,
                CustomFieldDefinition.is_archived == False,
                CustomFieldDefinition.field_type.in_(SUPPORTED_LEAD_CUSTOM_FIELD_TYPES),
            )
            .order_by(CustomFieldDefinition.sort_order.asc(), CustomFieldDefinition.id.asc())
        )
    ).scalars().all()
    return [cf for cf in rows if cf.external_id and str(cf.external_id).isdigit()]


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
    cfs = await _load_supported_custom_fields(session, account_id)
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


def _normalize_lead_fields_config_input(
    raw_cfg: Any,
    valid_custom_fields_map: Optional[Dict[int, CustomFieldDefinition]] = None,
) -> Dict[str, Any]:
    if hasattr(raw_cfg, "model_dump"):
        data = raw_cfg.model_dump()
    elif isinstance(raw_cfg, dict):
        data = raw_cfg
    else:
        raise HTTPException(status_code=400, detail="leadFieldsConfig must be an object")

    raw_disabled = data.get("disabledPipelineIds")
    if raw_disabled is None:
        raw_disabled = data.get("disabled_pipeline_ids") or []
    disabled_pipes: List[int] = []
    if isinstance(raw_disabled, list):
        for x in raw_disabled:
            if isinstance(x, bool):
                continue
            s = str(x).strip()
            if s.isdigit():
                val = int(s)
                if val not in disabled_pipes:
                    disabled_pipes.append(val)

    raw_rules = data.get("rules") or []
    if not isinstance(raw_rules, list):
        raise HTTPException(status_code=400, detail="leadFieldsConfig.rules must be a list")
    if len(raw_rules) > 20:
        raise HTTPException(status_code=400, detail="Maximum 20 lead field rules allowed")

    cleaned_rules: List[Dict[str, Any]] = []
    seen_targets: set[tuple] = set()
    seen_ids: set[str] = set()

    for idx, r in enumerate(raw_rules):
        if hasattr(r, "model_dump"):
            r = r.model_dump()
        if not isinstance(r, dict):
            raise HTTPException(status_code=400, detail=f"Invalid rule at index {idx}")

        rule_id = str(r.get("id") or "").strip()[:80]
        if not rule_id:
            raise HTTPException(status_code=400, detail=f"Rule at index {idx} is missing id")
        if rule_id in seen_ids:
            raise HTTPException(status_code=400, detail=f"Duplicate rule id: {rule_id}")
        seen_ids.add(rule_id)

        target_type = str(r.get("targetType") if r.get("targetType") is not None else (r.get("target_type") or "")).strip().lower()
        if target_type not in ("system", "custom"):
            raise HTTPException(status_code=400, detail=f"Invalid target_type '{target_type}' for rule '{rule_id}'")

        system_field: Optional[str] = None
        field_id: Optional[int] = None
        field_type = str(r.get("fieldType") if r.get("fieldType") is not None else (r.get("field_type") or "text")).strip().lower()
        field_name = str(r.get("fieldName") if r.get("fieldName") is not None else (r.get("field_name") or "")).strip()[:120]

        if target_type == "system":
            system_field = str(r.get("systemField") if r.get("systemField") is not None else (r.get("system_field") or "")).strip().lower()
            if system_field not in VALID_SYSTEM_LEAD_FIELDS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid system_field '{system_field}' for rule '{rule_id}'. Allowed: name, price",
                )
            field_type = "text" if system_field == "name" else "numeric"
            if not field_name:
                field_name = "Название сделки" if system_field == "name" else "Бюджет"
            target_key: tuple = ("system", system_field)
        else:
            raw_fid = r.get("fieldId") if r.get("fieldId") is not None else r.get("field_id")
            if raw_fid is None or isinstance(raw_fid, bool) or not str(raw_fid).strip().isdigit():
                raise HTTPException(
                    status_code=400,
                    detail=f"Custom field rule '{rule_id}' requires a valid numeric field_id",
                )
            field_id = int(str(raw_fid).strip())
            if valid_custom_fields_map is not None:
                cf = valid_custom_fields_map.get(field_id)
                if not cf or cf.is_archived or cf.field_type not in SUPPORTED_LEAD_CUSTOM_FIELD_TYPES:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Custom field {field_id} is not found, archived, or unsupported",
                    )
                field_type = cf.field_type
                if not field_name:
                    field_name = str(cf.name or "").strip()[:120]
            target_key = ("custom", field_id)

        if target_key in seen_targets:
            raise HTTPException(
                status_code=400,
                detail=f"Duplicate target field in leadFieldsConfig rules: {target_key}",
            )
        seen_targets.add(target_key)

        policy = str(r.get("policy") or "fill_if_empty").strip().lower()
        if policy not in VALID_LEAD_FIELD_POLICIES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid policy '{policy}' for rule '{rule_id}'. Allowed: fill_if_empty, overwrite, append",
            )
        if policy == "append" and (target_type != "custom" or field_type not in ("text", "textarea")):
            raise HTTPException(
                status_code=400,
                detail=f"Policy 'append' is only supported for custom text/textarea fields (rule '{rule_id}', type '{field_type}')",
            )

        sep_raw = r.get("appendSeparator") if "appendSeparator" in r else r.get("append_separator")
        append_separator = (str(sep_raw) if sep_raw is not None else "\n")[:20]
        instruction = str(r.get("instruction") or "").strip()[:400]

        cleaned_rules.append(
            {
                "id": rule_id,
                "enabled": bool(r.get("enabled", True)),
                "target_type": target_type,
                "system_field": system_field,
                "field_id": field_id,
                "field_name": field_name,
                "field_type": field_type,
                "instruction": instruction,
                "policy": policy,
                "append_separator": append_separator,
            }
        )

    auto_apply = data.get("autoApply") if "autoApply" in data else data.get("auto_apply", True)
    only_meaningful = data.get("onlyMeaningful") if "onlyMeaningful" in data else data.get("only_meaningful", True)

    return {
        "enabled": bool(data.get("enabled", False)),
        "auto_apply": bool(auto_apply),
        "only_meaningful": bool(only_meaningful),
        "disabled_pipeline_ids": disabled_pipes,
        "rules": cleaned_rules,
    }


def _serialize_settings(
    request: Request,
    acc: Account,
    is_admin: bool,
    available_lead_fields: Optional[List[CallPinFieldOptionDto]] = None,
) -> CallPinsSettingsDto:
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
        leadFieldsConfig=CallPinLeadFieldsConfigDto(**serialize_lead_fields_config(cfg)),
        availableLeadFields=available_lead_fields or [],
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
    available_fields = await _load_available_lead_fields(session, acc.id)
    return _serialize_settings(request, acc, is_admin, available_lead_fields=available_fields)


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
    lead_fields_config: Optional[Any] = None,
    valid_custom_fields_map: Optional[Dict[int, CustomFieldDefinition]] = None,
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
    if lead_fields_config is not None:
        cfg["lead_fields_config"] = _normalize_lead_fields_config_input(
            lead_fields_config,
            valid_custom_fields_map=valid_custom_fields_map,
        )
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

    valid_cf_map: Optional[Dict[int, CustomFieldDefinition]] = None
    if dto.leadFieldsConfig is not None:
        cfs = await _load_supported_custom_fields(session, acc.id)
        valid_cf_map = {int(cf.external_id): cf for cf in cfs}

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
        lead_fields_config=dto.leadFieldsConfig,
        valid_custom_fields_map=valid_cf_map,
        system_prompt=dto.systemPrompt,
        regenerate_secret=bool(dto.regenerateSecret),
    )

    await session.commit()
    available_fields = await _load_available_lead_fields(session, acc.id)
    return _serialize_settings(request, acc, is_admin=True, available_lead_fields=available_fields)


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


@router.post("/accounts/{account_id}/call-pins/{pin_id}/push-fields", response_model=PushPinFieldsResponseDto)
async def push_call_pin_fields_endpoint(
    account_id: int,
    pin_id: int,
    dto: PushPinFieldsRequestDto = PushPinFieldsRequestDto(),
    session: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    check_account_access(user, account_id)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only admin can push call pin fields to CRM")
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
