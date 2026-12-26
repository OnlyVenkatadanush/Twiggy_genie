"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  XCircle,
} from "lucide-react";
import {
  addCartItem,
  compareDishes,
  getMcpObservability,
  getSafetyAudit,
  optimizeBasket,
} from "@/lib/api";
import type { Cart } from "@/lib/types";

interface Props {
  onCartChanged: (cart: Cart) => void;
}

export default function SafetyHubPanel({ onCartChanged }: Props) {
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [mcpLogs, setMcpLogs] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  const [compareQuery, setCompareQuery] = useState("Paneer");
  const [compareResults, setCompareResults] = useState<Array<Record<string, unknown>>>([]);
  const [comparing, setComparing] = useState(false);

  const [partyPeople, setPartyPeople] = useState(3);
  const [partyBudget, setPartyBudget] = useState(800);
  const [basketResult, setBasketResult] = useState<Record<string, unknown> | null>(null);
  const [optimizing, setOptimizing] = useState(false);

  const [toast, setToast] = useState<string | null>(null);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const [a, m] = await Promise.all([
        getSafetyAudit().catch(() => []),
        getMcpObservability().catch(() => []),
      ]);
      setAuditLogs(Array.isArray(a) ? a : []);
      setMcpLogs(Array.isArray(m) ? m : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const runCompare = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!compareQuery.trim()) return;
    setComparing(true);
    try {
      const res = await compareDishes(compareQuery.trim());
      const items = (res.matches || res.results || res.dishes || []) as Array<Record<string, unknown>>;
      setCompareResults(items);
    } finally {
      setComparing(false);
    }
  };

  const runOptimize = async (e: React.FormEvent) => {
    e.preventDefault();
    setOptimizing(true);
    try {
      const res = await optimizeBasket(partyPeople, partyBudget);
      setBasketResult(res);
    } finally {
      setOptimizing(false);
    }
  };

  const handleQuickAdd = async (dishId: string) => {
    try {
      const c = await addCartItem(dishId, 1);
      onCartChanged(c);
      setToast("Added optimized pick to cart!");
      setTimeout(() => setToast(null), 2200);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Blocked by guardrail");
      setTimeout(() => setToast(null), 3000);
    }
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div className="p-3 rounded-2xl bg-[#181512] text-white text-xs font-semibold animate-fade-up">
          {toast}
        </div>
      )}

      {/* Top Interactive Tools: Dish Comparator & Party Basket Optimizer */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white rounded-3xl border border-[#e6dfd5] p-5 space-y-3 shadow-xs">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-orange-100 text-[#fc5c1c] flex items-center justify-center">
              <Scale className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-stone-950">Dish Price &amp; ETA Comparator</h3>
              <p className="text-[11px] text-stone-500">Compare safe matches across kitchens</p>
            </div>
          </div>

          <form onSubmit={runCompare} className="flex gap-2">
            <input
              value={compareQuery}
              onChange={(e) => setCompareQuery(e.target.value)}
              placeholder="e.g. Dosa, Paneer, Biryani..."
              className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-[#faf7f2]/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
            />
            <button
              type="submit"
              disabled={comparing}
              className="px-3.5 py-2 rounded-xl bg-[#181512] text-white text-xs font-bold cursor-pointer"
            >
              {comparing ? "..." : "Compare"}
            </button>
          </form>

          {compareResults.length > 0 && (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {compareResults.slice(0, 6).map((item, idx) => (
                <div
                  key={`${String(item.dish_id || idx)}-${idx}`}
                  className="p-2.5 rounded-xl bg-[#faf7f2] border border-[#e6dfd5]/80 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-stone-900 truncate">
                      {String(item.dish_name || item.name || "Dish")}
                    </div>
                    <div className="text-[11px] text-stone-500 truncate">
                      {String(item.restaurant_name || "")} · ~{String(item.eta_minutes || "?")}m
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-stone-950 tabular-nums">
                      ₹{String(item.price ?? "")}
                    </span>
                    {Boolean(item.dish_id) && (
                      <button
                        type="button"
                        onClick={() => handleQuickAdd(String(item.dish_id))}
                        className="px-2 py-1 rounded-lg bg-[#fc5c1c] text-white text-[10px] font-bold cursor-pointer"
                      >
                        + Add
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-3xl border border-[#e6dfd5] p-5 space-y-3 shadow-xs">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-stone-950">Smart Basket Optimizer</h3>
              <p className="text-[11px] text-stone-500">Auto-plan a safe multi-person meal</p>
            </div>
          </div>

          <form onSubmit={runOptimize} className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-stone-500 mb-1">People</label>
              <input
                type="number"
                min={1}
                max={12}
                value={partyPeople}
                onChange={(e) => setPartyPeople(Number(e.target.value) || 2)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-[#e6dfd5] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-stone-500 mb-1">Budget (₹)</label>
              <input
                type="number"
                min={150}
                max={10000}
                value={partyBudget}
                onChange={(e) => setPartyBudget(Number(e.target.value) || 600)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-[#e6dfd5] tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={optimizing}
                className="w-full py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer h-[32px]"
              >
                {optimizing ? "..." : "Optimize"}
              </button>
            </div>
          </form>

          {basketResult && (
            <div className="p-3 rounded-2xl bg-[#faf7f2] border border-[#e6dfd5] text-xs space-y-1.5 max-h-44 overflow-y-auto">
              <div className="font-bold text-stone-900 flex justify-between">
                <span>{String(basketResult.restaurant_name || "Recommended Combo")}</span>
                <span className="tabular-nums text-emerald-700">
                  Total ₹{String(basketResult.total_cost ?? basketResult.total_amount ?? "—")}
                </span>
              </div>
              {Array.isArray(basketResult.items) &&
                basketResult.items.map((it: Record<string, unknown>, idx: number) => (
                  <div key={idx} className="flex items-center justify-between text-[11px] text-stone-700">
                    <span className="truncate">
                      {String(it.quantity || 1)}× {String(it.dish_name || it.name || "Item")}
                    </span>
                    <span className="tabular-nums font-semibold">₹{String(it.price ?? it.line_total ?? "")}</span>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Audit & MCP Observability Logs */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white rounded-3xl border border-[#e6dfd5] overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-[#f4efe6] bg-[#faf7f2]/70 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#fc5c1c]" />
              <h3 className="text-xs font-bold text-stone-950">Guardrail Safety Audit</h3>
            </div>
            <button
              type="button"
              onClick={loadLogs}
              className="p-1.5 rounded-lg hover:bg-white text-stone-500 cursor-pointer"
              title="Refresh logs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
          <div className="p-4 space-y-2 max-h-72 overflow-y-auto">
            {auditLogs.length === 0 ? (
              <div className="py-8 text-center text-xs text-stone-400">
                No safety blocks triggered yet in this session. Try asking Genie for a peanut or non-veg dish!
              </div>
            ) : (
              auditLogs.slice(0, 15).map((entry, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-xl bg-[#faf7f2] border border-[#e6dfd5]/80 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[11px] text-red-700 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {String(entry.rule || entry.event_type || entry.action || "GUARDRAIL")}
                    </span>
                    <span className="text-[10px] font-mono text-stone-400">
                      {String(entry.decision || (entry.blocked ? "BLOCKED" : "LOGGED"))}
                    </span>
                  </div>
                  <div className="text-[11px] text-stone-700 leading-snug">
                    {String(entry.reason || entry.message || JSON.stringify(entry))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-[#e6dfd5] overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-[#f4efe6] bg-[#faf7f2]/70 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-600" />
              <h3 className="text-xs font-bold text-stone-950">MCP Tool Observability</h3>
            </div>
            <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-stone-500">
              <Activity className="w-3 h-3 text-emerald-600" /> {mcpLogs.length} events
            </span>
          </div>
          <div className="p-4 space-y-2 max-h-72 overflow-y-auto">
            {mcpLogs.length === 0 ? (
              <div className="py-8 text-center text-xs text-stone-400">
                Direct /mcp tool calls from Claude Desktop, Cursor, or MCP Inspector appear here.
              </div>
            ) : (
              mcpLogs.slice(0, 15).map((entry, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-xl bg-[#faf7f2] border border-[#e6dfd5]/80 text-xs flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {entry.ok !== false ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-stone-900 truncate">
                        {String(entry.tool_name || entry.tool || "mcp_tool")}
                      </div>
                      {Boolean(entry.summary || entry.error_code) && (
                        <div className="text-[11px] text-stone-500 truncate">
                          {String(entry.summary || entry.error_code)}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="text-[10.5px] font-mono text-stone-500 tabular-nums shrink-0">
                    {typeof entry.duration_ms === "number" ? `${entry.duration_ms.toFixed(1)}ms` : ""}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
