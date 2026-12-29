"""RAG AI Assistant conversation and session management endpoints."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.models.entities import ChatMessage, ChatSession, CollectionDocument
from app.rag.pipeline import run_rag_query
from app.schemas.schemas import (
    ChatMessageOut,
    ChatRequest,
    ChatResponse,
    ChatSessionDetailOut,
    ChatSessionOut,
    SourceCitation,
)
from app.services.ingestion import log_activity

router = APIRouter(prefix="/api/assistant", tags=["AI Assistant"])


class SessionRenameRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)


def _serialize_message(msg: ChatMessage) -> ChatMessageOut:
    sources_raw = msg.source_metadata or []
    sources = [SourceCitation(**s) for s in sources_raw if isinstance(s, dict)]
    return ChatMessageOut(
        id=msg.id,
        session_id=msg.session_id,
        role=msg.role,  # type: ignore[arg-type]
        message=msg.message,
        timestamp=msg.timestamp,
        sources=sources,
        rag_metadata=msg.rag_metadata,
    )


@router.post("/chat", response_model=ChatResponse)
def chat_with_vault(payload: ChatRequest, db: Session = Depends(get_db)) -> ChatResponse:
    """Ask a natural-language question answered via RAG over indexed documents."""
    session: ChatSession | None = None
    if payload.session_id is not None:
        session = db.query(ChatSession).filter(ChatSession.id == payload.session_id).first()
        if not session:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found.")
    else:
        title = payload.message.strip().splitlines()[0][:64]
        if len(payload.message.strip()) > 64:
            title += "..."
        session = ChatSession(title=title or "New Conversation")
        db.add(session)
        db.commit()
        db.refresh(session)

    # Fetch recent messages for multi-turn context BEFORE inserting new turn
    prior_msgs = (
        db.query(ChatMessage)
        .filter(ChatMessage.session_id == session.id)
        .order_by(ChatMessage.id.asc())
        .all()
    )
    history = [{"role": m.role, "content": m.message} for m in prior_msgs]

    allowed_doc_ids: list[int] | None = None
    if payload.collection_id is not None:
        links = (
            db.query(CollectionDocument.document_id)
            .filter(CollectionDocument.collection_id == payload.collection_id)
            .all()
        )
        allowed_doc_ids = [row[0] for row in links]

    user_msg = ChatMessage(
        session_id=session.id,
        role="user",
        message=payload.message.strip(),
    )
    db.add(user_msg)
    db.commit()
    db.refresh(user_msg)

    rag_result = run_rag_query(
        query=payload.message.strip(),
        history=history,
        top_k=payload.top_k,
        category=payload.category,
        document_ids=allowed_doc_ids,
    )

    assistant_msg = ChatMessage(
        session_id=session.id,
        role="assistant",
        message=rag_result.answer,
        source_metadata=rag_result.sources,
        rag_metadata=rag_result.rag_metadata,
    )
    db.add(assistant_msg)
    session.updated_at = datetime.now(timezone.utc)
    log_activity(
        db,
        action="chat",
        description=f"RAG query: '{payload.message.strip()[:80]}' ({len(rag_result.sources)} sources)",
    )
    db.commit()
    db.refresh(assistant_msg)

    return ChatResponse(
        session_id=session.id,
        session_title=session.title,
        user_message=_serialize_message(user_msg),
        assistant_message=_serialize_message(assistant_msg),
    )


@router.get("/sessions", response_model=list[ChatSessionOut])
def list_sessions(db: Session = Depends(get_db)) -> list[ChatSessionOut]:
    """List saved AI Assistant conversation sessions."""
    rows = (
        db.query(ChatSession, func.count(ChatMessage.id))
        .outerjoin(ChatMessage, ChatSession.id == ChatMessage.session_id)
        .group_by(ChatSession.id)
        .order_by(desc(ChatSession.updated_at))
        .all()
    )
    return [
        ChatSessionOut(
            id=sess.id,
            title=sess.title,
            created_at=sess.created_at,
            updated_at=sess.updated_at,
            message_count=int(count),
        )
        for sess, count in rows
    ]


@router.get("/sessions/{session_id}", response_model=ChatSessionDetailOut)
def get_session(session_id: int, db: Session = Depends(get_db)) -> ChatSessionDetailOut:
    """Retrieve a conversation session and its full message history."""
    session = db.query(ChatSession).filter(ChatSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found.")

    messages = (
        db.query(ChatMessage)
        .filter(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.id.asc())
        .all()
    )
    return ChatSessionDetailOut(
        id=session.id,
        title=session.title,
        created_at=session.created_at,
        updated_at=session.updated_at,
        message_count=len(messages),
        messages=[_serialize_message(m) for m in messages],
    )


@router.patch("/sessions/{session_id}", response_model=ChatSessionOut)
def rename_session(
    session_id: int,
    payload: SessionRenameRequest,
    db: Session = Depends(get_db),
) -> ChatSessionOut:
    """Rename a chat session."""
    session = db.query(ChatSession).filter(ChatSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found.")
    session.title = payload.title.strip()
    db.commit()
    count = db.query(func.count(ChatMessage.id)).filter(ChatMessage.session_id == session_id).scalar() or 0
    return ChatSessionOut(
        id=session.id,
        title=session.title,
        created_at=session.created_at,
        updated_at=session.updated_at,
        message_count=int(count),
    )


@router.delete("/sessions/{session_id}")
def delete_session(session_id: int, db: Session = Depends(get_db)) -> dict[str, object]:
    """Delete a conversation session and all its messages."""
    session = db.query(ChatSession).filter(ChatSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found.")
    db.delete(session)
    db.commit()
    return {"deleted": True, "session_id": session_id}
