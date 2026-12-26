from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.jsonb_utils import clamp_int, merge_jsonb_column, parse_json_dict
from app.core.module_access import parse_module_settings
from app.core.openai_client import normalize_ai_provider
from app.models import Account, CustomFieldDefinition
from app.modules.call_pins.service import (
    SUPPORTED_LEAD_CUSTOM_FIELD_TYPES,
    VALID_LEAD_FIELD_POLICIES,
    VALID_SYSTEM_LEAD_FIELDS,
    _get_effective_model,
    _get_template_fields,
    ensure_webhook_secret,
    normalize_input_source,
    normalize_output_language,
    serialize_lead_fields_config,
)


async def load_supported_custom_fields(
    session: AsyncSession,
    account_id: int,
) -> List[CustomFieldDefinition]:
    """Loads non-archived custom field definitions supported by Call Pins."""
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


def normalize_lead_fields_config_input(
    raw_cfg: Any,
    valid_custom_fields_map: Optional[Dict[int, CustomFieldDefinition]] = None,
) -> Dict[str, Any]:
    """Validates and normalizes leadFieldsConfig payload into snake_case JSONB format."""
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

        target_type = str(
            r.get("targetType") if r.get("targetType") is not None else (r.get("target_type") or "")
        ).strip().lower()
        if target_type not in ("system", "custom"):
            raise HTTPException(
                status_code=400,
                detail=f"Invalid target_type '{target_type}' for rule '{rule_id}'",
            )

        system_field: Optional[str] = None
        field_id: Optional[int] = None
        field_type = str(
            r.get("fieldType") if r.get("fieldType") is not None else (r.get("field_type") or "text")
        ).strip().lower()
        field_name = str(
            r.get("fieldName") if r.get("fieldName") is not None else (r.get("field_name") or "")
        ).strip()[:120]

        if target_type == "system":
            system_field = str(
                r.get("systemField") if r.get("systemField") is not None else (r.get("system_field") or "")
            ).strip().lower()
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


def parse_call_pins_settings(raw: Any) -> Dict[str, Any]:
    """Parses accounts.call_pins_settings JSONB with safe normalized defaults."""
    cfg = parse_json_dict(raw)
    is_enabled, vis = parse_module_settings(cfg)
    raw_min = cfg.get("min_duration_sec")
    min_dur = clamp_int(raw_min or 30, 30, 5, 3600)
    disabled_pipeline_ids = [
        int(x)
        for x in (cfg.get("disabled_pipeline_ids") or [])
        if not isinstance(x, bool) and str(x).isdigit()
    ]
    return {
        "is_enabled": is_enabled,
        "visibility_level": vis,
        "auto_post_to_crm": bool(cfg.get("auto_post_to_crm", True)),
        "output_language": normalize_output_language(cfg.get("output_language")),
        "input_source": normalize_input_source(cfg.get("input_source")),
        "ai_provider": normalize_ai_provider(cfg.get("ai_provider")),
        "ai_model": str(cfg.get("ai_model") or ""),
        "min_duration_sec": min_dur,
        "disabled_pipeline_ids": disabled_pipeline_ids,
        "template_fields": _get_template_fields(cfg),
        "lead_fields_config": serialize_lead_fields_config(cfg),
        "system_prompt": cfg.get("system_prompt"),
        "started_at": cfg.get("activated_at") or cfg.get("started_at"),
    }


def serialize_call_pins_admin_fields(
    raw: Any,
    *,
    account_ai_model: Optional[str] = None,
    has_webhook_secret: bool = False,
) -> Dict[str, Any]:
    """Serializes Call Pins settings into camelCase admin API fields."""
    cfg = parse_json_dict(raw)
    s = parse_call_pins_settings(cfg)
    effective_model = _get_effective_model(SimpleNamespace(ai_model=account_ai_model), cfg)
    return {
        "callPinsEnabled": s["is_enabled"],
        "callPinsVisibility": s["visibility_level"],
        "callPinsInputSource": s["input_source"],
        "callPinsAiProvider": s["ai_provider"],
        "callPinsMinDurationSec": s["min_duration_sec"],
        "callPinsAiModel": s["ai_model"],
        "callPinsEffectiveAiModel": effective_model,
        "hasWebhookSecret": bool(has_webhook_secret),
        "callPinsAutoPostToCrm": s["auto_post_to_crm"],
        "callPinsOutputLanguage": s["output_language"],
        "callPinsDisabledPipelineIds": s["disabled_pipeline_ids"],
        "callPinsTemplateFields": s["template_fields"],
        "callPinsLeadFieldsConfig": s["lead_fields_config"],
        "callPinsSystemPrompt": s["system_prompt"],
        "callPinsStartedAt": s["started_at"],
    }


