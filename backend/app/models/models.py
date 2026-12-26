from datetime import datetime, timezone
from sqlalchemy import (
    Column, Integer, BigInteger, String, Float, Boolean, DateTime, Numeric, Text, ForeignKey,
    Index, UniqueConstraint, func, text
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from app.core.database import Base

class Account(Base):
    __tablename__ = "accounts"

    id = Column(Integer, primary_key=True, autoincrement=True)
    subdomain = Column(Text, nullable=False)
    external_account_id = Column(Text, nullable=True)
    base_domain = Column(Text, nullable=False, default="amocrm.ru")
    encrypted_token = Column(Text, nullable=True)
    token_expires_at = Column(DateTime(timezone=True), nullable=True)
    token_status = Column(Text, nullable=False, default="active")
    subscription_status = Column(Text, nullable=False, default="active")
    status = Column(Text, nullable=False, default="connected")
    sync_status = Column(Text, nullable=False, default="active")
    timezone = Column(Text, nullable=False, default="UTC")
    last_synced_at = Column(DateTime(timezone=True), nullable=True)
    backfill_status = Column(Text, nullable=False, default="pending")
    backfill_error = Column(Text, nullable=True)
    backfill_error_at = Column(DateTime(timezone=True), nullable=True)
    backfill_cursor = Column(JSONB, nullable=True)
    ai_enabled = Column(Boolean, nullable=False, default=False)
    ai_model = Column(Text, nullable=True, default="gemini-2.5-flash")
    ai_encrypted_token = Column(Text, nullable=True)
    openai_encrypted_token = Column(Text, nullable=True)
    ai_company_context = Column(Text, nullable=True)
    anomaly_settings = Column(JSONB, nullable=True, default=dict)
    chat_settings = Column(JSONB, nullable=True, default=dict)
    predictions_settings = Column(JSONB, nullable=True, default=dict)
    crm_nodes_settings = Column(JSONB, nullable=True, default=dict)
    telegram_bots_settings = Column(JSONB, nullable=True, default=dict)
    call_pins_settings = Column(JSONB, nullable=True, default=dict)
    transcription_settings = Column(JSONB, default=dict, server_default=text("'{}'::jsonb"))
    webhook_secret = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("subdomain", "base_domain", name="accounts_subdomain_base_domain_key"),
    )

    users = relationship("User", back_populates="account")
    pipelines = relationship("Pipeline", back_populates="account")
    leads = relationship("Lead", back_populates="account")
    tags = relationship("Tag", back_populates="account")
    amo_users = relationship("AmoUser", back_populates="account")
    notifications = relationship("Notification", back_populates="account")
    custom_field_definitions = relationship("CustomFieldDefinition", back_populates="account")
    qc_settings = relationship("QcSettings", back_populates="account", uselist=False)

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, autoincrement=True)
    email = Column(Text, unique=True, nullable=False)
    password_hash = Column(Text, nullable=False)
    role = Column(Text, nullable=False)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="SET NULL"), unique=True, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    account = relationship("Account", back_populates="users")
    refresh_tokens = relationship("RefreshToken", back_populates="user", cascade="all, delete-orphan")

class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash = Column(Text, unique=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("refresh_tokens_user_id_idx", "user_id"),
        Index("refresh_tokens_expires_at_idx", "expires_at"),
    )

    user = relationship("User", back_populates="refresh_tokens")

class Pipeline(Base):
    __tablename__ = "pipelines"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    external_id = Column(Text, nullable=False)
    name = Column(Text, nullable=False)
    is_archived = Column(Boolean, nullable=False, default=False)

    __table_args__ = (
        UniqueConstraint("account_id", "external_id", name="pipelines_account_id_external_id_key"),
    )

    account = relationship("Account", back_populates="pipelines")
    stages = relationship("Stage", back_populates="pipeline")
    leads = relationship("Lead", back_populates="pipeline")

