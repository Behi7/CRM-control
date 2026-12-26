import asyncio
import json
import logging
import re
import secrets
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from urllib.parse import urlparse
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, delete, text
from sqlalchemy.orm import selectinload
from sqlalchemy.orm.attributes import flag_modified
from app.core.database import get_db
from app.core.security import (
    require_admin, hash_password, encrypt_token, decrypt_token
)
from app.core.openai_client import (
    normalize_ai_provider,
    normalize_openai_model,
    openai_test_connection,
)
from app.core.semantic_clusters import (
    ALLOWED_PERIOD_DAYS,
    normalize_tree_schedule,
    parse_qc_tree_settings,
)
from app.core.module_access import parse_module_settings, parse_qc_settings
from app.modules.ai_chat.agent import normalize_thinking_level
from app.modules.call_pins.router import (
    _load_supported_custom_fields,
    apply_call_pins_settings_update,
)
from app.modules.call_pins.service import ensure_webhook_secret, normalize_input_source
from app.modules.transcription.settings import (
    apply_transcription_settings_update,
    parse_transcription_settings,
    serialize_transcription_settings_fields,
)
from app.core.crm_client import CrmClient
from app.models import Account, User, Notification, QcSettings, CustomFieldDefinition, QcCallEvaluation
from app.modules.admin.schemas import (
    CreateAccountDto, PatchAccountDto, UpdateAiSettingsDto, TestAiDto
)

router = APIRouter(prefix="/admin", tags=["Admin"], dependencies=[Depends(require_admin)])
logger = logging.getLogger(__name__)

REQUIRED_AMO_WEBHOOK_EVENTS = [
    "add_lead",
    "update_lead",
    "status_lead",
    "note_lead",
    "add_task",
    "update_task",
    "delete_task",
]


def _extract_webhook_events(raw_settings: Any) -> set[str]:
    if isinstance(raw_settings, dict):
        return {str(k) for k, v in raw_settings.items() if v}
    if isinstance(raw_settings, list):
        return {str(x) for x in raw_settings if x}
    return set()

def _default_disabled_module_settings() -> dict:
    """Начальное состояние дополнительного модуля при создании аккаунта: выключен и скрыт."""
    return {"is_enabled": False, "visibility_level": 1}


_WEBHOOK_HOST_RE = re.compile(r"^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$")


def _build_webhook_url(request: Request, account_id: int, secret: str) -> str:
    raw_proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",", 1)[0].strip().lower()
    proto = raw_proto if raw_proto in ("https", "http") else "https"
    raw_host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",", 1)[0].strip()
    if _WEBHOOK_HOST_RE.match(raw_host):
        host = raw_host
    else:
        fallback_host = (request.url.netloc or "").strip()
        host = fallback_host if _WEBHOOK_HOST_RE.match(fallback_host) else "localhost"
    return f"{proto}://{host}/webhooks/amocrm/{account_id}/{secret}"


def _reset_account_modules(account: Account) -> None:
    """Сбрасывает все опциональные модули аккаунта в выключенное и скрытое состояние."""
    account.ai_enabled = False
    account.chat_settings = _default_disabled_module_settings()
    account.anomaly_settings = _default_disabled_module_settings()
    account.predictions_settings = _default_disabled_module_settings()
    account.crm_nodes_settings = _default_disabled_module_settings()
    account.telegram_bots_settings = _default_disabled_module_settings()
    account.call_pins_settings = _default_disabled_module_settings()
    account.transcription_settings = _default_disabled_module_settings()
    flag_modified(account, "chat_settings")
    flag_modified(account, "anomaly_settings")
    flag_modified(account, "predictions_settings")
    flag_modified(account, "crm_nodes_settings")
    flag_modified(account, "telegram_bots_settings")
    flag_modified(account, "call_pins_settings")
    flag_modified(account, "transcription_settings")


def serialize_account(acc: Account) -> dict:
    anomaly_cfg = dict(acc.anomaly_settings or {})
    chat_cfg = dict(acc.chat_settings or {})
    pred_cfg = dict(acc.predictions_settings or {})
    nodes_cfg = dict(acc.crm_nodes_settings or {})
    tg_cfg = dict(acc.telegram_bots_settings or {})
    pins_cfg = dict(acc.call_pins_settings or {})
    
    # Safely inspect relationships to avoid triggering async lazy-loading (MissingGreenlet)
    qc_rel = acc.__dict__.get("qc_settings")
    qc_enabled, qc_visibility = parse_qc_settings(qc_rel)

    anomaly_enabled, anomaly_visibility = parse_module_settings(anomaly_cfg)
    chat_enabled, chat_visibility = parse_module_settings(chat_cfg)
    pred_enabled, pred_visibility = parse_module_settings(pred_cfg)
    nodes_enabled, nodes_visibility = parse_module_settings(nodes_cfg)
    tg_enabled, tg_visibility = parse_module_settings(tg_cfg)
    pins_enabled, pins_visibility = parse_module_settings(pins_cfg)
    tr_settings = parse_transcription_settings(acc.transcription_settings)

    users_rel = acc.__dict__.get("users") or []
    viewer_users = [
        {"id": u.id, "email": u.email, "role": u.role}
        for u in users_rel
        if getattr(u, "role", None) == "viewer"
    ]

    return {
        "id": acc.id,
        "subdomain": acc.subdomain,
        "externalAccountId": acc.external_account_id,
        "baseDomain": acc.base_domain,
        "tokenExpiresAt": acc.token_expires_at.isoformat() if acc.token_expires_at else None,
        "tokenStatus": acc.token_status,
        "subscriptionStatus": acc.subscription_status,
        "status": acc.status,
        "syncStatus": acc.sync_status,
        "timezone": acc.timezone,
        "lastSyncedAt": acc.last_synced_at.isoformat() if acc.last_synced_at else None,
        "backfillStatus": acc.backfill_status,
        "backfillError": acc.backfill_error,
        "backfillErrorAt": acc.backfill_error_at.isoformat() if acc.backfill_error_at else None,
        "aiEnabled": acc.ai_enabled,
        "aiModel": acc.ai_model,
        "aiCompanyContext": acc.ai_company_context,
        "createdAt": acc.created_at.isoformat() if acc.created_at else None,
        "users": viewer_users,
        "qcEnabled": qc_enabled,
        "qcVisibility": qc_visibility,
        "anomalyEnabled": anomaly_enabled,
        "anomalyVisibility": anomaly_visibility,
        "chatEnabled": chat_enabled,
        "chatVisibility": chat_visibility,
        "predictionsEnabled": pred_enabled,
        "predictionsVisibility": pred_visibility,
        "crmNodesEnabled": nodes_enabled,
        "crmNodesVisibility": nodes_visibility,
        "telegramBotsEnabled": tg_enabled,
        "telegramBotsVisibility": tg_visibility,
        "callPinsEnabled": pins_enabled,
        "callPinsVisibility": pins_visibility,
        "transcriptionEnabled": tr_settings["is_enabled"],
        "transcriptionVisibility": tr_settings["visibility_level"],
        "transcriptionActivatedAt": tr_settings["activated_at"],
        "hasWebhookSecret": bool(str(acc.webhook_secret or pins_cfg.get("webhook_secret") or "").strip()),
    }

