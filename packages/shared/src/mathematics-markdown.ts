import { Extension, mergeAttributes, Node } from "@tiptap/core";
import { openBlockSource } from "./markdown-block-start";

export const BLOCK_MATH_NODE_TYPE = "blockMath" as const;
export const INLINE_MATH_NODE_TYPE = "inlineMath" as const;

/** Reuse the Markdown lexer's fence handling, including nesting and fence length. */
export const MathCodeFence = Extension.create({
  name: "mathCodeFence",
  priority: 101,
  markdownTokenName: "code",
  parseMarkdown: (token) => {
    if (token.lang !== "math" || !token.text?.trim()) return [];
    return { type: BLOCK_MATH_NODE_TYPE, attrs: { latex: token.text.trim() } };
  },
});

const isEscaped = (source: string, index: number) => {
  let backslashCount = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor -= 1) {
    backslashCount += 1;
  }
  return backslashCount % 2 === 1;
};

const findClosingDelimiter = (source: string, delimiter: "$" | "$$", from: number) => {
  for (let index = from; index <= source.length - delimiter.length; index += 1) {
    if (source.startsWith(delimiter, index) && !isEscaped(source, index)) {
      return index;
    }
  }
  return -1;
};

/** Treat dollar-wrapped numbers as currency by default. */
export const isCurrencyLatex = (latex: string) => /^\d+(?:[.,]\d+)?$/u.test(latex);

// An explicit numeric math node must survive a trip through Markdown even if
// the next reader uses the currency default. Braces are an invisible TeX group.
export const renderInlineMath = (latex: string) =>
  "$" + (isCurrencyLatex(latex) ? "{" + latex + "}" : latex) + "$";

export type InlineMathSpan = {
  index: number;
  raw: string;
  latex: string;
};

// A price can precede another price or a formula. In "$20, $2$" the second
// dollar opens the formula. Keep arithmetic such as "$2 - 3$" intact.
const startsWithPrice = (body: string, next: string | undefined) => {
  const amount = /^\d+(?:[.,]\d+)?/u.exec(body);
  if (!amount) return false;
  const rest = body.slice(amount[0].length);
  if (/^\s*[,;:，。；：、/–—-]\s*$/u.test(rest)) return true;
  if (!/^(?:[\s,.;:，。；：]|\p{Script=Han})[\p{L}\s,.;:，。；：]*$/u.test(rest)) return false;
  // Avoid consuming prose ("$20 and $30") without ruling out short products
  // such as "$2 xy $" at the caret.
  return /(?:\p{L}{3}\s+|\p{Script=Han}\s*)$/u.test(rest)
    || (/\S/u.test(next ?? "") && /\p{L}{2}\s+$/u.test(rest));
};

const readInlineMathAt = (text: string, start: number): InlineMathSpan | null => {
  if (text[start] !== "$" || isEscaped(text, start) || text.startsWith("$$", start)) {
    return null;
  }
  // The second `$` of `$$` belongs to a display delimiter, not an inline formula.
  if (start > 0 && text[start - 1] === "$" && !isEscaped(text, start - 1)) {
    return null;
  }

  const closing = findClosingDelimiter(text, "$", start + 1);
  if (closing < 0 || text[closing + 1] === "$") return null;

  const body = text.slice(start + 1, closing);
  const latex = body.trim();
  if (!latex || body.includes("\n") || startsWithPrice(body, text[closing + 1])) return null;

  return {
    index: start,
    raw: text.slice(start, closing + 1),
    latex,
  };
};

/** Always consume both delimiters, even when a currency pair stays as text. */
export const findInlineMathSpans = (text: string, numericInlineMath = false): InlineMathSpan[] => {
  const spans: InlineMathSpan[] = [];
  let index = 0;

  while (index < text.length) {
    const start = text.indexOf("$", index);
    if (start < 0) break;

    const span = readInlineMathAt(text, start);
    if (!span) {
      index = start + 1;
      continue;
    }

    if (numericInlineMath || !isCurrencyLatex(span.latex)) spans.push(span);
    index = span.index + span.raw.length;
  }

  return spans;
};

