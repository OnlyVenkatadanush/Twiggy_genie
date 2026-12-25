"""Genie chat endpoints (sync JSON + streaming SSE with visible tool trace) and contextual suggestions."""

import asyncio
import json
import anyio
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload
from sse_starlette.sse import EventSourceResponse

from app.db import get_db
from app.models import ChatSession, User
from app.schemas import ChatRequest, ChatResponse
from app.security import get_current_user
from app.services.agent import get_contextual_suggestions, handle_chat_turn

router = APIRouter(prefix="/api", tags=["chat"])


@router.post("/chat", response_model=ChatResponse)
def chat_sync(
    body: ChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChatResponse:
    return handle_chat_turn(db, user, body.message, session_id=body.session_id)


@router.post("/chat/stream")
async def chat_stream(
    body: ChatRequest,
    user: User = Depends(get_current_user),
):
    """Stream tool calls, progressive response rendering, cart updates, and order preview via SSE."""
    from app.db import SessionLocal

    user_id = user.id

    def _run_in_thread() -> ChatResponse:
        with SessionLocal() as thread_db:
            thread_user = thread_db.get(User, user_id)
            if thread_user is None:
                raise HTTPException(status_code=401, detail="User not found")
            return handle_chat_turn(thread_db, thread_user, body.message, session_id=body.session_id)

    response = await anyio.to_thread.run_sync(_run_in_thread)

    async def event_gen():
        yield {
            "event": "session",
            "data": json.dumps({"session_id": response.session_id}),
        }
        for step in response.tool_trace:
            yield {
                "event": "tool_call",
                "data": json.dumps(step.model_dump(mode="json")),
            }
            await asyncio.sleep(0.03)

        # Stream reply in readable chunks for smooth typing UI
        words = response.reply.split(" ")
        chunk_size = 4
        for idx in range(0, len(words), chunk_size):
            part = " ".join(words[idx : idx + chunk_size])
            if idx + chunk_size < len(words):
                part += " "
            yield {"event": "token", "data": json.dumps({"delta": part})}
            await asyncio.sleep(0.02)

        if response.cart is not None:
            yield {"event": "cart_update", "data": json.dumps(response.cart.model_dump(mode="json"))}
        if response.preview is not None:
            yield {"event": "preview", "data": json.dumps(response.preview.model_dump(mode="json"))}
        if response.active_order is not None:
            yield {"event": "active_order", "data": json.dumps(response.active_order.model_dump(mode="json"))}

        yield {
            "event": "done",
            "data": json.dumps(response.model_dump(mode="json")),
        }

    return EventSourceResponse(event_gen())


@router.get("/chat/sessions")
def list_chat_sessions(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    sessions = db.scalars(
        select(ChatSession).where(ChatSession.user_id == user.id).order_by(ChatSession.updated_at.desc()).limit(15)
    ).all()
    return [
        {
            "id": s.id,
            "title": s.title,
            "pending_confirmation_id": s.pending_confirmation_id,
            "updated_at": s.updated_at.isoformat(),
        }
        for s in sessions
    ]


@router.get("/chat/sessions/{session_id}")
def get_chat_session(
    session_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    session = db.scalar(
        select(ChatSession)
        .options(joinedload(ChatSession.messages))
        .where(ChatSession.id == session_id, ChatSession.user_id == user.id)
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Chat session not found")
    return {
        "id": session.id,
        "title": session.title,
        "pending_confirmation_id": session.pending_confirmation_id,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "tool_trace": m.tool_trace,
                "created_at": m.created_at.isoformat(),
            }
            for m in session.messages
        ],
    }


@router.get("/suggestions")
def contextual_suggestions(
    local_hour: int | None = Query(default=None, ge=0, le=23),
    weather_condition: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return get_contextual_suggestions(db, user, local_hour=local_hour, weather_condition=weather_condition)
