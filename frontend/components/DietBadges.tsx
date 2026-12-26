"use client";

import React from "react";
import { Flame, Leaf } from "lucide-react";

export function VegIndicator({
  vegType,
  size = "sm",
}: {
  vegType: string;
  size?: "xs" | "sm";
}) {
  const norm = (vegType || "veg").toLowerCase();
  const isVeg = norm === "veg";
  const isEgg = norm === "egg" || norm === "eggetarian";
  const boxCls = size === "xs" ? "w-3.5 h-3.5" : "w-4 h-4";
  const dotCls = size === "xs" ? "w-1.5 h-1.5" : "w-2 h-2";

  const borderColor = isVeg
    ? "border-emerald-600"
    : isEgg
    ? "border-amber-600"
    : "border-red-600";
  const dotColor = isVeg
    ? "bg-emerald-600"
    : isEgg
    ? "bg-amber-500"
    : "bg-red-600";
  const label = isVeg ? "Vegetarian" : isEgg ? "Eggetarian" : "Non-Vegetarian";

  return (
    <span
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center shrink-0 rounded-[4px] border-[1.5px] bg-white ${boxCls} ${borderColor}`}
    >
      <span className={`rounded-full ${dotCls} ${dotColor}`} />
    </span>
  );
}

export function SpiceMeter({ level }: { level: number }) {
  const clamped = Math.max(1, Math.min(5, Math.round(level || 1)));
  return (
    <span
      title={`Spice level ${clamped}/5`}
      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-stone-600 tabular-nums"
    >
      <Flame
        className={`w-3 h-3 ${
          clamped >= 4
            ? "text-red-500 fill-red-500/20"
            : clamped >= 2
            ? "text-orange-500 fill-orange-500/20"
            : "text-amber-500"
        }`}
      />
      <span>{clamped}/5</span>
    </span>
  );
}

export function JainBadge() {
  return (
    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-[10px] font-semibold">
      <Leaf className="w-2.5 h-2.5" />
      Jain
    </span>
  );
}
