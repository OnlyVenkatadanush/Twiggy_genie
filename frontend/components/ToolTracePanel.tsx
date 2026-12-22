"use client";

import React, { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Terminal, XCircle } from "lucide-react";
import type { ToolTraceEntry } from "@/lib/types";

interface Props {
  trace: ToolTraceEntry[];
}

export default function ToolTracePanel({ trace }: Props) {
  const [open, setOpen] = useState(false);
  if (!trace || trace.length === 0) return null;

  return (
    <div className="mt-2 rounded-xl border border-zinc-200/90 bg-zinc-50/90 overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-3 py-1.5 text-zinc-700 hover:bg-zinc-100/80 transition cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Terminal className="w-3.5 h-3.5 text-orange-600" />
          MCP Tool Trace ({trace.length} call{trace.length > 1 ? "s" : ""})
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
          {trace.map((t) => t.tool).join(" → ")}
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </span>
      </button>

      {open && (
        <div className="border-t border-zinc-200/80 divide-y divide-zinc-200/60 bg-white">
          {trace.map((step, i) => (
            <div key={`${step.tool}-${i}`} className="p-2.5 space-y-1">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-mono font-semibold text-zinc-800">
                  {step.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-red-600" />
                  )}
                  {step.tool}
                </div>
                <span className="text-[10px] text-zinc-400">{step.duration_ms.toFixed(1)} ms</span>
              </div>
              <div className="text-zinc-600">{step.result_summary}</div>
              <pre className="p-1.5 rounded bg-zinc-50 border border-zinc-100 text-[10px] text-zinc-600 overflow-x-auto">
                {JSON.stringify(step.arguments)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
