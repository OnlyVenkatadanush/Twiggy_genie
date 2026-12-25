"""Router for Safety Audit Trail, Smart Basket Optimizer, Recovery, Preferences, Analytics, Map, Menu Matching & MCP Observability."""

from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User
from app.security import get_current_user
from app.services import advanced_commerce
from app.services.mcp_observability import list_mcp_audit_logs
from app.services.safety import list_safety_audit_logs

router = APIRouter(prefix="/api", tags=["intelligence"])


@router.get("/safety/audit")
def get_safety_audit(
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return list_safety_audit_logs(db, user.id, limit=limit)


@router.get("/mcp/observability")
def get_mcp_observability(
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return list_mcp_audit_logs(db, user.id, limit=limit)


class BasketOptimizeRequest(BaseModel):
    num_people: int = Field(default=3, ge=1, le=20)
    max_budget: int = Field(default=700, ge=50, le=100000)
    ranking_mode: str = "balanced"
    cuisine: str | None = None


@router.post("/commerce/optimize-basket")
def optimize_basket_endpoint(
    body: BasketOptimizeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.optimize_basket(
        db,
        user,
        num_people=body.num_people,
        max_budget=body.max_budget,
        ranking_mode=body.ranking_mode,
        cuisine=body.cuisine,
    )


class RecoverOrderRequest(BaseModel):
    unavailable_restaurant_id: str | None = None
    unavailable_dish_id: str | None = None


@router.post("/commerce/recover")
def recover_order_endpoint(
    body: RecoverOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.recover_unavailable_order(
        db,
        user,
        unavailable_restaurant_id=body.unavailable_restaurant_id,
        unavailable_dish_id=body.unavailable_dish_id,
    )


class PreferenceSignalRequest(BaseModel):
    signal_type: str = Field(..., pattern="^(accepted|rejected|ordered)$")
    cuisine: str | None = None
    dish_name: str | None = None
    spice_level: int | None = None
    price: int | None = None


@router.post("/preferences/signals")
def record_preference_endpoint(
    body: PreferenceSignalRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.record_preference_signal(
        db,
        user,
        signal_type=body.signal_type,
        cuisine=body.cuisine,
        dish_name=body.dish_name,
        spice_level=body.spice_level,
        price=body.price,
    )


@router.get("/preferences/learned")
def get_learned_preferences_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.get_learned_preferences(db, user)


@router.delete("/preferences/learned")
def reset_learned_preferences_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.reset_learned_preferences(db, user)


@router.get("/dishes/compare")
def compare_dishes_endpoint(
    query: str = Query(..., min_length=1),
    limit: int = Query(default=10, ge=1, le=30),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.compare_dishes_across_restaurants(db, user, query=query, limit=limit)


class MenuImageMatchRequest(BaseModel):
    extracted_items: list[dict[str, Any]] = Field(default_factory=list)


@router.post("/menu/match-image")
def match_menu_image_endpoint(
    body: MenuImageMatchRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.match_menu_image_items(db, user, body.extracted_items)


@router.get("/analytics/personal")
def personal_analytics_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.get_personal_analytics(db, user)


@router.get("/restaurants/map")
def map_restaurants_endpoint(
    open_only: bool = True,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.get_map_restaurants(db, user, open_only=open_only)


@router.post("/notifications/opt-in")
def set_proactive_opt_in(
    opt_in: bool = True,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user.proactive_opt_in = opt_in
    db.commit()
    return {"proactive_opt_in": user.proactive_opt_in}


@router.get("/notifications/proactive")
def get_proactive_notifications_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advanced_commerce.get_proactive_notifications(db, user)
