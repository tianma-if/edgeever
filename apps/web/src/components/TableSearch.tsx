import type { PinyinMatches, MatchRange } from "@/lib/pinyin-search";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export const TableSearchPattern = createContext<{ pattern: RegExp | null; matches?: PinyinMatches }>({ pattern: null });

export function TableMatch({ text }: { text: string }) {
  const { pattern, matches } = useContext(TableSearchPattern);
  if (!pattern) return text;
  const ranges: MatchRange[] = [...(matches?.get(text) ?? [])];
  if (pattern.test(text)) {
    for (const match of text.matchAll(new RegExp(pattern.source, "giu"))) {
      ranges.push([match.index, match.index + match[0].length]);
    }
  }
  if (!ranges.length) return text;
  ranges.sort(([a], [b]) => a - b);
  const parts = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (end <= cursor) continue;
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(<mark key={end} className="rounded-sm bg-yellow-200 text-slate-950 dark:bg-amber-400/70 dark:text-white">{text.slice(Math.max(cursor, start), end)}</mark>);
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts;
}

export function TableSearch({ focusToken, onQuery }: { focusToken: number; onQuery: (query: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const composing = useRef(false);
  const previousToken = useRef(focusToken);
  const label = t("structuredTable.search.label");
  useLayoutEffect(() => {
    if (previousToken.current === focusToken) return;
    previousToken.current = focusToken;
    setOpen(true);
    input.current?.select();
  }, [focusToken]);

  function close() {
    composing.current = false;
    setDraft("");
    onQuery("");
    setOpen(false);
    button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || composing.current || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Element && target !== input.current &&
        target.closest("input,textarea,[contenteditable=true],[role=dialog],[role=menu],[role=listbox]")) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [open, onQuery]);

  return <div className="flex min-w-0 items-center" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget) && !draft.trim() && !composing.current) { setOpen(false); setDraft(""); onQuery(""); }
  }}>
    <Tooltip>
      <TooltipTrigger asChild>
        <Button ref={button} type="button" size="icon" variant="ghost" aria-label={label} aria-expanded={open}
          onClick={() => { setOpen(true); input.current?.select(); }}>
          <Search className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
    {open && <div className="flex h-8 w-48 max-w-[55vw] items-center rounded-md border bg-card focus-within:ring-1 focus-within:ring-ring">
      <input ref={input} autoFocus type="text" role="searchbox" aria-label={label} placeholder={label}
        className="min-w-0 flex-1 bg-transparent px-2 text-sm outline-none" value={draft}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={event => { composing.current = false; onQuery(event.currentTarget.value); }}
        onChange={event => {
          setDraft(event.target.value);
          if (!composing.current) onQuery(event.target.value);
        }} />
      <Button variant="ghost" size="icon" className="size-7" aria-label={t("structuredTable.search.close")} onClick={close}>
        <X className="size-4" />
      </Button>
    </div>}
  </div>;
}
