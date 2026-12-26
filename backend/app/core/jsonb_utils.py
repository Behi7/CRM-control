import json
from typing import Any, Dict, Optional, Sequence, Tuple

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

# Strict allowlist mapping (table_name, jsonb_column_name) -> primary_key_column_name
ALLOWED_JSONB_TARGETS: Dict[Tuple[str, str], str] = {
    ("accounts", "anomaly_settings"): "id",
    ("accounts", "chat_settings"): "id",
    ("accounts", "predictions_settings"): "id",
    ("accounts", "crm_nodes_settings"): "id",
    ("accounts", "telegram_bots_settings"): "id",
    ("accounts", "call_pins_settings"): "id",
    ("accounts", "transcription_settings"): "id",
    ("qc_settings", "tree_settings"): "account_id",
}


def clamp_int(val: Any, default: int, low: int, high: int) -> int:
    """Safely coerces a value to int and clamps it within [low, high]."""
    if val is None or isinstance(val, bool):
        return default
    try:
        parsed = int(val)
    except (TypeError, ValueError):
        return default
    return max(low, min(high, parsed))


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


async def merge_jsonb_column(
    db: AsyncSession,
    table: str,
    column: str,
    pk_value: int,
    patch: Optional[Dict[str, Any]] = None,
    remove_keys: Sequence[str] = (),
) -> None:
    """Atomically remove keys and/or shallow-merge a patch into an allowlisted JSONB column.

    IMPORTANT:
    - Do NOT assign or call flag_modified() on the same ORM attribute within the same
      transaction, or SQLAlchemy's flush may overwrite the atomic SQL merge.
    - For newly inserted ORM rows (e.g., QcSettings), call `await db.flush()` before
      calling this helper so the target row exists.
    - Call `await db.refresh(obj)` after `await db.commit()` before serializing the row.
    """
    target = (table, column)
    if target not in ALLOWED_JSONB_TARGETS:
        raise ValueError(f"Disallowed JSONB merge target: {table}.{column}")

    keys_to_remove = [str(k) for k in remove_keys if k]
    has_patch = bool(patch)
    if not has_patch and not keys_to_remove:
        return

    pk_col = ALLOWED_JSONB_TARGETS[target]
    expr = f"COALESCE({column}, '{{}}'::jsonb)"
    params: Dict[str, Any] = {"pk_value": pk_value}

    if keys_to_remove:
        minus_parts = []
        for idx, key in enumerate(keys_to_remove):
            param_name = f"rk_{idx}"
            minus_parts.append(f"- CAST(:{param_name} AS text)")
            params[param_name] = key
        expr = f"({expr} {' '.join(minus_parts)})"

    if has_patch:
        expr = f"{expr} || CAST(:patch AS jsonb)"
        params["patch"] = json.dumps(patch)

    await db.execute(
        text(f"UPDATE {table} SET {column} = {expr} WHERE {pk_col} = :pk_value"),
        params,
    )
