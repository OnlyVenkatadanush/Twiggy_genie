"""Group orders router (Bonus feature: friends add items from a shared link)."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import GroupOrder, User
from app.schemas import (
    GroupOrderCreateRequest,
    GroupOrderItemAddRequest,
    GroupOrderOut,
    OrderOut,
    OrderPreviewOut,
)
from app.security import get_current_user
from app.services import commerce, group_orders
from app.services.commerce import CommerceError

router = APIRouter(prefix="/api/group-orders", tags=["group-orders"])


def _raise(exc: CommerceError):
    raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message})


@router.post("", response_model=GroupOrderOut)
def create_group(
    body: GroupOrderCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupOrderOut:
    return group_orders.create_group_order(db, user, body.title)


@router.get("/{share_code}", response_model=GroupOrderOut)
def view_group(share_code: str, db: Session = Depends(get_db)) -> GroupOrderOut:
    try:
        return group_orders.get_group_order(db, share_code)
    except CommerceError as exc:
        _raise(exc)


@router.get("/{share_code}/dishes")
def group_dish_search(
    share_code: str,
    query: str = "",
    db: Session = Depends(get_db),
) -> list[dict]:
    """Public share-link endpoint returning safe, open dishes in the group's city."""
    try:
        return group_orders.search_dishes_for_group(db, share_code, query=query)
    except CommerceError as exc:
        _raise(exc)


@router.post("/{share_code}/items", response_model=GroupOrderOut)
def add_group_item(
    share_code: str,
    body: GroupOrderItemAddRequest,
    db: Session = Depends(get_db),
) -> GroupOrderOut:
    """Public share-link endpoint allowing friends to add dishes to the group cart."""
    try:
        return group_orders.add_item_to_group_order(
            db, share_code, body.participant_name, body.dish_id, body.quantity
        )
    except CommerceError as exc:
        _raise(exc)


@router.post("/{share_code}/preview", response_model=OrderPreviewOut)
def preview_group(
    share_code: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderPreviewOut:
    try:
        return group_orders.preview_group_order_for_host(db, user, share_code)
    except CommerceError as exc:
        _raise(exc)


class GroupPlaceBody(GroupOrderCreateRequest):
    confirmation_id: str
    confirm_high_value: bool = False
    title: str = "Team Order"


@router.post("/{share_code}/place", response_model=OrderOut)
def place_group(
    share_code: str,
    body: GroupPlaceBody,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    try:
        from sqlalchemy import select

        grp = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip().upper()))
        if grp is None:
            raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
        if grp.host_user_id != user.id:
            raise CommerceError("FORBIDDEN", "Only the group host can place this group order.", status_code=403)

        order = commerce.place_order(db, user, body.confirmation_id, confirm_high_value=body.confirm_high_value)
        grp.status = "ORDERED"
        grp.placed_order_id = order.order_id
        db.commit()
        return order
    except CommerceError as exc:
        _raise(exc)
