from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.jsonb_utils import clamp_int, parse_json_dict
from app.core.module_access import parse_qc_settings
from app.core.openai_client import normalize_ai_provider
from app.core.semantic_clusters import (
    ALLOWED_PERIOD_DAYS,
    normalize_tree_schedule,
    parse_qc_tree_settings,
)
from app.models import Account, QcCallEvaluation, QcSettings


def parse_qc_module_settings(qc: Optional[QcSettings]) -> Dict[str, Any]:
    """Parses QcSettings ORM row with safe normalized defaults."""
    is_enabled, vis = parse_qc_settings(qc)
    tree_cfg = parse_qc_tree_settings(qc)
    return {
        "is_enabled": is_enabled,
        "visibility_level": vis,
        "ai_model": (qc.ai_model or "") if qc else "",
        "ai_provider": normalize_ai_provider(qc.ai_provider if qc else "gemini"),
        "min_duration_sec": qc.min_duration_sec if (qc and qc.min_duration_sec is not None) else 20,
        "max_duration_sec": qc.max_duration_sec if (qc and qc.max_duration_sec is not None) else 600,
        "system_prompt": qc.system_prompt if qc else None,
        "disabled_pipeline_ids": (
            list(qc.disabled_pipeline_ids)
            if (qc and qc.disabled_pipeline_ids is not None)
            else []
        ),
        "input_source": (qc.input_source or "audio") if qc else "audio",
        "tree": tree_cfg,
    }


def serialize_qc_settings_admin_fields(qc: Optional[QcSettings]) -> Dict[str, Any]:
    """Serializes QC and semantic-tree settings into camelCase admin API fields."""
    s = parse_qc_module_settings(qc)
    tree_cfg = s["tree"]
    return {
        "qcEnabled": s["is_enabled"],
        "qcVisibility": s["visibility_level"],
        "qcAiModel": s["ai_model"],
        "qcAiProvider": s["ai_provider"],
        "qcMinDurationSec": s["min_duration_sec"],
        "qcMaxDurationSec": s["max_duration_sec"],
        "qcSystemPrompt": s["system_prompt"],
        "qcDisabledPipelineIds": s["disabled_pipeline_ids"],
        "qcInputSource": s["input_source"],
        "qcTreeEnabled": tree_cfg["is_enabled"],
        "qcTreeAiProvider": tree_cfg["ai_provider"],
        "qcTreeAiModel": tree_cfg["ai_model"] or "",
        "qcTreePeriodDays": tree_cfg["period_days"],
        "qcTreeSchedule": tree_cfg["schedule"],
        "qcTreeLanguage": tree_cfg["language"],
        "qcTreeLastRunAt": tree_cfg["last_run_at"],
    }


def build_qc_tree_settings_patch(
    *,
    has_openai_token: bool,
    tree_enabled: Optional[bool] = None,
    tree_ai_provider: Optional[str] = None,
    tree_ai_model: Optional[str] = None,
    tree_period_days: Optional[int] = None,
    tree_schedule: Optional[str] = None,
    tree_language: Optional[str] = None,
) -> Dict[str, Any]:
    """Validates and builds a partial patch dict for qc_settings.tree_settings JSONB."""
    patch: Dict[str, Any] = {}
    if tree_enabled is not None:
        patch["is_enabled"] = bool(tree_enabled)
    if tree_ai_provider is not None:
        normalized_tree_provider = tree_ai_provider.strip().lower()
        if normalized_tree_provider not in ("gemini", "openai"):
            raise HTTPException(
                status_code=400,
                detail="qcTreeAiProvider must be 'gemini' or 'openai'",
            )
        if normalized_tree_provider == "openai" and not has_openai_token:
            raise HTTPException(
                status_code=400,
                detail="OpenAI API key must be configured first",
            )
        patch["ai_provider"] = normalized_tree_provider
    if tree_ai_model is not None:
        patch["ai_model"] = tree_ai_model.strip() or None
    if tree_period_days is not None:
        if tree_period_days not in ALLOWED_PERIOD_DAYS:
            raise HTTPException(
                status_code=400,
                detail="qcTreePeriodDays must be one of 7, 30, 90",
            )
        patch["period_days"] = int(tree_period_days)
    if tree_schedule is not None:
        normalized_tree_schedule = normalize_tree_schedule(tree_schedule)
        if normalized_tree_schedule is None:
            raise HTTPException(
                status_code=400,
                detail="qcTreeSchedule must be one of 'manual', '1d', '7d', '30d'",
            )
        patch["schedule"] = normalized_tree_schedule
    if tree_language is not None:
        normalized_tree_lang = tree_language.strip().lower()
        if normalized_tree_lang not in ("ru", "uz"):
            raise HTTPException(
                status_code=400,
                detail="qcTreeLanguage must be 'ru' or 'uz'",
            )
        patch["language"] = normalized_tree_lang
    return patch