class Stage(Base):
    __tablename__ = "stages"

    id = Column(Integer, primary_key=True, autoincrement=True)
    pipeline_id = Column(Integer, ForeignKey("pipelines.id"), nullable=False)
    external_id = Column(Text, nullable=False)
    name = Column(Text, nullable=False)
    sort_order = Column(Integer, nullable=True)
    is_archived = Column(Boolean, nullable=False, default=False)

    __table_args__ = (
        UniqueConstraint("pipeline_id", "external_id", name="stages_pipeline_id_external_id_key"),
    )

    pipeline = relationship("Pipeline", back_populates="stages")
    lead_stage_history = relationship("LeadStageHistory", back_populates="stage")

class AmoUser(Base):
    __tablename__ = "amo_users"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    external_id = Column(Text, nullable=False)
    name = Column(Text, nullable=False)
    email = Column(Text, nullable=True)
    is_archived = Column(Boolean, nullable=False, default=False)

    __table_args__ = (
        UniqueConstraint("account_id", "external_id", name="amo_users_account_id_external_id_key"),
    )

    account = relationship("Account", back_populates="amo_users")
    leads = relationship("Lead", back_populates="responsible_user")

class Lead(Base):
    __tablename__ = "leads"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    external_id = Column(Text, nullable=False)
    name = Column(Text, nullable=True)
    pipeline_id = Column(Integer, ForeignKey("pipelines.id"), nullable=True)
    current_stage_id = Column(Integer, ForeignKey("stages.id"), nullable=True)
    responsible_user_id = Column(Integer, ForeignKey("amo_users.id"), nullable=True)
    status = Column(Text, nullable=False, default="open")
    price = Column(Numeric(18, 2), nullable=True)
    loss_reason_id = Column(Text, nullable=True)
    loss_reason_name = Column(Text, nullable=True)
    main_contact_id = Column(Text, nullable=True)
    closest_task_at = Column(DateTime(timezone=True), nullable=True)
    custom_fields = Column(JSONB, nullable=True)
    utm_source = Column(Text, nullable=True)
    utm_medium = Column(Text, nullable=True)
    utm_campaign = Column(Text, nullable=True)
    utm_content = Column(Text, nullable=True)
    utm_term = Column(Text, nullable=True)
    source_external_id = Column(Text, nullable=True)
    source_name = Column(Text, nullable=True)
    crm_created_at = Column(DateTime(timezone=True), nullable=False)
    crm_closed_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    last_seen_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint("account_id", "external_id", name="leads_account_id_external_id_key"),
        Index("leads_account_id_status_idx", "account_id", "status"),
        Index("leads_account_id_pipeline_id_status_idx", "account_id", "pipeline_id", "status"),
        Index("leads_account_id_responsible_user_id_idx", "account_id", "responsible_user_id"),
        Index("leads_account_id_crm_created_at_idx", "account_id", "crm_created_at"),
    )

    account = relationship("Account", back_populates="leads")
    pipeline = relationship("Pipeline", back_populates="leads")
    current_stage = relationship("Stage", foreign_keys=[current_stage_id])
    responsible_user = relationship("AmoUser", back_populates="leads")
    lead_stage_history = relationship("LeadStageHistory", back_populates="lead")
    lead_tags = relationship("LeadTag", back_populates="lead", cascade="all, delete-orphan")
    tasks = relationship("LeadTask", back_populates="lead", cascade="all, delete-orphan")

class LeadStageHistory(Base):
    __tablename__ = "lead_stage_history"

    id = Column(Integer, primary_key=True, autoincrement=True)
    lead_id = Column(Integer, ForeignKey("leads.id"), nullable=False)
    stage_id = Column(Integer, ForeignKey("stages.id"), nullable=False)
    entered_at = Column(DateTime(timezone=True), nullable=False)
    exited_at = Column(DateTime(timezone=True), nullable=True)
    duration_seconds = Column(Integer, nullable=True)
    source_event_id = Column(Text, nullable=True)

    __table_args__ = (
        Index("lead_stage_history_lead_id_idx", "lead_id"),
        Index("lead_stage_history_stage_id_duration_seconds_idx", "stage_id", "duration_seconds"),
        Index("lead_stage_history_stage_id_entered_at_idx", "stage_id", "entered_at"),
    )

    lead = relationship("Lead", back_populates="lead_stage_history")
    stage = relationship("Stage", back_populates="lead_stage_history")

