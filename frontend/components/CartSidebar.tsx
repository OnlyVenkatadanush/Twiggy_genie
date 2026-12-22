"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ShoppingBag,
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
import type { Cart, Order, OrderPreview } from "@/lib/types";

const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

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

  const currentStepIdx = activeOrder ? LIFECYCLE.indexOf(activeOrder.status) : -1;

  return (
    <div className="space-y-4">
      {/* Live Cart Card */}
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-xs p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#fc5c1c]" />
            <h3 className="font-bold text-sm text-zinc-900">Live Cart</h3>
            {cart && cart.item_count > 0 && (
              <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-orange-100 text-orange-700">
                {cart.item_count}
              </span>
            )}
          </div>
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              disabled={busy}
              className="text-xs text-zinc-400 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          )}
        </div>

        {err && (
          <div className="mb-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {err}
          </div>
        )}

        {!cart || cart.items.length === 0 ? (
          <div className="py-6 text-center text-xs text-zinc-400">
            Your cart is empty. Ask Genie or browse restaurants to add safe dishes.
          </div>
        ) : (
          <>
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {cart.items.map((item) => (
                <div
                  key={item.dish_id}
                  className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-100 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 truncate">{item.dish_name}</div>
                    <div className="text-[11px] text-zinc-500 truncate">{item.restaurant_name}</div>
                    <div className="text-[11px] text-zinc-600 mt-0.5">
                      ₹{item.unit_price} × {item.quantity} = <span className="font-semibold">₹{item.line_total}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 bg-white border border-zinc-200 rounded-lg px-1 py-0.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                      className="p-0.5 hover:text-orange-600 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-xs font-semibold w-5 text-center">{item.quantity}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                      className="p-0.5 hover:text-orange-600 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 pt-3 border-t border-zinc-100 space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-600">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Est. Delivery ETA
                </span>
                <span className="font-medium text-zinc-900">~{cart.eta_minutes} mins</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-zinc-900">
                <span>Total</span>
                <span>₹{cart.total_amount}</span>
              </div>

              {cart.exceeds_budget && (
                <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Exceeds your ₹{cart.budget} default budget
                </div>
              )}
              {cart.requires_high_value_confirm && (
                <div className="p-2 rounded-lg bg-orange-50 border border-orange-200 text-[11px] text-orange-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Order &gt; ₹2,000 requires double confirmation
                </div>
              )}
            </div>

            {!preview ? (
              <button
                type="button"
                disabled={busy}
                onClick={handlePreview}
                className="mt-3 w-full py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition cursor-pointer"
              >
                Preview Order &amp; Generate Confirmation ID
              </button>
            ) : (
              <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                <div className="text-[11px] font-semibold text-emerald-900 flex items-center justify-between">
                  <span>Ready to Place</span>
                  <span className="font-mono text-[10px] bg-white px-1.5 py-0.5 rounded border border-emerald-200">
                    {preview.confirmation_id}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-800">
                  Deliver to: {preview.delivery_address}
                </div>
                {preview.requires_high_value_confirm && (
                  <div className="text-[11px] font-semibold text-orange-800 bg-orange-100 px-2 py-1 rounded">
                    {hvConfirmed
                      ? "High-value confirmed. Click again to finalize order."
                      : "Above ₹2,000! Click once to acknowledge, then click again to place."}
                  </div>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePlace}
                  className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer"
                >
                  {preview.requires_high_value_confirm && !hvConfirmed
                    ? "Acknowledge >₹2,000 Order"
                    : `Place Order (₹${preview.total_amount})`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Live Order Tracker Card (G3) */}
      {activeOrder && (
        <div className="bg-white rounded-2xl border border-zinc-200 shadow-xs p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bike className="w-4 h-4 text-emerald-600" />
              <div>
                <h3 className="font-bold text-sm text-zinc-900">Order {activeOrder.order_id}</h3>
                <p className="text-[11px] text-zinc-500">Live SSE Tracking · ₹{activeOrder.total_amount}</p>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                activeOrder.status === "CANCELLED"
                  ? "bg-red-100 text-red-700"
                  : activeOrder.status === "DELIVERED"
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-orange-100 text-orange-700"
              }`}
            >
              {activeOrder.status}
            </span>
          </div>

          {activeOrder.status !== "CANCELLED" && (
            <div className="space-y-1.5">
              {LIFECYCLE.map((step, idx) => {
                const done = currentStepIdx >= idx;
                return (
                  <div key={step} className="flex items-center gap-2 text-xs">
                    {done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <div className="w-3.5 h-3.5 rounded-full border border-zinc-300 shrink-0" />
                    )}
                    <span className={done ? "font-medium text-zinc-900" : "text-zinc-400"}>
                      {step.replaceAll("_", " ")}
                    </span>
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
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-[11px] font-semibold cursor-pointer"
              >
                Simulate Next Step
              </button>
            )}
            {["PLACED", "ACCEPTED", "PREPARING"].includes(activeOrder.status) && (
              <button
                type="button"
                disabled={busy}
                onClick={handleCancelOrder}
                className="py-1.5 px-2.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <XCircle className="w-3 h-3" /> Cancel
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
