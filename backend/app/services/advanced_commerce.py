"""Phase 4 & Bonus Commerce Intelligence: Smart Basket Optimizer, Recovery, Drift, Preference Learning, Analytics, Map & Menu Matching."""

from __future__ import annotations

from collections import Counter
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, joinedload

from app.models import Dish, Order, Restaurant, User, UserPreferenceSignal
from app.services.commerce import compute_travel_minutes, view_cart
from app.services.guardrails import check_allergens_allowed, check_diet_allowed, sanitize_untrusted_text
from app.services.intelligence import ConstraintLedger, build_recommendation_explanation, score_candidate
from app.services.safety import CROSS_CONTACT_WARNING


def optimize_basket(
    db: Session,
    user: User,
    *,
    num_people: int = 3,
    max_budget: int = 700,
    ranking_mode: str = "balanced",
    cuisine: str | None = None,
) -> dict[str, Any]:
    """Find the best single-restaurant basket for N people within budget, respecting all safety rules."""
    ledger = ConstraintLedger.from_user_and_dict(user, {"budget": max_budget, "preferences": {"cuisine": cuisine, "ranking_mode": ranking_mode}})
    restaurants = list(
        db.scalars(
            select(Restaurant)
            .options(joinedload(Restaurant.dishes))
            .where(Restaurant.city.ilike(user.city), Restaurant.is_open.is_(True))
        ).unique().all()
    )

    best_options: list[dict[str, Any]] = []
    for rest in restaurants:
        if cuisine and cuisine.lower() not in rest.cuisine.lower():
            continue
        dist_km, travel_min = compute_travel_minutes(user, rest)
        safe_dishes = [
            d for d in rest.dishes
            if check_diet_allowed(user.diet, d)[0] and check_allergens_allowed(user.allergens, d)[0]
        ]
        if not safe_dishes:
            continue

        # Sort safe dishes by score/price ratio
        scored = []
        for d in safe_dishes:
            eta = d.prep_minutes + travel_min
            sc, breakdown = score_candidate(rest, d, eta, ledger, mode=ranking_mode)
            scored.append((sc, d, eta, breakdown))
        scored.sort(key=lambda x: (x[1].price, -x[0]))

        # Greedy diverse selection of num_people items within max_budget
        chosen: list[dict[str, Any]] = []
        total_cost = 0
        max_eta = 0
        idx = 0
        while len(chosen) < num_people and scored:
            sc, d, eta, breakdown = scored[idx % len(scored)]
            if total_cost + d.price <= max_budget:
                chosen.append(
                    {
                        "dish_id": d.id,
                        "dish_name": d.name,
                        "price": d.price,
                        "veg_type": d.veg_type,
                        "spice_level": d.spice_level,
                        "eta_minutes": eta,
                        "score": sc,
                    }
                )
                total_cost += d.price
                max_eta = max(max_eta, eta)
            idx += 1
            if idx >= len(scored) * 3 and len(chosen) == 0:
                break
            if idx >= num_people * 4:
                break

        if len(chosen) == num_people and total_cost <= max_budget:
            avg_score = round(sum(c["score"] for c in chosen) / len(chosen), 4)
            best_options.append(
                {
                    "restaurant_id": rest.id,
                    "restaurant_name": rest.name,
                    "cuisine": rest.cuisine,
                    "rating": rest.rating,
                    "distance_km": dist_km,
                    "eta_minutes": max_eta,
                    "total_cost": total_cost,
                    "budget_remaining": max_budget - total_cost,
                    "num_people": num_people,
                    "score": avg_score,
                    "items": chosen,
                    "explanation": (
                        f"Selected {rest.name} ({rest.rating:.1f}★, ETA {max_eta} min) for {num_people} people "
                        f"at ₹{total_cost} (within ₹{max_budget} budget), satisfying {user.diet} diet. {CROSS_CONTACT_WARNING}"
                    ),
                }
            )

    best_options.sort(key=lambda o: (-o["score"], o["total_cost"], o["eta_minutes"]))
    return {
        "feasible": len(best_options) > 0,
        "num_people": num_people,
        "max_budget": max_budget,
        "city": user.city,
        "recommendations": best_options[:5],
    }


