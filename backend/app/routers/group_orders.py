"""Group orders router (Bonus feature: friends add items from a shared link)."""

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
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
from app.security import get_current_user, resolve_user_by_token
from app.services import commerce, group_orders
from app.services.commerce import CommerceError

router = APIRouter(prefix="/api/group-orders", tags=["group-orders"])
_optional_bearer = HTTPBearer(auto_error=False)


def _get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_optional_bearer),
    db: Session = Depends(get_db),
) -> User | None:
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    return resolve_user_by_token(db, credentials.credentials)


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
    host_user: User | None = Depends(_get_optional_user),
    db: Session = Depends(get_db),
) -> GroupOrderOut:
    """Add a dish to a group cart; requires a valid participant invite_token or host auth."""
    try:
        return group_orders.add_item_to_group_order(
            db,
            share_code,
            body.participant_name,
            body.dish_id,
            body.quantity,
            invite_token=body.invite_token,
            host_user=host_user,
        )
    except CommerceError as exc:
        _raise(exc)


class GroupJoinRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    diet: str = "veg"
    allergens: list[str] = Field(default_factory=list)


@router.post("/{share_code}/join")
def join_group(share_code: str, body: GroupJoinRequest, db: Session = Depends(get_db)) -> dict:
    try:
        return group_orders.join_group_order(
            db, share_code, name=body.name, diet=body.diet, allergens=body.allergens
        )
    except CommerceError as exc:
        _raise(exc)


@router.delete("/{share_code}/participants/{participant_id}")
def remove_group_participant(
    share_code: str,
    participant_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return group_orders.remove_participant(db, user, share_code, participant_id)
    except CommerceError as exc:
        _raise(exc)


@router.get("/{share_code}/safety-report")
def group_safety_report(
    share_code: str,
    x_group_invite_token: str | None = Header(default=None),
    invite_token: str | None = None,
    host_user: User | None = Depends(_get_optional_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return group_orders.get_group_safety_report(
            db,
            share_code,
            host_user=host_user,
            invite_token=x_group_invite_token or invite_token,
        )
    except CommerceError as exc:
        _raise(exc)


class GroupOptimizeRequest(BaseModel):
    num_people: int = Field(default=5, ge=1, le=30)
    max_budget: int = Field(default=1500, ge=50, le=100000)


@router.post("/{share_code}/optimize")
def optimize_group(share_code: str, body: GroupOptimizeRequest, db: Session = Depends(get_db)) -> dict:
    try:
        return group_orders.optimize_group_budget(
            db, share_code, num_people=body.num_people, max_budget=body.max_budget
        )
    except CommerceError as exc:
        _raise(exc)


class GroupVoteRequest(BaseModel):
    restaurant_id: str
    invite_token: str | None = None


@router.post("/{share_code}/vote")
def vote_group_restaurant(
    share_code: str,
    body: GroupVoteRequest,
    host_user: User | None = Depends(_get_optional_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return group_orders.vote_restaurant(
            db,
            share_code,
            body.restaurant_id,
            invite_token=body.invite_token,
            host_user=host_user,
        )
    except CommerceError as exc:
        _raise(exc)


class GroupApproveRequest(BaseModel):
    approved: bool = True
    invite_token: str | None = None


@router.post("/{share_code}/approve")
def approve_group_participant(
    share_code: str,
    body: GroupApproveRequest,
    host_user: User | None = Depends(_get_optional_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return group_orders.approve_participant_items(
            db,
            share_code,
            body.approved,
            invite_token=body.invite_token,
            host_user=host_user,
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
