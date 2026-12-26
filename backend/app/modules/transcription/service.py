import asyncio
import json
import logging
import os
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import asyncpg
from fastapi import HTTPException
from sqlalchemy import Boolean, Float, and_, case, cast, delete, desc, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import decrypt_token
from app.models import Account, AmoUser, CallTranscript, CallTranscriptTag, Lead, QcCallEvaluation, SpeechTag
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
    reassign_roles_and_metrics,
)
from app.modules.transcription.settings import (
    MAX_CUSTOM_VOCAB_ITEMS,
    normalize_vocab_list,
    parse_transcription_settings,
)
from app.modules.transcription.tagging import (
    fetch_matched_tags_by_transcript_ids,
    normalize_phrase_list,
    retag_account_transcripts,
    sync_transcript_tags,
)

logger = logging.getLogger("TranscriptionService")

MAX_ATTEMPTS = 3
STALE_PROCESSING_MINUTES = 5
WORKER_CONCURRENCY = max(1, int(os.getenv("TRANSCRIPTION_WORKER_CONCURRENCY", "5")))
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
_OVERLOAD_KEYWORDS = (
    "503",
    "unavailable",
    "high demand",
    "overloaded",
)


def _is_overload_error(exc: Exception) -> bool:
    """Returns True for temporary 503 / overload / high-demand errors eligible for reserve model fallback."""
    status_code = getattr(exc, "status_code", None)
    if status_code is None:
        resp = getattr(exc, "response", None)
        status_code = getattr(resp, "status_code", None)
    if status_code == 503:
        return True
    msg = str(exc).lower()
    return any(token in msg for token in _OVERLOAD_KEYWORDS)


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
    t0 = time.monotonic()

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
        tr.updated_at = datetime.now(timezone.utc)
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
        tr.updated_at = datetime.now(timezone.utc)
        await _emit_transcript_ready(session, tr)
        await session.commit()
        return tr

    if not acc.ai_encrypted_token:
        tr.status = "failed"
        tr.error_message = "AI token is not configured for account"
        tr.processing_started_at = None
        tr.next_retry_at = None
        tr.updated_at = datetime.now(timezone.utc)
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
            tr.updated_at = datetime.now(timezone.utc)
            await _emit_transcript_ready(session, tr)
            await session.commit()
            return tr

        vocab = await build_crm_vocabulary(session, acc, cfg["custom_vocabulary"], cfg["auto_vocab_from_crm"])
        diarization_enabled = (mode == "VERBATIM" and eff_dur <= cfg["max_diarization_sec"])
        diarization_skipped = (mode == "VERBATIM" and not diarization_enabled)

        raw_reserve = str(cfg.get("retranscribe_model") or "").strip()
        reserve_model = ""
        if raw_reserve:
            try:
                reserve_model = normalize_gemini_model(raw_reserve)
            except ValueError:
                reserve_model = ""

        async def _call_transcribe_model(target_model: str) -> Tuple[List[Dict[str, Any]], Optional[str], str, bool]:
            is_flash = "transcribe" not in target_model.lower()
            if is_flash:
                segs, lang, used = await transcribe_with_flash(
                    api_key=api_key,
                    model=target_model,
                    audio_bytes=audio_bytes,
                    mime=mime,
                    language_codes=lang_codes,
                    custom_vocabulary=vocab,
                )
            else:
                segs, lang, used = await transcribe_with_gemini_transcribe(
                    api_key=api_key,
                    model=target_model,
                    audio_bytes=audio_bytes,
                    mime=mime,
                    mode=mode,
                    language_codes=lang_codes,
                    custom_vocabulary=vocab,
                    diarization=diarization_enabled,
                )
            return segs, lang, used, is_flash

        try:
            raw_segments, detected_lang, model_used, use_flash = await _call_transcribe_model(selected_model)
        except Exception as primary_exc:
            can_fallback = (
                model_override is None
                and bool(reserve_model)
                and reserve_model != selected_model
                and _is_overload_error(primary_exc)
            )
            if not can_fallback:
                raise
            logger.warning(
                f"Transcription #{transcript_id}: primary model '{selected_model}' overloaded "
                f"({primary_exc}); falling back to reserve model '{reserve_model}'"
            )
            raw_segments, detected_lang, model_used, use_flash = await _call_transcribe_model(reserve_model)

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
            tr.updated_at = datetime.now(timezone.utc)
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
        tr.updated_at = datetime.now(timezone.utc)
        try:
            async with session.begin_nested():
                await sync_transcript_tags(session, tr.account_id, tr.id, segments, raw_text)
        except Exception as tag_exc:
            logger.warning(f"Dictionary tagging failed for transcript #{tr.id}: {tag_exc}")
        await _emit_transcript_ready(session, tr)
        await session.commit()
        elapsed_sec = time.monotonic() - t0
        logger.info(
            f"Transcript #{tr.id} completed: acc={tr.account_id} call={tr.external_call_id} "
            f"model={model_used} dur={eff_dur:.1f}s elapsed={elapsed_sec:.2f}s"
        )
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
            err_tr.updated_at = datetime.now(timezone.utc)
            await session.commit()
            return err_tr
        err_tr.status = "failed"
        err_tr.error_message = err_msg
        err_tr.processing_started_at = None
        err_tr.next_retry_at = None
        err_tr.updated_at = datetime.now(timezone.utc)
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
    logger.info(f"Transcription Background Worker started (concurrency={WORKER_CONCURRENCY}).")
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


