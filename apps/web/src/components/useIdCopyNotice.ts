import { useCallback, useEffect, useRef, useState } from "react";
import { copyTextToClipboard } from "@/lib/clipboard";

type CopyResult = { status: "copied" | "error" };
export type IdCopyNotice = CopyResult & { id: string; name: string };

// The notebook tree, list and editor share one screen position for copy feedback.
const clearEvent = "edgeever:clear-id-copy";
const clearNotice = () => {
  window.dispatchEvent(new window.Event(clearEvent));
};

export function useIdCopyFeedback<T extends object>() {
  const [notice, setNotice] = useState<(T & CopyResult) | null>(null);
  const request = useRef(0);

  useEffect(() => {
    const reset = () => {
      request.current++;
      setNotice(null);
    };
    window.addEventListener(clearEvent, reset);
    return () => {
      request.current++;
      window.removeEventListener(clearEvent, reset);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), notice.status === "copied" ? 2200 : 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const copy = useCallback(async (text: string | null, details: T) => {
    clearNotice();
    const current = ++request.current;
    const copied = text !== null && await copyTextToClipboard(text).catch(() => false);
    if (current === request.current) {
      setNotice({ ...details, status: copied ? "copied" : "error" });
    }
  }, []);

  return { notice, copy, clearNotice };
}

export function useIdCopyNotice() {
  const { notice, copy } = useIdCopyFeedback<{ id: string; name: string }>();
  const copyId = useCallback((id: string, name: string) => {
    const chars = Array.from(name.trim());
    return copy(id, { id, name: chars.length > 32 ? chars.slice(0, 32).join("") + "…" : name.trim() });
  }, [copy]);
  return { notice, copyId, clearNotice };
}
