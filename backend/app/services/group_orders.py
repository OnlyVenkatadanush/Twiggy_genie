"""Group Genie 2.0: Multi-user collaborative ordering with participant profiles, auth tokens, safety reports, budget optimization & voting."""

from collections import defaultdict
from datetime import datetime, timedelta, timezone
import hashlib
import secrets
import time
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, joinedload

from app.models import Dish, GroupOrder, GroupOrderItem, GroupParticipant, GroupVote, RateLimitEvent, Restaurant, User
from app.schemas import GroupOrderItemOut, GroupOrderOut, OrderPreviewOut
from app.services.commerce import CommerceError, add_to_cart, clear_cart, compute_travel_minutes, preview_order
from app.services.guardrails import (
    check_allergens_allowed,
    check_diet_allowed,
    normalize_allergens,
    normalize_diet,
)
from app.services.safety import CROSS_CONTACT_WARNING, SafetyPolicyEngine

def _check_rate_limit(db: Session, key: str, max_calls: int = 30, window_seconds: int = 60) -> None:
    """DB-backed sliding-window rate limit (survives restarts and works across workers)."""
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=window_seconds)
    db.execute(delete(RateLimitEvent).where(RateLimitEvent.bucket_key == key, RateLimitEvent.created_at < cutoff))
    recent = db.scalar(
        select(func.count()).select_from(RateLimitEvent).where(RateLimitEvent.bucket_key == key, RateLimitEvent.created_at >= cutoff)
    ) or 0
    if recent >= max_calls:
        db.commit()
        raise CommerceError("RATE_LIMITED", "Too many group order requests. Please wait a moment.", status_code=429)
    db.add(RateLimitEvent(bucket_key=key))
    db.flush()


def _hash_invite_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_group_order(db: Session, host: User, title: str, budget_limit: int | None = None) -> GroupOrderOut:
    code = f"GRP-{secrets.token_hex(3).upper()}"
    group = GroupOrder(
        share_code=code,
        host_user_id=host.id,
        title=title.strip() or "Team Lunch",
        city=host.city,
        status="OPEN",
        budget_limit=budget_limit,
    )
    db.add(group)
    db.flush()

    host_participant = GroupParticipant(
        group_order_id=group.id,
        user_id=host.id,
        name=host.name,
        diet=normalize_diet(host.diet),
        allergens=normalize_allergens(host.allergens),
        role="host",
        approved=True,
    )
    db.add(host_participant)
    db.commit()
    db.refresh(group)
    return get_group_order(db, code)


def join_group_order(
    db: Session,
    share_code: str,
    *,
    name: str,
    diet: str = "veg",
    allergens: list[str] | None = None,
    ttl_hours: int = 6,
) -> dict[str, Any]:
    _check_rate_limit(db, f"join:{share_code.upper()}")
    group = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip().upper()))
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
    if group.status != "OPEN":
        raise CommerceError("GROUP_ORDER_LOCKED", "This group order is no longer accepting participants.")

    raw_token = f"grp_{secrets.token_urlsafe(24)}"
    expires_at = datetime.now(timezone.utc) + timedelta(hours=ttl_hours)
    participant = GroupParticipant(
        group_order_id=group.id,
        name=name.strip()[:80],
        diet=normalize_diet(diet),
        allergens=normalize_allergens(allergens or []),
        role="participant",
        invite_token_hash=_hash_invite_token(raw_token),
        token_expires_at=expires_at,
        approved=True,
    )
    db.add(participant)
    db.commit()
    db.refresh(participant)
    return {
        "participant_id": participant.id,
        "group_order_id": group.id,
        "share_code": group.share_code,
        "name": participant.name,
        "diet": participant.diet,
        "allergens": list(participant.allergens or []),
        "invite_token": raw_token,
        "expires_at": expires_at.isoformat(),
    }


def _resolve_participant(
    db: Session,
    group: GroupOrder,
    *,
    invite_token: str | None = None,
    host_user: User | None = None,
) -> GroupParticipant:
    """Authenticate group participant strictly via expiring invite_token or authenticated host."""
    if invite_token:
        p = db.scalar(
            select(GroupParticipant).where(
                GroupParticipant.group_order_id == group.id,
                GroupParticipant.invite_token_hash == _hash_invite_token(invite_token.strip()),
                GroupParticipant.removed.is_(False),
            )
        )
        if p is None:
            raise CommerceError("INVALID_GROUP_TOKEN", "Invalid group invitation token.", status_code=401)
        exp = p.token_expires_at
        if exp is not None:
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp < datetime.now(timezone.utc):
                raise CommerceError("EXPIRED_GROUP_TOKEN", "Group invitation token has expired.", status_code=401)
        return p

    if host_user is not None and host_user.id == group.host_user_id:
        p = db.scalar(
            select(GroupParticipant).where(
                GroupParticipant.group_order_id == group.id,
                GroupParticipant.user_id == host_user.id,
                GroupParticipant.role == "host",
                GroupParticipant.removed.is_(False),
            )
        )
        if p is not None:
            return p

    raise CommerceError(
        "GROUP_AUTH_REQUIRED",
        "A valid group invitation token (join first) or host authentication is required.",
        status_code=401,
    )


