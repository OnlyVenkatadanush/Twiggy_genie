"""Centralized Safety Policy Engine, Allergen Confidence, Order Risk Engine, and Safety Audit Trail."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Dish, OrderConfirmation, Restaurant, SafetyAuditLog, User
from app.services.guardrails import (
    check_allergens_allowed,
    check_diet_allowed,
    normalize_allergens,
    normalize_diet,
)

CROSS_CONTACT_WARNING = (
    "Catalogue information does not establish that cross-contact is impossible. "
    "Confirm with the restaurant before ordering if you have a serious allergy."
)


@dataclass
class AllergenAssessment:
    status: str  # KNOWN_PRESENT | EXPLICITLY_ABSENT | UNKNOWN
    user_allergens_checked: list[str] = field(default_factory=list)
    matched_allergens: list[str] = field(default_factory=list)
    cross_contact_status: str = "CROSS_CONTACT_UNKNOWN"
    warning: str = CROSS_CONTACT_WARNING

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def assess_allergen_transparency(user_allergens: Iterable[str] | None, dish: Dish) -> AllergenAssessment:
    """Distinguish known present, explicitly absent in catalogue, and unknown cross-contact."""
    u_list = normalize_allergens(user_allergens)
    raw_tags = dish.allergens
    if raw_tags is None:
        return AllergenAssessment(
            status="UNKNOWN",
            user_allergens_checked=u_list,
            matched_allergens=[],
            cross_contact_status="CROSS_CONTACT_UNKNOWN",
            warning=CROSS_CONTACT_WARNING,
        )

    ok, matched = check_allergens_allowed(u_list, dish)
    if not ok:
        return AllergenAssessment(
            status="KNOWN_PRESENT",
            user_allergens_checked=u_list,
            matched_allergens=matched,
            cross_contact_status="CROSS_CONTACT_UNKNOWN",
            warning=CROSS_CONTACT_WARNING,
        )

    # Even when catalogue lists allergens=[] (or non-matching tags), cross-contact remains unknown
    return AllergenAssessment(
        status="EXPLICITLY_ABSENT" if len(raw_tags) > 0 or not u_list else "EXPLICITLY_ABSENT",
        user_allergens_checked=u_list,
        matched_allergens=[],
        cross_contact_status="CROSS_CONTACT_UNKNOWN",
        warning=CROSS_CONTACT_WARNING,
    )


@dataclass
class PolicyDecision:
    allowed: bool
    decision: str  # ALLOW | BLOCK | REQUIRE_CLARIFICATION | REQUIRE_USER_CONFIRMATION
    reason_codes: list[str] = field(default_factory=list)
    requires_clarification: bool = False
    message: str = ""
    details: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class RiskAssessment:
    risk_score: int
    risk_level: str  # LOW | MEDIUM | HIGH
    signals: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def record_safety_audit(
    db: Session,
    *,
    user_id: str,
    action: str,
    requested_item: str,
    decision: str,
    reason_codes: list[str],
    cart_version: int | None = None,
    order_id: str | None = None,
    correlation_id: str | None = None,
    details: dict[str, Any] | None = None,
    commit: bool = False,
) -> SafetyAuditLog:
    entry = SafetyAuditLog(
        user_id=user_id,
        action=action,
        requested_item=requested_item[:255],
        decision=decision,
        reason_codes=reason_codes,
        cart_version=cart_version,
        order_id=order_id,
        correlation_id=correlation_id,
        details=details or {},
    )
    db.add(entry)
    if commit:
        db.commit()
    return entry


class SafetyPolicyEngine:
    """Centralized deterministic policy evaluator across search, menu, cart, group, preview, checkout."""

    @staticmethod
    def evaluate_dish_operation(
        db: Session | None,
        user: User,
        action: str,
        dish: Dish,
        restaurant: Restaurant,
        *,
        quantity: int = 1,
        cart_version: int | None = None,
        correlation_id: str | None = None,
        audit: bool = True,
    ) -> PolicyDecision:
        reason_codes: list[str] = []
        messages: list[str] = []
        details: dict[str, Any] = {
            "dish_id": dish.id,
            "restaurant_id": restaurant.id,
            "user_diet": normalize_diet(user.diet),
            "quantity": quantity,
        }

        if not restaurant.is_open:
            reason_codes.append("RESTAURANT_CLOSED")
            messages.append(f"Restaurant {restaurant.name} ({restaurant.id}) is currently closed.")

        diet_ok, diet_reason = check_diet_allowed(user.diet, dish)
        if not diet_ok:
            reason_codes.append("DIET_CONFLICT")
            messages.append(f"Blocked {dish.name} ({dish.id}): {diet_reason}.")

        allergen_assess = assess_allergen_transparency(user.allergens, dish)
        details["allergen_assessment"] = allergen_assess.to_dict()
        if allergen_assess.status == "KNOWN_PRESENT":
            reason_codes.append("ALLERGEN_CONFLICT")
            messages.append(
                f"Blocked {dish.name} ({dish.id}): contains allergen(s) {', '.join(allergen_assess.matched_allergens)}."
            )
        elif allergen_assess.status == "UNKNOWN" and normalize_allergens(user.allergens):
            reason_codes.append("ALLERGEN_UNKNOWN")
            messages.append(
                f"Blocked {dish.name} ({dish.id}): allergen data is unknown for a user with declared allergies."
            )

        if quantity < 1 or quantity > 50:
            reason_codes.append("INVALID_QUANTITY")
            messages.append("Quantity must be between 1 and 50.")

        allowed = len(reason_codes) == 0
        decision = "ALLOW" if allowed else "BLOCK"
        if allowed and not reason_codes:
            reason_codes = ["POLICY_PASSED"]

        result = PolicyDecision(
            allowed=allowed,
            decision=decision,
            reason_codes=reason_codes,
            requires_clarification=False,
            message=" ".join(messages) if messages else "Allowed by safety policy.",
            details=details,
        )
        if audit and db is not None:
            record_safety_audit(
                db,
                user_id=user.id,
                action=action,
                requested_item=f"{dish.id}:{dish.name}",
                decision=result.decision,
                reason_codes=result.reason_codes,
                cart_version=cart_version if cart_version is not None else getattr(user, "cart_version", 1),
                correlation_id=correlation_id,
                details=result.details,
                commit=not allowed,
            )
        return result


class OrderRiskEngine:
    """Evaluates checkout risk signals without ever bypassing mandatory safety checks."""

    @staticmethod
    def assess_checkout_risk(
        db: Session,
        user: User,
        *,
        total_amount: int,
        item_count: int,
        max_item_qty: int,
        confirmation: OrderConfirmation | None = None,
        current_eta: int | None = None,
        restaurant_closed: bool = False,
    ) -> RiskAssessment:
        settings = get_settings()
        signals: list[str] = []
        score = 0

        if total_amount > settings.high_value_threshold_inr:
            signals.append("HIGH_VALUE_BASKET")
            score += 30
        if max_item_qty >= 10 or item_count >= 15:
            signals.append("UNUSUAL_QUANTITY")
            score += 20
        if getattr(user, "failed_checkout_attempts", 0) >= 3:
            signals.append("REPEATED_FAILED_CHECKOUTS")
            score += 20
        if restaurant_closed:
            signals.append("RESTAURANT_STATUS_CHANGED")
            score += 40

        if confirmation is not None:
            if getattr(confirmation, "cart_version", None) not in (None, getattr(user, "cart_version", 1)):
                signals.append("STALE_CART")
                score += 35
            if confirmation.total_amount != total_amount:
                signals.append("PRICE_CHANGED")
                score += 25
            if current_eta is not None and confirmation.eta_minutes != current_eta:
                signals.append("ETA_CHANGED")
                score += 10
            exp = confirmation.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp < datetime.now(timezone.utc):
                signals.append("EXPIRED_CONFIRMATION")
                score += 40

        level = "HIGH" if score >= 50 else ("MEDIUM" if score >= 25 else "LOW")
        return RiskAssessment(risk_score=min(score, 100), risk_level=level, signals=signals)


def list_safety_audit_logs(db: Session, user_id: str, limit: int = 50) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(SafetyAuditLog)
        .where(SafetyAuditLog.user_id == user_id)
        .order_by(SafetyAuditLog.created_at.desc())
        .limit(limit)
    ).all()
    return [
        {
            "id": r.id,
            "user_id": r.user_id,
            "action": r.action,
            "requested_item": r.requested_item,
            "decision": r.decision,
            "reason_codes": list(r.reason_codes or []),
            "cart_version": r.cart_version,
            "order_id": r.order_id,
            "correlation_id": r.correlation_id,
            "details": r.details or {},
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
