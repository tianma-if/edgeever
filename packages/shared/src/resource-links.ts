import { toMarkdown } from "mdast-util-to-markdown";

const RESOURCE_PATH_PATTERN = /\/api\/v1\/resources\/([^/]+)\/blob(?:$|[?#])/;
const MARKDOWN_RESOURCE_LINK_PATTERN = /(!?)\[((?:\\.|[^\]\\])*)\]\(([^\s)]+)([^)]*)\)/g;

// Resource nodes serialize without a surrounding paragraph/phrasing context.
// Escape entity-like label text there without changing destinations or titles.
export const resourceNodeToMarkdown = (node: Parameters<typeof toMarkdown>[0]): string => toMarkdown(node, {
  unsafe: [{ character: "&", after: "[#A-Za-z]", inConstruct: "label",
    notInConstruct: ["destinationRaw", "destinationLiteral", "titleQuote", "titleApostrophe"] }],
}).trimEnd();

export const resourceLinkToMarkdown = (label: string, url: string): string => resourceNodeToMarkdown({
  type: "link", url, children: [{ type: "text", value: label }],
});

export const getResourceIdFromUrl = (href: string): string | null => {
  if (href.startsWith("edgeever-resource://")) {
    try {
      const parsed = new URL(href);
      const resourceId = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
      return resourceId || null;
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(href, "http://edgeever.local");
    const match = parsed.pathname.match(RESOURCE_PATH_PATTERN);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
};

export const getAttachmentFilenameFromLabel = (label: string) =>
  label.replace(/^\s*(?:附件[：:]|Attachment:)\s*/i, "").trim();

/** Match API, desktop protocol, and identical staged URLs for the same stored file. */
export const resourceUrlsReferToSameAttachment = (left: string, right: string) => {
  if (!left || !right) return false;
  if (left === right) return true;
  const leftId = getResourceIdFromUrl(left);
  const rightId = getResourceIdFromUrl(right);
  return Boolean(leftId && rightId && leftId === rightId);
};

const addResourceIdsFromValue = (value: unknown, ids: Set<string>, seen: WeakSet<object>) => {
  if (typeof value === "string") {
    const resourceId = getResourceIdFromUrl(value);
    if (resourceId) ids.add(resourceId);
    return;
  }
  if (!value || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) addResourceIdsFromValue(item, ids, seen);
    return;
  }

  const record = value as Record<string, unknown>;
  if (typeof record.resourceId === "string" && record.resourceId.trim()) {
    ids.add(record.resourceId.trim());
  }
  for (const child of Object.values(record)) addResourceIdsFromValue(child, ids, seen);
};

export const collectResourceIdsFromDocument = (document: unknown): Set<string> => {
  const ids = new Set<string>();
  addResourceIdsFromValue(document, ids, new WeakSet());
  return ids;
};

export const collectResourceIdsFromMarkdown = (markdown: string): Set<string> => {
  const ids = new Set<string>();
  for (const match of markdown.matchAll(MARKDOWN_RESOURCE_LINK_PATTERN)) {
    const resourceId = getResourceIdFromUrl(match[3] ?? "");
    if (resourceId) ids.add(resourceId);
  }
  return ids;
};

export const collectMemoResourceIds = (
  contentJson: unknown,
  contentMarkdown: string,
): Set<string> => new Set([
  ...collectResourceIdsFromDocument(contentJson),
  ...collectResourceIdsFromMarkdown(contentMarkdown),
]);

const attachmentLabelPrefix = (label: string) =>
  /^\s*(?:附件[：:]|Attachment:)\s*/i.exec(label)?.[0] ?? "";

const renameAttachmentLabel = (label: string, filename: string) =>
  `${attachmentLabelPrefix(label)}${filename}`;

const escapeMarkdownLabel = (label: string) => label.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");

export const renameResourceLabelsInMarkdown = (
  markdown: string,
  filenames: ReadonlyMap<string, string>,
): string => markdown.replace(
  MARKDOWN_RESOURCE_LINK_PATTERN,
  (match, imageMarker: string, label: string, url: string, suffix: string) => {
    const resourceId = getResourceIdFromUrl(url);
    const filename = resourceId ? filenames.get(resourceId) : undefined;
    if (!filename) return match;
    const nextLabel = imageMarker ? filename : renameAttachmentLabel(label, filename);
    return `${imageMarker}[${escapeMarkdownLabel(nextLabel)}](${url}${suffix})`;
  },
);

type NamedResourceRecord = Record<string, unknown> & {
  attrs?: Record<string, unknown>;
  marks?: Array<Record<string, unknown>>;
  type?: string;
  text?: string;
};

const renameResourceLabelsInValue = (
  value: unknown,
  filenames: ReadonlyMap<string, string>,
  seen: WeakSet<object>,
): unknown => {
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const renamed = renameResourceLabelsInValue(item, filenames, seen);
      changed ||= renamed !== item;
      return renamed;
    });
    return changed ? next : value;
  }
  if (!value || typeof value !== "object" || seen.has(value)) return value;
  seen.add(value);

  const record = value as NamedResourceRecord;
  const attrs = record.attrs && typeof record.attrs === "object" ? record.attrs : null;
  const source = typeof attrs?.src === "string"
    ? attrs.src
    : typeof attrs?.url === "string"
      ? attrs.url
      : typeof attrs?.href === "string"
        ? attrs.href
        : "";
  const href = typeof record.marks?.[0]?.attrs === "object"
    ? (record.marks[0].attrs as Record<string, unknown>).href
    : undefined;
  const linkSource = typeof href === "string" ? href : "";
  const resourceId = getResourceIdFromUrl(source || linkSource)
    ?? (typeof record.resourceId === "string" ? record.resourceId.trim() : "");
  const filename = resourceId ? filenames.get(resourceId) : undefined;

  let changed = false;
  const next: NamedResourceRecord = { ...record };
  if (filename && record.type === "image" && attrs) {
    next.attrs = { ...attrs, alt: filename };
    changed = true;
  } else if (filename && record.type === "edgeeverFileAttachment" && attrs) {
    next.attrs = { ...attrs, label: filename, filename };
    changed = true;
  } else if (filename && record.type === "text" && typeof record.text === "string" && linkSource) {
    next.text = renameAttachmentLabel(record.text, filename);
    changed = next.text !== record.text;
  } else if (filename && attrs && ("label" in attrs || "filename" in attrs)) {
    next.attrs = {
      ...attrs,
      ...(typeof attrs.label === "string" ? { label: renameAttachmentLabel(attrs.label, filename) } : {}),
      ...(typeof attrs.filename === "string" ? { filename } : {}),
    };
    changed = true;
  } else if (filename && "resourceId" in record && "filename" in record) {
    next.filename = filename;
    changed = true;
  }

  for (const [key, child] of Object.entries(record)) {
    if (key === "attrs") continue;
    const renamed = renameResourceLabelsInValue(child, filenames, seen);
    if (renamed !== child) {
      next[key] = renamed;
      changed = true;
    }
  }
  return changed ? next : value;
};

export const renameResourceLabelsInDocument = <T>(
  document: T,
  filenames: ReadonlyMap<string, string>,
): T => renameResourceLabelsInValue(document, filenames, new WeakSet()) as T;
