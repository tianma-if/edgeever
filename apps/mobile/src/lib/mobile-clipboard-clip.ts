import type { MobileCreateMemoSeed } from "./mobile-templates";
import type { MobileWebClipDraft } from "./mobile-web-clip";

const RAW_HTTP_URL_PATTERN = /https?:\/\/[^\s<>"'【】「」『』《》。，、；！？\u3400-\u9fff\uf900-\ufaff]+/i;
const TRAILING_ALWAYS_STRIP = new Set(["】", "。", "，", "；", "！", "？", "、", "》", "」", "』", ",", ".", ";", "!", "?", ":"]);
const MATCHED_BRACKETS: Record<string, string> = {
  ")": "(",
  "）": "（",
  "]": "[",
};

export type ClipboardClipClassification =
  | { kind: "empty" }
  | { kind: "url"; url: string; rawText: string }
  | { kind: "text"; seed: MobileCreateMemoSeed };

const countChar = (value: string, target: string) => {
  let count = 0;
  for (const ch of value) {
    if (ch === target) {
      count += 1;
    }
  }
  return count;
};

const stripTrailingSharePunctuation = (candidate: string) => {
  let current = candidate;
  while (current.length > 0) {
    const last = current[current.length - 1];
    if (TRAILING_ALWAYS_STRIP.has(last)) {
      current = current.slice(0, -1);
      continue;
    }
    const opener = MATCHED_BRACKETS[last];
    if (opener && countChar(current, opener) < countChar(current, last)) {
      current = current.slice(0, -1);
      continue;
    }
    break;
  }
  return current;
};

export const extractClipboardWebUrl = (text: string): string | null => {
  const match = text.match(RAW_HTTP_URL_PATTERN);
  if (!match) {
    return null;
  }
  const cleaned = stripTrailingSharePunctuation(match[0]);
  if (!cleaned) {
    return null;
  }
  try {
    const parsed = new URL(cleaned);
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
};

export const classifyClipboardContent = (rawText: string): ClipboardClipClassification => {
  const normalized = rawText.replace(/\r\n?/g, "\n").trim();
  if (!normalized) {
    return { kind: "empty" };
  }
  const url = extractClipboardWebUrl(normalized);
  if (url) {
    return { kind: "url", url, rawText: normalized };
  }
  return {
    kind: "text",
    seed: {
      title: "",
      contentMarkdown: normalized,
      tagsText: "",
    },
  };
};

export const enrichFallbackClipboardDraft = (
  draft: MobileWebClipDraft,
  rawClipboardText: string | undefined,
  sourceUrl: string,
): MobileWebClipDraft => {
  const trimmed = rawClipboardText?.replace(/\r\n?/g, "\n").trim() ?? "";
  if (!trimmed) {
    return draft;
  }
  const remaining = trimmed.replace(sourceUrl, "").trim();
  if (!remaining) {
    return draft;
  }
  // Only append copied share text when the fetcher fell back to a link-only draft.
  if (draft.contentMarkdown.includes("---\n\n")) {
    return draft;
  }
  const quoted = trimmed
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
  return {
    ...draft,
    contentMarkdown: `${draft.contentMarkdown}\n\n${quoted}`,
  };
};

export const resolveForegroundClipboardCandidate = async ({
  enabled,
  getString,
  hasString,
  lastHandledUrl,
}: {
  enabled: boolean;
  getString: () => Promise<string>;
  hasString: () => Promise<boolean>;
  lastHandledUrl: string | null;
}): Promise<string | null> => {
  if (!enabled) {
    return null;
  }
  try {
    const hasText = await hasString();
    if (!hasText) {
      return null;
    }
    const raw = await getString();
    const url = extractClipboardWebUrl(raw);
    if (!url || url === lastHandledUrl) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
};