class LeadStageSkip(Base):
    __tablename__ = "lead_stage_skips"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    lead_id = Column(Integer, ForeignKey("leads.id"), nullable=False)
    pipeline_id = Column(Integer, ForeignKey("pipelines.id", ondelete="CASCADE"), nullable=False)
    source_event_id = Column(Text, nullable=False)
    transition_at = Column(DateTime(timezone=True), nullable=False)
    from_stage_id = Column(Integer, ForeignKey("stages.id", ondelete="CASCADE"), nullable=False)
    to_stage_id = Column(Integer, ForeignKey("stages.id", ondelete="CASCADE"), nullable=False)
    skipped_stage_id = Column(Integer, ForeignKey("stages.id", ondelete="CASCADE"), nullable=False)
    direction = Column(Text, nullable=False, default="forward")
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("lead_id", "source_event_id", "skipped_stage_id", name="lead_stage_skips_lead_id_source_event_id_skipped_stage_id_key"),
        Index("lead_stage_skips_account_id_pipeline_id_idx", "account_id", "pipeline_id"),
    )

    account = relationship("Account")
    lead = relationship("Lead")

class Tag(Base):
    __tablename__ = "tags"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    external_id = Column(Text, nullable=False)
    name = Column(Text, nullable=False)
    is_archived = Column(Boolean, nullable=False, default=False)

    __table_args__ = (
        UniqueConstraint("account_id", "external_id", name="tags_account_id_external_id_key"),
    )

    account = relationship("Account", back_populates="tags")
    lead_tags = relationship("LeadTag", back_populates="tag", cascade="all, delete-orphan")

class LeadTag(Base):
    __tablename__ = "lead_tags"

    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="CASCADE"), primary_key=True)
    tag_id = Column(Integer, ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True)

    __table_args__ = (
        Index("lead_tags_tag_id_idx", "tag_id"),
    )

    lead = relationship("Lead", back_populates="lead_tags")
    tag = relationship("Tag", back_populates="lead_tags")

class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    type = Column(Text, nullable=False)
    message = Column(Text, nullable=False)
    is_read = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("notifications_account_id_is_read_idx", "account_id", "is_read"),
    )

    account = relationship("Account", back_populates="notifications")

class CustomFieldDefinition(Base):
    __tablename__ = "custom_field_definitions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    external_id = Column(Text, nullable=False)
    name = Column(Text, nullable=False)
    code = Column(Text, nullable=True)
    field_type = Column(Text, nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    enums = Column(JSONB, nullable=True)
    is_archived = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("account_id", "external_id", name="custom_field_definitions_account_id_external_id_key"),
    )

    account = relationship("Account", back_populates="custom_field_definitions")

class ProcessedCrmEvent(Base):
    __tablename__ = "processed_crm_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    external_event_id = Column(Text, nullable=False)
    lead_external_id = Column(Text, nullable=True)
    result = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("account_id", "external_event_id", name="processed_crm_events_account_id_external_event_id_key"),
        Index("idx_processed_crm_events_account", "account_id"),
        Index("idx_processed_crm_events_created_at", "created_at"),
    )

    account = relationship("Account")

class QcSettings(Base):
    __tablename__ = "qc_settings"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), unique=True, nullable=False)
    is_enabled = Column(Boolean, nullable=False, default=False)
    visibility_level = Column(Integer, nullable=False, default=1)
    ai_model = Column(Text, nullable=True, default=None)
    ai_provider = Column(Text, nullable=False, default="gemini", server_default="gemini")
    min_duration_sec = Column(Integer, nullable=False, default=20)
    max_duration_sec = Column(Integer, nullable=False, default=600)
    disabled_pipeline_ids = Column(JSONB, nullable=True, default=list)
    system_prompt = Column(Text, nullable=True)
    input_source = Column(Text, nullable=False, default="audio", server_default="audio")
    tree_settings = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    last_call_synced_at = Column(DateTime(timezone=True), nullable=True)
    activated_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    account = relationship("Account", back_populates="qc_settings")

class QcRule(Base):
    __tablename__ = "qc_rules"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    pipeline_id = Column(Integer, ForeignKey("pipelines.id", ondelete="CASCADE"), nullable=True)
    title = Column(Text, nullable=False)
    description = Column(Text, nullable=True)
    penalty_points = Column(Integer, nullable=False, default=10)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("idx_qc_rules_account_pipe_active", "account_id", "pipeline_id", "is_active"),
    )

    account = relationship("Account")
    pipeline = relationship("Pipeline")

