import asyncio
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import asyncpg
from fastapi import HTTPException
from sqlalchemy import and_, desc, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import decrypt_token
from app.models import Account, AmoUser, CallTranscript, Lead, QcCallEvaluation
from app.modules.transcription.client import (
    close_transcription_http_client,
    fetch_audio_bytes,
    get_audio_duration_seconds,
    identify_manager_speaker_with_decision2,
    normalize_gemini_model,
    transcribe_with_flash,
    transcribe_with_gemini_transcribe,
)
from app.modules.transcription.metrics import (
    compute_speech_metrics,
    format_transcript_text,
    map_speakers_to_roles,
)
from app.modules.transcription.settings import (
    MAX_CUSTOM_VOCAB_ITEMS,
    normalize_vocab_list,
    parse_transcription_settings,
)

logger = logging.getLogger("TranscriptionService")

MAX_ATTEMPTS = 3
STALE_PROCESSING_MINUTES = 5
WORKER_CONCURRENCY = 2
_RETRYABLE_STATUS_RE = re.compile(r"\b(?:429|500|502|503|504)\b")
_RETRYABLE_KEYWORDS = (
    "timeout",
    "timed out",
    "connection",
    "network",
    "rate limit",
    "quota",
    "temporarily unavailable",
    "overloaded",
)


def _is_retryable_error(exc: Exception) -> bool:
    """Returns True for transient HTTP/network/rate-limit errors eligible for retry backoff."""
    if isinstance(exc, ValueError):
        return False
    if isinstance(exc, (TimeoutError, asyncio.TimeoutError, ConnectionError)):
        return True
    status_code = getattr(exc, "status_code", None)
    if status_code is None:
        resp = getattr(exc, "response", None)
        status_code = getattr(resp, "status_code", None)
    if status_code in (429, 500, 502, 503, 504):
        return True
    exc_name = exc.__class__.__name__.lower()
    if any(k in exc_name for k in ("timeout", "connecterror", "networkerror", "transporterror", "remotedisconnected")):
        return True
    msg = str(exc).lower()
    if _RETRYABLE_STATUS_RE.search(msg):
        return True
    return any(token in msg for token in _RETRYABLE_KEYWORDS)


def _normalize_asyncpg_dsn() -> str:
    dsn = settings.DATABASE_URL
    if dsn.startswith("postgresql+asyncpg://"):
        return dsn.replace("postgresql+asyncpg://", "postgresql://", 1)
    return dsn


async def _emit_transcript_ready(session: AsyncSession, tr: CallTranscript) -> None:
    payload = json.dumps({
        "transcript_id": tr.id,
        "call_id": tr.call_id,
        "account_id": tr.account_id,
        "external_call_id": tr.external_call_id,
        "status": tr.status,
    })
    await session.execute(
        text("SELECT pg_notify('call_transcript_ready', :payload)"),
        {"payload": payload},
    )


async def build_crm_vocabulary(
    session: AsyncSession,
    account: Account,
    custom_terms: List[str],
    auto_vocab: bool = True,
) -> List[str]:
    """Merges subdomain/context hints, active AmoUser names, and custom terms (deduped, max 1000)."""
    terms: List[str] = []
    if auto_vocab:
        if account.subdomain:
            terms.append(account.subdomain.replace("-", " ").replace("_", " ").strip())
        ctx = (account.ai_company_context or "").strip()
        if ctx:
            # Take concise lines/first sentence fragments without dumping long paragraphs
            for line in ctx.splitlines():
                clean = line.strip(" -•*\t")
                if 2 <= len(clean) <= 60:
                    terms.append(clean)
                if len(terms) >= 25:
                    break
        user_names = (
            await session.execute(
                select(AmoUser.name).where(
                    AmoUser.account_id == account.id,
                    AmoUser.is_archived == False,
                )
            )
        ).scalars().all()
        terms.extend(str(n).strip() for n in user_names if n)

    terms.extend(custom_terms or [])
    return normalize_vocab_list(terms, cap=MAX_CUSTOM_VOCAB_ITEMS)


