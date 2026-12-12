"""Idempotent demo seed script creating a Uzbek-language (Latin) AmoCRM demo account and viewer user.

Seeds Pipelines, Stages (including terminal 142/143), AmoUsers, Tags, CustomFieldDefinitions,
Leads, LeadStageHistory, LeadStageSkips, LeadTasks, and basic QcCallEvaluation telephony metadata
with Analytics & Managers enabled and all other modules disabled.
"""

import argparse
import os
import random
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import delete, null, select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import (
    Account,
    AiChatSession,
    AmoUser,
    CustomFieldDefinition,
    DealAnomalyAudit,
    Lead,
    LeadStageHistory,
    LeadStageSkip,
    LeadTag,
    LeadTask,
    Notification,
    Pipeline,
    ProcessedCrmEvent,
    QcCallEvaluation,
    QcRule,
    QcSettings,
    RefreshToken,
    Stage,
    Tag,
    User,
)

# ---------------------------------------------------------------------------
# Uzbek (Latin script) Domain Catalog
# ---------------------------------------------------------------------------

PIPELINES_CATALOG: List[Dict[str, Any]] = [
    {
        "external_id": "1001",
        "name": "Asosiy voronka",
        "weight": 0.56,
        "stages": [
            ("100101", "Yangi murojaat", 10),
            ("100102", "Aloqa o'rnatildi", 20),
            ("100103", "Ehtiyojni aniqlash", 30),
            ("100104", "Tijorat taklifi yuborildi", 40),
            ("100105", "Muzokaralar", 50),
            ("100106", "Shartnoma va to'lov", 60),
        ],
    },
    {
        "external_id": "1002",
        "name": "Qayta sotuvlar",
        "weight": 0.26,
        "stages": [
            ("100201", "Qayta murojaat", 10),
            ("100202", "Taklif tayyorlash", 20),
            ("100203", "Kelishuv jarayoni", 30),
            ("100204", "Hisob-faktura yuborildi", 40),
        ],
    },
    {
        "external_id": "1003",
        "name": "Hamkorlik kanali",
        "weight": 0.18,
        "stages": [
            ("100301", "Hamkor arizasi", 10),
            ("100302", "Shartlar muhokamasi", 20),
            ("100303", "Sinov hamkorlik", 30),
            ("100304", "Shartnoma imzolash", 40),
        ],
    },
]

MANAGERS_CATALOG: List[Dict[str, Any]] = [
    {
        "external_id": "5001",
        "name": "Azizbek Karimov",
        "email": "azizbek.karimov@demo-crm.uz",
        "weight": 1.25,
        "win_prob": 0.52,
        "loss_prob": 0.24,
        "risk_bias": 0.12,
        "skip_bias": 0.06,
        "fill_rate": 0.94,
        "price_mult": 1.20,
        "call_weight": 1.20,
    },
    {
        "external_id": "5002",
        "name": "Dilnoza Rahimova",
        "email": "dilnoza.rahimova@demo-crm.uz",
        "weight": 1.20,
        "win_prob": 0.44,
        "loss_prob": 0.28,
        "risk_bias": 0.20,
        "skip_bias": 0.10,
        "fill_rate": 0.88,
        "price_mult": 1.10,
        "call_weight": 1.30,
    },
    {
        "external_id": "5003",
        "name": "Jasur Toshmatov",
        "email": "jasur.toshmatov@demo-crm.uz",
        "weight": 1.15,
        "win_prob": 0.35,
        "loss_prob": 0.32,
        "risk_bias": 0.34,
        "skip_bias": 0.16,
        "fill_rate": 0.78,
        "price_mult": 1.00,
        "call_weight": 1.05,
    },
    {
        "external_id": "5004",
        "name": "Madina Usmonova",
        "email": "madina.usmonova@demo-crm.uz",
        "weight": 1.05,
        "win_prob": 0.42,
        "loss_prob": 0.26,
        "risk_bias": 0.22,
        "skip_bias": 0.11,
        "fill_rate": 0.86,
        "price_mult": 1.05,
        "call_weight": 1.10,
    },
    {
        "external_id": "5005",
        "name": "Sardorbek Alimov",
        "email": "sardorbek.alimov@demo-crm.uz",
        "weight": 1.00,
        "win_prob": 0.27,
        "loss_prob": 0.38,
        "risk_bias": 0.62,
        "skip_bias": 0.30,
        "fill_rate": 0.62,
        "price_mult": 0.92,
        "call_weight": 0.85,
    },
    {
        "external_id": "5006",
        "name": "Zarina Qodirova",
        "email": "zarina.qodirova@demo-crm.uz",
        "weight": 0.95,
        "win_prob": 0.39,
        "loss_prob": 0.29,
        "risk_bias": 0.25,
        "skip_bias": 0.12,
        "fill_rate": 0.83,
        "price_mult": 1.02,
        "call_weight": 0.95,
    },
    {
        "external_id": "5007",
        "name": "Bobur Mirzayev",
        "email": "bobur.mirzayev@demo-crm.uz",
        "weight": 0.65,
        "win_prob": 0.25,
        "loss_prob": 0.35,
        "risk_bias": 0.45,
        "skip_bias": 0.20,
        "fill_rate": 0.72,
        "price_mult": 0.85,
        "call_weight": 0.75,
    },
]