class QcCallEvaluation(Base):
    __tablename__ = "qc_call_evaluations"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    external_call_id = Column(Text, nullable=False)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="SET NULL"), nullable=True)
    pipeline_id = Column(Integer, ForeignKey("pipelines.id", ondelete="SET NULL"), nullable=True)
    amo_user_id = Column(Integer, ForeignKey("amo_users.id", ondelete="SET NULL"), nullable=True)
    contact_id = Column(Text, nullable=True)
    phone = Column(Text, nullable=True)
    call_direction = Column(Text, nullable=True)
    call_date = Column(DateTime(timezone=True), nullable=False)
    duration_seconds = Column(Integer, nullable=False)
    recording_url = Column(Text, nullable=True)
    call_status = Column(Integer, nullable=True)
    status = Column(Text, nullable=False, default="raw")
    skip_reason = Column(Text, nullable=True)
    overall_score = Column(Integer, nullable=True)
    rules_breakdown = Column(JSONB, nullable=True)
    errors_list = Column(JSONB, nullable=True)
    bottleneck = Column(Text, nullable=True)
    topic_l1 = Column(Text, nullable=True)
    topic_l2 = Column(Text, nullable=True)
    transcript = Column(Text, nullable=True)
    summary = Column(Text, nullable=True)
    recommendation = Column(Text, nullable=True)
    anomaly_points = Column(Integer, nullable=False, default=0)
    attempts = Column(Integer, default=0, server_default="0", nullable=False)
    processing_started_at = Column(DateTime(timezone=True), nullable=True)
    next_retry_at = Column(DateTime(timezone=True), nullable=True)
    source_mode = Column(Text, default="audio", server_default="audio", nullable=False)
    transcript_id = Column(Integer, ForeignKey("call_transcripts.id", ondelete="SET NULL"), nullable=True)
    measured_duration_sec = Column(Integer, nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=True, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("account_id", "external_call_id", name="qc_call_evaluations_account_external_call_id_key"),
        Index("idx_qc_eval_account_lead", "account_id", "lead_id"),
        Index("idx_qc_eval_account_date", "account_id", "call_date"),
        Index("idx_qc_eval_account_score", "account_id", "overall_score"),
        Index("idx_qc_eval_account_status", "account_id", "status"),
        Index("idx_qc_eval_status_worker", "status", "id"),
        Index("idx_qc_eval_account_user", "account_id", "amo_user_id"),
        Index("idx_qc_eval_account_pipeline", "account_id", "pipeline_id"),
    )

    account = relationship("Account")
    lead = relationship("Lead")
    pipeline = relationship("Pipeline")
    responsible_user = relationship("AmoUser")

class DealAnomalyAudit(Base):
    __tablename__ = "deal_anomaly_audits"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="CASCADE"), unique=True, nullable=False)
    pipeline_id = Column(Integer, ForeignKey("pipelines.id", ondelete="SET NULL"), nullable=True)
    responsible_user_id = Column(Integer, ForeignKey("amo_users.id", ondelete="SET NULL"), nullable=True)

    anomaly_score = Column(Integer, nullable=False, default=0)
    anomaly_level = Column(Text, nullable=False, default="fair")
    manager_fault = Column(Text, nullable=False, default="none")

    stated_loss_reason = Column(Text, nullable=True)
    real_loss_reason = Column(Text, nullable=True)
    pivot_point = Column(Text, nullable=True)
    forensic_summary = Column(Text, nullable=True)
    rop_recommendation = Column(Text, nullable=True)

    score_breakdown = Column(JSONB, nullable=True)
    ai_verdict = Column(JSONB, nullable=True)

    is_reviewed = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("idx_deal_anomaly_acc_level", "account_id", "anomaly_level"),
        Index("idx_deal_anomaly_acc_score", "account_id", "anomaly_score"),
        Index("idx_deal_anomaly_lead", "lead_id"),
    )

    account = relationship("Account")
    lead = relationship("Lead")
    pipeline = relationship("Pipeline")
    responsible_user = relationship("AmoUser")

