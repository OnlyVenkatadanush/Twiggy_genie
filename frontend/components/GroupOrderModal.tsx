"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw, Users, X } from "lucide-react";
import { createGroupOrder, getGroupOrder, placeGroupOrder, previewGroupOrder } from "@/lib/api";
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
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-zinc-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#fc5c1c]" />
            <h2 className="font-bold text-base text-zinc-900">Group Order (Shared Link)</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-zinc-100 text-zinc-500 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {err && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{err}</div>
          )}

          {!group ? (
            <form onSubmit={handleCreate} className="space-y-3">
              <p className="text-xs text-zinc-600">
                Create a shareable link so friends can add their dishes to one combined order (still protected by your allergen &amp; closed-restaurant guardrails).
              </p>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-200"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-[#fc5c1c] hover:bg-[#e0470b] text-white text-sm font-semibold cursor-pointer"
              >
                {busy ? "Creating..." : "Create Shareable Group Link"}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 space-y-2">
                <div className="text-xs font-semibold text-orange-900">Share this link with friends:</div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={shareUrl}
                    className="flex-1 px-2.5 py-1.5 text-xs bg-white rounded-lg border border-orange-200 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(shareUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-orange-200 text-xs font-semibold text-orange-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg bg-white border border-orange-200 text-orange-700"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-zinc-700">
                  <span>Friends&apos; Items ({group.items.length}) · ₹{group.total_amount}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRefreshGroup}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-600 hover:text-zinc-900 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" /> Refresh
                  </button>
                </div>
                {group.items.length === 0 ? (
                  <p className="text-[11px] text-zinc-500">Waiting for friends to add items via the shared link.</p>
                ) : (
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {group.items.map((it) => (
                      <div key={it.id} className="flex justify-between text-[11px] text-zinc-700">
                        <span>{it.participant_name}: {it.quantity}× {it.dish_name}</span>
                        <span className="font-semibold">₹{it.line_total}</span>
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
                    className="flex-1 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold cursor-pointer"
                  >
                    Load Friend Items &amp; Preview Order
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePlace}
                    className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Place Group Order (₹{preview.total_amount})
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
