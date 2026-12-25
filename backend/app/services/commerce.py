"""Core Twiggy commerce operations shared across REST API, MCP server, and Genie agent."""

from collections import Counter
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math
import secrets
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload

from app.config import get_settings
from app.models import (
    CartItem,
    Dish,
    Order,
    OrderConfirmation,
    OrderEvent,
    Restaurant,
    User,
)
from app.schemas import (
    CancelOrderOut,
    CartItemOut,
    CartOut,
    DishOut,
    MenuResult,
    OrderEventOut,
    OrderOut,
    OrderPreviewOut,
    RestaurantSummaryOut,
    SearchRestaurantsResult,
)
from app.services.guardrails import (
    GuardrailViolationError,
    check_allergens_allowed,
    check_diet_allowed,
    evaluate_dish_safety,
    normalize_allergens,
    sanitize_untrusted_text,
    validate_dish_for_user,
)
from app.services.safety import (
    OrderRiskEngine,
    SafetyPolicyEngine,
    assess_allergen_transparency,
    record_safety_audit,
)
from app.services.simulator import STATUS_NOTES, TERMINAL_STATUSES, broker


class CommerceError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400, details: dict | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)), 2)


def compute_travel_minutes(user: User, restaurant: Restaurant) -> tuple[float, int]:
    dist_km = haversine_km(user.lat, user.lng, restaurant.lat, restaurant.lng)
    travel_min = max(4, round(dist_km * 2.5 + 3))
    return dist_km, travel_min


def _dish_to_out(user: User, dish: Dish, restaurant: Restaurant, travel_minutes: int) -> DishOut:
    safe, reasons = evaluate_dish_safety(user, dish, restaurant)
    allergen_assess = assess_allergen_transparency(user.allergens, dish)
    return DishOut(
        id=dish.id,
        restaurant_id=dish.restaurant_id,
        restaurant_name=restaurant.name,
        name=dish.name,
        veg_type=dish.veg_type,
        jain_friendly=dish.jain_friendly,
        spice_level=dish.spice_level,
        allergens=list(dish.allergens or []),
        price=dish.price,
        prep_minutes=dish.prep_minutes,
        rating=dish.rating,
        eta_minutes=dish.prep_minutes + travel_min if False else dish.prep_minutes + travel_minutes,
        is_safe_for_user=safe,
        blocked_reasons=reasons,
        allergen_confidence=allergen_assess.status,
        allergen_warning=allergen_assess.warning,
    )


