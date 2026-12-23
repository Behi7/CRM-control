import logging
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

logger = logging.getLogger("DbMigrations")

SCALE_MIGRATION_STATEMENTS: tuple[str, ...] = (
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL",
    "ALTER TABLE crm_webhook_events ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL",
    "ALTER TABLE crm_outbox ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL",
    "CREATE TABLE IF NOT EXISTS crm_rate_limits (domain VARCHAR(255) PRIMARY KEY, next_allowed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_webhook_events_account_dedup ON crm_webhook_events (account_id, dedup_key) WHERE dedup_key IS NOT NULL AND status IN ('pending', 'processing', 'retry')",
    "CREATE INDEX IF NOT EXISTS idx_crm_webhook_events_acc_dedup_processed ON crm_webhook_events (account_id, dedup_key, processed_at DESC) WHERE dedup_key IS NOT NULL AND status = 'processed'",
    "CREATE INDEX IF NOT EXISTS idx_leads_acc_status_closed ON leads (account_id, status, crm_closed_at)",
    "CREATE INDEX IF NOT EXISTS idx_leads_acc_eff_closed ON leads (account_id, COALESCE(crm_closed_at, crm_created_at))",
    "CREATE INDEX IF NOT EXISTS idx_deal_anomaly_audits_acc_lead ON deal_anomaly_audits (account_id, lead_id)",
    "ALTER TABLE qc_call_evaluations SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02)",
    "ALTER TABLE leads SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02)",
    "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS telegram_bots_settings JSONB DEFAULT '{}'::jsonb",
    "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS call_pins_settings JSONB DEFAULT '{}'::jsonb",
    "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS transcription_settings JSONB DEFAULT '{}'::jsonb",
    "CREATE INDEX IF NOT EXISTS idx_call_transcripts_acc_status ON call_transcripts (account_id, status)",
    "CREATE INDEX IF NOT EXISTS idx_call_transcripts_call_id ON call_transcripts (call_id)",
    "CREATE INDEX IF NOT EXISTS idx_call_transcripts_acc_created ON call_transcripts (account_id, created_at)",
    "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS webhook_secret TEXT NULL",
    "UPDATE accounts SET webhook_secret = call_pins_settings->>'webhook_secret' WHERE (webhook_secret IS NULL OR btrim(webhook_secret) = '') AND call_pins_settings ? 'webhook_secret' AND btrim(call_pins_settings->>'webhook_secret') <> ''",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_topics_acc_chat_null_thread ON tg_topics (account_id, chat_id) WHERE thread_id IS NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_topics_acc_chat_thread ON tg_topics (account_id, chat_id, thread_id) WHERE thread_id IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_schedules_global ON tg_report_schedules (account_id) WHERE amo_user_id IS NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_schedules_manager ON tg_report_schedules (account_id, amo_user_id) WHERE amo_user_id IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_allowed_users_tg_id ON tg_allowed_users (account_id, telegram_user_id) WHERE telegram_user_id IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_allowed_users_username ON tg_allowed_users (account_id, LOWER(username)) WHERE username IS NOT NULL",
    "ALTER TABLE tg_allowed_users ALTER COLUMN account_id DROP NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_allowed_users_global_tg_id ON tg_allowed_users (telegram_user_id) WHERE account_id IS NULL AND telegram_user_id IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_allowed_users_global_username ON tg_allowed_users (LOWER(username)) WHERE account_id IS NULL AND username IS NOT NULL",
)


async def apply_scale_migrations(engine: AsyncEngine) -> None:
    """Apply idempotent scale indexes, columns, and autovacuum settings in AUTOCOMMIT mode."""
    try:
        async with engine.connect() as conn:
            autocommit_conn = await conn.execution_options(isolation_level="AUTOCOMMIT")
            try:
                await autocommit_conn.execute(text("SET lock_timeout = '10s'"))
            except Exception:
                pass
            try:
                for stmt in SCALE_MIGRATION_STATEMENTS:
                    try:
                        await autocommit_conn.execute(text(stmt))
                    except Exception as e:
                        logger.warning(f"Scale migration statement skipped/failed ({stmt}): {e}")
            finally:
                try:
                    await autocommit_conn.execute(text("RESET lock_timeout"))
                except Exception:
                    pass
        logger.info("Idempotent scale migrations check completed.")
    except Exception as e:
        logger.warning(f"Scale migrations startup warning: {e}")
