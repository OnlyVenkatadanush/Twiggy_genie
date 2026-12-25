"""Genie Intelligence Layer: Constraint Ledger, Intent Classifier, Conflict Resolver, Multi-Objective Ranking & Explanations."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
import re
from typing import Any

from sqlalchemy.orm import Session

from app.models import Dish, Restaurant, User
from app.services.guardrails import (
    check_allergens_allowed,
    check_diet_allowed,
    normalize_allergens,
    normalize_diet,
)
from app.services.safety import CROSS_CONTACT_WARNING

RANKING_WEIGHT_PRESETS: dict[str, dict[str, float]] = {
    "balanced": {"S": 0.25, "E": 0.20, "P": 0.20, "R": 0.20, "M": 0.15},
    "fastest": {"S": 0.15, "E": 0.45, "P": 0.10, "R": 0.15, "M": 0.15},
    "best_rated": {"S": 0.15, "E": 0.10, "P": 0.10, "R": 0.45, "M": 0.20},
    "budget_friendly": {"S": 0.15, "E": 0.15, "P": 0.45, "R": 0.10, "M": 0.15},
    "preference_match": {"S": 0.45, "E": 0.15, "P": 0.15, "R": 0.10, "M": 0.15},
}

_NONVEG_WORDS = ("chicken", "mutton", "fish", "prawn", "shrimp", "crab", "meat", "keema", "lamb", "beef", "pork")
_EGG_WORDS = ("egg", "omelette", "bhurji", "anda")

_CUISINE_MAP = {
    "south indian": "South Indian",
    "dosa": "South Indian",
    "idli": "South Indian",
    "vada": "South Indian",
    "uttapam": "South Indian",
    "north indian": "North Indian",
    "paneer": "North Indian",
    "paratha": "North Indian",
    "chole": "North Indian",
    "biryani": "Biryani",
    "chinese": "Chinese",
    "fried rice": "Chinese",
    "noodles": "Chinese",
    "manchurian": "Chinese",
    "seafood": "Seafood",
    "pizza": "Italian",
    "pasta": "Italian",
    "burger": "Fast Food",
}

_ALLERGEN_EXTRACT = {
    "peanut": "peanut",
    "peanuts": "peanut",
    "groundnut": "peanut",
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "gluten": "gluten",
    "wheat": "gluten",
    "soy": "soy",
    "soya": "soy",
    "shellfish": "shellfish",
    "prawn": "shellfish",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "almond": "tree_nut",
    "cashew": "tree_nut",
    "egg": "egg",
    "eggs": "egg",
}


@dataclass
class ConstraintLedger:
    diet: str = "veg"
    allergens: list[str] = field(default_factory=list)
    budget: int | None = None
    max_eta: int | None = None
    preferences: dict[str, Any] = field(
        default_factory=lambda: {
            "spice_level": None,  # "mild" | "medium" | "high"
            "cuisine": None,
            "query": None,
            "min_rating": None,
            "ranking_mode": "balanced",
            "veg_only": False,
        }
    )
    hard_constraints: list[str] = field(default_factory=lambda: ["diet", "allergens", "budget", "max_eta"])

    @classmethod
    def from_user_and_dict(cls, user: User, data: dict[str, Any] | None) -> "ConstraintLedger":
        base_prefs = {
            "spice_level": None,
            "cuisine": None,
            "query": None,
            "min_rating": None,
            "ranking_mode": "balanced",
            "veg_only": False,
        }
        if not data:
            return cls(
                diet=normalize_diet(user.diet),
                allergens=normalize_allergens(user.allergens),
                budget=user.budget,
                max_eta=None,
                preferences=base_prefs,
            )
        prefs = dict(base_prefs)
        prefs.update(data.get("preferences") or {})
        return cls(
            diet=normalize_diet(data.get("diet") or user.diet),
            allergens=normalize_allergens(data.get("allergens") if data.get("allergens") is not None else user.allergens),
            budget=data.get("budget") if data.get("budget") is not None else user.budget,
            max_eta=data.get("max_eta"),
            preferences=prefs,
            hard_constraints=list(data.get("hard_constraints") or ["diet", "allergens", "budget", "max_eta"]),
        )

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def update_ledger_from_message(ledger: ConstraintLedger, user: User, message: str) -> ConstraintLedger:
    """Incrementally update active constraints across conversation turns without dropping prior hard limits."""
    text = (message or "").strip()
    low = text.lower()

    # Always anchor safety diet & user profile allergens (can add session allergens, never weaken profile safety)
    ledger.diet = normalize_diet(user.diet)
    merged_allergens = set(normalize_allergens(user.allergens)) | set(normalize_allergens(ledger.allergens))

    for word, canonical in _ALLERGEN_EXTRACT.items():
        if re.search(rf"\b(?:no|without|avoid|allergic to|allergy to)\s+{re.escape(word)}\b", low):
            merged_allergens.add(canonical)
    ledger.allergens = sorted(merged_allergens)

    # Budget extraction ("under 300", "below ₹400", "within 500", "budget 350")
    m_budget = re.search(r"(?:under|below|within|max|budget(?:\s+of)?|<=?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})\b", low)
    if m_budget:
        ledger.budget = int(m_budget.group(1))

    # ETA extraction ("within 30 min", "under 25 mins", "in 20 minutes")
    m_eta = re.search(r"(?:within|under|in|max)\s+(\d{1,3})\s*(?:min|mins|minute|minutes)\b", low)
    if m_eta:
        ledger.max_eta = int(m_eta.group(1))

    # Spice preference update (supports multi-turn override: "spicy" -> "less spicy" / "mild")
    if any(p in low for p in ("less spicy", "not spicy", "mild", "low spice", "kam mirch", "kam teekha")):
        ledger.preferences["spice_level"] = "mild"
    elif any(p in low for p in ("medium spice", "moderately spicy")):
        ledger.preferences["spice_level"] = "medium"
    elif any(p in low for p in ("spicy", "extra spicy", "hot", "teekha", "mirchi", "masaledar")):
        ledger.preferences["spice_level"] = "high"

    # Ranking mode
    if any(p in low for p in ("fastest", "quickest", "asap", "jaldi")):
        ledger.preferences["ranking_mode"] = "fastest"
    elif any(p in low for p in ("best rated", "top rated", "highest rated")):
        ledger.preferences["ranking_mode"] = "best_rated"
    elif any(p in low for p in ("cheapest", "budget friendly", "lowest price", "sasta")):
        ledger.preferences["ranking_mode"] = "budget_friendly"

    # Cuisine
    for kw, cuisine_name in _CUISINE_MAP.items():
        if re.search(rf"\b{re.escape(kw)}\b", low):
            ledger.preferences["cuisine"] = cuisine_name
            break

    # Veg-only toggle
    if re.search(r"\b(?:veg only|only veg|pure veg|vegetarian)\b", low):
        ledger.preferences["veg_only"] = True

    return ledger


@dataclass
class IntentResult:
    intent: str  # specific_dish | broad_cuisine | vague | relative_cart_edit | substitution | confirmation | cancellation | group_budget | unsupported
    confidence: float
    ambiguous: bool
    recommended_action: str
    clarification_reason: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def classify_intent(
    message: str,
    *,
    has_cart: bool = False,
    awaiting_confirmation: bool = False,
) -> IntentResult:
    low = (message or "").strip().lower()
    if not low:
        return IntentResult("vague", 0.2, True, "clarify", "Empty request")

    if any(p in low for p in ("cancel my order", "cancel order", "order cancel")):
        return IntentResult("cancellation", 0.94, False, "inspect_order")

    if awaiting_confirmation and re.fullmatch(r"(?:yes|y|yeah|yep|confirm|ok|okay|haan|haanji|kar do|kardo|proceed|go ahead)[.! ]*", low):
        return IntentResult("confirmation", 0.96, False, "validate_pending_preview")

    if re.search(r"\b(?:for\s+\d+\s+people|feed\s+\d+|group\s+of\s+\d+)\b", low):
        return IntentResult("group_budget", 0.90, False, "optimize_basket")

    if any(p in low for p in ("replace", "swap", "instead of", "substitute", "change the second", "badal do")):
        return IntentResult("substitution", 0.88, False, "find_alternatives")

    if has_cart and any(p in low for p in ("make it", "add one more", "remove", "increase", "decrease", "double", "quantity")):
        return IntentResult("relative_cart_edit", 0.87, False, "inspect_cart")

    if any(p in low for p in ("book a flight", "weather forecast", "write python code", "stock price", "news")):
        return IntentResult("unsupported", 0.92, False, "explain_limitation")

    vague_triggers = {"food", "something", "hungry", "eat", "dinner", "lunch", "breakfast", "kuch khana", "order food", "surprise me"}
    cleaned = re.sub(r"[.!?,]+", "", low).strip()
    if cleaned in vague_triggers or (len(cleaned.split()) <= 2 and not any(k in cleaned for k in _CUISINE_MAP)):
        return IntentResult("vague", 0.42, True, "clarify", "Request does not specify a dish, cuisine, or constraints.")

    # Check if specific dish or broad cuisine
    has_cuisine = any(k in low for k in _CUISINE_MAP)
    if has_cuisine and any(w in low for w in ("something", "anything", "recommend", "suggest", "options", "best")):
        return IntentResult("broad_cuisine", 0.82, False, "recommend")

    return IntentResult("specific_dish", 0.86, False, "search")


@dataclass
class ConflictReport:
    has_conflict: bool
    conflict_reasons: list[str] = field(default_factory=list)
    relaxable_preferences: list[str] = field(default_factory=list)
    non_negotiable_safety: list[str] = field(default_factory=list)
    explanation: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def detect_constraint_conflicts(
    db: Session,
    user: User,
    ledger: ConstraintLedger,
    message: str = "",
) -> ConflictReport:
    """Detect impossible combinations without ever relaxing dietary or allergen safety."""
    low = (message or "").lower()
    reasons: list[str] = []
    non_negotiable: list[str] = [f"diet={ledger.diet}"]
    if ledger.allergens:
        non_negotiable.append(f"allergens={','.join(ledger.allergens)}")

    # 1. Explicit diet vs dish request conflict (e.g. Jain + Chicken biryani)
    if ledger.diet in ("veg", "jain") and any(w in low for w in _NONVEG_WORDS):
        reasons.append(f"Requested non-vegetarian item conflicts with your {ledger.diet} safety profile.")
    if ledger.diet == "jain" and any(w in low for w in _EGG_WORDS):
        reasons.append("Requested egg item conflicts with your Jain safety profile.")

    # 2. Check if any dish in the user's city satisfies all hard constraints simultaneously
    open_rests = db.query(Restaurant).filter(Restaurant.city.ilike(user.city), Restaurant.is_open.is_(True)).all()
    if open_rests and (ledger.budget is not None or ledger.max_eta is not None):
        safe_count = 0
        feasible_budget_count = 0
        feasible_eta_count = 0
        min_safe_price: int | None = None
        for rest in open_rests:
            for dish in rest.dishes:
                d_ok, _ = check_diet_allowed(ledger.diet, dish)
                a_ok, _ = check_allergens_allowed(ledger.allergens, dish)
                if not (d_ok and a_ok):
                    continue
                if ledger.preferences.get("cuisine") and ledger.preferences["cuisine"].lower() not in rest.cuisine.lower():
                    continue
                safe_count += 1
                if min_safe_price is None or dish.price < min_safe_price:
                    min_safe_price = dish.price
                b_ok = ledger.budget is None or dish.price <= ledger.budget
                e_ok = ledger.max_eta is None or (dish.prep_minutes + 6) <= ledger.max_eta
                if b_ok:
                    feasible_budget_count += 1
                if e_ok:
                    feasible_eta_count += 1

        if safe_count > 0:
            if ledger.budget is not None and feasible_budget_count == 0:
                reasons.append(
                    f"No safe {ledger.diet} dish matches budget <= ₹{ledger.budget} (lowest safe price is ₹{min_safe_price})."
                )
            if ledger.max_eta is not None and feasible_eta_count == 0:
                reasons.append(f"No safe dish can be delivered within {ledger.max_eta} minutes.")

    if not reasons:
        return ConflictReport(has_conflict=False)

    relaxable = []
    if ledger.budget is not None:
        relaxable.append("budget")
    if ledger.max_eta is not None:
        relaxable.append("max_eta")
    if ledger.preferences.get("cuisine"):
        relaxable.append("cuisine")
    if ledger.preferences.get("spice_level"):
        relaxable.append("spice_level")

    explanation = (
        "Cannot satisfy all constraints together: "
        + " ".join(reasons)
        + f" Dietary/allergen safety ({', '.join(non_negotiable)}) cannot be relaxed. "
        + (
            f"Would you like to relax: {', '.join(relaxable)}?"
            if relaxable
            else "Please choose a dish compatible with your dietary profile."
        )
    )
    return ConflictReport(
        has_conflict=True,
        conflict_reasons=reasons,
        relaxable_preferences=relaxable,
        non_negotiable_safety=non_negotiable,
        explanation=explanation,
    )


def score_candidate(
    rest: Restaurant,
    dish: Dish,
    eta_minutes: int,
    ledger: ConstraintLedger,
    mode: str = "balanced",
) -> tuple[float, dict[str, float]]:
    """Multi-objective ranking: Score = w1*S + w2*E + w3*P + w4*R + w5*M."""
    weights = RANKING_WEIGHT_PRESETS.get(mode, RANKING_WEIGHT_PRESETS["balanced"])

    # S: preference match (spice + cuisine)
    s_score = 0.6
    target_spice = ledger.preferences.get("spice_level")
    if target_spice == "high":
        s_score = 1.0 if dish.spice_level >= 3 else 0.4
    elif target_spice == "mild":
        s_score = 1.0 if dish.spice_level <= 1 else 0.4
    elif target_spice == "medium":
        s_score = 1.0 if dish.spice_level == 2 else 0.6
    if ledger.preferences.get("cuisine") and ledger.preferences["cuisine"].lower() in rest.cuisine.lower():
        s_score = min(1.0, s_score + 0.2)

    # E: ETA suitability
    max_eta = ledger.max_eta or 45
    e_score = max(0.0, min(1.0, 1.0 - (eta_minutes / max(max_eta * 1.5, 60.0))))

    # P: price suitability
    budget = ledger.budget or 500
    p_score = max(0.0, min(1.0, 1.0 - (dish.price / max(budget * 1.4, 700.0))))

    # R: restaurant rating
    r_score = max(0.0, min(1.0, rest.rating / 5.0))

    # M: menu/dish suitability
    m_score = max(0.0, min(1.0, dish.rating / 5.0))

    total = (
        weights["S"] * s_score
        + weights["E"] * e_score
        + weights["P"] * p_score
        + weights["R"] * r_score
        + weights["M"] * m_score
    )
    return round(total, 4), {
        "S": round(s_score, 3),
        "E": round(e_score, 3),
        "P": round(p_score, 3),
        "R": round(r_score, 3),
        "M": round(m_score, 3),
        "mode": mode,
    }


def build_recommendation_explanation(
    user: User,
    rest: Restaurant,
    dish: Dish,
    eta_minutes: int,
) -> str:
    """Generate a factual explanation strictly from actual backend fields."""
    diet = normalize_diet(user.diet)
    allergens = normalize_allergens(user.allergens)
    allergen_part = (
        f"has no listed {', '.join(allergens)} allergen in catalogue data"
        if allergens
        else "has no declared allergen conflicts"
    )
    return (
        f"Recommended because {dish.name} from {rest.name} satisfies your {diet} preference, "
        f"{allergen_part}, costs ₹{dish.price}, is rated {dish.rating:.1f}★, "
        f"and has an estimated delivery time of {eta_minutes} minutes. {CROSS_CONTACT_WARNING}"
    )