def recover_unavailable_order(
    db: Session,
    user: User,
    *,
    unavailable_restaurant_id: str | None = None,
    unavailable_dish_id: str | None = None,
) -> dict[str, Any]:
    """Find equivalent open restaurants & safe dishes when a restaurant closes or dish becomes unavailable."""
    target_cuisine: str | None = None
    target_dish_name: str | None = None
    target_price: int = user.budget

    if unavailable_restaurant_id:
        old_rest = db.get(Restaurant, unavailable_restaurant_id.strip().upper())
        if old_rest:
            target_cuisine = old_rest.cuisine
    if unavailable_dish_id:
        old_dish = db.get(Dish, unavailable_dish_id.strip().upper())
        if old_dish:
            target_dish_name = old_dish.name
            target_price = max(old_dish.price + 80, user.budget)
            if not target_cuisine and old_dish.restaurant:
                target_cuisine = old_dish.restaurant.cuisine

    open_rests = list(
        db.scalars(
            select(Restaurant)
            .options(joinedload(Restaurant.dishes))
            .where(Restaurant.city.ilike(user.city), Restaurant.is_open.is_(True))
        ).unique().all()
    )

    alternatives: list[dict[str, Any]] = []
    ledger = ConstraintLedger.from_user_and_dict(user, {"budget": target_price, "preferences": {"cuisine": target_cuisine}})
    for rest in open_rests:
        if unavailable_restaurant_id and rest.id == unavailable_restaurant_id.strip().upper():
            continue
        if target_cuisine and target_cuisine.lower() not in rest.cuisine.lower():
            continue
        _, travel_min = compute_travel_minutes(user, rest)
        for dish in rest.dishes:
            if not (check_diet_allowed(user.diet, dish)[0] and check_allergens_allowed(user.allergens, dish)[0]):
                continue
            if dish.price > target_price:
                continue
            eta = dish.prep_minutes + travel_min
            sc, _ = score_candidate(rest, dish, eta, ledger)
            if target_dish_name and any(w in dish.name.lower() for w in target_dish_name.lower().split() if len(w) >= 3):
                sc += 0.25
            alternatives.append(
                {
                    "restaurant_id": rest.id,
                    "restaurant_name": rest.name,
                    "cuisine": rest.cuisine,
                    "dish_id": dish.id,
                    "dish_name": dish.name,
                    "price": dish.price,
                    "eta_minutes": eta,
                    "rating": dish.rating,
                    "score": round(sc, 4),
                    "explanation": build_recommendation_explanation(user, rest, dish, eta),
                }
            )

    alternatives.sort(key=lambda x: (-x["score"], x["price"]))
    return {
        "recovered": len(alternatives) > 0,
        "reason": "Selected restaurant closed or item unavailable; fresh user confirmation required before ordering.",
        "alternatives": alternatives[:5],
        "requires_fresh_confirmation": True,
    }


def detect_price_and_eta_drift(
    db: Session,
    user: User,
    *,
    initial_total: int,
    initial_eta: int,
) -> dict[str, Any]:
    cart = view_cart(db, user)
    price_diff = cart.total_amount - initial_total
    eta_diff = cart.eta_minutes - initial_eta
    messages: list[str] = []
    if price_diff != 0:
        direction = "increased" if price_diff > 0 else "decreased"
        messages.append(
            f"Your estimated total {direction} from ₹{initial_total} to ₹{cart.total_amount}. Please review the updated order."
        )
    if eta_diff != 0:
        direction = "increased" if eta_diff > 0 else "decreased"
        messages.append(f"Estimated delivery time {direction} from {initial_eta} mins to {cart.eta_minutes} mins.")
    return {
        "changed": price_diff != 0 or eta_diff != 0,
        "initial_total": initial_total,
        "current_total": cart.total_amount,
        "price_delta": price_diff,
        "initial_eta": initial_eta,
        "current_eta": cart.eta_minutes,
        "eta_delta": eta_diff,
        "messages": messages,
    }


def record_preference_signal(
    db: Session,
    user: User,
    *,
    signal_type: str,
    cuisine: str | None = None,
    dish_name: str | None = None,
    spice_level: int | None = None,
    price: int | None = None,
) -> dict[str, Any]:
    weight = 1.5 if signal_type == "ordered" else (1.0 if signal_type == "accepted" else -0.8)
    sig = UserPreferenceSignal(
        user_id=user.id,
        signal_type=signal_type,
        cuisine=cuisine,
        dish_name=dish_name,
        spice_level=spice_level,
        price=price,
        weight=weight,
    )
    db.add(sig)
    db.commit()
    return {"recorded": True, "id": sig.id, "signal_type": signal_type}


