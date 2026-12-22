"""Application configuration loaded from environment and .env."""

from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
DEFAULT_DATA_DIR = PROJECT_ROOT / "data" / "raw" / "twiggy_genie_v1"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Twiggy Genie API"
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'twiggy.db').as_posix()}"
    jwt_secret: str = "twiggy-dev-secret-key-change-in-production-2026"
    jwt_algorithm: str = "HS256"
    token_expire_hours: int = 72
    confirmation_ttl_minutes: int = 10
    high_value_threshold_inr: int = 2000
    delivery_fee_inr: int = 0

    data_dir: str = str(DEFAULT_DATA_DIR)
    frontend_origin: str = "http://localhost:3000"
    simulator_tick_seconds: int = 8
    enable_simulator: bool = True

    llm_provider: str = "auto"  # auto | gemini | openai | groq | openrouter | deterministic
    llm_model: str = ""
    gemini_api_key: str = ""
    openai_api_key: str = ""
    groq_api_key: str = ""
    openrouter_api_key: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
