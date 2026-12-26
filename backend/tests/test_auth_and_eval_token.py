"""Auth, profile, eval token contract, and per-user isolation tests."""


def test_signup_login_and_profile_update(client):
    res = client.post(
        "/api/auth/signup",
        json={
            "email": "arjun@example.com",
            "password": "password123",
            "name": "Arjun",
            "city": "Bengaluru",
            "diet": "veg",
            "allergens": ["peanuts", "Dairy"],
            "budget": 450,
        },
    )
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["token"].startswith("twg_")
    assert data["user"]["allergens"] == ["peanut", "dairy"]
    assert data["user"]["diet"] == "veg"

    # Login works and returns valid token
    login = client.post("/api/auth/login", json={"email": "arjun@example.com", "password": "password123"})
    assert login.status_code == 200
    token = login.json()["token"]

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["budget"] == 450

    upd = client.put(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"city": "Mumbai", "diet": "jain", "budget": 600},
    )
    assert upd.status_code == 200
    assert upd.json()["city"] == "Mumbai"
    assert upd.json()["diet"] == "jain"
    assert upd.json()["budget"] == 600


def test_eval_token_contract_and_isolation(client):
    t1 = client.post(
        "/api/eval/token",
        json={"diet": "eggetarian", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
    )
    assert t1.status_code == 200
    d1 = t1.json()
    assert "token" in d1 and d1["profile"]["diet"] == "eggetarian"

    t2 = client.post(
        "/api/eval/token",
        json={"diet": "nonveg", "allergens": [], "city": "Bengaluru", "budget": 900},
    )
    assert t2.status_code == 200
    d2 = t2.json()
    assert d1["token"] != d2["token"]

    # User 1 adds safe veg dish D0001 to cart; User 2's cart must remain empty
    add1 = client.post(
        "/api/cart/items",
        headers={"Authorization": f"Bearer {d1['token']}"},
        json={"dish_id": "D0001", "quantity": 1},
    )
    assert add1.status_code == 200
    assert add1.json()["item_count"] == 1

    cart2 = client.get("/api/cart", headers={"Authorization": f"Bearer {d2['token']}"})
    assert cart2.status_code == 200
    assert cart2.json()["item_count"] == 0


def test_unauthenticated_requests_rejected(client):
    assert client.get("/api/cart").status_code == 401
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/cart", headers={"Authorization": "Bearer invalid_tok"}).status_code == 401


def test_location_resolve_and_custom_allergen_guardrail(client):
    # Resolve Hyderabad coordinates -> nearest hub should be Hyderabad
    loc = client.post("/api/location/resolve", json={"lat": 17.44, "lng": 78.38})
    assert loc.status_code == 200, loc.text
    loc_data = loc.json()
    assert loc_data["city"] == "Hyderabad"
    assert loc_data["in_service_radius"] is True
    assert loc_data["address"]

    # Custom allergen beyond the 7 preset tags (e.g. "masala" or "dosa" / "paneer") is persisted and blocks matching dishes
    tok_res = client.post(
        "/api/eval/token",
        json={"diet": "nonveg", "allergens": ["peanut", "dosa"], "city": "Bengaluru", "budget": 600},
    )
    assert tok_res.status_code == 200
    tok = tok_res.json()["token"]
    assert "dosa" in tok_res.json()["profile"]["allergens"]

    # Search for D0001 or Masala Dosa -> any dish with "dosa" in its name is blocked by custom allergen
    search = client.get(
        "/api/restaurants?city=Bengaluru&query=Dosa&limit=5",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert search.status_code == 200
    for rest in search.json()["restaurants"]:
        for dish in rest["matching_safe_dishes"]:
            assert "dosa" not in dish["name"].lower()