def get_learned_preferences(db: Session, user: User) -> dict[str, Any]:
    signals = db.scalars(
        select(UserPreferenceSignal).where(UserPreferenceSignal.user_id == user.id)
    ).all()
    cuisine_scores: Counter[str] = Counter()
    spice_vals: list[int] = []
    price_vals: list[int] = []
    for s in signals:
        if s.cuisine:
            cuisine_scores[s.cuisine] += s.weight
        if s.weight > 0 and s.spice_level is not None:
            spice_vals.append(s.spice_level)
        if s.weight > 0 and s.price is not None:
            price_vals.append(s.price)

    return {
        "user_id": user.id,
        "signal_count": len(signals),
        "preferred_cuisines": [{"cuisine": k, "score": round(v, 2)} for k, v in cuisine_scores.most_common(5)],
        "avg_preferred_spice": round(sum(spice_vals) / len(spice_vals), 2) if spice_vals else None,
        "avg_preferred_price": round(sum(price_vals) / len(price_vals), 2) if price_vals else None,
    }


def reset_learned_preferences(db: Session, user: User) -> dict[str, Any]:
    db.execute(delete(UserPreferenceSignal).where(UserPreferenceSignal.user_id == user.id))
    db.commit()
    return {"reset": True, "user_id": user.id}


def compare_dishes_across_restaurants(db: Session, user: User, query: str, limit: int = 10) -> dict[str, Any]:
    q = query.strip().lower()
    rests = list(
        db.scalars(
            select(Restaurant)
            .options(joinedload(Restaurant.dishes))
            .where(Restaurant.city.ilike(user.city), Restaurant.is_open.is_(True))
        ).unique().all()
    )
    matches: list[dict[str, Any]] = []
    for rest in rests:
        _, travel_min = compute_travel_minutes(user, rest)
        for dish in rest.dishes:
            if q and q not in dish.name.lower():
                continue
            if not (check_diet_allowed(user.diet, dish)[0] and check_allergens_allowed(user.allergens, dish)[0]):
                continue
            eta = dish.prep_minutes + travel_min
            matches.append(
                {
                    "dish_id": dish.id,
                    "dish_name": dish.name,
                    "restaurant_id": rest.id,
                    "restaurant_name": rest.name,
                    "cuisine": rest.cuisine,
                    "price": dish.price,
                    "rating": dish.rating,
                    "restaurant_rating": rest.rating,
                    "eta_minutes": eta,
                    "spice_level": dish.spice_level,
                    "within_budget": dish.price <= user.budget,
                }
            )
    matches.sort(key=lambda m: (m["price"], m["eta_minutes"], -m["rating"]))
    return {"query": query, "city": user.city, "total": len(matches), "comparisons": matches[:limit]}


def match_menu_image_items(
    db: Session,
    user: User,
    extracted_items: list[dict[str, Any]],
) -> dict[str, Any]:
    """Match OCR/vision-extracted menu dish names against verified Twiggy catalogue before adding anything."""
    rests = list(
        db.scalars(
            select(Restaurant)
            .options(joinedload(Restaurant.dishes))
            .where(Restaurant.city.ilike(user.city), Restaurant.is_open.is_(True))
        ).unique().all()
    )
    all_dishes = [(r, d) for r in rests for d in r.dishes]

    matched_results: list[dict[str, Any]] = []
    for raw in extracted_items:
        name = str(raw.get("name") or "").strip().lower()
        if not name:
            continue
        tokens = [t for t in name.split() if len(t) >= 3]
        best = None
        for r, d in all_dishes:
            d_low = d.name.lower()
            if name in d_low or (tokens and all(t in d_low for t in tokens)):
                safe = check_diet_allowed(user.diet, d)[0] and check_allergens_allowed(user.allergens, d)[0]
                best = {
                    "extracted_name": raw.get("name"),
                    "extracted_price": raw.get("price"),
                    "matched_dish_id": d.id,
                    "matched_dish_name": d.name,
                    "restaurant_id": r.id,
                    "restaurant_name": r.name,
                    "catalogue_price": d.price,
                    "is_safe_for_user": safe,
                }
                if safe:
                    break
        matched_results.append(
            best
            or {
                "extracted_name": raw.get("name"),
                "extracted_price": raw.get("price"),
                "matched_dish_id": None,
                "is_safe_for_user": False,
            }
        )
    return {"matched_count": sum(1 for m in matched_results if m.get("matched_dish_id")), "items": matched_results}