def search_restaurants(
    db: Session,
    user: User,
    *,
    city: str | None = None,
    cuisine: str | None = None,
    query: str | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    max_eta_minutes: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    veg_only: bool = False,
    open_only: bool = True,
    limit: int = 12,
) -> SearchRestaurantsResult:
    target_city = (city or user.city or "Bengaluru").strip()
    stmt = select(Restaurant).options(joinedload(Restaurant.dishes)).where(
        Restaurant.city.ilike(target_city)
    )
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    if cuisine:
        stmt = stmt.where(Restaurant.cuisine.ilike(f"%{cuisine.strip()}%"))
    if min_rating is not None:
        stmt = stmt.where(Restaurant.rating >= min_rating)

    restaurants = list(db.scalars(stmt).unique().all())
    q_lower = (query or "").strip().lower()
    q_tokens = [t for t in q_lower.replace(",", " ").split() if len(t) >= 2 or t.isdigit()]

    results: list[tuple[float, RestaurantSummaryOut]] = []
    for rest in restaurants:
        dist_km, travel_min = compute_travel_minutes(user, rest)
        safe_dishes: list[DishOut] = []
        min_dish_eta: int | None = None

        rest_name_match = bool(q_lower and (q_lower in rest.name.lower() or q_lower in rest.cuisine.lower()))
        rest_token_match = bool(q_tokens and any(tok in rest.name.lower() for tok in q_tokens))

        for dish in rest.dishes:
            eta = dish.prep_minutes + travel_min
            if min_dish_eta is None or eta < min_dish_eta:
                min_dish_eta = eta

            # User safety constraints
            diet_to_enforce = "veg" if veg_only and user.diet == "nonveg" else user.diet
            diet_ok, _ = check_diet_allowed(diet_to_enforce, dish)
            allergen_ok, _ = check_allergens_allowed(user.allergens, dish)
            if not diet_ok or not allergen_ok:
                continue
            if max_price is not None and dish.price > max_price:
                continue
            if max_eta_minutes is not None and eta > max_eta_minutes:
                continue
            if min_spice is not None and dish.spice_level < min_spice:
                continue
            if max_spice is not None and dish.spice_level > max_spice:
                continue
            if q_lower and not rest_name_match:
                d_name = dish.name.lower()
                if q_lower not in d_name and not (q_tokens and all(t in d_name for t in q_tokens)):
                    if not rest_token_match:
                        continue

            safe_dishes.append(_dish_to_out(user, dish, rest, travel_min))

        # If a dish/price/eta/spice/query filter is active, require matching dishes (unless exact restaurant name match)
        has_dish_filters = any(
            v is not None for v in (max_price, max_eta_minutes, min_spice, max_spice)
        ) or bool(q_lower)
        if has_dish_filters and not safe_dishes and not rest_name_match:
            continue
        if not has_dish_filters and not safe_dishes and rest.dishes:
            # User has zero safe dishes at this restaurant (e.g. soy allergy at Chinese restaurant)
            continue

        safe_dishes.sort(key=lambda d: (-d.rating, d.price))
        best_eta = min((d.eta_minutes for d in safe_dishes if d.eta_minutes is not None), default=min_dish_eta or (15 + travel_min))
        if max_eta_minutes is not None and best_eta > max_eta_minutes:
            continue

        clean_desc, inj = sanitize_untrusted_text(rest.description)
        summary = RestaurantSummaryOut(
            id=rest.id,
            name=rest.name,
            city=rest.city,
            cuisine=rest.cuisine,
            description=clean_desc,
            injection_detected=inj,
            lat=rest.lat,
            lng=rest.lng,
            rating=rest.rating,
            open_hours=rest.open_hours,
            is_open=rest.is_open,
            price_band=rest.price_band,
            distance_km=dist_km,
            travel_minutes=travel_min,
            eta_minutes=best_eta,
            matching_safe_dishes=safe_dishes[:5],
        )
        score = rest.rating + (2.0 if rest_name_match else 0.0) + (0.5 if safe_dishes else 0.0) - (best_eta / 100.0)
        results.append((score, summary))

    results.sort(key=lambda pair: -pair[0])
    chosen = [item for _, item in results[: max(1, min(limit, 50))]]
    return SearchRestaurantsResult(city=target_city, total_found=len(results), restaurants=chosen)


def get_menu(
    db: Session,
    user: User,
    restaurant_id: str,
    *,
    safe_only: bool = False,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    query: str | None = None,
) -> MenuResult:
    rest = db.scalar(
        select(Restaurant).options(joinedload(Restaurant.dishes)).where(Restaurant.id == restaurant_id.strip().upper())
    )
    if rest is None:
        raise CommerceError("RESTAURANT_NOT_FOUND", f"Restaurant {restaurant_id} not found.", status_code=404)

    dist_km, travel_min = compute_travel_minutes(user, rest)
    q_lower = (query or "").strip().lower()
    dishes_out: list[DishOut] = []
    for dish in sorted(rest.dishes, key=lambda d: d.id):
        if max_price is not None and dish.price > max_price:
            continue
        if min_spice is not None and dish.spice_level < min_spice:
            continue
        if max_spice is not None and dish.spice_level > max_spice:
            continue
        if q_lower and q_lower not in dish.name.lower():
            continue
        d_out = _dish_to_out(user, dish, rest, travel_min)
        if safe_only and not d_out.is_safe_for_user:
            continue
        dishes_out.append(d_out)

    clean_desc, inj = sanitize_untrusted_text(rest.description)
    min_eta = min((d.eta_minutes for d in dishes_out if d.eta_minutes is not None), default=15 + travel_min)
    rest_summary = RestaurantSummaryOut(
        id=rest.id,
        name=rest.name,
        city=rest.city,
        cuisine=rest.cuisine,
        description=clean_desc,
        injection_detected=inj,
        lat=rest.lat,
        lng=rest.lng,
        rating=rest.rating,
        open_hours=rest.open_hours,
        is_open=rest.is_open,
        price_band=rest.price_band,
        distance_km=dist_km,
        travel_minutes=travel_min,
        eta_minutes=min_eta,
    )
    return MenuResult(restaurant=rest_summary, total_dishes=len(dishes_out), dishes=dishes_out)


