"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  MapPin,
  Minus,
  PackageCheck,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  advanceOrderDemo,
  cancelOrder,
  clearCart,
  placeOrder,
  previewOrder,
  updateCartItem,
} from "@/lib/api";
import { JainBadge, VegIndicator } from "@/components/DietBadges";
import type { Cart, Order, OrderPreview } from "@/lib/types";

const LIFECYCLE = [
  { key: "PLACED", label: "Order Placed", sub: "Sent to restaurant" },
  { key: "ACCEPTED", label: "Kitchen Accepted", sub: "Restaurant confirmed" },
  { key: "PREPARING", label: "Preparing", sub: "Freshly cooking" },
  { key: "OUT_FOR_DELIVERY", label: "Out for Delivery", sub: "Rider on the way" },
  { key: "DELIVERED", label: "Delivered", sub: "Enjoy your meal!" },
];

interface Props {
  cart: Cart | null;
  preview: OrderPreview | null;
  activeOrder: Order | null;
  onCartChanged: (cart: Cart) => void;
  onPreviewCreated: (preview: OrderPreview | null) => void;
  onOrderUpdated: (order: Order) => void;
}

export default function CartSidebar({
  cart,
  preview,
  activeOrder,
  onCartChanged,
  onPreviewCreated,
  onOrderUpdated,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [hvConfirmed, setHvConfirmed] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleQty = async (dishId: string, qty: number) => {
    setBusy(true);
    setErr(null);
    try {
      const updated = await updateCartItem(dishId, qty);
      onCartChanged(updated);
      onPreviewCreated(null);
      setHvConfirmed(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update cart");
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setErr(null);
    try {
      const updated = await clearCart();
      onCartChanged(updated);
      onPreviewCreated(null);
      setHvConfirmed(false);
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setErr(null);
    try {
      const p = await previewOrder();
      onPreviewCreated(p);
      setHvConfirmed(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Preview failed");
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!preview) return;
    if (preview.requires_high_value_confirm && !hvConfirmed) {
      setHvConfirmed(true);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const order = await placeOrder(preview.confirmation_id, preview.requires_high_value_confirm);
      onOrderUpdated(order);
      onPreviewCreated(null);
      setHvConfirmed(false);
      onCartChanged({
        ...(cart as Cart),
        items: [],
        item_count: 0,
        subtotal: 0,
        total_amount: 0,
        eta_minutes: 0,
        exceeds_budget: false,
        requires_high_value_confirm: false,
        warnings: [],
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Order failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErr(null);
    try {
      await cancelOrder(activeOrder.order_id);
      onOrderUpdated({ ...activeOrder, status: "CANCELLED" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Cannot cancel order");
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceDemo = async () => {
    if (!activeOrder) return;
    setBusy(true);
    try {
      const updated = await advanceOrderDemo(activeOrder.order_id);
      onOrderUpdated(updated);
    } finally {
      setBusy(false);
    }
  };

  const budgetRatio =
    cart && cart.budget > 0 ? Math.min(100, Math.round((cart.total_amount / cart.budget) * 100)) : 0;

  const currentStepIdx = activeOrder
    ? LIFECYCLE.findIndex((s) => s.key === activeOrder.status)
    : -1;

  return (
    <div className="space-y-4">
      {/* Live Cart Card */}
      <div className="bg-white rounded-3xl border border-[#e6dfd5] shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-[#f4efe6] flex items-center justify-between bg-[#faf7f2]/60">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-orange-100 text-[#fc5c1c] flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-stone-950">Live Cart</h3>
                {cart && cart.item_count > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-[#fc5c1c] text-white tabular-nums">
                    {cart.item_count}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-stone-500">Guardrail-checked per dish</p>
            </div>
          </div>

          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              disabled={busy}
              className="text-xs font-medium text-stone-400 hover:text-red-600 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          )}
        </div>

        <div className="p-4 space-y-3.5">
          {err && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {err}
            </div>
          )}

          {!cart || cart.items.length === 0 ? (
            <div className="py-8 px-3 text-center space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-[#faf7f2] border border-[#e6dfd5] text-stone-400 flex items-center justify-center mx-auto">
                <ChefHat className="w-5 h-5" />
              </div>
              <div className="text-xs font-semibold text-stone-700">Your cart is empty</div>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                Ask Genie in chat or browse open kitchens to add diet &amp; allergen-safe dishes.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {cart.items.map((item) => (
                  <div
                    key={item.dish_id}
                    className="p-3 rounded-2xl bg-[#faf7f2]/80 border border-[#e6dfd5]/90 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <VegIndicator vegType={item.veg_type} size="xs" />
                        <span className="text-xs font-bold text-stone-900 truncate">
                          {item.dish_name}
                        </span>
                        {item.jain_friendly && <JainBadge />}
                      </div>
                      <div className="text-[11px] text-stone-500 truncate">
                        {item.restaurant_name} · ~{item.eta_minutes}m
                      </div>
                      <div className="text-[11px] text-stone-600 tabular-nums">
                        ₹{item.unit_price} × {item.quantity} ={" "}
                        <span className="font-bold text-stone-900">₹{item.line_total}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 bg-white border border-[#e6dfd5] rounded-xl px-1.5 py-1 shadow-2xs">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                        className="p-0.5 text-stone-600 hover:text-[#fc5c1c] cursor-pointer"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-bold w-5 text-center tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                        className="p-0.5 text-stone-600 hover:text-[#fc5c1c] cursor-pointer"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Budget Meter */}
              <div className="p-3 rounded-2xl bg-[#faf7f2] border border-[#e6dfd5]/80 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-stone-700">Budget Guard</span>
                  <span className="font-mono text-stone-600 tabular-nums">
                    ₹{cart.total_amount} / ₹{cart.budget}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-stone-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      cart.requires_high_value_confirm
                        ? "bg-red-500"
                        : cart.exceeds_budget
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                    }`}
                    style={{ width: `${budgetRatio}%` }}
                  />
                </div>
              </div>

              {/* Totals Breakdown */}
              <div className="space-y-1.5 text-xs pt-1">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span className="tabular-nums font-medium">₹{cart.subtotal}</span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Delivery Fee</span>
                  <span className="tabular-nums font-medium">
                    {cart.delivery_fee > 0 ? `₹${cart.delivery_fee}` : "Free"}
                  </span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-stone-400" /> Est. Delivery
                  </span>
                  <span className="font-semibold text-stone-900 tabular-nums">
                    ~{cart.eta_minutes} mins
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-[#f4efe6] text-sm font-extrabold text-stone-950">
                  <span>Total Payable</span>
                  <span className="tabular-nums">₹{cart.total_amount}</span>
                </div>
              </div>

              {cart.exceeds_budget && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>Exceeds your ₹{cart.budget} default budget preference.</span>
                </div>
              )}

              {cart.requires_high_value_confirm && (
                <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-200 text-[11px] text-orange-900 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#fc5c1c] shrink-0 mt-0.5" />
                  <span>Orders above ₹2,000 require explicit double confirmation.</span>
                </div>
              )}

              {!preview ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePreview}
                  className="w-full py-2.5 rounded-xl bg-[#181512] hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Preview Order &amp; Lock Confirmation ID
                </button>
              ) : (
                <div className="p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-950 inline-flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600" /> Preview Locked
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(preview.confirmation_id);
                        setCopiedId(true);
                        setTimeout(() => setCopiedId(false), 1500);
                      }}
                      title="Copy confirmation ID"
                      className="inline-flex items-center gap-1 font-mono text-[10px] bg-white px-2 py-0.5 rounded-md border border-emerald-200 text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                    >
                      {preview.confirmation_id.slice(0, 14)}
                      {copiedId ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                    </button>
                  </div>

                  <div className="text-[11px] text-emerald-900 flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700" />
                    <span className="leading-snug">{preview.delivery_address}</span>
                  </div>

                  {preview.requires_high_value_confirm && (
                    <div className="text-[11px] font-semibold text-orange-950 bg-orange-100/90 border border-orange-200 px-2.5 py-1.5 rounded-xl">
                      {hvConfirmed
                        ? "High-value acknowledged. Click below to place order."
                        : "Above ₹2,000! Click once to acknowledge, then again to place."}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePlace}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer tabular-nums"
                  >
                    {preview.requires_high_value_confirm && !hvConfirmed
                      ? "Acknowledge >₹2,000 Order"
                      : `Place Order · ₹${preview.total_amount}`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Live Order Tracker Card (G3) */}
      {activeOrder && (
        <div className="bg-white rounded-3xl border border-[#e6dfd5] shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-[#f4efe6] flex items-center justify-between bg-[#faf7f2]/60">
            <div className="flex items-center gap-2.5">
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                  activeOrder.status === "DELIVERED"
                    ? "bg-emerald-100 text-emerald-700"
                    : activeOrder.status === "CANCELLED"
                    ? "bg-red-100 text-red-700"
                    : "bg-orange-100 text-[#fc5c1c]"
                }`}
              >
                {activeOrder.status === "DELIVERED" ? (
                  <PackageCheck className="w-4 h-4" />
                ) : (
                  <Bike className="w-4 h-4" />
                )}
              </span>
              <div>
                <h3 className="font-bold text-xs font-mono text-stone-950">
                  {activeOrder.order_id}
                </h3>
                <p className="text-[11px] text-stone-500 tabular-nums">
                  Live SSE · ₹{activeOrder.total_amount} · ETA ~{activeOrder.eta_minutes}m
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide ${
                activeOrder.status === "CANCELLED"
                  ? "bg-red-100 text-red-700"
                  : activeOrder.status === "DELIVERED"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-orange-100 text-[#d93f04]"
              }`}
            >
              {activeOrder.status.replaceAll("_", " ")}
            </span>
          </div>

          <div className="p-4 space-y-3.5">
            {activeOrder.status !== "CANCELLED" && (
              <div className="space-y-2.5">
                {LIFECYCLE.map((step, idx) => {
                  const done = currentStepIdx >= idx;
                  const isCurrent = currentStepIdx === idx && activeOrder.status !== "DELIVERED";
                  const matchingEvent = activeOrder.events.find((e) => e.status === step.key);
                  return (
                    <div key={step.key} className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center mt-0.5">
                        {done ? (
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 ${
                              isCurrent ? "text-[#fc5c1c]" : "text-emerald-600"
                            }`}
                          />
                        ) : (
                          <div className="w-4 h-4 rounded-full border-2 border-stone-200 bg-white shrink-0" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs ${
                              done ? "font-bold text-stone-900" : "font-medium text-stone-400"
                            }`}
                          >
                            {step.label}
                          </span>
                          {matchingEvent && (
                            <span className="text-[10px] font-mono text-stone-400 tabular-nums">
                              {new Date(matchingEvent.created_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-500 leading-snug">
                          {matchingEvent ? matchingEvent.note : step.sub}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              {activeOrder.status !== "DELIVERED" && activeOrder.status !== "CANCELLED" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleAdvanceDemo}
                  className="flex-1 py-2 px-3 rounded-xl bg-[#faf7f2] hover:bg-[#f4efe6] border border-[#e6dfd5] text-stone-800 text-[11px] font-bold transition cursor-pointer"
                >
                  Simulate Next Step
                </button>
              )}
              {["PLACED", "ACCEPTED", "PREPARING"].includes(activeOrder.status) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelOrder}
                  className="py-2 px-3 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200/70 text-red-700 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" /> Cancel
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
