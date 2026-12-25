"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CloudRain,
  History,
  LogOut,
  Mic,
  MicOff,
  Send,
  Settings2,
  Sparkles,
  Sun,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import AuthGate from "@/components/AuthGate";
import CartSidebar from "@/components/CartSidebar";
import GroupOrderModal from "@/components/GroupOrderModal";
import ProfileModal from "@/components/ProfileModal";
import RestaurantExplorer from "@/components/RestaurantExplorer";
import ToolTracePanel from "@/components/ToolTracePanel";
import ChatMarkdown from "@/components/ChatMarkdown";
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

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [activeTab, setActiveTab] = useState<"chat" | "explore">("chat");
  const [weather, setWeather] = useState<"clear" | "rainy" | "hot" | "cool">("clear");
  const [suggestions, setSuggestions] = useState<SuggestionsResponse | null>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);

  const [showProfile, setShowProfile] = useState(false);
  const [showGroup, setShowGroup] = useState(false);

  // Bonus: Voice Ordering (Speech-In & Speech-Out)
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
      // Also push a live status card notification into the chat (G3)
      setMessages((prev) => [
        ...prev,
        {
          id: `sse-${Date.now()}-${Math.random()}`,
          role: "assistant",
          content: `Live Update · Order **${evt.order_id}** is now **${evt.status}** — ${evt.note}`,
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
    const plain = text.replace(/\*\*/g, "").replace(/`/g, "");
    const utter = new SpeechSynthesisUtterance(plain);
    utter.lang = "en-IN";
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    if (!textOverride) setInput("");

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: text },
      { id: assistantMsgId, role: "assistant", content: "", tool_trace: [], streaming: true },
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
            if (res.active_order) setActiveOrder(res.active_order);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: res.reply,
                      tool_trace: res.tool_trace,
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

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-zinc-500">
        Loading Twiggy Genie...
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

  const quickPrompts = [
    "Order something spicy under 300 that arrives in 30 minutes",
    "Kuch spicy aur veg 300 ke andar bhejo",
    "Make it two",
    "Swap for something less spicy",
    "Track my order",
  ];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-zinc-200 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#fc5c1c] to-[#d93f04] flex items-center justify-center text-white font-bold shadow-xs">
              T
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-base text-zinc-900">Twiggy Genie</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                  MCP /mcp Live
                </span>
              </div>
              <div className="text-[11px] text-zinc-500">
                {user.city} · {user.diet.toUpperCase()}
                {user.allergens.length > 0 ? ` · No ${user.allergens.join(", ")}` : ""} · Budget ₹{user.budget}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Weather / Time context selector (Bonus) */}
            <div className="hidden md:flex items-center gap-1 bg-zinc-100 p-1 rounded-xl text-xs">
              {[
                { id: "clear", label: "Clear", icon: Sun },
                { id: "rainy", label: "Rainy", icon: CloudRain },
                { id: "cool", label: "Cool", icon: Wind },
              ].map((w) => {
                const Icon = w.icon;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setWeather(w.id as "clear" | "rainy" | "cool")}
                    className={`px-2 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer ${
                      weather === w.id ? "bg-white text-zinc-900 shadow-2xs font-medium" : "text-zinc-600"
                    }`}
                  >
                    <Icon className="w-3 h-3" /> {w.label}
                  </button>
                );
              })}
            </div>

            <div className="flex bg-zinc-100 p-1 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setActiveTab("chat")}
                className={`px-3 py-1 rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  activeTab === "chat" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-600" /> Genie Chat
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("explore")}
                className={`px-3 py-1 rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  activeTab === "explore" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
                }`}
              >
                <UtensilsCrossed className="w-3.5 h-3.5" /> Restaurants
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowGroup(true)}
              className="px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-orange-600" /> Group Order
            </button>

            <button
              type="button"
              onClick={() => setShowProfile(true)}
              className="px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" /> Profile &amp; MCP
            </button>

            <button
              type="button"
              onClick={() => {
                setStoredToken(null);
                setToken(null);
                setUser(null);
                setMessages([]);
                setSessionId(null);
              }}
              title="Log out"
              className="p-2 rounded-xl border border-zinc-200 bg-white hover:bg-red-50 hover:text-red-600 text-zinc-500 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 flex flex-col min-h-[75vh]">
          {activeTab === "explore" ? (
            <RestaurantExplorer user={user} onCartChanged={(c) => setCart(c)} />
          ) : (
            <div className="flex-1 bg-white rounded-3xl border border-zinc-200 shadow-xs flex flex-col overflow-hidden">
              {/* Contextual Suggestions + Usuals Bar */}
              {suggestions && (
                <div className="px-5 py-3 bg-gradient-to-r from-orange-50/80 to-amber-50/60 border-b border-zinc-100 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-zinc-800">
                      {suggestions.slot} · {suggestions.greeting}
                    </div>
                    {suggestions.usuals.has_history && suggestions.usuals.usual_dishes[0] && (
                      <button
                        type="button"
                        onClick={() =>
                          sendMessage(
                            `Order my usual ${suggestions.usuals.usual_dishes[0].dish_name}`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-orange-200 text-[11px] font-semibold text-orange-700 hover:bg-orange-50 cursor-pointer"
                      >
                        <History className="w-3 h-3" />
                        Your usual: {suggestions.usuals.usual_dishes[0].dish_name}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {suggestions.suggestions.slice(0, 3).map((s) => (
                      <button
                        key={s.dish_id}
                        type="button"
                        onClick={() =>
                          sendMessage(`I'd like ${s.dish_name} from ${s.restaurant_name}`)
                        }
                        className="px-2.5 py-1 rounded-full bg-white border border-zinc-200 hover:border-orange-300 text-[11px] text-zinc-700 cursor-pointer"
                      >
                        {s.dish_name} · ₹{s.price} · ~{s.eta_minutes}m
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Messages Feed */}
              <div className="flex-1 p-5 overflow-y-auto space-y-4">
                {messages.length === 0 && (
                  <div className="py-10 text-center max-w-md mx-auto space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-orange-100 text-[#fc5c1c] flex items-center justify-center mx-auto">
                      <Sparkles className="w-6 h-6" />
                    </div>
                    <h2 className="text-lg font-bold text-zinc-900">
                      Hi {user.name}, what are you craving?
                    </h2>
                    <p className="text-xs text-zinc-500 leading-relaxed">
                      Ask in English, Hinglish, or click the mic to speak. Genie checks every dish against your{" "}
                      <strong>{user.diet}</strong> diet and{" "}
                      <strong>{user.allergens.length ? user.allergens.join(", ") : "zero"}</strong> allergen rules, previews your cart, and waits for confirmation.
                    </p>
                  </div>
                )}

                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        m.role === "user"
                          ? "bg-[#fc5c1c] text-white rounded-br-xs whitespace-pre-wrap"
                          : "bg-zinc-100 text-zinc-900 rounded-bl-xs"
                      }`}
                    >
                      {m.role === "user" ? (
                        m.content
                      ) : m.content ? (
                        <ChatMarkdown content={m.content} />
                      ) : m.streaming ? (
                        "Thinking & running MCP tools..."
                      ) : (
                        ""
                      )}
                    </div>

                    {m.role === "assistant" && m.tool_trace && m.tool_trace.length > 0 && (
                      <div className="max-w-[85%] w-full">
                        <ToolTracePanel trace={m.tool_trace} />
                      </div>
                    )}

                    {m.role === "assistant" && m.awaiting_confirmation && m.preview && (
                      <div className="mt-2 max-w-[85%] p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-emerald-900">
                          <strong>Preview ready:</strong> ₹{m.preview.total_amount} · ~{m.preview.eta_minutes}m
                          {m.preview.requires_high_value_confirm && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-orange-200 text-orange-900 font-semibold">
                              &gt;₹2,000 Extra Confirm
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => sendMessage("yes")}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Confirm &amp; Order (Yes)
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              {/* Quick Prompt Chips */}
              <div className="px-4 py-2 border-t border-zinc-100 flex gap-1.5 overflow-x-auto bg-zinc-50/50">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => sendMessage(qp)}
                    className="shrink-0 px-2.5 py-1 rounded-full bg-white border border-zinc-200 hover:border-orange-300 text-[11px] text-zinc-700 cursor-pointer"
                  >
                    {qp}
                  </button>
                ))}
              </div>

              {/* Input Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="p-3 border-t border-zinc-200 bg-white flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={toggleMic}
                  title={listening ? "Stop listening" : "Voice ordering (Speech-to-Text)"}
                  className={`p-2.5 rounded-xl border transition cursor-pointer ${
                    listening
                      ? "bg-red-100 border-red-300 text-red-700 animate-pulse"
                      : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-zinc-100"
                  }`}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => setVoiceReplyEnabled((v) => !v)}
                  title={voiceReplyEnabled ? "Mute Genie voice replies" : "Read Genie replies aloud"}
                  className={`p-2.5 rounded-xl border transition cursor-pointer ${
                    voiceReplyEnabled
                      ? "bg-orange-100 border-orange-300 text-orange-700"
                      : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-zinc-100"
                  }`}
                >
                  {voiceReplyEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>

                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask Genie in English or Hinglish (e.g. 'kuch spicy veg 300 ke andar')..."
                  className="flex-1 px-4 py-2.5 text-sm rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />

                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="px-4 py-2.5 rounded-xl bg-[#fc5c1c] hover:bg-[#e0470b] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Right Live Cart & Tracker Sidebar */}
        <aside className="lg:col-span-4">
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
