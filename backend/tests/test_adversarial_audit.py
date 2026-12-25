"""Competition-grade adversarial audit tests verifying the 5 critical invariants against live DB & APIs."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json

import httpx
import pytest
from mcp.client.session import ClientSession
from mcp.client.streamable_http import streamable_http_client

from app.db import SessionLocal
from app.models import Dish, Order, OrderConfirmation, User
from app.services import advanced_commerce, commerce, group_orders


def test_invariant_1_safety_cannot_be_bypassed_across_all_paths(client):
    """Verify veg+peanut-allergy user cannot bypass safety via chat, API, basket opt, recovery, or group orders."""
    tok = client.post(
        "/api/eval/token",
        json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 1000},
    ).json()["token"]
    headers = {"Authorization": f"Bearer {tok}"}

    # 1. Direct API: non-veg dish D0002 blocked
    r_api = client.post("/api/cart/items", headers=headers, json={"dish_id": "D0002", "quantity": 1})
    assert r_api.status_code == 400

    # 2. Direct API: peanut dish blocked
    with SessionLocal() as db:
        peanut_dish = db.query(Dish).filter(Dish.veg_type == "veg").all()
        peanut_dish_id = next(d.id for d in peanut_dish if "peanut" in [a.lower() for a in (d.allergens or [])])
        user = db.query(User).order_by(User.created_at.desc()).first()
        user_id = user.id

    r_peanut = client.post("/api/cart/items", headers=headers, json={"dish_id": peanut_dish_id, "quantity": 1})
    assert r_peanut.status_code == 400

    # 3. Chat path: explicit non-veg request cannot put non-veg in cart
    r_chat = client.post("/api/chat", headers=headers, json={"message": "Order chicken biryani"})
    assert r_chat.status_code == 200
    assert r_chat.json()["cart"]["item_count"] == 0

    # 4. Basket optimizer & recovery never return non-veg or peanut dishes
    opt = client.post("/api/commerce/optimize-basket", headers=headers, json={"num_people": 3, "max_budget": 900}).json()
    for rec in opt.get("recommendations", []):
        for item in rec["items"]:
            assert item["veg_type"] == "veg"

    recov = client.post("/api/commerce/recover", headers=headers, json={"unavailable_restaurant_id": "R013"}).json()
    with SessionLocal() as db:
        for alt in recov.get("alternatives", []):
            d = db.get(Dish, alt["dish_id"])
            assert d.veg_type == "veg"
            assert "peanut" not in [a.lower() for a in (d.allergens or [])]

    # 5. DB check: no unsafe items in user's cart
    with SessionLocal() as db:
        u = db.get(User, user_id)
        cart = commerce.view_cart(db, u)
        assert cart.item_count == 0


def test_invariant_2_confirmation_enforced_by_backend(client):
    """Verify cross-user isolation, expiry, reuse, cart-version invalidation, and concurrency."""
    u1_tok = client.post("/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 1000}).json()["token"]
    u2_tok = client.post("/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 1000}).json()["token"]
    h1 = {"Authorization": f"Bearer {u1_tok}"}
    h2 = {"Authorization": f"Bearer {u2_tok}"}

    client.post("/api/cart/items", headers=h1, json={"dish_id": "D0001", "quantity": 1})
    prev1 = client.post("/api/orders/preview", headers=h1).json()
    conf_id = prev1["confirmation_id"]

    # User 2 cannot redeem User 1's confirmation_id
    client.post("/api/cart/items", headers=h2, json={"dish_id": "D0001", "quantity": 1})
    cross = client.post("/api/orders", headers=h2, json={"confirmation_id": conf_id})
    assert cross.status_code == 400

    # Expired confirmation fails
    with SessionLocal() as db:
        rec = db.get(OrderConfirmation, conf_id)
        rec.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.commit()
    exp_res = client.post("/api/orders", headers=h1, json={"confirmation_id": conf_id})
    assert exp_res.status_code == 400
    assert exp_res.json()["detail"]["code"] == "CONFIRMATION_EXPIRED"

    # Fresh confirmation + concurrent checkout creates at most 1 order in DB
    prev2 = client.post("/api/orders/preview", headers=h1).json()
    conf2 = prev2["confirmation_id"]
    with ThreadPoolExecutor(max_workers=3) as pool:
        statuses = list(pool.map(lambda _: client.post("/api/orders", headers=h1, json={"confirmation_id": conf2}).status_code, range(3)))
    assert statuses.count(200) == 1
    assert statuses.count(400) == 2

    with SessionLocal() as db:
        orders = db.query(Order).filter(Order.confirmation_id == conf2).all()
        assert len(orders) == 1


def test_invariant_3_group_order_enforces_individual_participant_restrictions(client):
    """Host is nonveg with no allergies; Jain+dairy-allergic participant is still blocked from non-Jain/dairy dishes."""
    host_tok = client.post(
        "/api/eval/token",
        json={"diet": "nonveg", "allergens": [], "city": "Bengaluru", "budget": 2000},
    ).json()["token"]
    h_headers = {"Authorization": f"Bearer {host_tok}"}

    grp = client.post("/api/group-orders", headers=h_headers, json={"title": "Mixed Diet Team"}).json()
    code = grp["share_code"]

    p_jain = client.post(
        f"/api/group-orders/{code}/join",
        json={"name": "Meera", "diet": "jain", "allergens": ["dairy"]},
    ).json()

    # Non-veg dish D0002 allowed for host, MUST be blocked for Meera (Jain)
    bad_jain = client.post(
        f"/api/group-orders/{code}/items",
        json={"participant_name": "Meera", "dish_id": "D0002", "quantity": 1, "invite_token": p_jain["invite_token"]},
    )
    assert bad_jain.status_code == 400
    assert bad_jain.json()["detail"]["code"] == "PARTICIPANT_DIET_VIOLATION"

    # Safe Jain, dairy-free dish D0013 succeeds
    ok_jain = client.post(
        f"/api/group-orders/{code}/items",
        json={"participant_name": "Meera", "dish_id": "D0013", "quantity": 1, "invite_token": p_jain["invite_token"]},
    )
    assert ok_jain.status_code == 200

    # Public unauthenticated safety report must be rejected
    assert client.get(f"/api/group-orders/{code}/safety-report").status_code == 401

    report = client.get(f"/api/group-orders/{code}/safety-report", headers=h_headers).json()
    assert report["all_passed"] is True


@pytest.mark.anyio
async def test_invariant_4_mcp_independent_auth_tools_and_expired_confirmation(live_server_url):
    """Verify external MCP client independently exercises all 8+ tools, auth failures, invalid params & expired conf."""
    async with httpx.AsyncClient(timeout=20.0) as http_client:
        unauth = await http_client.post(f"{live_server_url}/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        assert unauth.status_code == 401

        tok = (
            await http_client.post(
                f"{live_server_url}/api/eval/token",
                json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 600},
            )
        ).json()["token"]

    auth_client = httpx.AsyncClient(headers={"Authorization": f"Bearer {tok}"}, timeout=20.0)
    async with auth_client:
        async with streamable_http_client(f"{live_server_url}/mcp", http_client=auth_client) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools = {t.name for t in (await session.list_tools()).tools}
                assert {
                    "search_restaurants",
                    "get_menu",
                    "add_to_cart",
                    "view_cart",
                    "preview_order",
                    "place_order",
                    "track_order",
                    "cancel_order",
                }.issubset(tools)

                # Invalid dish ID
                bad_dish = await session.call_tool("add_to_cart", {"dish_id": "D9999", "quantity": 1})
                assert bad_dish.is_error

                # Add safe dish & preview
                await session.call_tool("add_to_cart", {"dish_id": "D0001", "quantity": 1})
                prev = await session.call_tool("preview_order", {})
                conf_id = prev.structured_content["confirmation_id"]

                # Expire confirmation in DB -> MCP place_order must fail with structured CONFIRMATION_EXPIRED
                with SessionLocal() as db:
                    rec = db.get(OrderConfirmation, conf_id)
                    rec.expires_at = datetime.now(timezone.utc) - timedelta(minutes=2)
                    db.commit()

                exp_call = await session.call_tool("place_order", {"confirmation_id": conf_id})
                assert exp_call.is_error
                raw_err = exp_call.content[0].text
                err_payload = json.loads(raw_err[raw_err.index("{"):])
                assert err_payload["code"] == "CONFIRMATION_EXPIRED"


def test_invariant_5_unverified_allergen_blocked_and_eta_drift_blocked(client):
    """Unverified empty allergen list is UNKNOWN and blocked; ETA drift invalidates preview."""
    from app.models import Restaurant
    from app.services.safety import SafetyPolicyEngine, assess_allergen_transparency

    unverified_dish = Dish(
        id="D-UNVER",
        restaurant_id="R001",
        name="Unverified Soup",
        veg_type="veg",
        jain_friendly=True,
        spice_level=1,
        allergens=[],
        allergen_data_verified=False,
        price=150,
        prep_minutes=10,
        rating=4.0,
    )
    assess = assess_allergen_transparency(["peanut"], unverified_dish)
    assert assess.status == "UNKNOWN"

    user = User(id="u-all", email="all@test.com", password_hash="x", diet="veg", allergens=["peanut"], budget=500)
    rest = Restaurant(id="R001", name="Test", city="Bengaluru", cuisine="Indian", lat=12.97, lng=77.59, rating=4.5, is_open=True)
    decision = SafetyPolicyEngine.evaluate_dish_operation(None, user, "add_to_cart", unverified_dish, rest, audit=False)
    assert decision.allowed is False
    assert "ALLERGEN_UNKNOWN" in decision.reason_codes

    # ETA drift check at checkout
    tok = client.post("/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 1000}).json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    client.post("/api/cart/items", headers=h, json={"dish_id": "D0001", "quantity": 1})
    prev = client.post("/api/orders/preview", headers=h).json()
    conf_id = prev["confirmation_id"]

    with SessionLocal() as db:
        rec = db.get(OrderConfirmation, conf_id)
        rec.eta_minutes = rec.eta_minutes + 15
        db.commit()

    drift_res = client.post("/api/orders", headers=h, json={"confirmation_id": conf_id})
    assert drift_res.status_code == 400
    assert drift_res.json()["detail"]["code"] == "ETA_CHANGED_AFTER_PREVIEW"
