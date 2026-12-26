"use client";

import React from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";

/**
 * Safe, zero-dependency markdown renderer tailored for Genie chat replies:
 * supports headings, bold, italic, inline code, links, fenced code blocks,
 * blockquotes, warning callouts, lists, tables, horizontal rules, and ₹ numbers.
 */
function renderTextWithCurrency(text: string, keyPrefix: string): React.ReactNode[] {
  const segments = text.split(/(₹[\d,]+(?:\.\d+)?|\bORD-[A-Z0-9-]+\b)/g);
  return segments.map((seg, i) => {
    if (/^₹[\d,]+/.test(seg)) {
      return (
        <span key={`${keyPrefix}-cur-${i}`} className="font-semibold text-stone-950 tabular-nums">
          {seg}
        </span>
      );
    }
    if (/^ORD-[A-Z0-9-]+$/.test(seg)) {
      return (
        <span
          key={`${keyPrefix}-ord-${i}`}
          className="px-1.5 py-0.5 rounded-md bg-stone-200/75 text-stone-900 font-mono text-[11.5px] font-medium"
        >
          {seg}
        </span>
      );
    }
    return <React.Fragment key={`${keyPrefix}-t-${i}`}>{seg}</React.Fragment>;
  });
}

function renderInline(text: string, keyPrefix = "in"): React.ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-stone-950">
          {renderTextWithCurrency(part.slice(2, -2), `${keyPrefix}-bc-${idx}`)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2 && !part.startsWith("**")) {
      return (
        <em key={`${keyPrefix}-i-${idx}`} className="italic text-stone-600">
          {renderTextWithCurrency(part.slice(1, -1), `${keyPrefix}-ic-${idx}`)}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="px-1.5 py-0.5 rounded-md bg-stone-200/75 border border-stone-300/60 text-stone-900 font-mono text-[11.5px] font-medium break-all"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={`${keyPrefix}-a-${idx}`}
          href={linkMatch[2]}
          target="_blank"
          rel="noreferrer"
          className="text-[#e0470b] underline decoration-orange-300 underline-offset-2 hover:text-[#fc5c1c]"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={`${keyPrefix}-p-${idx}`}>{renderTextWithCurrency(part, `${keyPrefix}-pc-${idx}`)}</React.Fragment>;
  });
}