async def discover_and_queue_calls(session: AsyncSession) -> int:
    """Finds eligible calls in qc_call_evaluations (read-only) and queues pending call_transcripts."""
    accounts = (
        await session.execute(
            select(Account).where(
                Account.ai_enabled == True,
                Account.status == "connected",
                Account.sync_status == "active",
            )
        )
    ).scalars().all()

    now_utc = datetime.now(timezone.utc)
    queued_total = 0

    for acc in accounts:
        cfg = parse_transcription_settings(acc.transcription_settings)
        if not cfg["is_enabled"]:
            continue

        activated_dt = cfg["activated_at_dt"]
        if activated_dt is None:
            activated_dt = now_utc
            await session.execute(
                text("""
                    UPDATE accounts
                    SET transcription_settings = COALESCE(transcription_settings, '{}'::jsonb)
                        || jsonb_build_object('activated_at', CAST(:ts AS text))
                    WHERE id = :acc_id
                      AND (
                          transcription_settings->>'activated_at' IS NULL
                          OR btrim(transcription_settings->>'activated_at') = ''
                      )
                """),
                {"acc_id": acc.id, "ts": now_utc.isoformat()},
            )
            await session.commit()
            logger.warning(
                f"Transcription activated_at was missing for account #{acc.id}; persisted {now_utc.isoformat()}"
            )
            raw_persisted = (
                await session.execute(
                    text("SELECT transcription_settings->>'activated_at' FROM accounts WHERE id = :acc_id"),
                    {"acc_id": acc.id},
                )
            ).scalar_one_or_none()
            if raw_persisted:
                try:
                    parsed_dt = datetime.fromisoformat(str(raw_persisted).strip().replace("Z", "+00:00"))
                    activated_dt = parsed_dt if parsed_dt.tzinfo else parsed_dt.replace(tzinfo=timezone.utc)
                except ValueError:
                    activated_dt = now_utc
        min_dur = int(cfg["min_duration_sec"])
        max_dur = int(cfg["max_duration_sec"])
        disabled_pipes = list(cfg["disabled_pipeline_ids"])

        requeue_res = await session.execute(
            text("""
                UPDATE call_transcripts ct
                SET status = 'pending',
                    skip_reason = NULL,
                    error_message = NULL,
                    attempts = 0,
                    next_retry_at = NULL,
                    processing_started_at = NULL,
                    updated_at = NOW()
                FROM qc_call_evaluations q
                WHERE ct.account_id = :acc_id
                  AND ct.status = 'skipped'
                  AND ct.skip_reason = 'Missing recording URL'
                  AND q.account_id = ct.account_id
                  AND q.external_call_id = ct.external_call_id
                  AND q.recording_url IS NOT NULL
                  AND btrim(q.recording_url) <> ''
            """),
            {"acc_id": acc.id},
        )
        queued_total += int(requeue_res.rowcount or 0)

        if disabled_pipes:
            res = await session.execute(
                text("""
                    INSERT INTO call_transcripts (account_id, external_call_id, call_id, status, mode, language_codes, attempts)
                    SELECT q.account_id, q.external_call_id, q.id, 'pending', :mode, CAST(:langs AS jsonb), 0
                    FROM qc_call_evaluations q
                    WHERE q.account_id = :acc_id
                      AND (q.call_status = 4 OR (q.call_status IS NULL AND q.duration_seconds > 0))
                      AND q.duration_seconds > 0
                      AND q.duration_seconds >= :min_dur
                      AND q.duration_seconds <= :max_dur
                      AND q.recording_url IS NOT NULL
                      AND btrim(q.recording_url) <> ''
                      AND q.call_date >= :activated_at
                      AND (q.pipeline_id IS NULL OR NOT (q.pipeline_id = ANY(:disabled_pipes)))
                      AND NOT EXISTS (
                          SELECT 1 FROM call_transcripts ct
                          WHERE ct.account_id = q.account_id
                            AND ct.external_call_id = q.external_call_id
                      )
                    ORDER BY q.call_date ASC, q.id ASC
                    LIMIT 100
                    ON CONFLICT (account_id, external_call_id) DO NOTHING
                """),
                {
                    "acc_id": acc.id,
                    "mode": cfg["mode"],
                    "langs": json.dumps(cfg["language_codes"]),
                    "min_dur": min_dur,
                    "max_dur": max_dur,
                    "activated_at": activated_dt,
                    "disabled_pipes": disabled_pipes,
                },
            )
        else:
            res = await session.execute(
                text("""
                    INSERT INTO call_transcripts (account_id, external_call_id, call_id, status, mode, language_codes, attempts)
                    SELECT q.account_id, q.external_call_id, q.id, 'pending', :mode, CAST(:langs AS jsonb), 0
                    FROM qc_call_evaluations q
                    WHERE q.account_id = :acc_id
                      AND (q.call_status = 4 OR (q.call_status IS NULL AND q.duration_seconds > 0))
                      AND q.duration_seconds > 0
                      AND q.duration_seconds >= :min_dur
                      AND q.duration_seconds <= :max_dur
                      AND q.recording_url IS NOT NULL
                      AND btrim(q.recording_url) <> ''
                      AND q.call_date >= :activated_at
                      AND NOT EXISTS (
                          SELECT 1 FROM call_transcripts ct
                          WHERE ct.account_id = q.account_id
                            AND ct.external_call_id = q.external_call_id
                      )
                    ORDER BY q.call_date ASC, q.id ASC
                    LIMIT 100
                    ON CONFLICT (account_id, external_call_id) DO NOTHING
                """),
                {
                    "acc_id": acc.id,
                    "mode": cfg["mode"],
                    "langs": json.dumps(cfg["language_codes"]),
                    "min_dur": min_dur,
                    "max_dur": max_dur,
                    "activated_at": activated_dt,
                },
            )
        queued_total += int(res.rowcount or 0)

    if queued_total > 0:
        await session.commit()
    return queued_total


