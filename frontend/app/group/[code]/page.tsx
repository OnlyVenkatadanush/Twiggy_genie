"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Plus, RefreshCw, Users } from "lucide-react";
import { addGroupOrderItem, getGroupOrder } from "@/lib/api";
import type { GroupOrder } from "@/lib/types";

export default function GroupOrderSharePage() {
  const params = useParams<{ code: string }>();
  const shareCode = params?.code || "";

  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [name, setName] = useState("");
  const [dishId, setDishId] = useState("D0001");
  const [qty, setQty] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!shareCode) return;
    try {
      const g = await getGroupOrder(shareCode);
      setGroup(g);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Group order not found");
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareCode]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const updated = await addGroupOrderItem(shareCode, name, dishId, qty);
      setGroup(updated);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Failed to add dish");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#faf8f5] p-6 flex items-center justify-center">
      <div className="w-full max-w-2xl bg-white rounded-3xl border border-zinc-200 shadow-lg p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-orange-100 text-[#fc5c1c] flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-zinc-900">
                {group ? group.title : `Group Order ${shareCode}`}
              </h1>
              <p className="text-xs text-zinc-500">
                {group
                  ? `Host: ${group.host_name} · City: ${group.city} · Status: ${group.status}`
                  : "Loading shared group cart..."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={load}
            className="p-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-600 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {err && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{err}</div>
        )}

        <form onSubmit={handleAdd} className="grid sm:grid-cols-4 gap-2.5 bg-zinc-50 p-4 rounded-2xl border border-zinc-200">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name (e.g. Riya)"
            className="sm:col-span-2 px-3 py-2 text-xs rounded-xl border border-zinc-200 bg-white"
          />
          <input
            required
            value={dishId}
            onChange={(e) => setDishId(e.target.value)}
            placeholder="Dish ID (e.g. D0001)"
            className="px-3 py-2 text-xs rounded-xl border border-zinc-200 bg-white font-mono"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={10}
              value={qty}
              onChange={(e) => setQty(Number(e.target.value) || 1)}
              className="w-16 px-2 py-2 text-xs rounded-xl border border-zinc-200 bg-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="flex-1 px-3 py-2 rounded-xl bg-[#fc5c1c] hover:bg-[#e0470b] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
        </form>

        {group && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-zinc-700">
              <span>Items Added ({group.items.length})</span>
              <span>Total: ₹{group.total_amount}</span>
            </div>
            {group.items.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-400 border border-dashed border-zinc-200 rounded-2xl">
                No items yet — enter your name and a dish ID (e.g. D0001) to join!
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-2xl overflow-hidden">
                {group.items.map((item) => (
                  <div key={item.id} className="p-3 flex items-center justify-between text-xs bg-white">
                    <div>
                      <div className="font-semibold text-zinc-900">
                        {item.dish_name} <span className="text-zinc-400 font-normal">({item.dish_id})</span>
                      </div>
                      <div className="text-zinc-500">
                        Added by <strong>{item.participant_name}</strong> · {item.restaurant_name}
                      </div>
                    </div>
                    <div className="font-semibold text-zinc-900">
                      ×{item.quantity} · ₹{item.line_total}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
