from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.module_access import require_module_access_async
from app.core.security import get_current_user, require_admin
from app.modules.telegram_bots import service
from app.modules.telegram_bots.schemas import (
    CreateAllowedUserDto,
    CreateTopicDto,
    TestGlobalBotTokenDto,
    TestSendDto,
    UpdateAccountTgSettingsDto,
    UpdateGlobalBotConfigDto,
    UpdateTopicDto,
    UpsertManagerScheduleDto,
    UpdateGlobalScheduleDto,
)

admin_router = APIRouter(
    prefix="/admin/telegram-bot",
    tags=["Telegram Bots Admin"],
    dependencies=[Depends(require_admin)],
)

router = APIRouter(tags=["Telegram Bots"])


def _check_account_access(user: dict, account_id: int) -> None:
    if user.get("role") != "admin" and user.get("accountId") != account_id:
        raise HTTPException(status_code=403, detail="Access denied to this account")


# =====================================================================
# Global Bot Config (Admin Only)
# =====================================================================

@admin_router.get("/config")
async def get_global_config(db: AsyncSession = Depends(get_db)):
    cfg = await service.get_or_create_global_config(db)
    return service.serialize_global_config(cfg)


@admin_router.put("/config")
async def put_global_config(dto: UpdateGlobalBotConfigDto, db: AsyncSession = Depends(get_db)):
    return await service.update_global_config(db, token=dto.token, is_active=dto.isActive)


@admin_router.post("/test-token")
async def test_global_bot_token(dto: TestGlobalBotTokenDto, db: AsyncSession = Depends(get_db)):
    return await service.test_global_token(db, raw_token=dto.token)


# =====================================================================
# Account-Scoped Endpoints
# =====================================================================

@router.get("/accounts/{account_id}/telegram-bots/settings")
async def get_settings(
    account_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.get_account_tg_settings(db, account_id)


@router.patch("/accounts/{account_id}/telegram-bots/settings")
async def patch_settings(
    account_id: int,
    dto: UpdateAccountTgSettingsDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.update_account_tg_settings(db, account_id, dto.model_dump(exclude_unset=True))


@router.post("/accounts/{account_id}/telegram-bots/regenerate-code")
async def regenerate_code(
    account_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.regenerate_connect_code(db, account_id)


@router.post("/accounts/{account_id}/telegram-bots/poll-updates")
async def sync_updates(
    account_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.poll_telegram_updates(db, force=True)


# --- Allowed Users ---

@router.get("/accounts/{account_id}/telegram-bots/allowed-users")
async def get_allowed_users(
    account_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.list_allowed_users(db, account_id)


@router.post("/accounts/{account_id}/telegram-bots/allowed-users")
async def add_allowed_user(
    account_id: int,
    dto: CreateAllowedUserDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.create_allowed_user(
        db, account_id, dto.telegramUserId, dto.username, dto.displayName
    )


@router.delete("/accounts/{account_id}/telegram-bots/allowed-users/{allowed_id}")
async def remove_allowed_user(
    account_id: int,
    allowed_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    await service.delete_allowed_user(db, account_id, allowed_id)
    return {"ok": True}


# --- Topics ---

@router.get("/accounts/{account_id}/telegram-bots/topics")
async def get_topics(
    account_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.list_topics(db, account_id)


@router.post("/accounts/{account_id}/telegram-bots/topics")
async def add_topic(
    account_id: int,
    dto: CreateTopicDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.create_topic_manual(
        db, account_id, dto.chatId, dto.chatTitle, dto.threadId, dto.topicName, dto.isActive
    )


@router.patch("/accounts/{account_id}/telegram-bots/topics/{topic_id}")
async def patch_topic(
    account_id: int,
    topic_id: int,
    dto: UpdateTopicDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.update_topic(
        db,
        account_id,
        topic_id,
        topic_name=dto.topicName,
        chat_title=dto.chatTitle,
        is_active=dto.isActive,
    )


@router.post("/accounts/{account_id}/telegram-bots/topics/{topic_id}/approve")
async def approve_pending_topic(
    account_id: int,
    topic_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.approve_topic(db, account_id, topic_id)


@router.delete("/accounts/{account_id}/telegram-bots/topics/{topic_id}")
async def remove_topic(
    account_id: int,
    topic_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    await service.delete_topic(db, account_id, topic_id)
    return {"ok": True}


# --- Schedules ---

@router.get("/accounts/{account_id}/telegram-bots/schedules")
async def get_schedules(
    account_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.get_schedules_overview(db, account_id)


@router.put("/accounts/{account_id}/telegram-bots/schedules/global")
async def put_global_schedule(
    account_id: int,
    dto: UpdateGlobalScheduleDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.upsert_global_schedule(db, account_id, dto.model_dump(exclude_unset=True))


@router.put("/accounts/{account_id}/telegram-bots/schedules/managers/{amo_user_id}")
async def put_manager_schedule(
    account_id: int,
    amo_user_id: int,
    dto: UpsertManagerScheduleDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.upsert_manager_schedule(
        db, account_id, amo_user_id, dto.model_dump(exclude_unset=True)
    )


@router.delete("/accounts/{account_id}/telegram-bots/schedules/managers/{amo_user_id}")
async def reset_manager_schedule(
    account_id: int,
    amo_user_id: int,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    await service.delete_manager_schedule(db, account_id, amo_user_id)
    return {"ok": True}


# --- Test Send & Logs ---

@router.post("/accounts/{account_id}/telegram-bots/test-send")
async def trigger_test_send(
    account_id: int,
    dto: TestSendDto,
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.send_test_report(
        db,
        account_id,
        dto.amoUserId,
        topic_id=dto.topicId,
        report_date=dto.reportDate,
    )


@router.get("/accounts/{account_id}/telegram-bots/logs")
async def get_logs(
    account_id: int,
    limit: int = Query(default=100, ge=1, le=300),
    user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _check_account_access(user, account_id)
    await require_module_access_async(db, account_id, user, "telegram_bots")
    return await service.list_delivery_logs(db, account_id, limit=limit)
