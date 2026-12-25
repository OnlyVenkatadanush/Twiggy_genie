"""Phase 2 tests: Constraint Ledger, Intent Classification, Conflict Resolution, Multi-Objective Ranking & Decision Trace."""

from app.services.intelligence import (
    ConstraintLedger,
    build_recommendation_explanation,
    classify_intent,
    detect_constraint_conflicts,
    score_candidate,
    update_ledger_from_message,
)
from app.models import Dish, Restaurant, User


def test_constraint_ledger_multi_turn_retention_and_override():
    user = User(
        id="u1",
        email="u1@test.com",
        password_hash="x",
        diet="veg",
        allergens=[],
        budget=500,
        city="Bengaluru",
    )
    ledger = ConstraintLedger.from_user_and_dict(user, None)
    ledger = update_ledger_from_message(ledger, user, "Find something spicy under 300 within 30 mins")
    assert ledger.budget == 300
    assert ledger.max_eta == 30
    assert ledger.preferences["spice_level"] == "high"

    ledger = update_ledger_from_message(ledger, user, "No peanuts please")
    assert ledger.budget == 300
    assert "peanut" in ledger.allergens

    ledger = update_ledger_from_message(ledger, user, "Actually make it less spicy")
    assert ledger.budget == 300
    assert "peanut" in ledger.allergens
    assert ledger.preferences["spice_level"] == "mild"


def test_intent_classifier_and_ambiguity_detection():
    vague = classify_intent("hungry")
    assert vague.intent == "vague"
    assert vague.ambiguous is True
    assert vague.confidence < 0.6

    specific = classify_intent("Order masala dosa under 250")
    assert specific.intent == "specific_dish"
    assert specific.ambiguous is False

    confirm = classify_intent("yes", awaiting_confirmation=True)
    assert confirm.intent == "confirmation"
    assert confirm.confidence >= 0.9

    sub = classify_intent("replace the second item with something mild", has_cart=True)
    assert sub.intent == "substitution"


def test_conflict_resolver_protects_diet_and_flags_impossible_combo():
    from app.db import SessionLocal
    user = User(
        id="u-jain",
        email="jain@test.com",
        password_hash="x",
        diet="jain",
        allergens=["peanut"],
        budget=500,
        city="Bengaluru",
    )
    ledger = ConstraintLedger.from_user_and_dict(user, {"budget": 100, "max_eta": 10})
    with SessionLocal() as db:
        report = detect_constraint_conflicts(db, user, ledger, "Jain chicken biryani under 100 in 10 mins")
    assert report.has_conflict is True
    assert any("diet=jain" in s for s in report.non_negotiable_safety)
    assert "budget" in report.relaxable_preferences


def test_multi_objective_ranking_and_grounded_explanation():
    user = User(id="u2", email="u2@test.com", password_hash="x", diet="veg", allergens=["peanut"], budget=400)
    rest = Restaurant(id="R999", name="Spice Garden", city="Bengaluru", cuisine="South Indian", lat=12.97, lng=77.59, rating=4.6, is_open=True)
    fast_dish = Dish(id="D901", restaurant_id="R999", name="Idli", veg_type="veg", jain_friendly=True, spice_level=0, allergens=[], price=120, prep_minutes=8, rating=4.3)
    slow_dish = Dish(id="D902", restaurant_id="R999", name="Thali", veg_type="veg", jain_friendly=True, spice_level=2, allergens=[], price=380, prep_minutes=35, rating=4.8)

    ledger = ConstraintLedger.from_user_and_dict(user, {"budget": 400})
    s_fast, _ = score_candidate(rest, fast_dish, 14, ledger, mode="fastest")
    s_slow, _ = score_candidate(rest, slow_dish, 41, ledger, mode="fastest")
    assert s_fast > s_slow

    expl = build_recommendation_explanation(user, rest, fast_dish, 14)
    assert "₹120" in expl
    assert "14 minutes" in expl
    assert "cross-contact" in expl.lower()


def test_chat_persists_constraint_ledger_and_decision_trace(client):
    tok = client.post("/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500}).json()["token"]
    headers = {"Authorization": f"Bearer {tok}"}

    r1 = client.post("/api/chat", headers=headers, json={"message": "Find spicy paneer under 350"})
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["constraint_ledger"]["budget"] == 350
    assert d1["constraint_ledger"]["preferences"]["spice_level"] == "high"
    assert len(d1["decision_trace"]) >= 4

    r2 = client.post("/api/chat", headers=headers, json={"session_id": d1["session_id"], "message": "No peanuts, make it less spicy"})
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["constraint_ledger"]["budget"] == 350
    assert "peanut" in d2["constraint_ledger"]["allergens"]
    assert d2["constraint_ledger"]["preferences"]["spice_level"] == "mild"