class LeadTask(Base):
    __tablename__ = "lead_tasks"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    external_task_id = Column(Text, nullable=False)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="CASCADE"), nullable=True)
    lead_external_id = Column(Text, nullable=True)
    responsible_user_id = Column(Integer, ForeignKey("amo_users.id", ondelete="SET NULL"), nullable=True)
    task_type_id = Column(Integer, nullable=True)
    text = Column(Text, nullable=True)
    is_completed = Column(Boolean, nullable=False, default=False)
    task_created_at = Column(DateTime(timezone=True), nullable=False)
    complete_till = Column(DateTime(timezone=True), nullable=True)
    task_closed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("account_id", "external_task_id", name="lead_tasks_account_id_external_task_id_key"),
        Index("idx_lead_tasks_account_lead", "account_id", "lead_id"),
        Index("idx_lead_tasks_lead_created", "lead_id", "task_created_at"),
    )

    account = relationship("Account")
    lead = relationship("Lead", back_populates="tasks")
    responsible_user = relationship("AmoUser")


class AiChatSession(Base):
    __tablename__ = "ai_chat_sessions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    title = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        Index("ix_ai_chat_sessions_acc_user_upd", "account_id", "user_id", "updated_at"),
    )

    messages = relationship(
        "AiChatMessage",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="AiChatMessage.id",
    )


class AiChatMessage(Base):
    __tablename__ = "ai_chat_messages"

    id = Column(Integer, primary_key=True, autoincrement=True)
    session_id = Column(Integer, ForeignKey("ai_chat_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(Text, nullable=False)
    text = Column(Text, nullable=False)
    used_tools = Column(JSONB, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    session = relationship("AiChatSession", back_populates="messages")


class TgBotConfig(Base):
    __tablename__ = "tg_bot_config"

    id = Column(Integer, primary_key=True, default=1)
    encrypted_token = Column(Text, nullable=True)
    bot_username = Column(Text, nullable=True)
    bot_first_name = Column(Text, nullable=True)
    is_active = Column(Boolean, nullable=False, default=False)
    last_update_id = Column(Integer, nullable=False, default=0)
    last_polled_at = Column(DateTime(timezone=True), nullable=True)
    last_error = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class TgAllowedUser(Base):
    __tablename__ = "tg_allowed_users"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=True)
    telegram_user_id = Column(Text, nullable=True)
    username = Column(Text, nullable=True)
    display_name = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("idx_tg_allowed_users_account", "account_id"),
    )


class TgTopic(Base):
    __tablename__ = "tg_topics"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    chat_id = Column(Text, nullable=False)
    chat_title = Column(Text, nullable=True)
    thread_id = Column(Integer, nullable=True)
    topic_name = Column(Text, nullable=False, default="General")
    status = Column(Text, nullable=False, default="active")  # 'active' | 'pending'
    is_active = Column(Boolean, nullable=False, default=True)
    requested_by_tg_id = Column(Text, nullable=True)
    requested_by_username = Column(Text, nullable=True)
    requested_by_name = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("idx_tg_topics_account_status", "account_id", "status"),
    )


class TgReportSchedule(Base):
    __tablename__ = "tg_report_schedules"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    amo_user_id = Column(Integer, ForeignKey("amo_users.id", ondelete="CASCADE"), nullable=True)
    topic_id = Column(Integer, ForeignKey("tg_topics.id", ondelete="SET NULL"), nullable=True)
    send_time = Column(String(5), nullable=True)  # "HH:MM"
    days_of_week = Column(JSONB, nullable=True)   # list[int] 1..7 (Mon=1..Sun=7)
    is_enabled = Column(Boolean, nullable=False, default=False)
    timezone = Column(String(64), nullable=False, default="Asia/Tashkent")
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("idx_tg_schedules_account", "account_id"),
    )


