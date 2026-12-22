import json
import logging
import os
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, text, func, case, or_
from sqlalchemy.dialects.postgresql import insert

from app.models import (
    Account, Lead, AmoUser, LeadTask
)
from app.core.security import decrypt_token
from app.core.crm_client import crm_client

logger = logging.getLogger("TasksSync")

MAX_TASKS_PAGES = max(1, int(os.getenv("MAX_TASKS_PAGES", "500")))


def _safe_utc_dt(ts: Any, fallback: Optional[datetime] = None) -> Optional[datetime]:
    if ts is None or ts == "":
        return fallback
    try:
        num = float(ts)
        if num <= 0:
            return fallback
        return datetime.fromtimestamp(num, tz=timezone.utc)
    except (ValueError, TypeError, OverflowError, OSError):
        return fallback

async def run_tasks_sync(session: AsyncSession, account_id: int) -> bool:
    """Синхронизирует задачи по сделкам из AmoCRM и сохраняет их в таблицу lead_tasks."""
    try:
        acc_stmt = select(Account).where(Account.id == account_id)
        acc_res = await session.execute(acc_stmt)
        acc = acc_res.scalar_one_or_none()

        if not acc or not acc.encrypted_token or acc.status != "connected" or acc.sync_status == "stopped":
            return False

        try:
            amo_token = decrypt_token(acc.encrypted_token)
        except Exception as e:
            logger.error(f"Account #{account_id}: failed to decrypt token for tasks sync: {e}")
            return False
        if not amo_token:
            return False

        anomaly_cfg = dict(acc.anomaly_settings or {})
        legacy_cursor = dict(acc.backfill_cursor or {})
        # Prefer anomaly_settings; fall back to legacy backfill_cursor for backwards compatibility
        last_synced_str = anomaly_cfg.get("last_tasks_synced_at") or legacy_cursor.get("last_tasks_synced_at")

        now_utc = datetime.now(timezone.utc)
        filter_params: Dict[str, Any] = {
            "filter[entity_type]": "leads",
            "order[updated_at]": "asc",
            "limit": 250,
        }

        from_ts: Optional[int] = None
        last_synced_ts: Optional[int] = None
        if last_synced_str:
            try:
                last_dt = datetime.fromisoformat(last_synced_str)
                if last_dt.tzinfo is None:
                    last_dt = last_dt.replace(tzinfo=timezone.utc)
                last_synced_ts = int(last_dt.timestamp())
                # 5 минут оверлап для надежности
                from_ts = max(0, int((last_dt - timedelta(minutes=5)).timestamp()))
                filter_params["filter[updated_at][from]"] = from_ts
            except Exception as e:
                logger.warning(f"Account #{account_id}: Invalid last_tasks_synced_at '{last_synced_str}': {e}")

        logger.info(f"Starting tasks sync for account #{account_id} ({acc.subdomain})...")

        page = 1
        total_synced = 0
        had_error = False
        hit_limit = False
        last_first_id = None
        max_seen_updated_ts: Optional[int] = None
        leads_cache: Dict[str, Optional[int]] = {}
        users_cache: Dict[str, Optional[int]] = {}

        while page <= MAX_TASKS_PAGES:
            filter_params["page"] = page
            status_code, data = await crm_client.request(
                subdomain=acc.subdomain,
                base_domain=acc.base_domain,
                token=amo_token,
                method="GET",
                path="/api/v4/tasks",
                params=filter_params,
            )

            if status_code == 401:
                logger.warning(f"Tasks sync: account #{account_id} token expired (401)")
                await session.execute(
                    update(Account).where(Account.id == account_id).values(token_status="expired")
                )
                await session.commit()
                return False
            if status_code == 204 or (status_code == 200 and not data):
                break
            if status_code != 200:
                logger.warning(f"Tasks sync failed for #{account_id} on page {page} with status {status_code}: {data}")
                had_error = True
                break

            raw_embedded = data.get("_embedded") if isinstance(data, dict) else None
            embedded = raw_embedded if isinstance(raw_embedded, dict) else {}
            raw_tasks = embedded.get("tasks")
            tasks_list = raw_tasks if isinstance(raw_tasks, list) else []
            if not tasks_list:
                break

            # Loop detection
            current_first_id = tasks_list[0].get("id") if (tasks_list and isinstance(tasks_list[0], dict)) else None
            if current_first_id is not None and current_first_id == last_first_id:
                logger.warning(
                    f"Account #{account_id}: detected tasks pagination loop on page {page} "
                    f"(first_id={current_first_id}). Breaking."
                )
                hit_limit = True
                break
            last_first_id = current_first_id

            # Batch prefetch missing lead_id and responsible_user_id mappings for this page
            lead_tasks_list = [
                t for t in tasks_list
                if isinstance(t, dict) and t.get("entity_type") == "leads"
            ]
            missing_lead_exts = list({
                str(t.get("entity_id"))
                for t in lead_tasks_list
                if t.get("id") is not None and t.get("entity_id") and str(t.get("entity_id")) not in leads_cache
            })
            if missing_lead_exts:
                for ext_id in missing_lead_exts:
                    leads_cache[ext_id] = None
                lead_rows = (await session.execute(
                    select(Lead.external_id, Lead.id).where(
                        Lead.account_id == account_id,
                        Lead.external_id.in_(missing_lead_exts),
                    )
                )).all()
                for ext_id, l_id in lead_rows:
                    leads_cache[ext_id] = l_id

            missing_user_exts = list({
                str(t.get("responsible_user_id"))
                for t in lead_tasks_list
                if t.get("id") is not None and t.get("responsible_user_id") and str(t.get("responsible_user_id")) not in users_cache
            })
            if missing_user_exts:
                for ext_id in missing_user_exts:
                    users_cache[ext_id] = None
                user_rows = (await session.execute(
                    select(AmoUser.external_id, AmoUser.id).where(
                        AmoUser.account_id == account_id,
                        AmoUser.external_id.in_(missing_user_exts),
                    )
                )).all()
                for ext_id, u_id in user_rows:
                    users_cache[ext_id] = u_id

            # Deduplicate within page to avoid PostgreSQL CardinalityViolation in ON CONFLICT DO UPDATE
            batch_by_id: Dict[str, Dict[str, Any]] = {}
            for t in tasks_list:
                if not isinstance(t, dict):
                    continue
                raw_updated_at = t.get("updated_at")
                try:
                    if raw_updated_at is not None and raw_updated_at != "":
                        upd_ts_num = int(float(raw_updated_at))
                        if upd_ts_num > 0 and (max_seen_updated_ts is None or upd_ts_num > max_seen_updated_ts):
                            max_seen_updated_ts = upd_ts_num
                except (ValueError, TypeError, OverflowError):
                    pass

                if t.get("entity_type") != "leads":
                    continue
                raw_task_id = t.get("id")
                entity_id = t.get("entity_id")
                if raw_task_id is None or not entity_id:
                    continue

                task_id = str(raw_task_id)
                lead_ext_id = str(entity_id)
                lead_id = leads_cache.get(lead_ext_id)
                resp_user_ext = str(t.get("responsible_user_id") or "")
                responsible_user_id = users_cache.get(resp_user_ext) if resp_user_ext else None

                task_created_at = _safe_utc_dt(t.get("created_at"), fallback=now_utc)
                task_updated_at = _safe_utc_dt(t.get("updated_at"), fallback=now_utc)
                complete_till = _safe_utc_dt(t.get("complete_till"), fallback=None)
                is_completed = bool(t.get("is_completed"))
                task_closed_at = _safe_utc_dt(t.get("updated_at"), fallback=None) if is_completed else None

                batch_by_id[task_id] = {
                    "account_id": account_id,
                    "external_task_id": task_id,
                    "lead_id": lead_id,
                    "lead_external_id": lead_ext_id,
                    "responsible_user_id": responsible_user_id,
                    "task_type_id": t.get("task_type_id"),
                    "text": t.get("text"),
                    "is_completed": is_completed,
                    "task_created_at": task_created_at,
                    "complete_till": complete_till,
                    "task_closed_at": task_closed_at,
                    "created_at": now_utc,
                    "updated_at": task_updated_at,
                }

            if batch_by_id:
                batch_rows = list(batch_by_id.values())
                insert_stmt = insert(LeadTask).values(batch_rows)
                upsert_stmt = insert_stmt.on_conflict_do_update(
                    index_elements=["account_id", "external_task_id"],
                    set_={
                        "lead_id": insert_stmt.excluded.lead_id,
                        "lead_external_id": insert_stmt.excluded.lead_external_id,
                        "responsible_user_id": insert_stmt.excluded.responsible_user_id,
                        "task_type_id": insert_stmt.excluded.task_type_id,
                        "text": insert_stmt.excluded.text,
                        "is_completed": insert_stmt.excluded.is_completed,
                        "complete_till": insert_stmt.excluded.complete_till,
                        "task_closed_at": case(
                            (insert_stmt.excluded.is_completed.is_(False), None),
                            else_=func.coalesce(LeadTask.task_closed_at, insert_stmt.excluded.task_closed_at),
                        ),
                        "updated_at": insert_stmt.excluded.updated_at,
                    },
                    where=or_(
                        LeadTask.updated_at.is_(None),
                        LeadTask.updated_at <= insert_stmt.excluded.updated_at,
                    ),
                )
                await session.execute(upsert_stmt)
                await session.commit()
                total_synced += len(batch_rows)

            if len(tasks_list) < 250:
                break
            page += 1
        else:
            hit_limit = True
            logger.warning(f"Account #{account_id}: tasks sync hit MAX_TASKS_PAGES limit ({MAX_TASKS_PAGES}).")

        if had_error or hit_limit:
            if hit_limit and not had_error and max_seen_updated_ts is not None:
                advance_ts = max(0, max_seen_updated_ts - 1)
                baseline_ts = last_synced_ts if last_synced_ts is not None else from_ts
                if baseline_ts is None or advance_ts > baseline_ts:
                    advance_dt = datetime.fromtimestamp(advance_ts, tz=timezone.utc)
                    await session.execute(
                        text(
                            "UPDATE accounts "
                            "SET anomaly_settings = COALESCE(anomaly_settings, '{}'::jsonb) || CAST(:patch AS jsonb) "
                            "WHERE id = :account_id"
                        ),
                        {"patch": json.dumps({"last_tasks_synced_at": advance_dt.isoformat()}), "account_id": account_id},
                    )
                    await session.commit()
                    logger.warning(
                        f"Account #{account_id}: Tasks sync hit limit (synced={total_synced}, page={page}); "
                        f"advanced last_tasks_synced_at to {advance_dt.isoformat()} to avoid deadlock."
                    )
                    return False

            logger.warning(
                f"Account #{account_id}: Incomplete tasks sync (synced={total_synced}, "
                f"had_error={had_error}, hit_limit={hit_limit}, page={page}). "
                f"last_tasks_synced_at will NOT be advanced."
            )
            return False

        # Store cursor ONLY in anomaly_settings via atomic JSONB merge (never overwrite concurrent keys)
        await session.execute(
            text(
                "UPDATE accounts "
                "SET anomaly_settings = COALESCE(anomaly_settings, '{}'::jsonb) || CAST(:patch AS jsonb) "
                "WHERE id = :account_id"
            ),
            {"patch": json.dumps({"last_tasks_synced_at": now_utc.isoformat()}), "account_id": account_id},
        )
        await session.commit()

        logger.info(f"Account #{account_id}: Tasks sync completed. Synced {total_synced} tasks.")
        return True

    except Exception as e:
        logger.error(f"Error syncing tasks for account #{account_id}: {e}", exc_info=True)
        try:
            await session.rollback()
        except Exception:
            pass
        return False

