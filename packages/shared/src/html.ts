import { Base64 } from "js-base64";
import { z } from "zod";

export const HTML_DOCUMENT_SCHEMA_VERSION = 1 as const;
export const HTML_DOCUMENT_DEFAULT_HEIGHT = 720;
export const HTML_DOCUMENT_MIN_HEIGHT = 240;
export const HTML_DOCUMENT_MAX_HEIGHT = 2400;
export const HTML_DOCUMENT_MAX_SOURCE_LENGTH = 1_000_000;
// D1 caps a stored row at 2,000,000 bytes. Keep the encoded envelope and the
// combined stored row columns comfortably below that, including multi-byte text.
const MAX_ENCODED_DOCUMENT_LENGTH = 1_500_000;
export const HTML_DOCUMENT_MAX_ROW_BYTES = 1_900_000;
const MAX_FALLBACK_TEXT_LENGTH = 20_000;
const MARKER = "edgeever-html-v1";
export const HTML_DOCUMENT_MARKER_PREFIX = `<!-- ${MARKER}:`;
const COMMENT = /<!-- edgeever-html-v1:([A-Za-z0-9_-]+) -->/;
const STRIP_COMMENT = /<!-- edgeever-html-v1:[\s\S]*?(?:-->|$)/g;

export const HtmlDocumentSchema = z.object({
  schemaVersion: z.literal(HTML_DOCUMENT_SCHEMA_VERSION).default(HTML_DOCUMENT_SCHEMA_VERSION),
  html: z.string().min(1).max(HTML_DOCUMENT_MAX_SOURCE_LENGTH),
  height: z
    .number()
    .int()
    .min(HTML_DOCUMENT_MIN_HEIGHT)
    .max(HTML_DOCUMENT_MAX_HEIGHT)
    .default(HTML_DOCUMENT_DEFAULT_HEIGHT),
});
export type HtmlDocument = z.infer<typeof HtmlDocumentSchema>;

const encodeHtmlDocument = (document: HtmlDocument) => {
  const encoded = Base64.encodeURI(JSON.stringify(document));
  if (encoded.length > MAX_ENCODED_DOCUMENT_LENGTH) {
    throw new Error("HTML document is too large to store");
  }
  return encoded;
};

export const createHtmlDocument = (
  html: string,
  height = HTML_DOCUMENT_DEFAULT_HEIGHT,
): HtmlDocument => {
  const document = HtmlDocumentSchema.parse({ schemaVersion: HTML_DOCUMENT_SCHEMA_VERSION, html, height });
  encodeHtmlDocument(document);
  return document;
};

export const hasHtmlDocumentMarker = (markdown: string | null | undefined) =>
  Boolean(markdown?.includes(HTML_DOCUMENT_MARKER_PREFIX));

export const stripHtmlDocumentMarker = (markdown: string) =>
  markdown.replace(STRIP_COMMENT, "").trim();

export const parseHtmlDocument = (markdown: string | null | undefined): HtmlDocument | null => {
  const encoded = markdown?.match(COMMENT)?.[1];
  if (!encoded || encoded.length > MAX_ENCODED_DOCUMENT_LENGTH) return null;
  try {
    return HtmlDocumentSchema.parse(JSON.parse(Base64.decode(encoded)));
  } catch {
    return null;
  }
};

const HTML_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "\x27",
};

const decodeHtmlEntity = (entity: string) => {
  const value = entity.toLowerCase();
  if (value in HTML_ENTITIES) return HTML_ENTITIES[value]!;
  const codePoint = value.startsWith("#x")
    ? Number.parseInt(value.slice(2), 16)
    : Number.parseInt(value.slice(1), 10);
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return " ";
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return " ";
  }
};

/** Readable text for excerpts and full-text search; never used as renderable HTML. */
export const htmlDocumentPlainText = (html: string): string => {
  const rawTextBlock = /<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>|<(?:script|style|noscript|template|svg)\b[^>]*>[\s\S]*$/gi;
  const withBreaks = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(rawTextBlock, " ")
    .replace(/<!--[\s\S]*$/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|header|footer|title)>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  return withBreaks
    .replace(/&(#x[0-9a-f]+|#\d+|nbsp|amp|lt|gt|quot|apos);/gi, (_, entity: string) => decodeHtmlEntity(entity))
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
};

const escapeMarkdownText = (text: string) =>
  text.replace(/([\\`*_{}[\]<>#!])/g, "\\$1");

export const htmlFallbackMarkdown = (document: Pick<HtmlDocument, "html">) => {
  const text = htmlDocumentPlainText(document.html);
  const bounded = Array.from(text).slice(0, MAX_FALLBACK_TEXT_LENGTH).join("").trim();
  return escapeMarkdownText(bounded);
};

export const serializeHtmlDocument = (document: HtmlDocument) => {
  const safe = HtmlDocumentSchema.parse(document);
  const encoded = encodeHtmlDocument(safe);
  const fallback = htmlFallbackMarkdown(safe);
  const marker = `<!-- ${MARKER}:${encoded} -->`;
  return fallback ? `${fallback}\n\n${marker}` : marker;
};

export const getHtmlSummary = (markdown: string | null | undefined) => ({
  html: hasHtmlDocumentMarker(markdown),
});

const escapeStarterHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);

export const createHtmlStarter = (heading: string, body: string) => [
  "<!doctype html>",
  "<html>",
  "<head>",
  "  <meta charset=\"utf-8\">",
  "  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
  "  <style>",
  "    body { margin: 0; padding: 32px; font-family: system-ui, sans-serif; color: #0f172a; background: #ffffff; line-height: 1.6; }",
  "    main { max-width: 720px; margin: 0 auto; }",
  "    h1 { margin: 0 0 12px; font-size: 28px; line-height: 1.25; }",
  "    p { margin: 0; color: #475569; }",
  "  </style>",
  "</head>",
  "<body>",
  "  <main>",
  `    <h1>${escapeStarterHtml(heading)}</h1>`,
  `    <p>${escapeStarterHtml(body)}</p>`,
  "  </main>",
  "</body>",
  "</html>",
].join("\n");
