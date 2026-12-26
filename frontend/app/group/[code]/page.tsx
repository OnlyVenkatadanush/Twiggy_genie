"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, Clock, Plus, RefreshCw, Search, ShieldCheck, Users } from "lucide-react";
import { addGroupOrderItem, getGroupOrder, joinGroupOrder, searchGroupDishes } from "@/lib/api";
import { SpiceMeter, VegIndicator } from "@/components/DietBadges";
import type { GroupOrder } from "@/lib/types";

interface DishOption {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  price: number;
  veg_type: string;
  spice_level: number;
  eta_minutes: number;
}

export default function GroupOrderSharePage() {
  const params = useParams<{ code: string }>();
  const shareCode = params?.code || "";

  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [name, setName] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergensText, setAllergensText] = useState("");
  const [dishQuery, setDishQuery] = useState("");
  const [dishOptions, setDishOptions] = useState<DishOption[]>([]);
  const [dishId, setDishId] = useState("D0001");
  const [qty, setQty] = useState(1);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [addedBanner, setAddedBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!shareCode) return;
    try {
      const [g, dishes] = await Promise.all([
        getGroupOrder(shareCode),
        searchGroupDishes(shareCode, dishQuery),
      ]);
      setGroup(g);
      setDishOptions(dishes);
      if (dishes.length > 0 && !dishes.some((d) => d.dish_id === dishId)) {
        setDishId(dishes[0].dish_id);
      }
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Group order not found");
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareCode]);

  const handleSearchDishes = async () => {
    if (!shareCode) return;
    try {
      const dishes = await searchGroupDishes(shareCode, dishQuery);
      setDishOptions(dishes);
      if (dishes.length > 0) setDishId(dishes[0].dish_id);
    } catch {
      // ignore
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setAddedBanner(null);
    try {
      let tok = inviteToken;
      if (!tok) {
        const allergens = allergensText
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        const joined = await joinGroupOrder(shareCode, name, diet, allergens);
        tok = joined.invite_token;
        setInviteToken(tok);
      }
      const updated = await addGroupOrderItem(shareCode, name, dishId, qty, tok);
      setGroup(updated);
      setAddedBanner(`Added item for ${name}!`);
      setTimeout(() => setAddedBanner(null), 2500);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Failed to add dish");
    } finally {
      setBusy(false);
    }
  };

  const selectedDish = dishOptions.find((d) => d.dish_id === dishId);

  return (
    <div className="min-h-screen bg-[#faf7f2] p-4 sm:p-8 flex items-center justify-center">
      <div className="w-full max-w-2xl bg-white rounded-3xl border border-[#e6dfd5] shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#f4efe6] bg-[#181512] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#fc5c1c] to-[#d93f04] text-white flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold truncate">
                {group ? group.title : `Group Order ${shareCode}`}
              </h1>
              <p className="text-xs text-stone-300 truncate">
                {group
                  ? `Host: ${group.host_name} · ${group.city} · ${group.status}`
                  : "Loading shared group cart..."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={load}
            className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            title="Refresh group cart"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {err && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
              {err}
            </div>
          )}

          {addedBanner && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              {addedBanner}
            </div>
          )}

          <form
            onSubmit={handleAdd}
            className="space-y-3.5 bg-[#faf7f2] p-4 rounded-2xl border border-[#e6dfd5]"
          >
            <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
              <ShieldCheck className="w-4 h-4 text-[#fc5c1c]" />
              Join Group &amp; Pick Your Dish
            </div>

            <div className="grid sm:grid-cols-3 gap-2.5">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name (e.g. Riya)"
                className="px-3 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
              />
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value)}
                aria-label="Your diet"
                className="px-3 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
              >
                <option value="veg">Veg</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-Veg</option>
              </select>
              <input
                value={allergensText}
                onChange={(e) => setAllergensText(e.target.value)}
                placeholder="Allergens (e.g. peanut, dairy)"
                className="px-3 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
              />
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-2.5" />
                <input
                  value={dishQuery}
                  onChange={(e) => setDishQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleSearchDishes();
                    }
                  }}
                  placeholder="Search dishes (e.g. Dosa, Paneer, Biryani)..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
                />
              </div>
              <button
                type="button"
                onClick={handleSearchDishes}
                className="px-3.5 py-2 rounded-xl bg-[#181512] text-white text-xs font-bold cursor-pointer"
              >
                Search
              </button>
            </div>

            <div className="grid sm:grid-cols-4 gap-2.5">
              <select
                value={dishId}
                onChange={(e) => setDishId(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
              >
                {dishOptions.length === 0 ? (
                  <option value={dishId}>{dishId}</option>
                ) : (
                  dishOptions.map((d) => (
                    <option key={d.dish_id} value={d.dish_id}>
                      {d.dish_name} — {d.restaurant_name} (₹{d.price})
                    </option>
                  ))
                )}
              </select>
              <input
                type="number"
                min={1}
                max={10}
                value={qty}
                onChange={(e) => setQty(Number(e.target.value) || 1)}
                className="px-3 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-white tabular-nums"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-2 rounded-xl bg-[#fc5c1c] hover:bg-[#e0470b] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Dish
              </button>
            </div>

            {selectedDish && (
              <div className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-xl bg-white border border-[#e6dfd5]/80 text-[11px] text-stone-600">
                <VegIndicator vegType={selectedDish.veg_type} size="xs" />
                <span className="font-bold text-stone-900">{selectedDish.dish_name}</span>
                <span className="tabular-nums font-semibold">₹{selectedDish.price}</span>
                <SpiceMeter level={selectedDish.spice_level} />
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3 text-stone-400" /> ~{selectedDish.eta_minutes}m
                </span>
              </div>
            )}
          </form>

          {group && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-stone-800">
                <span>Shared Cart ({group.items.length} items)</span>
                <span className="tabular-nums text-sm text-stone-950">Total: ₹{group.total_amount}</span>
              </div>
              {group.items.length === 0 ? (
                <div className="py-8 text-center text-xs text-stone-400 border border-dashed border-[#e6dfd5] rounded-2xl">
                  No items yet — enter your name and pick a safe dish above to join!
                </div>
              ) : (
                <div className="divide-y divide-[#f4efe6] border border-[#e6dfd5] rounded-2xl overflow-hidden">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 flex items-center justify-between text-xs bg-white gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="mt-0.5">
                          <VegIndicator vegType={item.veg_type} size="xs" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-stone-950 truncate">
                            {item.dish_name}{" "}
                            <span className="text-stone-400 font-mono font-normal">({item.dish_id})</span>
                          </div>
                          <div className="text-stone-500 mt-0.5">
                            Added by <strong className="text-stone-800">{item.participant_name}</strong> ·{" "}
                            {item.restaurant_name}
                          </div>
                        </div>
                      </div>
                      <div className="font-bold text-stone-950 tabular-nums shrink-0">
                        ×{item.quantity} · ₹{item.line_total}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