async def recover_stale_transcripts(session: AsyncSession) -> int:
    """Moves stale 'processing' transcripts back to 'pending' (or 'failed' after max attempts)."""
    res = await session.execute(
        text("""
            UPDATE call_transcripts
            SET status = CASE WHEN attempts < :max_attempts THEN 'pending' ELSE 'failed' END,
                error_message = CASE
                    WHEN attempts < :max_attempts THEN error_message
                    ELSE COALESCE(error_message, 'Timed out while processing')
                END,
                processing_started_at = NULL,
                next_retry_at = NULL,
                updated_at = NOW()
            WHERE status = 'processing'
              AND (
                  processing_started_at IS NULL
                  OR processing_started_at < NOW() - make_interval(mins => :stale_mins)
              )
        """),
        {"max_attempts": MAX_ATTEMPTS, "stale_mins": STALE_PROCESSING_MINUTES},
    )
    recovered = int(res.rowcount or 0)
    if recovered > 0:
        await session.commit()
    return recovered


async def claim_pending_transcripts(session: AsyncSession, limit: int = WORKER_CONCURRENCY) -> List[int]:
    """Round-robin fair claim of pending transcripts across accounts using FOR UPDATE SKIP LOCKED."""
    res = await session.execute(
        text("""
            WITH ranked AS (
                SELECT ct.id, ROW_NUMBER() OVER (PARTITION BY ct.account_id ORDER BY ct.id ASC) AS rn
                FROM call_transcripts ct
                JOIN accounts a ON a.id = ct.account_id
                WHERE ct.status = 'pending'
                  AND (ct.next_retry_at IS NULL OR ct.next_retry_at <= NOW())
                  AND a.ai_enabled = TRUE
                  AND a.status = 'connected'
                  AND a.sync_status = 'active'
                  AND COALESCE(lower(btrim(a.transcription_settings->>'is_enabled')), 'false') = 'true'
            ),
            picked AS (
                SELECT ct.id
                FROM call_transcripts ct
                JOIN ranked r ON r.id = ct.id
                ORDER BY r.rn ASC, ct.id ASC
                LIMIT :limit
                FOR UPDATE OF ct SKIP LOCKED
            )
            UPDATE call_transcripts ct
            SET status = 'processing',
                processing_started_at = NOW(),
                next_retry_at = NULL,
                attempts = ct.attempts + 1,
                error_message = NULL,
                updated_at = NOW()
            FROM picked
            WHERE ct.id = picked.id
            RETURNING ct.id
        """),
        {"limit": limit},
    )
    ids = [int(r[0]) for r in res.fetchall()]
    await session.commit()
    return ids


