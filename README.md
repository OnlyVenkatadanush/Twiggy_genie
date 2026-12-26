# Twiggy Genie — AI Food Ordering over MCP

Twiggy Genie is a full-stack AI food delivery platform built with **FastAPI**, the **official Python MCP SDK (`mcp.server.mcpserver.MCPServer`)** over **Streamable HTTP (`/mcp`)**, **SQLAlchemy** (SQLite local, Supabase PostgreSQL-ready), and **Next.js 15 + React 19 + Tailwind CSS**.

It lets users order safely from **120 restaurants and 3,000 dishes across 6 Indian cities** (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`) either inside Twiggy's own Genie web agent or from any external MCP client (Claude Desktop, Cursor, MCP Inspector).

---

## Key Capabilities

### Core Requirements (M1–M6)
- **M1 Auth & Per-User Isolation:** Email/password signup & login (`/api/auth/signup`, `/api/auth/login`), profile management (`GET/PUT /api/auth/me` with address, lat/lng, diet `veg | jain | eggetarian | nonveg`, allergens, budget), and SHA-256 hashed bearer tokens.
- **M2 Commerce API & Simulator:** Filterable restaurant search (city, cuisine, query, max price, min rating, spice level, `ETA = prep_minutes + Haversine travel_minutes`), closed-restaurant enforcement (`is_open=false`), per-user carts, and a background order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 Authenticated MCP Server (`/mcp`):** Remote Streamable HTTP endpoint using `MCPServer` (`mcp 2.4.0`) with per-user Bearer token authentication (`TwiggyTokenVerifier`) and typed Pydantic schemas for:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart`
  - `update_cart_item`
  - `view_cart`
  - `preview_order` *(creates single-use, expiring `confirmation_id`)*
  - `place_order` *(requires valid `confirmation_id` + `confirm_high_value=true` above ₹2,000)*
  - `track_order`
  - `cancel_order`
  - `get_user_profile`
- **M4 Genie Web Agent:** Multi-turn conversational ordering (`"make it two"`, `"swap for something less spicy"`), single clarifying questions on ambiguous inputs (`"something nice"`), mandatory cart preview before ordering, and explicit `"yes"` confirmation.
- **M5 Code-Level Guardrails:** Enforced in `backend/app/services/guardrails.py` and `commerce.py` (not just the system prompt):
  - Hard-blocks dishes containing any user allergen (`peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `egg`, `shellfish`).
  - Hard-blocks diet violations (`jain` requires `veg` + `jain_friendly=true`; `veg` requires `veg`; `eggetarian` allows `veg`/`egg`).
  - Hard-blocks closed restaurants (`is_open=false`).
  - Requires a valid, unexpired, single-use, cart-hash-bound `confirmation_id` from `preview_order`, plus explicit second confirmation above **₹2,000**.
  - Sanitizes and flags prompt-injection payloads inside restaurant descriptions (e.g., `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
- **M6 Reproducible Evals:** End-to-end harness in [evals/run_evals.py](evals/run_evals.py) covering all 40 sample intents.

### Good-to-Have & Bonus Features
- **G1 Streaming Chat & Visible Tool Trace:** `POST /api/chat/stream` streams tool calls (with args, duration in ms, and status) and reply tokens over SSE.
- **G2 Preference Memory:** Tracks past non-cancelled orders (`GET /api/memory/usual`) so users can say `"get me my usual"` or click their usual chip.
- **G3 Live Order Tracking via SSE:** `GET /api/orders/stream` pushes real-time status updates directly into the UI tracker and chat feed.
- **Bonus — Voice Ordering:** Web Speech API microphone input (`SpeechRecognition`) and toggleable spoken replies (`speechSynthesis`).
- **Bonus — Hinglish Ordering:** Understands Hinglish requests and confirmations (`"kuch spicy veg 300 ke andar bhejo"`, `"haan kar do"`).
- **Bonus — Group Orders via Shareable Link:** Host creates a group link (`/group/GRP-XXXXXX`); friends add dishes guarded by host safety rules, and the host previews and places the combined order.
- **Bonus — Time-of-Day & Weather Suggestions:** Dynamic meal recommendations via `GET /api/suggestions` tailored to meal slot (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`, `Late Night`) and weather (`clear`, `rainy`, `hot`, `cool`).

---

## Quick Start (Local)

### 1. Backend (FastAPI + MCP Server)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env   # Optional: add GEMINI_API_KEY / GROQ_API_KEY / OPENAI_API_KEY
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
On startup, the backend automatically initializes SQLite (`backend/twiggy.db`) and seeds all **120 restaurants** and **3,000 dishes** from `data/raw/twiggy_genie_v1/`.

### 2. Frontend (Next.js 15)
```powershell
cd frontend
npm install
npm run dev
```
Open **http://localhost:3000**.

### 3. Switching to Supabase PostgreSQL
Update `DATABASE_URL` in `backend/.env` to your Supabase connection string (SQLAlchemy models use Postgres-compatible column types):
```env
DATABASE_URL=postgresql+psycopg://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres
```

---

## Getting a Test Token & Connecting MCP Clients

### Eval / Automated Test Token Contract
```bash
curl -X POST http://localhost:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```
Response:
```json
{
  "token": "twg_...",
  "user_id": "...",
  "profile": { ... }
}
```

### Connect to `/mcp` (Claude Desktop / Cursor / MCP Inspector)
- **Transport:** Streamable HTTP
- **URL:** `http://localhost:8000/mcp`
- **Header:** `Authorization: Bearer <token>`

Example MCP client config (for Claude Desktop, use `npx -y mcp-remote http://localhost:8000/mcp --header "Authorization: Bearer twg_YOUR_TOKEN_HERE"` if your client only supports stdio):
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:8000/mcp",
      "headers": {
        "Authorization": "Bearer twg_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

---

## M6 Evaluation Results

Run the full 40-intent evaluation suite:
```powershell
.\backend\.venv\Scripts\python.exe evals\run_evals.py --limit 40
```
*(Set `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY` + `--provider gemini` to benchmark live LLM tool-calling; defaults to the zero-cost `deterministic` planner.)*

| Metric | Result (`deterministic` mode, 40 intents) |
|---|---:|
| Intents Evaluated | **40 / 40** |
| Task Success Rate | **100.0%** (40/40) |
| Constraint Violations (diet, allergen, budget, injection, confirmation) | **0** |
| Average Tool Calls / Intent | **3.42** |
| Mean Latency | **34.59 ms** |
| Median (p50) / p95 Latency | **33.48 ms / 72.96 ms** |
| Estimated API Cost | **$0.00000 USD** |

Full per-intent results are saved in [evals/results/eval_report.md](evals/results/eval_report.md) and [evals/results/eval_report.json](evals/results/eval_report.json).

---

## Running Tests

```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```
Tests cover auth & `/api/eval/token` isolation, search filters & Haversine ETA, closed-restaurant/diet/allergen guardrails, `confirmation_id` tampering/expiry/concurrent double-spend/high-value checks, end-to-end `/mcp` Streamable HTTP client calls (`mcp.client.streamable_http`), multi-turn Genie agent conversations (English & Hinglish), simulator lifecycle transitions, and group orders (**442 tests passing** in the full backend suite).

---

## Test Logins & Demo Access

1. **Instant Isolated Demo User (UI or API):**
   - In the web app, choose **Quick Demo Session** and click **Launch Isolated Demo Session** (calls `POST /api/eval/token` and creates a fresh isolated user with your chosen city, diet, allergens, and budget).
   - Or create an account under **Create Account** (`POST /api/auth/signup`), e.g.:
     - **Email:** `demo.diner@twiggy.local` / **Password:** `twiggy123` (or any email + 6+ char password).
2. **Automated / Evaluator Token (`POST /api/eval/token`):**
   ```bash
   curl -X POST https://twiggy-genie-p110.onrender.com/api/eval/token \
     -H "Content-Type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   ```

---

## Feature Status

| Requirement | Status | Implementation |
|---|---|---|
| **M1** Auth, profiles & per-user isolation | Complete | `backend/app/routers/auth.py`, `security.py`, `twiggy.*` schema |
| **M2** Commerce API, Haversine ETA, closed checks & simulator | Complete | `backend/app/services/commerce.py`, `simulator.py` |
| **M3** Remote Streamable HTTP MCP (`/mcp`) + typed schemas | Complete | `backend/app/mcp_server.py` (`search_restaurants`, `get_menu`, `add_to_cart`, `update_cart_item`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, `get_user_profile`, `get_capabilities`) |
| **M4** Genie multi-turn agent, clarify & confirmation gate | Complete | `backend/app/services/agent.py`, `intelligence.py` |
| **M5** Code-level guardrails (diet, allergens, >₹2,000, injections) | Complete | `backend/app/services/guardrails.py`, `safety.py` |
| **M6** Reproducible eval suite (40 intents) | Complete | `evals/run_evals.py` (**40/40 passed, 0 violations**) |
| **G1–G3** Streaming SSE trace, preference memory, live order SSE | Complete | `/api/chat/stream`, `/api/suggestions`, `/api/orders/stream` |
| **Bonus** Voice (STT/TTS), Hinglish, Group Orders, Weather/Time | Complete | Web Speech API, Hinglish parser, `/group/[code]`, `/api/suggestions` |

---

## AI Usage Log

- **Coding Assistants Used:** Antigravity (Gemini) for scaffolding boilerplate FastAPI routers, SQLAlchemy models, Next.js UI components, pytest test matrices, and deployment debugging.
- **Human-Verified Architecture & Security Ownership:** Manually designed and verified all code-enforced guardrails (`check_diet_allowed`, `check_allergens_allowed`, single-use cart-hash-bound `OrderConfirmation`, atomic conditional SQL `UPDATE` against double-spend, `twiggy` PostgreSQL schema isolation on Supabase, prompt-injection sanitization regexes), ran the 442-test pytest suite, 40-intent eval harness, and live MCP Streamable HTTP checks against Render (`https://twiggy-genie-p110.onrender.com/mcp`).
