"""Twiggy Genie FastAPI + MCP Streamable HTTP application entrypoint."""

import asyncio
from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import get_settings
from app.db import SessionLocal, init_db
from app.mcp_server import create_mcp_server
from app.routers import auth, chat, commerce, group_orders, intelligence
from app.seed import seed_database
from app.services.simulator import run_simulator_loop

logger = logging.getLogger(__name__)


class TwiggyASGIApp:
    """Routes /mcp (and /mcp/) directly to MCP Streamable HTTP ASGI app without 307 redirects."""

    def __init__(self, fastapi_app: FastAPI, mcp_app: ASGIApp) -> None:
        self.fastapi_app = fastapi_app
        self.mcp_app = mcp_app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope.get("path") in ("/mcp", "/mcp/"):
            patched_scope = dict(scope)
            patched_scope["path"] = "/mcp"
            await self.mcp_app(patched_scope, receive, send)
            return
        await self.fastapi_app(scope, receive, send)


def create_app(*, enable_simulator: bool | None = None) -> TwiggyASGIApp:
    settings = get_settings()
    settings.validate_runtime_security()
    sim_enabled = settings.enable_simulator if enable_simulator is None else enable_simulator
    mcp_server, mcp_app = create_mcp_server()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        init_db()
        db = SessionLocal()
        try:
            r_count, d_count = seed_database(db)
            logger.info("Seeded database: %s restaurants, %s dishes", r_count, d_count)
        finally:
            db.close()

        stop_event = asyncio.Event()
        sim_task = None
        if sim_enabled:
            sim_task = asyncio.create_task(run_simulator_loop(stop_event))

        async with mcp_server.session_manager.run():
            try:
                yield
            finally:
                stop_event.set()
                if sim_task is not None:
                    await sim_task

    fastapi_app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
    )

    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.get_cors_origins(),
        allow_origin_regex=settings.cors_origin_regex or None,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @fastapi_app.get("/health")
    def health() -> dict:
        return {"status": "ok", "service": "twiggy-genie", "mcp_endpoint": "/mcp"}

    fastapi_app.include_router(auth.router)
    fastapi_app.include_router(commerce.router)
    fastapi_app.include_router(chat.router)
    fastapi_app.include_router(group_orders.router)
    fastapi_app.include_router(intelligence.router)

    return TwiggyASGIApp(fastapi_app, mcp_app)


app = create_app()