def _parse_date_param(d_str: Optional[str], is_end: bool = False) -> Optional[datetime]:
    if not d_str:
        return None
    d_clean = d_str.strip()
    if not d_clean:
        return None
    try:
        if "T" in d_clean:
            dt = datetime.fromisoformat(d_clean.replace("Z", "+00:00"))
        else:
            time_part = "23:59:59.999999+00:00" if is_end else "00:00:00+00:00"
            dt = datetime.fromisoformat(f"{d_clean}T{time_part}")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def build_call_transcript_join():
    """SQL join predicate linking CallTranscript to QcCallEvaluation (handles call_id IS NULL)."""
    return or_(
        CallTranscript.call_id == QcCallEvaluation.id,
        and_(
            CallTranscript.call_id.is_(None),
            CallTranscript.account_id == QcCallEvaluation.account_id,
            CallTranscript.external_call_id == QcCallEvaluation.external_call_id,
        ),
    )


def _round_or_none(val: Any, digits: int = 4) -> Optional[float]:
    if val is None:
        return None
    return round(float(val), digits)


def _serialize_agg_speech_row(row: Any) -> Optional[Dict[str, Any]]:
    sample = int(row.sample_count or 0) if row is not None else 0
    if sample <= 0:
        return None
    return {
        "sampleCount": sample,
        "avgTalkRatioManager": _round_or_none(row.avg_talk_mgr, 4),
        "avgTalkRatioClient": _round_or_none(row.avg_talk_cli, 4),
        "avgSilenceRatio": _round_or_none(row.avg_silence, 4),
        "avgPauseCount": _round_or_none(row.avg_pause_cnt, 2),
        "avgMaxPauseSec": _round_or_none(row.avg_max_pause, 2),
        "avgOverlapCount": _round_or_none(row.avg_overlap_cnt, 2),
        "avgWpsManager": _round_or_none(row.avg_wps_mgr, 2),
    }