class TgDeliveryLog(Base):
    __tablename__ = "tg_delivery_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    amo_user_id = Column(Integer, ForeignKey("amo_users.id", ondelete="SET NULL"), nullable=True)
    manager_name = Column(Text, nullable=True)
    topic_id = Column(Integer, ForeignKey("tg_topics.id", ondelete="SET NULL"), nullable=True)
    topic_name = Column(Text, nullable=True)
    report_date = Column(String(10), nullable=False)  # "YYYY-MM-DD"
    trigger_source = Column(String(16), nullable=False, default="auto")  # 'auto' | 'test'
    status = Column(String(16), nullable=False, default="sent")  # 'sent' | 'failed' | 'skipped'
    cards_count = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("idx_tg_delivery_logs_acc_created", "account_id", "created_at"),
        Index("idx_tg_delivery_logs_idemp", "account_id", "amo_user_id", "report_date", "trigger_source", "status"),
    )


class CrmWebhookEvent(Base):
    __tablename__ = "crm_webhook_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    source = Column(Text, nullable=False, default="amocrm")
    event_type = Column(Text, nullable=False)  # note_lead | status_lead | add_lead | update_lead | task | unknown
    external_entity_id = Column(Text, nullable=True)
    external_lead_id = Column(Text, nullable=True)
    dedup_key = Column(Text, nullable=True)
    payload = Column(JSONB, nullable=False)
    status = Column(Text, nullable=False, default="pending")  # pending | processing | processed | retry | ignored | failed
    attempts = Column(Integer, nullable=False, default=0)
    max_attempts = Column(Integer, nullable=False, default=5)
    next_retry_at = Column(DateTime(timezone=True), nullable=True)
    last_error = Column(Text, nullable=True)
    processing_started_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    processed_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("idx_crm_webhook_events_status_retry", "status", "next_retry_at", "id"),
        Index("idx_crm_webhook_events_account_created", "account_id", "created_at"),
        Index(
            "uq_crm_webhook_events_account_dedup",
            "account_id",
            "dedup_key",
            unique=True,
            postgresql_where=text("dedup_key IS NOT NULL AND status IN ('pending', 'processing', 'retry')"),
        ),
    )


class CrmRateLimit(Base):
    __tablename__ = "crm_rate_limits"

    domain = Column(String(255), primary_key=True)
    next_allowed_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class CrmOutbox(Base):
    __tablename__ = "crm_outbox"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    action_type = Column(Text, nullable=False)  # add_lead_note | update_lead_fields | create_lead_task
    target_entity = Column(Text, nullable=False, default="leads")
    target_external_id = Column(Text, nullable=False)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="SET NULL"), nullable=True)
    idempotency_key = Column(Text, unique=True, nullable=False)
    payload = Column(JSONB, nullable=False)
    status = Column(Text, nullable=False, default="pending")  # pending | processing | sent | retry | failed | ambiguous
    attempts = Column(Integer, nullable=False, default=0)
    max_attempts = Column(Integer, nullable=False, default=5)
    next_retry_at = Column(DateTime(timezone=True), nullable=True)
    external_result_id = Column(Text, nullable=True)
    last_error = Column(Text, nullable=True)
    processing_started_at = Column(DateTime(timezone=True), nullable=True)
    source_module = Column(Text, nullable=True)
    source_ref_id = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    sent_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("idx_crm_outbox_status_retry", "status", "next_retry_at", "id"),
        Index("idx_crm_outbox_account_status", "account_id", "status"),
    )


class CallPin(Base):
    __tablename__ = "call_pins"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    call_id = Column(Integer, ForeignKey("qc_call_evaluations.id", ondelete="SET NULL"), nullable=True)
    external_call_id = Column(Text, nullable=False)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="SET NULL"), nullable=True)
    lead_external_id = Column(Text, nullable=True)
    outbox_id = Column(Integer, ForeignKey("crm_outbox.id", ondelete="SET NULL"), nullable=True)
    external_note_id = Column(Text, nullable=True)
    fields_outbox_id = Column(Integer, ForeignKey("crm_outbox.id", ondelete="SET NULL"), nullable=True)
    fields_update_data = Column(JSONB, nullable=True)
    status = Column(Text, nullable=False, default="pending")  # pending | processing | completed | skipped | error
    skip_reason = Column(Text, nullable=True)
    source_mode = Column(Text, nullable=True)  # transcript | audio
    transcript_id = Column(Integer, ForeignKey("call_transcripts.id", ondelete="SET NULL"), nullable=True)
    title = Column(Text, nullable=True)
    is_meaningful = Column(Boolean, nullable=True)
    pin_data = Column(JSONB, nullable=True)
    formatted_note = Column(Text, nullable=True)
    ai_model = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    attempts = Column(Integer, default=0, server_default="0", nullable=False)
    processing_started_at = Column(DateTime(timezone=True), nullable=True)
    next_retry_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("account_id", "external_call_id", name="call_pins_account_external_call_id_key"),
        Index("idx_call_pins_account_status", "account_id", "status"),
        Index("idx_call_pins_account_lead", "account_id", "lead_id"),
        Index("idx_call_pins_status_id", "status", "id"),
    )


