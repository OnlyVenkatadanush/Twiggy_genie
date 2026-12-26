"use client";

import React, { useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Terminal,
  XCircle,
} from "lucide-react";
import type { DecisionTraceEntry, ToolTraceEntry } from "@/lib/types";

interface Props {
  trace: ToolTraceEntry[];
  decisionTrace?: DecisionTraceEntry[];
}

export default function ToolTracePanel({ trace, decisionTrace }: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"tools" | "decision">("tools");

  if (!trace || trace.length === 0) return null;

  const totalMs = trace.reduce((acc, t) => acc + (t.duration_ms || 0), 0);
  const failedCount = trace.filter((t) => !t.ok).length;

  return (
    <div className="mt-2 rounded-2xl border border-[#e6dfd5] bg-[#faf7f2]/80 overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-stone-700 hover:bg-[#f4efe6]/80 transition cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-white border border-[#e6dfd5] text-[#fc5c1c] shrink-0">
            <Terminal className="w-3 h-3" />
          </span>
          <span className="font-semibold text-stone-800 whitespace-nowrap">
            MCP Trace · {trace.length} tool{trace.length > 1 ? "s" : ""}
          </span>
          {failedCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-semibold">
              {failedCount} blocked
            </span>
          )}
          <span className="hidden sm:inline text-[11px] text-stone-500 font-mono truncate">
            {trace.map((t) => t.tool).join(" → ")}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[11px] text-stone-500 tabular-nums">
          <span>{totalMs.toFixed(1)} ms</span>
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-[#e6dfd5] bg-white">
          {decisionTrace && decisionTrace.length > 0 && (
            <div className="px-3.5 py-2 bg-[#faf7f2]/70 border-b border-[#e6dfd5] flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTab("tools")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  tab === "tools"
                    ? "bg-white text-stone-900 shadow-2xs border border-[#e6dfd5]"
                    : "text-stone-500 hover:text-stone-800"
                }`}
              >
                <Activity className="w-3 h-3 text-[#fc5c1c]" /> Tool Calls ({trace.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("decision")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  tab === "decision"
                    ? "bg-white text-stone-900 shadow-2xs border border-[#e6dfd5]"
                    : "text-stone-500 hover:text-stone-800"
                }`}
              >
                <Cpu className="w-3 h-3 text-emerald-600" /> Agent Pipeline ({decisionTrace.length})
              </button>
            </div>
          )}

          {tab === "tools" ? (
            <div className="divide-y divide-stone-100">
              {trace.map((step, i) => (
                <div key={`${step.tool}-${i}`} className="p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono font-semibold text-stone-900">
                      {step.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      )}
                      <span>{step.tool}</span>
                    </div>
                    <span className="text-[10px] font-mono text-stone-400 tabular-nums">
                      {step.duration_ms.toFixed(1)} ms
                    </span>
                  </div>
                  <div className="text-[12px] text-stone-600 leading-snug">{step.result_summary}</div>
                  {step.arguments && Object.keys(step.arguments).length > 0 && (
                    <pre className="p-2 rounded-lg bg-[#faf7f2] border border-[#e6dfd5]/80 font-mono text-[10.5px] text-stone-700 overflow-x-auto">
                      {JSON.stringify(step.arguments)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="p-3 space-y-2">
              {(decisionTrace || []).map((step, i) => (
                <div
                  key={`${step.stage}-${i}`}
                  className="p-2.5 rounded-xl bg-[#faf7f2] border border-[#e6dfd5]/80 space-y-1"
                >
                  <div className="font-mono text-[10.5px] font-bold text-[#e0470b]">
                    {i + 1}. {step.stage}
                  </div>
                  <pre className="font-mono text-[10.5px] text-stone-700 overflow-x-auto whitespace-pre-wrap break-words">
                    {typeof step.detail === "string"
                      ? step.detail
                      : JSON.stringify(step.detail, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