async def fetch_aggregated_speech_metrics_by_manager(
    session: AsyncSession,
    base_conditions: List[Any],
    *,
    include_overall: bool = False,
) -> Tuple[Dict[Optional[int], Dict[str, Any]], Optional[Dict[str, Any]]]:
    """
    Aggregates CallTranscript.speech_metrics grouped by QcCallEvaluation.amo_user_id
    reusing caller's base_conditions (which may reference QcCallEvaluation and Lead).
    Speaker-specific averages guard against diarizationSkipped = true.
    """
    sm = CallTranscript.speech_metrics
    diar_ok = func.coalesce(cast(sm["diarizationSkipped"].astext, Boolean), False) == False

    def _agg_cols():
        return (
            func.count(CallTranscript.id).label("sample_count"),
            func.avg(case((diar_ok, cast(sm["talkRatioManager"].astext, Float)))).label("avg_talk_mgr"),
            func.avg(case((diar_ok, cast(sm["talkRatioClient"].astext, Float)))).label("avg_talk_cli"),
            func.avg(cast(sm["silenceRatio"].astext, Float)).label("avg_silence"),
            func.avg(cast(sm["pauseCount"].astext, Float)).label("avg_pause_cnt"),
            func.avg(cast(sm["maxPauseSec"].astext, Float)).label("avg_max_pause"),
            func.avg(case((diar_ok, cast(sm["overlapCount"].astext, Float)))).label("avg_overlap_cnt"),
            func.avg(case((diar_ok, cast(sm["wpsManager"].astext, Float)))).label("avg_wps_mgr"),
        )

    common_where = [
        *base_conditions,
        CallTranscript.status == "completed",
        CallTranscript.speech_metrics.isnot(None),
    ]

    mgr_stmt = (
        select(QcCallEvaluation.amo_user_id, *_agg_cols())
        .select_from(QcCallEvaluation)
        .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
        .join(CallTranscript, build_call_transcript_join())
        .where(*common_where)
        .group_by(QcCallEvaluation.amo_user_id)
    )
    by_manager: Dict[Optional[int], Dict[str, Any]] = {}
    for row in (await session.execute(mgr_stmt)).all():
        serialized = _serialize_agg_speech_row(row)
        if serialized is not None:
            by_manager[row.amo_user_id] = serialized

    overall: Optional[Dict[str, Any]] = None
    if include_overall:
        overall_stmt = (
            select(*_agg_cols())
            .select_from(QcCallEvaluation)
            .outerjoin(Lead, QcCallEvaluation.lead_id == Lead.id)
            .join(CallTranscript, build_call_transcript_join())
            .where(*common_where)
        )
        o_row = (await session.execute(overall_stmt)).first()
        overall = _serialize_agg_speech_row(o_row)

    return by_manager, overall


async def fetch_transcript_meta_by_call_ids(
    session: AsyncSession,
    call_refs: List[Tuple[int, int, str]],
) -> Dict[int, Dict[str, Any]]:
    """
    Batch-loads CallTranscript id & speech_metrics for a list of (call_id, account_id, external_call_id).
    Returns { call_id: { "transcriptId": int, "speechMetrics": dict | None } }.
    """
    if not call_refs:
        return {}
    call_ids = [r[0] for r in call_refs]
    acc_ids = list({r[1] for r in call_refs})
    ext_ids = list({r[2] for r in call_refs if r[2]})
    ext_to_call_id = {(r[1], r[2]): r[0] for r in call_refs if r[2]}

    conds = [CallTranscript.call_id.in_(call_ids)]
    if ext_ids:
        conds.append(
            and_(
                CallTranscript.account_id.in_(acc_ids),
                CallTranscript.external_call_id.in_(ext_ids),
            )
        )

    rows = (
        await session.execute(
            select(
                CallTranscript.id,
                CallTranscript.call_id,
                CallTranscript.account_id,
                CallTranscript.external_call_id,
                CallTranscript.speech_metrics,
                CallTranscript.status,
            ).where(or_(*conds))
        )
    ).all()

    out: Dict[int, Dict[str, Any]] = {}
    for tr_id, tr_call_id, tr_acc_id, tr_ext_id, sm, tr_status in rows:
        target_call_id = tr_call_id if (tr_call_id in call_ids) else ext_to_call_id.get((tr_acc_id, tr_ext_id))
        if target_call_id is None:
            continue
        existing = out.get(target_call_id)
        if existing is not None and existing.get("_status") == "completed" and tr_status != "completed":
            continue
        out[target_call_id] = {
            "transcriptId": int(tr_id),
            "speechMetrics": sm if isinstance(sm, dict) else None,
            "_status": tr_status,
        }
    return out


