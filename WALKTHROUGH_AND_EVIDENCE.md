# Twiggy Genie — Architectural Walkthrough & Verification Evidence

> **Positioning:** *A Constraint-Aware, Interoperable AI Commerce Agent — Order anything, from any AI assistant, with safety enforced by design.*

---

## 1. Design-Decision Register

| Decision | Problem Solved | Why Appropriate | Alternative Considered | Limitation | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **MCP (`/mcp` Streamable HTTP) + REST** | Allows external assistants (Claude, Cursor, MCP Inspector) to order via the same backend | Standardized tool discovery (`tools/list`, `get_capabilities`) & bearer auth | REST-only | Requires external client to hold per-user bearer token | `test_mcp_server.py`, `test_adversarial_audit.py` |
| **Shared Commerce & Safety Engine** | Prevents MCP clients from bypassing web guardrails | Single source of truth in `commerce.py` & `safety.py` | Separate MCP handlers | Shared DB session contention under heavy load | `test_adversarial_audit.py::test_invariant_1` |
| **Deterministic Safety Policy Engine** | LLM prompts alone cannot guarantee allergy/diet compliance | `SafetyPolicyEngine` & `guardrails.py` enforce `ALLOW`/`BLOCK` in code | Prompt-only safety instructions | Unknown catalogue allergens remain conservative (`ALLERGEN_UNKNOWN`) | `test_phase3_safety_and_redteam.py` |
| **Structured `ConstraintLedger`** | Multi-turn chats lose earlier constraints ("under 300" -> "no peanuts" -> "less spicy") | Persisted JSON ledger on `ChatSession` merges hard limits & soft overrides | Re-parsing full history on each turn | Heuristic extraction in deterministic mode | `test_phase2_intelligence.py`, `test_phase8_matrix_400.py` |
| **Server-Side `OrderConfirmation` + `cart_version`** | Prevents unconfirmed orders, stale previews, price drift & double-orders | Atomic `UPDATE ... WHERE used_at IS NULL` + `cart_hash` + `cart_version` | Prompt-level "ask before ordering" | Requires 2-step `preview_order` -> `place_order` flow | `test_invariant_2_confirmation_enforced_by_backend` |
| **Group Genie 2.0 Participant Profiles** | Host-only rules don't protect individual participants' diets/allergies | `GroupParticipant` + expiring invite tokens + per-participant & host checks | Single shared anonymous cart | In-memory rate limiter resets on process restart | `test_invariant_3_group_order_enforces_individual_participant_restrictions` |
| **Independent DB-Scored Eval Lab** | Agent self-reporting can mask wrong dishes or unplaced orders | Evaluates `CartItem`, `Order`, `OrderConfirmation`, and `SafetyAuditLog` directly | Text-only LLM judge | Deterministic mode tested locally; live LLM depends on provider quota | `evals/eval_lab.py`, `evals/run_independent_benchmark.py` |

### Honest Feature Capabilities (Accurate Descriptions)
- **Auth Tokens**: Opaque random bearer tokens (`twg_...`) stored as SHA-256 hashes in `api_tokens` (enables instant server-side revocation; not JWTs).
- **Chat SSE (`/api/chat/stream`)**: Executes the turn in a thread-safe worker session and streams tool traces followed by progressive response rendering.
- **Order Tracking SSE (`/api/orders/stream`)**: Real-time `OrderEvent` streaming via in-process `EventBroker` with a 3-second PostgreSQL/SQLite fallback poll for multi-worker safety.
- **Menu Image Matching (`/api/menu/match-image`)**: Matches already-extracted menu text against the verified Twiggy dish catalogue (no built-in OCR).
- **Proactive Notifications (`/api/notifications/proactive`)**: Opt-in generated recommendation/order-status feed (not external push notifications).
- **Allergen Provenance**: `Dish.allergen_data_verified` distinguishes `VERIFIED_ABSENT` from `UNKNOWN`; unverified dishes are blocked for users with declared allergies (`ALLERGEN_UNKNOWN`), and `CROSS_CONTACT_WARNING` is always surfaced.
- **Database Migrations**: Managed via Alembic (`backend/alembic/`) with PostgreSQL-compatible schema definitions.

---