TAGS_CATALOG: List[Tuple[str, str]] = [
    ("7001", "VIP mijoz"),
    ("7002", "Shoshilinch"),
    ("7003", "Chegirma 10%"),
    ("7004", "B2B"),
    ("7005", "Qayta murojaat"),
    ("7006", "Toshkent"),
    ("7007", "Viloyatlar"),
    ("7008", "Shartnoma tayyor"),
]

CUSTOM_FIELDS_CATALOG: List[Dict[str, Any]] = [
    {
        "external_id": "9001",
        "name": "Mijoz turi",
        "code": "CLIENT_TYPE",
        "field_type": "select",
        "sort_order": 1,
        "values": [
            ("Yuridik shaxs (B2B)", 0.45),
            ("Yakka tartibdagi tadbirkor", 0.28),
            ("Jismoniy shaxs (B2C)", 0.20),
            ("Davlat tashkiloti", 0.07),
        ],
    },
    {
        "external_id": "9002",
        "name": "Hudud",
        "code": "REGION",
        "field_type": "select",
        "sort_order": 2,
        "values": [
            ("Toshkent shahri", 0.42),
            ("Toshkent viloyati", 0.15),
            ("Samarqand", 0.14),
            ("Farg'ona vodiysi", 0.13),
            ("Buxoro va Navoiy", 0.09),
            ("Boshqa viloyatlar", 0.07),
        ],
    },
    {
        "external_id": "9003",
        "name": "Qiziqayotgan mahsulot",
        "code": "PRODUCT_INTEREST",
        "field_type": "multiselect",
        "sort_order": 3,
        "values": [
            ("CRM joriy etish", 0.32),
            ("IP-telefoniya", 0.22),
            ("Telegram-bot integratsiyasi", 0.18),
            ("Yillik litsenziya", 0.13),
            ("Texnik qo'llab-quvvatlash", 0.09),
            ("Xodimlarni o'qitish", 0.06),
        ],
    },
    {
        "external_id": "9004",
        "name": "Byudjet toifasi",
        "code": "BUDGET_TIER",
        "field_type": "select",
        "sort_order": 4,
        "values": [
            ("5 mln gacha", 0.18),
            ("5–15 mln so'm", 0.36),
            ("15–40 mln so'm", 0.30),
            ("40 mln dan yuqori", 0.16),
        ],
    },
]

SOURCES_CATALOG: List[Tuple[str, str, str, str, float]] = [
    ("Telegram Ads", "telegram", "cpc", "tg_b2b_uz", 0.28),
    ("Instagram", "instagram", "paid_social", "insta_lead_uz", 0.22),
    ("Google Ads", "google", "cpc", "search_crm_toshkent", 0.17),
    ("Sayt (ariza)", "website", "organic", "landing_uz", 0.14),
    ("Tavsiya", "referral", "partner", "mijoz_tavsiyasi", 0.10),
    ("Kiruvchi qo'ng'iroq", "telephony", "inbound", "call_center", 0.09),
]

LOSS_REASONS_CATALOG: List[Tuple[str, str, float]] = [
    ("8001", "Narx qimmatlik qildi", 0.28),
    ("8002", "Raqobatchini tanladi", 0.21),
    ("8003", "Aloqaga chiqib bo'lmadi", 0.18),
    ("8004", "Byudjet tasdiqlanmadi", 0.14),
    ("8005", "Muddat mos kelmadi", 0.11),
    ("8006", "Noto'g'ri raqam / sinov ariza", 0.08),
]

COMPANY_NAMES: List[str] = [
    "Baraka Savdo MChJ",
    "Navoiy Tekstil",
    "O'zbekiston Logistika",
    "Toshkent Med Servis",
    "Samarqand Agro Export",
    "Farg'ona Avto Markaz",
    "Buxoro Qurilish",
    "Andijon Elektroniks",
    "Qashqadaryo Energiya",
    "Xorazm Turizm",
    "Namangan Plast",
    "Chilonzor Mebel",
    "Yunusobod Ta'lim Markazi",
    "Sergeli Omborxona",
    "Mirzo Ulug'bek Klinikasi",
    "Registon Mehmonxonasi",
    "Vodiy Transport",
    "Alpomish Sport Klubi",
    "Sharq IT Akademiyasi",
    "Zamin Farmatsevtika",
    "Ipak Yo'li Qadoqlash",
    "Nurafshon Oshxonasi",
    "Kafolat Sug'urta",
    "Oltin Vodiy Savdo",
    "Milliy Market",
    "Global Import-Export",
    "Tashkent Dental Studio",
    "Bektemir Metall",
    "Uchkurgan Sut Mahsulotlari",
    "Termiz Quyosh Energiyasi",
]

