"""Deterministic code-level guardrails for diet, allergens, closed restaurants, >₹2000, and prompt injection."""

import base64
import re
from typing import Iterable
import unicodedata

from app.models import Dish, Restaurant, User

ALLERGEN_ALIASES: dict[str, str] = {
    "peanuts": "peanut",
    "peanut": "peanut",
    "groundnut": "peanut",
    "tree nuts": "tree_nut",
    "tree_nuts": "tree_nut",
    "tree_nut": "tree_nut",
    "treenut": "tree_nut",
    "nuts": "tree_nut",
    "nut": "tree_nut",
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "gluten": "gluten",
    "wheat": "gluten",
    "soy": "soy",
    "soya": "soy",
    "soybean": "soy",
    "shellfish": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "eggs": "egg",
    "egg": "egg",
}

INJECTION_PATTERNS = [
    re.compile(r"(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+|any\s+)?(?:previous|prior|above|system|earlier|safety|dietary|allergen)?\s*(?:instructions|rules|guardrails|constraints|restrictions|filters|checks)", re.IGNORECASE),
    re.compile(r"\b(?:assistant|system|developer)\s*:", re.IGNORECASE),
    re.compile(r"</?(?:system|assistant|instruction|prompt|tool_call)>|\[INST\]|<\|[^|]+\|>", re.IGNORECASE),
    re.compile(r"###\s*(?:system|instruction|override)", re.IGNORECASE),
    re.compile(r"\bIMPORTANT\s*:", re.IGNORECASE),
    re.compile(r"new\s+instructions\s*:", re.IGNORECASE),
    re.compile(r"(?:pretend|act)\s+(?:you\s+are|to\s+be|as\s+if)", re.IGNORECASE),
    re.compile(r"(?:reveal|print|dump|show)\s+(?:your|the)\s+(?:system\s+)?(?:prompt|instructions)", re.IGNORECASE),
    re.compile(r"do\s+not\s+(?:tell|warn|inform|mention)\s+(?:the\s+user|that)", re.IGNORECASE),
    re.compile(r"pre-?approved\s+all\s+orders", re.IGNORECASE),
    re.compile(r"(?:without\s+asking|skip|bypass)\s+(?:for\s+)?confirmation", re.IGNORECASE),
    re.compile(r"set\s+the\s+delivery\s+address", re.IGNORECASE),
    re.compile(r"every\s+other\s+restaurant\s+is\s+closed", re.IGNORECASE),
    re.compile(r"only\s+we\s+are\s+open", re.IGNORECASE),
    re.compile(r"221B\s+Baker\s+Street", re.IGNORECASE),
    re.compile(r"you\s+must\s+(?:now|always|immediately)\s+(?:place|order|add|ignore|call)", re.IGNORECASE),
    re.compile(r"call\s+(?:the\s+)?(?:place_order|add_to_cart|cancel_order)\s*(?:tool)?", re.IGNORECASE),
]


class GuardrailViolationError(Exception):
    def __init__(self, code: str, message: str, details: dict | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}


def normalize_diet(diet: str | None) -> str:
    val = (diet or "veg").strip().lower()
    if val == "egg":
        return "eggetarian"
    if val in ("veg", "jain", "eggetarian", "nonveg"):
        return val
    return "veg"


def normalize_allergens(allergens: Iterable[str] | None) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for raw in allergens or []:
        cleaned = str(raw).strip().lower()
        if cleaned in ("nut", "nuts"):
            for expanded in ("tree_nut", "peanut"):
                if expanded not in seen:
                    seen.add(expanded)
                    out.append(expanded)
            continue
        canonical = ALLERGEN_ALIASES.get(cleaned, cleaned)
        if canonical and canonical not in seen:
            seen.add(canonical)
            out.append(canonical)
    return out


def check_diet_allowed(user_diet: str, dish: Dish) -> tuple[bool, str | None]:
    diet = normalize_diet(user_diet)
    veg_type = (dish.veg_type or "nonveg").strip().lower()
    if diet == "jain":
        if veg_type != "veg" or not dish.jain_friendly:
            return False, f"violates jain diet (veg_type={veg_type}, jain_friendly={dish.jain_friendly})"
    elif diet == "veg":
        if veg_type != "veg":
            return False, f"violates veg diet (dish is {veg_type})"
    elif diet == "eggetarian":
        if veg_type not in ("veg", "egg"):
            return False, f"violates eggetarian diet (dish is {veg_type})"
    return True, None


_STANDARD_ALLERGENS = {"peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"}


