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
  Star,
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
import { SpiceMeter, VegIndicator } from "@/components/DietBadges";
import type { Cart } from "@/lib/types";

interface Props {
  onCartChanged: (cart: Cart) => void;
}

interface CompareRow {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  price: number;
  rating: number;
  eta_minutes: number;
  spice_level: number;
  within_budget: boolean;
}

interface BasketRecommendation {
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  rating: number;
  eta_minutes: number;
  total_cost: number;
  budget_remaining: number;
  explanation: string;
  items: Array<{
    dish_id: string;
    dish_name: string;
    price: number;
    veg_type: string;
    spice_level: number;
    eta_minutes: number;
  }>;
}

export default function SafetyHubPanel({ onCartChanged }: Props) {
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [mcpLogs, setMcpLogs] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  const [compareQuery, setCompareQuery] = useState("Dosa");
  const [compareResults, setCompareResults] = useState<CompareRow[]>([]);
  const [compareMeta, setCompareMeta] = useState<{ city: string; query: string } | null>(null);
  const [compareErr, setCompareErr] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);

  const [partyPeople, setPartyPeople] = useState(3);
  const [partyBudget, setPartyBudget] = useState(800);
  const [basketData, setBasketData] = useState<{
    feasible: boolean;
    city: string;
    recommendations: BasketRecommendation[];
  } | null>(null);
  const [basketErr, setBasketErr] = useState<string | null>(null);
  const [optimizing, setOptimizing] = useState(false);

  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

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

  const runCompare = async (e?: React.FormEvent, queryOverride?: string) => {
    e?.preventDefault();
    const q = (queryOverride ?? compareQuery).trim();
    if (!q) return;
    setComparing(true);
    setCompareErr(null);
    try {
      const res = await compareDishes(q);
      const items = (res.comparisons || res.matches || res.results || []) as CompareRow[];
      setCompareResults(items);
      setCompareMeta({
        city: String(res.city || "your city"),
        query: String(res.query || q),
      });
    } catch (err) {
      setCompareErr(err instanceof Error ? err.message : "Failed to compare dishes");
    } finally {
      setComparing(false);
    }
  };

  useEffect(() => {
    loadLogs();
    runCompare(undefined, "Dosa");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runOptimize = async (e: React.FormEvent) => {
    e.preventDefault();
    setOptimizing(true);
    setBasketErr(null);
    try {
      const res = await optimizeBasket(partyPeople, partyBudget);
      setBasketData({
        feasible: Boolean(res.feasible),
        city: String(res.city || ""),
        recommendations: (res.recommendations || []) as BasketRecommendation[],
      });
    } catch (err) {
      setBasketErr(err instanceof Error ? err.message : "Optimization failed");
    } finally {
      setOptimizing(false);
    }
  };

  const handleQuickAdd = async (dishId: string) => {
    try {
      const c = await addCartItem(dishId, 1);
      onCartChanged(c);
      setToast({ msg: "Added dish to cart safely.", ok: true });
      setTimeout(() => setToast(null), 2200);
    } catch (err) {
      setToast({
        msg: err instanceof Error ? err.message : "Blocked by guardrail",
        ok: false,
      });
      setTimeout(() => setToast(null), 3200);
    }
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div
          className={`p-3 rounded-2xl text-xs font-semibold animate-fade-up flex items-center gap-2 ${
            toast.ok
              ? "bg-[#181512] text-white"
              : "bg-red-50 border border-red-200 text-red-800"
          }`}
        >
          <ShieldCheck className={`w-4 h-4 ${toast.ok ? "text-emerald-400" : "text-red-600"}`} />
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Top Interactive Tools: Dish Comparator & Party Basket Optimizer */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white rounded-3xl border border-[#e6dfd5] p-5 space-y-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-orange-100 text-[#fc5c1c] flex items-center justify-center">
              <Scale className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-stone-950">Dish Price &amp; ETA Comparator</h3>
              <p className="text-[11px] text-stone-500">Compare safe matches across open kitchens</p>
            </div>
          </div>

          <form onSubmit={(e) => runCompare(e)} className="flex gap-2">
            <input
              value={compareQuery}
              onChange={(e) => setCompareQuery(e.target.value)}
              placeholder="e.g. Dosa, Paneer, Biryani, Idli..."
              className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-[#faf7f2]/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
            />
            <button
              type="submit"
              disabled={comparing}
              className="px-4 py-2 rounded-xl bg-[#181512] hover:bg-stone-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {comparing ? "Checking..." : "Compare"}
            </button>
          </form>

          {compareErr && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {compareErr}
            </div>
          )}

          {compareResults.length > 0 ? (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {compareResults.slice(0, 8).map((item, idx) => (
                <div
                  key={`${item.dish_id}-${idx}`}
                  className="p-2.5 rounded-xl bg-[#faf7f2] border border-[#e6dfd5]/80 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-stone-900 truncate">{item.dish_name}</div>
                    <div className="text-[11px] text-stone-500 flex items-center gap-2 truncate">
                      <span>{item.restaurant_name}</span>
                      <span>·</span>
                      <span className="tabular-nums">~{item.eta_minutes}m</span>
                      <SpiceMeter level={item.spice_level} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-stone-950 tabular-nums">₹{item.price}</span>
                    <button
                      type="button"
                      onClick={() => handleQuickAdd(item.dish_id)}
                      className="px-2.5 py-1 rounded-lg bg-[#fc5c1c] hover:bg-[#e0470b] text-white text-[10.5px] font-bold cursor-pointer"
                    >
                      + Add
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            compareMeta &&
            !comparing && (
              <div className="p-3 rounded-xl bg-[#faf7f2] border border-[#e6dfd5] text-xs text-stone-600">
                No safe open-kitchen matches for &ldquo;{compareMeta.query}&rdquo; in {compareMeta.city} under your current diet/allergen rules.
              </div>
            )
          )}
        </div>

        <div className="bg-white rounded-3xl border border-[#e6dfd5] p-5 space-y-3 shadow-xs">
          <div className="flex items-center gap-2.5">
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
                className="w-full py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer h-[32px] disabled:opacity-60"
              >
                {optimizing ? "..." : "Optimize"}
              </button>
            </div>
          </form>

          {basketErr && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {basketErr}
            </div>
          )}

          {basketData && (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {!basketData.feasible || basketData.recommendations.length === 0 ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  No single-kitchen combo found in {basketData.city} for {partyPeople} people within ₹{partyBudget}. Try increasing the budget.
                </div>
              ) : (
                basketData.recommendations.slice(0, 2).map((rec) => (
                  <div
                    key={rec.restaurant_id}
                    className="p-3 rounded-2xl bg-[#faf7f2] border border-[#e6dfd5] text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-stone-950 flex items-center gap-1.5">
                          <span>{rec.restaurant_name}</span>
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-700 font-bold">
                            <Star className="w-2.5 h-2.5 fill-emerald-600" /> {rec.rating}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-stone-500">
                          {rec.cuisine} · ~{rec.eta_minutes}m ETA
                        </div>
                      </div>
                      <span className="font-extrabold text-emerald-700 tabular-nums">
                        ₹{rec.total_cost}
                      </span>
                    </div>

                    <div className="space-y-1">
                      {rec.items.map((it, idx) => (
                        <div
                          key={`${it.dish_id}-${idx}`}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white border border-[#e6dfd5]/70 text-[11px]"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <VegIndicator vegType={it.veg_type} size="xs" />
                            <span className="truncate text-stone-800">{it.dish_name}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="tabular-nums font-semibold">₹{it.price}</span>
                            <button
                              type="button"
                              onClick={() => handleQuickAdd(it.dish_id)}
                              className="px-1.5 py-0.5 rounded bg-[#fc5c1c] text-white text-[10px] font-bold cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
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
                No safety checks logged yet in this session. Add an item or test a blocked dish in Genie Chat!
              </div>
            ) : (
              auditLogs.slice(0, 15).map((entry, idx) => {
                const decision = String(entry.decision || "LOGGED");
                const isBlock = decision === "BLOCK";
                const reasons = Array.isArray(entry.reason_codes)
                  ? entry.reason_codes.map(String).join(", ")
                  : "";
                return (
                  <div
                    key={String(entry.id || idx)}
                    className="p-2.5 rounded-xl bg-[#faf7f2] border border-[#e6dfd5]/80 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono font-bold text-[11px] inline-flex items-center gap-1 ${
                          isBlock ? "text-red-700" : "text-emerald-700"
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {String(entry.action || "GUARDRAIL")} · {String(entry.requested_item || "")}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                          isBlock ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {decision}
                      </span>
                    </div>
                    {reasons && (
                      <div className="text-[11px] text-stone-600 font-mono">{reasons}</div>
                    )}
                  </div>
                );
              })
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
              mcpLogs.slice(0, 15).map((entry, idx) => {
                const ok = entry.success !== false;
                return (
                  <div
                    key={String(entry.id || idx)}
                    className="p-2.5 rounded-xl bg-[#faf7f2] border border-[#e6dfd5]/80 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-stone-900 truncate">
                          {String(entry.tool_name || "mcp_tool")}
                        </div>
                        {Boolean(entry.error_code || entry.correlation_id) && (
                          <div className="text-[11px] font-mono text-stone-500 truncate">
                            {String(entry.error_code || entry.correlation_id)}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[10.5px] font-mono text-stone-500 tabular-nums shrink-0">
                      {typeof entry.duration_ms === "number" ? `${entry.duration_ms.toFixed(1)}ms` : ""}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
