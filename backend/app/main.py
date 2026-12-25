import os
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select, text
from app.config import settings
from app.core.cache import close_redis_cache
from app.core.crm_client import close_crm_http_client
from app.core.database import AsyncSessionLocal, async_engine, Base
from app.core.db_migrations import apply_scale_migrations
from app.core.security import hash_password
from app.models import (
    User, AiChatSession, AiChatMessage,
    TgBotConfig, TgAllowedUser, TgTopic, TgReportSchedule, TgDeliveryLog,
    CrmWebhookEvent, CrmOutbox, CallPin, CallTranscript,
    SpeechTag, CallTranscriptTag,
)

# Routers
from app.modules.auth.router import router as auth_router
from app.modules.admin.router import router as admin_router
from app.modules.analytics.router import router as analytics_router
from app.modules.ai_chat.router import router as ai_router
from app.modules.quality_control.router import router as qc_router
from app.modules.quality_control.service import qc_background_worker, close_qc_http_client
from app.modules.crm_nodes.router import router as crm_nodes_router
from app.modules.anomaly_deals.router import router as anomaly_deals_router
from app.modules.anomaly_deals.service import anomaly_background_worker
from app.modules.managers.router import router as managers_router
from app.modules.telegram_bots.router import admin_router as tg_admin_router, router as tg_router
from app.modules.telegram_bots.worker import tg_bot_background_worker
from app.modules.telegram_bots.client import close_tg_http_client
from app.modules.call_pins.router import router as call_pins_router
from app.modules.call_pins.service import call_pins_background_worker, close_call_pins_http_client
from app.modules.transcription.router import router as transcription_router
from app.modules.transcription.service import transcription_background_worker
from app.modules.transcription.client import close_transcription_http_client
from app.core.semantic_clusters import semantic_tree_scheduler_loop
import asyncio

QC_WORKER_ADVISORY_LOCK_ID = 742001
ANOMALY_WORKER_ADVISORY_LOCK_ID = 742002
TG_BOT_WORKER_ADVISORY_LOCK_ID = 742003
CALL_PINS_WORKER_ADVISORY_LOCK_ID = 742004
TRANSCRIPTION_WORKER_ADVISORY_LOCK_ID = 742005
SEMANTIC_TREE_SCHEDULER_ADVISORY_LOCK_ID = 742006


