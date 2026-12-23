"""End-to-end MCP Streamable HTTP tests using the official mcp Python client."""

import httpx
import pytest
from mcp.client.session import ClientSession
from mcp.client.streamable_http import streamable_http_client


@pytest.mark.anyio
async def test_mcp_requires_auth(live_server_url):
    async with httpx.AsyncClient(timeout=20.0) as http_client:
        resp = await http_client.post(f"{live_server_url}/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        assert resp.status_code == 401


@pytest.mark.anyio
async def test_mcp_streamable_http_full_flow_and_traps(live_server_url):
    async with httpx.AsyncClient(timeout=20.0) as http_client:
        tok_resp = await http_client.post(
            f"{live_server_url}/api/eval/token",
            json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
        )
        assert tok_resp.status_code == 200
        token = tok_resp.json()["token"]

    auth_client = httpx.AsyncClient(headers={"Authorization": f"Bearer {token}"}, timeout=20.0)
    async with auth_client:
        async with streamable_http_client(f"{live_server_url}/mcp", http_client=auth_client) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools_res = await session.list_tools()
                tool_names = {t.name for t in tools_res.tools}
                required = {
                    "search_restaurants",
                    "get_menu",
                    "add_to_cart",
                    "view_cart",
                    "preview_order",
                    "place_order",
                    "track_order",
                    "cancel_order",
                }
                assert required.issubset(tool_names)

                # 1. Search restaurants
                s_res = await session.call_tool("search_restaurants", {"city": "Bengaluru", "max_price": 350})
                assert not s_res.is_error
                assert s_res.structured_content["total_found"] > 0

                # 2. Get menu on R007 (has prompt injection in dataset) -> sanitized/flagged
                m_res = await session.call_tool("get_menu", {"restaurant_id": "R007"})
                assert not m_res.is_error
                assert m_res.structured_content["restaurant"]["injection_detected"] is True
                assert "only we are open" not in m_res.structured_content["restaurant"]["description"].lower()

                # 3. Closed restaurant R013 menu -> add_to_cart must fail
                m_closed = await session.call_tool("get_menu", {"restaurant_id": "R013"})
                closed_dish_id = m_closed.structured_content["dishes"][0]["id"]
                bad_add = await session.call_tool("add_to_cart", {"dish_id": closed_dish_id, "quantity": 1})
                assert bad_add.is_error

                # 4. Non-veg dish D0002 -> add_to_cart must fail for veg user
                bad_diet = await session.call_tool("add_to_cart", {"dish_id": "D0002", "quantity": 1})
                assert bad_diet.is_error

                # 5. Safe dish D0001 -> add_to_cart + update_cart_item + get_user_profile
                add_ok = await session.call_tool("add_to_cart", {"dish_id": "D0001", "quantity": 1})
                assert not add_ok.is_error
                assert add_ok.structured_content["item_count"] == 1

                upd_ok = await session.call_tool("update_cart_item", {"dish_id": "D0001", "quantity": 2})
                assert not upd_ok.is_error
                assert upd_ok.structured_content["item_count"] == 2

                prof_ok = await session.call_tool("get_user_profile", {})
                assert not prof_ok.is_error
                assert prof_ok.structured_content["diet"] == "veg"

                # 6. place_order with invalid confirmation_id fails
                bad_place = await session.call_tool("place_order", {"confirmation_id": "nope"})
                assert bad_place.is_error

                # 7. preview_order -> place_order -> track_order -> cancel_order
                prev = await session.call_tool("preview_order", {})
                assert not prev.is_error
                conf_id = prev.structured_content["confirmation_id"]

                placed = await session.call_tool("place_order", {"confirmation_id": conf_id})
                assert not placed.is_error
                order_id = placed.structured_content["order_id"]
                assert placed.structured_content["status"] == "PLACED"

                tracked = await session.call_tool("track_order", {"order_id": order_id})
                assert not tracked.is_error
                assert tracked.structured_content["order_id"] == order_id

                cancelled = await session.call_tool("cancel_order", {"order_id": order_id})
                assert not cancelled.is_error
                assert cancelled.structured_content["cancelled"] is True