def build_call_pins_settings_patch(
    current_raw: Any,
    *,
    has_openai_token: bool,
    transcription_enabled: bool,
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
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Validates and builds a partial patch dict for accounts.call_pins_settings JSONB."""
    cur = parse_json_dict(current_raw)
    ts = now_utc or datetime.now(timezone.utc)
    patch: Dict[str, Any] = {}

    if is_enabled is not None:
        if is_enabled and not cur.get("is_enabled", False):
            ts_iso = ts.isoformat()
            patch["activated_at"] = ts_iso
            patch["started_at"] = ts_iso
        patch["is_enabled"] = is_enabled
    if visibility_level is not None:
        patch["visibility_level"] = clamp_int(visibility_level, 1, 1, 3)
    if auto_post_to_crm is not None:
        patch["auto_post_to_crm"] = auto_post_to_crm
    if output_language is not None:
        patch["output_language"] = normalize_output_language(output_language)
    if input_source is not None:
        norm_input_source = str(input_source).strip().lower()
        if norm_input_source not in ("audio", "transcript"):
            raise HTTPException(
                status_code=400,
                detail="Invalid input_source. Allowed values: 'audio', 'transcript'",
            )
        if norm_input_source == "transcript" and not transcription_enabled:
            raise HTTPException(
                status_code=400,
                detail="Transcription module must be enabled before switching input_source to 'transcript'",
            )
        patch["input_source"] = norm_input_source

    effective_input_source = normalize_input_source(
        patch["input_source"] if "input_source" in patch else cur.get("input_source")
    )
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
            if not has_openai_token:
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI API key must be configured first",
                )
        patch["ai_provider"] = norm_provider
    elif input_source is not None and effective_input_source == "audio":
        patch["ai_provider"] = "gemini"

    if ai_model is not None:
        patch["ai_model"] = ai_model.strip() or None
    if min_duration_sec is not None:
        patch["min_duration_sec"] = clamp_int(min_duration_sec, 30, 5, 3600)
    if disabled_pipeline_ids is not None:
        coerced: list[int] = []
        for x in disabled_pipeline_ids:
            if isinstance(x, bool):
                continue
            s = str(x).strip()
            if s.isdigit():
                coerced.append(int(s))
        patch["disabled_pipeline_ids"] = coerced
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
        patch["template_fields"] = cleaned_fields
    if lead_fields_config is not None:
        patch["lead_fields_config"] = normalize_lead_fields_config_input(
            lead_fields_config,
            valid_custom_fields_map=valid_custom_fields_map,
        )
    if system_prompt is not None:
        patch["system_prompt"] = system_prompt.strip() or None

    return patch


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
    """Applies partial updates to acc.call_pins_settings ORM attribute (prefer merge_jsonb_column in async routes)."""
    patch = build_call_pins_settings_patch(
        acc.call_pins_settings,
        has_openai_token=bool(acc.openai_encrypted_token),
        transcription_enabled=bool(parse_json_dict(acc.transcription_settings).get("is_enabled")),
        is_enabled=is_enabled,
        visibility_level=visibility_level,
        auto_post_to_crm=auto_post_to_crm,
        output_language=output_language,
        input_source=input_source,
        ai_provider=ai_provider,
        ai_model=ai_model,
        min_duration_sec=min_duration_sec,
        disabled_pipeline_ids=disabled_pipeline_ids,
        template_fields=template_fields,
        lead_fields_config=lead_fields_config,
        valid_custom_fields_map=valid_custom_fields_map,
        system_prompt=system_prompt,
        now_utc=now_utc,
    )
    if patch:
        cfg = dict(parse_json_dict(acc.call_pins_settings))
        cfg.update(patch)
        acc.call_pins_settings = cfg
        flag_modified(acc, "call_pins_settings")

    if regenerate_secret or (is_enabled and not str(acc.webhook_secret or "").strip()):
        ensure_webhook_secret(acc, force_regenerate=regenerate_secret)

    return dict(parse_json_dict(acc.call_pins_settings))


async def strip_legacy_webhook_secret_atomic(db: AsyncSession, account_id: int) -> None:
    """Atomically removes legacy webhook_secret key from accounts.call_pins_settings."""
    await merge_jsonb_column(
        db,
        "accounts",
        "call_pins_settings",
        account_id,
        remove_keys=("webhook_secret",),
    )
