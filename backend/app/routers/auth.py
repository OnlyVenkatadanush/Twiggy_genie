"""Authentication, user profile, and automated test eval-token endpoints."""

import math
import secrets
from fastapi import APIRouter, Depends, HTTPException, status
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User
from app.schemas import (
    AuthResponse,
    EvalTokenRequest,
    EvalTokenResponse,
    LocationResolveRequest,
    LocationResolveResponse,
    LoginRequest,
    ProfileUpdateRequest,
    SignupRequest,
    UserProfileOut,
)
from app.security import (
    CITY_DEFAULT_COORDS,
    default_coords_for_city,
    get_current_user,
    hash_password,
    issue_user_token,
    normalize_city,
    verify_password,
)
from app.services.guardrails import normalize_allergens, normalize_diet

router = APIRouter(prefix="/api", tags=["auth"])


def _to_profile(user: User) -> UserProfileOut:
    return UserProfileOut(
        id=user.id,
        email=user.email,
        name=user.name,
        city=user.city,
        address=user.address,
        lat=user.lat,
        lng=user.lng,
        diet=user.diet,
        allergens=list(user.allergens or []),
        budget=user.budget,
    )


@router.post("/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, db: Session = Depends(get_db)) -> AuthResponse:
    email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="Email is already registered.")

    city = normalize_city(payload.city)
    def_lat, def_lng, def_addr = default_coords_for_city(city)
    user = User(
        email=email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        city=city,
        address=payload.address.strip() if payload.address else def_addr,
        lat=payload.lat if payload.lat is not None else def_lat,
        lng=payload.lng if payload.lng is not None else def_lng,
        diet=normalize_diet(payload.diet),
        allergens=normalize_allergens(payload.allergens),
        budget=payload.budget,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = issue_user_token(db, user, label="signup")
    return AuthResponse(token=token, user=_to_profile(user))


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> AuthResponse:
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = issue_user_token(db, user, label="login")
    return AuthResponse(token=token, user=_to_profile(user))


@router.get("/auth/me", response_model=UserProfileOut)
def get_me(user: User = Depends(get_current_user)) -> UserProfileOut:
    return _to_profile(user)


@router.put("/auth/me", response_model=UserProfileOut)
def update_me(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileOut:
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.city is not None:
        city = normalize_city(payload.city)
        user.city = city
        if payload.lat is None or payload.lng is None:
            def_lat, def_lng, def_addr = default_coords_for_city(city)
            user.lat = def_lat
            user.lng = def_lng
            if payload.address is None:
                user.address = def_addr
    if payload.address is not None:
        user.address = payload.address.strip()
    if payload.lat is not None:
        user.lat = payload.lat
    if payload.lng is not None:
        user.lng = payload.lng
    if payload.diet is not None:
        user.diet = normalize_diet(payload.diet)
    if payload.allergens is not None:
        user.allergens = normalize_allergens(payload.allergens)
    if payload.budget is not None:
        user.budget = payload.budget

    db.commit()
    db.refresh(user)
    return _to_profile(user)


@router.post("/eval/token", response_model=EvalTokenResponse)
def create_eval_token(payload: EvalTokenRequest, db: Session = Depends(get_db)) -> EvalTokenResponse:
    """Create a fresh isolated user with the requested profile and return a bearer token usable on /mcp and /api."""
    city = normalize_city(payload.city)
    def_lat, def_lng, def_addr = default_coords_for_city(city)
    uid = secrets.token_hex(6)
    user = User(
        email=f"eval_{uid}@twiggy.local",
        name=payload.name or f"Eval User ({city})",
        password_hash=hash_password(secrets.token_urlsafe(16)),
        city=city,
        address=payload.address.strip() if payload.address else def_addr,
        lat=payload.lat if payload.lat is not None else def_lat,
        lng=payload.lng if payload.lng is not None else def_lng,
        diet=normalize_diet(payload.diet),
        allergens=normalize_allergens(payload.allergens),
        budget=payload.budget,
        is_eval_user=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = issue_user_token(db, user, label="eval")
    return EvalTokenResponse(token=token, user_id=user.id, profile=_to_profile(user))


def _dist_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)), 2)


@router.post("/location/resolve", response_model=LocationResolveResponse)
async def resolve_location(payload: LocationResolveRequest) -> LocationResolveResponse:
    """Resolve browser GPS coordinates to the nearest Twiggy city and a readable address."""
    best_city_key = "bengaluru"
    best_dist = float("inf")
    for city_key, (clat, clng, _addr) in CITY_DEFAULT_COORDS.items():
        d = _dist_km(payload.lat, payload.lng, clat, clng)
        if d < best_dist:
            best_dist = d
            best_city_key = city_key

    canonical_city = normalize_city(best_city_key)
    in_radius = best_dist <= 60.0
    detected_place: str | None = None
    address = f"GPS ({payload.lat:.4f}, {payload.lng:.4f}) · {canonical_city}"

    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(
                "https://nominatim.openstreetmap.org/reverse",
                params={"format": "jsonv2", "lat": payload.lat, "lon": payload.lng, "zoom": 16},
                headers={"User-Agent": "TwiggyGenie/1.0 (local-dev)"},
            )
            if resp.status_code == 200:
                data = resp.json()
                addr_obj = data.get("address") or {}
                parts = [
                    addr_obj.get("road") or addr_obj.get("neighbourhood") or addr_obj.get("suburb"),
                    addr_obj.get("city") or addr_obj.get("town") or addr_obj.get("state_district"),
                    addr_obj.get("state"),
                ]
                compact = ", ".join(p for p in parts if p)
                if compact:
                    detected_place = compact
                    address = compact
                elif data.get("display_name"):
                    short = ", ".join(s.strip() for s in str(data["display_name"]).split(",")[:3])
                    detected_place = short
                    address = short
    except Exception:
        pass

    return LocationResolveResponse(
        city=canonical_city,
        address=address,
        lat=round(payload.lat, 6),
        lng=round(payload.lng, 6),
        nearest_hub_distance_km=best_dist,
        detected_place=detected_place,
        in_service_radius=in_radius,
    )
