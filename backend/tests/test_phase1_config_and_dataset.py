"""Phase 1 verification tests: production security config, CORS, and dataset integrity."""

import json
from pathlib import Path

import pytest

from app.config import DEFAULT_DEV_JWT_SECRET, DEFAULT_DATA_DIR, Settings


def test_production_rejects_default_or_short_jwt_secret():
    s_default = Settings(app_env="production", app_secret=DEFAULT_DEV_JWT_SECRET)
    with pytest.raises(ValueError, match="APP_SECRET"):
        s_default.validate_runtime_security()

    s_short = Settings(app_env="production", app_secret="too-short")
    with pytest.raises(ValueError, match="APP_SECRET"):
        s_short.validate_runtime_security()

    s_valid = Settings(
        app_env="production",
        app_secret="a-very-strong-production-secret-key-at-least-32-chars",
    )
    s_valid.validate_runtime_security()


def test_cors_origins_never_include_wildcard():
    s_dev = Settings(
        app_env="development",
        frontend_origin="*",
        cors_origins="*,https://app.twiggy.example",
    )
    origins_dev = s_dev.get_cors_origins()
    assert "*" not in origins_dev
    assert "https://app.twiggy.example" in origins_dev
    assert "http://localhost:3000" in origins_dev

    s_prod = Settings(
        app_env="production",
        frontend_origin="https://twiggy.example",
        cors_origins="*,https://admin.twiggy.example",
    )
    origins_prod = s_prod.get_cors_origins()
    assert "*" not in origins_prod
    assert origins_prod == ["https://twiggy.example", "https://admin.twiggy.example"]


def test_dataset_integrity_counts_and_references():
    base = Path(DEFAULT_DATA_DIR)
    restaurants = json.loads((base / "restaurants.json").read_text(encoding="utf-8"))
    dishes = json.loads((base / "dishes.json").read_text(encoding="utf-8"))
    intents = json.loads((base / "intents.json").read_text(encoding="utf-8"))

    assert len(restaurants) == 120
    assert len(dishes) == 3000
    assert len(intents) == 40

    r_ids = {r["id"] for r in restaurants}
    d_ids = {d["id"] for d in dishes}
    assert len(r_ids) == 120
    assert len(d_ids) == 3000
    assert all(d["restaurant_id"] in r_ids for d in dishes)
    assert all(d["price"] > 0 and 0 <= d["spice_level"] <= 5 for d in dishes)
    assert all(0.0 <= r["rating"] <= 5.0 for r in restaurants)


def test_database_url_normalization_for_supabase_and_postgres():
    from app.db import _normalize_database_url

    assert _normalize_database_url("postgres://u:p@host:5432/db").startswith("postgresql+psycopg2://")
    assert _normalize_database_url("postgresql://u:p@host:6543/postgres").startswith("postgresql+psycopg2://")
    assert _normalize_database_url("postgresql+psycopg://u:p@host:6543/postgres").startswith("postgresql+psycopg2://")
    assert _normalize_database_url("sqlite:///./twiggy.db") == "sqlite:///./twiggy.db"