DEAL_TOPICS: List[str] = [
    "CRM joriy etish",
    "IP-telefoniya ulash",
    "Yillik litsenziya",
    "Telegram-bot integratsiyasi",
    "Call-markaz avtomatizatsiyasi",
    "Sotuv bo'limi auditi",
    "Sayt va reklama integratsiyasi",
    "Tarifni kengaytirish",
    "Filiallar uchun yagona baza",
    "Hamkorlik paketi",
]

TASK_TEXTS_OPEN: List[str] = [
    "Mijozga qayta qo'ng'iroq qilish",
    "Tijorat taklifini yuborish",
    "Uchrashuv vaqtini kelishish",
    "Shartnoma shartlarini tasdiqlash",
    "Hisob-faktura yuborish va to'lovni kuzatish",
    "Demo taqdimot o'tkazish",
    "Rahbar bilan narxni kelishish",
]

TASK_TEXTS_DONE: List[str] = [
    "Birlamchi aloqa va ehtiyojni aniqlash",
    "Taqdimot materiallarini Telegram orqali yuborish",
    "Texnik talablarni kelishish",
    "Shartnoma loyihasini tayyorlash",
    "Qayta aloqa olish",
]

UZ_MOBILE_PREFIXES: List[str] = ["90", "91", "93", "94", "95", "97", "98", "99", "33", "88"]


def weighted_choice(rng: random.Random, items: List[Any], weights: List[float]) -> Any:
    """Deterministic weighted selection helper."""
    return rng.choices(items, weights=weights, k=1)[0]


def cleanup_existing_demo(
    session: Session,
    email: str,
    subdomain: str,
    base_domain: str,
) -> None:
    """Safely deletes an existing demo user and/or account in FK-safe dependency order."""
    existing_user = session.execute(select(User).where(User.email == email)).scalar_one_or_none()
    existing_acc = session.execute(
        select(Account).where(Account.subdomain == subdomain, Account.base_domain == base_domain)
    ).scalar_one_or_none()

    acc_ids_to_clean: List[int] = []
    if existing_acc is not None:
        acc_ids_to_clean.append(existing_acc.id)
    if existing_user is not None and existing_user.account_id is not None:
        if existing_user.account_id not in acc_ids_to_clean:
            acc_ids_to_clean.append(existing_user.account_id)

    # Delete user(s) linked to these accounts or matching email
    user_ids: List[int] = []
    if existing_user is not None:
        user_ids.append(existing_user.id)
    if acc_ids_to_clean:
        linked_users = session.execute(
            select(User.id).where(User.account_id.in_(acc_ids_to_clean))
        ).scalars().all()
        for uid in linked_users:
            if uid not in user_ids:
                user_ids.append(uid)

    if user_ids:
        session.execute(delete(AiChatSession).where(AiChatSession.user_id.in_(user_ids)))
        session.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(user_ids)))
        session.execute(delete(User).where(User.id.in_(user_ids)))

    for acc_id in acc_ids_to_clean:
        lead_ids_subq = select(Lead.id).where(Lead.account_id == acc_id)
        pipe_ids_subq = select(Pipeline.id).where(Pipeline.account_id == acc_id)

        session.execute(delete(AiChatSession).where(AiChatSession.account_id == acc_id))
        session.execute(delete(DealAnomalyAudit).where(DealAnomalyAudit.account_id == acc_id))
        session.execute(delete(QcCallEvaluation).where(QcCallEvaluation.account_id == acc_id))
        session.execute(delete(QcRule).where(QcRule.account_id == acc_id))
        session.execute(delete(QcSettings).where(QcSettings.account_id == acc_id))
        session.execute(delete(LeadTask).where(LeadTask.account_id == acc_id))
        session.execute(delete(LeadStageSkip).where(LeadStageSkip.account_id == acc_id))
        session.execute(delete(LeadStageHistory).where(LeadStageHistory.lead_id.in_(lead_ids_subq)))
        session.execute(delete(LeadTag).where(LeadTag.lead_id.in_(lead_ids_subq)))
        session.execute(delete(Lead).where(Lead.account_id == acc_id))
        session.execute(delete(Stage).where(Stage.pipeline_id.in_(pipe_ids_subq)))
        session.execute(delete(Pipeline).where(Pipeline.account_id == acc_id))
        session.execute(delete(Tag).where(Tag.account_id == acc_id))
        session.execute(delete(CustomFieldDefinition).where(CustomFieldDefinition.account_id == acc_id))
        session.execute(delete(AmoUser).where(AmoUser.account_id == acc_id))
        session.execute(delete(Notification).where(Notification.account_id == acc_id))
        session.execute(delete(ProcessedCrmEvent).where(ProcessedCrmEvent.account_id == acc_id))
        session.execute(delete(Account).where(Account.id == acc_id))

    session.flush()


