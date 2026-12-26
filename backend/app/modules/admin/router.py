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
from app.core.jsonb_utils import merge_jsonb_column, parse_json_dict
from app.core.openai_client import (
    normalize_ai_provider,
    normalize_openai_model,
    openai_test_connection,
)
from app.core.module_access import clamp_visibility, parse_module_settings, parse_qc_settings
from app.modules.ai_chat.agent import normalize_thinking_level
from app.modules.call_pins.service import ensure_webhook_secret, normalize_input_source
from app.modules.call_pins.settings import (
    build_call_pins_settings_patch,
    load_supported_custom_fields,
    serialize_call_pins_admin_fields,
    strip_legacy_webhook_secret_atomic,
)
from app.modules.quality_control.settings import (
    apply_qc_settings_update,
    build_qc_tree_settings_patch,
    serialize_qc_settings_admin_fields,
)
from app.modules.transcription.settings import (
    build_transcription_settings_patch,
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
    await merge_jsonb_column(
        db,
        "accounts",
        "anomaly_settings",
        account_id,
        patch={"last_anomaly_audited_at": None},
        remove_keys=(
            "calls_backfill_done",
            "calls_backfill_page",
            "calls_backfill_last_first_id",
            "last_tasks_synced_at",
        ),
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
    await merge_jsonb_column(
        db,
        "accounts",
        "anomaly_settings",
        account_id,
        patch={"last_anomaly_audited_at": now_utc.isoformat()},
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
        await strip_legacy_webhook_secret_atomic(db, acc.id)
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

    secret = secrets.token_urlsafe(24)
    acc.webhook_secret = secret
    if "webhook_secret" in parse_json_dict(acc.call_pins_settings):
        await strip_legacy_webhook_secret_atomic(db, acc.id)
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


async def _load_custom_fields_for_admin(db: AsyncSession, account_id: int) -> list[dict[str, Any]]:
    cf_stmt = (
        select(CustomFieldDefinition)
        .where(
            CustomFieldDefinition.account_id == account_id,
            CustomFieldDefinition.is_archived == False,
        )
        .order_by(CustomFieldDefinition.sort_order.asc(), CustomFieldDefinition.name.asc())
    )
    cfs = (await db.execute(cf_stmt)).scalars().all()
    return [
        {
            "id": cf.external_id,
            "name": cf.name,
            "code": cf.code,
            "fieldType": cf.field_type,
            "enums": cf.enums or [],
        }
        for cf in cfs
    ]


def _serialize_ai_settings_response(
    acc: Account,
    qc: Optional[QcSettings],
    custom_fields: list[dict[str, Any]],
) -> dict[str, Any]:
    anomaly_cfg = parse_json_dict(acc.anomaly_settings)
    chat_cfg = parse_json_dict(acc.chat_settings)
    pred_cfg = parse_json_dict(acc.predictions_settings)
    nodes_cfg = parse_json_dict(acc.crm_nodes_settings)
    tg_cfg = parse_json_dict(acc.telegram_bots_settings)
    pins_cfg = parse_json_dict(acc.call_pins_settings)

    chat_enabled, chat_vis = parse_module_settings(chat_cfg)
    anom_enabled, anom_vis = parse_module_settings(anomaly_cfg)
    pred_enabled, pred_vis = parse_module_settings(pred_cfg)
    nodes_enabled, nodes_vis = parse_module_settings(nodes_cfg)
    tg_enabled, tg_vis = parse_module_settings(tg_cfg)
    has_webhook_secret = bool(
        str(acc.webhook_secret or pins_cfg.get("webhook_secret") or "").strip()
    )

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
        **serialize_qc_settings_admin_fields(qc),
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
        **serialize_call_pins_admin_fields(
            pins_cfg,
            account_ai_model=acc.ai_model,
            has_webhook_secret=has_webhook_secret,
        ),
        **serialize_transcription_settings_fields(acc.transcription_settings),
        "customFields": custom_fields,
    }


@router.get("/accounts/{account_id}/ai-settings")
async def get_ai_settings(account_id: int, db: AsyncSession = Depends(get_db)):
    stmt = select(Account).where(Account.id == account_id)
    res = await db.execute(stmt)
    acc = res.scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    custom_fields = await _load_custom_fields_for_admin(db, account_id)
    return _serialize_ai_settings_response(acc, qc, custom_fields)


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

    # Chat settings patch
    cur_chat = parse_json_dict(acc.chat_settings)
    chat_patch: Dict[str, Any] = {}
    if dto.chatEnabled is not None:
        if dto.chatEnabled and not cur_chat.get("is_enabled", False):
            chat_patch["started_at"] = now_utc.isoformat()
        chat_patch["is_enabled"] = dto.chatEnabled
    if dto.chatVisibility is not None:
        chat_patch["visibility_level"] = clamp_visibility(
            dto.chatVisibility,
            bool(dto.chatEnabled if dto.chatEnabled is not None else cur_chat.get("is_enabled", False)),
        )
    if dto.chatAiModel is not None:
        chat_patch["ai_model"] = dto.chatAiModel.strip() or None
    if dto.chatThinkingLevel is not None:
        chat_patch["thinking_level"] = normalize_thinking_level(dto.chatThinkingLevel)
    if dto.chatSystemPrompt is not None:
        chat_patch["system_prompt"] = dto.chatSystemPrompt.strip() or None

    # Anomaly Deals settings patch
    cur_anomaly = parse_json_dict(acc.anomaly_settings)
    anomaly_patch: Dict[str, Any] = {}
    if dto.anomalyEnabled is not None:
        if dto.anomalyEnabled and not cur_anomaly.get("is_enabled", False):
            # Чистый старт: фиксируем точку отсчета на текущее время, чтобы отсечь закрытые во время паузы сделки
            anomaly_patch["last_anomaly_audited_at"] = now_utc.isoformat()
            anomaly_patch["started_at"] = now_utc.isoformat()
        anomaly_patch["is_enabled"] = dto.anomalyEnabled
    if dto.anomalyVisibility is not None:
        anomaly_patch["visibility_level"] = clamp_visibility(
            dto.anomalyVisibility,
            bool(dto.anomalyEnabled if dto.anomalyEnabled is not None else cur_anomaly.get("is_enabled", False)),
        )
    if dto.anomalyAiModel is not None:
        anomaly_patch["ai_model"] = dto.anomalyAiModel.strip() or None
    if dto.anomalyLossReasonFieldId is not None:
        anomaly_patch["loss_reason_field_id"] = dto.anomalyLossReasonFieldId.strip() if dto.anomalyLossReasonFieldId else None
    if dto.anomalyIgnoredReasons is not None:
        anomaly_patch["ignored_reasons"] = dto.anomalyIgnoredReasons
    if dto.anomalySystemPrompt is not None:
        anomaly_patch["system_prompt"] = dto.anomalySystemPrompt.strip() if dto.anomalySystemPrompt else None

    # Predictions, CRM Nodes, Telegram Bots settings patches
    cur_predictions = parse_json_dict(acc.predictions_settings)
    predictions_patch: Dict[str, Any] = {}
    if dto.predictionsEnabled is not None:
        predictions_patch["is_enabled"] = dto.predictionsEnabled
    if dto.predictionsVisibility is not None:
        predictions_patch["visibility_level"] = clamp_visibility(
            dto.predictionsVisibility,
            bool(dto.predictionsEnabled if dto.predictionsEnabled is not None else cur_predictions.get("is_enabled", False)),
        )

    cur_crm_nodes = parse_json_dict(acc.crm_nodes_settings)
    crm_nodes_patch: Dict[str, Any] = {}
    if dto.crmNodesEnabled is not None:
        crm_nodes_patch["is_enabled"] = dto.crmNodesEnabled
    if dto.crmNodesVisibility is not None:
        crm_nodes_patch["visibility_level"] = clamp_visibility(
            dto.crmNodesVisibility,
            bool(dto.crmNodesEnabled if dto.crmNodesEnabled is not None else cur_crm_nodes.get("is_enabled", False)),
        )

    cur_tg = parse_json_dict(acc.telegram_bots_settings)
    tg_patch: Dict[str, Any] = {}
    if dto.telegramBotsEnabled is not None:
        tg_patch["is_enabled"] = dto.telegramBotsEnabled
    if dto.telegramBotsVisibility is not None:
        tg_patch["visibility_level"] = clamp_visibility(
            dto.telegramBotsVisibility,
            bool(dto.telegramBotsEnabled if dto.telegramBotsEnabled is not None else cur_tg.get("is_enabled", False)),
        )

    tr_settings_cur = parse_transcription_settings(acc.transcription_settings)
    tr_enabled_after = (
        dto.transcriptionEnabled
        if dto.transcriptionEnabled is not None
        else tr_settings_cur["is_enabled"]
    )

    # Validate QC semantic tree patch before any DB mutations
    tree_patch = build_qc_tree_settings_patch(
        has_openai_token=bool(acc.openai_encrypted_token),
        tree_enabled=dto.qcTreeEnabled,
        tree_ai_provider=dto.qcTreeAiProvider,
        tree_ai_model=dto.qcTreeAiModel,
        tree_period_days=dto.qcTreePeriodDays,
        tree_schedule=dto.qcTreeSchedule,
        tree_language=dto.qcTreeLanguage,
    )

    # Validate Call Pins patch before any DB mutations
    valid_cf_map = None
    if dto.callPinsLeadFieldsConfig is not None:
        cfs = await load_supported_custom_fields(db, account_id)
        valid_cf_map = {int(cf.external_id): cf for cf in cfs}

    pins_patch = build_call_pins_settings_patch(
        acc.call_pins_settings,
        has_openai_token=bool(acc.openai_encrypted_token),
        transcription_enabled=bool(tr_enabled_after),
        is_enabled=dto.callPinsEnabled,
        visibility_level=dto.callPinsVisibility,
        auto_post_to_crm=dto.callPinsAutoPostToCrm,
        output_language=dto.callPinsOutputLanguage,
        input_source=dto.callPinsInputSource,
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

    effective_pins_input_source = normalize_input_source(
        pins_patch["input_source"]
        if "input_source" in pins_patch
        else parse_json_dict(acc.call_pins_settings).get("input_source")
    )

    tr_patch = build_transcription_settings_patch(
        acc.transcription_settings,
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

    # QC Settings (scalar ORM columns + flush before atomic tree_settings JSONB merge)
    qc_stmt = select(QcSettings).where(QcSettings.account_id == account_id)
    qc = (await db.execute(qc_stmt)).scalar_one_or_none()
    if not qc:
        qc = QcSettings(account_id=account_id)
        db.add(qc)
        await db.flush()

    await apply_qc_settings_update(
        db,
        account_id,
        qc,
        account=acc,
        is_enabled=dto.qcEnabled,
        visibility_level=dto.qcVisibility,
        ai_model=dto.qcAiModel,
        ai_provider=dto.qcAiProvider,
        min_duration_sec=dto.qcMinDurationSec,
        max_duration_sec=dto.qcMaxDurationSec,
        system_prompt=dto.qcSystemPrompt,
        disabled_pipeline_ids=dto.qcDisabledPipelineIds,
        input_source=dto.qcInputSource,
        transcription_enabled_override=tr_enabled_after,
        skip_pending_on_disable=True,
        field_prefix="qc",
        now_utc=now_utc,
    )

    if dto.transcriptionEnabled is False:
        deps: list[str] = []
        if normalize_input_source(qc.input_source) == "transcript":
            deps.append("quality_control")
        if effective_pins_input_source == "transcript":
            deps.append("call_pins")
        if deps:
            raise HTTPException(
                status_code=400,
                detail=f"Switch module input_source back to 'audio' before disabling transcription: {', '.join(deps)}",
            )

    if dto.callPinsEnabled and not str(acc.webhook_secret or "").strip():
        acc.webhook_secret = secrets.token_urlsafe(24)
    pins_remove_keys = (
        ("webhook_secret",)
        if str(acc.webhook_secret or "").strip()
        and "webhook_secret" in parse_json_dict(acc.call_pins_settings)
        else ()
    )

    # Persist all JSONB module settings atomically without ORM attribute clobbering
    await merge_jsonb_column(db, "accounts", "chat_settings", account_id, chat_patch)
    await merge_jsonb_column(db, "accounts", "anomaly_settings", account_id, anomaly_patch)
    await merge_jsonb_column(db, "qc_settings", "tree_settings", account_id, tree_patch)
    await merge_jsonb_column(db, "accounts", "predictions_settings", account_id, predictions_patch)
    await merge_jsonb_column(db, "accounts", "crm_nodes_settings", account_id, crm_nodes_patch)
    await merge_jsonb_column(db, "accounts", "telegram_bots_settings", account_id, tg_patch)
    await merge_jsonb_column(db, "accounts", "transcription_settings", account_id, tr_patch)
    await merge_jsonb_column(
        db,
        "accounts",
        "call_pins_settings",
        account_id,
        pins_patch,
        remove_keys=pins_remove_keys,
    )

    await db.commit()
    await db.refresh(acc)
    await db.refresh(qc)

    custom_fields = await _load_custom_fields_for_admin(db, account_id)
    return _serialize_ai_settings_response(acc, qc, custom_fields)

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
