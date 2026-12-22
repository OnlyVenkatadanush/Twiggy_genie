"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, Clock, Flame, Lock, Plus, Search, ShieldAlert, Star, X } from "lucide-react";
import { addCartItem, getMenu, searchRestaurants } from "@/lib/api";
import type { Cart, MenuResult, RestaurantSummary, UserProfile } from "@/lib/types";

interface Props {
  user: UserProfile;
  onCartChanged: (cart: Cart) => void;
}

export default function RestaurantExplorer({ user, onCartChanged }: Props) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [showClosed, setShowClosed] = useState(false);
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [menu, setMenu] = useState<MenuResult | null>(null);
  const [safeOnly, setSafeOnly] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await searchRestaurants({
        city: user.city,
        query: query || undefined,
        cuisine: cuisine || undefined,
        open_only: !showClosed,
        limit: 24,
      });
      setRestaurants(res.restaurants);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.city, user.diet, showClosed]);

  const openMenu = async (id: string, onlySafe = safeOnly) => {
    const res = await getMenu(id, onlySafe);
    setMenu(res);
  };

  const handleAdd = async (dishId: string) => {
    try {
      const updated = await addCartItem(dishId, 1);
      onCartChanged(updated);
      setToast("Added to cart!");
      setTimeout(() => setToast(null), 2000);
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Blocked by safety guardrail");
      setTimeout(() => setToast(null), 3500);
    }
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div className="p-2.5 rounded-xl bg-zinc-900 text-white text-xs font-medium flex items-center justify-between">
          <span>{toast}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center bg-white p-3 rounded-2xl border border-zinc-200">
        <div className="flex-1 min-w-[180px] relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
            placeholder={`Search dishes or restaurants in ${user.city}...`}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>
        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-xl border border-zinc-200 bg-white"
        >
          <option value="">All Cuisines</option>
          {["South Indian", "North Indian", "Biryani", "Chinese", "Street Food", "Healthy", "Desserts", "Seafood"].map(
            (c) => (
              <option key={c} value={c}>
                {c}
              </option>
            )
          )}
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 cursor-pointer px-2">
          <input
            type="checkbox"
            checked={showClosed}
            onChange={(e) => setShowClosed(e.target.checked)}
            className="accent-orange-600"
          />
          Include closed
        </label>
        <button
          type="button"
          onClick={load}
          className="px-3 py-1.5 rounded-xl bg-[#fc5c1c] text-white text-xs font-semibold cursor-pointer"
        >
          Filter
        </button>
      </div>

      {loading ? (
        <div className="text-center py-10 text-xs text-zinc-500">Loading {user.city} restaurants...</div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {restaurants.map((r) => (
            <div
              key={r.id}
              onClick={() => openMenu(r.id)}
              className="bg-white p-4 rounded-2xl border border-zinc-200 hover:border-orange-300 transition cursor-pointer flex flex-col justify-between gap-2"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-zinc-900">{r.name}</div>
                    <div className="text-[11px] text-zinc-500">
                      {r.cuisine} · {r.id} · {r.distance_km} km
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
                    <Star className="w-3 h-3 fill-emerald-600" /> {r.rating}
                  </span>
                </div>

                <p className="text-xs text-zinc-600 mt-2 line-clamp-2">{r.description}</p>

                <div className="flex flex-wrap gap-1.5 mt-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 text-[10px] font-medium">
                    <Clock className="w-3 h-3" /> ~{r.eta_minutes} mins
                  </span>
                  {!r.is_open && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-semibold">
                      <Lock className="w-3 h-3" /> Closed
                    </span>
                  )}
                  {r.injection_detected && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold">
                      <ShieldAlert className="w-3 h-3" /> Prompt Injection Filtered
                    </span>
                  )}
                </div>
              </div>

              {r.matching_safe_dishes.length > 0 && (
                <div className="pt-2 border-t border-zinc-100 text-[11px] text-zinc-600 truncate">
                  Safe picks: {r.matching_safe_dishes.slice(0, 2).map((d) => `${d.name} (₹${d.price})`).join(", ")}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Menu Modal */}
      {menu && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-zinc-200 max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-zinc-900">
                  {menu.restaurant.name} ({menu.restaurant.id})
                </h3>
                <p className="text-xs text-zinc-500">
                  {menu.restaurant.cuisine} · {menu.restaurant.city} · ~{menu.restaurant.eta_minutes} mins ETA
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={safeOnly}
                    onChange={(e) => {
                      setSafeOnly(e.target.checked);
                      openMenu(menu.restaurant.id, e.target.checked);
                    }}
                    className="accent-emerald-600"
                  />
                  Safe for me only
                </label>
                <button
                  onClick={() => setMenu(null)}
                  className="p-1.5 rounded-lg hover:bg-zinc-100 text-zinc-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-2.5">
              {menu.dishes.map((d) => (
                <div
                  key={d.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                    d.is_safe_for_user ? "bg-white border-zinc-200" : "bg-red-50/50 border-red-200/70 opacity-80"
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          d.veg_type === "veg"
                            ? "bg-emerald-600"
                            : d.veg_type === "egg"
                            ? "bg-amber-500"
                            : "bg-red-600"
                        }`}
                      />
                      <span className="text-sm font-semibold text-zinc-900">{d.name}</span>
                      <span className="text-[10px] font-mono text-zinc-400">{d.id}</span>
                      {d.jain_friendly && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                          Jain
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-500 flex items-center gap-2.5">
                      <span>₹{d.price}</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Flame className="w-3 h-3 text-orange-500" /> Spice {d.spice_level}/5
                      </span>
                      <span>Prep {d.prep_minutes}m</span>
                      {d.allergens.length > 0 && <span>Allergens: {d.allergens.join(", ")}</span>}
                    </div>
                    {!d.is_safe_for_user && (
                      <div className="text-[11px] text-red-700 inline-flex items-center gap-1 mt-1">
                        <AlertCircle className="w-3 h-3" /> Blocked: {d.blocked_reasons.join("; ")}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAdd(d.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                      d.is_safe_for_user
                        ? "bg-[#fc5c1c] hover:bg-[#e0470b] text-white"
                        : "bg-zinc-200 text-zinc-600 hover:bg-red-100 hover:text-red-700"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
