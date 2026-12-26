"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  Check,
  Loader2,
  LocateFixed,
  MapPin,
  Plus,
  ShieldCheck,
  Sparkles,
  Terminal,
  Utensils,
} from "lucide-react";
import { createEvalToken, login, resolveLocation, setStoredToken, signup } from "@/lib/api";
import { VegIndicator } from "@/components/DietBadges";
import type { DietType, UserProfile } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const PRESET_ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

const DIET_CARDS: Array<{
  id: DietType;
  label: string;
  sub: string;
  vegDot: string;
}> = [
  { id: "veg", label: "Pure Veg", sub: "No meat or egg", vegDot: "veg" },
  { id: "jain", label: "Jain", sub: "No root veg / meat", vegDot: "veg" },
  { id: "eggetarian", label: "Eggetarian", sub: "Veg + Egg dishes", vegDot: "egg" },
  { id: "nonveg", label: "Non-Veg", sub: "All safe dishes", vegDot: "nonveg" },
];

interface Props {
  onAuthenticated: (token: string, user: UserProfile) => void;
}

export default function AuthGate({ onAuthenticated }: Props) {
  const [tab, setTab] = useState<"quick" | "login" | "signup">("quick");
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locationNote, setLocationNote] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("Aarav");

  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [customAllergen, setCustomAllergen] = useState("");
  const [budget, setBudget] = useState(500);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const addCustomAllergens = () => {
    const items = customAllergen
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (items.length === 0) return;
    setAllergens((prev) => {
      const next = [...prev];
      for (const item of items) {
        if (!next.includes(item)) next.push(item);
      }
      return next;
    });
    setCustomAllergen("");
  };

  const handleFetchLocation = () => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setError("Geolocation is not supported in this browser.");
      return;
    }
    setLocating(true);
    setError(null);
    setLocationNote(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await resolveLocation(latitude, longitude);
          setCity(res.city);
          setAddress(res.address);
          setCoords({ lat: res.lat, lng: res.lng });
          setLocationNote(
            res.in_service_radius
              ? `Located: ${res.address} (${res.lat.toFixed(4)}, ${res.lng.toFixed(4)})`
              : `GPS (${res.lat.toFixed(3)}, ${res.lng.toFixed(3)}) mapped to nearest hub: ${res.city} (~${res.nearest_hub_distance_km} km away)`
          );
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not resolve location");
        } finally {
          setLocating(false);
        }
      },
      (geoErr) => {
        setLocating(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setError("Location permission denied. Allow location access in your browser or choose a city manually.");
        } else if (geoErr.code === geoErr.TIMEOUT) {
          setError("Location request timed out. Please try again or pick a city.");
        } else {
          setError("Unable to determine your GPS location.");
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const customAddedAllergens = allergens.filter((a) => !PRESET_ALLERGENS.includes(a));

  const handleQuickStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await createEvalToken({
        diet,
        allergens,
        city,
        budget,
        address: address || undefined,
        lat: coords?.lat,
        lng: coords?.lng,
        name: name || "Demo Diner",
      });
      setStoredToken(res.token);
      onAuthenticated(res.token, res.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start session");
    } finally {
      setLoading(false);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (tab === "login") {
        const res = await login({ email, password });
        setStoredToken(res.token);
        onAuthenticated(res.token, res.user);
      } else {
        const res = await signup({
          email,
          password,
          name,
          city,
          address: address || undefined,
          lat: coords?.lat,
          lng: coords?.lng,
          diet,
          allergens,
          budget,
        });
        setStoredToken(res.token);
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#faf7f2] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid lg:grid-cols-12 bg-white rounded-3xl shadow-[0_24px_60px_-20px_rgba(24,21,18,0.14)] border border-[#e6dfd5] overflow-hidden">
        {/* Editorial Dark Showcase Left Column */}
        <div className="lg:col-span-5 relative bg-[#181512] text-stone-100 p-8 sm:p-10 flex flex-col justify-between overflow-hidden">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#fc5c1c]/25 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-emerald-500/15 blur-3xl"
          />

          <div className="relative space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#fc5c1c] to-[#d93f04] flex items-center justify-center text-white font-extrabold text-lg shadow-lg shadow-orange-950/40">
                T
              </div>
              <div>
                <div className="font-bold text-base tracking-tight text-white">Twiggy Genie</div>
                <div className="text-[11px] font-mono text-orange-300/90">MCP Streamable HTTP · v1</div>
              </div>
            </div>

            <div className="space-y-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-[11px] font-medium text-orange-200">
                <Sparkles className="w-3 h-3 text-[#fc5c1c]" /> AI Ordering with Code Guardrails
              </span>
              <h1 className="text-3xl font-extrabold tracking-tight text-white leading-[1.15]">
                Safe food ordering across 6 cities, over MCP.
              </h1>
              <p className="text-sm text-stone-300 leading-relaxed">
                Speak in English, Hinglish, or voice. Every dish, cart mutation, and checkout step runs through deterministic server guardrails and typed MCP tools.
              </p>
            </div>
          </div>

          <div className="relative mt-10 space-y-3.5 pt-6 border-t border-white/10 text-xs text-stone-300">
            <div className="flex items-start gap-3">
              <span className="w-7 h-7 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center shrink-0 text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
              </span>
              <div>
                <div className="font-semibold text-white">Zero-Trust Safety Engine</div>
                <div className="text-stone-400 mt-0.5">
                  Allergens, diet, closed kitchens, injection traps &amp; &gt;₹2,000 confirmation enforced in code.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <span className="w-7 h-7 rounded-xl bg-orange-500/15 border border-orange-500/25 flex items-center justify-center shrink-0 text-orange-400">
                <Utensils className="w-4 h-4" />
              </span>
              <div>
                <div className="font-semibold text-white">120 Kitchens · 3,000 Dishes</div>
                <div className="text-stone-400 mt-0.5">
                  Distance-based ETA, live SSE tracking, group links &amp; preference memory.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <span className="w-7 h-7 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0 text-stone-200">
                <Terminal className="w-4 h-4" />
              </span>
              <div>
                <div className="font-semibold text-white">Bring Your Own Assistant</div>
                <div className="text-stone-400 mt-0.5">
                  Per-user bearer tokens ready for Claude Desktop, Cursor &amp; MCP Inspector.
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Form Column */}
        <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
          <div className="inline-flex p-1 bg-[#f4efe6] border border-[#e6dfd5] rounded-2xl mb-6">
            {[
              { id: "quick", label: "Quick Demo Session" },
              { id: "login", label: "Log In" },
              { id: "signup", label: "Create Account" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id as "quick" | "login" | "signup");
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 text-xs font-semibold rounded-xl transition cursor-pointer ${
                  tab === item.id
                    ? "bg-white text-stone-950 shadow-xs"
                    : "text-stone-600 hover:text-stone-950"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={tab === "quick" ? handleQuickStart : handleAuth} className="space-y-4">
            {tab !== "login" && (
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">Your Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#e6dfd5] bg-[#faf7f2]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30 focus:border-[#fc5c1c]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-stone-700">City</label>
                    <button
                      type="button"
                      onClick={handleFetchLocation}
                      disabled={locating}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#e0470b] hover:text-[#fc5c1c] disabled:opacity-60 cursor-pointer"
                    >
                      {locating ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <LocateFixed className="w-3 h-3" />
                      )}
                      {locating ? "Fetching..." : "Fetch Location"}
                    </button>
                  </div>
                  <select
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      setCoords(null);
                      setLocationNote(null);
                    }}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#e6dfd5] bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30 focus:border-[#fc5c1c]"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {tab !== "login" && locationNote && (
              <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-medium text-emerald-900 flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{locationNote}</span>
              </div>
            )}

            {tab !== "quick" && (
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#e6dfd5] bg-[#faf7f2]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30 focus:border-[#fc5c1c]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#e6dfd5] bg-[#faf7f2]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30 focus:border-[#fc5c1c]"
                  />
                </div>
              </div>
            )}

            {tab !== "login" && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Delivery Address <span className="text-stone-400 font-normal">(optional or auto-filled via Fetch Location)</span>
                </label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={`Default ${city} center if omitted`}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#e6dfd5] bg-[#faf7f2]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30 focus:border-[#fc5c1c]"
                />
              </div>
            )}

            {tab !== "login" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-2">
                    Dietary Guardrail
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {DIET_CARDS.map((d) => {
                      const active = diet === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setDiet(d.id)}
                          className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                            active
                              ? "border-[#fc5c1c] bg-orange-50/70 ring-1 ring-[#fc5c1c]/30"
                              : "border-[#e6dfd5] bg-white hover:border-stone-300"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <VegIndicator vegType={d.vegDot} size="xs" />
                            {active && <Check className="w-3.5 h-3.5 text-[#fc5c1c]" />}
                          </div>
                          <div className="text-xs font-bold text-stone-900">{d.label}</div>
                          <div className="text-[10px] text-stone-500 leading-tight mt-0.5">{d.sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid sm:grid-cols-12 gap-3.5 items-start">
                  <div className="sm:col-span-8 space-y-2">
                    <label className="block text-xs font-semibold text-stone-700">
                      Allergens to Block Automatically
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_ALLERGENS.map((a) => {
                        const active = allergens.includes(a);
                        return (
                          <button
                            key={a}
                            type="button"
                            onClick={() => toggleAllergen(a)}
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition cursor-pointer ${
                              active
                                ? "bg-red-50 border-red-300 text-red-700"
                                : "bg-[#faf7f2] border-[#e6dfd5] text-stone-600 hover:border-stone-300"
                            }`}
                          >
                            {active ? `✕ ${a.replace("_", " ")}` : a.replace("_", " ")}
                          </button>
                        );
                      })}
                      {customAddedAllergens.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-red-50 border-red-300 text-red-700 cursor-pointer"
                        >
                          ✕ {a}
                        </button>
                      ))}
                    </div>

                    <div className="flex gap-1.5">
                      <input
                        value={customAllergen}
                        onChange={(e) => setCustomAllergen(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addCustomAllergens();
                          }
                        }}
                        placeholder="Add custom allergen (e.g. sesame, mushroom, coconut)"
                        className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#e6dfd5] bg-[#faf7f2]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
                      />
                      <button
                        type="button"
                        onClick={addCustomAllergens}
                        className="px-3 py-1.5 rounded-xl bg-[#181512] hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> Add
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                      Default Budget (₹)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={20000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value) || 500)}
                      className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#e6dfd5] bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30 focus:border-[#fc5c1c]"
                    />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#fc5c1c] to-[#e5480d] hover:from-[#e5480d] hover:to-[#cf3d07] text-white font-bold text-sm shadow-sm shadow-orange-600/20 inline-flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
            >
              <span>
                {loading
                  ? "Connecting to Twiggy MCP..."
                  : tab === "quick"
                  ? "Launch Isolated Demo Session"
                  : tab === "login"
                  ? "Log In to Twiggy Genie"
                  : "Create Account & Start Ordering"}
              </span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
