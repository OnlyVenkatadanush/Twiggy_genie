"""SQLAlchemy engine and session management (SQLite local, Postgres/Supabase ready)."""

from collections.abc import Generator
from sqlalchemy import MetaData, create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


def _normalize_database_url(database_url: str) -> str:
    url = database_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+psycopg2://" + url[len("postgres://") :]
    elif url.startswith("postgresql+psycopg://"):
        url = "postgresql+psycopg2://" + url[len("postgresql+psycopg://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg2://" + url[len("postgresql://") :]
    return url


def _resolve_db_schema(database_url: str, configured_schema: str | None) -> str | None:
    norm = _normalize_database_url(database_url)
    if norm.startswith("sqlite"):
        return None
    cleaned = (configured_schema or "").strip()
    return cleaned or None


def _build_engine(database_url: str):
    url = _normalize_database_url(database_url)
    is_sqlite = url.startswith("sqlite")
    connect_args: dict = {}
    engine_kwargs: dict = {"pool_pre_ping": True, "future": True}

    if is_sqlite:
        connect_args["check_same_thread"] = False
    else:
        if ("supabase.co" in url or "supabase.com" in url) and "sslmode=" not in url:
            connect_args["sslmode"] = "require"
        engine_kwargs.update({"pool_size": 5, "max_overflow": 10, "pool_recycle": 300})

    engine = create_engine(url, connect_args=connect_args, **engine_kwargs)
    if is_sqlite:
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()
    return engine


settings = get_settings()
DB_SCHEMA = _resolve_db_schema(settings.database_url, settings.db_schema)


class Base(DeclarativeBase):
    metadata = MetaData(schema=DB_SCHEMA)


engine = _build_engine(settings.database_url)
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False, class_=Session)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _apply_column_migrations() -> None:
    """Idempotently add new columns to existing SQLite/Postgres tables."""
    inspector = inspect(engine)
    migrations: dict[str, list[tuple[str, str]]] = {
        "users": [
            ("cart_version", "INTEGER DEFAULT 1"),
            ("failed_checkout_attempts", "INTEGER DEFAULT 0"),
            ("proactive_opt_in", "BOOLEAN DEFAULT FALSE"),
        ],
        "dishes": [
            ("allergen_data_verified", "BOOLEAN DEFAULT FALSE"),
        ],
        "order_confirmations": [
            ("cart_version", "INTEGER DEFAULT 1"),
            ("subtotal", "INTEGER DEFAULT 0"),
        ],
        "chat_sessions": [
            ("constraint_ledger", "JSON"),
            ("conversation_state", "JSON"),
        ],
        "group_orders": [
            ("budget_limit", "INTEGER"),
        ],
        "group_order_items": [
            ("participant_id", "VARCHAR(36)"),
            ("approved", "BOOLEAN DEFAULT TRUE"),
        ],
    }
    with engine.begin() as conn:
        for table, cols in migrations.items():
            if not inspector.has_table(table, schema=DB_SCHEMA):
                continue
            existing = {c["name"] for c in inspector.get_columns(table, schema=DB_SCHEMA)}
            qualified = f'"{DB_SCHEMA}"."{table}"' if DB_SCHEMA else f'"{table}"'
            for col_name, col_ddl in cols:
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {qualified} ADD COLUMN {col_name} {col_ddl}"))


def init_db() -> None:
    from app import models  # noqa: F401
    if DB_SCHEMA:
        with engine.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{DB_SCHEMA}"'))
    Base.metadata.create_all(bind=engine)
    _apply_column_migrations()
