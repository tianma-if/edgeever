import { mergeAttributes, Node } from "@tiptap/core";
import { decodeString } from "micromark-util-decode-string";
import { openBlockSource } from "./markdown-block-start";

export const BOOKMARK_CARD_NODE_TYPE = "edgeeverBookmarkCard" as const;
export const BOOKMARK_CARD_MARKDOWN_MARKER = "edgeever-bookmark-card" as const;

export type BookmarkCardAttributes = {
  url: string;
  title: string;
  description: string;
  faviconUrl: string;
  imageUrl: string;
};

export type BookmarkLinkPreview = BookmarkCardAttributes & {
  fallback?: boolean;
};

const BOOKMARK_CARD_MARKDOWN_PATTERN = new RegExp(
  `^\\[((?:\\\\.|[^[\\]\\\\])+)\\]\\((https?:\\/\\/[^\\s)]+)\\s+"${BOOKMARK_CARD_MARKDOWN_MARKER}"\\)(?:\\n|$)`,
);

const normalizeString = (value: unknown, limit = 2000) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";

export const parseExternalBookmarkUrl = (
  rawUrl: string,
): { url: string; hostname: string } | null => {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2000 || /[\s\r\n]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) {
      return null;
    }
    const hostname = parsed.hostname.replace(/^www\./i, "") || parsed.hostname;
    if (!hostname) return null;
    return { url: parsed.href, hostname };
  } catch {
    return null;
  }
};

const normalizeOptionalHttpAssetUrl = (value: unknown): string => {
  const raw = normalizeString(value, 2000);
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) {
      return "";
    }
    return parsed.href;
  } catch {
    return "";
  }
};

export const normalizeBookmarkCardAttributes = (
  value: unknown,
): BookmarkCardAttributes | null => {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const parsed = parseExternalBookmarkUrl(normalizeString(input.url, 2000));
  if (!parsed) return null;
  return {
    url: parsed.url,
    title: normalizeString(input.title, 300),
    description: normalizeString(input.description, 600),
    faviconUrl: normalizeOptionalHttpAssetUrl(input.faviconUrl),
    imageUrl: normalizeOptionalHttpAssetUrl(input.imageUrl),
  };
};

const escapeMarkdownLinkLabel = (label: string) =>
  label.replace(/([\\[\]])/g, "\\$1").replace(/[\r\n]+/g, " ");

export const bookmarkCardToMarkdown = (attributes: BookmarkCardAttributes): string => {
  const label = attributes.title || attributes.url;
  return `[${escapeMarkdownLinkLabel(label)}](${attributes.url} "${BOOKMARK_CARD_MARKDOWN_MARKER}")`;
};

export const BookmarkCard = Node.create({
  name: BOOKMARK_CARD_NODE_TYPE,
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      url: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-bookmark-url") || "",
        renderHTML: (attributes) => ({ "data-bookmark-url": String(attributes.url || "") }),
      },
      title: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-bookmark-title") || "",
        renderHTML: (attributes) => attributes.title ? { "data-bookmark-title": String(attributes.title) } : {},
      },
      description: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-bookmark-description") || "",
        renderHTML: (attributes) => attributes.description ? { "data-bookmark-description": String(attributes.description) } : {},
      },
      faviconUrl: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-bookmark-favicon") || "",
        renderHTML: (attributes) => attributes.faviconUrl ? { "data-bookmark-favicon": String(attributes.faviconUrl) } : {},
      },
      imageUrl: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-bookmark-image") || "",
        renderHTML: (attributes) => attributes.imageUrl ? { "data-bookmark-image": String(attributes.imageUrl) } : {},
      },
    };
  },

  parseHTML() {
    return [{
      tag: 'figure[data-type="edgeever-bookmark-card"]',
      getAttrs: (element) => {
        if (!(element instanceof HTMLElement)) return false;
        const normalized = normalizeBookmarkCardAttributes({
          url: element.getAttribute("data-bookmark-url") ?? "",
          title: element.getAttribute("data-bookmark-title") ?? "",
          description: element.getAttribute("data-bookmark-description") ?? "",
          faviconUrl: element.getAttribute("data-bookmark-favicon") ?? "",
          imageUrl: element.getAttribute("data-bookmark-image") ?? "",
        });
        return normalized ? normalized : false;
      },
    }];
  },

  renderHTML({ HTMLAttributes }) {
    const normalized = normalizeBookmarkCardAttributes({
      url: HTMLAttributes["data-bookmark-url"],
      title: HTMLAttributes["data-bookmark-title"],
      description: HTMLAttributes["data-bookmark-description"],
      faviconUrl: HTMLAttributes["data-bookmark-favicon"],
      imageUrl: HTMLAttributes["data-bookmark-image"],
    });
    const href = normalized?.url ?? "";
    const parsed = href ? parseExternalBookmarkUrl(href) : null;
    const title = normalized?.title || parsed?.hostname || href || "Bookmark";
    const metaNodes: Array<readonly [string, Record<string, string>, ...(string | readonly unknown[])[]]> = [];

    if (normalized?.description) {
      metaNodes.push(["p", { class: "edgeever-bookmark-card-description" }, normalized.description]);
    }
    if (parsed?.hostname) {
      metaNodes.push([
        "span",
        { class: "edgeever-bookmark-card-domain" },
        ...(normalized?.faviconUrl
          ? [["img", { src: normalized.faviconUrl, alt: "", referrerpolicy: "no-referrer", class: "edgeever-bookmark-card-favicon" }] as const]
          : []),
        parsed.hostname,
      ]);
    }

    return [
      "figure",
      mergeAttributes(HTMLAttributes, {
        "data-type": "edgeever-bookmark-card",
        class: "edgeever-bookmark-card",
        contenteditable: "false",
      }),
      [
        "a",
        {
          href: href || "#",
          target: "_blank",
          rel: "noopener noreferrer",
          class: "edgeever-bookmark-card-link",
        },
        [
          "div",
          { class: "edgeever-bookmark-card-body" },
          ["strong", { class: "edgeever-bookmark-card-title" }, title],
          ...metaNodes,
        ],
        ...(normalized?.imageUrl
          ? [["img", { src: normalized.imageUrl, alt: title, referrerpolicy: "no-referrer", class: "edgeever-bookmark-card-cover" }] as const]
          : []),
      ],
    ];
  },

  parseMarkdown: (token) => ({
    type: BOOKMARK_CARD_NODE_TYPE,
    attrs: token.attrs,
  }),

  renderMarkdown: (node) => {
    const attributes = normalizeBookmarkCardAttributes(node.attrs);
    return attributes ? bookmarkCardToMarkdown(attributes) : "";
  },

  markdownTokenizer: {
    name: BOOKMARK_CARD_NODE_TYPE,
    level: "block",
    start(source: string) {
      return openBlockSource(source).indexOf(`"${BOOKMARK_CARD_MARKDOWN_MARKER}"`);
    },
    tokenize(source: string) {
      const match = BOOKMARK_CARD_MARKDOWN_PATTERN.exec(source);
      if (!match) return undefined;
      const label = decodeString(match[1]!);
      const url = match[2]!;
      const parsed = parseExternalBookmarkUrl(url);
      if (!parsed) return undefined;
      const attrs = normalizeBookmarkCardAttributes({
        url: parsed.url,
        title: label === url || label === parsed.url ? "" : label,
      });
      if (!attrs) return undefined;
      return {
        type: BOOKMARK_CARD_NODE_TYPE,
        raw: match[0],
        attrs,
      };
    },
  },
});