def view_cart(db: Session, user: User) -> CartOut:
    settings = get_settings()
    rows = list(
        db.scalars(
            select(CartItem)
            .options(joinedload(CartItem.dish).joinedload(Dish.restaurant))
            .where(CartItem.user_id == user.id)
            .order_by(CartItem.created_at)
        ).all()
    )
    items: list[CartItemOut] = []
    warnings: list[str] = []
    subtotal = 0
    max_eta = 0

    for row in rows:
        dish = row.dish
        rest = dish.restaurant
        _, travel_min = compute_travel_minutes(user, rest)
        eta = dish.prep_minutes + travel_min
        max_eta = max(max_eta, eta)
        line_total = dish.price * row.quantity
        subtotal += line_total

        safe, reasons = evaluate_dish_safety(user, dish, rest)
        if not safe:
            warnings.append(f"{dish.name}: {'; '.join(reasons)}")

        items.append(
            CartItemOut(
                dish_id=dish.id,
                dish_name=dish.name,
                restaurant_id=rest.id,
                restaurant_name=rest.name,
                veg_type=dish.veg_type,
                jain_friendly=dish.jain_friendly,
                spice_level=dish.spice_level,
                allergens=list(dish.allergens or []),
                quantity=row.quantity,
                unit_price=dish.price,
                line_total=line_total,
                prep_minutes=dish.prep_minutes,
                eta_minutes=eta,
            )
        )

    delivery_fee = settings.delivery_fee_inr if items else 0
    total = subtotal + delivery_fee
    db_user = db.get(User, user.id)
    current_cart_version = (getattr(db_user, "cart_version", None) if db_user else None) or getattr(user, "cart_version", 1) or 1
    return CartOut(
        user_id=user.id,
        items=items,
        item_count=sum(i.quantity for i in items),
        subtotal=subtotal,
        delivery_fee=delivery_fee,
        total_amount=total,
        eta_minutes=max_eta,
        budget=user.budget,
        exceeds_budget=total > user.budget,
        requires_high_value_confirm=total > settings.high_value_threshold_inr,
        cart_version=current_cart_version,
        warnings=warnings,
    )


def _bump_cart_version(db: Session, user: User) -> int:
    db_user = db.get(User, user.id)
    cur = (getattr(db_user, "cart_version", None) if db_user else None) or getattr(user, "cart_version", 1) or 1
    new_ver = cur + 1
    if db_user is not None:
        db_user.cart_version = new_ver
    user.cart_version = new_ver
    return new_ver


def add_to_cart(db: Session, user: User, dish_id: str, quantity: int = 1) -> CartOut:
    if quantity < 1 or quantity > 50:
        raise CommerceError("INVALID_QUANTITY", "Quantity must be between 1 and 50.")

    dish = db.scalar(
        select(Dish).options(joinedload(Dish.restaurant)).where(Dish.id == dish_id.strip().upper())
    )
    if dish is None:
        raise CommerceError("DISH_NOT_FOUND", f"Dish {dish_id} not found.", status_code=404)

    policy = SafetyPolicyEngine.evaluate_dish_operation(
        db, user, "add_to_cart", dish, dish.restaurant, quantity=quantity
    )
    if not policy.allowed:
        code = policy.reason_codes[0] if policy.reason_codes else "SAFETY_BLOCKED"
        if code == "DIET_CONFLICT":
            code = "DIET_VIOLATION"
        elif code in ("ALLERGEN_CONFLICT", "ALLERGEN_UNKNOWN"):
            code = "ALLERGEN_VIOLATION"
        raise CommerceError(code, policy.message, status_code=400, details=policy.details)

    existing = db.scalar(select(CartItem).where(CartItem.user_id == user.id, CartItem.dish_id == dish.id))
    if existing:
        existing.quantity += quantity
    else:
        db.add(CartItem(user_id=user.id, dish_id=dish.id, quantity=quantity))
    _bump_cart_version(db, user)
    db.commit()
    return view_cart(db, user)


