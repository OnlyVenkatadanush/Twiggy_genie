"""Authentication helpers, password hashing, bearer token issuance/verification, and city coordinates."""

from datetime import datetime, timedelta, timezone
import hashlib
import secrets

import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import ApiToken, User

CITY_DEFAULT_COORDS: dict[str, tuple[float, float, str]] = {
    "bengaluru": (12.96801, 77.58710, "Indiranagar / MG Road, Bengaluru"),
    "mumbai": (19.05897, 72.87822, "Bandra Kurla Complex, Mumbai"),
    "delhi": (28.62248, 77.21457, "Connaught Place, New Delhi"),
    "hyderabad": (17.38923, 78.48036, "Banjara Hills, Hyderabad"),
    "chennai": (13.06893, 80.27467, "T. Nagar / Mylapore, Chennai"),
    "pune": (18.51159, 73.87447, "Koregaon Park, Pune"),
}

CANONICAL_CITIES: dict[str, str] = {
    "bengaluru": "Bengaluru",
    "bangalore": "Bengaluru",
    "mumbai": "Mumbai",
    "bombay": "Mumbai",
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "hyderabad": "Hyderabad",
    "chennai": "Chennai",
    "madras": "Chennai",
    "pune": "Pune",
}


def normalize_city(city: str | None) -> str:
    if not city:
        return "Bengaluru"
    cleaned = city.strip().lower()
    return CANONICAL_CITIES.get(cleaned, city.strip().title())


def default_coords_for_city(city: str) -> tuple[float, float, str]:
    key = normalize_city(city).lower()
    return CITY_DEFAULT_COORDS.get(key, CITY_DEFAULT_COORDS["bengaluru"])


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def issue_user_token(db: Session, user: User, label: str = "session") -> str:
    settings = get_settings()
    raw_token = f"twg_{secrets.token_urlsafe(32)}"
    expires_at = datetime.now(timezone.utc) + timedelta(hours=settings.token_expire_hours)
    record = ApiToken(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        label=label,
        expires_at=expires_at,
        revoked=False,
    )
    db.add(record)
    db.commit()
    return raw_token


def resolve_user_by_token(db: Session, raw_token: str) -> User | None:
    if not raw_token:
        return None
    token_hash = hash_token(raw_token.strip())
    record = db.scalar(select(ApiToken).where(ApiToken.token_hash == token_hash, ApiToken.revoked.is_(False)))
    if record is None:
        return None
    now = datetime.now(timezone.utc)
    exp = record.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        return None
    return db.get(User, record.user_id)


_bearer = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = resolve_user_by_token(db, credentials.credentials)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