def _serialize_item(
    tr: CallTranscript,
    call_meta: Any,
    lead_name: Optional[str],
    mgr_name: Optional[str],
    matched_tags: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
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
        "matchedTags": matched_tags or [],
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
    amo_user_id: Optional[int] = None,
    manager_ids: Optional[List[int]] = None,
    pipeline_ids: Optional[List[int]] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    direction: Optional[str] = None,
    detected_language: Optional[str] = None,
    tag_id: Optional[int] = None,
    page: int = 1,
    page_size: int = 20,
) -> Dict[str, Any]:
    join_cond = build_call_transcript_join()
    filters = []
    if account_id is not None:
        filters.append(CallTranscript.account_id == account_id)
    if status and status != "all":
        filters.append(CallTranscript.status == status)
    if manager_ids:
        filters.append(QcCallEvaluation.amo_user_id.in_(manager_ids))
    elif amo_user_id is not None:
        filters.append(QcCallEvaluation.amo_user_id == amo_user_id)
    if pipeline_ids:
        filters.append(QcCallEvaluation.pipeline_id.in_(pipeline_ids))
    d_from = _parse_date_param(date_from, is_end=False)
    if d_from:
        filters.append(func.coalesce(QcCallEvaluation.call_date, CallTranscript.created_at) >= d_from)
    d_to = _parse_date_param(date_to, is_end=True)
    if d_to:
        filters.append(func.coalesce(QcCallEvaluation.call_date, CallTranscript.created_at) <= d_to)
    if direction and direction.strip().lower() not in ("all", ""):
        dir_norm = direction.strip().lower()
        if dir_norm in ("in", "inbound"):
            filters.append(func.lower(QcCallEvaluation.call_direction).in_(("in", "inbound")))
        elif dir_norm in ("out", "outbound"):
            filters.append(func.lower(QcCallEvaluation.call_direction).in_(("out", "outbound")))
        else:
            filters.append(func.lower(QcCallEvaluation.call_direction) == dir_norm)
    if detected_language and detected_language.strip().lower() not in ("all", ""):
        lang_norm = detected_language.strip().lower()
        filters.append(func.lower(CallTranscript.detected_language).like(f"{lang_norm}%"))
    if tag_id is not None:
        tag_subq = select(CallTranscriptTag.transcript_id).where(CallTranscriptTag.tag_id == tag_id)
        if account_id is not None:
            tag_subq = tag_subq.where(CallTranscriptTag.account_id == account_id)
        filters.append(CallTranscript.id.in_(tag_subq))
    if search and search.strip():
        q = f"%{search.strip()}%"
        filters.append(
            or_(
                CallTranscript.external_call_id.ilike(q),
                CallTranscript.raw_text.ilike(q),
                QcCallEvaluation.phone.ilike(q),
            )
        )

    where_clause = and_(*filters) if filters else True
    total = int(
        (
            await session.execute(
                select(func.count(CallTranscript.id))
                .select_from(CallTranscript)
                .outerjoin(QcCallEvaluation, join_cond)
                .where(where_clause)
            )
        ).scalar()
        or 0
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
        .select_from(CallTranscript)
        .outerjoin(QcCallEvaluation, join_cond)
        .outerjoin(Lead, Lead.id == QcCallEvaluation.lead_id)
        .outerjoin(AmoUser, AmoUser.id == QcCallEvaluation.amo_user_id)
        .where(where_clause)
        .order_by(desc(CallTranscript.created_at), desc(CallTranscript.id))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = (await session.execute(stmt)).all()
    tags_map = await fetch_matched_tags_by_transcript_ids(session, [row[0].id for row in rows])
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
            matched_tags=tags_map.get(row[0].id, []),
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
        .select_from(CallTranscript)
        .outerjoin(QcCallEvaluation, build_call_transcript_join())
        .outerjoin(Lead, Lead.id == QcCallEvaluation.lead_id)
        .outerjoin(AmoUser, AmoUser.id == QcCallEvaluation.amo_user_id)
        .where(CallTranscript.id == transcript_id)
    )
    row = (await session.execute(stmt)).first()
    if not row:
        raise HTTPException(status_code=404, detail="Transcript not found")

    tr = row[0]
    tags_map = await fetch_matched_tags_by_transcript_ids(session, [tr.id])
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
        matched_tags=tags_map.get(tr.id, []),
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


