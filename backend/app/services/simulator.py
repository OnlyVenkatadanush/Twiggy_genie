"""Background order lifecycle simulator and SSE event broker (G3)."""

import asyncio
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import SessionLocal
from app.models import Order, OrderEvent

logger = logging.getLogger(__name__)

ORDER_LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
TERMINAL_STATUSES = {"DELIVERED", "CANCELLED"}

STATUS_NOTES = {
    "PLACED": "Order placed and sent to restaurant.",
    "ACCEPTED": "Restaurant accepted your order and assigned a chef.",
    "PREPARING": "Kitchen is preparing your dishes fresh.",
    "OUT_FOR_DELIVERY": "Delivery partner picked up your order and is on the way.",
    "DELIVERED": "Order delivered. Enjoy your meal!",
    "CANCELLED": "Order was cancelled.",
}


class OrderEventBroker:
    """In-memory pub/sub for pushing live order status updates over SSE."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict]]] = defaultdict(set)

    def subscribe(self, user_id: str) -> asyncio.Queue[dict]:
        q: asyncio.Queue[dict] = asyncio.Queue(maxsize=100)
        self._subscribers[user_id].add(q)
        return q

    def unsubscribe(self, user_id: str, q: asyncio.Queue[dict]) -> None:
        if user_id in self._subscribers:
            self._subscribers[user_id].discard(q)
            if not self._subscribers[user_id]:
                self._subscribers.pop(user_id, None)

    def publish(self, user_id: str, payload: dict) -> None:
        for q in list(self._subscribers.get(user_id, ())):
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                try:
                    q.get_nowait()
                    q.put_nowait(payload)
                except Exception:
                    pass


broker = OrderEventBroker()


def advance_order_once(db: Session, order: Order) -> bool:
    """Advance a single order one lifecycle step if not terminal. Returns True if changed."""
    if order.status in TERMINAL_STATUSES:
        return False
    try:
        idx = ORDER_LIFECYCLE.index(order.status)
    except ValueError:
        return False
    if idx + 1 >= len(ORDER_LIFECYCLE):
        return False
    next_status = ORDER_LIFECYCLE[idx + 1]
    order.status = next_status
    order.updated_at = datetime.now(timezone.utc)
    event = OrderEvent(
        order_id=order.id,
        status=next_status,
        note=STATUS_NOTES.get(next_status, f"Status changed to {next_status}"),
    )
    db.add(event)
    db.commit()
    db.refresh(order)

    broker.publish(
        order.user_id,
        {
            "type": "order_status",
            "order_id": order.id,
            "status": next_status,
            "note": event.note,
            "eta_minutes": max(0, order.eta_minutes - (idx + 1) * 5) if next_status != "DELIVERED" else 0,
            "timestamp": event.created_at.isoformat(),
        },
    )
    return True


def tick_active_orders(min_age_seconds: int = 6) -> int:
    """Advance active orders whose last update is older than min_age_seconds."""
    db = SessionLocal()
    advanced = 0
    try:
        cutoff = datetime.now(timezone.utc) - timedelta(seconds=min_age_seconds)
        active = db.scalars(select(Order).where(Order.status.not_in(list(TERMINAL_STATUSES)))).all()
        for order in active:
            updated = order.updated_at
            if updated.tzinfo is None:
                updated = updated.replace(tzinfo=timezone.utc)
            if updated <= cutoff:
                if advance_order_once(db, order):
                    advanced += 1
        return advanced
    finally:
        db.close()


async def run_simulator_loop(stop_event: asyncio.Event) -> None:
    settings = get_settings()
    interval = max(2, settings.simulator_tick_seconds)
    while not stop_event.is_set():
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
            break
        except asyncio.TimeoutError:
            try:
                tick_active_orders(min_age_seconds=interval)
            except Exception as exc:
                logger.warning("Order simulator tick error: %s", exc)