async def process_transcript(
    session: AsyncSession,
    transcript_id: int,
    model_override: Optional[str] = None,
    force: bool = False,
) -> CallTranscript:
    """Downloads audio, transcribes, maps speaker roles, computes metrics, and emits pg_notify."""
    tr = (
        await session.execute(select(CallTranscript).where(CallTranscript.id == transcript_id))
    ).scalar_one_or_none()
    if not tr:
        raise HTTPException(status_code=404, detail="Transcript not found")

    if force:
        now_utc = datetime.now(timezone.utc)
        started_at = tr.processing_started_at
        if started_at is not None and started_at.tzinfo is None:
            started_at = started_at.replace(tzinfo=timezone.utc)
        if (
            tr.status == "processing"
            and started_at is not None
            and started_at > now_utc - timedelta(minutes=STALE_PROCESSING_MINUTES)
        ):
            raise HTTPException(
                status_code=409,
                detail="Transcript is currently processing. Please try again shortly.",
            )
        tr.status = "processing"
        tr.processing_started_at = now_utc
        tr.next_retry_at = None
        tr.attempts = int(tr.attempts or 0) + 1
        tr.error_message = None
        tr.skip_reason = None
        await session.commit()

    acc = (await session.execute(select(Account).where(Account.id == tr.account_id))).scalar_one_or_none()
    if not acc:
        tr.status = "failed"
        tr.error_message = "Account not found"
        tr.processing_started_at = None
        tr.next_retry_at = None
        await _emit_transcript_ready(session, tr)
        await session.commit()
        return tr

    # Read-only fetch of call metadata from qc_call_evaluations
    call_row = None
    if tr.call_id is not None:
        call_row = (
            await session.execute(
                select(
                    QcCallEvaluation.id,
                    QcCallEvaluation.recording_url,
                    QcCallEvaluation.duration_seconds,
                    QcCallEvaluation.call_direction,
                ).where(QcCallEvaluation.id == tr.call_id)
            )
        ).mappings().first()
    if call_row is None:
        call_row = (
            await session.execute(
                select(
                    QcCallEvaluation.id,
                    QcCallEvaluation.recording_url,
                    QcCallEvaluation.duration_seconds,
                    QcCallEvaluation.call_direction,
                ).where(
                    QcCallEvaluation.account_id == tr.account_id,
                    QcCallEvaluation.external_call_id == tr.external_call_id,
                )
            )
        ).mappings().first()

    if not call_row or not str(call_row["recording_url"] or "").strip():
        tr.status = "skipped"
        tr.skip_reason = "Missing recording URL"
        tr.processing_started_at = None
        tr.next_retry_at = None
        await _emit_transcript_ready(session, tr)
        await session.commit()
        return tr

    if not acc.ai_encrypted_token:
        tr.status = "failed"
        tr.error_message = "AI token is not configured for account"
        tr.processing_started_at = None
        tr.next_retry_at = None
        await _emit_transcript_ready(session, tr)
        await session.commit()
        return tr

    cfg = parse_transcription_settings(acc.transcription_settings)
    mode = cfg["mode"]
    lang_codes = list(cfg["language_codes"])
    selected_model = normalize_gemini_model(model_override or cfg["model"], cfg["model"])

    try:
        api_key = decrypt_token(acc.ai_encrypted_token)
        audio_bytes, mime = await fetch_audio_bytes(str(call_row["recording_url"]).strip())
        real_dur = await asyncio.to_thread(get_audio_duration_seconds, audio_bytes, mime)
        eff_dur = float(real_dur) if (real_dur is not None and real_dur > 0) else float(call_row["duration_seconds"] or 0)

        tr.audio_mime = mime
        tr.audio_duration_sec = round(real_dur, 3) if real_dur is not None else float(call_row["duration_seconds"] or 0)
        tr.mode = mode
        tr.language_codes = lang_codes

        if not force and (eff_dur < cfg["min_duration_sec"] or eff_dur > cfg["max_duration_sec"]):
            tr.status = "skipped"
            tr.skip_reason = (
                f"Audio duration {eff_dur:.1f}s outside [{cfg['min_duration_sec']}s, {cfg['max_duration_sec']}s]"
            )
            tr.processing_started_at = None
            tr.next_retry_at = None
            await _emit_transcript_ready(session, tr)
            await session.commit()
            return tr

        vocab = await build_crm_vocabulary(session, acc, cfg["custom_vocabulary"], cfg["auto_vocab_from_crm"])
        diarization_enabled = (mode == "VERBATIM" and eff_dur <= cfg["max_diarization_sec"])
        diarization_skipped = (mode == "VERBATIM" and not diarization_enabled)

        use_flash = "transcribe" not in selected_model.lower()
        if use_flash:
            raw_segments, detected_lang, model_used = await transcribe_with_flash(
                api_key=api_key,
                model=selected_model,
                audio_bytes=audio_bytes,
                mime=mime,
                language_codes=lang_codes,
                custom_vocabulary=vocab,
            )
        else:
            raw_segments, detected_lang, model_used = await transcribe_with_gemini_transcribe(
                api_key=api_key,
                model=selected_model,
                audio_bytes=audio_bytes,
                mime=mime,
                mode=mode,
                language_codes=lang_codes,
                custom_vocabulary=vocab,
                diarization=diarization_enabled,
            )

        segments, speaker_map = map_speakers_to_roles(raw_segments, call_row["call_direction"])
        if not use_flash:
            non_ivr_speakers = {
                str(s.get("speakerRaw") or "")
                for s in segments
                if s.get("role") != "ivr" and s.get("speakerRaw")
            }
            if len(non_ivr_speakers) >= 2:
                chosen_mgr = await identify_manager_speaker_with_decision2(
                    segments,
                    api_key=api_key,
                    call_direction=call_row["call_direction"],
                )
                if chosen_mgr:
                    segments, speaker_map = map_speakers_to_roles(
                        raw_segments,
                        call_row["call_direction"],
                        manager_speaker_override=chosen_mgr,
                    )
        metrics = compute_speech_metrics(segments, eff_dur, diarization_skipped=diarization_skipped)
        raw_text = format_transcript_text(segments)
        if not raw_segments or not (raw_text or "").strip():
            tr.provider_model = model_used
            tr.detected_language = detected_lang
            tr.segments = []
            tr.speaker_map = {}
            tr.speech_metrics = None
            tr.raw_text = None
            tr.status = "skipped"
            tr.skip_reason = "empty_audio_transcript"
            tr.error_message = None
            tr.processing_started_at = None
            tr.next_retry_at = None
            await _emit_transcript_ready(session, tr)
            await session.commit()
            return tr

        tr.provider_model = model_used
        tr.detected_language = detected_lang
        tr.segments = segments
        tr.speaker_map = speaker_map
        tr.speech_metrics = metrics
        tr.raw_text = raw_text
        tr.status = "completed"
        tr.skip_reason = None
        tr.error_message = None
        tr.processing_started_at = None
        tr.next_retry_at = None
        await _emit_transcript_ready(session, tr)
        await session.commit()
        return tr
    except Exception as exc:
        logger.warning(f"Transcription #{transcript_id} failed: {exc}")
        attempts = int(tr.attempts or 0)
        err_msg = str(exc)[:1000]
        await session.rollback()
        err_tr = (
            await session.execute(select(CallTranscript).where(CallTranscript.id == transcript_id))
        ).scalar_one_or_none()
        if err_tr is None:
            return tr
        if _is_retryable_error(exc) and attempts < MAX_ATTEMPTS:
            delay_seconds = 60 * (3 ** max(attempts - 1, 0))
            err_tr.status = "pending"
            err_tr.next_retry_at = datetime.now(timezone.utc) + timedelta(seconds=delay_seconds)
            err_tr.error_message = err_msg
            err_tr.processing_started_at = None
            await session.commit()
            return err_tr
        err_tr.status = "failed"
        err_tr.error_message = err_msg
        err_tr.processing_started_at = None
        err_tr.next_retry_at = None
        await _emit_transcript_ready(session, err_tr)
        await session.commit()
        return err_tr


