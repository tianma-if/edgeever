import DOMPurify from "dompurify";
import { marked } from "marked";

const PROTECTED_MARKDOWN_SEGMENT = /(```[\s\S]*?```|~~~[\s\S]*?~~~|\$\$[\s\S]*?\$\$)/g;

const preserveExtraBlankLinesForPreview = (markdown: string) =>
  markdown
    .replace(/\r\n?/g, "\n")
    .split(PROTECTED_MARKDOWN_SEGMENT)
    .map((segment) => {
      if (segment.startsWith("```") || segment.startsWith("~~~") || segment.startsWith("$$")) {
        return segment;
      }
      return segment.replace(/\n{3,}/g, (run) => `\n\n${"&nbsp;\n\n".repeat(run.length - 2)}`);
    })
    .join("");

const getPurifier = () => {
  if (typeof DOMPurify.sanitize === "function") return DOMPurify;
  const createPurifier = DOMPurify as unknown as (win: Window) => typeof DOMPurify;
  if (typeof createPurifier === "function" && typeof globalThis.window !== "undefined") {
    return createPurifier(globalThis.window);
  }
  return DOMPurify;
};

// Render stored content as HTML, never as an active document. In particular,
// templates must not introduce SVG, CSS, frames, or privileged scheme links.
export const safeMarkdownPreview = (markdown: string) => getPurifier().sanitize(
  marked.parse(preserveExtraBlankLinesForPreview(markdown), { async: false, gfm: true }),
  {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select"],
    FORBID_ATTR: ["style", "id", "name", "contenteditable", "autofocus"],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^:]*$)/i,
  },
);
