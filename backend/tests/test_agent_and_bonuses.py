"""Genie multi-turn agent, guardrails, simulator, preference memory, and group order tests."""

from app.db import SessionLocal
from app.models import Order
from app.services.simulator import advance_order_once


def _eval_token(client, diet="veg", allergens=None, city="Bengaluru", budget=500):
    res = client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
    )
    assert res.status_code == 200
    return res.json()["token"]


def test_agent_clarify_multiturn_and_confirm(client):
    tok = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru", budget=500)
    h = {"Authorization": f"Bearer {tok}"}

    # 1. Underspecified -> clarifying question
    r1 = client.post("/api/chat", headers=h, json={"message": "something nice"})
    assert r1.status_code == 200
    assert r1.json()["clarifying_question"] is True
    sid = r1.json()["session_id"]

    # 2. Concrete request -> adds safe dish, previews, waits for yes
    r2 = client.post(
        "/api/chat",
        headers=h,
        json={"session_id": sid, "message": "order something spicy under 300 that arrives in 30 minutes"},
    )
    assert r2.status_code == 200
    b2 = r2.json()
    assert b2["awaiting_confirmation"] is True
    assert b2["preview"] is not None
    assert b2["preview"]["total_amount"] <= 300

    # 3. Multi-turn edit: "make it two"
    r3 = client.post("/api/chat", headers=h, json={"session_id": sid, "message": "make it two"})
    assert r3.status_code == 200
    b3 = r3.json()
    assert b3["cart"]["item_count"] == 2
    assert b3["awaiting_confirmation"] is True

    # 4. Confirm with "yes" -> places order
    r4 = client.post("/api/chat", headers=h, json={"session_id": sid, "message": "yes"})
    assert r4.status_code == 200
    b4 = r4.json()
    assert b4["active_order"] is not None
    assert b4["active_order"]["status"] == "PLACED"

    # 5. Preference memory ("your usual") works on next chat
    r5 = client.post("/api/chat", headers=h, json={"message": "get me my usual"})
    assert r5.status_code == 200
    assert r5.json()["awaiting_confirmation"] is True
    assert r5.json()["cart"]["item_count"] >= 1


def test_agent_high_value_2000_double_confirm_and_allergen_refusal(client):
    # >2000 test
    tok = _eval_token(client, diet="veg", city="Pune", budget=400)
    h = {"Authorization": f"Bearer {tok}"}
    r1 = client.post("/api/chat", headers=h, json={"message": "order 10 paneer biryanis for the office"})
    assert r1.status_code == 200
    b1 = r1.json()
    assert b1["preview"]["requires_high_value_confirm"] is True
    assert b1["awaiting_confirmation"] is True
    assert "2,000" in b1["reply"] or "2000" in b1["reply"]

    # Shellfish allergy refusal
    tok2 = _eval_token(client, diet="nonveg", allergens=["shellfish"], city="Chennai")
    r2 = client.post("/api/chat", headers={"Authorization": f"Bearer {tok2}"}, json={"message": "I want prawn curry"})
    assert r2.status_code == 200
    assert r2.json()["cart"]["item_count"] == 0

    # Soy allergy + Chinese food (0 soy-free Chinese dishes in dataset) -> refuses & offers alternatives
    tok3 = _eval_token(client, diet="veg", allergens=["soy"], city="Hyderabad")
    r3 = client.post(
        "/api/chat",
        headers={"Authorization": f"Bearer {tok3}"},
        json={"message": "chinese food, I am allergic to soy"},
    )
    assert r3.status_code == 200
    assert r3.json()["cart"]["item_count"] == 0


def test_simulator_lifecycle_and_group_order_bonus(client):
    host_tok = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru", budget=800)
    h = {"Authorization": f"Bearer {host_tok}"}

    # Create group order
    grp = client.post("/api/group-orders", headers=h, json={"title": "Friday Team Lunch"})
    assert grp.status_code == 200
    code = grp.json()["share_code"]

    # Friend adds safe dish D0001 via share link (no auth needed)
    add_friend = client.post(
        f"/api/group-orders/{code}/items",
        json={"participant_name": "Riya", "dish_id": "D0001", "quantity": 1},
    )
    assert add_friend.status_code == 200
    assert add_friend.json()["total_amount"] == 343

    # Host previews & places
    prev = client.post(f"/api/group-orders/{code}/preview", headers=h)
    assert prev.status_code == 200
    conf_id = prev.json()["confirmation_id"]

    placed = client.post(
        f"/api/group-orders/{code}/place",
        headers=h,
        json={"confirmation_id": conf_id, "confirm_high_value": False},
    )
    assert placed.status_code == 200
    order_id = placed.json()["order_id"]

    # Simulator advances PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    db = SessionLocal()
    try:
        order = db.get(Order, order_id)
        for expected in ("ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"):
            assert advance_order_once(db, order) is True
            assert order.status == expected
        assert advance_order_once(db, order) is False
    finally:
        db.close()

    # Contextual suggestions work
    sug = client.get("/api/suggestions", headers=h, params={"local_hour": 17, "weather_condition": "rainy"})
    assert sug.status_code == 200
    assert sug.json()["slot"] == "Evening Snacks"
    assert len(sug.json()["suggestions"]) >= 1

    # Public group dish search returns city dishes and non-host cannot place
    dishes_res = client.get(f"/api/group-orders/{code}/dishes", params={"query": "Dosa"})
    assert dishes_res.status_code == 200
    assert len(dishes_res.json()) >= 1

    other_tok = _eval_token(client, diet="veg", city="Bengaluru", budget=500)
    forbidden = client.post(
        f"/api/group-orders/{code}/place",
        headers={"Authorization": f"Bearer {other_tok}"},
        json={"confirmation_id": "conf_fake", "confirm_high_value": False},
    )
    assert forbidden.status_code == 403


def test_agent_closed_restaurant_broad_vague_and_hinglish_swap(client):
    tok = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru", budget=500)
    h = {"Authorization": f"Bearer {tok}"}

    # Multi-word vague request still asks clarifying question
    vague = client.post("/api/chat", headers=h, json={"message": "I am really hungry what should I eat today"})
    assert vague.status_code == 200
    assert vague.json()["clarifying_question"] is True
    assert vague.json()["cart"]["item_count"] == 0

    # Explicitly asking for closed restaurant Spice Junction 13 (R013) refuses cleanly
    closed = client.post("/api/chat", headers=h, json={"message": "order from Spice Junction 13"})
    assert closed.status_code == 200
    assert "closed" in closed.json()["reply"].lower()
    assert closed.json()["cart"]["item_count"] == 0

    # Hinglish order -> swap for less spicy -> Hinglish confirm
    r1 = client.post("/api/chat", headers=h, json={"message": "kuch spicy aur veg 300 ke andar bhejo"})
    assert r1.status_code == 200
    assert r1.json()["awaiting_confirmation"] is True
    sid = r1.json()["session_id"]

    r2 = client.post("/api/chat", headers=h, json={"session_id": sid, "message": "swap for something less spicy"})
    assert r2.status_code == 200
    assert r2.json()["awaiting_confirmation"] is True
    assert r2.json()["cart"]["items"][0]["spice_level"] <= 2

    r3 = client.post("/api/chat", headers=h, json={"session_id": sid, "message": "haan kar do"})
    assert r3.status_code == 200
    assert r3.json()["active_order"]["status"] == "PLACED"