/** The inline formula that ends at the caret, if the closing `$` was just typed. */
export const matchInlineMathSuffix = (text: string, numericInlineMath = false): InlineMathSpan | null => {
  const span = findInlineMathSpans(text, numericInlineMath).at(-1);
  if (!span || span.index + span.raw.length !== text.length) return null;
  return span;
};

/** A paragraph whose entire text is one `$$...$$` display formula. */
export const matchBlockMathText = (text: string): { latex: string } | null => {
  const trimmed = text.trim();
  if (!trimmed.startsWith("$$") || trimmed.startsWith("$$$")) return null;

  const closing = findClosingDelimiter(trimmed, "$$", 2);
  if (closing < 0 || trimmed.slice(closing + 2).trim() !== "") return null;

  const latex = trimmed.slice(2, closing).trim();
  if (!latex) return null;
  return { latex };
};

export const createInlineMathMarkdownTokenizer = (numericInlineMath?: () => boolean) => ({
  name: INLINE_MATH_NODE_TYPE,
  level: "inline" as const,
  start: (source: string) => source.indexOf("$"),
  tokenize: (source: string) => {
    const span = readInlineMathAt(source, 0);
    if (!span) return undefined;
    const { raw, latex } = span;
    if (isCurrencyLatex(latex) && !numericInlineMath?.()) {
      return { type: "text", raw, text: raw };
    }

    return {
      type: INLINE_MATH_NODE_TYPE,
      raw,
      latex: latex.startsWith("{") && latex.endsWith("}") && isCurrencyLatex(latex.slice(1, -1))
        ? latex.slice(1, -1) : latex,
    };
  },
});

export const edgeEverBlockMathMarkdownTokenizer = {
  name: BLOCK_MATH_NODE_TYPE,
  level: "block" as const,
  start: (source: string) => openBlockSource(source).indexOf("$$"),
  tokenize: (source: string) => {
    if (!source.startsWith("$$") || source.startsWith("$$$")) {
      return undefined;
    }

    const closingIndex = findClosingDelimiter(source, "$$", 2);
    if (closingIndex < 0) {
      return undefined;
    }

    const latex = source.slice(2, closingIndex).trim();
    if (!latex) {
      return undefined;
    }

    return {
      type: BLOCK_MATH_NODE_TYPE,
      raw: source.slice(0, closingIndex + 2),
      latex,
    };
  },
};

const createMarkdownInlineMath = (numericInlineMath: boolean) => Node.create({
  name: INLINE_MATH_NODE_TYPE,
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-latex"),
        renderHTML: (attributes) => ({ "data-latex": attributes.latex }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="inline-math"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-type": "inline-math" })];
  },

  parseMarkdown: (token) => ({
    type: INLINE_MATH_NODE_TYPE,
    attrs: { latex: token.latex },
  }),

  renderMarkdown: (node) => renderInlineMath(node.attrs?.latex || ""),
  markdownTokenizer: createInlineMathMarkdownTokenizer(() => numericInlineMath),
});

const MarkdownBlockMath = Node.create({
  name: BLOCK_MATH_NODE_TYPE,
  group: "block",
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-latex"),
        renderHTML: (attributes) => ({ "data-latex": attributes.latex }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="block-math"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "block-math" })];
  },

  parseMarkdown: (token) => ({
    type: BLOCK_MATH_NODE_TYPE,
    attrs: { latex: token.latex },
  }),

  renderMarkdown: (node) => ["$$", node.attrs?.latex || "", "$$"].join("\n"),
  markdownTokenizer: edgeEverBlockMathMarkdownTokenizer,
});

/** Math nodes for Markdown parsing/serialization without the browser-only KaTeX renderer. */
export const createEdgeEverMarkdownMathematics = (numericInlineMath = false) => [
  MarkdownBlockMath.configure(),
  createMarkdownInlineMath(numericInlineMath),
];