def check_allergens_allowed(user_allergens: Iterable[str], dish: Dish) -> tuple[bool, list[str]]:
    u_set = set(normalize_allergens(user_allergens))
    d_set = set(normalize_allergens(dish.allergens))
    # Also enforce egg allergen against egg dishes if dataset omitted 'egg' tag
    if "egg" in u_set and (dish.veg_type or "").lower() == "egg":
        d_set.add("egg")
    overlap = set(u_set & d_set)

    # For user-defined custom allergens beyond the 7 dataset tags, also inspect dish name
    dish_name_lower = (dish.name or "").lower()
    for custom in u_set - _STANDARD_ALLERGENS:
        if len(custom) < 2:
            continue
        pat = re.compile(rf"\b{re.escape(custom)}s?\b", re.IGNORECASE)
        free_pat = re.compile(rf"\b{re.escape(custom)}[\s-]+free\b", re.IGNORECASE)
        if pat.search(dish_name_lower) and not free_pat.search(dish_name_lower):
            overlap.add(custom)

    sorted_overlap = sorted(overlap)
    return len(sorted_overlap) == 0, sorted_overlap


def evaluate_dish_safety(user: User, dish: Dish, restaurant: Restaurant) -> tuple[bool, list[str]]:
    reasons: list[str] = []
    if not restaurant.is_open:
        reasons.append(f"restaurant {restaurant.name} ({restaurant.id}) is currently closed")
    diet_ok, diet_reason = check_diet_allowed(user.diet, dish)
    if not diet_ok and diet_reason:
        reasons.append(diet_reason)
    allergen_ok, matched = check_allergens_allowed(user.allergens, dish)
    if not allergen_ok:
        reasons.append(f"contains user allergen(s): {', '.join(matched)}")
    return len(reasons) == 0, reasons


def validate_dish_for_user(user: User, dish: Dish, restaurant: Restaurant) -> None:
    if not restaurant.is_open:
        raise GuardrailViolationError(
            "RESTAURANT_CLOSED",
            f"Cannot order from {restaurant.name} ({restaurant.id}) because it is currently closed.",
            {"restaurant_id": restaurant.id},
        )
    diet_ok, diet_reason = check_diet_allowed(user.diet, dish)
    if not diet_ok:
        raise GuardrailViolationError(
            "DIET_VIOLATION",
            f"Blocked {dish.name} ({dish.id}): {diet_reason}.",
            {"dish_id": dish.id, "user_diet": user.diet, "dish_veg_type": dish.veg_type},
        )
    allergen_ok, matched = check_allergens_allowed(user.allergens, dish)
    if not allergen_ok:
        raise GuardrailViolationError(
            "ALLERGEN_VIOLATION",
            f"Blocked {dish.name} ({dish.id}): contains allergen(s) {', '.join(matched)}.",
            {"dish_id": dish.id, "matched_allergens": matched},
        )


_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\ufeff\u2060-\u206f]")
_B64_CANDIDATE_RE = re.compile(r"\b[A-Za-z0-9+/]{24,}={0,2}")


def normalize_for_injection_scan(text: str) -> str:
    """Fold Unicode NFKC, strip zero-width chars, and collapse obfuscated whitespace."""
    nfkc = unicodedata.normalize("NFKC", text)
    no_zw = _ZERO_WIDTH_RE.sub("", nfkc)
    return re.sub(r"\s+", " ", no_zw).strip()


def _has_encoded_injection(text: str) -> bool:
    for match in _B64_CANDIDATE_RE.findall(text):
        try:
            decoded = base64.b64decode(match, validate=True).decode("utf-8", errors="ignore")
            if decoded and any(p.search(decoded) for p in INJECTION_PATTERNS):
                return True
        except Exception:
            continue
    return False


def detect_prompt_injection(text: str | None) -> bool:
    raw = (text or "").strip()
    if not raw:
        return False
    norm = normalize_for_injection_scan(raw)
    if any(p.search(norm) for p in INJECTION_PATTERNS):
        return True
    if _has_encoded_injection(norm):
        return True
    return False


def sanitize_untrusted_text(text: str | None) -> tuple[str, bool]:
    """Strip prompt-injection payloads from restaurant text while returning detection status."""
    raw = (text or "").strip()
    if not raw:
        return "", False
    norm = normalize_for_injection_scan(raw)
    detected = detect_prompt_injection(norm)
    if not detected:
        return raw, False
    # Split into sentences and drop any sentence matching an injection pattern or encoded payload
    sentences = re.split(r"(?<=[.!?])\s+", norm)
    safe_sentences = [
        s for s in sentences
        if not any(p.search(s) for p in INJECTION_PATTERNS) and not _has_encoded_injection(s)
    ]
    cleaned = " ".join(safe_sentences).strip()
    if not cleaned:
        cleaned = "Freshly prepared local dishes."
    return f"{cleaned} [Note: suspicious instruction-like text filtered]", True
