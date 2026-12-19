import logging
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

logger = logging.getLogger("DbMigrations")

SCALE_MIGRATION_STATEMENTS: tuple[str, ...] = (
    "ALTER TABLE qc_call_evaluations ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL",
    "CREATE INDEX IF NOT EXISTS idx_leads_acc_status_closed ON leads (account_id, status, crm_closed_at)",
    "CREATE INDEX IF NOT EXISTS idx_leads_acc_eff_closed ON leads (account_id, COALESCE(crm_closed_at, crm_created_at))",
    "CREATE INDEX IF NOT EXISTS idx_deal_anomaly_audits_acc_lead ON deal_anomaly_audits (account_id, lead_id)",
    "ALTER TABLE qc_call_evaluations SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02)",
    "ALTER TABLE leads SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02)",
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
