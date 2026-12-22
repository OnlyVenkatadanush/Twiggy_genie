"use client";

import React, { useState } from "react";
import { ShieldCheck, Sparkles, UserCheck, Utensils } from "lucide-react";
import { createEvalToken, login, setStoredToken, signup } from "@/lib/api";
import type { DietType, UserProfile } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

interface Props {
  onAuthenticated: (token: string, user: UserProfile) => void;
}

export default function AuthGate({ onAuthenticated }: Props) {
  const [tab, setTab] = useState<"quick" | "login" | "signup">("quick");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Login/Signup state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("Aarav");

  // Profile fields (shared between signup and quick eval profile)
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState(500);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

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
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-orange-50 via-[#faf8f5] to-emerald-50">
      <div className="w-full max-w-4xl grid md:grid-cols-5 bg-white rounded-3xl shadow-xl border border-zinc-200/80 overflow-hidden">
        {/* Brand Panel */}
        <div className="md:col-span-2 bg-gradient-to-br from-[#fc5c1c] to-[#d93f04] text-white p-8 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 bg-white/15 backdrop-blur px-3 py-1 rounded-full text-xs font-medium mb-6">
              <Sparkles className="w-3.5 h-3.5" />
              MCP Streamable HTTP + Genie AI
            </div>
            <h1 className="text-3xl font-bold tracking-tight mb-3">Twiggy Genie</h1>
            <p className="text-orange-100 text-sm leading-relaxed">
              Order food in English, Hinglish, or by voice across 6 Indian cities—backed by code-enforced allergen, diet, and confirmation guardrails.
            </p>
          </div>

          <div className="space-y-3 mt-8 text-xs text-orange-50">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Hard code guardrails for diet, allergens, closed restaurants &gt;₹2,000 double-confirm.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Utensils className="w-4 h-4 shrink-0 mt-0.5" />
              <span>120 restaurants &amp; 3,000 dishes with distance-based ETA and live SSE tracking.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <UserCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Per-user bearer tokens compatible with Claude Desktop, Cursor &amp; MCP Inspector.</span>
            </div>
          </div>
        </div>

        {/* Form Panel */}
        <div className="md:col-span-3 p-8">
          <div className="flex gap-2 p-1 bg-zinc-100 rounded-xl mb-6">
            {[
              { id: "quick", label: "Quick Demo Profile" },
              { id: "login", label: "Log In" },
              { id: "signup", label: "Sign Up" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id as "quick" | "login" | "signup");
                  setError(null);
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                  tab === item.id
                    ? "bg-white text-zinc-900 shadow-sm"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={tab === "quick" ? handleQuickStart : handleAuth} className="space-y-4">
            {tab !== "login" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Your Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-200 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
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

            {tab !== "quick" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>
            )}

            {tab === "signup" && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Delivery Address (optional)</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={`Default ${city} center if omitted`}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            )}

            {tab !== "login" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Diet Preference</label>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as DietType)}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-200 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                    >
                      <option value="veg">Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Default Budget (₹)</label>
                    <input
                      type="number"
                      min={50}
                      max={20000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value) || 500)}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">Allergens to Block</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                            active
                              ? "bg-red-50 border-red-300 text-red-700"
                              : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-zinc-100"
                          }`}
                        >
                          {active ? `✕ ${a}` : a}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-[#fc5c1c] hover:bg-[#e0470b] text-white font-semibold text-sm shadow-sm transition disabled:opacity-60 cursor-pointer"
            >
              {loading
                ? "Connecting..."
                : tab === "quick"
                ? "Launch Isolated Demo Session"
                : tab === "login"
                ? "Log In to Twiggy Genie"
                : "Create Account & Start Ordering"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
