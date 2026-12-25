"""REST endpoints for Twiggy restaurants, menus, cart, orders, SSE live tracking, and usuals memory."""

import asyncio
import json
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sse_starlette.sse import EventSourceResponse

from app.db import get_db
from app.models import Order, User
from app.schemas import (
    CancelOrderOut,
    CartOut,
    MenuResult,
    OrderOut,
    OrderPreviewOut,
    SearchRestaurantsResult,
)
from app.security import get_current_user
from app.services import commerce
from app.services.commerce import CommerceError
from app.services.simulator import advance_order_once, broker

router = APIRouter(prefix="/api", tags=["commerce"])


class AddCartItemBody(BaseModel):
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=50)


class UpdateCartItemBody(BaseModel):
    quantity: int = Field(ge=0, le=50)


class PlaceOrderBody(BaseModel):
    confirmation_id: str
    confirm_high_value: bool = False


def _raise_http(exc: CommerceError):
    raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message, "details": exc.details})


@router.get("/restaurants", response_model=SearchRestaurantsResult)
def list_restaurants(
    city: str | None = None,
    cuisine: str | None = None,
    query: str | None = None,
    max_price: int | None = Query(default=None, ge=1),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    max_eta_minutes: int | None = Query(default=None, ge=5),
    min_spice: int | None = Query(default=None, ge=1, le=5),
    max_spice: int | None = Query(default=None, ge=1, le=5),
    veg_only: bool = False,
    open_only: bool = True,
    limit: int = Query(default=20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SearchRestaurantsResult:
    return commerce.search_restaurants(
        db,
        user,
        city=city,
        cuisine=cuisine,
        query=query,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_minutes=max_eta_minutes,
        min_spice=min_spice,
        max_spice=max_spice,
        veg_only=veg_only,
        open_only=open_only,
        limit=limit,
    )


@router.get("/restaurants/{restaurant_id}/menu", response_model=MenuResult)
def restaurant_menu(
    restaurant_id: str,
    safe_only: bool = False,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    query: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MenuResult:
    try:
        return commerce.get_menu(
            db,
            user,
            restaurant_id,
            safe_only=safe_only,
            max_price=max_price,
            min_spice=min_spice,
            max_spice=max_spice,
            query=query,
        )
    except CommerceError as exc:
        _raise_http(exc)


@router.get("/cart", response_model=CartOut)
def get_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> CartOut:
    return commerce.view_cart(db, user)


@router.post("/cart/items", response_model=CartOut)
def add_cart_item(
    body: AddCartItemBody,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartOut:
    try:
        return commerce.add_to_cart(db, user, body.dish_id, body.quantity)
    except CommerceError as exc:
        _raise_http(exc)


@router.patch("/cart/items/{dish_id}", response_model=CartOut)
def patch_cart_item(
    dish_id: str,
    body: UpdateCartItemBody,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartOut:
    try:
        return commerce.update_cart_item(db, user, dish_id, body.quantity)
    except CommerceError as exc:
        _raise_http(exc)


@router.delete("/cart", response_model=CartOut)
def delete_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> CartOut:
    return commerce.clear_cart(db, user)


@router.post("/orders/preview", response_model=OrderPreviewOut)
def preview_user_order(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> OrderPreviewOut:
    try:
        return commerce.preview_order(db, user)
    except CommerceError as exc:
        _raise_http(exc)


@router.post("/orders", response_model=OrderOut)
def place_user_order(
    body: PlaceOrderBody,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    try:
        return commerce.place_order(db, user, body.confirmation_id, confirm_high_value=body.confirm_high_value)
    except CommerceError as exc:
        _raise_http(exc)


@router.get("/orders", response_model=list[OrderOut])
def get_user_orders(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[OrderOut]:
    return commerce.list_orders(db, user)


@router.get("/orders/stream")
async def stream_order_updates(user: User = Depends(get_current_user)):
    """SSE stream pushing real-time order status updates (in-process fast-path + DB fallback for multi-worker)."""
    from datetime import datetime, timezone
    from sqlalchemy import select
    from app.db import SessionLocal
    from app.models import Order, OrderEvent

    queue = broker.subscribe(user.id)
    seen_keys: set[tuple[str, str]] = set()
    last_checked = datetime.now(timezone.utc)

    async def event_generator():
        nonlocal last_checked
        try:
            yield {"event": "connected", "data": json.dumps({"user_id": user.id})}
            while True:
                try:
                    payload = await asyncio.wait_for(queue.get(), timeout=3.0)
                    key = (payload.get("order_id", ""), payload.get("status", ""))
                    seen_keys.add(key)
                    yield {"event": "order_status", "data": json.dumps(payload)}
                except asyncio.TimeoutError:
                    # DB fallback poll so multi-worker deployments also stream updates
                    with SessionLocal() as db:
                        rows = db.execute(
                            select(OrderEvent, Order)
                            .join(Order, OrderEvent.order_id == Order.id)
                            .where(Order.user_id == user.id, OrderEvent.created_at >= last_checked)
                            .order_by(OrderEvent.created_at.asc())
                        ).all()
                    last_checked = datetime.now(timezone.utc)
                    emitted = False
                    for ev, ord_row in rows:
                        key = (ord_row.id, ev.status)
                        if key in seen_keys:
                            continue
                        seen_keys.add(key)
                        emitted = True
                        yield {
                            "event": "order_status",
                            "data": json.dumps(
                                {
                                    "type": "order_status",
                                    "order_id": ord_row.id,
                                    "status": ev.status,
                                    "note": ev.note,
                                    "eta_minutes": ord_row.eta_minutes if ev.status != "DELIVERED" else 0,
                                    "timestamp": ev.created_at.isoformat(),
                                }
                            ),
                        }
                    if not emitted:
                        yield {"event": "ping", "data": "{}"}
        finally:
            broker.unsubscribe(user.id, queue)

    return EventSourceResponse(event_generator())


@router.get("/orders/{order_id}", response_model=OrderOut)
def get_order(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    try:
        return commerce.track_order(db, user, order_id)
    except CommerceError as exc:
        _raise_http(exc)


@router.post("/orders/{order_id}/cancel", response_model=CancelOrderOut)
def cancel_user_order(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CancelOrderOut:
    try:
        return commerce.cancel_order(db, user, order_id)
    except CommerceError as exc:
        _raise_http(exc)


@router.post("/orders/{order_id}/advance", response_model=OrderOut)
def advance_order_demo(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    """Manual simulator step for demos & verification."""
    order = db.get(Order, order_id.strip().upper())
    if order is None or order.user_id != user.id:
        raise HTTPException(status_code=404, detail="Order not found")
    advance_order_once(db, order)
    return commerce.track_order(db, user, order.id)


@router.get("/memory/usual")
def get_usual_memory(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    return commerce.get_user_usuals(db, user)
