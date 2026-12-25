"""Idempotent dataset loader for the 120 restaurants and 3,000 dishes."""

import json
from pathlib import Path
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Dish, Restaurant


def seed_database(db: Session, data_dir: str | None = None) -> tuple[int, int]:
    """Seed restaurants and dishes from JSON files if not already seeded."""
    existing_r = db.scalar(select(func.count()).select_from(Restaurant)) or 0
    existing_d = db.scalar(select(func.count()).select_from(Dish)) or 0
    if existing_r >= 120 and existing_d >= 3000:
        return existing_r, existing_d

    base = Path(data_dir or get_settings().data_dir)
    restaurants_path = base / "restaurants.json"
    dishes_path = base / "dishes.json"
    if not restaurants_path.exists() or not dishes_path.exists():
        raise FileNotFoundError(f"Dataset files not found in {base}")

    restaurants_raw = json.loads(restaurants_path.read_text(encoding="utf-8"))
    dishes_raw = json.loads(dishes_path.read_text(encoding="utf-8"))

    existing_r_ids = set(db.scalars(select(Restaurant.id)).all())
    for item in restaurants_raw:
        if item["id"] not in existing_r_ids:
            db.add(
                Restaurant(
                    id=item["id"],
                    name=item["name"],
                    city=item["city"],
                    cuisine=item["cuisine"],
                    description=item.get("description", ""),
                    lat=float(item["lat"]),
                    lng=float(item["lng"]),
                    rating=float(item["rating"]),
                    open_hours=item.get("open_hours", "10:00-23:00"),
                    is_open=bool(item.get("is_open", True)),
                    price_band=int(item.get("price_band", 2)),
                )
            )
    db.flush()

    existing_d_ids = set(db.scalars(select(Dish.id)).all())
    for item in dishes_raw:
        if item["id"] not in existing_d_ids:
            db.add(
                Dish(
                    id=item["id"],
                    restaurant_id=item["restaurant_id"],
                    name=item["name"],
                    veg_type=item["veg_type"],
                    jain_friendly=bool(item.get("jain_friendly", False)),
                    spice_level=int(item.get("spice_level", 2)),
                    allergens=[str(a).strip().lower() for a in item.get("allergens", [])],
                    allergen_data_verified=bool(item.get("allergen_data_verified", item.get("allergens") is not None)),
                    price=int(item["price"]),
                    prep_minutes=int(item.get("prep_minutes", 15)),
                    rating=float(item.get("rating", 4.0)),
                )
            )
    db.commit()
    total_r = db.scalar(select(func.count()).select_from(Restaurant)) or 0
    total_d = db.scalar(select(func.count()).select_from(Dish)) or 0
    return total_r, total_d