class CallTranscript(Base):
    __tablename__ = "call_transcripts"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    external_call_id = Column(String, nullable=False)
    call_id = Column(Integer, ForeignKey("qc_call_evaluations.id", ondelete="SET NULL"), nullable=True)
    status = Column(String, nullable=False, default="pending")  # pending|processing|completed|failed|skipped
    skip_reason = Column(Text, nullable=True)
    provider_model = Column(String, nullable=True)
    mode = Column(String, default="VERBATIM")
    language_codes = Column(JSONB, nullable=True)
    detected_language = Column(String, nullable=True)
    raw_text = Column(Text, nullable=True)
    segments = Column(JSONB, nullable=True)
    speaker_map = Column(JSONB, nullable=True)
    speech_metrics = Column(JSONB, nullable=True)
    audio_duration_sec = Column(Float, nullable=True)
    audio_mime = Column(String, nullable=True)
    error_message = Column(Text, nullable=True)
    attempts = Column(Integer, nullable=False, default=0, server_default="0")
    processing_started_at = Column(DateTime(timezone=True), nullable=True)
    next_retry_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        UniqueConstraint("account_id", "external_call_id", name="uq_call_transcripts_acc_ext_call"),
        Index("idx_call_transcripts_acc_status", "account_id", "status"),
        Index("idx_call_transcripts_call_id", "call_id"),
        Index("idx_call_transcripts_acc_created", "account_id", "created_at"),
    )


class SpeechTag(Base):
    __tablename__ = "speech_tags"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(Text, nullable=False)
    color = Column(Text, nullable=False, default="indigo", server_default="indigo")
    category = Column(Text, nullable=False, default="custom", server_default="custom")
    speaker_role = Column(Text, nullable=False, default="any", server_default="any")  # any | manager | client
    include_phrases = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    exclude_phrases = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("idx_speech_tags_account_active", "account_id", "is_active"),
    )


class CallTranscriptTag(Base):
    __tablename__ = "call_transcript_tags"

    transcript_id = Column(Integer, ForeignKey("call_transcripts.id", ondelete="CASCADE"), primary_key=True)
    tag_id = Column(Integer, ForeignKey("speech_tags.id", ondelete="CASCADE"), primary_key=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    hit_count = Column(Integer, nullable=False, default=1, server_default="1")
    matched_phrases = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    first_hit_sec = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        Index("idx_call_transcript_tags_acc_tag", "account_id", "tag_id"),
    )


class CallSyncState(Base):
    __tablename__ = "call_sync_state"

    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)
    last_call_synced_at = Column(DateTime(timezone=True), nullable=True)
    backfill_done = Column(Boolean, nullable=False, default=False, server_default="false")
    backfill_page = Column(Integer, nullable=False, default=1, server_default="1")
    backfill_last_first_id = Column(BigInteger, nullable=True)
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class SemanticClusterSnapshot(Base):
    __tablename__ = "semantic_cluster_snapshots"

    id = Column(Integer, primary_key=True, autoincrement=True)
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    source_type = Column(Text, nullable=False)
    period_days = Column(Integer, nullable=False, default=30)
    period_from = Column(DateTime(timezone=True), nullable=False)
    period_to = Column(DateTime(timezone=True), nullable=False)
    provider = Column(Text, nullable=False, default="gemini")
    ai_model = Column(Text, nullable=True)
    sample_count = Column(Integer, nullable=False, default=0)
    tree_json = Column(JSONB, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("ix_semantic_cluster_snapshots_lookup", "account_id", "source_type", "period_days", "created_at"),
    )