@router.get("/accounts")
async def list_accounts(db: AsyncSession = Depends(get_db)):
    stmt = (
        select(Account)
        .options(selectinload(Account.users), selectinload(Account.qc_settings))
        .order_by(Account.created_at.desc())
    )
    res = await db.execute(stmt)
    accounts = res.scalars().all()
    return [serialize_account(a) for a in accounts]

def normalize_subdomain_and_base(subdomain: str, base_domain: str = "amocrm.ru") -> tuple[str, str]:
    sub = (subdomain or "").strip().lower()
    base = (base_domain or "amocrm.ru").strip().lower()
    if "://" in sub:
        sub = sub.split("://", 1)[1]
    sub = sub.split("/")[0].split("?")[0].strip()
    if sub.endswith(".kommo.com"):
        sub = sub[:-10]
        base = "kommo.com"
    elif sub.endswith(".amocrm.ru"):
        sub = sub[:-10]
        base = "amocrm.ru"
    elif sub.endswith(".amocrm.com"):
        sub = sub[:-11]
        base = "amocrm.com"
    sub = sub.strip(".")
    return sub, base

@router.post("/accounts")
async def create_account(dto: CreateAccountDto, db: AsyncSession = Depends(get_db)):
    clean_subdomain, base_domain = normalize_subdomain_and_base(dto.subdomain, dto.baseDomain)
    clean_token = dto.token.strip()

    print(f"[Admin] create_account started: subdomain='{clean_subdomain}', base='{base_domain}', email='{dto.email}'")

    if not clean_subdomain:
        raise HTTPException(status_code=400, detail="Субдомен не может быть пустым")
    if not clean_token:
        raise HTTPException(status_code=400, detail="Токен авторизации не может быть пустым")

    # 1. Verify token with AmoCRM
    resp = await CrmClient.request(
        subdomain=clean_subdomain,
        base_domain=base_domain,
        token=clean_token,
        method="GET",
        path="/api/v4/account",
        timeout=15.0,
        retries=2,
    )
    print(f"[Admin] create_account: amoCRM responded with HTTP {resp.status_code}")
    if resp.status_code != 200:
        err_detail = "Неверный ответ от amoCRM"
        try:
            amo_err = resp.json()
            err_detail = amo_err.get("detail") or amo_err.get("title") or resp.text[:200]
        except Exception:
            err_detail = resp.text[:200] or f"HTTP {resp.status_code}"

        if resp.status_code == 401:
            raise HTTPException(status_code=400, detail=f"Ошибка авторизации amoCRM (401): {err_detail}. Проверьте правильность токена.")
        elif resp.status_code == 404:
            raise HTTPException(status_code=400, detail=f"Субдомен '{clean_subdomain}.{base_domain}' не найден в amoCRM (404).")
        else:
            raise HTTPException(status_code=502, detail=f"amoCRM вернул ошибку {resp.status_code}: {err_detail}")

    amo_data = resp.json()
    ext_id = str(amo_data.get("id"))
    tz = amo_data.get("timezone", "UTC")

    # 2. Check conflict
    existing_acc_stmt = select(Account).where(
        Account.subdomain == clean_subdomain,
        Account.base_domain == base_domain
    )
    res = await db.execute(existing_acc_stmt)
    existing_acc = res.scalar_one_or_none()
    if existing_acc and existing_acc.status != "disconnected":
        raise HTTPException(status_code=409, detail="Аккаунт с таким субдоменом уже существует")

    clean_email = dto.email.strip().lower()
    user_stmt = select(User).where(User.email == clean_email)
    user_res = await db.execute(user_stmt)
    if user_res.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Email already exists")

    encrypted_token = encrypt_token(clean_token)
    pw_hash = await asyncio.to_thread(hash_password, dto.password)

    token_expires_at = None
    if dto.tokenExpiresAt:
        try:
            token_expires_at = datetime.fromisoformat(dto.tokenExpiresAt.replace("Z", "+00:00"))
        except Exception:
            pass

    if existing_acc:
        existing_acc.external_account_id = ext_id
        existing_acc.encrypted_token = encrypted_token
        existing_acc.token_expires_at = token_expires_at
        existing_acc.token_status = "active"
        existing_acc.subscription_status = "active"
        existing_acc.status = "connected"
        existing_acc.sync_status = "active"
        existing_acc.timezone = tz
        existing_acc.backfill_status = "pending"
        existing_acc.backfill_error = None
        ensure_webhook_secret(existing_acc)
        _reset_account_modules(existing_acc)
        account = existing_acc
    else:
        account = Account(
            subdomain=clean_subdomain,
            base_domain=base_domain,
            external_account_id=ext_id,
            encrypted_token=encrypted_token,
            token_expires_at=token_expires_at,
            timezone=tz,
            backfill_status="pending",
            ai_enabled=False,
            chat_settings=_default_disabled_module_settings(),
            anomaly_settings=_default_disabled_module_settings(),
            predictions_settings=_default_disabled_module_settings(),
            crm_nodes_settings=_default_disabled_module_settings(),
            telegram_bots_settings=_default_disabled_module_settings(),
            call_pins_settings=_default_disabled_module_settings(),
            transcription_settings=_default_disabled_module_settings(),
            webhook_secret=secrets.token_urlsafe(24),
        )
        db.add(account)
        await db.flush()

    qc_stmt = select(QcSettings).where(QcSettings.account_id == account.id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    if qc:
        qc.is_enabled = False
        qc.visibility_level = 1
    else:
        db.add(QcSettings(account_id=account.id, is_enabled=False, visibility_level=1))

    new_user = User(
        email=clean_email,
        password_hash=pw_hash,
        role="viewer",
        account_id=account.id,
    )
    db.add(new_user)
    await db.commit()

    # Re-query with users and qc_settings
    stmt = (
        select(Account)
        .options(selectinload(Account.users), selectinload(Account.qc_settings))
        .where(Account.id == account.id)
    )
    final_res = await db.execute(stmt)
    created = final_res.scalar_one()
    return serialize_account(created)

@router.patch("/accounts/{account_id}")
async def patch_account(account_id: int, dto: PatchAccountDto, db: AsyncSession = Depends(get_db)):
    stmt = (
        select(Account)
        .options(selectinload(Account.users), selectinload(Account.qc_settings))
        .where(Account.id == account_id)
    )
    res = await db.execute(stmt)
    acc = res.scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    if dto.token:
        clean_patch_token = dto.token.strip()
        resp = await CrmClient.request(
            subdomain=acc.subdomain,
            base_domain=acc.base_domain,
            token=clean_patch_token,
            method="GET",
            path="/api/v4/account",
            timeout=15.0,
            retries=2,
        )
        if resp.status_code != 200:
            err_detail = "Неверный ответ от amoCRM"
            try:
                amo_err = resp.json()
                err_detail = amo_err.get("detail") or amo_err.get("title") or resp.text[:200]
            except Exception:
                err_detail = resp.text[:200] or f"HTTP {resp.status_code}"
            raise HTTPException(status_code=400, detail=f"Ошибка токена amoCRM ({resp.status_code}): {err_detail}")
        acc.encrypted_token = encrypt_token(clean_patch_token)
        acc.token_status = "active"

    if dto.tokenExpiresAt:
        try:
            acc.token_expires_at = datetime.fromisoformat(dto.tokenExpiresAt.replace("Z", "+00:00"))
        except Exception:
            pass

    viewer = next((u for u in acc.users if u.role == "viewer"), None)
    if dto.email:
        clean_email = dto.email.strip().lower()
        viewer_id = viewer.id if viewer else 0
        existing_user_stmt = select(User).where(User.email == clean_email, User.id != viewer_id)
        existing_user_res = await db.execute(existing_user_stmt)
        if existing_user_res.scalar_one_or_none():
            raise HTTPException(status_code=409, detail="Email already exists")

    if not viewer:
        if dto.email or dto.password:
            user_email = dto.email.strip().lower() if dto.email else f"user_{acc.id}@{acc.subdomain}.local"
            user_pw = dto.password.strip() if dto.password and dto.password.strip() else "changeme123456"
            new_viewer = User(
                email=user_email,
                password_hash=await asyncio.to_thread(hash_password, user_pw),
                role="viewer",
                account_id=acc.id,
            )
            db.add(new_viewer)
            acc.users.append(new_viewer)
    else:
        if dto.email:
            viewer.email = dto.email.strip().lower()
        if dto.password and dto.password.strip():
            viewer.password_hash = await asyncio.to_thread(hash_password, dto.password.strip())

    await db.commit()
    return serialize_account(acc)

@router.delete("/accounts/{account_id}")
async def delete_account(account_id: int, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    res = await db.execute(stmt)
    acc = res.scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    acc.status = "disconnected"
    acc.sync_status = "stopped"
    await db.commit()
    return {"ok": True}

@router.post("/accounts/{account_id}/retry-backfill")
async def retry_backfill(account_id: int, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    res = await db.execute(stmt)
    acc = res.scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    acc.backfill_status = "pending"
    acc.backfill_error = None
    acc.backfill_error_at = None
    acc.backfill_cursor = None

    # Атомарно сбрасываем курсоры синка и аномалий в anomaly_settings, не затирая чужие ключи
    await db.execute(
        text("""
            UPDATE accounts
            SET anomaly_settings = (
                COALESCE(anomaly_settings, '{}'::jsonb)
                - 'calls_backfill_done'
                - 'calls_backfill_page'
                - 'calls_backfill_last_first_id'
                - 'last_tasks_synced_at'
            ) || '{"last_anomaly_audited_at": null}'::jsonb
            WHERE id = :account_id
        """),
        {"account_id": account_id},
    )

    # Сбрасываем курсор контроля качества
    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    if qc:
        qc.last_call_synced_at = None

    await db.commit()
    return {"ok": True}

@router.post("/accounts/{account_id}/stop-sync")
async def stop_sync(account_id: int, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    res = await db.execute(stmt)
    acc = res.scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    acc.sync_status = "stopped"
    await db.commit()
    return {"ok": True, "id": acc.id, "syncStatus": acc.sync_status, "status": acc.status}

@router.post("/accounts/{account_id}/start-sync")
async def start_sync(account_id: int, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    res = await db.execute(stmt)
    acc = res.scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    acc.sync_status = "active"
    acc.status = "connected"

    now_utc = datetime.now(timezone.utc)
    # При возобновлении синхронизации фиксируем курсор звонков на текущее время,
    # чтобы звонки периода простоя ("Стоп") не отправлялись в контроль качества
    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    if qc:
        qc.last_call_synced_at = now_utc

    # Фиксируем курсор аномалий атомарным JSONB merge, чтобы закрытые во время "Стоп" сделки не отправлялись на анализ
    await db.execute(
        text("""
            UPDATE accounts
            SET anomaly_settings = COALESCE(anomaly_settings, '{}'::jsonb) || CAST(:patch AS jsonb)
            WHERE id = :account_id
        """),
        {"patch": json.dumps({"last_anomaly_audited_at": now_utc.isoformat()}), "account_id": account_id},
    )

    await db.commit()
    return {"ok": True, "id": acc.id, "syncStatus": acc.sync_status, "status": acc.status}

@router.get("/accounts/{account_id}/webhook")
async def get_account_webhook(account_id: int, request: Request, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    acc = (await db.execute(stmt)).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    had_col = bool(str(acc.webhook_secret or "").strip())
    had_legacy = "webhook_secret" in (acc.call_pins_settings or {})
    if not had_col:
        candidate = secrets.token_urlsafe(24)
        await db.execute(
            text("""
                UPDATE accounts
                SET webhook_secret = :secret
                WHERE id = :account_id
                  AND (webhook_secret IS NULL OR btrim(webhook_secret) = '')
            """),
            {"secret": candidate, "account_id": acc.id},
        )
    if had_legacy:
        await db.execute(
            text("""
                UPDATE accounts
                SET call_pins_settings = COALESCE(call_pins_settings, '{}'::jsonb) - 'webhook_secret'
                WHERE id = :account_id
            """),
            {"account_id": acc.id},
        )
    if not had_col or had_legacy:
        await db.commit()
    secret = str(
        (await db.execute(select(Account.webhook_secret).where(Account.id == acc.id))).scalar_one_or_none()
        or ""
    ).strip()

    return {
        "accountId": acc.id,
        "webhookUrl": _build_webhook_url(request, acc.id, secret),
        "hasWebhookSecret": bool(secret),
    }


@router.post("/accounts/{account_id}/webhook/regenerate")
async def regenerate_account_webhook(account_id: int, request: Request, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    acc = (await db.execute(stmt)).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    secret = ensure_webhook_secret(acc, force_regenerate=True)
    await db.commit()

    return {
        "accountId": acc.id,
        "webhookUrl": _build_webhook_url(request, acc.id, secret),
        "hasWebhookSecret": bool(secret),
    }


@router.post("/accounts/{account_id}/webhook/register")
async def register_account_webhook(account_id: int, request: Request, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    acc = (await db.execute(stmt)).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    if not acc.encrypted_token:
        raise HTTPException(
            status_code=400,
            detail="AmoCRM token is not configured for this account",
        )
    try:
        token = decrypt_token(acc.encrypted_token).strip()
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Failed to decrypt AmoCRM token: {exc}",
        )
    if not token:
        raise HTTPException(
            status_code=400,
            detail="AmoCRM token is not configured for this account",
        )

    secret = str(acc.webhook_secret or "").strip()
    if not secret:
        candidate = secrets.token_urlsafe(24)
        await db.execute(
            text("""
                UPDATE accounts
                SET webhook_secret = :secret
                WHERE id = :account_id
                  AND (webhook_secret IS NULL OR btrim(webhook_secret) = '')
            """),
            {"secret": candidate, "account_id": acc.id},
        )
        await db.commit()
        secret = str(
            (await db.execute(select(Account.webhook_secret).where(Account.id == acc.id))).scalar_one_or_none()
            or ""
        ).strip()

    webhook_url = _build_webhook_url(request, acc.id, secret)
    our_path_prefix = f"/webhooks/amocrm/{acc.id}/"
    base_url = f"https://{acc.subdomain}.{acc.base_domain}"
    webhooks_endpoint = f"{base_url}/api/v4/webhooks"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    required_events_set = set(REQUIRED_AMO_WEBHOOK_EVENTS)

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            r = await client.get(webhooks_endpoint, headers=headers)
            if r.status_code == 401:
                raise HTTPException(
                    status_code=400,
                    detail="AmoCRM token expired or unauthorized (401)",
                )
            if r.status_code == 204 or not (r.text or "").strip():
                existing_webhooks = []
            elif r.status_code != 200:
                raise HTTPException(
                    status_code=502,
                    detail=f"AmoCRM GET webhooks failed ({r.status_code}): {r.text[:300]}",
                )
            else:
                try:
                    payload = r.json() if r.content else {}
                except ValueError:
                    raise HTTPException(
                        status_code=502,
                        detail=f"AmoCRM GET webhooks returned invalid JSON: {r.text[:300]}",
                    )
                existing_webhooks = (
                    payload.get("_embedded", {}).get("webhooks") or []
                    if isinstance(payload, dict)
                    else []
                )

            our_webhooks: list[tuple[dict[str, Any], str]] = []
            for w in existing_webhooks:
                if not isinstance(w, dict):
                    continue
                dest = str(w.get("destination") or "").strip()
                if dest and urlparse(dest).path.startswith(our_path_prefix):
                    our_webhooks.append((w, dest))

            exact_match: tuple[dict[str, Any], str] | None = None
            stale_destinations: list[str] = []
            for w, dest in our_webhooks:
                events = _extract_webhook_events(w.get("settings"))
                is_exact_active = (
                    dest == webhook_url
                    and not bool(w.get("disabled"))
                    and required_events_set.issubset(events)
                )
                if is_exact_active and exact_match is None:
                    exact_match = (w, dest)
                else:
                    stale_destinations.append(dest)

            # AmoCRM DELETE matches by destination URL; if a duplicate/disabled entry shares
            # exact_match's URL, delete and recreate cleanly to avoid removing the kept hook.
            if exact_match is not None and exact_match[1] in stale_destinations:
                exact_match = None

            if exact_match is not None and not stale_destinations:
                return {
                    "ok": True,
                    "accountId": acc.id,
                    "webhookUrl": webhook_url,
                    "status": "already_registered",
                    "webhookId": exact_match[0].get("id"),
                    "events": REQUIRED_AMO_WEBHOOK_EVENTS,
                    "removedCount": 0,
                }

            removed_count = 0
            seen_stale: set[str] = set()
            for old_dest in stale_destinations:
                if old_dest in seen_stale:
                    continue
                seen_stale.add(old_dest)
                del_resp = await client.request(
                    "DELETE",
                    webhooks_endpoint,
                    headers=headers,
                    json={"destination": old_dest},
                )
                if del_resp.status_code in (200, 204):
                    removed_count += 1
                elif del_resp.status_code == 404:
                    continue
                elif del_resp.status_code in (401, 403) or del_resp.status_code >= 500:
                    raise HTTPException(
                        status_code=502,
                        detail=f"AmoCRM DELETE webhook failed ({del_resp.status_code}): {del_resp.text[:300]}",
                    )
                else:
                    logger.warning(
                        "AmoCRM DELETE webhook returned %s for account_id=%s dest=%s: %s",
                        del_resp.status_code,
                        acc.id,
                        old_dest,
                        del_resp.text[:300],
                    )

            if exact_match is not None:
                return {
                    "ok": True,
                    "accountId": acc.id,
                    "webhookUrl": webhook_url,
                    "status": "updated",
                    "webhookId": exact_match[0].get("id"),
                    "events": REQUIRED_AMO_WEBHOOK_EVENTS,
                    "removedCount": removed_count,
                }

            create_resp = await client.post(
                webhooks_endpoint,
                headers=headers,
                json={
                    "destination": webhook_url,
                    "settings": REQUIRED_AMO_WEBHOOK_EVENTS,
                },
            )
            if create_resp.status_code not in (200, 201):
                raise HTTPException(
                    status_code=502,
                    detail=f"AmoCRM POST webhook failed ({create_resp.status_code}): {create_resp.text[:300]}",
                )
            try:
                created = create_resp.json() if create_resp.content else {}
            except ValueError:
                created = {}

            webhook_id = None
            if isinstance(created, dict):
                webhook_id = created.get("id")
                if webhook_id is None:
                    embedded_hooks = created.get("_embedded", {}).get("webhooks")
                    if isinstance(embedded_hooks, list) and embedded_hooks and isinstance(embedded_hooks[0], dict):
                        webhook_id = embedded_hooks[0].get("id")

            return {
                "ok": True,
                "accountId": acc.id,
                "webhookUrl": webhook_url,
                "status": "updated" if removed_count > 0 else "created",
                "webhookId": webhook_id,
                "events": REQUIRED_AMO_WEBHOOK_EVENTS,
                "removedCount": removed_count,
            }
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502, detail=f"AmoCRM connection error: {exc}")


@router.get("/accounts/{account_id}/ai-settings")
async def get_ai_settings(account_id: int, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    res = await db.execute(stmt)
    acc = res.scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()

    # Load custom field definitions for this account (non-archived)
    cf_stmt = (
        select(CustomFieldDefinition)
        .where(
            CustomFieldDefinition.account_id == account_id,
            CustomFieldDefinition.is_archived == False,
        )
        .order_by(CustomFieldDefinition.sort_order.asc(), CustomFieldDefinition.name.asc())
    )
    cfs = (await db.execute(cf_stmt)).scalars().all()
    custom_fields = [
        {
            "id": cf.external_id,
            "name": cf.name,
            "code": cf.code,
            "fieldType": cf.field_type,
            "enums": cf.enums or [],
        }
        for cf in cfs
    ]

    anomaly_cfg = acc.anomaly_settings or {}
    chat_cfg = acc.chat_settings or {}
    pred_cfg = acc.predictions_settings or {}
    nodes_cfg = acc.crm_nodes_settings or {}
    tg_cfg = acc.telegram_bots_settings or {}
    pins_cfg = acc.call_pins_settings or {}

    chat_enabled, chat_vis = parse_module_settings(chat_cfg)
    qc_enabled, qc_vis = parse_qc_settings(qc)
    anom_enabled, anom_vis = parse_module_settings(anomaly_cfg)
    pred_enabled, pred_vis = parse_module_settings(pred_cfg)
    nodes_enabled, nodes_vis = parse_module_settings(nodes_cfg)
    tg_enabled, tg_vis = parse_module_settings(tg_cfg)
    pins_enabled, pins_vis = parse_module_settings(pins_cfg)
    tree_cfg = parse_qc_tree_settings(qc)

    return {
        "accountId": acc.id,
        "aiEnabled": acc.ai_enabled,
        "aiModel": acc.ai_model or "gemini-2.5-flash",
        "hasToken": bool(acc.ai_encrypted_token),
        "hasOpenaiToken": bool(acc.openai_encrypted_token),
        "aiCompanyContext": acc.ai_company_context or "",
        "chatEnabled": chat_enabled,
        "chatVisibility": chat_vis,
        "chatAiModel": chat_cfg.get("ai_model") or "",
        "chatThinkingLevel": normalize_thinking_level(chat_cfg.get("thinking_level")),
        "chatSystemPrompt": chat_cfg.get("system_prompt"),
        "qcEnabled": qc_enabled,
        "qcVisibility": qc_vis,
        "qcAiModel": qc.ai_model or "" if qc else "",
        "qcAiProvider": normalize_ai_provider(qc.ai_provider if qc else "gemini"),
        "qcMinDurationSec": qc.min_duration_sec if qc else 20,
        "qcMaxDurationSec": qc.max_duration_sec if qc else 600,
        "qcSystemPrompt": qc.system_prompt if qc else None,
        "qcDisabledPipelineIds": qc.disabled_pipeline_ids if (qc and qc.disabled_pipeline_ids is not None) else [],
        "qcInputSource": (qc.input_source or "audio") if qc else "audio",
        "qcTreeEnabled": tree_cfg["is_enabled"],
        "qcTreeAiProvider": tree_cfg["ai_provider"],
        "qcTreeAiModel": tree_cfg["ai_model"] or "",
        "qcTreePeriodDays": tree_cfg["period_days"],
        "qcTreeSchedule": tree_cfg["schedule"],
        "qcTreeLanguage": tree_cfg["language"],
        "qcTreeLastRunAt": tree_cfg["last_run_at"],
        "anomalyEnabled": anom_enabled,
        "anomalyVisibility": anom_vis,
        "anomalyAiModel": anomaly_cfg.get("ai_model") or "",
        "anomalyLossReasonFieldId": anomaly_cfg.get("loss_reason_field_id"),
        "anomalyIgnoredReasons": anomaly_cfg.get("ignored_reasons", []),
        "anomalySystemPrompt": anomaly_cfg.get("system_prompt"),
        "predictionsEnabled": pred_enabled,
        "predictionsVisibility": pred_vis,
        "crmNodesEnabled": nodes_enabled,
        "crmNodesVisibility": nodes_vis,
        "telegramBotsEnabled": tg_enabled,
        "telegramBotsVisibility": tg_vis,
        "callPinsEnabled": pins_enabled,
        "callPinsVisibility": pins_vis,
        "callPinsInputSource": normalize_input_source(pins_cfg.get("input_source")),
        "callPinsAiProvider": normalize_ai_provider(pins_cfg.get("ai_provider")),
        **serialize_transcription_settings_fields(acc.transcription_settings),
        "customFields": custom_fields,
    }

@router.patch("/accounts/{account_id}/ai-settings")
async def update_ai_settings(account_id: int, dto: UpdateAiSettingsDto, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    res = await db.execute(stmt)
    acc = res.scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    if dto.aiEnabled is not None:
        acc.ai_enabled = dto.aiEnabled
    if dto.aiModel is not None:
        acc.ai_model = dto.aiModel.strip() or "gemini-2.5-flash"
    if dto.aiCompanyContext is not None:
        acc.ai_company_context = dto.aiCompanyContext.strip()
    if dto.aiToken and dto.aiToken.strip():
        acc.ai_encrypted_token = encrypt_token(dto.aiToken.strip())
    if dto.openaiToken and dto.openaiToken.strip():
        acc.openai_encrypted_token = encrypt_token(dto.openaiToken.strip())

    now_utc = datetime.now(timezone.utc)

    # Chat settings
    cur_chat = dict(acc.chat_settings or {})
    if dto.chatEnabled is not None:
        if dto.chatEnabled and not cur_chat.get("is_enabled", False):
            cur_chat["started_at"] = now_utc.isoformat()
        cur_chat["is_enabled"] = dto.chatEnabled
    if dto.chatVisibility is not None:
        cur_chat["visibility_level"] = max(1, min(3, dto.chatVisibility))
    if dto.chatAiModel is not None:
        cur_chat["ai_model"] = dto.chatAiModel.strip() or None
    if dto.chatThinkingLevel is not None:
        cur_chat["thinking_level"] = normalize_thinking_level(dto.chatThinkingLevel)
    if dto.chatSystemPrompt is not None:
        cur_chat["system_prompt"] = dto.chatSystemPrompt.strip() or None
    acc.chat_settings = cur_chat
    flag_modified(acc, "chat_settings")

    # Anomaly Deals settings (atomic JSONB merge to avoid clobbering concurrent crm_sync/anomaly_deals keys)
    cur_anomaly = acc.anomaly_settings or {}
    anomaly_patch: Dict[str, Any] = {}
    if dto.anomalyEnabled is not None:
        if dto.anomalyEnabled and not cur_anomaly.get("is_enabled", False):
            # Чистый старт: фиксируем точку отсчета на текущее время, чтобы отсечь закрытые во время паузы сделки
            anomaly_patch["last_anomaly_audited_at"] = now_utc.isoformat()
            anomaly_patch["started_at"] = now_utc.isoformat()
        anomaly_patch["is_enabled"] = dto.anomalyEnabled
    if dto.anomalyVisibility is not None:
        anomaly_patch["visibility_level"] = max(1, min(3, dto.anomalyVisibility))
    if dto.anomalyAiModel is not None:
        anomaly_patch["ai_model"] = dto.anomalyAiModel.strip() or None
    if dto.anomalyLossReasonFieldId is not None:
        anomaly_patch["loss_reason_field_id"] = dto.anomalyLossReasonFieldId.strip() if dto.anomalyLossReasonFieldId else None
    if dto.anomalyIgnoredReasons is not None:
        anomaly_patch["ignored_reasons"] = dto.anomalyIgnoredReasons
    if dto.anomalySystemPrompt is not None:
        anomaly_patch["system_prompt"] = dto.anomalySystemPrompt.strip() if dto.anomalySystemPrompt else None
    if anomaly_patch:
        await db.execute(
            text("""
                UPDATE accounts
                SET anomaly_settings = COALESCE(anomaly_settings, '{}'::jsonb) || CAST(:patch AS jsonb)
                WHERE id = :account_id
            """),
            {"patch": json.dumps(anomaly_patch), "account_id": account_id},
        )

    # QC Settings
    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    if not qc:
        qc = QcSettings(account_id=account_id)
        db.add(qc)

    if dto.qcEnabled is not None:
        if dto.qcEnabled:
            if not qc.is_enabled or qc.activated_at is None:
                # Чистый старт: фиксируем точку отсчета на текущем времени (не трогаем глобальный курсор crm_sync)
                qc.activated_at = now_utc
                # Старые звонки в очереди со статусом pending (накопившиеся до включения) переводим в skipped
                await db.execute(
                    update(QcCallEvaluation)
                    .where(
                        QcCallEvaluation.account_id == account_id,
                        QcCallEvaluation.status == "pending",
                        QcCallEvaluation.call_date < now_utc
                    )
                    .values(
                        status="skipped_qc_disabled",
                        skip_reason="Звонок совершен до активации контроля качества"
                    )
                )
        elif not dto.qcEnabled and qc.is_enabled:
            # Остановка: все текущие pending звонки переводим в skipped_qc_disabled, чтобы очистить очередь воркера
            await db.execute(
                update(QcCallEvaluation)
                .where(
                    QcCallEvaluation.account_id == account_id,
                    QcCallEvaluation.status == "pending"
                )
                .values(
                    status="skipped_qc_disabled",
                    skip_reason="Контроль качества остановлен администратором"
                )
            )
        qc.is_enabled = dto.qcEnabled
    if dto.qcVisibility is not None:
        qc.visibility_level = max(1, min(3, dto.qcVisibility))
    if dto.qcAiModel is not None:
        qc.ai_model = dto.qcAiModel.strip() or None
    if dto.qcMinDurationSec is not None:
        qc.min_duration_sec = max(5, dto.qcMinDurationSec)
    if dto.qcMaxDurationSec is not None:
        qc.max_duration_sec = max((qc.min_duration_sec or 20) + 10, dto.qcMaxDurationSec)
    if dto.qcSystemPrompt is not None:
        qc.system_prompt = dto.qcSystemPrompt.strip() if dto.qcSystemPrompt else None
    if dto.qcDisabledPipelineIds is not None:
        qc.disabled_pipeline_ids = dto.qcDisabledPipelineIds
    tr_enabled_after = (
        dto.transcriptionEnabled
        if dto.transcriptionEnabled is not None
        else bool((acc.transcription_settings or {}).get("is_enabled"))
    )
    if dto.qcInputSource is not None:
        normalized_qc_input_source = dto.qcInputSource.strip().lower()
        if normalized_qc_input_source not in ("audio", "transcript"):
            raise HTTPException(
                status_code=400,
                detail="qcInputSource must be 'audio' or 'transcript'",
            )
        if normalized_qc_input_source == "transcript" and not tr_enabled_after:
            raise HTTPException(
                status_code=400,
                detail="Transcription module must be enabled before switching input_source to 'transcript'",
            )
        qc.input_source = normalized_qc_input_source

    effective_qc_input_source = (qc.input_source or "audio").strip().lower()
    if dto.qcAiProvider is not None:
        normalized_qc_provider = dto.qcAiProvider.strip().lower()
        if normalized_qc_provider not in ("gemini", "openai"):
            raise HTTPException(
                status_code=400,
                detail="qcAiProvider must be 'gemini' or 'openai'",
            )
        if normalized_qc_provider == "openai":
            if effective_qc_input_source != "transcript":
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI (GPT) provider is supported only in 'transcript' mode",
                )
            if not acc.openai_encrypted_token:
                raise HTTPException(
                    status_code=400,
                    detail="OpenAI API key must be configured first",
                )
        qc.ai_provider = normalized_qc_provider
    elif dto.qcInputSource is not None and effective_qc_input_source == "audio":
        qc.ai_provider = "gemini"

    cur_tree = dict(qc.tree_settings) if isinstance(qc.tree_settings, dict) else {}
    tree_changed = False
    if dto.qcTreeEnabled is not None:
        cur_tree["is_enabled"] = bool(dto.qcTreeEnabled)
        tree_changed = True
    if dto.qcTreeAiProvider is not None:
        normalized_tree_provider = dto.qcTreeAiProvider.strip().lower()
        if normalized_tree_provider not in ("gemini", "openai"):
            raise HTTPException(
                status_code=400,
                detail="qcTreeAiProvider must be 'gemini' or 'openai'",
            )
        if normalized_tree_provider == "openai" and not acc.openai_encrypted_token:
            raise HTTPException(
                status_code=400,
                detail="OpenAI API key must be configured first",
            )
        cur_tree["ai_provider"] = normalized_tree_provider
        tree_changed = True
    if dto.qcTreeAiModel is not None:
        cur_tree["ai_model"] = dto.qcTreeAiModel.strip() or None
        tree_changed = True
    if dto.qcTreePeriodDays is not None:
        if dto.qcTreePeriodDays not in ALLOWED_PERIOD_DAYS:
            raise HTTPException(
                status_code=400,
                detail="qcTreePeriodDays must be one of 7, 30, 90",
            )
        cur_tree["period_days"] = int(dto.qcTreePeriodDays)
        tree_changed = True
    if dto.qcTreeSchedule is not None:
        normalized_tree_schedule = normalize_tree_schedule(dto.qcTreeSchedule)
        if normalized_tree_schedule is None:
            raise HTTPException(
                status_code=400,
                detail="qcTreeSchedule must be one of 'manual', '1d', '7d', '30d'",
            )
        cur_tree["schedule"] = normalized_tree_schedule
        tree_changed = True
    if dto.qcTreeLanguage is not None:
        normalized_tree_lang = dto.qcTreeLanguage.strip().lower()
        if normalized_tree_lang not in ("ru", "uz"):
            raise HTTPException(
                status_code=400,
                detail="qcTreeLanguage must be 'ru' or 'uz'",
            )
        cur_tree["language"] = normalized_tree_lang
        tree_changed = True
    if tree_changed:
        qc.tree_settings = cur_tree
        flag_modified(qc, "tree_settings")

    normalized_pins_input_source: Optional[str] = None
    if dto.callPinsInputSource is not None:
        normalized_pins_input_source = dto.callPinsInputSource.strip().lower()
        if normalized_pins_input_source not in ("audio", "transcript"):
            raise HTTPException(
                status_code=400,
                detail="callPinsInputSource must be 'audio' or 'transcript'",
            )
        if normalized_pins_input_source == "transcript" and not tr_enabled_after:
            raise HTTPException(
                status_code=400,
                detail="Transcription module must be enabled before switching input_source to 'transcript'",
            )

    effective_pins_input_source = (
        normalized_pins_input_source
        if normalized_pins_input_source is not None
        else str((acc.call_pins_settings or {}).get("input_source") or "audio").strip().lower()
    )

    if dto.transcriptionEnabled is False:
        deps: list[str] = []
        if (qc.input_source or "audio").strip().lower() == "transcript":
            deps.append("quality_control")
        if effective_pins_input_source == "transcript":
            deps.append("call_pins")
        if deps:
            raise HTTPException(
                status_code=400,
                detail=f"Switch module input_source back to 'audio' before disabling transcription: {', '.join(deps)}",
            )

    # Predictions settings
    cur_predictions = dict(acc.predictions_settings or {})
    if dto.predictionsEnabled is not None:
        cur_predictions["is_enabled"] = dto.predictionsEnabled
    if dto.predictionsVisibility is not None:
        cur_predictions["visibility_level"] = max(1, min(3, dto.predictionsVisibility))
    acc.predictions_settings = cur_predictions
    flag_modified(acc, "predictions_settings")

    # CRM Nodes settings
    cur_crm_nodes = dict(acc.crm_nodes_settings or {})
    if dto.crmNodesEnabled is not None:
        cur_crm_nodes["is_enabled"] = dto.crmNodesEnabled
    if dto.crmNodesVisibility is not None:
        cur_crm_nodes["visibility_level"] = max(1, min(3, dto.crmNodesVisibility))
    acc.crm_nodes_settings = cur_crm_nodes
    flag_modified(acc, "crm_nodes_settings")

    # Telegram Bots settings (preserve connect_code, format, language, include_*)
    cur_tg = dict(acc.telegram_bots_settings or {})
    if dto.telegramBotsEnabled is not None:
        cur_tg["is_enabled"] = dto.telegramBotsEnabled
    if dto.telegramBotsVisibility is not None:
        cur_tg["visibility_level"] = max(1, min(3, dto.telegramBotsVisibility))
    acc.telegram_bots_settings = cur_tg
    flag_modified(acc, "telegram_bots_settings")

    apply_transcription_settings_update(
        acc,
        is_enabled=dto.transcriptionEnabled,
        visibility_level=dto.transcriptionVisibility,
        reset_activated_at=dto.transcriptionResetActivatedAt,
        min_duration_sec=dto.transcriptionMinDurationSec,
        max_duration_sec=dto.transcriptionMaxDurationSec,
        disabled_pipeline_ids=dto.transcriptionDisabledPipelineIds,
        model=dto.transcriptionModel,
        retranscribe_model=dto.transcriptionRetranscribeModel,
        language_codes=dto.transcriptionLanguageCodes,
        custom_vocabulary=dto.transcriptionCustomVocabulary,
        auto_vocab_from_crm=dto.transcriptionAutoVocabFromCrm,
        max_diarization_sec=dto.transcriptionMaxDiarizationSec,
        mode=dto.transcriptionMode,
        now_utc=now_utc,
    )

    # Call Pins settings (preserve untouched keys such as template_fields, etc.)
    valid_cf_map = None
    if dto.callPinsLeadFieldsConfig is not None:
        cfs = await _load_supported_custom_fields(db, account_id)
        valid_cf_map = {int(cf.external_id): cf for cf in cfs}

    apply_call_pins_settings_update(
        acc,
        is_enabled=dto.callPinsEnabled,
        visibility_level=dto.callPinsVisibility,
        auto_post_to_crm=dto.callPinsAutoPostToCrm,
        output_language=dto.callPinsOutputLanguage,
        input_source=normalized_pins_input_source,
        ai_provider=dto.callPinsAiProvider,
        ai_model=dto.callPinsAiModel,
        min_duration_sec=dto.callPinsMinDurationSec,
        disabled_pipeline_ids=dto.callPinsDisabledPipelineIds,
        template_fields=dto.callPinsTemplateFields,
        lead_fields_config=dto.callPinsLeadFieldsConfig,
        valid_custom_fields_map=valid_cf_map,
        system_prompt=dto.callPinsSystemPrompt,
        now_utc=now_utc,
    )

    await db.commit()
    await db.refresh(acc)
    await db.refresh(qc)

    anomaly_cfg = acc.anomaly_settings or {}
    chat_cfg = acc.chat_settings or {}
    pred_cfg = acc.predictions_settings or {}
    nodes_cfg = acc.crm_nodes_settings or {}
    tg_cfg = acc.telegram_bots_settings or {}
    pins_cfg = acc.call_pins_settings or {}

    chat_enabled, chat_vis = parse_module_settings(chat_cfg)
    qc_enabled, qc_vis = parse_qc_settings(qc)
    anom_enabled, anom_vis = parse_module_settings(anomaly_cfg)
    pred_enabled, pred_vis = parse_module_settings(pred_cfg)
    nodes_enabled, nodes_vis = parse_module_settings(nodes_cfg)
    tg_enabled, tg_vis = parse_module_settings(tg_cfg)
    pins_enabled, pins_vis = parse_module_settings(pins_cfg)
    tree_cfg = parse_qc_tree_settings(qc)

    return {
        "accountId": acc.id,
        "aiEnabled": acc.ai_enabled,
        "aiModel": acc.ai_model or "gemini-2.5-flash",
        "hasToken": bool(acc.ai_encrypted_token),
        "hasOpenaiToken": bool(acc.openai_encrypted_token),
        "aiCompanyContext": acc.ai_company_context or "",
        "chatEnabled": chat_enabled,
        "chatVisibility": chat_vis,
        "chatAiModel": chat_cfg.get("ai_model") or "",
        "chatThinkingLevel": normalize_thinking_level(chat_cfg.get("thinking_level")),
        "chatSystemPrompt": chat_cfg.get("system_prompt"),
        "qcEnabled": qc_enabled,
        "qcVisibility": qc_vis,
        "qcAiModel": qc.ai_model or "",
        "qcAiProvider": normalize_ai_provider(qc.ai_provider),
        "qcMinDurationSec": qc.min_duration_sec,
        "qcMaxDurationSec": qc.max_duration_sec,
        "qcSystemPrompt": qc.system_prompt,
        "qcDisabledPipelineIds": qc.disabled_pipeline_ids or [],
        "qcInputSource": qc.input_source or "audio",
        "qcTreeEnabled": tree_cfg["is_enabled"],
        "qcTreeAiProvider": tree_cfg["ai_provider"],
        "qcTreeAiModel": tree_cfg["ai_model"] or "",
        "qcTreePeriodDays": tree_cfg["period_days"],
        "qcTreeSchedule": tree_cfg["schedule"],
        "qcTreeLanguage": tree_cfg["language"],
        "qcTreeLastRunAt": tree_cfg["last_run_at"],
        "anomalyEnabled": anom_enabled,
        "anomalyVisibility": anom_vis,
        "anomalyAiModel": anomaly_cfg.get("ai_model") or "",
        "anomalyLossReasonFieldId": anomaly_cfg.get("loss_reason_field_id"),
        "anomalyIgnoredReasons": anomaly_cfg.get("ignored_reasons", []),
        "anomalySystemPrompt": anomaly_cfg.get("system_prompt"),
        "predictionsEnabled": pred_enabled,
        "predictionsVisibility": pred_vis,
        "crmNodesEnabled": nodes_enabled,
        "crmNodesVisibility": nodes_vis,
        "telegramBotsEnabled": tg_enabled,
        "telegramBotsVisibility": tg_vis,
        "callPinsEnabled": pins_enabled,
        "callPinsVisibility": pins_vis,
        "callPinsInputSource": normalize_input_source(pins_cfg.get("input_source")),
        "callPinsAiProvider": normalize_ai_provider(pins_cfg.get("ai_provider")),
        **serialize_transcription_settings_fields(acc.transcription_settings),
    }

@router.get("/notifications")
async def list_notifications(unreadOnly: Optional[str] = Query(default=None), db: AsyncSession = Depends(get_db)):
    stmt = select(Notification).order_by(Notification.created_at.desc()).limit(200)
    if unreadOnly == "true":
        stmt = stmt.where(Notification.is_read == False)
    res = await db.execute(stmt)
    notifs = res.scalars().all()
    return [
        {
            "id": n.id,
            "accountId": n.account_id,
            "type": n.type,
            "message": n.message,
            "isRead": n.is_read,
            "createdAt": n.created_at.isoformat(),
        }
        for n in notifs
    ]

@router.post("/notifications/{id}/read")
async def mark_notification_read(id: int, db: AsyncSession = Depends(get_db)):
    stmt = select(Notification).where(Notification.id == id)
    res = await db.execute(stmt)
    n = res.scalar_one_or_none()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_read = True
    await db.commit()
    return {"ok": True}

@router.post("/ai/test")
async def test_ai(body: TestAiDto, db: AsyncSession = Depends(get_db)):
    provider = normalize_ai_provider(body.provider)
    api_key = (body.token or "").strip()

    if not api_key and body.accountId is not None:
        acc = (await db.execute(select(Account).where(Account.id == body.accountId))).scalar_one_or_none()
        if not acc:
            return {"ok": False, "message": "Аккаунт не найден"}
        encrypted = acc.openai_encrypted_token if provider == "openai" else acc.ai_encrypted_token
        if encrypted:
            try:
                api_key = decrypt_token(encrypted).strip()
            except Exception as e:
                return {"ok": False, "message": f"Не удалось расшифровать сохраненный ключ: {str(e)}"}

    if not api_key:
        return {"ok": False, "message": "API ключ не указан"}

    if provider == "openai":
        ok, message = await openai_test_connection(
            api_key=api_key,
            model_name=normalize_openai_model(body.model),
        )
        return {"ok": ok, "message": message}

    clean_model = (body.model or "gemini-2.5-flash").strip().removeprefix("models/")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent?key={api_key}"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                url,
                headers={"Content-Type": "application/json"},
                json={
                    "contents": [{"role": "user", "parts": [{"text": "Ответь одним словом OK для проверки связи."}]}]
                },
            )
            if resp.status_code != 200:
                err_data = resp.json().get("error", {}) if resp.headers.get("content-type", "").startswith("application/json") else {}
                err_msg = err_data.get("message") or f"HTTP {resp.status_code}"
                return {"ok": False, "message": f"Ошибка Gemini API: {err_msg}"}
            return {"ok": True, "message": "Соединение с моделью успешно проверено!"}
    except Exception as e:
        return {"ok": False, "message": f"Ошибка запроса: {str(e)}"}