export default function ChatMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: { ordered: boolean; text: string }[] = [];
  let tableRows: string[][] = [];
  let codeLines: string[] = [];
  let inCodeFence = false;
  let quoteLines: string[] = [];

  const isTableSeparator = (cells: string[]) =>
    cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));

  const parseTableRow = (line: string): string[] =>
    line
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());

  const flushCode = (keyPrefix: string) => {
    if (codeLines.length === 0) return;
    blocks.push(
      <pre
        key={`${keyPrefix}-code`}
        className="my-2 p-3 rounded-xl bg-[#181512] text-stone-100 font-mono text-[11.5px] leading-relaxed overflow-x-auto border border-stone-800"
      >
        <code>{codeLines.join("\n")}</code>
      </pre>
    );
    codeLines = [];
  };

  const flushQuote = (keyPrefix: string) => {
    if (quoteLines.length === 0) return;
    const text = quoteLines.join(" ");
    const isWarn = text.includes("⚠️") || /warning|high-value|blocked|allergen/i.test(text);
    blocks.push(
      <blockquote
        key={`${keyPrefix}-q`}
        className={`my-2 px-3.5 py-2.5 rounded-xl border-l-3 text-[13px] leading-relaxed ${
          isWarn
            ? "bg-amber-50/90 border-amber-500 text-amber-950"
            : "bg-stone-100/90 border-stone-400 text-stone-700"
        }`}
      >
        {renderInline(text, keyPrefix)}
      </blockquote>
    );
    quoteLines = [];
  };

  const flushTable = (keyPrefix: string) => {
    if (tableRows.length === 0) return;
    const hasHeader = tableRows.length >= 2 && isTableSeparator(tableRows[1]);
    const headerCells = hasHeader ? tableRows[0] : null;
    const bodyRows = hasHeader ? tableRows.slice(2) : tableRows;

    blocks.push(
      <div
        key={`${keyPrefix}-table`}
        className="my-2.5 overflow-x-auto rounded-xl border border-[#e6dfd5] bg-white shadow-2xs"
      >
        <table className="w-full text-left text-xs border-collapse">
          {headerCells && (
            <thead className="bg-[#faf7f2] border-b border-[#e6dfd5]">
              <tr>
                {headerCells.map((cell, ci) => (
                  <th key={ci} className="px-3 py-2 font-semibold text-stone-700 whitespace-nowrap">
                    {renderInline(cell, `${keyPrefix}-th-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody className="divide-y divide-stone-100">
            {bodyRows.map((row, ri) => (
              <tr key={ri} className="hover:bg-[#faf7f2]/70 transition-colors">
                {row.map((cell, ci) => (
                  <td key={ci} className="px-3 py-2 text-stone-800">
                    {renderInline(cell, `${keyPrefix}-td-${ri}-${ci}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    tableRows = [];
  };

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const Tag = isOrdered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={`${keyPrefix}-list`}
        className={`my-2 space-y-1.5 pl-5 ${
          isOrdered ? "list-decimal marker:text-stone-500 marker:font-semibold" : "list-disc marker:text-[#fc5c1c]"
        }`}
      >
        {listItems.map((item, i) => (
          <li key={i} className="text-[13.5px] leading-relaxed text-stone-800 pl-0.5">
            {renderInline(item.text, `${keyPrefix}-li-${i}`)}
          </li>
        ))}
      </Tag>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("```")) {
      flushList(`b-${idx}`);
      flushTable(`t-${idx}`);
      flushQuote(`q-${idx}`);
      if (inCodeFence) {
        flushCode(`cf-${idx}`);
        inCodeFence = false;
      } else {
        inCodeFence = true;
      }
      return;
    }

    if (inCodeFence) {
      codeLines.push(rawLine);
      return;
    }

    if (!trimmed) {
      flushList(`b-${idx}`);
      flushTable(`t-${idx}`);
      flushQuote(`q-${idx}`);
      return;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList(`b-${idx}`);
      flushTable(`t-${idx}`);
      flushQuote(`q-${idx}`);
      blocks.push(<hr key={`hr-${idx}`} className="my-2.5 border-[#e6dfd5]" />);
      return;
    }

    if (trimmed.startsWith(">")) {
      flushList(`b-${idx}`);
      flushTable(`t-${idx}`);
      quoteLines.push(trimmed.replace(/^>\s?/, ""));
      return;
    }
    flushQuote(`q-${idx}`);

    if (trimmed.startsWith("|") && trimmed.includes("|", 1)) {
      flushList(`b-${idx}`);
      tableRows.push(parseTableRow(trimmed));
      return;
    }
    flushTable(`t-${idx}`);

    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) flushList(`b-${idx}`);
      listItems.push({ ordered: false, text: bulletMatch[1] });
      return;
    }

    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList(`b-${idx}`);
      listItems.push({ ordered: true, text: orderedMatch[1] });
      return;
    }

    flushList(`b-${idx}`);

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(
        <div
          key={`h-${idx}`}
          className={`font-bold text-stone-950 tracking-tight ${
            level <= 2 ? "text-[15px] mt-2.5 mb-1" : "text-[13.5px] mt-2 mb-0.5"
          }`}
        >
          {renderInline(headingMatch[2], `h-${idx}`)}
        </div>
      );
      return;
    }

    // Highlight explicit warning / safety refusal callouts
    if (trimmed.startsWith("⚠️")) {
      const body = trimmed.replace(/^⚠️\s*/, "");
      blocks.push(
        <div
          key={`warn-${idx}`}
          className="my-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200/90 text-amber-950 text-[13px] leading-relaxed flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>{renderInline(body, `warn-${idx}`)}</div>
        </div>
      );
      return;
    }

    if (trimmed.startsWith("Safety check blocked") || trimmed.startsWith("🛡️")) {
      blocks.push(
        <div
          key={`shield-${idx}`}
          className="my-2 px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/90 text-red-950 text-[13px] leading-relaxed flex items-start gap-2.5"
        >
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div>{renderInline(trimmed.replace(/^🛡️\s*/, ""), `shield-${idx}`)}</div>
        </div>
      );
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="text-[13.5px] leading-[1.6] text-stone-800 my-1.5 first:mt-0 last:mb-0">
        {renderInline(trimmed, `p-${idx}`)}
      </p>
    );
  });

  flushCode("end");
  flushQuote("end");
  flushList("end");
  flushTable("end");

  return <div className="space-y-0.5">{blocks}</div>;
}
