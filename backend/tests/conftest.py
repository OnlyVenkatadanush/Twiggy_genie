"""Pytest fixtures providing an isolated database and running FastAPI + MCP ASGI app."""

import os
from pathlib import Path
import socket
import threading
import time
import pytest
from fastapi.testclient import TestClient
import uvicorn

# Configure test DB before importing app modules
TEST_DB_PATH = Path(__file__).resolve().parent / "test_twiggy.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH.as_posix()}"
os.environ["LLM_PROVIDER"] = "deterministic"
os.environ["ENABLE_SIMULATOR"] = "false"

from app.config import get_settings  # noqa: E402
get_settings.cache_clear()

from app.db import Base, engine, SessionLocal  # noqa: E402
from app.main import create_app  # noqa: E402
from app.seed import seed_database  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield
    engine.dispose()
    if TEST_DB_PATH.exists():
        try:
            TEST_DB_PATH.unlink()
        except OSError:
            pass


@pytest.fixture()
def client():
    app = create_app(enable_simulator=False)
    with TestClient(app) as c:
        yield c


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="session")
def live_server_url():
    """Spin up a real Uvicorn HTTP server for end-to-end Streamable HTTP MCP client tests."""
    port = _free_port()
    app = create_app(enable_simulator=False)
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    deadline = time.time() + 15
    import httpx as _httpx
    while time.time() < deadline:
        if server.started:
            try:
                r = _httpx.get(f"http://127.0.0.1:{port}/health", timeout=1.0)
                if r.status_code == 200:
                    break
            except Exception:
                pass
        time.sleep(0.1)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(timeout=5)
