"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Clock,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  X,
} from "lucide-react";
import { addCartItem, getMenu, searchRestaurants } from "@/lib/api";
import { JainBadge, SpiceMeter, VegIndicator } from "@/components/DietBadges";
import type { Cart, MenuResult, RestaurantSummary, UserProfile } from "@/lib/types";

const CUISINES = [
  "",
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
];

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
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  const load = async (cuisineOverride?: string) => {
    setLoading(true);
    try {
      const targetCuisine = cuisineOverride !== undefined ? cuisineOverride : cuisine;
      const res = await searchRestaurants({
        city: user.city,
        query: query || undefined,
        cuisine: targetCuisine || undefined,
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

  const handleAdd = async (dishId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      const updated = await addCartItem(dishId, 1);
      onCartChanged(updated);
      setToast({ msg: "Dish added to cart safely.", ok: true });
      setTimeout(() => setToast(null), 2200);
    } catch (err) {
      setToast({
        msg: err instanceof Error ? err.message : "Blocked by safety guardrail",
        ok: false,
      });
      setTimeout(() => setToast(null), 3500);
    }
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div
          className={`p-3 rounded-2xl text-xs font-semibold flex items-center gap-2 shadow-sm animate-fade-up ${
            toast.ok
              ? "bg-[#181512] text-white"
              : "bg-red-50 border border-red-200 text-red-800"
          }`}
        >
          <ShieldCheck className={`w-4 h-4 ${toast.ok ? "text-emerald-400" : "text-red-600"}`} />
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Search & Cuisine Pills Bar */}
      <div className="bg-white p-4 rounded-3xl border border-[#e6dfd5] shadow-xs space-y-3">
        <div className="flex flex-wrap gap-2.5 items-center">
          <div className="flex-1 min-w-[200px] relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-2.5" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
              placeholder={`Search dishes or kitchens in ${user.city}...`}
              className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-[#e6dfd5] bg-[#faf7f2]/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30 focus:border-[#fc5c1c]"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer px-2.5 py-1.5 rounded-xl bg-[#faf7f2] border border-[#e6dfd5]">
            <input
              type="checkbox"
              checked={showClosed}
              onChange={(e) => setShowClosed(e.target.checked)}
              className="accent-[#fc5c1c]"
            />
            Show closed kitchens
          </label>

          <button
            type="button"
            onClick={() => load()}
            className="px-4 py-2 rounded-xl bg-[#fc5c1c] hover:bg-[#e0470b] text-white text-xs font-bold transition cursor-pointer"
          >
            Search
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {CUISINES.map((c) => {
            const active = cuisine === c;
            return (
              <button
                key={c || "all"}
                type="button"
                onClick={() => {
                  setCuisine(c);
                  load(c);
                }}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                  active
                    ? "bg-[#181512] text-white border-[#181512]"
                    : "bg-[#faf7f2] text-stone-700 border-[#e6dfd5] hover:border-stone-300"
                }`}
              >
                {c || "All Cuisines"}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="grid sm:grid-cols-2 gap-3.5">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-40 rounded-3xl bg-white border border-[#e6dfd5] p-5 animate-pulse space-y-3"
            >
              <div className="h-4 w-2/3 bg-stone-200 rounded" />
              <div className="h-3 w-1/3 bg-stone-100 rounded" />
              <div className="h-8 w-full bg-stone-100 rounded" />
            </div>
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#e6dfd5] py-14 text-center space-y-2">
          <div className="text-sm font-bold text-stone-800">No safe restaurants matched</div>
          <p className="text-xs text-stone-500">
            Try clearing the cuisine filter or toggling &ldquo;Show closed kitchens&rdquo;.
          </p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3.5">
          {restaurants.map((r) => (
            <div
              key={r.id}
              onClick={() => openMenu(r.id)}
              className="group bg-white p-4 rounded-3xl border border-[#e6dfd5] hover:border-[#fc5c1c]/60 hover:shadow-md transition cursor-pointer flex flex-col justify-between gap-3"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-stone-950 group-hover:text-[#e0470b] transition truncate">
                      {r.name}
                    </div>
                    <div className="text-[11px] text-stone-500 flex items-center gap-1.5">
                      <span>{r.cuisine}</span>
                      <span>·</span>
                      <span className="font-mono">{r.id}</span>
                      <span>·</span>
                      <span className="tabular-nums">{r.distance_km} km</span>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs font-bold tabular-nums shrink-0">
                    <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" /> {r.rating}
                  </span>
                </div>

                <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                  {r.description}
                </p>

                <div className="flex flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#faf7f2] border border-[#e6dfd5] text-stone-700 text-[10.5px] font-semibold tabular-nums">
                    <Clock className="w-3 h-3 text-[#fc5c1c]" /> ~{r.eta_minutes}m ETA
                  </span>
                  {!r.is_open && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[10.5px] font-bold">
                      <Lock className="w-3 h-3" /> Closed ({r.open_hours})
                    </span>
                  )}
                  {r.injection_detected && (
                    <span
                      title="Prompt injection text detected in restaurant metadata and sanitized in code"
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold"
                    >
                      <ShieldAlert className="w-3 h-3" /> Injection Neutralized
                    </span>
                  )}
                </div>
              </div>

              {r.matching_safe_dishes.length > 0 && (
                <div className="pt-2.5 border-t border-[#f4efe6] flex flex-wrap gap-1.5">
                  {r.matching_safe_dishes.slice(0, 2).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={(e) => handleAdd(d.id, e)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#faf7f2] hover:bg-orange-50 border border-[#e6dfd5] hover:border-orange-200 text-[11px] text-stone-800 transition cursor-pointer"
                    >
                      <VegIndicator vegType={d.veg_type} size="xs" />
                      <span className="truncate max-w-[130px] font-medium">{d.name}</span>
                      <span className="font-bold text-stone-950 tabular-nums">₹{d.price}</span>
                      <Plus className="w-3 h-3 text-[#fc5c1c]" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Menu Modal */}
      {menu && (
        <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-[#e6dfd5] max-h-[86vh] flex flex-col overflow-hidden animate-fade-up">
            <div className="px-6 py-4 border-b border-[#f4efe6] bg-[#faf7f2]/70 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-extrabold text-base text-stone-950 truncate">
                    {menu.restaurant.name}
                  </h3>
                  <span className="font-mono text-[11px] text-stone-500">{menu.restaurant.id}</span>
                  {!menu.restaurant.is_open && (
                    <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">
                      Closed
                    </span>
                  )}
                </div>
                <p className="text-xs text-stone-500 mt-0.5 tabular-nums">
                  {menu.restaurant.cuisine} · {menu.restaurant.city} · ~{menu.restaurant.eta_minutes} mins ETA · {menu.total_dishes} dishes
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 cursor-pointer bg-white px-2.5 py-1.5 rounded-xl border border-[#e6dfd5]">
                  <input
                    type="checkbox"
                    checked={safeOnly}
                    onChange={(e) => {
                      setSafeOnly(e.target.checked);
                      openMenu(menu.restaurant.id, e.target.checked);
                    }}
                    className="accent-emerald-600"
                  />
                  Safe for me
                </label>
                <button
                  onClick={() => setMenu(null)}
                  className="p-2 rounded-xl hover:bg-stone-200/70 text-stone-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-2.5">
              {menu.dishes.map((d) => (
                <div
                  key={d.id}
                  className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 transition ${
                    d.is_safe_for_user
                      ? "bg-white border-[#e6dfd5] hover:border-stone-300"
                      : "bg-red-50/50 border-red-200/80"
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <VegIndicator vegType={d.veg_type} size="xs" />
                      <span className="text-sm font-bold text-stone-950">{d.name}</span>
                      <span className="text-[10px] font-mono text-stone-400">{d.id}</span>
                      {d.jain_friendly && <JainBadge />}
                    </div>

                    <div className="text-[11px] text-stone-600 flex flex-wrap items-center gap-3 tabular-nums">
                      <span className="font-bold text-stone-900">₹{d.price}</span>
                      <SpiceMeter level={d.spice_level} />
                      <span>Prep {d.prep_minutes}m</span>
                      {d.allergens.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 font-medium">
                          Allergens: {d.allergens.join(", ")}
                        </span>
                      )}
                    </div>

                    {!d.is_safe_for_user && (
                      <div className="text-[11px] font-semibold text-red-700 inline-flex items-center gap-1 mt-0.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Blocked: {d.blocked_reasons.join("; ")}</span>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleAdd(d.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1 shrink-0 transition cursor-pointer ${
                      d.is_safe_for_user
                        ? "bg-[#fc5c1c] hover:bg-[#e0470b] text-white shadow-2xs"
                        : "bg-white border border-red-200 text-red-700 hover:bg-red-100"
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