async def apply_qc_settings_update(
    db: AsyncSession,
    account_id: int,
    qc: QcSettings,
    *,
    account: Optional[Account] = None,
    is_enabled: Optional[bool] = None,
    visibility_level: Optional[int] = None,
    ai_model: Optional[str] = None,
    ai_provider: Optional[str] = None,
    min_duration_sec: Optional[int] = None,
    max_duration_sec: Optional[int] = None,
    system_prompt: Optional[str] = None,
    disabled_pipeline_ids: Optional[List[int]] = None,
    input_source: Optional[str] = None,
    transcription_enabled_override: Optional[bool] = None,
    skip_pending_on_disable: bool = True,
    field_prefix: str = "",
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Applies validated updates to scalar QcSettings columns and pending-call queue guards.

    Does NOT touch qc.tree_settings; persist tree updates separately via
    build_qc_tree_settings_patch() + merge_jsonb_column().
    """
    ts = now_utc or datetime.now(timezone.utc)
    input_source_label = "qcInputSource" if field_prefix else "inputSource"
    ai_provider_label = "qcAiProvider" if field_prefix else "aiProvider"

    if is_enabled is not None:
        if is_enabled:
            if not qc.is_enabled or qc.activated_at is None:
                # Чистый старт: фиксируем точку отсчета на текущем времени
                qc.activated_at = ts
                await db.execute(
                    update(QcCallEvaluation)
                    .where(
                        QcCallEvaluation.account_id == account_id,
                        QcCallEvaluation.status == "pending",
                        QcCallEvaluation.call_date < ts,
                    )
                    .values(
                        status="skipped_qc_disabled",
                        skip_reason="Звонок совершен до активации контроля качества",
                    )
                )
        elif skip_pending_on_disable and not is_enabled and qc.is_enabled:
            # Остановка: все текущие pending звонки переводим в skipped_qc_disabled
            await db.execute(
                update(QcCallEvaluation)
                .where(
                    QcCallEvaluation.account_id == account_id,
                    QcCallEvaluation.status == "pending",
                )
                .values(
                    status="skipped_qc_disabled",
                    skip_reason="Контроль качества остановлен администратором",
                )
            )
        qc.is_enabled = is_enabled

    if visibility_level is not None:
        qc.visibility_level = clamp_int(visibility_level, 1, 1, 3)
    if ai_model is not None:
        qc.ai_model = ai_model.strip() or None
    if min_duration_sec is not None:
        qc.min_duration_sec = max(5, min_duration_sec)
    if max_duration_sec is not None:
        qc.max_duration_sec = max((qc.min_duration_sec or 20) + 10, max_duration_sec)
    if system_prompt is not None:
        qc.system_prompt = system_prompt.strip() if system_prompt else None
    if disabled_pipeline_ids is not None:
        qc.disabled_pipeline_ids = disabled_pipeline_ids

    acc = account
    if input_source is not None:
        normalized_input_source = input_source.strip().lower()
        if normalized_input_source not in ("audio", "transcript"):
            raise HTTPException(
                status_code=400,
                detail=f"{input_source_label} must be 'audio' or 'transcript'",
            )
        if normalized_input_source == "transcript":
            if transcription_enabled_override is not None:
                tr_enabled = bool(transcription_enabled_override)
            else:
                if acc is None:
                    acc = (
                        await db.execute(select(Account).where(Account.id == account_id))
                    ).scalar_one_or_none()
                tr_enabled = bool(
                    acc and parse_json_dict(acc.transcription_settings).get("is_enabled")
                )
            if not tr_enabled:
                raise HTTPException(
                    status_code=400,
                    detail="Transcription module must be enabled before switching input_source to 'transcript'",
                )
        qc.input_source = normalized_input_source

    effective_input_source = (qc.input_source or "audio").strip().lower()
    if ai_provider is not None:
        normalized_provider = ai_provider.strip().lower()
        if normalized_provider not in ("gemini", "openai"):
            raise HTTPException(
                status_code=400,
                detail=f"{ai_provider_label} must be 'gemini' or 'openai'",
            )
        if normalized_provider == "openai":
            if effective_input_source != "transcript":
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI (GPT) provider is supported only in 'transcript' mode",
                )
            if acc is None:
                acc = (
                    await db.execute(select(Account).where(Account.id == account_id))
                ).scalar_one_or_none()
            if not acc or not acc.openai_encrypted_token:
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI API key must be configured first",
                )
        qc.ai_provider = normalized_provider
    elif input_source is not None and effective_input_source == "audio":
        qc.ai_provider = "gemini"

    qc.updated_at = ts
    return parse_qc_module_settings(qc)
