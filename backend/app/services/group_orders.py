"""Group ordering service (Bonus feature: shared link ordering)."""

import secrets
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import Dish, GroupOrder, GroupOrderItem, User
from app.schemas import GroupOrderItemOut, GroupOrderOut, OrderPreviewOut
from app.services.commerce import CommerceError, add_to_cart, clear_cart, preview_order
from app.services.guardrails import GuardrailViolationError, validate_dish_for_user


def create_group_order(db: Session, host: User, title: str) -> GroupOrderOut:
    code = f"GRP-{secrets.token_hex(3).upper()}"
    group = GroupOrder(
        share_code=code,
        host_user_id=host.id,
        title=title.strip() or "Team Lunch",
        city=host.city,
        status="OPEN",
    )
    db.add(group)
    db.commit()
    db.refresh(group)
    return get_group_order(db, code)


def get_group_order(db: Session, share_code: str) -> GroupOrderOut:
    group = db.scalar(
        select(GroupOrder)
        .options(joinedload(GroupOrder.items).joinedload(GroupOrderItem.dish).joinedload(Dish.restaurant))
        .where(GroupOrder.share_code == share_code.strip().upper())
    )
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)

    host = db.get(User, group.host_user_id)
    items_out: list[GroupOrderItemOut] = []
    total = 0
    for item in group.items:
        dish = item.dish
        rest = dish.restaurant
        line = dish.price * item.quantity
        total += line
        items_out.append(
            GroupOrderItemOut(
                id=item.id,
                participant_name=item.participant_name,
                dish_id=dish.id,
                dish_name=dish.name,
                restaurant_id=rest.id,
                restaurant_name=rest.name,
                veg_type=dish.veg_type,
                allergens=list(dish.allergens or []),
                quantity=item.quantity,
                unit_price=dish.price,
                line_total=line,
            )
        )
    return GroupOrderOut(
        id=group.id,
        share_code=group.share_code,
        title=group.title,
        city=group.city,
        status=group.status,
        host_name=host.name if host else "Host",
        placed_order_id=group.placed_order_id,
        items=items_out,
        total_amount=total,
        created_at=group.created_at,
    )


def add_item_to_group_order(
    db: Session,
    share_code: str,
    participant_name: str,
    dish_id: str,
    quantity: int = 1,
) -> GroupOrderOut:
    group = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip().upper()))
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
    if group.status != "OPEN":
        raise CommerceError("GROUP_ORDER_LOCKED", "This group order is no longer accepting items.")

    dish = db.scalar(select(Dish).options(joinedload(Dish.restaurant)).where(Dish.id == dish_id.strip().upper()))
    if dish is None:
        raise CommerceError("DISH_NOT_FOUND", f"Dish {dish_id} not found.", status_code=404)
    if not dish.restaurant.is_open:
        raise CommerceError("RESTAURANT_CLOSED", f"{dish.restaurant.name} is currently closed.")

    host = db.get(User, group.host_user_id)
    if host is not None:
        try:
            validate_dish_for_user(host, dish, dish.restaurant)
        except GuardrailViolationError as exc:
            # Protect host/group allergens & closed checks; note host diet applies when host orders
            raise CommerceError(exc.code, exc.message, status_code=400, details=exc.details) from exc

    db.add(
        GroupOrderItem(
            group_order_id=group.id,
            participant_name=participant_name.strip()[:80],
            dish_id=dish.id,
            quantity=quantity,
        )
    )
    db.commit()
    return get_group_order(db, group.share_code)


def preview_group_order_for_host(db: Session, host: User, share_code: str) -> OrderPreviewOut:
    group = db.scalar(
        select(GroupOrder)
        .options(joinedload(GroupOrder.items))
        .where(GroupOrder.share_code == share_code.strip().upper())
    )
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
    if group.host_user_id != host.id:
        raise CommerceError("FORBIDDEN", "Only the group host can checkout this group order.", status_code=403)
    if not group.items:
        raise CommerceError("EMPTY_GROUP_ORDER", "No items have been added to the group order yet.")

    clear_cart(db, host)
    for item in group.items:
        add_to_cart(db, host, item.dish_id, item.quantity)
    return preview_order(db, host)


def search_dishes_for_group(db: Session, share_code: str, query: str = "", limit: int = 20) -> list[dict]:
    """Return open, host-safe dishes in the group's city for the public share-link picker."""
    from app.services.commerce import search_restaurants

    group = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip().upper()))
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
    host = db.get(User, group.host_user_id)
    if host is None:
        return []
    res = search_restaurants(db, host, city=group.city, query=query or None, open_only=True, limit=12)
    dishes: list[dict] = []
    for r in res.restaurants:
        for d in r.matching_safe_dishes:
            dishes.append(
                {
                    "dish_id": d.id,
                    "dish_name": d.name,
                    "restaurant_id": r.id,
                    "restaurant_name": r.name,
                    "price": d.price,
                    "veg_type": d.veg_type,
                    "spice_level": d.spice_level,
                    "eta_minutes": d.eta_minutes,
                }
            )
            if len(dishes) >= limit:
                return dishes
    return dishes
