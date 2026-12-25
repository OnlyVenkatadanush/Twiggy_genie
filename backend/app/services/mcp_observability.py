"""MCP observability, correlation IDs, structured error formatting, and capability discovery."""

from __future__ import annotations

import json
import secrets
import time
from typing import Any, Callable

from mcp.server.mcpserver.exceptions import ToolError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import McpAuditLog, User

_SENSITIVE_KEYS = {"token", "bearer", "authorization", "password", "secret", "api_key"}


def _sanitize_summary(payload: dict[str, Any] | None) -> dict[str, Any]:
    if not payload:
        return {}
    clean: dict[str, Any] = {}
    for k, v in payload.items():
        if any(s in k.lower() for s in _SENSITIVE_KEYS):
            clean[k] = "[REDACTED]"
        else:
            clean[k] = v
    return clean


def format_structured_mcp_error(
    code: str,
    message: str,
    *,
    retryable: bool = False,
    suggestion: str = "Adjust arguments or search for an eligible alternative.",
    correlation_id: str | None = None,
) -> str:
    return json.dumps(
        {
            "code": code,
            "message": message,
            "retryable": retryable,
            "suggestion": suggestion,
            "correlation_id": correlation_id or f"mcp_{secrets.token_hex(6)}",
        }
    )


def record_mcp_audit(
    db: Session,
    *,
    correlation_id: str,
    tool_name: str,
    user_id: str | None,
    duration_ms: float,
    success: bool,
    error_code: str | None = None,
    request_summary: dict[str, Any] | None = None,
) -> None:
    db.add(
        McpAuditLog(
            correlation_id=correlation_id,
            tool_name=tool_name,
            user_id=user_id,
            duration_ms=round(duration_ms, 2),
            success=success,
            error_code=error_code,
            request_summary=_sanitize_summary(request_summary),
        )
    )
    db.commit()


def run_observed_mcp_tool(
    db: Session,
    user: User,
    tool_name: str,
    args_summary: dict[str, Any],
    fn: Callable[[], Any],
) -> Any:
    cid = f"mcp_{secrets.token_hex(6)}"
    t0 = time.perf_counter()
    try:
        result = fn()
        dur = (time.perf_counter() - t0) * 1000
        record_mcp_audit(
            db,
            correlation_id=cid,
            tool_name=tool_name,
            user_id=user.id,
            duration_ms=dur,
            success=True,
            request_summary=args_summary,
        )
        return result
    except Exception as exc:
        dur = (time.perf_counter() - t0) * 1000
        code = getattr(exc, "code", "MCP_TOOL_ERROR")
        msg = getattr(exc, "message", str(exc))
        retryable = code in ("CONFIRMATION_EXPIRED", "STALE_CONFIRMATION", "RATE_LIMITED")
        suggestion = (
            "Call preview_order again to get a fresh confirmation_id."
            if code in ("CONFIRMATION_EXPIRED", "STALE_CONFIRMATION", "CONFIRMATION_ALREADY_USED")
            else "Search for another eligible dish or check user profile constraints."
        )
        try:
            record_mcp_audit(
                db,
                correlation_id=cid,
                tool_name=tool_name,
                user_id=user.id,
                duration_ms=dur,
                success=False,
                error_code=code,
                request_summary=args_summary,
            )
        except Exception:
            pass
        raise ToolError(
            format_structured_mcp_error(
                code,
                msg,
                retryable=retryable,
                suggestion=suggestion,
                correlation_id=cid,
            )
        ) from exc


def list_mcp_audit_logs(db: Session, user_id: str, limit: int = 50) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(McpAuditLog)
        .where(McpAuditLog.user_id == user_id)
        .order_by(McpAuditLog.created_at.desc())
        .limit(limit)
    ).all()
    return [
        {
            "id": r.id,
            "correlation_id": r.correlation_id,
            "tool_name": r.tool_name,
            "user_id": r.user_id,
            "duration_ms": r.duration_ms,
            "success": r.success,
            "error_code": r.error_code,
            "request_summary": r.request_summary,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
