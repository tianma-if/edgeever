import { parse, postprocess, preprocess } from "micromark";
import { parseDocument } from "htmlparser2";
import { createDocument } from "@mixmark-io/domino";
import { convertImportHtml } from "./html";
import { splitMarkdownFrontMatter } from "../front-matter";

const mediaTag = /<(?:img|audio|video|source)(?=[\s/>])/i;
const imageTag = /<img(?=[\s/>])/i;
const closingMediaTag = /^<\/(?:audio|video)\s*>$/i;
const markdownEvents = (body: string, inlineHtml = false) => postprocess(parse({
  extensions: inlineHtml ? [{ disable: { null: ["htmlFlow"] } }] : [],
}).document().write(preprocess()(body, undefined, true)));

const isLocalImage = (node: Element) => {
  const src = node.nodeName === "IMG" ? node.getAttribute("src")?.trim() : undefined;
  return Boolean(src && (!/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src) || /^(?:file:|[a-z]:)/i.test(src)));
};

const isStandaloneImageBlock = (node: ReturnType<typeof parseDocument>["children"][number]) => {
  if (node.type !== "tag") return false;
  if (node.name === "img") return true;
  if (node.name !== "a") return false;
  const meaningful = node.children.filter((child) => !(child.type === "text" && !child.data.trim()));
  return meaningful.length === 1 && meaningful[0]!.type === "tag" && meaningful[0]!.name === "img";
};

const convertMedia = (html: string, localImagesOnly: boolean, preserveStandaloneRemoteImage = false) => {
  const document = createDocument(html);
  const root = document.body;
  const media = Array.from(root.querySelectorAll("img[src],audio,video,source[src]"));
  if (!media.length) return;
  if (localImagesOnly && preserveStandaloneRemoteImage && !media.some(isLocalImage)) return;
  for (const node of Array.from(root.querySelectorAll("script,style,iframe,object,embed"))) node.remove();
  for (const node of media) {
    const href = node.getAttribute("src");
    if (href === null) continue;
    if (/^\s*(?:javascript|vbscript|data):/i.test(href)) { node.remove(); continue; }
    // Keep existing escapes and encode characters that delimit Markdown URLs.
    const target = href.replace(/[\s()]/g, char => encodeURIComponent(char).replace("(", "%28").replace(")", "%29"));
    if (node.nodeName === "IMG") node.setAttribute("src", target);
    else {
      const link = document.createElement("a");
      link.setAttribute("href", target);
      link.textContent = href.split("/").at(-1) || "Media";
      node.parentNode?.replaceChild(link, node);
    }
  }
  return convertImportHtml(root.innerHTML);
};