async def reassign_transcript_roles(
    session: AsyncSession,
    account_id: Optional[int],
    transcript_id: int,
    manager_speaker: str,
) -> Dict[str, Any]:
    """Reassigns manager/client speaker roles without re-calling Gemini and re-runs dictionary tagging."""
    tr = (
        await session.execute(select(CallTranscript).where(CallTranscript.id == transcript_id))
    ).scalar_one_or_none()
    if not tr:
        raise HTTPException(status_code=404, detail="Transcript not found")
    if account_id is not None and tr.account_id != account_id:
        raise HTTPException(status_code=403, detail="Access denied to this transcript")

    segs = tr.segments if isinstance(tr.segments, list) else []
    if not segs:
        raise HTTPException(status_code=400, detail="Transcript has no diarized segments")

    target_spk = (manager_speaker or "").strip()
    valid_non_ivr = {
        str(s.get("speakerRaw") or "").strip()
        for s in segs
        if isinstance(s, dict) and str(s.get("role") or "").strip().lower() != "ivr" and str(s.get("speakerRaw") or "").strip()
    }
    if not target_spk or target_spk not in valid_non_ivr:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid managerSpeaker '{target_spk}'. Valid options: {sorted(valid_non_ivr)}",
        )

    existing_metrics = tr.speech_metrics if isinstance(tr.speech_metrics, dict) else {}
    diar_skipped = bool(existing_metrics.get("diarizationSkipped", False))

    updated_segments, speaker_map, raw_text, speech_metrics = reassign_roles_and_metrics(
        segs,
        manager_spk=target_spk,
        total_duration_sec=tr.audio_duration_sec,
        diarization_skipped=diar_skipped,
    )
    tr.segments = updated_segments
    tr.speaker_map = speaker_map
    tr.raw_text = raw_text
    tr.speech_metrics = speech_metrics
    tr.updated_at = datetime.now(timezone.utc)

    try:
        async with session.begin_nested():
            await sync_transcript_tags(session, tr.account_id, tr.id, updated_segments, raw_text)
    except Exception as tag_exc:
        logger.warning(f"Dictionary tagging failed during reassign_roles for transcript #{tr.id}: {tag_exc}")

    await session.commit()
    _, detail = await get_transcript_detail(session, transcript_id)
    return detail


def _serialize_speech_tag(tag: SpeechTag, hit_calls_count: int = 0) -> Dict[str, Any]:
    return {
        "id": tag.id,
        "accountId": tag.account_id,
        "name": tag.name,
        "color": tag.color or "indigo",
        "category": tag.category or "custom",
        "speakerRole": tag.speaker_role or "any",
        "includePhrases": list(tag.include_phrases or []),
        "excludePhrases": list(tag.exclude_phrases or []),
        "isActive": bool(tag.is_active),
        "hitCallsCount": int(hit_calls_count or 0),
        "createdAt": tag.created_at.isoformat() if tag.created_at else None,
        "updatedAt": tag.updated_at.isoformat() if tag.updated_at else None,
    }


async def list_speech_tags(session: AsyncSession, account_id: int) -> List[Dict[str, Any]]:
    rows = (
        await session.execute(
            select(
                SpeechTag,
                func.count(CallTranscriptTag.transcript_id).label("hit_calls_count"),
            )
            .outerjoin(
                CallTranscriptTag,
                and_(
                    CallTranscriptTag.tag_id == SpeechTag.id,
                    CallTranscriptTag.account_id == account_id,
                ),
            )
            .where(SpeechTag.account_id == account_id)
            .group_by(SpeechTag.id)
            .order_by(SpeechTag.is_active.desc(), SpeechTag.name.asc(), SpeechTag.id.asc())
        )
    ).all()
    return [_serialize_speech_tag(tag, int(cnt or 0)) for tag, cnt in rows]