async def _listen_loop(wakeup: asyncio.Event) -> None:
    dsn = _normalize_asyncpg_dsn()
    while True:
        conn: Optional[asyncpg.Connection] = None
        try:
            conn = await asyncpg.connect(dsn=dsn)

            def _cb(_connection, _pid, _channel, _payload):
                wakeup.set()

            await conn.add_listener("call_ingested", _cb)
            await conn.add_listener("call_pin_candidate", _cb)
            logger.info("Transcription LISTEN active on 'call_ingested', 'call_pin_candidate'")
            while True:
                await asyncio.sleep(30.0)
                await conn.execute("SELECT 1")
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.warning(f"Transcription LISTEN error: {e}; reconnecting in 3s")
            await asyncio.sleep(3.0)
        finally:
            if conn is not None:
                try:
                    await conn.close()
                except Exception:
                    pass


async def _run_claimed_item(transcript_id: int, sem: asyncio.Semaphore) -> None:
    async with sem:
        async with AsyncSessionLocal() as session:
            tr = await process_transcript(session, transcript_id)
            logger.info(
                f"Transcription processed #{tr.id} (acc={tr.account_id}, ext={tr.external_call_id}): "
                f"status={tr.status} model={tr.provider_model}"
            )


async def transcription_background_worker() -> None:
    """Standalone background worker discovering and transcribing eligible calls."""
    wakeup = asyncio.Event()
    listener_task = asyncio.create_task(_listen_loop(wakeup), name="transcription_listen")
    sem = asyncio.Semaphore(WORKER_CONCURRENCY)
    logger.info("Transcription Background Worker started.")
    try:
        while True:
            wakeup.clear()
            try:
                async with AsyncSessionLocal() as session:
                    await recover_stale_transcripts(session)
                    await discover_and_queue_calls(session)
                    claimed_ids = await claim_pending_transcripts(session, limit=WORKER_CONCURRENCY)

                if claimed_ids:
                    results = await asyncio.gather(
                        *(_run_claimed_item(tid, sem) for tid in claimed_ids),
                        return_exceptions=True,
                    )
                    for tid, res in zip(claimed_ids, results):
                        if isinstance(res, Exception):
                            logger.error(f"Transcription worker task failed for #{tid}: {res}", exc_info=res)
                    continue
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"Transcription worker loop error: {e}", exc_info=True)

            try:
                await asyncio.wait_for(wakeup.wait(), timeout=10.0)
            except asyncio.TimeoutError:
                pass
    finally:
        listener_task.cancel()
        await asyncio.gather(listener_task, return_exceptions=True)
        await close_transcription_http_client()
        logger.info("Transcription Background Worker stopped.")