async def _run_with_advisory_lock(name: str, lock_id: int, worker_coro_factory) -> None:
    """Hold a dedicated AUTOCOMMIT Postgres advisory lock so multi-worker deployments don't duplicate background loops."""
    try:
        async with async_engine.connect() as lock_conn:
            ac_conn = await lock_conn.execution_options(isolation_level="AUTOCOMMIT")
            acquired = bool(
                (await ac_conn.execute(text("SELECT pg_try_advisory_lock(:id)"), {"id": lock_id})).scalar()
            )
            if not acquired:
                print(f"[Core] {name} skipped in PID {os.getpid()} (advisory lock {lock_id} already held).")
                return
            try:
                await worker_coro_factory()
            except asyncio.CancelledError:
                raise
            finally:
                try:
                    await asyncio.shield(
                        ac_conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": lock_id})
                    )
                except (Exception, asyncio.CancelledError):
                    pass
    except asyncio.CancelledError:
        pass
    except Exception as e:
        print(f"[Core] {name} advisory lock wrapper error: {e}")

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Ensure AI chat & Telegram bots tables exist idempotently (before migrations/indexes)
    try:
        async with async_engine.begin() as conn:
            await conn.run_sync(
                Base.metadata.create_all,
                tables=[
                    AiChatSession.__table__,
                    AiChatMessage.__table__,
                    TgBotConfig.__table__,
                    TgAllowedUser.__table__,
                    TgTopic.__table__,
                    TgReportSchedule.__table__,
                    TgDeliveryLog.__table__,
                    CrmWebhookEvent.__table__,
                    CrmOutbox.__table__,
                    CallPin.__table__,
                    CallTranscript.__table__,
                    SpeechTag.__table__,
                    CallTranscriptTag.__table__,
                ],
            )
    except Exception as e:
        print(f"[Core] Startup table check warning: {e}")

    # Apply idempotent scale migrations (columns, indexes, autovacuum tuning)
    try:
        await apply_scale_migrations(async_engine)
    except Exception as e:
        print(f"[Core] Startup scale migrations warning: {e}")

    # Startup: Seed admin user if not exists
    try:
        async with AsyncSessionLocal() as session:
            admin_email = settings.ADMIN_EMAIL.strip().lower()
            stmt = select(User).where(User.email == admin_email)
            res = await session.execute(stmt)
            existing = res.scalar_one_or_none()
            if not existing:
                pw_hash = hash_password(settings.ADMIN_PASSWORD)
                new_admin = User(
                    email=admin_email,
                    password_hash=pw_hash,
                    role="admin",
                )
                session.add(new_admin)
                await session.commit()
                print(f"[Core] Seeded default admin user: {admin_email}")
            else:
                print(f"[Core] Admin user already exists: {admin_email}")
    except Exception as e:
        print(f"[Core] Startup database check warning: {e}")

    # Launch QC and Anomaly workers guarded by Postgres advisory locks
    qc_task = asyncio.create_task(
        _run_with_advisory_lock("QC Background Worker", QC_WORKER_ADVISORY_LOCK_ID, qc_background_worker),
        name="qc_worker",
    )
    anomaly_task = asyncio.create_task(
        _run_with_advisory_lock("Anomaly Background Worker", ANOMALY_WORKER_ADVISORY_LOCK_ID, anomaly_background_worker),
        name="anomaly_worker",
    )
    tg_bot_task = asyncio.create_task(
        _run_with_advisory_lock("TG Bot Background Worker", TG_BOT_WORKER_ADVISORY_LOCK_ID, tg_bot_background_worker),
        name="tg_bot_worker",
    )
    call_pins_task = asyncio.create_task(
        _run_with_advisory_lock("CallPins Background Worker", CALL_PINS_WORKER_ADVISORY_LOCK_ID, call_pins_background_worker),
        name="call_pins_worker",
    )
    transcription_task = asyncio.create_task(
        _run_with_advisory_lock("Transcription Background Worker", TRANSCRIPTION_WORKER_ADVISORY_LOCK_ID, transcription_background_worker),
        name="transcription_worker",
    )
    semantic_tree_task = asyncio.create_task(
        _run_with_advisory_lock("Semantic Tree Scheduler", SEMANTIC_TREE_SCHEDULER_ADVISORY_LOCK_ID, semantic_tree_scheduler_loop),
        name="semantic_tree_scheduler",
    )

    yield

    # Shutdown
    qc_task.cancel()
    anomaly_task.cancel()
    tg_bot_task.cancel()
    call_pins_task.cancel()
    transcription_task.cancel()
    semantic_tree_task.cancel()
    await asyncio.gather(
        qc_task,
        anomaly_task,
        tg_bot_task,
        call_pins_task,
        transcription_task,
        semantic_tree_task,
        return_exceptions=True,
    )

    try:
        await close_transcription_http_client()
    except Exception as e:
        print(f"[Core] Error closing Transcription HTTP client: {e}")

    try:
        await close_call_pins_http_client()
    except Exception as e:
        print(f"[Core] Error closing CallPins HTTP client: {e}")

    try:
        await close_tg_http_client()
    except Exception as e:
        print(f"[Core] Error closing TG HTTP client: {e}")

    try:
        await close_qc_http_client()
    except Exception as e:
        print(f"[Core] Error closing QC HTTP client: {e}")

    try:
        await close_crm_http_client()
    except Exception as e:
        print(f"[Core] Error closing CRM HTTP client: {e}")

    try:
        await close_redis_cache()
    except Exception as e:
        print(f"[Core] Error closing Redis cache client: {e}")

app = FastAPI(
    title="AmoCRM Analytics - Unified Python Backend",
    version="2.0.0",
    lifespan=lifespan,
)

# CORS
_cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
] or ["http://localhost:5173", "http://127.0.0.1:5173"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Health
@app.get("/health")
def health():
    return {
        "status": "ok",
        "app": "unified_python_backend",
        "version": "2.0.0",
        "modules": [
            "auth", "admin", "analytics", "managers", "ai_chat", "ai_predictions",
            "quality_control", "crm_nodes", "anomaly_deals", "telegram_bots", "call_pins", "transcription"
        ]
    }

# Mount Routers directly
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(analytics_router)
app.include_router(managers_router)
app.include_router(ai_router)
app.include_router(qc_router)
app.include_router(crm_nodes_router)
app.include_router(anomaly_deals_router)
app.include_router(tg_admin_router)
app.include_router(tg_router)
app.include_router(call_pins_router)
app.include_router(transcription_router)

# Mount Routers under /api prefix as well (for direct proxying without url rewriting)
app.include_router(auth_router, prefix="/api")
app.include_router(admin_router, prefix="/api")
app.include_router(analytics_router, prefix="/api")
app.include_router(analytics_router, prefix="/api/py2")
app.include_router(managers_router, prefix="/api")
app.include_router(ai_router, prefix="/api")
app.include_router(ai_router, prefix="/api/py3")
app.include_router(qc_router, prefix="/api")
app.include_router(crm_nodes_router, prefix="/api")
app.include_router(anomaly_deals_router, prefix="/api")
app.include_router(tg_admin_router, prefix="/api")
app.include_router(tg_router, prefix="/api")
app.include_router(call_pins_router, prefix="/api")
app.include_router(transcription_router, prefix="/api")
