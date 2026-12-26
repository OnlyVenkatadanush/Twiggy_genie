"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bike,
  CheckCircle2,
  CloudRain,
  Compass,
  History,
  LogOut,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wind,
  X,
} from "lucide-react";
import AuthGate from "@/components/AuthGate";
import CartSidebar from "@/components/CartSidebar";
import ChatMarkdown from "@/components/ChatMarkdown";
import { SpiceMeter, VegIndicator } from "@/components/DietBadges";
import GroupOrderModal from "@/components/GroupOrderModal";
import ProfileModal from "@/components/ProfileModal";
import RestaurantExplorer from "@/components/RestaurantExplorer";
import SafetyHubPanel from "@/components/SafetyHubPanel";
import ToolTracePanel from "@/components/ToolTracePanel";
import {
  fetchCart,
  fetchMe,
  fetchOrders,
  fetchSuggestions,
  getStoredToken,
  setStoredToken,
  streamChat,
  subscribeOrderEvents,
} from "@/lib/api";
import type {
  Cart,
  ChatBubble,
  Order,
  OrderPreview,
  SuggestionsResponse,
  ToolTraceEntry,
  UserProfile,
} from "@/lib/types";

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const STARTER_CATEGORIES = [
  {
    tag: "Fast & Spicy",
    prompt: "Order something spicy under 300 that arrives in 30 minutes",
  },
  {
    tag: "Hinglish",
    prompt: "Kuch spicy aur veg 300 ke andar bhejo",
  },
  {
    tag: "Multi-turn Edit",
    prompt: "Make it two",
  },
  {
    tag: "Swap Spice",
    prompt: "Swap for something less spicy",
  },
  {
    tag: "Guardrail Test",
    prompt: "Order peanut noodles or chicken biryani",
  },
  {
    tag: "Order Status",
    prompt: "Track my order",
  },
];

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [activeTab, setActiveTab] = useState<"chat" | "explore" | "safety">("chat");
  const [weather, setWeather] = useState<"clear" | "rainy" | "hot" | "cool">("clear");
  const [suggestions, setSuggestions] = useState<SuggestionsResponse | null>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [activeLedger, setActiveLedger] = useState<Record<string, unknown> | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);

  const [showProfile, setShowProfile] = useState(false);
  const [showGroup, setShowGroup] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Voice Ordering (Speech-In & Speech-Out)
  const [listening, setListening] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const existing = getStoredToken();
    if (!existing) {
      setCheckingAuth(false);
      return;
    }
    fetchMe()
      .then((u) => {
        setToken(existing);
        setUser(u);
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setCheckingAuth(false));
  }, []);

  const refreshSidebarState = async () => {
    try {
      const [c, orders, sug] = await Promise.all([
        fetchCart(),
        fetchOrders(),
        fetchSuggestions(new Date().getHours(), weather),
      ]);
      setCart(c);
      if (orders.length > 0) setActiveOrder(orders[0]);
      setSuggestions(sug);
    } catch {
      // ignore initial load hiccups
    }
  };

  useEffect(() => {
    if (!token || !user) return;
    refreshSidebarState();
    const unsub = subscribeOrderEvents(token, (evt) => {
      setActiveOrder((prev) => {
        if (!prev || prev.order_id !== evt.order_id) {
          fetchOrders().then((os) => os[0] && setActiveOrder(os[0]));
          return prev;
        }
        return {
          ...prev,
          status: evt.status,
          eta_minutes: evt.eta_minutes,
          events: [
            ...prev.events,
            { status: evt.status, note: evt.note, created_at: evt.timestamp },
          ],
        };
      });
      if (evt.status === "DELIVERED" || evt.status === "PLACED") {
        fetchSuggestions(new Date().getHours(), weather)
          .then(setSuggestions)
          .catch(() => {});
      }
      // Structured live SSE update card inside chat feed (G3)
      setMessages((prev) => [
        ...prev,
        {
          id: `sse-${Date.now()}-${Math.random()}`,
          role: "system_event",
          content: evt.note,
          liveEvent: evt,
        },
      ]);
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user?.id]);

  useEffect(() => {
    if (!token || !user) return;
    fetchSuggestions(new Date().getHours(), weather)
      .then(setSuggestions)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weather, user?.id, user?.city, user?.diet, token]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const speakText = (text: string) => {
    if (!voiceReplyEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const plain = text.replace(/\*\*/g, "").replace(/`/g, "").replace(/\*/g, "");
    const utter = new SpeechSynthesisUtterance(plain);
    utter.lang = "en-IN";
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    if (!textOverride) setInput("");
    if (activeTab !== "chat") setActiveTab("chat");

    const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: text, timestamp: nowLabel },
      {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        tool_trace: [],
        streaming: true,
        timestamp: nowLabel,
      },
    ]);
    setSending(true);

    try {
      let accContent = "";
      const accTrace: ToolTraceEntry[] = [];

      await streamChat(
        {
          message: text,
          session_id: sessionId,
          weather_condition: weather,
          local_hour: new Date().getHours(),
        },
        {
          onSession: (sid) => setSessionId(sid),
          onToolCall: (entry) => {
            accTrace.push(entry);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, tool_trace: [...accTrace] } : m
              )
            );
          },
          onToken: (delta) => {
            accContent += delta;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: accContent } : m
              )
            );
          },
          onCartUpdate: (c) => setCart(c),
          onPreview: (p) => setPreview(p),
          onActiveOrder: (o) => setActiveOrder(o),
          onDone: (res) => {
            setSessionId(res.session_id);
            setCart(res.cart);
            setPreview(res.preview);
            if (res.active_order) {
              setActiveOrder(res.active_order);
              fetchSuggestions(new Date().getHours(), weather)
                .then(setSuggestions)
                .catch(() => {});
            }
            if (res.constraint_ledger) {
              setActiveLedger(res.constraint_ledger);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: res.reply,
                      tool_trace: res.tool_trace,
                      decision_trace: res.decision_trace,
                      constraint_ledger: res.constraint_ledger,
                      preview: res.preview,
                      clarifying_question: res.clarifying_question,
                      awaiting_confirmation: res.awaiting_confirmation,
                      streaming: false,
                    }
                  : m
              )
            );
            speakText(res.reply);
          },
        }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId ? { ...m, content: `Error: ${msg}`, streaming: false } : m
        )
      );
    } finally {
      setSending(false);
    }
  };

  const toggleMic = () => {
    if (typeof window === "undefined") return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      alert("Voice recognition is not supported in this browser. Try Chrome or Edge.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || "";
      if (transcript) {
        setInput(transcript);
        sendMessage(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const resetChat = () => {
    setMessages([]);
    setSessionId(null);
    setActiveLedger(null);
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#faf7f2] flex flex-col items-center justify-center gap-3 text-sm text-stone-600">
        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#fc5c1c] to-[#d93f04] flex items-center justify-center text-white font-extrabold shadow-md animate-pulse">
          T
        </div>
        <span className="font-medium">Connecting to Twiggy Genie...</span>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <AuthGate
        onAuthenticated={(tok, profile) => {
          setToken(tok);
          setUser(profile);
        }}
      />
    );
  }

  const ledgerChips: string[] = [];
  if (activeLedger) {
    if (activeLedger.cuisine) ledgerChips.push(`Cuisine: ${String(activeLedger.cuisine)}`);
    if (activeLedger.max_price) ledgerChips.push(`≤ ₹${String(activeLedger.max_price)}`);
    if (activeLedger.max_eta) ledgerChips.push(`≤ ${String(activeLedger.max_eta)}m ETA`);
    if (activeLedger.min_spice) ledgerChips.push(`Spice ≥ ${String(activeLedger.min_spice)}`);
    if (activeLedger.max_spice) ledgerChips.push(`Spice ≤ ${String(activeLedger.max_spice)}`);
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#faf7f2]">
      {/* Refined Top Command Bar */}
      <header className="sticky top-0 z-30 bg-[#faf7f2]/90 backdrop-blur-md border-b border-[#e6dfd5]">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Brand + Active Guardrail Strip */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#fc5c1c] to-[#d93f04] flex items-center justify-center text-white font-extrabold text-base shadow-sm shadow-orange-600/20 shrink-0">
              T
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base tracking-tight text-stone-950">
                  Twiggy Genie
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  MCP /mcp
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowProfile(true)}
                className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-600 hover:text-stone-950 mt-0.5 cursor-pointer"
                title="Edit diet, allergens & city guardrails"
              >
                <span className="font-semibold text-stone-800">{user.city}</span>
                <span>·</span>
                <span className="px-1.5 py-0.2 rounded bg-white border border-[#e6dfd5] font-bold text-stone-800 uppercase text-[10px]">
                  {user.diet}
                </span>
                {user.allergens.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-red-50 border border-red-200 text-red-700 font-semibold text-[10px]">
                    No {user.allergens.join(", ")}
                  </span>
                )}
                <span className="tabular-nums font-medium">· ₹{user.budget}</span>
              </button>
            </div>
          </div>

          {/* Center Nav + Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Weather Context Switcher */}
            <div className="hidden xl:flex items-center gap-0.5 bg-white border border-[#e6dfd5] p-1 rounded-2xl text-xs">
              {[
                { id: "clear", label: "Clear", icon: Sun },
                { id: "rainy", label: "Rainy", icon: CloudRain },
                { id: "cool", label: "Cool", icon: Wind },
              ].map((w) => {
                const Icon = w.icon;
                const active = weather === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setWeather(w.id as "clear" | "rainy" | "cool")}
                    className={`px-2.5 py-1 rounded-xl inline-flex items-center gap-1 transition cursor-pointer ${
                      active
                        ? "bg-[#181512] text-white font-semibold"
                        : "text-stone-600 hover:text-stone-950"
                    }`}
                  >
                    <Icon className="w-3 h-3" /> {w.label}
                  </button>
                );
              })}
            </div>

            {/* 3-Tab Segmented Nav */}
            <div className="flex bg-[#f4efe6] border border-[#e6dfd5] p-1 rounded-2xl text-xs">
              <button
                type="button"
                onClick={() => setActiveTab("chat")}
                className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                  activeTab === "chat"
                    ? "bg-white text-stone-950 shadow-2xs"
                    : "text-stone-600 hover:text-stone-950"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#fc5c1c]" />
                <span>Genie Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("explore")}
                className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                  activeTab === "explore"
                    ? "bg-white text-stone-950 shadow-2xs"
                    : "text-stone-600 hover:text-stone-950"
                }`}
              >
                <Compass className="w-3.5 h-3.5 text-emerald-600" />
                <span>Discover</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("safety")}
                className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                  activeTab === "safety"
                    ? "bg-white text-stone-950 shadow-2xs"
                    : "text-stone-600 hover:text-stone-950"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-stone-700" />
                <span className="hidden sm:inline">Safety &amp; MCP</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowGroup(true)}
              className="px-3 py-2 rounded-2xl border border-[#e6dfd5] bg-white hover:border-orange-300 text-xs font-bold text-stone-800 inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-[#fc5c1c]" />
              <span className="hidden sm:inline">Group Order</span>
            </button>

            <button
              type="button"
              onClick={() => setShowProfile(true)}
              className="px-3 py-2 rounded-2xl border border-[#e6dfd5] bg-white hover:border-stone-300 text-xs font-bold text-stone-800 inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Profile &amp; MCP</span>
            </button>

            {/* Mobile Cart Trigger */}
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="lg:hidden px-3 py-2 rounded-2xl bg-[#181512] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#fc5c1c]" />
              <span className="tabular-nums">{cart?.item_count ?? 0}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStoredToken(null);
                setToken(null);
                setUser(null);
                setMessages([]);
                setSessionId(null);
                setActiveLedger(null);
              }}
              title="Log out"
              className="p-2 rounded-2xl border border-[#e6dfd5] bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-600 text-stone-500 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Two-Column Workspace */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto p-4 sm:p-6 grid lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 flex flex-col min-w-0">
          {activeTab === "explore" && (
            <RestaurantExplorer user={user} onCartChanged={(c) => setCart(c)} />
          )}

          {activeTab === "safety" && (
            <SafetyHubPanel onCartChanged={(c) => setCart(c)} />
          )}

          {activeTab === "chat" && (
            <div className="bg-white rounded-3xl border border-[#e6dfd5] shadow-xs flex flex-col h-[calc(100vh-148px)] min-h-[580px] overflow-hidden">
              {/* Contextual Meal Slot + Usuals Strip */}
              {suggestions && (
                <div className="px-5 py-3.5 bg-gradient-to-r from-[#faf7f2] via-orange-50/50 to-amber-50/40 border-b border-[#f4efe6] space-y-2.5 shrink-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded-full bg-[#181512] text-white font-bold text-[10px] uppercase tracking-wider">
                        {suggestions.slot}
                      </span>
                      <span className="font-semibold text-stone-800">{suggestions.greeting}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      {suggestions.usuals.has_history && suggestions.usuals.usual_dishes[0] && (
                        <button
                          type="button"
                          onClick={() =>
                            sendMessage(
                              `Order my usual ${suggestions.usuals.usual_dishes[0].dish_name}`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-orange-200 hover:border-[#fc5c1c] text-[11px] font-bold text-[#e0470b] shadow-2xs transition cursor-pointer"
                        >
                          <History className="w-3 h-3" />
                          Your usual: {suggestions.usuals.usual_dishes[0].dish_name}
                        </button>
                      )}
                      {messages.length > 0 && (
                        <button
                          type="button"
                          onClick={resetChat}
                          title="Start fresh conversation"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#e6dfd5] hover:border-stone-400 text-[11px] font-semibold text-stone-600 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> New Chat
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2 overflow-x-auto pb-0.5">
                    {suggestions.suggestions.slice(0, 4).map((s) => (
                      <button
                        key={s.dish_id}
                        type="button"
                        onClick={() =>
                          sendMessage(`I'd like ${s.dish_name} from ${s.restaurant_name}`)
                        }
                        className="shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-white border border-[#e6dfd5] hover:border-[#fc5c1c]/60 hover:shadow-2xs text-[11.5px] text-stone-800 transition cursor-pointer"
                      >
                        <VegIndicator vegType={s.veg_type} size="xs" />
                        <span className="font-semibold">{s.dish_name}</span>
                        <span className="font-bold text-stone-950 tabular-nums">₹{s.price}</span>
                        <span className="text-stone-400 tabular-nums">~{s.eta_minutes}m</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Messages Feed */}
              <div className="flex-1 px-4 sm:px-6 py-5 overflow-y-auto space-y-5">
                {messages.length === 0 && (
                  <div className="py-8 max-w-xl mx-auto text-center space-y-6">
                    <div className="space-y-3">
                      <div className="w-14 h-14 rounded-3xl bg-gradient-to-br from-orange-100 to-amber-100 border border-orange-200/80 text-[#fc5c1c] flex items-center justify-center mx-auto shadow-xs">
                        <Sparkles className="w-7 h-7" />
                      </div>
                      <h2 className="text-2xl font-extrabold tracking-tight text-stone-950">
                        Namaste {user.name}, what are you craving?
                      </h2>
                      <p className="text-xs sm:text-[13px] text-stone-600 leading-relaxed max-w-md mx-auto">
                        Ask in English, Hinglish, or use the mic. Genie filters every dish against your{" "}
                        <strong className="text-stone-900">{user.diet.toUpperCase()}</strong> diet
                        {user.allergens.length > 0 && (
                          <>
                            {" "}
                            and blocks{" "}
                            <strong className="text-red-700">{user.allergens.join(", ")}</strong>
                          </>
                        )}
                        , builds a preview, and waits for your explicit confirmation.
                      </p>
                    </div>

                    {/* Categorized Starter Cards */}
                    <div className="grid sm:grid-cols-2 gap-2.5 text-left">
                      {STARTER_CATEGORIES.map((item) => (
                        <button
                          key={item.prompt}
                          type="button"
                          onClick={() => sendMessage(item.prompt)}
                          className="p-3 rounded-2xl bg-[#faf7f2]/90 hover:bg-orange-50/70 border border-[#e6dfd5] hover:border-orange-300 transition text-left space-y-1 cursor-pointer group"
                        >
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#e0470b]">
                            {item.tag}
                          </div>
                          <div className="text-xs font-semibold text-stone-800 group-hover:text-stone-950">
                            &ldquo;{item.prompt}&rdquo;
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m) => {
                  if (m.role === "system_event" && m.liveEvent) {
                    const evt = m.liveEvent;
                    return (
                      <div key={m.id} className="flex justify-center animate-fade-up">
                        <div className="inline-flex flex-wrap items-center gap-2 px-4 py-2 rounded-2xl bg-emerald-50/90 border border-emerald-200 text-xs text-emerald-950 shadow-2xs">
                          <Bike className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span className="font-mono font-bold text-[11px]">{evt.order_id}</span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                            {evt.status.replaceAll("_", " ")}
                          </span>
                          <span className="text-emerald-900">{evt.note}</span>
                          <span className="text-[10.5px] font-mono text-emerald-700 tabular-nums">
                            ~{evt.eta_minutes}m
                          </span>
                        </div>
                      </div>
                    );
                  }

                  const isUser = m.role === "user";
                  return (
                    <div
                      key={m.id}
                      className={`flex gap-3 animate-fade-up ${
                        isUser ? "justify-end" : "justify-start"
                      }`}
                    >
                      {!isUser && (
                        <div className="w-8 h-8 rounded-2xl bg-gradient-to-br from-[#fc5c1c] to-[#d93f04] text-white flex items-center justify-center font-extrabold text-xs shrink-0 mt-0.5 shadow-2xs">
                          G
                        </div>
                      )}

                      <div
                        className={`flex flex-col min-w-0 max-w-[86%] sm:max-w-[80%] ${
                          isUser ? "items-end" : "items-start"
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1 px-1 text-[10.5px] text-stone-400">
                          <span className="font-semibold text-stone-600">
                            {isUser ? user.name : "Twiggy Genie"}
                          </span>
                          {m.timestamp && <span className="tabular-nums">{m.timestamp}</span>}
                        </div>

                        <div
                          className={`rounded-3xl px-4 py-3 ${
                            isUser
                              ? "bg-[#181512] text-white rounded-tr-md text-[13.5px] leading-relaxed whitespace-pre-wrap shadow-xs"
                              : "bg-[#faf7f2] border border-[#e6dfd5] text-stone-900 rounded-tl-md w-full"
                          }`}
                        >
                          {isUser ? (
                            m.content
                          ) : m.content ? (
                            <div>
                              <ChatMarkdown content={m.content} />
                              {m.streaming && (
                                <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-[#fc5c1c] animate-pulse rounded-xs" />
                              )}
                            </div>
                          ) : m.streaming ? (
                            <div className="flex items-center gap-2 text-xs font-medium text-stone-600 py-0.5">
                              <span className="w-2 h-2 rounded-full bg-[#fc5c1c] animate-ping" />
                              <span>
                                {m.tool_trace && m.tool_trace.length > 0
                                  ? `Running ${m.tool_trace[m.tool_trace.length - 1].tool}...`
                                  : "Checking guardrails & MCP tools..."}
                              </span>
                            </div>
                          ) : null}
                        </div>

                        {!isUser && m.tool_trace && m.tool_trace.length > 0 && (
                          <div className="w-full">
                            <ToolTracePanel
                              trace={m.tool_trace}
                              decisionTrace={m.decision_trace}
                            />
                          </div>
                        )}

                        {!isUser && m.awaiting_confirmation && m.preview && (
                          <div className="mt-2.5 w-full p-4 rounded-2xl bg-emerald-50/90 border border-emerald-200 space-y-3 shadow-2xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                <span>Order Preview Ready</span>
                                <span className="font-mono text-[10.5px] bg-white px-2 py-0.5 rounded-md border border-emerald-200">
                                  {m.preview.confirmation_id}
                                </span>
                              </div>
                              <div className="text-xs font-extrabold text-emerald-950 tabular-nums">
                                ₹{m.preview.total_amount} · ~{m.preview.eta_minutes}m
                              </div>
                            </div>

                            {m.preview.items.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {m.preview.items.map((it) => (
                                  <span
                                    key={it.dish_id}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-emerald-200/80 text-[11px] text-stone-800"
                                  >
                                    <VegIndicator vegType={it.veg_type} size="xs" />
                                    <span className="font-semibold">
                                      {it.quantity}× {it.dish_name}
                                    </span>
                                    <span className="text-stone-500 tabular-nums">
                                      ₹{it.line_total}
                                    </span>
                                    <SpiceMeter level={it.spice_level} />
                                  </span>
                                ))}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="text-[11px] text-emerald-900">
                                {m.preview.requires_high_value_confirm ? (
                                  <span className="px-2 py-1 rounded-lg bg-orange-100 border border-orange-200 text-orange-950 font-bold">
                                    &gt;₹2,000 Double-Confirm Required
                                  </span>
                                ) : (
                                  <span>Deliver to {m.preview.delivery_address}</span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={sending}
                                  onClick={() => sendMessage("Make it two")}
                                  className="px-3 py-1.5 rounded-xl bg-white border border-emerald-300 hover:bg-emerald-100/60 text-emerald-900 text-xs font-bold cursor-pointer"
                                >
                                  Make it 2
                                </button>
                                <button
                                  type="button"
                                  disabled={sending}
                                  onClick={() => sendMessage("yes")}
                                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs cursor-pointer"
                                >
                                  Confirm &amp; Order (Yes)
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={chatEndRef} />
              </div>

              {/* Active Constraint Ledger Chips + Quick Actions */}
              <div className="px-4 py-2 border-t border-[#f4efe6] bg-[#faf7f2]/70 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {ledgerChips.length > 0 && (
                  <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-stone-400 mr-1">
                    Active:
                  </span>
                )}
                {ledgerChips.map((chip) => (
                  <span
                    key={chip}
                    className="shrink-0 px-2 py-0.5 rounded-full bg-[#181512] text-white text-[10.5px] font-semibold"
                  >
                    {chip}
                  </span>
                ))}
                {STARTER_CATEGORIES.slice(0, 4).map((qp) => (
                  <button
                    key={qp.prompt}
                    type="button"
                    onClick={() => sendMessage(qp.prompt)}
                    className="shrink-0 px-2.5 py-1 rounded-full bg-white border border-[#e6dfd5] hover:border-[#fc5c1c] text-[11px] font-medium text-stone-700 transition cursor-pointer"
                  >
                    {qp.prompt}
                  </button>
                ))}
              </div>

              {/* Composer Dock */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="p-3.5 border-t border-[#e6dfd5] bg-white flex items-center gap-2 shrink-0"
              >
                <button
                  type="button"
                  onClick={toggleMic}
                  title={listening ? "Stop listening" : "Voice ordering (Speech-to-Text)"}
                  className={`p-2.5 rounded-2xl border transition cursor-pointer ${
                    listening
                      ? "bg-red-50 border-red-300 text-red-600 animate-pulse"
                      : "bg-[#faf7f2] border-[#e6dfd5] text-stone-600 hover:border-stone-300"
                  }`}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => setVoiceReplyEnabled((v) => !v)}
                  title={voiceReplyEnabled ? "Mute Genie voice replies" : "Read Genie replies aloud"}
                  className={`p-2.5 rounded-2xl border transition cursor-pointer ${
                    voiceReplyEnabled
                      ? "bg-orange-50 border-orange-300 text-[#e0470b]"
                      : "bg-[#faf7f2] border-[#e6dfd5] text-stone-600 hover:border-stone-300"
                  }`}
                >
                  {voiceReplyEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>

                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask Genie in English or Hinglish (e.g. 'kuch spicy veg 300 ke andar')..."
                  className="flex-1 px-4 py-2.5 text-sm rounded-2xl border border-[#e6dfd5] bg-[#faf7f2]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30 focus:border-[#fc5c1c]"
                />

                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#fc5c1c] to-[#e5480d] hover:from-[#e5480d] hover:to-[#cf3d07] text-white text-sm font-bold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-50 transition cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Desktop Sticky Live Cart & Order Tracker */}
        <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20">
          <CartSidebar
            cart={cart}
            preview={preview}
            activeOrder={activeOrder}
            onCartChanged={(c) => setCart(c)}
            onPreviewCreated={(p) => setPreview(p)}
            onOrderUpdated={(o) => setActiveOrder(o)}
          />
        </aside>
      </main>

      {/* Mobile Cart & Tracker Drawer */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-stone-950/50 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-md bg-[#faf7f2] h-full p-4 overflow-y-auto shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-sm text-stone-950">
                <UtensilsCrossed className="w-4 h-4 text-[#fc5c1c]" />
                Cart &amp; Order Status
              </div>
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                className="p-2 rounded-xl bg-white border border-[#e6dfd5] text-stone-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <CartSidebar
              cart={cart}
              preview={preview}
              activeOrder={activeOrder}
              onCartChanged={(c) => setCart(c)}
              onPreviewCreated={(p) => setPreview(p)}
              onOrderUpdated={(o) => setActiveOrder(o)}
            />
          </div>
        </div>
      )}

      {showProfile && (
        <ProfileModal
          user={user}
          token={token}
          onClose={() => setShowProfile(false)}
          onUpdated={(u) => {
            setUser(u);
            refreshSidebarState();
          }}
        />
      )}

      {showGroup && (
        <GroupOrderModal
          onClose={() => setShowGroup(false)}
          onOrderPlaced={(o) => setActiveOrder(o)}
        />
      )}
    </div>
  );
}
