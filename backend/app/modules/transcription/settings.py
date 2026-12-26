from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm.attributes import flag_modified

from app.core.jsonb_utils import clamp_int, parse_json_dict
from app.core.module_access import clamp_visibility
from app.models import Account

DEFAULT_TRANSCRIPTION_MODEL = "gemini-transcribe-1"
DEFAULT_RETRANSCRIBE_MODEL = "gemini-3.8-flash"
DEFAULT_LANGUAGE_CODES = ["ru-RU", "uz-UZ"]
DEFAULT_MIN_DURATION_SEC = 20
DEFAULT_MAX_DURATION_SEC = 900
DEFAULT_MAX_DIARIZATION_SEC = 900
DEFAULT_MODE = "VERBATIM"
VALID_MODES = {"VERBATIM", "SMART"}
MAX_CUSTOM_VOCAB_ITEMS = 1000


def parse_iso_dt(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    if isinstance(raw, datetime):
        return raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
    s = str(raw).strip()
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def normalize_mode(raw: Any) -> str:
    val = str(raw or "").strip().upper()
    return val if val in VALID_MODES else DEFAULT_MODE


def normalize_language_codes(raw: Any) -> List[str]:
    if not isinstance(raw, list):
        return list(DEFAULT_LANGUAGE_CODES)
    seen: set[str] = set()
    out: List[str] = []
    for item in raw:
        s = str(item or "").strip()
        if not s:
            continue
        key = s.lower()
        if key not in seen:
            seen.add(key)
            out.append(s)
    return out or list(DEFAULT_LANGUAGE_CODES)


def normalize_vocab_list(raw: Any, cap: int = MAX_CUSTOM_VOCAB_ITEMS) -> List[str]:
    if not isinstance(raw, list):
        return []
    seen: set[str] = set()
    out: List[str] = []
    for item in raw:
        s = " ".join(str(item or "").strip().split())
        if not s:
            continue
        key = s.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(s)
        if len(out) >= cap:
            break
    return out


def normalize_pipeline_ids(raw: Any) -> List[int]:
    if not isinstance(raw, list):
        return []
    seen: set[int] = set()
    out: List[int] = []
    for item in raw:
        if isinstance(item, bool):
            continue
        s = str(item).strip()
        if s.isdigit():
            val = int(s)
            if val not in seen:
                seen.add(val)
                out.append(val)
    return out


def parse_transcription_settings(raw: Any) -> Dict[str, Any]:
    """Parses accounts.transcription_settings JSONB with safe normalized defaults."""
    cfg = parse_json_dict(raw)
    is_enabled = bool(cfg.get("is_enabled", False))
    vis = clamp_visibility(cfg.get("visibility_level"), is_enabled)
    min_dur = clamp_int(cfg.get("min_duration_sec"), DEFAULT_MIN_DURATION_SEC, 0, 3600)
    max_dur = clamp_int(cfg.get("max_duration_sec"), DEFAULT_MAX_DURATION_SEC, 10, 14400)
    if max_dur < min_dur:
        max_dur = min(14400, max(10, min_dur))

    raw_activated = cfg.get("activated_at")
    activated_dt = parse_iso_dt(raw_activated)
    model = str(cfg.get("model") or "").strip() or DEFAULT_TRANSCRIPTION_MODEL
    retranscribe_model = str(cfg.get("retranscribe_model") or "").strip() or DEFAULT_RETRANSCRIBE_MODEL

    return {
        "is_enabled": is_enabled,
        "visibility_level": vis,
        "activated_at": activated_dt.isoformat() if activated_dt else None,
        "activated_at_dt": activated_dt,
        "min_duration_sec": min_dur,
        "max_duration_sec": max_dur,
        "disabled_pipeline_ids": normalize_pipeline_ids(cfg.get("disabled_pipeline_ids")),
        "model": model,
        "retranscribe_model": retranscribe_model,
        "language_codes": normalize_language_codes(cfg.get("language_codes")),
        "custom_vocabulary": normalize_vocab_list(cfg.get("custom_vocabulary")),
        "auto_vocab_from_crm": bool(cfg.get("auto_vocab_from_crm", True)),
        "max_diarization_sec": clamp_int(cfg.get("max_diarization_sec"), DEFAULT_MAX_DIARIZATION_SEC, 60, 900),
        "mode": normalize_mode(cfg.get("mode")),
    }


def serialize_transcription_settings_fields(raw: Any) -> Dict[str, Any]:
    """Serializes transcription settings into camelCase API fields."""
    s = parse_transcription_settings(raw)
    return {
        "transcriptionEnabled": s["is_enabled"],
        "transcriptionVisibility": s["visibility_level"],
        "transcriptionActivatedAt": s["activated_at"],
        "transcriptionMinDurationSec": s["min_duration_sec"],
        "transcriptionMaxDurationSec": s["max_duration_sec"],
        "transcriptionDisabledPipelineIds": s["disabled_pipeline_ids"],
        "transcriptionModel": s["model"],
        "transcriptionRetranscribeModel": s["retranscribe_model"],
        "transcriptionLanguageCodes": s["language_codes"],
        "transcriptionCustomVocabulary": s["custom_vocabulary"],
        "transcriptionAutoVocabFromCrm": s["auto_vocab_from_crm"],
        "transcriptionMaxDiarizationSec": s["max_diarization_sec"],
        "transcriptionMode": s["mode"],
    }


def build_transcription_settings_patch(
    current_raw: Any,
    *,
    is_enabled: Optional[bool] = None,
    visibility_level: Optional[int] = None,
    reset_activated_at: Optional[bool] = None,
    min_duration_sec: Optional[int] = None,
    max_duration_sec: Optional[int] = None,
    disabled_pipeline_ids: Optional[List[int]] = None,
    model: Optional[str] = None,
    retranscribe_model: Optional[str] = None,
    language_codes: Optional[List[str]] = None,
    custom_vocabulary: Optional[List[str]] = None,
    auto_vocab_from_crm: Optional[bool] = None,
    max_diarization_sec: Optional[int] = None,
    mode: Optional[str] = None,
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Builds a partial JSONB patch containing only changed transcription settings keys."""
    cfg = parse_json_dict(current_raw)
    ts = now_utc or datetime.now(timezone.utc)
    was_enabled = bool(cfg.get("is_enabled", False))
    patch: Dict[str, Any] = {}

    if is_enabled is not None:
        if is_enabled and (not was_enabled or not cfg.get("activated_at")):
            patch["activated_at"] = ts.isoformat()
        patch["is_enabled"] = bool(is_enabled)
    if reset_activated_at:
        patch["activated_at"] = ts.isoformat()
    if visibility_level is not None:
        patch["visibility_level"] = clamp_int(visibility_level, 1, 1, 3)
    if min_duration_sec is not None:
        patch["min_duration_sec"] = clamp_int(min_duration_sec, DEFAULT_MIN_DURATION_SEC, 0, 3600)
    if max_duration_sec is not None:
        patch["max_duration_sec"] = clamp_int(max_duration_sec, DEFAULT_MAX_DURATION_SEC, 10, 14400)
    if disabled_pipeline_ids is not None:
        patch["disabled_pipeline_ids"] = normalize_pipeline_ids(disabled_pipeline_ids)
    if model is not None:
        patch["model"] = model.strip() or DEFAULT_TRANSCRIPTION_MODEL
    if retranscribe_model is not None:
        patch["retranscribe_model"] = retranscribe_model.strip() or DEFAULT_RETRANSCRIBE_MODEL
    if language_codes is not None:
        patch["language_codes"] = normalize_language_codes(language_codes)
    if custom_vocabulary is not None:
        patch["custom_vocabulary"] = normalize_vocab_list(custom_vocabulary)
    if auto_vocab_from_crm is not None:
        patch["auto_vocab_from_crm"] = bool(auto_vocab_from_crm)
    if max_diarization_sec is not None:
        patch["max_diarization_sec"] = clamp_int(max_diarization_sec, DEFAULT_MAX_DIARIZATION_SEC, 60, 900)
    if mode is not None:
        patch["mode"] = normalize_mode(mode)

    return patch


def apply_transcription_settings_update(
    account: Account,
    *,
    is_enabled: Optional[bool] = None,
    visibility_level: Optional[int] = None,
    reset_activated_at: Optional[bool] = None,
    min_duration_sec: Optional[int] = None,
    max_duration_sec: Optional[int] = None,
    disabled_pipeline_ids: Optional[List[int]] = None,
    model: Optional[str] = None,
    retranscribe_model: Optional[str] = None,
    language_codes: Optional[List[str]] = None,
    custom_vocabulary: Optional[List[str]] = None,
    auto_vocab_from_crm: Optional[bool] = None,
    max_diarization_sec: Optional[int] = None,
    mode: Optional[str] = None,
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Applies partial camelCase->snake_case updates to account.transcription_settings."""
    cfg = dict(parse_json_dict(account.transcription_settings))
    patch = build_transcription_settings_patch(
        cfg,
        is_enabled=is_enabled,
        visibility_level=visibility_level,
        reset_activated_at=reset_activated_at,
        min_duration_sec=min_duration_sec,
        max_duration_sec=max_duration_sec,
        disabled_pipeline_ids=disabled_pipeline_ids,
        model=model,
        retranscribe_model=retranscribe_model,
        language_codes=language_codes,
        custom_vocabulary=custom_vocabulary,
        auto_vocab_from_crm=auto_vocab_from_crm,
        max_diarization_sec=max_diarization_sec,
        mode=mode,
        now_utc=now_utc,
    )
    cfg.update(patch)
    account.transcription_settings = cfg
    flag_modified(account, "transcription_settings")
    return cfg
