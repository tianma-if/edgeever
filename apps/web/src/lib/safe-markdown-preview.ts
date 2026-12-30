import DOMPurify from "dompurify";
import { Marked, Renderer } from "marked";
import { CALLOUT_NODE_TYPE, calloutStart, readCallout } from "@edgeever/shared";

// Keep the HTML tokenizer local so other marked consumers retain their own dialect.
const preview = new Marked({
  renderer: {
    // The sanitizer removes input controls. Preserve task state for the
    // publisher, which converts data-checked to a non-interactive marker.
    listitem(item) {
      if (!item.task) return false;
      return Renderer.prototype.listitem.call(this, item).replace(/^<li>/, `<li data-checked="${Boolean(item.checked)}">`);
    },
  },
  extensions: [{
    name: CALLOUT_NODE_TYPE,
    level: "block",
    start: calloutStart,
    tokenizer(source) {
      const block = readCallout(source);
      if (!block) return;
      return { type: CALLOUT_NODE_TYPE, raw: block.raw, variant: block.variant, tokens: this.lexer.blockTokens(block.body) };
    },
    renderer(token) {
      return `<div data-edgeever-callout="${token.variant}">${this.parser.parse(token.tokens ?? [])}</div>\n`;
    },
  }],
});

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
  preview.parse(preserveExtraBlankLinesForPreview(markdown), { async: false, gfm: true }),
  {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select"],
    FORBID_ATTR: ["style", "id", "name"],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^:]*$)/i,
  },
);