def pick_created_at(rng: random.Random, now: datetime, idx: int, total_leads: int) -> datetime:
    """Generates lead creation timestamps across ~180 days with higher recent density."""
    if idx < 18:
        # Today & yesterday so 'today' and 'yesterday' presets have rich data
        if idx < 9:
            hours_ago = rng.uniform(0.3, min(10.0, max(1.0, now.hour + 0.5)))
            dt = now - timedelta(hours=hours_ago)
        else:
            dt = now - timedelta(days=1, hours=rng.uniform(0.5, 16.0))
    elif idx < 70:
        # 2..6 days ago ('7days' preset)
        dt = now - timedelta(days=rng.uniform(2.0, 6.8))
    elif idx < 180:
        # 7..29 days ago ('30days' and 'thismonth' presets)
        dt = now - timedelta(days=rng.uniform(7.0, 29.5))
    else:
        # 30..178 days ago (6-month timeseries & cohorts)
        dt = now - timedelta(days=rng.uniform(30.0, 178.0))

    if dt >= now - timedelta(minutes=15):
        dt = now - timedelta(minutes=rng.randint(20, 90))
    return dt


def build_custom_fields_payload(
    rng: random.Random,
    cf_defs: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Builds JSONB custom_fields payload matching analytics/bi.py lateral extraction."""
    payload: List[Dict[str, Any]] = []
    for cf in cf_defs:
        if rng.random() < 0.12:
            continue
        vals = [v[0] for v in cf["values"]]
        wts = [v[1] for v in cf["values"]]
        if cf["field_type"] == "multiselect":
            k = 1 if rng.random() < 0.65 else 2
            chosen: List[str] = []
            for _ in range(k * 3):
                cand = weighted_choice(rng, vals, wts)
                if cand not in chosen:
                    chosen.append(cand)
                if len(chosen) >= k:
                    break
        else:
            chosen = [weighted_choice(rng, vals, wts)]

        payload.append(
            {
                "id": cf["external_id"],
                "name": cf["name"],
                "type": cf["field_type"],
                "values": chosen,
            }
        )
    return payload


def generate_uz_phone(rng: random.Random) -> str:
    prefix = rng.choice(UZ_MOBILE_PREFIXES)
    return f"+998{prefix}{rng.randint(1000000, 9999999)}"


def seed_demo_data(args: argparse.Namespace) -> None:
    rng = random.Random(args.seed)
    now = datetime.now(timezone.utc)

    email = args.email.strip().lower()
    subdomain = args.subdomain.strip().lower()
    base_domain = args.base_domain.strip().lower()

    session: Session = SessionLocal()
    try:
        existing_acc = session.execute(
            select(Account).where(Account.subdomain == subdomain, Account.base_domain == base_domain)
        ).scalar_one_or_none()
        existing_user = session.execute(select(User).where(User.email == email)).scalar_one_or_none()

        if (existing_acc is not None or existing_user is not None) and not args.reset:
            print(
                f"Demo account ({subdomain}.{base_domain}) or user ({email}) already exists. "
                "Re-run with --reset to recreate cleanly."
            )
            return

        if args.reset and (existing_acc is not None or existing_user is not None):
            print(f"Resetting existing demo data for {subdomain}.{base_domain} / {email}...")
            cleanup_existing_demo(session, email, subdomain, base_domain)
            session.commit()

        # 1. Account (Analytics & Managers enabled via base access; AI/QC/Anomaly/Chat/Pred/Nodes disabled)
        account = Account(
            subdomain=subdomain,
            base_domain=base_domain,
            external_account_id="990001",
            status="connected",
            sync_status="stopped",
            backfill_status="done",
            last_synced_at=now,
            timezone="Asia/Tashkent",
            encrypted_token=None,
            ai_encrypted_token=None,
            ai_enabled=False,
            anomaly_settings={"is_enabled": False, "visibility_level": 1},
            chat_settings={"is_enabled": False, "visibility_level": 1},
            predictions_settings={"is_enabled": False, "visibility_level": 1},
            crm_nodes_settings={"is_enabled": False, "visibility_level": 1},
        )
        session.add(account)
        session.flush()

        # 2. QcSettings (explicitly disabled)
        qc_settings = QcSettings(
            account_id=account.id,
            is_enabled=False,
            visibility_level=1,
        )
        session.add(qc_settings)

        # 3. Demo Viewer User
        user = User(
            email=email,
            password_hash=hash_password(args.password),
            role="viewer",
            account_id=account.id,
        )
        session.add(user)

        # 4. Pipelines & Stages (including mandatory terminal stages 142 and 143)
        pipelines_info: List[Dict[str, Any]] = []
        for p_cfg in PIPELINES_CATALOG:
            pipe = Pipeline(
                account_id=account.id,
                external_id=p_cfg["external_id"],
                name=p_cfg["name"],
                is_archived=False,
            )
            session.add(pipe)
            session.flush()

            active_stages: List[Stage] = []
            for s_ext, s_name, s_order in p_cfg["stages"]:
                st = Stage(
                    pipeline_id=pipe.id,
                    external_id=s_ext,
                    name=s_name,
                    sort_order=s_order,
                    is_archived=False,
                )
                session.add(st)
                active_stages.append(st)

            won_stage = Stage(
                pipeline_id=pipe.id,
                external_id="142",
                name="Muvaffaqiyatli yakunlandi",
                sort_order=10000,
                is_archived=False,
            )
            lost_stage = Stage(
                pipeline_id=pipe.id,
                external_id="143",
                name="Yopildi va amalga oshmadi",
                sort_order=10001,
                is_archived=False,
            )
            session.add_all([won_stage, lost_stage])
            session.flush()

            pipelines_info.append(
                {
                    "pipeline": pipe,
                    "weight": p_cfg["weight"],
                    "active_stages": active_stages,
                    "won_stage": won_stage,
                    "lost_stage": lost_stage,
                }
            )

        # 5. AmoUsers (7 Uzbek managers)
        managers_info: List[Dict[str, Any]] = []
        for m_cfg in MANAGERS_CATALOG:
            mgr = AmoUser(
                account_id=account.id,
                external_id=m_cfg["external_id"],
                name=m_cfg["name"],
                email=m_cfg["email"],
                is_archived=False,
            )
            session.add(mgr)
            session.flush()
            managers_info.append({"user": mgr, "cfg": m_cfg})

        # 6. Tags (8 Uzbek tags)
        tags_objs: List[Tag] = []
        for t_ext, t_name in TAGS_CATALOG:
            tg = Tag(
                account_id=account.id,
                external_id=t_ext,
                name=t_name,
                is_archived=False,
            )
            session.add(tg)
            tags_objs.append(tg)
        session.flush()

        # 7. CustomFieldDefinitions (4 Uzbek fields)
        for cf_cfg in CUSTOM_FIELDS_CATALOG:
            cfd = CustomFieldDefinition(
                account_id=account.id,
                external_id=cf_cfg["external_id"],
                name=cf_cfg["name"],
                code=cf_cfg["code"],
                field_type=cf_cfg["field_type"],
                sort_order=cf_cfg["sort_order"],
                enums=[{"id": i + 1, "value": v[0]} for i, v in enumerate(cf_cfg["values"])],
                is_archived=False,
            )
            session.add(cfd)
        session.flush()

        # 8. Contacts pool (~215 unique contacts across 300 leads => ~28% repeat contacts for LTV)
        total_leads = 300
        contact_pool = [f"880{100 + i}" for i in range(215)]
        lead_contacts: List[str] = []
        for i in range(total_leads):
            if i < len(contact_pool):
                lead_contacts.append(contact_pool[i])
            else:
                lead_contacts.append(rng.choice(contact_pool[:85]))
        rng.shuffle(lead_contacts)

        # 9. Generate 300 Leads + Stage History + Skips + Tags + Tasks
        pipe_weights = [p["weight"] for p in pipelines_info]
        mgr_weights = [m["cfg"]["weight"] for m in managers_info]
        src_weights = [s[4] for s in SOURCES_CATALOG]
        loss_weights = [lr[2] for lr in LOSS_REASONS_CATALOG]

        leads_records: List[Tuple[Lead, Dict[str, Any], Dict[str, Any]]] = []
        task_counter = 1
        skip_counter = 1
        event_counter = 1

        for idx in range(total_leads):
            p_info = weighted_choice(rng, pipelines_info, pipe_weights)
            m_info = weighted_choice(rng, managers_info, mgr_weights)
            m_cfg = m_info["cfg"]
            mgr = m_info["user"]
            pipe = p_info["pipeline"]
            active_stages: List[Stage] = p_info["active_stages"]

            created_at = pick_created_at(rng, now, idx, total_leads)
            age_days = max(0.05, (now - created_at).total_seconds() / 86400.0)

            # Recent leads have higher chance of still being open; older leads mostly closed
            win_p = m_cfg["win_prob"]
            loss_p = m_cfg["loss_prob"]
            if age_days < 2.0:
                open_p = 0.65
                scale = (1.0 - open_p) / (win_p + loss_p)
                win_p *= scale
                loss_p *= scale
            elif age_days < 10.0:
                open_p = 0.45
                scale = (1.0 - open_p) / (win_p + loss_p)
                win_p *= scale
                loss_p *= scale
            elif age_days > 45.0:
                open_p = 0.14
                scale = (1.0 - open_p) / (win_p + loss_p)
                win_p *= scale
                loss_p *= scale

            roll = rng.random()
            if roll < win_p:
                status = "won"
            elif roll < win_p + loss_p:
                status = "lost"
            else:
                status = "open"

            # Realistic UZS prices (rounded to 100k UZS)
            base_price = rng.choice(
                [3500000, 5000000, 7500000, 9000000, 12000000, 15000000, 18500000, 24000000, 32000000, 45000000, 62000000]
            )
            price_val = int(round((base_price * m_cfg["price_mult"] * rng.uniform(0.85, 1.25)) / 100000.0)) * 100000
            price = Decimal(f"{price_val}.00")

            src_name, utm_src, utm_med, utm_camp, _ = weighted_choice(rng, SOURCES_CATALOG, src_weights)
            company = COMPANY_NAMES[idx % len(COMPANY_NAMES)]
            topic = rng.choice(DEAL_TOPICS)
            lead_name = f"{company} — {topic}"

            # Custom fields (~80% overall, modulated by manager fill_rate)
            cf_payload = (
                build_custom_fields_payload(rng, CUSTOM_FIELDS_CATALOG)
                if rng.random() < m_cfg["fill_rate"]
                else None
            )
            if cf_payload == []:
                cf_payload = None

            loss_id = None
            loss_name = None
            closed_at: Optional[datetime] = None
            closest_task_at: Optional[datetime] = None
            updated_at = created_at
            risk_category = "healthy"

            if status in ("won", "lost"):
                # Cycle duration across cohorts (<1d, 2-3d, 4-7d, 8-14d, 15-30d, >30d)
                max_span_sec = max(3600.0, (now - created_at).total_seconds() - 600.0)
                cohort_roll = rng.random()
                if cohort_roll < 0.14:
                    desired_days = rng.uniform(0.2, 0.95)
                elif cohort_roll < 0.34:
                    desired_days = rng.uniform(1.2, 3.0)
                elif cohort_roll < 0.60:
                    desired_days = rng.uniform(3.2, 7.0)
                elif cohort_roll < 0.80:
                    desired_days = rng.uniform(7.5, 14.0)
                elif cohort_roll < 0.93:
                    desired_days = rng.uniform(15.0, 29.0)
                else:
                    desired_days = rng.uniform(31.0, 65.0)

                cycle_sec = min(max_span_sec, desired_days * 86400.0)
                if cycle_sec < 1800:
                    cycle_sec = min(max_span_sec, 1800.0)
                closed_at = created_at + timedelta(seconds=cycle_sec)
                if closed_at > now:
                    closed_at = now - timedelta(minutes=rng.randint(5, 30))
                updated_at = closed_at
                current_stage = p_info["won_stage"] if status == "won" else p_info["lost_stage"]

                if status == "lost":
                    loss_id, loss_name, _ = weighted_choice(rng, LOSS_REASONS_CATALOG, loss_weights)
            else:
                # Open deal: pick active stage and risk state
                open_stage_idx = rng.randint(0, len(active_stages) - 1)
                current_stage = active_stages[open_stage_idx]

                risk_roll = rng.random()
                if risk_roll < m_cfg["risk_bias"] * 0.40:
                    risk_category = "no_task"
                    closest_task_at = None
                    updated_at = min(now - timedelta(minutes=20), created_at + timedelta(days=rng.uniform(0.2, 5.0)))
                elif risk_roll < m_cfg["risk_bias"] * 0.80:
                    risk_category = "overdue_task"
                    overdue_days = rng.uniform(0.3, min(10.0, max(0.6, age_days * 0.6)))
                    closest_task_at = now - timedelta(days=overdue_days)
                    updated_at = min(now - timedelta(hours=2), max(created_at, closest_task_at - timedelta(hours=12)))
                elif age_days >= 16.0 and risk_roll < m_cfg["risk_bias"] + 0.12:
                    # Stale deal: updated_at > 14 days ago AND closest_task_at in the future so stale_deal triggers distinctly
                    risk_category = "stale_deal"
                    updated_at = now - timedelta(days=rng.uniform(15.0, min(45.0, age_days - 0.5)))
                    if updated_at < created_at:
                        updated_at = created_at
                    closest_task_at = now + timedelta(days=rng.uniform(1.0, 5.0))
                else:
                    risk_category = "healthy"
                    closest_task_at = now + timedelta(days=rng.uniform(0.3, 6.0))
                    updated_at = min(now - timedelta(minutes=15), now - timedelta(days=rng.uniform(0.1, min(6.0, age_days))))
                    if updated_at < created_at:
                        updated_at = created_at

            lead = Lead(
                account_id=account.id,
                external_id=str(300001 + idx),
                name=lead_name,
                pipeline_id=pipe.id,
                current_stage_id=current_stage.id,
                responsible_user_id=mgr.id,
                status=status,
                price=price,
                loss_reason_id=loss_id,
                loss_reason_name=loss_name,
                main_contact_id=lead_contacts[idx],
                closest_task_at=closest_task_at,
                custom_fields=cf_payload if cf_payload is not None else null(),
                utm_source=utm_src,
                utm_medium=utm_med,
                utm_campaign=utm_camp,
                source_external_id=f"src_{utm_src}",
                source_name=src_name,
                crm_created_at=created_at,
                crm_closed_at=closed_at,
                updated_at=updated_at,
                last_seen_at=now,
            )
            session.add(lead)
            session.flush()
            leads_records.append((lead, p_info, m_cfg))

            # Tags attachment (~68% of leads get 1..3 tags)
            if rng.random() < 0.68:
                num_tags = rng.choices([1, 2, 3], weights=[0.55, 0.33, 0.12], k=1)[0]
                chosen_tags = rng.sample(tags_objs, k=num_tags)
                for tg in chosen_tags:
                    session.add(LeadTag(lead_id=lead.id, tag_id=tg.id))

            # Stage History & Skips
            if status == "won":
                # Passed through all active stages (with possible skip) then terminal 142
                stage_indices = list(range(len(active_stages)))
            elif status == "lost":
                # Dropped off at some active stage (weighted toward middle/proposal stages)
                max_drop_idx = max(1, len(active_stages) - 1)
                drop_idx = rng.randint(0, max_drop_idx)
                stage_indices = list(range(drop_idx + 1))
            else:
                cur_idx = active_stages.index(current_stage)
                stage_indices = list(range(cur_idx + 1))

            # Optionally skip an intermediate stage (~15% base, modulated by manager skip_bias)
            skipped_pairs: List[Tuple[int, int, int]] = []  # (from_idx, to_idx, skipped_idx)
            if len(stage_indices) >= 3 and rng.random() < m_cfg["skip_bias"]:
                skip_pos = rng.randint(1, len(stage_indices) - 2)
                skipped_idx = stage_indices[skip_pos]
                from_idx = stage_indices[skip_pos - 1]
                to_idx = stage_indices[skip_pos + 1]
                stage_indices.pop(skip_pos)
                skipped_pairs.append((from_idx, to_idx, skipped_idx))

            end_timeline = closed_at if status in ("won", "lost") and closed_at else updated_at
            total_span_sec = max(600.0, (end_timeline - created_at).total_seconds())
            n_hist = len(stage_indices)

            # Allocate durations across visited active stages
            raw_weights = [rng.uniform(0.5, 2.2) for _ in range(n_hist)]
            w_sum = sum(raw_weights)
            cursor_dt = created_at

            stage_enter_times: Dict[int, datetime] = {}
            for pos, st_idx in enumerate(stage_indices):
                st_obj = active_stages[st_idx]
                stage_enter_times[st_idx] = cursor_dt
                is_last_open = (status == "open" and pos == n_hist - 1)
                if is_last_open:
                    session.add(
                        LeadStageHistory(
                            lead_id=lead.id,
                            stage_id=st_obj.id,
                            entered_at=cursor_dt,
                            exited_at=None,
                            duration_seconds=None,
                            source_event_id=f"ev_{event_counter}",
                        )
                    )
                    event_counter += 1
                else:
                    if pos == n_hist - 1:
                        exited_dt = end_timeline
                    else:
                        step_sec = max(300.0, total_span_sec * (raw_weights[pos] / w_sum))
                        exited_dt = min(end_timeline - timedelta(seconds=60 * (n_hist - 1 - pos)), cursor_dt + timedelta(seconds=step_sec))
                        if exited_dt <= cursor_dt:
                            exited_dt = cursor_dt + timedelta(seconds=120)
                    dur_sec = max(60, int((exited_dt - cursor_dt).total_seconds()))
                    session.add(
                        LeadStageHistory(
                            lead_id=lead.id,
                            stage_id=st_obj.id,
                            entered_at=cursor_dt,
                            exited_at=exited_dt,
                            duration_seconds=dur_sec,
                            source_event_id=f"ev_{event_counter}",
                        )
                    )
                    event_counter += 1
                    cursor_dt = exited_dt

            # Record terminal stage entry for won/lost leads
            if status in ("won", "lost") and closed_at is not None:
                session.add(
                    LeadStageHistory(
                        lead_id=lead.id,
                        stage_id=current_stage.id,
                        entered_at=closed_at,
                        exited_at=None,
                        duration_seconds=None,
                        source_event_id=f"ev_{event_counter}",
                    )
                )
                event_counter += 1

            # Record skips in lead_stage_skips
            for from_idx, to_idx, skipped_idx in skipped_pairs:
                trans_at = stage_enter_times.get(to_idx, created_at + timedelta(hours=2))
                session.add(
                    LeadStageSkip(
                        account_id=account.id,
                        lead_id=lead.id,
                        pipeline_id=pipe.id,
                        source_event_id=f"skip_ev_{skip_counter}",
                        transition_at=trans_at,
                        from_stage_id=active_stages[from_idx].id,
                        to_stage_id=active_stages[to_idx].id,
                        skipped_stage_id=active_stages[skipped_idx].id,
                        direction="forward",
                    )
                )
                skip_counter += 1

            # Tasks for this lead (~1.5 tasks per lead => ~450 total)
            # 1) Historical completed task(s)
            num_done = 1 if rng.random() < 0.78 else 2
            if status == "open" and risk_category == "no_task" and rng.random() < 0.45:
                num_done = 0
            for t_i in range(num_done):
                t_created = created_at + timedelta(hours=rng.uniform(0.5, 4.0) + t_i * 12)
                if t_created > end_timeline:
                    t_created = created_at + timedelta(minutes=15)
                t_till = t_created + timedelta(hours=rng.uniform(4.0, 36.0))
                t_closed = min(now - timedelta(minutes=10), t_created + timedelta(hours=rng.uniform(1.0, 24.0)))
                session.add(
                    LeadTask(
                        account_id=account.id,
                        external_task_id=f"tsk_{task_counter}",
                        lead_id=lead.id,
                        lead_external_id=lead.external_id,
                        responsible_user_id=mgr.id,
                        task_type_id=rng.choice([1, 2]),
                        text=rng.choice(TASK_TEXTS_DONE),
                        is_completed=True,
                        task_created_at=t_created,
                        complete_till=t_till,
                        task_closed_at=t_closed,
                    )
                )
                task_counter += 1

            # 2) Active or overdue task matching closest_task_at on open leads
            if status == "open" and closest_task_at is not None:
                t_created = min(closest_task_at - timedelta(hours=2), now - timedelta(hours=3))
                if t_created < created_at:
                    t_created = created_at
                session.add(
                    LeadTask(
                        account_id=account.id,
                        external_task_id=f"tsk_{task_counter}",
                        lead_id=lead.id,
                        lead_external_id=lead.external_id,
                        responsible_user_id=mgr.id,
                        task_type_id=rng.choice([1, 2]),
                        text=rng.choice(TASK_TEXTS_OPEN),
                        is_completed=False,
                        task_created_at=t_created,
                        complete_till=closest_task_at,
                        task_closed_at=None,
                    )
                )
                task_counter += 1

        session.flush()

        # 10. Basic Telephony Metadata (~400 QcCallEvaluation rows, QC disabled)
        lead_weights = [rec[2]["call_weight"] for rec in leads_records]
        total_calls = 400
        for c_idx in range(total_calls):
            lead, p_info, m_cfg = weighted_choice(rng, leads_records, lead_weights)
            c_end = lead.crm_closed_at if lead.crm_closed_at else now - timedelta(minutes=10)
            if c_end <= lead.crm_created_at:
                c_end = lead.crm_created_at + timedelta(minutes=20)
            span_sec = max(600.0, (c_end - lead.crm_created_at).total_seconds())
            call_dt = lead.crm_created_at + timedelta(seconds=rng.uniform(60.0, span_sec))
            if call_dt > now:
                call_dt = now - timedelta(minutes=rng.randint(5, 60))

            direction = "out" if rng.random() < 0.65 else "in"
            is_missed = rng.random() < 0.18
            if is_missed:
                duration_sec = 0
                c_status = "skipped_not_answered"
                amo_call_status = 6
            else:
                duration_sec = rng.randint(25, 420)
                c_status = "skipped_qc_disabled"
                amo_call_status = 4

            session.add(
                QcCallEvaluation(
                    account_id=account.id,
                    external_call_id=f"call_demo_{c_idx + 1}",
                    lead_id=lead.id,
                    pipeline_id=lead.pipeline_id,
                    amo_user_id=lead.responsible_user_id,
                    contact_id=lead.main_contact_id,
                    phone=generate_uz_phone(rng),
                    call_direction=direction,
                    call_date=call_dt,
                    duration_seconds=duration_sec,
                    recording_url=None,
                    call_status=amo_call_status,
                    status=c_status,
                    skip_reason=None,
                    overall_score=None,
                    rules_breakdown=None,
                    errors_list=None,
                    bottleneck=None,
                    transcript=None,
                    summary=None,
                    recommendation=None,
                    anomaly_points=0,
                )
            )

        session.commit()

        print(
            f"Successfully seeded demo account '{subdomain}.{base_domain}' (id={account.id}) "
            f"and viewer user '{email}' (id={user.id})."
        )
        print(
            f"Seeded: {len(pipelines_info)} pipelines, {len(managers_info)} managers, "
            f"{len(tags_objs)} tags, {len(CUSTOM_FIELDS_CATALOG)} custom fields, "
            f"{total_leads} leads, {task_counter - 1} tasks, {total_calls} calls."
        )
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Seed Uzbek-language AmoCRM demo account & viewer user.")
    parser.add_argument("--email", default="demo@crm-analytics.local", help="Demo viewer user email")
    parser.add_argument("--password", default="demo12345", help="Demo viewer user password")
    parser.add_argument("--subdomain", default="demo", help="Demo AmoCRM subdomain")
    parser.add_argument("--base-domain", default="amocrm.ru", help="Demo AmoCRM base domain")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Delete existing matching demo account/user and recreate from scratch",
    )
    parser.add_argument("--seed", type=int, default=42, help="Random seed for deterministic generation")
    return parser.parse_args()


if __name__ == "__main__":
    seed_demo_data(parse_args())