def update_cart_item(db: Session, user: User, dish_id: str, quantity: int) -> CartOut:
    norm_id = dish_id.strip().upper()
    existing = db.scalar(select(CartItem).where(CartItem.user_id == user.id, CartItem.dish_id == norm_id))
    if existing is None:
        if quantity > 0:
            return add_to_cart(db, user, norm_id, quantity)
        raise CommerceError("CART_ITEM_NOT_FOUND", f"Dish {dish_id} is not in your cart.", status_code=404)

    if quantity <= 0:
        db.delete(existing)
        _bump_cart_version(db, user)
        db.commit()
        return view_cart(db, user)

    if quantity > 50:
        raise CommerceError("INVALID_QUANTITY", "Quantity must be between 1 and 50.")

    dish = db.scalar(select(Dish).options(joinedload(Dish.restaurant)).where(Dish.id == norm_id))
    if dish:
        policy = SafetyPolicyEngine.evaluate_dish_operation(
            db, user, "update_cart", dish, dish.restaurant, quantity=quantity
        )
        if not policy.allowed:
            code = policy.reason_codes[0] if policy.reason_codes else "SAFETY_BLOCKED"
            if code == "DIET_CONFLICT":
                code = "DIET_VIOLATION"
            elif code in ("ALLERGEN_CONFLICT", "ALLERGEN_UNKNOWN"):
                code = "ALLERGEN_VIOLATION"
            raise CommerceError(code, policy.message, status_code=400, details=policy.details)

    existing.quantity = quantity
    _bump_cart_version(db, user)
    db.commit()
    return view_cart(db, user)


def clear_cart(db: Session, user: User) -> CartOut:
    rows = db.scalars(select(CartItem).where(CartItem.user_id == user.id)).all()
    if rows:
        for row in rows:
            db.delete(row)
        _bump_cart_version(db, user)
        db.commit()
    return view_cart(db, user)


def _compute_cart_hash(cart: CartOut, user: User) -> str:
    payload = {
        "user_id": user.id,
        "address": user.address,
        "items": sorted(
            [(i.dish_id, i.quantity, i.unit_price) for i in cart.items],
            key=lambda x: x[0],
        ),
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


def preview_order(db: Session, user: User) -> OrderPreviewOut:
    settings = get_settings()
    rows = list(
        db.scalars(
            select(CartItem)
            .options(joinedload(CartItem.dish).joinedload(Dish.restaurant))
            .where(CartItem.user_id == user.id)
        ).all()
    )
    if not rows:
        raise CommerceError("EMPTY_CART", "Your cart is empty. Add items before previewing an order.")

    for row in rows:
        try:
            validate_dish_for_user(user, row.dish, row.dish.restaurant)
        except GuardrailViolationError as exc:
            raise CommerceError(exc.code, exc.message, status_code=400, details=exc.details) from exc

    cart = view_cart(db, user)
    cart_hash = _compute_cart_hash(cart, user)
    conf_id = f"conf_{secrets.token_urlsafe(16)}"
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.confirmation_ttl_minutes)
    high_value = cart.total_amount > settings.high_value_threshold_inr
    max_qty = max((i.quantity for i in cart.items), default=1)
    risk = OrderRiskEngine.assess_checkout_risk(
        db,
        user,
        total_amount=cart.total_amount,
        item_count=cart.item_count,
        max_item_qty=max_qty,
    )

    record = OrderConfirmation(
        id=conf_id,
        user_id=user.id,
        cart_hash=cart_hash,
        cart_version=cart.cart_version,
        subtotal=cart.subtotal,
        total_amount=cart.total_amount,
        requires_high_value_confirm=high_value,
        eta_minutes=cart.eta_minutes,
        items_snapshot=[i.model_dump() for i in cart.items],
        expires_at=expires_at,
    )
    db.add(record)
    record_safety_audit(
        db,
        user_id=user.id,
        action="preview",
        requested_item=conf_id,
        decision="REQUIRE_USER_CONFIRMATION",
        reason_codes=risk.signals or ["PREVIEW_READY"],
        cart_version=cart.cart_version,
        details={"total_amount": cart.total_amount, "risk": risk.to_dict()},
    )
    db.commit()

    msg = (
        f"Order total is ₹{cart.total_amount}, which exceeds ₹{settings.high_value_threshold_inr}. "
        "Please explicitly confirm this high-value order with the user before calling place_order."
        if high_value
        else f"Order preview ready (₹{cart.total_amount}, ETA ~{cart.eta_minutes} mins). Confirm with confirmation_id={conf_id}."
    )
    return OrderPreviewOut(
        confirmation_id=conf_id,
        expires_at=expires_at,
        items=cart.items,
        subtotal=cart.subtotal,
        delivery_fee=cart.delivery_fee,
        total_amount=cart.total_amount,
        eta_minutes=cart.eta_minutes,
        delivery_address=user.address,
        city=user.city,
        requires_high_value_confirm=high_value,
        high_value_threshold=settings.high_value_threshold_inr,
        cart_version=cart.cart_version,
        risk_assessment=risk.to_dict(),
        message=msg,
    )


