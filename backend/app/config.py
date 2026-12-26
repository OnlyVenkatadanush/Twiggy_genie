"""Application configuration loaded from environment and .env."""

from functools import lru_cache
from pathlib import Path
from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
DEFAULT_DATA_DIR = PROJECT_ROOT / "data" / "raw" / "twiggy_genie_v1"
DEFAULT_DEV_APP_SECRET = "twiggy-dev-secret-key-change-in-production-2026"
DEFAULT_DEV_JWT_SECRET = DEFAULT_DEV_APP_SECRET


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Twiggy Genie API"
    app_env: str = "development"  # development | test | production
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'twiggy.db').as_posix()}"
    db_schema: str = "twiggy"
    app_secret: str = Field(
        default=DEFAULT_DEV_APP_SECRET,
        validation_alias=AliasChoices("APP_SECRET", "JWT_SECRET", "app_secret", "jwt_secret"),
    )
    token_expire_hours: int = 72
    confirmation_ttl_minutes: int = 10
    high_value_threshold_inr: int = 2000
    delivery_fee_inr: int = 0

    data_dir: str = str(DEFAULT_DATA_DIR)
    public_base_url: str = "http://localhost:8000"
    frontend_origin: str = "http://localhost:3000"
    cors_origins: str = ""
    cors_origin_regex: str = r"^https://[a-zA-Z0-9-]+\.vercel\.app$"
    simulator_tick_seconds: int = 8
    enable_simulator: bool = True

    llm_provider: str = "auto"  # auto | gemini | openai | groq | openrouter | deterministic
    llm_model: str = ""
    gemini_api_key: str = ""
    openai_api_key: str = ""
    groq_api_key: str = ""
    openrouter_api_key: str = ""

    def validate_runtime_security(self) -> None:
        """Reject insecure default secrets when running in production mode."""
        if self.app_env.strip().lower() == "production":
            secret = (self.app_secret or "").strip()
            if not secret or secret == DEFAULT_DEV_APP_SECRET or len(secret) < 32:
                raise ValueError(
                    "Production mode requires a strong APP_SECRET / JWT_SECRET (>= 32 chars, not the default dev secret)."
                )

    def get_cors_origins(self) -> list[str]:
        """Return explicit CORS origins without wildcard '*' alongside credentials."""
        candidates: list[str] = []
        if self.frontend_origin:
            candidates.append(self.frontend_origin.strip())
        if self.cors_origins:
            candidates.extend(o.strip() for o in self.cors_origins.split(",") if o.strip())
        if self.app_env.strip().lower() != "production":
            candidates.extend(
                [
                    "http://localhost:3000",
                    "http://127.0.0.1:3000",
                    "http://localhost:3001",
                    "http://127.0.0.1:3001",
                ]
            )
        deduped: list[str] = []
        for origin in candidates:
            cleaned = origin.rstrip("/")
            if cleaned and cleaned != "*" and cleaned not in deduped:
                deduped.append(cleaned)
        return deduped


@lru_cache
def get_settings() -> Settings:
    return Settings()