async def create_speech_tag(
    session: AsyncSession,
    account_id: int,
    *,
    name: str,
    color: str = "indigo",
    category: str = "custom",
    speaker_role: str = "any",
    include_phrases: List[str],
    exclude_phrases: List[str],
    is_active: bool = True,
) -> Dict[str, Any]:
    clean_name = (name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Tag name is required")
    inc = normalize_phrase_list(include_phrases)
    if not inc:
        raise HTTPException(status_code=400, detail="At least one include phrase is required")
    exc = normalize_phrase_list(exclude_phrases)
    role_norm = (speaker_role or "any").strip().lower()
    if role_norm not in ("any", "manager", "client"):
        raise HTTPException(status_code=400, detail="speakerRole must be 'any', 'manager', or 'client'")

    tag = SpeechTag(
        account_id=account_id,
        name=clean_name,
        color=(color or "indigo").strip() or "indigo",
        category=(category or "custom").strip() or "custom",
        speaker_role=role_norm,
        include_phrases=inc,
        exclude_phrases=exc,
        is_active=bool(is_active),
    )
    session.add(tag)
    await session.commit()
    await session.refresh(tag)
    return _serialize_speech_tag(tag, 0)


async def update_speech_tag(
    session: AsyncSession,
    account_id: int,
    tag_id: int,
    *,
    name: Optional[str] = None,
    color: Optional[str] = None,
    category: Optional[str] = None,
    speaker_role: Optional[str] = None,
    include_phrases: Optional[List[str]] = None,
    exclude_phrases: Optional[List[str]] = None,
    is_active: Optional[bool] = None,
) -> Dict[str, Any]:
    tag = (
        await session.execute(
            select(SpeechTag).where(SpeechTag.id == tag_id, SpeechTag.account_id == account_id)
        )
    ).scalar_one_or_none()
    if not tag:
        raise HTTPException(status_code=404, detail="Speech tag not found")

    if name is not None:
        clean_name = name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Tag name cannot be empty")
        tag.name = clean_name
    if color is not None:
        tag.color = color.strip() or "indigo"
    if category is not None:
        tag.category = category.strip() or "custom"
    if speaker_role is not None:
        role_norm = speaker_role.strip().lower()
        if role_norm not in ("any", "manager", "client"):
            raise HTTPException(status_code=400, detail="speakerRole must be 'any', 'manager', or 'client'")
        tag.speaker_role = role_norm
    if include_phrases is not None:
        inc = normalize_phrase_list(include_phrases)
        if not inc:
            raise HTTPException(status_code=400, detail="At least one include phrase is required")
        tag.include_phrases = inc
    if exclude_phrases is not None:
        tag.exclude_phrases = normalize_phrase_list(exclude_phrases)
    if is_active is not None:
        tag.is_active = bool(is_active)

    tag.updated_at = datetime.now(timezone.utc)
    await session.commit()
    await session.refresh(tag)
    hit_cnt = int(
        (
            await session.execute(
                select(func.count(CallTranscriptTag.transcript_id)).where(
                    CallTranscriptTag.account_id == account_id,
                    CallTranscriptTag.tag_id == tag.id,
                )
            )
        ).scalar()
        or 0
    )
    return _serialize_speech_tag(tag, hit_cnt)


async def delete_speech_tag(session: AsyncSession, account_id: int, tag_id: int) -> None:
    tag = (
        await session.execute(
            select(SpeechTag).where(SpeechTag.id == tag_id, SpeechTag.account_id == account_id)
        )
    ).scalar_one_or_none()
    if not tag:
        raise HTTPException(status_code=404, detail="Speech tag not found")
    await session.delete(tag)
    await session.commit()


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