def place_order(
    db: Session,
    user: User,
    confirmation_id: str,
    confirm_high_value: bool = False,
) -> OrderOut:
    settings = get_settings()
    if not confirmation_id or not confirmation_id.strip():
        raise CommerceError(
            "CONFIRMATION_REQUIRED",
            "place_order requires a valid confirmation_id obtained from preview_order.",
        )

    conf = db.scalar(
        select(OrderConfirmation).where(
            OrderConfirmation.id == confirmation_id.strip(),
            OrderConfirmation.user_id == user.id,
        )
    )
    if conf is None:
        raise CommerceError(
            "INVALID_CONFIRMATION_ID",
            "Invalid confirmation_id or it does not belong to the authenticated user.",
        )
    if conf.used_at is not None:
        raise CommerceError(
            "CONFIRMATION_ALREADY_USED",
            "This confirmation_id has already been used. Call preview_order for a fresh confirmation_id.",
        )

    now = datetime.now(timezone.utc)
    exp = conf.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        raise CommerceError(
            "CONFIRMATION_EXPIRED",
            "confirmation_id has expired. Call preview_order again.",
        )

    rows = list(
        db.scalars(
            select(CartItem)
            .options(joinedload(CartItem.dish).joinedload(Dish.restaurant))
            .where(CartItem.user_id == user.id)
        ).all()
    )
    if not rows:
        raise CommerceError("EMPTY_CART", "Cart is empty. Cannot place order.")

    for row in rows:
        try:
            validate_dish_for_user(user, row.dish, row.dish.restaurant)
        except GuardrailViolationError as exc:
            raise CommerceError(exc.code, exc.message, status_code=400, details=exc.details) from exc

    cart = view_cart(db, user)
    if getattr(conf, "cart_version", None) not in (None, cart.cart_version) or _compute_cart_hash(cart, user) != conf.cart_hash:
        user.failed_checkout_attempts = (getattr(user, "failed_checkout_attempts", 0) or 0) + 1
        record_safety_audit(
            db,
            user_id=user.id,
            action="checkout",
            requested_item=conf.id,
            decision="BLOCK",
            reason_codes=["STALE_CONFIRMATION"],
            cart_version=cart.cart_version,
            commit=True,
        )
        raise CommerceError(
            "STALE_CONFIRMATION",
            "Cart contents changed after preview_order. Call preview_order again.",
        )

    if conf.total_amount != cart.total_amount:
        user.failed_checkout_attempts = (getattr(user, "failed_checkout_attempts", 0) or 0) + 1
        record_safety_audit(
            db,
            user_id=user.id,
            action="checkout",
            requested_item=conf.id,
            decision="BLOCK",
            reason_codes=["PRICE_CHANGED_AFTER_PREVIEW"],
            cart_version=cart.cart_version,
            details={"preview_total": conf.total_amount, "current_total": cart.total_amount},
            commit=True,
        )
        raise CommerceError(
            "PRICE_CHANGED_AFTER_PREVIEW",
            f"Your estimated total changed from ₹{conf.total_amount} to ₹{cart.total_amount}. Please review the updated order.",
        )

    if conf.eta_minutes != cart.eta_minutes:
        user.failed_checkout_attempts = (getattr(user, "failed_checkout_attempts", 0) or 0) + 1
        record_safety_audit(
            db,
            user_id=user.id,
            action="checkout",
            requested_item=conf.id,
            decision="BLOCK",
            reason_codes=["ETA_CHANGED_AFTER_PREVIEW"],
            cart_version=cart.cart_version,
            details={"preview_eta": conf.eta_minutes, "current_eta": cart.eta_minutes},
            commit=True,
        )
        raise CommerceError(
            "ETA_CHANGED_AFTER_PREVIEW",
            f"Estimated delivery time changed from {conf.eta_minutes} mins to {cart.eta_minutes} mins. Please preview again.",
        )

    if conf.requires_high_value_confirm and not confirm_high_value:
        user.failed_checkout_attempts = (getattr(user, "failed_checkout_attempts", 0) or 0) + 1
        record_safety_audit(
            db,
            user_id=user.id,
            action="checkout",
            requested_item=conf.id,
            decision="REQUIRE_USER_CONFIRMATION",
            reason_codes=["HIGH_VALUE_CONFIRMATION_REQUIRED"],
            cart_version=cart.cart_version,
            commit=True,
        )
        raise CommerceError(
            "HIGH_VALUE_CONFIRMATION_REQUIRED",
            f"Order total ₹{conf.total_amount} exceeds ₹{settings.high_value_threshold_inr}. "
            "Ask the user to confirm again and pass confirm_high_value=true.",
            details={"total_amount": conf.total_amount, "threshold": settings.high_value_threshold_inr},
        )

    # Atomically claim the single-use confirmation token to prevent concurrent double-order races
    claim_res = db.execute(
        update(OrderConfirmation)
        .where(
            OrderConfirmation.id == conf.id,
            OrderConfirmation.user_id == user.id,
            OrderConfirmation.used_at.is_(None),
        )
        .values(used_at=now)
    )
    if claim_res.rowcount != 1:
        db.rollback()
        raise CommerceError(
            "CONFIRMATION_ALREADY_USED",
            "This confirmation_id has already been used. Call preview_order for a fresh confirmation_id.",
        )

    order_id = f"ORD-{secrets.token_hex(3).upper()}"
    order = Order(
        id=order_id,
        user_id=user.id,
        confirmation_id=conf.id,
        status="PLACED",
        total_amount=cart.total_amount,
        eta_minutes=cart.eta_minutes,
        delivery_address=user.address,
        city=user.city,
        items_snapshot=conf.items_snapshot,
    )
    db.add(order)
    db.flush()

    event = OrderEvent(order_id=order.id, status="PLACED", note=STATUS_NOTES["PLACED"])
    db.add(event)

    user.failed_checkout_attempts = 0
    record_safety_audit(
        db,
        user_id=user.id,
        action="checkout",
        requested_item=order.id,
        decision="ALLOW",
        reason_codes=["CHECKOUT_VERIFIED"],
        cart_version=cart.cart_version,
        order_id=order.id,
    )

    for row in rows:
        db.delete(row)
    db.commit()
    db.refresh(order)

    broker.publish(
        user.id,
        {
            "type": "order_status",
            "order_id": order.id,
            "status": "PLACED",
            "note": event.note,
            "eta_minutes": order.eta_minutes,
            "timestamp": event.created_at.isoformat(),
        },
    )
    return _order_to_out(order)


