import type { PinyinMatches, MatchRange } from "@/lib/pinyin-search";
import { createContext, useContext } from "react";
import { tableSearchTerms } from "@edgeever/shared";

export const TableSearchPattern = createContext<{ pattern: RegExp | null; matches?: PinyinMatches }>({ pattern: null });

export function tableSearchPattern(query: string) {
  const terms = tableSearchTerms(query).map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return terms.length ? new RegExp(terms.join("|"), "giu") : null;
}

export function TableMatch({ text }: { text: string }) {
  const { pattern, matches } = useContext(TableSearchPattern);
  if (!pattern) return text;
  const ranges: MatchRange[] = [];
  for (const hits of matches?.get(text)?.values() ?? []) ranges.push(...hits);
  for (const match of text.matchAll(pattern)) ranges.push([match.index, match.index + match[0].length]);
  if (!ranges.length) return text;
  ranges.sort(([a], [b]) => a - b);
  const parts = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (end <= cursor) continue;
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(<mark key={end} className="rounded-sm bg-yellow-200 text-slate-950 dark:bg-amber-500/35 dark:text-[#fef3c7]">{text.slice(Math.max(cursor, start), end)}</mark>);
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts;
}
