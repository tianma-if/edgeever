import type {
  JSONContent,
  MarkdownParseHelpers,
  MarkdownParseResult,
  MarkdownRendererHelpers,
  MarkdownToken,
} from "@tiptap/core";
import CodeBlock from "@tiptap/extension-code-block";

export const CODE_BLOCK_TITLE_ATTRIBUTE = "title" as const;
export const CODE_BLOCK_TITLE_DATA_ATTRIBUTE = "data-code-title" as const;
export const MAX_CODE_BLOCK_TITLE_LENGTH = 200;

const CODE_BLOCK_TITLE_ENTITIES: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  "#39": "'",
  "#96": "`",
  "#92": "\\",
};

const decodeCodeBlockFenceTitle = (value: string) =>
  value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, entity: string) => {
    const key = entity.toLowerCase();
    if (Object.hasOwn(CODE_BLOCK_TITLE_ENTITIES, key)) {
      return CODE_BLOCK_TITLE_ENTITIES[key]!;
    }
    if (key.startsWith("#x")) {
      const codePoint = Number.parseInt(key.slice(2), 16);
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match;
    }
    if (key.startsWith("#")) {
      const codePoint = Number.parseInt(key.slice(1), 10);
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match;
    }
    return match;
  });

const encodeCodeBlockFenceTitle = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("`", "&#96;")
    .replaceAll("\\", "&#92;");

const truncateCodeBlockTitle = (value: string): string => {
  if (value.length <= MAX_CODE_BLOCK_TITLE_LENGTH) return value;
  let end = MAX_CODE_BLOCK_TITLE_LENGTH;
  const lastCodeUnit = value.charCodeAt(end - 1);
  // Avoid splitting a surrogate pair into an unpaired high surrogate.
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) end -= 1;
  return value.slice(0, end);
};

export const normalizeCodeBlockTitle = (value: unknown): string =>
  typeof value === "string"
    ? truncateCodeBlockTitle(value.replace(/[\r\n\t]+/g, " ").trim())
    : "";

export const getCodeBlockTitle = normalizeCodeBlockTitle;

export type CodeBlockFenceInfo = {
  language: string | null;
  title: string | null;
};

const FENCE_TITLE_PATTERN = /(?:^|\s)title=(?:"([^"]*)"|'([^']*)'|([^\s"'`]+))/i;
const FENCE_OPTION_PATTERN = /^[a-z][\w-]*=/i;

/**
 * Parses the fence info string, keeping `title="..."` as the portable custom
 * code block description and treating the first non-option token as language.
 */
export const parseCodeBlockFenceInfo = (info: unknown): CodeBlockFenceInfo => {
  if (typeof info !== "string") {
    return { language: null, title: null };
  }
  const source = info.trim();
  if (!source) {
    return { language: null, title: null };
  }

  let title: string | null = null;
  let remaining = source;
  const titleMatch = FENCE_TITLE_PATTERN.exec(source);
  if (titleMatch) {
    const rawTitle = titleMatch[1] ?? titleMatch[2] ?? titleMatch[3] ?? "";
    title = normalizeCodeBlockTitle(decodeCodeBlockFenceTitle(rawTitle)) || null;
    remaining = `${source.slice(0, titleMatch.index)} ${source.slice(titleMatch.index + titleMatch[0].length)}`.trim();
  }

  const languageToken = remaining
    .split(/\s+/)
    .find((token) => token && !FENCE_OPTION_PATTERN.test(token));
  const language = languageToken ? decodeCodeBlockFenceTitle(languageToken) : "";
  return {
    language: language || null,
    title,
  };
};

export const formatCodeBlockFenceInfo = (language: unknown, title: unknown): string => {
  let normalizedLanguage = typeof language === "string" ? language.trim() : "";
  let normalizedTitle = normalizeCodeBlockTitle(title);
  // Older contentJson stored the whole fence info string (for example
  // `python title="old.py"`) in the language attribute. Split it so a new
  // description replaces the old one instead of appending a duplicate title.
  if (normalizedLanguage && /\btitle=/i.test(normalizedLanguage)) {
    const legacy = parseCodeBlockFenceInfo(normalizedLanguage);
    normalizedLanguage = legacy.language ?? "";
    normalizedTitle = normalizedTitle || legacy.title || "";
  }
  const tokens: string[] = [];
  if (normalizedLanguage) {
    tokens.push(normalizedLanguage);
  }
  if (normalizedTitle) {
    tokens.push(`title="${encodeCodeBlockFenceTitle(normalizedTitle)}"`);
  }
  return tokens.join(" ");
};

export const edgeEverCodeBlockTitleAttribute = {
  default: null,
  parseHTML: (element: HTMLElement) => {
    const raw = element.getAttribute(CODE_BLOCK_TITLE_DATA_ATTRIBUTE)
      ?? element.querySelector?.("code")?.getAttribute(CODE_BLOCK_TITLE_DATA_ATTRIBUTE)
      ?? null;
    return normalizeCodeBlockTitle(raw) || null;
  },
  renderHTML: (attributes: Record<string, unknown>) => {
    const title = normalizeCodeBlockTitle(attributes[CODE_BLOCK_TITLE_ATTRIBUTE]);
    return title ? { [CODE_BLOCK_TITLE_DATA_ATTRIBUTE]: title } : {};
  },
};

export const parseEdgeEverCodeBlockMarkdown = (
  token: MarkdownToken,
  helpers: MarkdownParseHelpers,
): MarkdownParseResult => {
  if (
    token.raw?.startsWith("```") === false &&
    token.raw?.startsWith("~~~") === false &&
    token.codeBlockStyle !== "indented"
  ) {
    return [];
  }

  const { language, title } = parseCodeBlockFenceInfo(token.lang);
  return helpers.createNode(
    "codeBlock",
    {
      language,
      ...(title ? { [CODE_BLOCK_TITLE_ATTRIBUTE]: title } : {}),
    },
    token.text ? [helpers.createTextNode(token.text)] : [],
  );
};

/** Longer than every backtick run of three or more in the code, so that none of them closes the block. */
const outerFence = (code: string): string => {
  let length = 3;
  for (const [run] of code.matchAll(/`{3,}/g)) length = Math.max(length, run.length + 1);
  return "`".repeat(length);
};

export const renderEdgeEverCodeBlockMarkdown = (
  node: JSONContent,
  helpers: MarkdownRendererHelpers,
): string => {
  const code = node.content ? helpers.renderChildren(node.content) : "";
  const fence = outerFence(code);
  const info = formatCodeBlockFenceInfo(node.attrs?.language, node.attrs?.[CODE_BLOCK_TITLE_ATTRIBUTE]);
  return `${fence}${info}\n${code}\n${fence}`;
};

export const EdgeEverCodeBlockNode = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      [CODE_BLOCK_TITLE_ATTRIBUTE]: edgeEverCodeBlockTitleAttribute,
    };
  },

  parseMarkdown: parseEdgeEverCodeBlockMarkdown,
  renderMarkdown: renderEdgeEverCodeBlockMarkdown,
});