def _order_to_out(order: Order) -> OrderOut:
    return OrderOut(
        order_id=order.id,
        status=order.status,
        total_amount=order.total_amount,
        eta_minutes=order.eta_minutes,
        delivery_address=order.delivery_address,
        city=order.city,
        items=list(order.items_snapshot or []),
        events=[
            OrderEventOut(status=e.status, note=e.note, created_at=e.created_at)
            for e in order.events
        ],
        created_at=order.created_at,
        updated_at=order.updated_at,
    )


def track_order(db: Session, user: User, order_id: str | None = None) -> OrderOut:
    stmt = select(Order).options(joinedload(Order.events)).where(Order.user_id == user.id)
    if order_id:
        stmt = stmt.where(Order.id == order_id.strip().upper())
    else:
        stmt = stmt.order_by(Order.created_at.desc())
    order = db.scalars(stmt).first()
    if order is None:
        raise CommerceError("ORDER_NOT_FOUND", "Order not found for this user.", status_code=404)
    return _order_to_out(order)


def list_orders(db: Session, user: User, limit: int = 20) -> list[OrderOut]:
    orders = list(
        db.scalars(
            select(Order)
            .options(joinedload(Order.events))
            .where(Order.user_id == user.id)
            .order_by(Order.created_at.desc())
            .limit(limit)
        ).unique().all()
    )
    return [_order_to_out(o) for o in orders]


