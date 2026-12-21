import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm.attributes import flag_modified

from app.models import (
    Account, Lead, Pipeline, AmoUser,
    QcSettings, QcCallEvaluation
)
from app.core.security import decrypt_token
from app.core.crm_client import crm_client

logger = logging.getLogger("CallsSync")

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

        try:
            amo_token = decrypt_token(acc.encrypted_token)
        except Exception as e:
            logger.error(f"Cannot decrypt token for account #{account_id}: {e}")
            return False

        if not amo_token:
            return False

        # 2. Получаем курсор последней синхронизации звонков (get_or_create QcSettings)
        qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
        qc_res = await session.execute(qc_stmt)
        qc_settings = qc_res.scalar_one_or_none()
        if not qc_settings:
            qc_settings = QcSettings(account_id=account_id)
            session.add(qc_settings)
            await session.flush()

        # 3. Фиксируем временное окно и параметры синхронизации
        job_started_at = datetime.now(timezone.utc)
        anomaly_cfg = dict(acc.anomaly_settings or {})
        calls_backfill_done = anomaly_cfg.get("calls_backfill_done", False)

        filter_params: Dict[str, Any] = {
            "filter[note_type]": "call_in,call_out",
            "limit": 250,
        }

        # Если бэкфилл уже выполнен — берем инкрементальную дельту по курсору
        is_backfill = not calls_backfill_done
        if not is_backfill:
            last_synced_at = qc_settings.last_call_synced_at
            if not last_synced_at:
                # Fallback если qc_settings только что создана, но бэкфилл уже отмечен выполненным:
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
        last_first_id = None
        if is_backfill:
            try:
                saved_page = int(anomaly_cfg.get("calls_backfill_page") or 1)
                start_page = max(1, saved_page)
            except (ValueError, TypeError):
                start_page = 1
            last_first_id = anomaly_cfg.get("calls_backfill_last_first_id")
            if start_page > 1:
                logger.info(f"Account #{account_id}: resuming calls backfill from page {start_page}...")

        page = start_page
        max_page = start_page + MAX_CALL_PAGES - 1 if is_backfill else MAX_CALL_PAGES
        total_found = 0
        total_saved = 0
        had_error = False
        hit_limit = False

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

            # Loop detection
            current_first_id = notes[0].get("id") if notes else None
            if current_first_id is not None and current_first_id == last_first_id:
                logger.warning(
                    f"Account #{account_id}: detected calls pagination loop on page {page} "
                    f"(first_id={current_first_id}). Breaking."
                )
                break
            last_first_id = current_first_id

            call_notes = [n for n in notes if n.get("note_type") in ("call_in", "call_out")]
            if not call_notes:
                if is_backfill:
                    anomaly_cfg = dict(acc.anomaly_settings or {})
                    anomaly_cfg["calls_backfill_page"] = page + 1
                    anomaly_cfg["calls_backfill_last_first_id"] = current_first_id
                    acc.anomaly_settings = anomaly_cfg
                    flag_modified(acc, "anomaly_settings")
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
                ).where(
                    QcCallEvaluation.account_id == account_id,
                    QcCallEvaluation.external_call_id.in_(note_ids)
                )
                for ext_cid, row_id, rec_url in (await session.execute(existing_stmt)).all():
                    existing_rows[ext_cid] = (row_id, rec_url)

            batch_calls = []
            backfilled_recordings = 0

            for note in call_notes:
                raw_note_id = note.get("id")
                if raw_note_id is None:
                    continue
                total_found += 1
                note_id = str(raw_note_id)
                if note_id in existing_rows:
                    existing_row_id, existing_rec_url = existing_rows[note_id]
                    if not existing_rec_url:
                        p_tmp = note.get("params") or {}
                        raw_l = p_tmp.get("link")
                        if isinstance(raw_l, str) and raw_l.strip().startswith("http"):
                            await session.execute(
                                update(QcCallEvaluation)
                                .where(
                                    QcCallEvaluation.id == existing_row_id,
                                    QcCallEvaluation.recording_url.is_(None),
                                )
                                .values(recording_url=raw_l.strip())
                            )
                            backfilled_recordings += 1
                    continue

                lead_ext_id = str(note.get("entity_id") or "")
                params = note.get("params") or {}
                duration = int(params.get("duration") or 0)

                raw_link = params.get("link")
                link = raw_link.strip() if isinstance(raw_link, str) and raw_link.strip().startswith("http") else None

                phone = str(params.get("phone") or "")
                direction = "in" if note.get("note_type") == "call_in" else "out"
                call_created_ts = note.get("created_at") or int(job_started_at.timestamp())
                call_date = datetime.fromtimestamp(call_created_ts, tz=timezone.utc)

                # Кешированный поиск сделки
                lead_id = None
                pipeline_id = None
                lead_resp_id = None
                if lead_ext_id:
                    if lead_ext_id not in leads_cache:
                        l_row = (await session.execute(
                            select(Lead.id, Lead.pipeline_id, Lead.responsible_user_id).where(
                                Lead.account_id == account_id,
                                Lead.external_id == lead_ext_id,
                            )
                        )).first()
                        leads_cache[lead_ext_id] = (l_row[0], l_row[1], l_row[2]) if l_row else None
                    if leads_cache[lead_ext_id]:
                        lead_id, pipeline_id, lead_resp_id = leads_cache[lead_ext_id]

                # Кешированный поиск менеджера
                responsible_user_ext_id = str(note.get("responsible_user_id") or "")
                amo_user_id = None
                if responsible_user_ext_id:
                    if responsible_user_ext_id not in users_cache:
                        u_row = (await session.execute(
                            select(AmoUser.id).where(
                                AmoUser.account_id == account_id,
                                AmoUser.external_id == responsible_user_ext_id,
                            )
                        )).scalar_one_or_none()
                        users_cache[responsible_user_ext_id] = u_row
                    amo_user_id = users_cache[responsible_user_ext_id]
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
                insert_stmt = insert(QcCallEvaluation).values(batch_calls).on_conflict_do_nothing(
                    index_elements=["account_id", "external_call_id"]
                )
                await session.execute(insert_stmt)
                total_saved += len(batch_calls)

            if is_backfill:
                anomaly_cfg = dict(acc.anomaly_settings or {})
                anomaly_cfg["calls_backfill_page"] = page + 1
                anomaly_cfg["calls_backfill_last_first_id"] = current_first_id
                acc.anomaly_settings = anomaly_cfg
                flag_modified(acc, "anomaly_settings")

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
            logger.warning(
                f"Incomplete calls sync for account #{account_id}: "
                f"found={total_found}, saved={total_saved}, is_backfill={is_backfill}, "
                f"had_error={had_error}, hit_limit={hit_limit}, page={page}. "
                f"Cursor and calls_backfill_done will NOT be advanced."
            )
            return False

        # Обновляем курсор и флаг завершения бэкфилла только при чистом завершении
        if qc_settings:
            qc_settings.last_call_synced_at = job_started_at
            qc_settings.updated_at = job_started_at
        if is_backfill:
            anomaly_cfg = dict(acc.anomaly_settings or {})
            anomaly_cfg["calls_backfill_done"] = True
            anomaly_cfg.pop("calls_backfill_page", None)
            anomaly_cfg.pop("calls_backfill_last_first_id", None)
            acc.anomaly_settings = anomaly_cfg
            flag_modified(acc, "anomaly_settings")
        await session.commit()

        logger.info(
            f"Completed calls sync for account #{account_id}: "
            f"found={total_found}, saved={total_saved}, is_backfill={is_backfill}"
        )
        return True

    except Exception as e:
        logger.error(f"Error in run_calls_sync for account #{account_id}: {e}", exc_info=True)
        try:
            await session.rollback()
        except Exception:
            pass
        return False