def _serialize_item(tr: CallTranscript, call_meta: Any, lead_name: Optional[str], mgr_name: Optional[str]) -> Dict[str, Any]:
    segs = tr.segments if isinstance(tr.segments, list) else []
    raw_text = tr.raw_text or ""
    preview = (raw_text[:220] + "…") if len(raw_text) > 220 else (raw_text or None)
    call_date = call_meta["call_date"].isoformat() if (call_meta and call_meta.get("call_date")) else None
    return {
        "id": tr.id,
        "accountId": tr.account_id,
        "callId": tr.call_id,
        "externalCallId": tr.external_call_id,
        "status": tr.status,
        "skipReason": tr.skip_reason,
        "providerModel": tr.provider_model,
        "detectedLanguage": tr.detected_language,
        "callDirection": call_meta.get("call_direction") if call_meta else None,
        "callDate": call_date,
        "durationSeconds": call_meta.get("duration_seconds") if call_meta else None,
        "phone": call_meta.get("phone") if call_meta else None,
        "leadId": call_meta.get("lead_id") if call_meta else None,
        "leadName": lead_name,
        "managerName": mgr_name,
        "amoUserId": call_meta.get("amo_user_id") if call_meta else None,
        "segmentCount": len(segs),
        "previewText": preview,
        "speechMetrics": tr.speech_metrics,
        "errorMessage": tr.error_message,
        "createdAt": tr.created_at.isoformat() if tr.created_at else None,
        "updatedAt": tr.updated_at.isoformat() if tr.updated_at else None,
    }