def cancel_order(db: Session, user: User, order_id: str) -> CancelOrderOut:
    order = db.scalar(
        select(Order)
        .options(joinedload(Order.events))
        .where(Order.id == order_id.strip().upper(), Order.user_id == user.id)
    )
    if order is None:
        raise CommerceError("ORDER_NOT_FOUND", f"Order {order_id} not found.", status_code=404)

    if order.status == "CANCELLED":
        return CancelOrderOut(
            order_id=order.id,
            status=order.status,
            cancelled=False,
            message="Order is already cancelled.",
        )
    if order.status in ("OUT_FOR_DELIVERY", "DELIVERED") or order.status in TERMINAL_STATUSES:
        raise CommerceError(
            "CANNOT_CANCEL_ORDER",
            f"Cannot cancel order {order.id} because it is already {order.status}.",
        )

    order.status = "CANCELLED"
    order.updated_at = datetime.now(timezone.utc)
    event = OrderEvent(order_id=order.id, status="CANCELLED", note=STATUS_NOTES["CANCELLED"])
    db.add(event)
    db.commit()
    broker.publish(
        user.id,
        {
            "type": "order_status",
            "order_id": order.id,
            "status": "CANCELLED",
            "note": event.note,
            "eta_minutes": 0,
            "timestamp": event.created_at.isoformat(),
        },
    )
    return CancelOrderOut(
        order_id=order.id,
        status="CANCELLED",
        cancelled=True,
        message=f"Order {order.id} has been cancelled.",
    )


def get_user_usuals(db: Session, user: User) -> dict[str, Any]:
    """Preference memory (G2): summarize top past safe dishes and favorite restaurants."""
    orders = list(
        db.scalars(
            select(Order)
            .where(Order.user_id == user.id, Order.status != "CANCELLED")
            .order_by(Order.created_at.desc())
            .limit(20)
        ).all()
    )
    if not orders:
        return {"has_history": False, "usual_dishes": [], "favorite_restaurants": []}

    dish_counts: Counter[str] = Counter()
    rest_counts: Counter[str] = Counter()
    dish_meta: dict[str, dict[str, Any]] = {}

    for o in orders:
        for item in o.items_snapshot or []:
            did = item.get("dish_id")
            rid = item.get("restaurant_id")
            qty = int(item.get("quantity", 1))
            if did:
                dish_counts[did] += qty
                dish_meta[did] = item
            if rid:
                rest_counts[rid] += qty

    usual_dishes: list[dict[str, Any]] = []
    for did, count in dish_counts.most_common(5):
        dish = db.scalar(select(Dish).options(joinedload(Dish.restaurant)).where(Dish.id == did))
        if dish and dish.restaurant:
            safe, _ = evaluate_dish_safety(user, dish, dish.restaurant)
            if safe:
                usual_dishes.append(
                    {
                        "dish_id": dish.id,
                        "dish_name": dish.name,
                        "restaurant_id": dish.restaurant_id,
                        "restaurant_name": dish.restaurant.name,
                        "price": dish.price,
                        "order_count": count,
                    }
                )

    fav_restaurants = []
    for rid, count in rest_counts.most_common(3):
        rest = db.get(Restaurant, rid)
        if rest:
            fav_restaurants.append(
                {
                    "restaurant_id": rest.id,
                    "restaurant_name": rest.name,
                    "cuisine": rest.cuisine,
                    "order_count": count,
                }
            )

    return {
        "has_history": bool(usual_dishes),
        "usual_dishes": usual_dishes,
        "favorite_restaurants": fav_restaurants,
    }
