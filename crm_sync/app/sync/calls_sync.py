import json
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, text
from sqlalchemy.dialects.postgresql import insert

from app.models import (
    Account, Lead, Pipeline, AmoUser,
    QcSettings, QcCallEvaluation, CallSyncState
)
from app.core.security import decrypt_token
from app.core.crm_client import crm_client

logger = logging.getLogger("CallsSync")


def _safe_int(value: Any, default: int = 0) -> int:
    if value is None or value == "":
        return default
    try:
        return int(float(value))
    except (ValueError, TypeError, OverflowError):
        return default


def _safe_int_or_none(value: Any) -> Optional[int]:
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (ValueError, TypeError, OverflowError):
        return None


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


async def _merge_anomaly_settings(
    session: AsyncSession,
    account_id: int,
    patch: Dict[str, Any],
    remove_keys: tuple[str, ...] = (),
) -> None:
    expr = "COALESCE(anomaly_settings, '{}'::jsonb)"
    params: Dict[str, Any] = {"patch": json.dumps(patch), "account_id": account_id}
    for idx, k in enumerate(remove_keys):
        rk = f"rk_{idx}"
        expr = f"({expr} - :{rk})"
        params[rk] = k
    await session.execute(
        text(f"UPDATE accounts SET anomaly_settings = {expr} || CAST(:patch AS jsonb) WHERE id = :account_id"),
        params,
    )

