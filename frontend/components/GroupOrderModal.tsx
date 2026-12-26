"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw, ShieldCheck, Users, X } from "lucide-react";
import { createGroupOrder, getGroupOrder, placeGroupOrder, previewGroupOrder } from "@/lib/api";
import { VegIndicator } from "@/components/DietBadges";
import type { GroupOrder, Order, OrderPreview } from "@/lib/types";

interface Props {
  onClose: () => void;
  onOrderPlaced: (order: Order) => void;
}

export default function GroupOrderModal({ onClose, onOrderPlaced }: Props) {
  const [title, setTitle] = useState("Office Lunch Group");
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const shareUrl =
    typeof window !== "undefined" && group
      ? `${window.location.origin}/group/${group.share_code}`
      : "";

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const g = await createGroupOrder(title);
      setGroup(g);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Failed to create group order");
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshGroup = async () => {
    if (!group) return;
    setBusy(true);
    try {
      const latest = await getGroupOrder(group.share_code);
      setGroup(latest);
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!group) return;
    setBusy(true);
    setErr(null);
    try {
      const p = await previewGroupOrder(group.share_code);
      setPreview(p);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Cannot preview group order");
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!group || !preview) return;
    setBusy(true);
    setErr(null);
    try {
      const order = await placeGroupOrder(
        group.share_code,
        preview.confirmation_id,
        preview.requires_high_value_confirm
      );
      onOrderPlaced(order);
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Failed to place group order");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-[#e6dfd5] overflow-hidden animate-fade-up">
        <div className="px-6 py-4 border-b border-[#f4efe6] bg-[#faf7f2]/70 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-orange-100 text-[#fc5c1c] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-extrabold text-sm text-stone-950">Group Order · Shared Link</h2>
              <p className="text-[11px] text-stone-500">Friends add items from a single invite URL</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-stone-200/70 text-stone-500 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {err && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {err}
            </div>
          )}

          {!group ? (
            <form onSubmit={handleCreate} className="space-y-3.5">
              <p className="text-xs text-stone-600 leading-relaxed">
                Generate a live group cart link. Friends pick dishes without needing an account, while your{" "}
                <strong>allergen, closed-restaurant, and confirmation guardrails</strong> protect checkout.
              </p>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Group Session Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#e6dfd5] focus:outline-none focus:ring-2 focus:ring-[#fc5c1c]/30"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#fc5c1c] to-[#e5480d] text-white text-sm font-bold shadow-xs cursor-pointer"
              >
                {busy ? "Creating Link..." : "Create Shareable Group Link"}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-orange-50/80 border border-orange-200 space-y-2">
                <div className="text-xs font-bold text-orange-950">Share this invite link with friends:</div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={shareUrl}
                    className="flex-1 px-3 py-2 text-xs bg-white rounded-xl border border-orange-200 font-mono text-stone-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(shareUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="px-3 py-2 rounded-xl bg-white border border-orange-200 text-xs font-bold text-[#e0470b] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 rounded-xl bg-white border border-orange-200 text-[#e0470b] hover:bg-orange-100"
                    title="Open link"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#faf7f2] border border-[#e6dfd5] space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-stone-800">
                  <span className="tabular-nums">
                    Group Cart ({group.items.length} items) · ₹{group.total_amount}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRefreshGroup}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-600 hover:text-stone-950 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${busy ? "animate-spin" : ""}`} /> Refresh
                  </button>
                </div>

                {group.items.length === 0 ? (
                  <p className="text-[11px] text-stone-500 py-2">
                    Waiting for friends to add dishes from the shared link.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {group.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white border border-[#e6dfd5]/70 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <VegIndicator vegType={it.veg_type} size="xs" />
                          <span className="truncate text-stone-800">
                            <strong className="text-stone-950">{it.participant_name}</strong>: {it.quantity}×{" "}
                            {it.dish_name}
                          </span>
                        </div>
                        <span className="font-bold text-stone-950 tabular-nums shrink-0">
                          ₹{it.line_total}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                {!preview ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePreview}
                    className="flex-1 py-2.5 rounded-xl bg-[#181512] hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    Preview Combined Order
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePlace}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer tabular-nums"
                  >
                    Confirm &amp; Place Group Order (₹{preview.total_amount})
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
