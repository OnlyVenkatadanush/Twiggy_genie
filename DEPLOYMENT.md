# Twiggy Genie — Production Deployment Guide (Render + Vercel + Supabase + MCP)

## 1. Architecture on Production
- **Backend + MCP Server (Render Web Service)**: FastAPI + Streamable HTTP MCP (`/mcp`) run in the same `TwiggyASGIApp` process (`uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1`).
  - Why `--workers 1`? Keeps the in-process order lifecycle simulator & SSE `EventBroker` consistent on Render's free tier while rate limiting (`RateLimitEvent`) and confirmation state (`OrderConfirmation`, `cart_version`) are persisted in Supabase PostgreSQL.
- **Database (Supabase PostgreSQL)**: Stores users, tokens, 120 restaurants, 3,000 dishes, carts, confirmations, orders, group participants, safety audit logs, MCP audit logs, and rate-limit events.
- **Frontend (Vercel)**: Next.js 15 app in `frontend/`.

---

## 2. Step-by-Step Deployment

### A. Backend + MCP on Render
1. Push your repo to GitHub (ensure `.env`, `.env.local`, `.venv`, and `*.db*` are **not** committed).
2. In Render, click **New + -> Blueprint** (uses `render.yaml`) or **Web Service** with:
   - **Root Directory**: `backend`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1`
   - **Health Check Path**: `/health`
3. Set these **Environment Variables** in Render:
   - `APP_ENV=production`
   - `JWT_SECRET=<generate a 32+ char secret>`
   - `DATABASE_URL=<your rotated Supabase PostgreSQL URI>`
   - `PUBLIC_BASE_URL=https://<your-render-service>.onrender.com`
   - `FRONTEND_ORIGIN=https://<your-vercel-app>.vercel.app`
   - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
   - `LLM_PROVIDER=auto` (plus `GROQ_API_KEY` / `GEMINI_API_KEY` / `OPENROUTER_API_KEY` if using live LLM mode; deterministic fallback activates automatically if unavailable).
4. Verify `GET https://<your-render-service>.onrender.com/health` returns `{"status":"ok","service":"twiggy-genie","mcp_endpoint":"/mcp"}`.

### B. Frontend on Vercel
1. Import the GitHub repo in Vercel with **Root Directory** = `frontend`.
2. Set Environment Variable:
   - `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com`
3. Deploy! Then copy your Vercel URL back into `FRONTEND_ORIGIN` and `CORS_ORIGINS` on Render.

---

## 3. Connecting External MCP Clients to Your Live Render Deployment

Your MCP server is live at:
`https://<your-render-service>.onrender.com/mcp`

1. Obtain a bearer token (via signup/login or `POST /api/eval/token`):
   ```bash
   curl -X POST https://<your-render-service>.onrender.com/api/eval/token \
     -H "Content-Type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   ```
2. **Cursor / Claude Desktop (`mcpServers` config)**:
   ```json
   {
     "mcpServers": {
       "twiggy-genie": {
         "url": "https://<your-render-service>.onrender.com/mcp",
         "headers": {
           "Authorization": "Bearer <YOUR_TWIGGY_TOKEN>"
         }
       }
     }
   }
   ```
3. **MCP Inspector**:
   - Transport: `Streamable HTTP`
   - URL: `https://<your-render-service>.onrender.com/mcp`
   - Header: `Authorization: Bearer <YOUR_TWIGGY_TOKEN>`