async def run_calls_sync(session: AsyncSession, account_id: int) -> bool:
    """
    Транспортный воркер crm_sync:
    Скачивает примечания звонков (call_in, call_out) из AmoCRM и сохраняет их в БД
    с сырыми атрибутами (status='raw').
    Никакой квалификации, проверок длительности или разметки причин пропуска здесь нет —
    вся бизнес-логика выполняется в бэкенд-модуле контроля качества (quality_control).
    """
    try:
        # 1. Проверяем сам аккаунт и наличие токенов
        acc_stmt = select(Account).where(Account.id == account_id)
        acc_res = await session.execute(acc_stmt)
        acc = acc_res.scalar_one_or_none()

        if not acc or not acc.encrypted_token or acc.status != "connected" or acc.sync_status == "stopped":
            return False

        used_encrypted_token = acc.encrypted_token
        try:
            amo_token = decrypt_token(used_encrypted_token)
        except Exception as e:
            logger.error(f"Cannot decrypt token for account #{account_id}: {e}")
            return False

        if not amo_token:
            return False

        # 2. Получаем курсор и состояние бэкфилла из call_sync_state (атомарный get_or_create)
        await session.execute(
            insert(CallSyncState)
            .values(account_id=account_id)
            .on_conflict_do_nothing(index_elements=["account_id"])
        )
        sync_state = (
            await session.execute(select(CallSyncState).where(CallSyncState.account_id == account_id))
        ).scalar_one()

        sync_last_synced_at = sync_state.last_call_synced_at
        sync_backfill_done = bool(sync_state.backfill_done)
        sync_backfill_page = max(1, _safe_int(sync_state.backfill_page, 1))
        sync_last_first_id = sync_state.backfill_last_first_id

        # 3. Фиксируем временное окно и параметры синхронизации (с безопасным read-fallback на legacy поля)
        job_started_at = datetime.now(timezone.utc)
        anomaly_cfg = dict(acc.anomaly_settings or {})
        legacy_backfill_done = bool(anomaly_cfg.get("calls_backfill_done", False))
        calls_backfill_done = sync_backfill_done or legacy_backfill_done

        filter_params: Dict[str, Any] = {
            "filter[note_type][]": ["call_in", "call_out"],
            "order[updated_at]": "asc",
            "limit": 250,
        }

        # Если бэкфилл уже выполнен — берем инкрементальную дельту по курсору
        is_backfill = not calls_backfill_done
        last_synced_at: Optional[datetime] = None
        window_from: Optional[datetime] = None
        if not is_backfill:
            last_synced_at = sync_last_synced_at
            if not last_synced_at:
                # Legacy read-fallback на qc_settings.last_call_synced_at
                last_synced_at = (
                    await session.execute(
                        select(QcSettings.last_call_synced_at).where(QcSettings.account_id == account_id)
                    )
                ).scalar_one_or_none()
            if not last_synced_at:
                # Fallback если курсор еще нигде не сохранен, но бэкфилл уже отмечен выполненным:
                # отталкиваемся от времени последней синхронизации сделок или берем последние 2 часа
                last_synced_at = acc.last_synced_at or (job_started_at - timedelta(hours=2))
            if last_synced_at and last_synced_at.tzinfo is None:
                last_synced_at = last_synced_at.replace(tzinfo=timezone.utc)
            window_from = last_synced_at - timedelta(minutes=5)
            filter_params["filter[updated_at][from]"] = max(0, int(window_from.timestamp()))
            logger.info(f"Starting incremental calls sync for account #{account_id} ({acc.subdomain}) from {window_from.isoformat()}...")
        else:
            logger.info(f"Starting full historical calls backfill for account #{account_id} ({acc.subdomain})...")

        # 4. Постраничная выгрузка
        MAX_CALL_PAGES = 500 if is_backfill else 50
        start_page = 1
        last_first_id: Optional[int] = None
        if is_backfill:
            legacy_page = max(1, _safe_int(anomaly_cfg.get("calls_backfill_page"), 1))
            start_page = legacy_page if (sync_backfill_page == 1 and legacy_page > 1) else sync_backfill_page
            last_first_id = sync_last_first_id
            if last_first_id is None and anomaly_cfg.get("calls_backfill_last_first_id") is not None:
                last_first_id = _safe_int_or_none(anomaly_cfg.get("calls_backfill_last_first_id"))
            if start_page > 1:
                logger.info(f"Account #{account_id}: resuming calls backfill from page {start_page}...")

        page = start_page
        max_page = start_page + MAX_CALL_PAGES - 1 if is_backfill else MAX_CALL_PAGES
        total_found = 0
        total_saved = 0
        total_backfilled = 0
        had_error = False
        hit_limit = False
        max_seen_updated_at: Optional[datetime] = None

        leads_cache: Dict[str, Optional[tuple]] = {}  # ext_id -> (id, pipeline_id, resp_user_id)
        users_cache: Dict[str, Optional[int]] = {}

        while page <= max_page:
            filter_params["page"] = page
            status, data = await crm_client.request(
                subdomain=acc.subdomain,
                base_domain=acc.base_domain,
                token=amo_token,
                method="GET",
                path="/api/v4/leads/notes",
                params=filter_params,
            )

            if status == 401:
                logger.warning(f"Account #{account_id}: token expired (401) during calls sync")
                await session.execute(
                    update(Account)
                    .where(Account.id == account_id, Account.encrypted_token == used_encrypted_token)
                    .values(token_status="expired")
                )
                await session.commit()
                return False
            if status == 204 or (status == 200 and not data):
                break
            if status != 200:
                logger.warning(f"Account #{account_id}: fetch leads/notes returned status {status} on page {page}")
                had_error = True
                break

            embedded = data.get("_embedded", {}) if isinstance(data, dict) else {}
            notes = embedded.get("notes", [])
            if not notes:
                break

            for n in notes:
                n_upd = _safe_utc_dt(n.get("updated_at"))
                if n_upd is not None and (max_seen_updated_at is None or n_upd > max_seen_updated_at):
                    max_seen_updated_at = n_upd

            # Loop detection
            current_first_id = _safe_int_or_none(notes[0].get("id")) if notes else None
            if current_first_id is not None and current_first_id == last_first_id:
                logger.warning(
                    f"Account #{account_id}: detected calls pagination loop on page {page} "
                    f"(first_id={current_first_id}). Breaking."
                )
                hit_limit = True
                break
            last_first_id = current_first_id

            call_notes = [n for n in notes if n.get("note_type") in ("call_in", "call_out")]
            if not call_notes:
                if is_backfill:
                    await session.execute(
                        update(CallSyncState)
                        .where(CallSyncState.account_id == account_id)
                        .values(
                            backfill_page=page + 1,
                            backfill_last_first_id=current_first_id,
                            updated_at=datetime.now(timezone.utc),
                        )
                    )
                    await session.commit()
                if len(notes) < 250:
                    break
                page += 1
                continue

            note_ids = [str(n.get("id")) for n in call_notes if n.get("id") is not None]
            existing_rows: Dict[str, tuple] = {}
            if note_ids:
                existing_stmt = select(
                    QcCallEvaluation.external_call_id,
                    QcCallEvaluation.id,
                    QcCallEvaluation.recording_url,
                    QcCallEvaluation.duration_seconds,
                    QcCallEvaluation.lead_id,
                    QcCallEvaluation.pipeline_id,
                    QcCallEvaluation.amo_user_id,
                ).where(
                    QcCallEvaluation.account_id == account_id,
                    QcCallEvaluation.external_call_id.in_(note_ids)
                )
                for row in (await session.execute(existing_stmt)).all():
                    existing_rows[row[0]] = row[1:]

            batch_calls = []
            pending_ingested_notifications: List[Dict[str, Any]] = []
            pending_pin_notifications: List[Dict[str, Any]] = []
            backfilled_recordings = 0

            if len(leads_cache) > 5000:
                leads_cache.clear()
            if len(users_cache) > 5000:
                users_cache.clear()

            # Batch-prefetch missing leads and amo_users for this page (eliminates per-note N+1 SELECTs)
            missing_lead_exts = list({
                str(n.get("entity_id"))
                for n in call_notes
                if n.get("id") is not None and n.get("entity_id") and str(n.get("entity_id")) not in leads_cache
            })
            if missing_lead_exts:
                for ext_id in missing_lead_exts:
                    leads_cache[ext_id] = None
                lead_rows = (await session.execute(
                    select(Lead.external_id, Lead.id, Lead.pipeline_id, Lead.responsible_user_id).where(
                        Lead.account_id == account_id,
                        Lead.external_id.in_(missing_lead_exts),
                    )
                )).all()
                for ext_id, l_id, p_id, l_resp_id in lead_rows:
                    leads_cache[ext_id] = (l_id, p_id, l_resp_id)

            missing_user_exts = list({
                str(n.get("responsible_user_id"))
                for n in call_notes
                if n.get("id") is not None
                and n.get("responsible_user_id")
                and str(n.get("responsible_user_id")) not in users_cache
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

            async def _lookup_lead(ext_id: str) -> tuple:
                if not ext_id:
                    return None, None, None
                entry = leads_cache.get(ext_id)
                return entry if entry else (None, None, None)

            async def _lookup_user(ext_id: str) -> Optional[int]:
                if not ext_id:
                    return None
                return users_cache.get(ext_id)

            for note in call_notes:
                raw_note_id = note.get("id")
                if raw_note_id is None:
                    continue
                total_found += 1
                note_id = str(raw_note_id)
                params = note.get("params") if isinstance(note.get("params"), dict) else {}
                duration = _safe_int(params.get("duration"), 0)
                raw_link = params.get("link")
                link = raw_link.strip() if isinstance(raw_link, str) and raw_link.strip().startswith(("http://", "https://")) else None
                lead_ext_id = str(note.get("entity_id") or "")
                responsible_user_ext_id = str(note.get("responsible_user_id") or "")

                if note_id in existing_rows:
                    (
                        existing_row_id,
                        existing_rec_url,
                        existing_dur,
                        existing_lead_id,
                        existing_pipeline_id,
                        existing_amo_user_id,
                    ) = existing_rows[note_id]
                    row_updated = False
                    url_added = False
                    if (not existing_rec_url or not existing_rec_url.strip()) and link:
                        rec_res = await session.execute(
                            text("""
                                UPDATE qc_call_evaluations
                                SET recording_url = :link
                                WHERE id = :id
                                  AND (recording_url IS NULL OR btrim(recording_url) = '')
                            """),
                            {"id": existing_row_id, "link": link},
                        )
                        if rec_res.rowcount:
                            row_updated = True
                            url_added = True

                    meta_sets: List[str] = []
                    meta_params: Dict[str, Any] = {"id": existing_row_id}
                    if (not existing_dur or existing_dur <= 0) and duration > 0:
                        meta_sets.append("duration_seconds = COALESCE(NULLIF(duration_seconds, 0), :dur)")
                        meta_params["dur"] = duration

                    cand_lead_id = None
                    cand_pipeline_id = None
                    cand_amo_user_id = None
                    if existing_lead_id is None and lead_ext_id:
                        l_id, p_id, l_resp_id = await _lookup_lead(lead_ext_id)
                        if l_id is not None:
                            cand_lead_id = l_id
                            if existing_pipeline_id is None and p_id is not None:
                                cand_pipeline_id = p_id
                        if existing_amo_user_id is None and l_resp_id is not None and not responsible_user_ext_id:
                            cand_amo_user_id = l_resp_id
                    if existing_amo_user_id is None and cand_amo_user_id is None:
                        u_id = await _lookup_user(responsible_user_ext_id)
                        if u_id is None and lead_ext_id:
                            _, _, l_resp_id = await _lookup_lead(lead_ext_id)
                            u_id = l_resp_id
                        if u_id is not None:
                            cand_amo_user_id = u_id

                    if cand_lead_id is not None:
                        meta_sets.append("lead_id = COALESCE(lead_id, :lead_id)")
                        meta_params["lead_id"] = cand_lead_id
                    if cand_pipeline_id is not None:
                        meta_sets.append("pipeline_id = COALESCE(pipeline_id, :pipeline_id)")
                        meta_params["pipeline_id"] = cand_pipeline_id
                    if cand_amo_user_id is not None:
                        meta_sets.append("amo_user_id = COALESCE(amo_user_id, :amo_user_id)")
                        meta_params["amo_user_id"] = cand_amo_user_id

                    lead_backfilled = False
                    if meta_sets:
                        meta_res = await session.execute(
                            text(f"UPDATE qc_call_evaluations SET {', '.join(meta_sets)} WHERE id = :id"),
                            meta_params,
                        )
                        if meta_res.rowcount:
                            row_updated = True
                            if cand_lead_id is not None:
                                lead_backfilled = True

                    if url_added:
                        pending_ingested_notifications.append({
                            "account_id": account_id,
                            "external_call_id": note_id,
                            "lead_id": existing_lead_id if existing_lead_id is not None else cand_lead_id,
                            "duration_seconds": duration if duration > 0 else (existing_dur or 0),
                        })

                    has_recording = bool(existing_rec_url and existing_rec_url.strip()) or url_added
                    if lead_backfilled and has_recording:
                        pending_pin_notifications.append({
                            "account_id": account_id,
                            "external_call_id": note_id,
                            "lead_id": cand_lead_id,
                        })

                    if row_updated:
                        backfilled_recordings += 1
                        total_backfilled += 1
                    continue

                phone = str(params.get("phone") or "")
                direction = "in" if note.get("note_type") == "call_in" else "out"
                call_date = _safe_utc_dt(note.get("created_at"), fallback=job_started_at)

                # Кешированный поиск сделки
                lead_id, pipeline_id, lead_resp_id = await _lookup_lead(lead_ext_id)

                # Кешированный поиск менеджера
                amo_user_id = await _lookup_user(responsible_user_ext_id)
                if not amo_user_id:
                    amo_user_id = lead_resp_id

                # Сырой статус звонка из телефонии AmoCRM
                raw_call_status = params.get("call_status")
                call_status = None
                if raw_call_status is not None:
                    try:
                        call_status = int(raw_call_status)
                    except (ValueError, TypeError):
                        call_status = None

                # Сохраняем сырой звонок: квалификацию в skipped/pending делает quality_control
                batch_calls.append({
                    "account_id": account_id,
                    "external_call_id": note_id,
                    "lead_id": lead_id,
                    "pipeline_id": pipeline_id,
                    "amo_user_id": amo_user_id,
                    "phone": phone,
                    "call_direction": direction,
                    "call_date": call_date,
                    "duration_seconds": duration,
                    "recording_url": link,
                    "call_status": call_status,
                    "status": "raw",
                    "skip_reason": None,
                    "created_at": datetime.now(timezone.utc),
                })

            if batch_calls:
                insert_stmt = (
                    insert(QcCallEvaluation)
                    .values(batch_calls)
                    .on_conflict_do_nothing(index_elements=["account_id", "external_call_id"])
                    .returning(
                        QcCallEvaluation.external_call_id,
                        QcCallEvaluation.lead_id,
                        QcCallEvaluation.duration_seconds,
                    )
                )
                inserted_rows = (await session.execute(insert_stmt)).all()
                total_saved += len(inserted_rows)
                for ins_ext_id, ins_lead_id, ins_dur in inserted_rows:
                    pending_ingested_notifications.append({
                        "account_id": account_id,
                        "external_call_id": str(ins_ext_id),
                        "lead_id": ins_lead_id,
                        "duration_seconds": ins_dur,
                    })

            if pending_ingested_notifications:
                try:
                    async with session.begin_nested():
                        for payload in pending_ingested_notifications:
                            await session.execute(
                                text("SELECT pg_notify('call_ingested', :p)"),
                                {"p": json.dumps(payload)},
                            )
                except Exception as notify_err:
                    logger.debug(f"Account #{account_id}: call_ingested pg_notify skipped: {notify_err}")

            if pending_pin_notifications:
                try:
                    async with session.begin_nested():
                        for payload in pending_pin_notifications:
                            await session.execute(
                                text("SELECT pg_notify('call_pin_candidate', :p)"),
                                {"p": json.dumps(payload)},
                            )
                except Exception as notify_err:
                    logger.debug(f"Account #{account_id}: call_pin_candidate pg_notify skipped: {notify_err}")

            if is_backfill:
                await session.execute(
                    update(CallSyncState)
                    .where(CallSyncState.account_id == account_id)
                    .values(
                        backfill_page=page + 1,
                        backfill_last_first_id=current_first_id,
                        updated_at=datetime.now(timezone.utc),
                    )
                )

            if batch_calls or backfilled_recordings or is_backfill:
                await session.commit()

            if len(notes) < 250:
                break
            page += 1
        else:
            hit_limit = True
            logger.warning(
                f"Account #{account_id}: calls sync hit max pages limit ({MAX_CALL_PAGES}) "
                f"at page {page} (is_backfill={is_backfill})."
            )

        if had_error or hit_limit:
            if (
                hit_limit
                and not is_backfill
                and not had_error
                and max_seen_updated_at is not None
                and window_from is not None
                and last_synced_at is not None
                and max_seen_updated_at > window_from
            ):
                safe_cursor = min(max_seen_updated_at + timedelta(minutes=5) - timedelta(seconds=1), job_started_at)
                if safe_cursor > last_synced_at:
                    state_values: Dict[str, Any] = {
                        "last_call_synced_at": safe_cursor,
                        "updated_at": datetime.now(timezone.utc),
                    }
                    if legacy_backfill_done and not sync_backfill_done:
                        state_values["backfill_done"] = True
                    await session.execute(
                        update(CallSyncState)
                        .where(CallSyncState.account_id == account_id)
                        .values(**state_values)
                    )
                    await session.commit()
                    logger.warning(
                        f"Account #{account_id}: incremental calls sync hit MAX_CALL_PAGES ({MAX_CALL_PAGES}) "
                        f"with found={total_found}, saved={total_saved}; advanced last_call_synced_at to "
                        f"{safe_cursor.isoformat()} (max_seen_updated_at={max_seen_updated_at.isoformat()}, "
                        f"next window_from={(safe_cursor - timedelta(minutes=5)).isoformat()}) to prevent deadlock."
                    )
                    return False

            logger.warning(
                f"Incomplete calls sync for account #{account_id}: "
                f"found={total_found}, saved={total_saved}, is_backfill={is_backfill}, "
                f"had_error={had_error}, hit_limit={hit_limit}, page={page}. "
                f"Cursor and backfill_done will NOT be advanced."
            )
            return False

        # Обновляем курсор и флаг завершения бэкфилла в call_sync_state только при чистом завершении
        final_values: Dict[str, Any] = {
            "last_call_synced_at": job_started_at,
            "updated_at": job_started_at,
        }
        if is_backfill or legacy_backfill_done:
            final_values["backfill_done"] = True
        if is_backfill:
            final_values["backfill_page"] = 1
            final_values["backfill_last_first_id"] = None
        await session.execute(
            update(CallSyncState)
            .where(CallSyncState.account_id == account_id)
            .values(**final_values)
        )
        await session.commit()

        logger.info(
            f"Completed calls sync for account #{account_id}: "
            f"found={total_found}, saved={total_saved}, backfilled={total_backfilled}, is_backfill={is_backfill}"
        )
        return True

    except Exception as e:
        logger.error(f"Error in run_calls_sync for account #{account_id}: {e}", exc_info=True)
        try:
            await session.rollback()
        except Exception:
            pass
        return False
