from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AiChatMessage, AiChatSession


def make_session_title(first_message: str) -> str:
    """Derives a clean session title (<= 60 chars) from the first user prompt."""
    collapsed = " ".join((first_message or "").split())
    if not collapsed:
        return "New Chat"
    if len(collapsed) <= 60:
        return collapsed
    return collapsed[:59].rstrip() + "…"


def serialize_session(session: AiChatSession) -> Dict[str, Any]:
    return {
        "id": session.id,
        "accountId": session.account_id,
        "title": session.title,
        "createdAt": session.created_at.isoformat() if session.created_at else None,
        "updatedAt": session.updated_at.isoformat() if session.updated_at else None,
    }


def serialize_message(msg: AiChatMessage) -> Dict[str, Any]:
    return {
        "id": msg.id,
        "role": msg.role,
        "text": msg.text,
        "usedTools": msg.used_tools or [],
        "createdAt": msg.created_at.isoformat() if msg.created_at else None,
    }


async def list_sessions(
    db: AsyncSession,
    account_id: int,
    user_id: int,
    limit: int = 50,
) -> List[AiChatSession]:
    stmt = (
        select(AiChatSession)
        .where(
            AiChatSession.account_id == account_id,
            AiChatSession.user_id == user_id,
        )
        .order_by(AiChatSession.updated_at.desc(), AiChatSession.id.desc())
        .limit(limit)
    )
    return list((await db.execute(stmt)).scalars().all())


async def get_owned_session(
    db: AsyncSession,
    account_id: int,
    user_id: int,
    session_id: int,
) -> Optional[AiChatSession]:
    stmt = select(AiChatSession).where(
        AiChatSession.id == session_id,
        AiChatSession.account_id == account_id,
        AiChatSession.user_id == user_id,
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_session_messages(
    db: AsyncSession,
    session_id: int,
    limit: Optional[int] = None,
) -> List[AiChatMessage]:
    if limit is not None and limit > 0:
        stmt = (
            select(AiChatMessage)
            .where(AiChatMessage.session_id == session_id)
            .order_by(AiChatMessage.id.desc())
            .limit(limit)
        )
        rows = list((await db.execute(stmt)).scalars().all())
        rows.reverse()
        return rows

    stmt = (
        select(AiChatMessage)
        .where(AiChatMessage.session_id == session_id)
        .order_by(AiChatMessage.id.asc())
    )
    return list((await db.execute(stmt)).scalars().all())


async def save_chat_turn(
    db: AsyncSession,
    account_id: int,
    user_id: int,
    session_id: Optional[int],
    user_text: str,
    model_text: str,
    used_tools: Optional[List[str]] = None,
) -> Tuple[AiChatSession, AiChatMessage, AiChatMessage]:
    now_utc = datetime.now(timezone.utc)
    session: Optional[AiChatSession] = None

    if session_id is not None:
        session = await get_owned_session(db, account_id, user_id, session_id)

    if session is None:
        session = AiChatSession(
            account_id=account_id,
            user_id=user_id,
            title=make_session_title(user_text),
            created_at=now_utc,
            updated_at=now_utc,
        )
        db.add(session)
        await db.flush()
    else:
        session.updated_at = now_utc

    user_msg = AiChatMessage(
        session_id=session.id,
        role="user",
        text=user_text,
        used_tools=None,
        created_at=now_utc,
    )
    model_msg = AiChatMessage(
        session_id=session.id,
        role="model",
        text=model_text,
        used_tools=used_tools if used_tools else None,
        created_at=now_utc,
    )
    db.add(user_msg)
    db.add(model_msg)
    await db.commit()
    await db.refresh(session)
    await db.refresh(user_msg)
    await db.refresh(model_msg)
    return session, user_msg, model_msg


async def rename_session(
    db: AsyncSession,
    account_id: int,
    user_id: int,
    session_id: int,
    title: str,
) -> Optional[AiChatSession]:
    session = await get_owned_session(db, account_id, user_id, session_id)
    if not session:
        return None
    session.title = title.strip()
    session.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(session)
    return session


async def delete_session(
    db: AsyncSession,
    account_id: int,
    user_id: int,
    session_id: int,
) -> bool:
    session = await get_owned_session(db, account_id, user_id, session_id)
    if not session:
        return False
    await db.delete(session)
    await db.commit()
    return True
