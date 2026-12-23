import json
from typing import Any, Dict, Optional, Tuple
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from app.models import Account, QcSettings


MODULE_CONFIG: Dict[str, Dict[str, Any]] = {
    "qc": {
        "requires_ai": True,
        "jsonb_col": None,
        "detail": "Модуль Контроль качества отключен",
    },
    "anomaly": {
        "requires_ai": True,
        "jsonb_col": "anomaly_settings",
        "detail": "Модуль Аномальные сделки отключен",
    },
    "chat": {
        "requires_ai": True,
        "jsonb_col": "chat_settings",
        "detail": "Модуль ИИ Чат отключен",
    },
    "predictions": {
        "requires_ai": True,
        "jsonb_col": "predictions_settings",
        "detail": "Модуль AI-Прогнозы отключен",
    },
    "crm_nodes": {
        "requires_ai": False,
        "jsonb_col": "crm_nodes_settings",
        "detail": "Модуль CRM Ноды отключен",
    },
    "telegram_bots": {
        "requires_ai": False,
        "jsonb_col": "telegram_bots_settings",
        "detail": "Модуль Telegram-ботов отключен",
    },
    "call_pins": {
        "requires_ai": True,
        "jsonb_col": "call_pins_settings",
        "detail": "Модуль Итоги звонков отключен",
    },
    "transcription": {
        "requires_ai": True,
        "jsonb_col": "transcription_settings",
        "detail": "Модуль «Транскрибация» не подключён для данного аккаунта",
    },
}


def parse_json_dict(raw: Any) -> Dict[str, Any]:
    """Safely converts a JSONB dict or JSON string into a dictionary."""
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def clamp_visibility(raw_vis: Any, is_enabled: bool) -> int:
    """Normalizes visibility_level to 1..3, defaulting to 3 when enabled else 1."""
    if raw_vis is None:
        return 3 if is_enabled else 1
    try:
        vis = int(raw_vis)
    except (TypeError, ValueError):
        return 3 if is_enabled else 1
    return max(1, min(3, vis))


def parse_module_settings(raw_cfg: Any, *, default_enabled: bool = False) -> Tuple[bool, int]:
    """Parses JSONB module settings with safe defaults (is_enabled=False, visibility=1)."""
    cfg = parse_json_dict(raw_cfg)
    is_enabled = bool(cfg.get("is_enabled", default_enabled))
    vis = clamp_visibility(cfg.get("visibility_level"), is_enabled)
    return is_enabled, vis


def parse_qc_settings(qc_obj: Any) -> Tuple[bool, int]:
    """Parses QcSettings ORM object or row with safe defaults (is_enabled=False, visibility=1)."""
    if qc_obj is None:
        return False, 1
    is_enabled = bool(getattr(qc_obj, "is_enabled", False))
    raw_vis = getattr(qc_obj, "visibility_level", None)
    return is_enabled, clamp_visibility(raw_vis, is_enabled)


def resolve_module_access(
    role: Optional[str],
    ai_enabled: bool,
    is_enabled: bool,
    raw_visibility: int,
    *,
    requires_ai: bool = True,
) -> Tuple[bool, int]:
    """
    Computes (available, effective_visibility) for a role and module state.
    - admin: always (True, 3).
    - non-admin: available=True only when (requires_ai -> ai_enabled) and is_enabled and vis==3.
      If not available: effective_visibility is 2 only if raw_visibility==2 (teaser without data), else 1.
    """
    if role == "admin":
        return True, 3

    clamped_vis = clamp_visibility(raw_visibility, is_enabled)
    available = bool(is_enabled and (not requires_ai or ai_enabled) and clamped_vis == 3)
    if available:
        return True, 3
    if clamped_vis == 2:
        return False, 2
    return False, 1


def _get_module_spec(module_key: str) -> Dict[str, Any]:
    spec = MODULE_CONFIG.get(module_key)
    if not spec:
        raise ValueError(f"Unknown module key: {module_key}")
    return spec


async def require_module_access_async(
    db: AsyncSession,
    account_id: int,
    user: dict,
    module_key: str,
) -> Tuple[Account, bool, int]:
    """Enforces module availability for non-admin users in async endpoints."""
    spec = _get_module_spec(module_key)
    acc = (await db.execute(select(Account).where(Account.id == account_id))).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    if module_key == "qc":
        qc_obj = (
            await db.execute(select(QcSettings).where(QcSettings.account_id == account_id))
        ).scalar_one_or_none()
        is_enabled, raw_vis = parse_qc_settings(qc_obj)
    else:
        is_enabled, raw_vis = parse_module_settings(getattr(acc, spec["jsonb_col"], None))

    available, eff_vis = resolve_module_access(
        user.get("role"),
        bool(acc.ai_enabled),
        is_enabled,
        raw_vis,
        requires_ai=spec["requires_ai"],
    )
    if user.get("role") != "admin" and not available:
        raise HTTPException(status_code=403, detail=spec["detail"])
    return acc, available, eff_vis


def require_module_access_sync(
    conn: Any,
    account_id: int,
    user: dict,
    module_key: str,
) -> Tuple[Any, bool, int]:
    """Enforces module availability for non-admin users in sync SQLAlchemy endpoints."""
    spec = _get_module_spec(module_key)
    if module_key == "qc":
        row = conn.execute(
            text("""
                SELECT a.id, a.ai_enabled,
                       COALESCE(q.is_enabled, false) AS mod_enabled,
                       COALESCE(q.visibility_level, 1) AS mod_vis
                FROM accounts a
                LEFT JOIN qc_settings q ON q.account_id = a.id
                WHERE a.id = :id
            """),
            {"id": account_id},
        ).mappings().first()
        if not row:
            raise HTTPException(status_code=404, detail="Account not found")
        is_enabled = bool(row["mod_enabled"])
        raw_vis = clamp_visibility(row["mod_vis"], is_enabled)
    else:
        col = spec["jsonb_col"]
        row = conn.execute(
            text(f"SELECT id, ai_enabled, {col} AS mod_cfg FROM accounts WHERE id = :id"),
            {"id": account_id},
        ).mappings().first()
        if not row:
            raise HTTPException(status_code=404, detail="Account not found")
        is_enabled, raw_vis = parse_module_settings(row["mod_cfg"])

    available, eff_vis = resolve_module_access(
        user.get("role"),
        bool(row["ai_enabled"]),
        is_enabled,
        raw_vis,
        requires_ai=spec["requires_ai"],
    )
    if user.get("role") != "admin" and not available:
        raise HTTPException(status_code=403, detail=spec["detail"])
    return row, available, eff_vis
