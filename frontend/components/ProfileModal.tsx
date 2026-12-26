"use client";

import React, { useState } from "react";
import { Check, Copy, Key, Loader2, LocateFixed, MapPin, Plus, ShieldCheck, User, X } from "lucide-react";
import { API_BASE, resolveLocation, updateProfile } from "@/lib/api";
import type { DietType, UserProfile } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const PRESET_ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

interface Props {
  user: UserProfile;
  token: string;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
}

export default function ProfileModal({ user, token, onClose, onUpdated }: Props) {
  const [tab, setTab] = useState<"profile" | "mcp">("profile");
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>({
    lat: user.lat,
    lng: user.lng,
  });
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [customAllergen, setCustomAllergen] = useState("");
  const [budget, setBudget] = useState(user.budget);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [locNote, setLocNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedTok, setCopiedTok] = useState(false);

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
      setLocError("Geolocation is not supported in this browser.");
      return;
    }
    setLocating(true);
    setLocError(null);
    setLocNote(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await resolveLocation(pos.coords.latitude, pos.coords.longitude);
          setCity(res.city);
          setAddress(res.address);
          setCoords({ lat: res.lat, lng: res.lng });
          setLocNote(
            res.in_service_radius
              ? `Located: ${res.address} (${res.lat.toFixed(4)}, ${res.lng.toFixed(4)})`
              : `GPS mapped to nearest Twiggy hub: ${res.city} (~${res.nearest_hub_distance_km} km away)`
          );
        } catch (err) {
          setLocError(err instanceof Error ? err.message : "Could not resolve location");
        } finally {
          setLocating(false);
        }
      },
      (geoErr) => {
        setLocating(false);
        setLocError(
          geoErr.code === geoErr.PERMISSION_DENIED
            ? "Location permission denied in browser."
            : "Unable to detect location."
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateProfile({
        name,
        city,
        address,
        lat: coords?.lat,
        lng: coords?.lng,
        diet,
        allergens,
        budget,
      });
      onUpdated(updated);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const customAddedAllergens = allergens.filter((a) => !PRESET_ALLERGENS.includes(a));

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: `${API_BASE}/mcp`,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const copyMcp = () => {
    navigator.clipboard.writeText(mcpSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const copyToken = () => {
    navigator.clipboard.writeText(token);
    setCopiedTok(true);
    setTimeout(() => setCopiedTok(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-[#e6dfd5] overflow-hidden max-h-[90vh] flex flex-col animate-fade-up">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#f4efe6] bg-[#faf7f2]/70">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-orange-100 text-[#fc5c1c] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-stone-950">Profile &amp; MCP Credentials</h2>
              <p className="text-[11px] text-stone-500">Code-enforced guardrails &amp; Streamable HTTP token</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-stone-200/70 text-stone-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="inline-flex p-1 bg-[#f4efe6] border border-[#e6dfd5] rounded-2xl w-full">
            <button
              type="button"
              onClick={() => setTab("profile")}
              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                tab === "profile" ? "bg-white text-stone-950 shadow-2xs" : "text-stone-600"
              }`}
            >
              <User className="w-3.5 h-3.5" /> Diet &amp; Guardrails
            </button>
            <button
              type="button"
              onClick={() => setTab("mcp")}
              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                tab === "mcp" ? "bg-white text-stone-950 shadow-2xs" : "text-stone-600"
              }`}
            >
              <Key className="w-3.5 h-3.5 text-[#fc5c1c]" /> Claude / Cursor MCP
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto">
          {tab === "profile" ? (
            <form onSubmit={handleSave} className="space-y-4">
              {locError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                  {locError}
                </div>
              )}
              {locNote && (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{locNote}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#e6dfd5] focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-stone-700">City</label>
                    <button
                      type="button"
                      onClick={handleFetchLocation}
                      disabled={locating}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#e0470b] hover:text-[#fc5c1c] cursor-pointer"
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
                      setLocNote(null);
                    }}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#e6dfd5] bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Delivery Address</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#e6dfd5] focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as DietType)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#e6dfd5] bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
                  >
                    <option value="veg">Veg</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-Veg</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Default Budget (₹)</label>
                  <input
                    type="number"
                    min={50}
                    max={50000}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value) || 500)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#e6dfd5] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-stone-700">Blocked Allergens</label>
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

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#fc5c1c] to-[#e5480d] hover:from-[#e5480d] hover:to-[#cf3d07] text-white text-sm font-bold shadow-xs cursor-pointer"
              >
                {saving ? "Saving Guardrails..." : "Save Profile & Guardrails"}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-[#faf7f2] border border-[#e6dfd5] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-800">Remote MCP Endpoint</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                    Streamable HTTP
                  </span>
                </div>
                <div className="font-mono text-xs text-stone-700 bg-white px-3 py-2 rounded-xl border border-[#e6dfd5]">
                  {API_BASE}/mcp
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-semibold text-stone-600">Bearer Token (User-Isolated)</span>
                  <button
                    type="button"
                    onClick={copyToken}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#e0470b] hover:text-[#fc5c1c] cursor-pointer"
                  >
                    {copiedTok ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedTok ? "Token Copied" : "Copy Token"}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-800">
                    Claude Desktop / Cursor / MCP Inspector JSON
                  </span>
                  <button
                    type="button"
                    onClick={copyMcp}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#e0470b] hover:text-[#fc5c1c] cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? "Copied JSON" : "Copy Config"}
                  </button>
                </div>
                <pre className="p-4 rounded-2xl bg-[#181512] text-stone-100 font-mono text-[11px] overflow-x-auto leading-relaxed border border-stone-800">
                  {mcpSnippet}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
