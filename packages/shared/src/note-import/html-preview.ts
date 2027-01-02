import { Parser } from "htmlparser2";

const elements = new Set(("html head body style article section main nav header footer aside div p a span " +
  "h1 h2 h3 h4 h5 h6 img figure figcaption pre code blockquote br hr ul ol li dl dt dd table caption " +
  "colgroup col thead tbody tfoot tr th td b i u s q em strong small sub sup mark ins del abbr cite " +
  "kbd samp var time details summary address ruby rt rp bdi bdo wbr").split(" "));
const attributes = new Set("class id lang dir style width height colspan rowspan alt align open start scope".split(" "));
const skip = new Set(["script", "iframe", "object", "template", "svg", "math", "title", "noscript"]);
const voidElements = new Set(["img", "br", "hr", "col", "wbr"]);
const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

/**
 * Only for an empty-sandbox srcdoc. Tokenizing outside a browser DOM avoids fetching
 * subresources during cleanup. Keep inline styles under CSP, but never links, forms,
 * refresh directives or other navigation, even within the sandbox itself.
 */
export function buildHtmlNotePreview(source: string): string {
  const parts = [`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">`];
  let suppressed = 0;
  let css = false;
  new Parser({
    onopentag(name, attrs) {
      if (suppressed || skip.has(name)) {
        suppressed++;
        return;
      }
      if (!elements.has(name)) return;
      css = name === "style";
      parts.push("<", name);
      for (const [key, value] of Object.entries(attrs)) {
        const embedded = name === "img" && key === "src" && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(value);
        if (attributes.has(key) || embedded) parts.push(" ", key, '="', escape(value), '"');
      }
      parts.push(">");
    },
    ontext(text) {
      if (!suppressed) parts.push(css ? text.replaceAll("<", "\\3c ") : escape(text));
    },
    onclosetag(name) {
      if (suppressed) {
        suppressed--;
        return;
      }
      if (name === "style") css = false;
      if (elements.has(name) && !voidElements.has(name)) parts.push("</", name, ">");
    },
  }).end(source);
  return parts.join("");
}