def get_personal_analytics(db: Session, user: User) -> dict[str, Any]:
    orders = db.scalars(select(Order).where(Order.user_id == user.id).order_by(Order.created_at.desc())).all()
    total_spend = sum(o.total_amount for o in orders if o.status != "CANCELLED")
    active_orders = [o for o in orders if o.status != "CANCELLED"]
    avg_eta = round(sum(o.eta_minutes for o in active_orders) / len(active_orders), 1) if active_orders else 0.0

    rest_ids = {item.get("restaurant_id") for o in active_orders for item in (o.items_snapshot or []) if item.get("restaurant_id")}
    cuisine_counts: Counter[str] = Counter()
    if rest_ids:
        rests = db.scalars(select(Restaurant).where(Restaurant.id.in_(rest_ids))).all()
        rest_map = {r.id: r.cuisine for r in rests}
        for o in active_orders:
            for item in (o.items_snapshot or []):
                c = rest_map.get(item.get("restaurant_id"))
                if c:
                    cuisine_counts[c] += item.get("quantity", 1)

    return {
        "user_id": user.id,
        "total_orders": len(orders),
        "completed_or_active_orders": len(active_orders),
        "cancelled_orders": len(orders) - len(active_orders),
        "total_spend_inr": total_spend,
        "avg_order_value_inr": round(total_spend / len(active_orders), 1) if active_orders else 0.0,
        "avg_eta_minutes": avg_eta,
        "favorite_cuisines": [{"cuisine": k, "items_ordered": v} for k, v in cuisine_counts.most_common(5)],
        "recent_orders": [
            {
                "order_id": o.id,
                "status": o.status,
                "total_amount": o.total_amount,
                "eta_minutes": o.eta_minutes,
                "created_at": o.created_at.isoformat(),
            }
            for o in orders[:10]
        ],
    }


def get_map_restaurants(db: Session, user: User, open_only: bool = True) -> dict[str, Any]:
    stmt = select(Restaurant).where(Restaurant.city.ilike(user.city))
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    rests = db.scalars(stmt).all()
    points = []
    for r in rests:
        dist_km, travel_min = compute_travel_minutes(user, r)
        clean_desc, _ = sanitize_untrusted_text(r.description)
        points.append(
            {
                "id": r.id,
                "name": r.name,
                "cuisine": r.cuisine,
                "description": clean_desc,
                "lat": r.lat,
                "lng": r.lng,
                "rating": r.rating,
                "is_open": r.is_open,
                "distance_km": dist_km,
                "travel_minutes": travel_min,
                "estimated_eta_minutes": travel_min + 15,
            }
        )
    points.sort(key=lambda p: p["distance_km"])
    return {
        "city": user.city,
        "user_location": {"lat": user.lat, "lng": user.lng, "address": user.address},
        "restaurants": points,
    }


def get_proactive_notifications(db: Session, user: User) -> dict[str, Any]:
    if not getattr(user, "proactive_opt_in", False):
        return {
            "opted_in": False,
            "notifications": [],
            "message": "Enable proactive notifications in your profile to receive order progress and personalized alerts.",
        }
    orders = db.scalars(
        select(Order).where(Order.user_id == user.id).order_by(Order.created_at.desc()).limit(3)
    ).all()
    notes: list[dict[str, Any]] = []
    for o in orders:
        if o.status not in ("DELIVERED", "CANCELLED"):
            notes.append(
                {
                    "type": "order_progress",
                    "order_id": o.id,
                    "message": f"Order {o.id} is currently {o.status} (ETA ~{o.eta_minutes} mins).",
                }
            )
    prefs = get_learned_preferences(db, user)
    if prefs["preferred_cuisines"]:
        top_c = prefs["preferred_cuisines"][0]["cuisine"]
        notes.append(
            {
                "type": "saved_preference",
                "message": f"Top {top_c} kitchens in {user.city} are open now within your ₹{user.budget} budget.",
            }
        )
    return {"opted_in": True, "notifications": notes}
