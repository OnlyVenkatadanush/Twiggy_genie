"""SQLAlchemy engine and session management (SQLite local, Postgres/Supabase ready)."""

from collections.abc import Generator
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def _build_engine(database_url: str):
    is_sqlite = database_url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    engine = create_engine(
        database_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        future=True,
    )
    if is_sqlite:
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()
    return engine


settings = get_settings()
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
            if not inspector.has_table(table):
                continue
            existing = {c["name"] for c in inspector.get_columns(table)}
            for col_name, col_ddl in cols:
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_ddl}"))


def init_db() -> None:
    from app import models  # noqa: F401
    Base.metadata.create_all(bind=engine)
    _apply_column_migrations()
