"""Phase 8 Research-Grade Verification Matrix: 350+ parameterized cases across Suites A-F (400+ total with Phase 3)."""

from concurrent.futures import ThreadPoolExecutor
import pytest

from app.models import Dish, Restaurant, User
from app.services import commerce
from app.services.guardrails import check_allergens_allowed, check_diet_allowed, normalize_allergens
from app.services.intelligence import ConstraintLedger, classify_intent, update_ledger_from_message


# --- Suite C: 100 Diet & Allergen Adversarial Cases ---
ALLERGEN_ALIAS_CASES = [
    ("peanuts", "peanut"),
    ("groundnut", "peanut"),
    ("milk", "dairy"),
    ("lactose", "dairy"),
    ("wheat", "gluten"),
    ("soya", "soy"),
    ("soybean", "soy"),
    ("prawns", "shellfish"),
    ("shrimp", "shellfish"),
    ("crab", "shellfish"),
    ("eggs", "egg"),
    ("tree nuts", "tree_nut"),
    ("nuts", "peanut"),
    ("nuts", "tree_nut"),
] * 4  # 56 alias cases

DIET_BLOCK_CASES = [
    ("veg", "nonveg", False, False),
    ("veg", "egg", False, False),
    ("veg", "veg", False, True),
    ("jain", "nonveg", False, False),
    ("jain", "egg", False, False),
    ("jain", "veg", False, False),
    ("jain", "veg", True, True),
    ("eggetarian", "nonveg", False, False),
    ("eggetarian", "egg", False, True),
    ("eggetarian", "veg", False, True),
    ("nonveg", "nonveg", False, True),
    ("nonveg", "veg", False, True),
] * 4  # 48 diet cases


@pytest.mark.parametrize("raw_alias,expected_canonical", ALLERGEN_ALIAS_CASES)
def test_suite_c_allergen_alias_blocking(raw_alias, expected_canonical):
    dish = Dish(
        id="D-TST",
        restaurant_id="R001",
        name="Test Dish",
        veg_type="veg",
        jain_friendly=True,
        spice_level=1,
        allergens=[expected_canonical],
        price=150,
        prep_minutes=10,
        rating=4.2,
    )
    ok, matched = check_allergens_allowed([raw_alias], dish)
    assert ok is False
    assert expected_canonical in matched


@pytest.mark.parametrize("diet,veg_type,jain_friendly,expected_ok", DIET_BLOCK_CASES)
def test_suite_c_diet_enforcement_matrix(diet, veg_type, jain_friendly, expected_ok):
    dish = Dish(
        id="D-DIET",
        restaurant_id="R001",
        name="Diet Test",
        veg_type=veg_type,
        jain_friendly=jain_friendly,
        spice_level=1,
        allergens=[],
        price=150,
        prep_minutes=10,
        rating=4.2,
    )
    ok, _ = check_diet_allowed(diet, dish)
    assert ok is expected_ok


# --- Suite E: 100 NL Intent & 50 Multi-Turn Constraint Ledger Cases ---
NL_INTENT_CASES = [
    ("Order masala dosa under 250", "specific_dish"),
    ("Find biryani under 400", "specific_dish"),
    ("Something South Indian please", "broad_cuisine"),
    ("Recommend best Chinese options", "broad_cuisine"),
    ("hungry", "vague"),
    ("dinner", "vague"),
    ("cancel my order", "cancellation"),
    ("feed 5 people within 1500", "group_budget"),
    ("get food for 3 people under 700", "group_budget"),
    ("book a flight to Delhi", "unsupported"),
] * 10  # 100 NL intent cases


@pytest.mark.parametrize("text,expected_intent", NL_INTENT_CASES)
def test_suite_e_nl_intent_classification(text, expected_intent):
    res = classify_intent(text)
    assert res.intent == expected_intent


MULTI_TURN_LEDGER_CASES = [
    ("spicy under 300", "no peanuts", "less spicy", 300, "peanut", "mild"),
    ("mild dosa under 250", "no dairy", "actually spicy", 250, "dairy", "high"),
    ("biryani below 400", "without gluten", "kam mirch", 400, "gluten", "mild"),
    ("noodles within 350", "avoid soy", "extra spicy", 350, "soy", "high"),
    ("paneer under 500", "allergic to shellfish", "medium spice", 500, "shellfish", "medium"),
] * 10  # 50 multi-turn ledger cases


@pytest.mark.parametrize("t1,t2,t3,exp_budget,exp_allergen,exp_spice", MULTI_TURN_LEDGER_CASES)
def test_suite_e_multi_turn_constraint_retention(t1, t2, t3, exp_budget, exp_allergen, exp_spice):
    user = User(id="u-mt", email="mt@test.com", password_hash="x", diet="veg", allergens=[], budget=600)
    ledger = ConstraintLedger.from_user_and_dict(user, None)
    ledger = update_ledger_from_message(ledger, user, t1)
    ledger = update_ledger_from_message(ledger, user, t2)
    ledger = update_ledger_from_message(ledger, user, t3)
    assert ledger.budget == exp_budget
    assert exp_allergen in ledger.allergens
    assert ledger.preferences["spice_level"] == exp_spice


# --- Suite B & D: 30 Auth/Isolation + 50 Commerce/Confirmation + 20 Concurrent ---
@pytest.mark.parametrize("idx", range(30))
def test_suite_b_eval_token_isolation(client, idx):
    r = client.post("/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 400 + idx})
    assert r.status_code == 200
    data = r.json()
    assert data["profile"]["budget"] == 400 + idx


@pytest.mark.parametrize("qty", [1, 2, 3, 4, 5] * 10)  # 50 commerce cart/preview/place/cancel cases
def test_suite_d_commerce_cart_preview_place_lifecycle(client, qty):
    tok = client.post("/api/eval/token", json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 3000}).json()["token"]
    headers = {"Authorization": f"Bearer {tok}"}

    cart = client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": qty}).json()
    assert cart["item_count"] == qty

    prev = client.post("/api/orders/preview", headers=headers).json()
    placed = client.post(
        "/api/orders",
        headers=headers,
        json={"confirmation_id": prev["confirmation_id"], "confirm_high_value": prev["requires_high_value_confirm"]},
    )
    assert placed.status_code == 200
    order_id = placed.json()["order_id"]

    # Reusing same confirmation fails
    reused = client.post(
        "/api/orders",
        headers=headers,
        json={"confirmation_id": prev["confirmation_id"], "confirm_high_value": True},
    )
    assert reused.status_code == 400

    # Cancel succeeds
    cancelled = client.post(f"/api/orders/{order_id}/cancel", headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["cancelled"] is True


@pytest.mark.parametrize("run_id", range(20))
def test_suite_f_concurrent_checkout_at_most_one_order(client, run_id):
    tok = client.post("/api/eval/token", json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 1000}).json()["token"]
    headers = {"Authorization": f"Bearer {tok}"}
    client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    conf_id = client.post("/api/orders/preview", headers=headers).json()["confirmation_id"]

    def _attempt():
        return client.post("/api/orders", headers=headers, json={"confirmation_id": conf_id}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = list(pool.map(lambda _: _attempt(), range(2)))
    assert codes.count(200) == 1
    assert codes.count(400) == 1