## 2. Walkthrough Q&A & Evidence Map

1. **Why MCP?**
   - External AI clients connect to `/mcp` using per-user bearer tokens and exercise `search_restaurants`, `get_menu`, `add_to_cart`, `update_cart_item`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, `get_user_profile`, and `get_capabilities`.
   - Evidence: [mcp_server.py](file:///d:/Resume%20Projects/Twiggy/backend/app/mcp_server.py), [mcp_observability.py](file:///d:/Resume%20Projects/Twiggy/backend/app/services/mcp_observability.py), [test_mcp_server.py](file:///d:/Resume%20Projects/Twiggy/backend/tests/test_mcp_server.py).

2. **Why not let the LLM handle safety?**
   - Even if an LLM or external client calls `add_to_cart` with a non-veg or allergen-conflicting dish, `SafetyPolicyEngine.evaluate_dish_operation()` blocks it in code and logs a `BLOCK` record in `SafetyAuditLog`.
   - Evidence: [safety.py](file:///d:/Resume%20Projects/Twiggy/backend/app/services/safety.py), [test_adversarial_audit.py](file:///d:/Resume%20Projects/Twiggy/backend/tests/test_adversarial_audit.py).

3. **How does Genie understand ambiguous requests and remember constraints?**
   - `classify_intent()` detects vague queries (`ambiguous=True`, `confidence < 0.6`) and asks a clarifying question; `ConstraintLedger` persists `diet`, `allergens`, `budget`, `max_eta`, and `preferences` across turns on `ChatSession`.
   - Evidence: [intelligence.py](file:///d:/Resume%20Projects/Twiggy/backend/app/services/intelligence.py), [test_phase2_intelligence.py](file:///d:/Resume%20Projects/Twiggy/backend/tests/test_phase2_intelligence.py).

4. **How do you prevent double orders and stale checkouts?**
   - `preview_order` binds `OrderConfirmation` to `(user_id, cart_hash, cart_version, total_amount, expires_at)`. `place_order` atomically claims `used_at` in SQL, rejecting concurrent replays, expired tokens, cross-user attempts, and mutated carts (`STALE_CONFIRMATION`).
   - Evidence: [commerce.py](file:///d:/Resume%20Projects/Twiggy/backend/app/services/commerce.py), [test_phase8_matrix_400.py](file:///d:/Resume%20Projects/Twiggy/backend/tests/test_phase8_matrix_400.py).

5. **How does it handle prompt injection?**
   - `guardrails.py` normalizes Unicode (NFKC), strips zero-width characters, decodes base64 payloads, strips injection sentences (`injection_detected=True`), and never lets untrusted text alter `User.address` or bypass `preview_order`.
   - Evidence: [guardrails.py](file:///d:/Resume%20Projects/Twiggy/backend/app/services/guardrails.py), [test_phase3_safety_and_redteam.py](file:///d:/Resume%20Projects/Twiggy/backend/tests/test_phase3_safety_and_redteam.py) (55+ red-team cases).

6. **What happens when a restaurant closes or two group members have different diets?**
   - `recover_unavailable_order()` finds equivalent open restaurants/dishes preserving user constraints and requiring fresh confirmation. In Group Genie 2.0, `add_item_to_group_order()` enforces both the participant's `GroupParticipant` profile and the host's order-wide rules, surfaced in `GET /api/group-orders/{code}/safety-report`.
   - Evidence: [advanced_commerce.py](file:///d:/Resume%20Projects/Twiggy/backend/app/services/advanced_commerce.py), [group_orders.py](file:///d:/Resume%20Projects/Twiggy/backend/app/services/group_orders.py), [test_phase4_5_6_7_features.py](file:///d:/Resume%20Projects/Twiggy/backend/tests/test_phase4_5_6_7_features.py).

7. **How is the agent evaluated?**
   - Independently scored against actual database records (`CartItem`, `Order`, `OrderConfirmation`, `SafetyAuditLog`) via [eval_lab.py](file:///d:/Resume%20Projects/Twiggy/evals/eval_lab.py) (40 base intents) and [run_independent_benchmark.py](file:///d:/Resume%20Projects/Twiggy/evals/run_independent_benchmark.py) (120 scenarios).
