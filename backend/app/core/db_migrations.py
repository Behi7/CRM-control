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
    "UPDATE accounts SET call_pins_settings = call_pins_settings - 'webhook_secret' WHERE call_pins_settings ? 'webhook_secret' AND webhook_secret IS NOT NULL AND btrim(webhook_secret) <> ''",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_topics_acc_chat_null_thread ON tg_topics (account_id, chat_id) WHERE thread_id IS NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_topics_acc_chat_thread ON tg_topics (account_id, chat_id, thread_id) WHERE thread_id IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_schedules_global ON tg_report_schedules (account_id) WHERE amo_user_id IS NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_schedules_manager ON tg_report_schedules (account_id, amo_user_id) WHERE amo_user_id IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_allowed_users_tg_id ON tg_allowed_users (account_id, telegram_user_id) WHERE telegram_user_id IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_allowed_users_username ON tg_allowed_users (account_id, LOWER(username)) WHERE username IS NOT NULL",
    "ALTER TABLE tg_allowed_users ALTER COLUMN account_id DROP NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_allowed_users_global_tg_id ON tg_allowed_users (telegram_user_id) WHERE account_id IS NULL AND telegram_user_id IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_allowed_users_global_username ON tg_allowed_users (LOWER(username)) WHERE account_id IS NULL AND username IS NOT NULL",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ NULL",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS source_mode TEXT NOT NULL DEFAULT 'audio'",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS transcript_id INT NULL REFERENCES call_transcripts(id) ON DELETE SET NULL",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS measured_duration_sec INT NULL",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS error_message TEXT NULL",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NULL",
    "ALTER TABLE call_pins ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0",
    "ALTER TABLE call_pins ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL",
    "ALTER TABLE call_pins ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ NULL",
    "ALTER TABLE call_pins ADD COLUMN IF NOT EXISTS transcript_id INT NULL REFERENCES call_transcripts(id) ON DELETE SET NULL",
    "ALTER TABLE call_pins ADD COLUMN IF NOT EXISTS fields_outbox_id INTEGER NULL REFERENCES crm_outbox(id) ON DELETE SET NULL",
    "ALTER TABLE call_pins ADD COLUMN IF NOT EXISTS fields_update_data JSONB NULL",
    "ALTER TABLE call_pins ALTER COLUMN call_id DROP NOT NULL",
    """DO $$
DECLARE
    fk_name TEXT;
    fk_deltype "char";
BEGIN
    SELECT con.conname, con.confdeltype
    INTO fk_name, fk_deltype
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    JOIN pg_class ref ON ref.oid = con.confrelid
    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
    WHERE con.contype = 'f'
      AND nsp.nspname = current_schema()
      AND rel.relname = 'call_pins'
      AND ref.relname = 'qc_call_evaluations'
      AND att.attname = 'call_id'
      AND array_length(con.conkey, 1) = 1
    LIMIT 1;

    IF fk_name IS NOT NULL AND fk_deltype <> 'n' THEN
        EXECUTE format('ALTER TABLE call_pins DROP CONSTRAINT %I', fk_name);
        EXECUTE 'ALTER TABLE call_pins ADD CONSTRAINT call_pins_call_id_fkey FOREIGN KEY (call_id) REFERENCES qc_call_evaluations(id) ON DELETE SET NULL';
    ELSIF fk_name IS NULL THEN
        EXECUTE 'ALTER TABLE call_pins ADD CONSTRAINT call_pins_call_id_fkey FOREIGN KEY (call_id) REFERENCES qc_call_evaluations(id) ON DELETE SET NULL';
    END IF;
END $$""",
    "ALTER TABLE call_transcripts ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ NULL",
    "UPDATE call_transcripts SET attempts = 0 WHERE attempts IS NULL",
    "ALTER TABLE call_transcripts ALTER COLUMN attempts SET DEFAULT 0",
    "CREATE INDEX IF NOT EXISTS idx_qc_call_eval_retry ON qc_call_evaluations (account_id, status, next_retry_at) WHERE status IN ('pending', 'processing')",
    "CREATE INDEX IF NOT EXISTS idx_call_pins_retry ON call_pins (account_id, status, next_retry_at) WHERE status IN ('pending', 'processing')",
    "CREATE INDEX IF NOT EXISTS idx_call_transcripts_retry ON call_transcripts (account_id, status, next_retry_at) WHERE status IN ('pending', 'processing')",
    "ALTER TABLE qc_settings ADD COLUMN IF NOT EXISTS input_source TEXT NOT NULL DEFAULT 'audio'",
    "ALTER TABLE qc_settings ADD COLUMN IF NOT EXISTS tree_settings JSONB NOT NULL DEFAULT '{}'::jsonb",
    "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS openai_encrypted_token TEXT",
    "ALTER TABLE qc_settings ADD COLUMN IF NOT EXISTS ai_provider TEXT NOT NULL DEFAULT 'gemini'",
    """CREATE TABLE IF NOT EXISTS call_sync_state (
    account_id INT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    last_call_synced_at TIMESTAMPTZ NULL,
    backfill_done BOOLEAN NOT NULL DEFAULT false,
    backfill_page INT NOT NULL DEFAULT 1,
    backfill_last_first_id BIGINT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)""",
    """INSERT INTO call_sync_state (account_id, last_call_synced_at, backfill_done, backfill_page, backfill_last_first_id, updated_at)
SELECT
    a.id,
    qs.last_call_synced_at,
    CASE
        WHEN jsonb_typeof(a.anomaly_settings->'calls_backfill_done') = 'boolean'
            THEN (a.anomaly_settings->>'calls_backfill_done')::boolean
        WHEN lower(COALESCE(a.anomaly_settings->>'calls_backfill_done', '')) = 'true'
            THEN true
        ELSE false
    END,
    CASE
        WHEN COALESCE(a.anomaly_settings->>'calls_backfill_page', '') ~ '^[0-9]{1,9}$'
            THEN GREATEST(1, (a.anomaly_settings->>'calls_backfill_page')::int)
        ELSE 1
    END,
    CASE
        WHEN COALESCE(a.anomaly_settings->>'calls_backfill_last_first_id', '') ~ '^[0-9]{1,18}$'
            THEN (a.anomaly_settings->>'calls_backfill_last_first_id')::bigint
        ELSE NULL
    END,
    NOW()
FROM accounts a
LEFT JOIN qc_settings qs ON qs.account_id = a.id
ON CONFLICT (account_id) DO NOTHING""",
    """UPDATE call_sync_state css
SET last_call_synced_at = qs.last_call_synced_at,
    updated_at = NOW()
FROM qc_settings qs
WHERE qs.account_id = css.account_id
  AND css.last_call_synced_at IS NULL
  AND qs.last_call_synced_at IS NOT NULL""",
    """CREATE TABLE IF NOT EXISTS semantic_cluster_snapshots (
    id SERIAL PRIMARY KEY,
    account_id INT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL,
    period_days INT NOT NULL DEFAULT 30,
    period_from TIMESTAMPTZ NOT NULL,
    period_to TIMESTAMPTZ NOT NULL,
    provider TEXT NOT NULL DEFAULT 'gemini',
    ai_model TEXT NULL,
    sample_count INT NOT NULL DEFAULT 0,
    tree_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)""",
    "CREATE INDEX IF NOT EXISTS ix_semantic_cluster_snapshots_lookup ON semantic_cluster_snapshots (account_id, source_type, period_days, created_at)",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS topic_l1 TEXT",
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS topic_l2 TEXT",
    "CREATE INDEX IF NOT EXISTS ix_qc_call_evaluations_topics ON qc_call_evaluations (account_id, call_date) WHERE status = 'completed' AND topic_l1 IS NOT NULL",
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