def remove_participant(db: Session, host: User, share_code: str, participant_id: str) -> dict[str, Any]:
    group = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip().upper()))
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
    if group.host_user_id != host.id:
        raise CommerceError("FORBIDDEN", "Only the host can remove participants.", status_code=403)
    p = db.scalar(
        select(GroupParticipant).where(
            GroupParticipant.id == participant_id,
            GroupParticipant.group_order_id == group.id,
        )
    )
    if p is None or p.role == "host":
        raise CommerceError("PARTICIPANT_NOT_FOUND", "Participant not found or cannot remove host.", status_code=404)
    p.removed = True
    db.execute(
        delete(GroupOrderItem).where(
            GroupOrderItem.group_order_id == group.id,
            GroupOrderItem.participant_id == p.id,
        )
    )
    db.commit()
    return {"removed": True, "participant_id": p.id}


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
    *,
    invite_token: str | None = None,
    host_user: User | None = None,
) -> GroupOrderOut:
    _check_rate_limit(db, f"add:{share_code.upper()}")
    group = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip().upper()))
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
    if group.status != "OPEN":
        raise CommerceError("GROUP_ORDER_LOCKED", "This group order is no longer accepting items.")

    participant = _resolve_participant(db, group, invite_token=invite_token, host_user=host_user)

    dish = db.scalar(select(Dish).options(joinedload(Dish.restaurant)).where(Dish.id == dish_id.strip().upper()))
    if dish is None:
        raise CommerceError("DISH_NOT_FOUND", f"Dish {dish_id} not found.", status_code=404)
    if not dish.restaurant.is_open:
        raise CommerceError("RESTAURANT_CLOSED", f"{dish.restaurant.name} is currently closed.")

    host = db.get(User, group.host_user_id)
    if host is not None:
        # 1. Host order-wide policy check (allergens + closed + host diet)
        host_policy = SafetyPolicyEngine.evaluate_dish_operation(
            db, host, "group_add", dish, dish.restaurant, quantity=quantity
        )
        if not host_policy.allowed:
            code = host_policy.reason_codes[0] if host_policy.reason_codes else "SAFETY_BLOCKED"
            raise CommerceError(code, host_policy.message, status_code=400, details=host_policy.details)

    # 2. Participant individual dietary & allergen policy check
    p_diet_ok, p_diet_reason = check_diet_allowed(participant.diet, dish)
    if not p_diet_ok:
        raise CommerceError(
            "PARTICIPANT_DIET_VIOLATION",
            f"Blocked for {participant.name} ({participant.diet}): {p_diet_reason}.",
            status_code=400,
        )
    p_all_ok, p_matched = check_allergens_allowed(participant.allergens, dish)
    if not p_all_ok:
        raise CommerceError(
            "PARTICIPANT_ALLERGEN_VIOLATION",
            f"Blocked for {participant.name}: dish contains {', '.join(p_matched)}.",
            status_code=400,
        )

    db.add(
        GroupOrderItem(
            group_order_id=group.id,
            participant_id=participant.id,
            participant_name=participant.name[:80],
            dish_id=dish.id,
            quantity=quantity,
            approved=True,
        )
    )
    db.commit()
    return get_group_order(db, group.share_code)


def get_group_safety_report(
    db: Session,
    share_code: str,
    *,
    host_user: User | None = None,
    invite_token: str | None = None,
) -> dict[str, Any]:
    group = db.scalar(
        select(GroupOrder)
        .options(
            joinedload(GroupOrder.participants),
            joinedload(GroupOrder.items).joinedload(GroupOrderItem.dish),
        )
        .where(GroupOrder.share_code == share_code.strip().upper())
    )
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)

    is_host = host_user is not None and host_user.id == group.host_user_id
    caller_participant: GroupParticipant | None = None
    if not is_host:
        caller_participant = _resolve_participant(db, group, invite_token=invite_token, host_user=host_user)

    host = db.get(User, group.host_user_id)
    participants = [p for p in group.participants if not p.removed]
    report_rows: list[dict[str, Any]] = []
    all_passed = True

    for p in participants:
        p_items = [i for i in group.items if i.participant_id == p.id or i.participant_name.lower() == p.name.lower()]
        diet_ok = True
        allergen_ok = True
        for item in p_items:
            if not check_diet_allowed(p.diet, item.dish)[0]:
                diet_ok = False
            if not check_allergens_allowed(p.allergens, item.dish)[0]:
                allergen_ok = False
            if host and not check_allergens_allowed(host.allergens, item.dish)[0]:
                allergen_ok = False
        if not (diet_ok and allergen_ok):
            all_passed = False

        # Privacy: host sees all rows; authenticated participant sees only their own dietary/allergen row
        if is_host or (caller_participant is not None and caller_participant.id == p.id):
            report_rows.append(
                {
                    "participant_id": p.id,
                    "participant": p.name,
                    "role": p.role,
                    "diet": p.diet,
                    "allergens": list(p.allergens or []),
                    "items_count": sum(i.quantity for i in p_items),
                    "diet_check": "PASSED" if diet_ok else "FAILED",
                    "allergen_check": "PASSED" if allergen_ok else "FAILED",
                    "cross_contact_status": "UNKNOWN",
                    "approved": p.approved,
                }
            )

    return {
        "share_code": group.share_code,
        "title": group.title,
        "all_passed": all_passed,
        "cross_contact_warning": CROSS_CONTACT_WARNING,
        "participants": report_rows,
    }


