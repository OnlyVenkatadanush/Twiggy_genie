"""Phases 4, 5, 6, 7 tests: Advanced Commerce, Group Genie 2.0, MCP Observability & Capabilities, Analytics & Map."""

import httpx
import pytest
from mcp.client.session import ClientSession
from mcp.client.streamable_http import streamable_http_client


def test_phase4_and_7_advanced_commerce_analytics_map_and_preferences(client):
    tok = client.post("/api/eval/token", json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 600}).json()["token"]
    headers = {"Authorization": f"Bearer {tok}"}

    # Smart basket optimizer ("3 people under 700")
    opt = client.post("/api/commerce/optimize-basket", headers=headers, json={"num_people": 3, "max_budget": 700})
    assert opt.status_code == 200
    assert opt.json()["feasible"] is True
    assert opt.json()["recommendations"][0]["total_cost"] <= 700

    # Alternative restaurant recovery for closed restaurant R013
    rec = client.post("/api/commerce/recover", headers=headers, json={"unavailable_restaurant_id": "R013"})
    assert rec.status_code == 200
    assert rec.json()["requires_fresh_confirmation"] is True
    assert rec.json()["recovered"] is True

    # Cross-restaurant dish comparison
    cmp_res = client.get("/api/dishes/compare?query=dosa", headers=headers)
    assert cmp_res.status_code == 200
    assert cmp_res.json()["total"] > 0

    # Menu image intelligence matching
    img_res = client.post(
        "/api/menu/match-image",
        headers=headers,
        json={"extracted_items": [{"name": "Masala Dosa", "price": 180}]},
    )
    assert img_res.status_code == 200
    assert img_res.json()["matched_count"] >= 1

    # Preference learning + reset
    client.post("/api/preferences/signals", headers=headers, json={"signal_type": "accepted", "cuisine": "South Indian", "spice_level": 2, "price": 180})
    learned = client.get("/api/preferences/learned", headers=headers).json()
    assert learned["signal_count"] == 1
    client.delete("/api/preferences/learned", headers=headers)
    assert client.get("/api/preferences/learned", headers=headers).json()["signal_count"] == 0

    # Map discovery & personal analytics & proactive opt-in
    map_res = client.get("/api/restaurants/map", headers=headers).json()
    assert len(map_res["restaurants"]) > 0
    assert "lat" in map_res["restaurants"][0]

    analytics = client.get("/api/analytics/personal", headers=headers).json()
    assert "total_orders" in analytics

    assert client.get("/api/notifications/proactive", headers=headers).json()["opted_in"] is False
    client.post("/api/notifications/opt-in?opt_in=true", headers=headers)
    assert client.get("/api/notifications/proactive", headers=headers).json()["opted_in"] is True


def test_phase5_group_genie_2_profiles_auth_safety_report_and_voting(client):
    host_tok = client.post("/api/eval/token", json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 1000}).json()["token"]
    h_headers = {"Authorization": f"Bearer {host_tok}"}

    grp = client.post("/api/group-orders", headers=h_headers, json={"title": "Sprint Lunch"}).json()
    code = grp["share_code"]

    # Participant joins with Jain diet + invite token
    join_res = client.post(
        f"/api/group-orders/{code}/join",
        json={"name": "Asha", "diet": "jain", "allergens": []},
    )
    assert join_res.status_code == 200
    p_data = join_res.json()
    invite_token = p_data["invite_token"]
    p_id = p_data["participant_id"]

    # Invalid invite token rejected
    bad_add = client.post(
        f"/api/group-orders/{code}/items",
        json={"participant_name": "Asha", "dish_id": "D0001", "quantity": 1, "invite_token": "invalid_tok"},
    )
    assert bad_add.status_code == 401

    # Valid invite token adds safe dish
    ok_add = client.post(
        f"/api/group-orders/{code}/items",
        json={"participant_name": "Asha", "dish_id": "D0013", "quantity": 1, "invite_token": invite_token},
    )
    assert ok_add.status_code == 200

    # Unauthenticated safety report rejected (privacy protection)
    unauth_report = client.get(f"/api/group-orders/{code}/safety-report")
    assert unauth_report.status_code == 401

    # Host gets full safety report; participant sees only their own row
    report = client.get(f"/api/group-orders/{code}/safety-report", headers=h_headers).json()
    assert report["all_passed"] is True
    assert len(report["participants"]) == 2
    assert "cross-contact" in report["cross_contact_warning"].lower()

    p_report = client.get(
        f"/api/group-orders/{code}/safety-report",
        headers={"X-Group-Invite-Token": invite_token},
    ).json()
    assert len(p_report["participants"]) == 1
    assert p_report["participants"][0]["participant"] == "Asha"

    opt = client.post(f"/api/group-orders/{code}/optimize", json={"num_people": 4, "max_budget": 1500}).json()
    assert opt["feasible"] is True

    vote = client.post(
        f"/api/group-orders/{code}/vote",
        json={"restaurant_id": "R001", "invite_token": invite_token},
    ).json()
    assert vote["tally"]["R001"] == 1


@pytest.mark.anyio
async def test_phase6_mcp_capabilities_structured_errors_and_observability(live_server_url):
    async with httpx.AsyncClient(timeout=20.0) as http_client:
        tok = (
            await http_client.post(
                f"{live_server_url}/api/eval/token",
                json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
            )
        ).json()["token"]

    auth_client = httpx.AsyncClient(headers={"Authorization": f"Bearer {tok}"}, timeout=20.0)
    async with auth_client:
        async with streamable_http_client(f"{live_server_url}/mcp", http_client=auth_client) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                caps = await session.call_tool("get_capabilities", {})
                assert not caps.is_error
                import json as _json
                caps_data = caps.structured_content or _json.loads(caps.content[0].text)
                assert caps_data["confirmation_policy"]["cart_version_bound"] is True

                bad = await session.call_tool("add_to_cart", {"dish_id": "D0002", "quantity": 1})
                assert bad.is_error

    async with httpx.AsyncClient(headers={"Authorization": f"Bearer {tok}"}, timeout=20.0) as http_client:
        obs = (await http_client.get(f"{live_server_url}/api/mcp/observability")).json()
        assert len(obs) >= 2
        assert any(o["tool_name"] == "add_to_cart" and o["success"] is False for o in obs)