/** Normalize exported HTML media without consuming adjacent Markdown or code. */
export const normalizeExportMedia = (markdown: string, mode: "all" | "local-images" = "all") => {
  const localImagesOnly = mode === "local-images";
  const candidateTag = localImagesOnly ? imageTag : mediaTag;
  const openingTag = new RegExp(`^${candidateTag.source}`, "i");
  const body = splitMarkdownFrontMatter(markdown, { maxSourceLength: Infinity })?.body ?? markdown;
  const offset = markdown.length - body.length;
  const events = markdownEvents(body);
  const blocks: Array<{ start: number; end: number }> = [];
  const replacements: Array<{ start: number; end: number; text: string }> = [];
  // Inline tokens identify real tags outside code. HTML parsing supplies exact
  // element boundaries and raw-text semantics that Markdown flow tokens lack.
  const hasMediaBlock = events.some(([action, token, context]) => action === "enter" && token.type === "htmlFlow" && candidateTag.test(context.sliceSerialize(token)));
  const inlineEvents = hasMediaBlock ? markdownEvents(body, true) : events;
  const tagStarts = new Set(inlineEvents.filter(([action, token]) => action === "enter" && token.type === "htmlText").map(([, token]) => token.start.offset!));
  const literalRanges = inlineEvents.filter(([action, token]) => action === "enter" && ["codeText", "codeFenced", "codeIndented", "characterEscape"].includes(token.type)).map(([, token]) => ({ start: token.start.offset!, end: token.end.offset! }));
  let literalIndex = 0;
  let flow: { start: number; end: number; text: string; masked: string; segments: Array<{ offset: number; source: number }> } | undefined;
  for (const [action, token, context] of events) {
    if (action === "enter" && token.type === "htmlFlow") {
      flow = { start: token.start.offset!, end: token.end.offset!, text: "", masked: "", segments: [] };
      blocks.push({ start: flow.start, end: flow.end });
    } else if (flow && action === "enter" && (token.type === "htmlFlowData" || token.type === "lineEnding")) {
      // Token serialization removes quote/list prefixes. Keep a source map so
      // replacements preserve the original prefixes and adjacent Markdown.
      flow.segments.push({ offset: flow.text.length, source: token.start.offset! });
      const text = context.sliceSerialize(token);
      flow.text += text;
      let masked = text;
      while (literalRanges[literalIndex] && literalRanges[literalIndex]!.end <= token.start.offset!) literalIndex++;
      for (let i = literalIndex; literalRanges[i] && literalRanges[i]!.start < token.end.offset!; i++) {
        const range = literalRanges[i]!;
        const start = Math.max(0, range.start - token.start.offset!);
        const end = Math.min(text.length, range.end - token.start.offset!);
        masked = masked.slice(0, start) + masked.slice(start, end).replace(/[^\r\n]/g, " ") + masked.slice(end);
      }
      // Preserve offsets while hiding code and escaped delimiters from the HTML parser.
      flow.masked += masked;
    } else if (flow && action === "exit" && token.type === "htmlFlow") {
      const { text: html, segments } = flow;
      if (candidateTag.test(html)) {
        let segmentIndex = 0;
        const sourceOffset = (offset: number) => {
          while (segments[segmentIndex + 1] && segments[segmentIndex + 1]!.offset <= offset) segmentIndex++;
          const segment = segments[segmentIndex]!;
          return segment.source + offset - segment.offset;
        };
        for (const node of parseDocument(flow.masked, { withStartIndices: true, withEndIndices: true }).children) {
          if (node.type !== "tag" || node.startIndex === null || node.endIndex === null) continue;
          const start = sourceOffset(node.startIndex);
          const htmlEnd = Math.min(node.endIndex + 1, html.length);
          const end = sourceOffset(htmlEnd);
          if (!tagStarts.has(start)) continue;
          const snippet = html.slice(node.startIndex, htmlEnd);
          const text = convertMedia(snippet, localImagesOnly, isStandaloneImageBlock(node));
          if (text === undefined) continue;
          const lineStart = Math.max(body.lastIndexOf("\n", start - 1), body.lastIndexOf("\r", start - 1)) + 1;
          const indent = body.slice(lineStart, start).replace(/[^>\t ]/g, " ");
          replacements.push({ start, end, text: text.replaceAll("\n", `\n${indent}`) });
        }
      }
      flow = undefined;
    }
  }
  let blockIndex = 0;
  for (const [action, token, context] of inlineEvents) {
    if (action !== "enter" || token.type !== "htmlText") continue;
    const start = token.start.offset!;
    const end = token.end.offset!;
    while (blocks[blockIndex] && blocks[blockIndex]!.end <= start) blockIndex++;
    const block = blocks[blockIndex];
    if (block && start >= block.start) continue;
    const html = context.sliceSerialize(token);
    const lineStart = Math.max(body.lastIndexOf("\n", start - 1), body.lastIndexOf("\r", start - 1)) + 1;
    const nextLf = body.indexOf("\n", end);
    const nextCr = body.indexOf("\r", end);
    const lineEnd = nextLf === -1 ? (nextCr === -1 ? body.length : nextCr) : (nextCr === -1 ? nextLf : Math.min(nextLf, nextCr));
    const standaloneOnLine = /^[ \t]*(?:<a\b[^>]*>[ \t]*)?$/i.test(body.slice(lineStart, start))
      && /^[ \t]*(?:<\/a>[ \t]*)?$/i.test(body.slice(end, lineEnd));
    const text = !localImagesOnly && closingMediaTag.test(html)
      ? ""
      : openingTag.test(html)
        ? convertMedia(html, localImagesOnly, standaloneOnLine)
        : undefined;
    if (text !== undefined) replacements.push({ start, end, text });
  }
  for (const { start, end, text } of replacements.sort((a, b) => b.start - a.start)) {
    markdown = markdown.slice(0, offset + start) + text + markdown.slice(offset + end);
  }
  return markdown;
};