def optimize_group_budget(
    db: Session,
    share_code: str,
    *,
    num_people: int = 5,
    max_budget: int = 1500,
) -> dict[str, Any]:
    group = db.scalar(
        select(GroupOrder)
        .options(joinedload(GroupOrder.participants))
        .where(GroupOrder.share_code == share_code.strip().upper())
    )
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)

    host = db.get(User, group.host_user_id)
    participants = [p for p in group.participants if not p.removed]
    combined_allergens: set[str] = set(normalize_allergens(host.allergens if host else []))
    required_diets: set[str] = {normalize_diet(host.diet)} if host else set()
    for p in participants:
        combined_allergens.update(normalize_allergens(p.allergens))
        required_diets.add(normalize_diet(p.diet))

    rests = list(
        db.scalars(
            select(Restaurant)
            .options(joinedload(Restaurant.dishes))
            .where(Restaurant.city.ilike(group.city), Restaurant.is_open.is_(True))
        ).unique().all()
    )

    proposals: list[dict[str, Any]] = []
    for rest in rests:
        _, travel_min = compute_travel_minutes(host, rest) if host else (2.0, 10)
        safe_dishes = [
            d for d in rest.dishes
            if check_allergens_allowed(combined_allergens, d)[0]
            and all(check_diet_allowed(req_diet, d)[0] for req_diet in required_diets)
        ]
        if not safe_dishes:
            continue
        safe_dishes.sort(key=lambda d: (d.price, -d.rating))
        chosen = []
        total = 0
        for idx in range(num_people):
            d = safe_dishes[idx % len(safe_dishes)]
            if total + d.price <= max_budget:
                chosen.append({"dish_id": d.id, "dish_name": d.name, "price": d.price, "veg_type": d.veg_type})
                total += d.price
        if len(chosen) == num_people:
            proposals.append(
                {
                    "restaurant_id": rest.id,
                    "restaurant_name": rest.name,
                    "eta_minutes": travel_min + 15,
                    "total_cost": total,
                    "budget_remaining": max_budget - total,
                    "items": chosen,
                }
            )
    proposals.sort(key=lambda p: (p["total_cost"], p["eta_minutes"]))
    return {
        "share_code": group.share_code,
        "num_people": num_people,
        "max_budget": max_budget,
        "feasible": len(proposals) > 0,
        "proposals": proposals[:3],
    }


def vote_restaurant(
    db: Session,
    share_code: str,
    restaurant_id: str,
    *,
    invite_token: str | None = None,
    host_user: User | None = None,
) -> dict[str, Any]:
    group = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip().upper()))
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
    participant = _resolve_participant(db, group, invite_token=invite_token, host_user=host_user)
    rest = db.get(Restaurant, restaurant_id.strip().upper())
    if rest is None:
        raise CommerceError("RESTAURANT_NOT_FOUND", f"Restaurant {restaurant_id} not found.", status_code=404)

    existing = db.scalar(
        select(GroupVote).where(
            GroupVote.group_order_id == group.id,
            GroupVote.participant_id == participant.id,
            GroupVote.restaurant_id == rest.id,
        )
    )
    if existing is None:
        db.add(GroupVote(group_order_id=group.id, participant_id=participant.id, restaurant_id=rest.id))
        db.commit()

    votes = db.scalars(select(GroupVote).where(GroupVote.group_order_id == group.id)).all()
    tally: dict[str, int] = defaultdict(int)
    for v in votes:
        tally[v.restaurant_id] += 1
    return {"share_code": group.share_code, "tally": dict(tally)}


def approve_participant_items(
    db: Session,
    share_code: str,
    approved: bool = True,
    *,
    invite_token: str | None = None,
    host_user: User | None = None,
) -> dict[str, Any]:
    group = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip().upper()))
    if group is None:
        raise CommerceError("GROUP_ORDER_NOT_FOUND", f"Group order {share_code} not found.", status_code=404)
    p = _resolve_participant(db, group, invite_token=invite_token, host_user=host_user)
    p.approved = approved
    for item in db.scalars(
        select(GroupOrderItem).where(
            GroupOrderItem.group_order_id == group.id,
            GroupOrderItem.participant_id == p.id,
        )
    ).all():
        item.approved = approved
    db.commit()
    return {"participant_id": p.id, "approved": approved}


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
