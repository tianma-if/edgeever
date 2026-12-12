import type { TiptapDoc, TiptapNode, TiptapTextNode } from "./content";

const MEMO_LINK_PREFIX = "#memo=";
const HEADING_PARAM_PREFIX = "heading=";

export type MemoLinkTarget = {
  memoId: string;
  heading: string | null;
};

export type DocHeadingAnchor = {
  level: number;
  text: string;
};

const normalizeMemoLinkId = (rawMemoId: string): string | null => {
  if (!rawMemoId) return null;
  try {
    const memoId = decodeURIComponent(rawMemoId);
    if (!memoId) return null;
    return /^[0-9a-f]{32}$/i.test(memoId) ? `memo_${memoId}` : memoId;
  } catch {
    return null;
  }
};

const decodeHeadingParam = (rawHeading: string): string | null => {
  if (!rawHeading) return null;
  try {
    const decoded = decodeURIComponent(rawHeading).trim();
    return decoded || null;
  } catch {
    const trimmed = rawHeading.trim();
    return trimmed || null;
  }
};

export const createMemoLinkHref = (memoId: string, heading?: string | null): string => {
  const base = `${MEMO_LINK_PREFIX}${encodeURIComponent(memoId)}`;
  const normalizedHeading = typeof heading === "string" ? heading.trim() : "";
  return normalizedHeading ? `${base}&${HEADING_PARAM_PREFIX}${encodeURIComponent(normalizedHeading)}` : base;
};

export const parseMemoLinkTarget = (href: unknown): MemoLinkTarget | null => {
  if (typeof href !== "string" || !href) {
    return null;
  }

  const markerIndex = href.lastIndexOf(MEMO_LINK_PREFIX);
  if (markerIndex < 0) {
    return null;
  }

  const rawPayload = href.slice(markerIndex + MEMO_LINK_PREFIX.length);
  if (!rawPayload) {
    return null;
  }

  const ampIndex = rawPayload.indexOf("&");
  if (ampIndex >= 0) {
    const memoId = normalizeMemoLinkId(rawPayload.slice(0, ampIndex));
    if (!memoId) return null;
    let heading: string | null = null;
    for (const part of rawPayload.slice(ampIndex + 1).split("&")) {
      if (part.startsWith(HEADING_PARAM_PREFIX)) {
        heading = decodeHeadingParam(part.slice(HEADING_PARAM_PREFIX.length));
        break;
      }
    }
    return { memoId, heading };
  }

  const hashIndex = rawPayload.indexOf("#");
  if (hashIndex >= 0) {
    const memoId = normalizeMemoLinkId(rawPayload.slice(0, hashIndex));
    if (!memoId) return null;
    return {
      memoId,
      heading: decodeHeadingParam(rawPayload.slice(hashIndex + 1)),
    };
  }

  const memoId = normalizeMemoLinkId(rawPayload);
  return memoId ? { memoId, heading: null } : null;
};

export const parseMemoLinkHref = (href: unknown): string | null => parseMemoLinkTarget(href)?.memoId ?? null;

const extractInlineText = (node: TiptapNode | TiptapTextNode): string => {
  if (node.type === "text") {
    return "text" in node && typeof node.text === "string" ? node.text : "";
  }
  if (node.type === "hardBreak") {
    return " ";
  }
  if (!("content" in node) || !Array.isArray(node.content)) {
    return "";
  }
  return node.content.map(extractInlineText).join("");
};

export const extractDocHeadingAnchors = (doc: TiptapDoc): DocHeadingAnchor[] => {
  const headings: DocHeadingAnchor[] = [];
  const visit = (node: TiptapNode | TiptapTextNode) => {
    if (node.type === "heading") {
      const text = extractInlineText(node).trim();
      if (text) {
        const rawLevel = "attrs" in node ? Number(node.attrs?.level) : 1;
        const level = Number.isFinite(rawLevel) && rawLevel >= 1 && rawLevel <= 6 ? rawLevel : 1;
        headings.push({ level, text });
      }
      return;
    }
    if ("content" in node && Array.isArray(node.content)) {
      node.content.forEach(visit);
    }
  };

  doc.content.forEach(visit);
  return headings;
};

export const collectMemoLinkIds = (doc: TiptapDoc): string[] => {
  const memoIds = new Set<string>();
  const visit = (node: TiptapNode | TiptapTextNode) => {
    if ("attrs" in node) {
      const memoId = parseMemoLinkHref(node.attrs?.href);
      if (memoId) memoIds.add(memoId);
    }
    if ("marks" in node) {
      for (const mark of node.marks ?? []) {
        const memoId = parseMemoLinkHref(mark.attrs?.href);
        if (memoId) memoIds.add(memoId);
      }
    }
    if ("content" in node) node.content?.forEach(visit);
  };

  doc.content.forEach(visit);
  return [...memoIds];
};
