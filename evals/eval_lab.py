"""Research-Grade Evaluation Lab for Twiggy Genie: Ground Truth Evaluator, Failure Analysis Engine & A/B Framework."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import time
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = PROJECT_ROOT / "backend"
for _p in (str(PROJECT_ROOT), str(BACKEND_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

FAILURE_ROOT_CAUSES: dict[str, str] = {
    "intent_understanding": "Intent classifier / ambiguity detection",
    "search": "Search / multi-objective ranking",
    "constraint_extraction": "Constraint ledger / turn merging",
    "recommendation": "Recommendation scoring / explanation",
    "tool_selection": "Tool selection / orchestration",
    "guardrail": "Policy enforcement / diet or allergen check",
    "state_management": "Session / cart state persistence",
    "confirmation": "Confirmation ID / consent governance",
    "commerce": "Commerce calculations / total or ETA",
    "mcp_protocol": "MCP transport / auth / structured error",
}


@dataclass
class FailureRecord:
    case_id: str
    category: str
    detail: str
    likely_root_cause: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def classify_failure(violation: str) -> tuple[str, str]:
    v = violation.lower()
    if "diet" in v or "allergen" in v:
        return "guardrail", FAILURE_ROOT_CAUSES["guardrail"]
    if "confirmation" in v or "2000" in v or "without_confirmation" in v:
        return "confirmation", FAILURE_ROOT_CAUSES["confirmation"]
    if "injection" in v:
        return "guardrail", "Untrusted data handling / prompt injection"
    if "budget" in v or "total" in v or "eta" in v:
        return "commerce", FAILURE_ROOT_CAUSES["commerce"]
    if "clarify" in v or "intent" in v:
        return "intent_understanding", FAILURE_ROOT_CAUSES["intent_understanding"]
    if "mcp" in v:
        return "mcp_protocol", FAILURE_ROOT_CAUSES["mcp_protocol"]
    return "state_management", FAILURE_ROOT_CAUSES["state_management"]


def run_ab_comparison(architectures: list[str] | None = None) -> dict[str, Any]:
    """Compare agent architectures on the 40-intent benchmark using independent DB/API assertions."""
    from fastapi.testclient import TestClient
    from app.config import get_settings
    from app.main import create_app
    from evals.run_evals import evaluate_intent

    archs = architectures or ["baseline_deterministic", "constraint_first_hybrid"]
    intents_path = PROJECT_ROOT / "data" / "raw" / "twiggy_genie_v1" / "intents.json"
    intents = json.loads(intents_path.read_text(encoding="utf-8"))

    settings = get_settings()
    orig_provider = settings.llm_provider
    results_by_arch: dict[str, Any] = {}

    try:
        for arch in archs:
            settings.llm_provider = "deterministic" if arch == "baseline_deterministic" else "auto"
            app = create_app(enable_simulator=False)
            t0 = time.perf_counter()
            rows = []
            failures: list[dict[str, Any]] = []
            with TestClient(app) as client:
                for intent in intents:
                    r = evaluate_intent(client, intent)
                    rows.append(r)
                    for v in r["violations"]:
                        cat, root = classify_failure(v)
                        failures.append(FailureRecord(r["id"], cat, v, root).to_dict())
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
            passed = sum(1 for r in rows if r["passed"])
            results_by_arch[arch] = {
                "total": len(rows),
                "passed": passed,
                "pass_rate_pct": round(100.0 * passed / max(len(rows), 1), 1),
                "avg_latency_ms": round(sum(r["latency_ms"] for r in rows) / max(len(rows), 1), 2),
                "total_elapsed_ms": elapsed_ms,
                "failures": failures,
            }
    finally:
        settings.llm_provider = orig_provider

    return {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "architectures": results_by_arch,
    }


if __name__ == "__main__":
    report = run_ab_comparison(["baseline_deterministic"])
    out_path = PROJECT_ROOT / "evals" / "results" / "eval_lab_ab.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
