import { useEffect, useMemo } from "react";
import type { MemoDetail } from "@edgeever/shared";
import { MEMO_ID_REMAPPED_EVENT } from "@/lib/sync-events";

export type HtmlDraft = {
  base: Pick<MemoDetail, "contentMarkdown" | "title" | "tags">;
  htmlSource: string;
  height: number;
  title: string;
  tagsText: string;
};

// Keep unsaved source in this workspace only, including while search, routing
// or an id remap temporarily unmounts the editor. Never publish a draft here.
export const useHtmlDrafts = (scope: string) => {
  const drafts = useMemo(() => new Map<string, HtmlDraft>(), [scope]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!drafts.size) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const remap = (event: Event) => {
      const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      if (!(mappings instanceof Map)) return;
      for (const [localId, remoteId] of mappings) {
        const draft = drafts.get(localId);
        if (!draft || drafts.has(remoteId)) continue;
        drafts.set(remoteId, draft);
        drafts.delete(localId);
      }
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, remap);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener(MEMO_ID_REMAPPED_EVENT, remap);
    };
  }, [drafts]);
  return drafts;
};