async def list_transcripts(
    session: AsyncSession,
    *,
    account_id: Optional[int] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    page: int = 1,
    page_size: int = 20,
) -> Dict[str, Any]:
    filters = []
    if account_id is not None:
        filters.append(CallTranscript.account_id == account_id)
    if status and status != "all":
        filters.append(CallTranscript.status == status)
    if search and search.strip():
        q = f"%{search.strip()}%"
        filters.append(
            or_(
                CallTranscript.external_call_id.ilike(q),
                CallTranscript.raw_text.ilike(q),
                CallTranscript.call_id.in_(
                    select(QcCallEvaluation.id).where(QcCallEvaluation.phone.ilike(q))
                ),
            )
        )

    where_clause = and_(*filters) if filters else True
    total = int(
        (await session.execute(select(func.count(CallTranscript.id)).where(where_clause))).scalar() or 0
    )

    stmt = (
        select(
            CallTranscript,
            QcCallEvaluation.call_direction,
            QcCallEvaluation.call_date,
            QcCallEvaluation.duration_seconds,
            QcCallEvaluation.phone,
            QcCallEvaluation.lead_id,
            QcCallEvaluation.amo_user_id,
            Lead.name.label("lead_name"),
            AmoUser.name.label("manager_name"),
        )
        .outerjoin(
            QcCallEvaluation,
            or_(
                QcCallEvaluation.id == CallTranscript.call_id,
                and_(
                    CallTranscript.call_id.is_(None),
                    QcCallEvaluation.account_id == CallTranscript.account_id,
                    QcCallEvaluation.external_call_id == CallTranscript.external_call_id,
                ),
            ),
        )
        .outerjoin(Lead, Lead.id == QcCallEvaluation.lead_id)
        .outerjoin(AmoUser, AmoUser.id == QcCallEvaluation.amo_user_id)
        .where(where_clause)
        .order_by(desc(CallTranscript.created_at), desc(CallTranscript.id))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = (await session.execute(stmt)).all()
    items = [
        _serialize_item(
            row[0],
            {
                "call_direction": row[1],
                "call_date": row[2],
                "duration_seconds": row[3],
                "phone": row[4],
                "lead_id": row[5],
                "amo_user_id": row[6],
            },
            row[7],
            row[8],
        )
        for row in rows
    ]
    return {"items": items, "total": total, "page": page, "pageSize": page_size}


async def get_transcript_detail(session: AsyncSession, transcript_id: int) -> Tuple[CallTranscript, Dict[str, Any]]:
    stmt = (
        select(
            CallTranscript,
            QcCallEvaluation.call_direction,
            QcCallEvaluation.call_date,
            QcCallEvaluation.duration_seconds,
            QcCallEvaluation.phone,
            QcCallEvaluation.lead_id,
            QcCallEvaluation.amo_user_id,
            QcCallEvaluation.recording_url,
            Lead.name.label("lead_name"),
            AmoUser.name.label("manager_name"),
        )
        .outerjoin(
            QcCallEvaluation,
            or_(
                QcCallEvaluation.id == CallTranscript.call_id,
                and_(
                    CallTranscript.call_id.is_(None),
                    QcCallEvaluation.account_id == CallTranscript.account_id,
                    QcCallEvaluation.external_call_id == CallTranscript.external_call_id,
                ),
            ),
        )
        .outerjoin(Lead, Lead.id == QcCallEvaluation.lead_id)
        .outerjoin(AmoUser, AmoUser.id == QcCallEvaluation.amo_user_id)
        .where(CallTranscript.id == transcript_id)
    )
    row = (await session.execute(stmt)).first()
    if not row:
        raise HTTPException(status_code=404, detail="Transcript not found")

    tr = row[0]
    data = _serialize_item(
        tr,
        {
            "call_direction": row[1],
            "call_date": row[2],
            "duration_seconds": row[3],
            "phone": row[4],
            "lead_id": row[5],
            "amo_user_id": row[6],
        },
        row[8],
        row[9],
    )
    data.update({
        "recordingUrl": row[7],
        "rawText": tr.raw_text,
        "segments": tr.segments,
        "speakerMap": tr.speaker_map,
        "languageCodes": tr.language_codes,
        "mode": tr.mode,
        "audioDurationSec": tr.audio_duration_sec,
        "audioMime": tr.audio_mime,
        "attempts": int(tr.attempts or 0),
    })
    return tr, data


async def retranscribe_call(
    session: AsyncSession,
    transcript_id: int,
    model_override: Optional[str] = None,
) -> Dict[str, Any]:
    """Re-runs transcription for a call using an optional model override (admin only)."""
    tr = (
        await session.execute(select(CallTranscript).where(CallTranscript.id == transcript_id))
    ).scalar_one_or_none()
    if not tr:
        raise HTTPException(status_code=404, detail="Transcript not found")

    target_model = model_override
    if not target_model:
        acc = (await session.execute(select(Account).where(Account.id == tr.account_id))).scalar_one_or_none()
        cfg = parse_transcription_settings(acc.transcription_settings if acc else None)
        target_model = cfg["retranscribe_model"]

    await process_transcript(session, transcript_id, model_override=target_model, force=True)
    _, detail = await get_transcript_detail(session, transcript_id)
    return detail
