import { parseMemoLinkTarget, type MemoLinkTarget } from "@edgeever/shared";

/** Recognize the legacy URL agents sometimes invent for a workspace note. */
export function parseAssistantNoteLinkTarget(href: unknown): MemoLinkTarget | null {
  const target = parseMemoLinkTarget(href);
  if (target) return target;
  if (typeof href !== "string") return null;

  try {
    const url = new URL(href);
    if (url.origin !== "https://edgeever.ai" || url.search || url.hash) return null;
    const memoId = /^\/memo\/(memo_[0-9a-f]{32})\/?$/i.exec(url.pathname)?.[1] ?? null;
    return memoId ? { memoId, heading: null } : null;
  } catch {
    return null;
  }
}

export function parseAssistantNoteLinkHref(href: unknown): string | null {
  return parseAssistantNoteLinkTarget(href)?.memoId ?? null;
}
