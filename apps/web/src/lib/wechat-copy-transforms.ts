import { common, createLowlight } from "lowlight";

const CHECKED_TASK_COLOR = "#737373";

const publishLowlight = createLowlight(common);
for (const [language, aliases] of [
  ["bash", ["sh", "zsh"]],
  ["yaml", ["yml"]],
] as const) {
  const missing = aliases.filter((alias) => !publishLowlight.registered(alias));
  if (missing.length > 0) publishLowlight.registerAlias({ [language]: missing });
}

const HLJS_COLORS: Record<string, string> = {
  "hljs-doctag": "#d73a49",
  "hljs-keyword": "#d73a49",
  "hljs-template-tag": "#d73a49",
  "hljs-template-variable": "#d73a49",
  "hljs-type": "#d73a49",
  "hljs-title": "#6f42c1",
  "hljs-attr": "#005cc5",
  "hljs-attribute": "#005cc5",
  "hljs-literal": "#005cc5",
  "hljs-meta": "#005cc5",
  "hljs-number": "#005cc5",
  "hljs-operator": "#005cc5",
  "hljs-variable": "#005cc5",
  "hljs-selector-attr": "#005cc5",
  "hljs-selector-class": "#005cc5",
  "hljs-selector-id": "#005cc5",
  "hljs-regexp": "#032f62",
  "hljs-string": "#032f62",
  "hljs-built_in": "#e36209",
  "hljs-symbol": "#e36209",
  "hljs-comment": "#6a737d",
  "hljs-code": "#6a737d",
  "hljs-formula": "#6a737d",
  "hljs-name": "#22863a",
  "hljs-quote": "#22863a",
  "hljs-selector-tag": "#22863a",
  "hljs-selector-pseudo": "#22863a",
  "hljs-subst": "#24292e",
  "hljs-section": "#005cc5",
  "hljs-bullet": "#735c0f",
  "hljs-emphasis": "#24292e",
  "hljs-strong": "#24292e",
  "hljs-addition": "#22863a",
  "hljs-deletion": "#b31d28",
};

type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: string | string[] };
  children?: HastNode[];
};

export const escapeHtmlAttribute = (value: string) => value
  .replace(/&/g, "&amp;")
  .replace(/"/g, "&quot;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/\r?\n/g, "&#10;");

const isEscaped = (source: string, index: number) => {
  let backslashCount = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor -= 1) {
    backslashCount += 1;
  }
  return backslashCount % 2 === 1;
};

const findClosingDelimiter = (source: string, delimiter: "$" | "$$", from: number) => {
  for (let index = from; index <= source.length - delimiter.length; index += 1) {
    if (source.startsWith(delimiter, index) && !isEscaped(source, index)) return index;
  }
  return -1;
};

const inlineMathHtml = (latex: string) =>
  `<span data-type="inline-math" data-latex="${escapeHtmlAttribute(latex)}"></span>`;

const blockMathHtml = (latex: string) =>
  `\n\n<div data-type="block-math" data-latex="${escapeHtmlAttribute(latex)}"></div>\n\n`;

const isPureCurrency = (latex: string) => /^\d+(?:[.,]\d+)?$/u.test(latex);

/** Inline `$...$` only. A later `$` in another table cell must not close an unclosed price. */
const embedInlineMath = (source: string) => {
  let output = "";
  let index = 0;
  while (index < source.length) {
    if (source[index] === "`") {
      let ticks = 0;
      while (source[index + ticks] === "`") ticks += 1;
      const token = "`".repeat(ticks);
      const close = source.indexOf(token, index + ticks);
      if (close < 0) return output + source.slice(index);
      const end = close + ticks;
      output += source.slice(index, end);
      index = end;
      continue;
    }
    if (source[index] === "$" && !source.startsWith("$$", index) && !isEscaped(source, index)) {
      const close = findClosingDelimiter(source, "$", index + 1);
      if (close > index && source[close + 1] !== "$") {
        const latex = source.slice(index + 1, close).trim();
        if (latex && !latex.includes("\n") && !isPureCurrency(latex)) {
          output += inlineMathHtml(latex);
          index = close + 1;
          continue;
        }
        if (latex && isPureCurrency(latex)) {
          output += source.slice(index, close + 1);
          index = close + 1;
          continue;
        }
      }
    }
    output += source[index];
    index += 1;
  }
  return output;
};

/** Turn `$...$` / `$$...$$` into math nodes before Markdown parsing. Fences and inline code stay literal. */
export const embedMarkdownMath = (markdown: string) => {
  let output = "";
  let index = 0;
  while (index < markdown.length) {
    const atLineStart = index === 0 || markdown[index - 1] === "\n";
    if (atLineStart) {
      const lineBreak = markdown.indexOf("\n", index);
      const lineEnd = lineBreak < 0 ? markdown.length : lineBreak;
      const line = markdown.slice(index, lineEnd);
      // Scan each cell on its own so `$10+/月` in one cell cannot close on `$5+/月` in the next.
      if (/^\s*\|.*\|\s*$/u.test(line) && !line.includes("$$")) {
        output += line.split("|").map((cell) => embedInlineMath(cell)).join("|");
        if (lineBreak >= 0) output += "\n";
        index = lineBreak < 0 ? markdown.length : lineBreak + 1;
        continue;
      }
    }
    if (atLineStart && (markdown.startsWith("```", index) || markdown.startsWith("~~~", index))) {
      const fenceChar = markdown[index];
      let fenceLength = 0;
      while (markdown[index + fenceLength] === fenceChar) fenceLength += 1;
      const fence = markdown.slice(index, index + fenceLength);
      let cursor = markdown.indexOf("\n", index);
      cursor = cursor < 0 ? markdown.length : cursor + 1;
      let close = -1;
      while (cursor <= markdown.length) {
        const next = markdown.indexOf("\n", cursor);
        const lineEnd = next < 0 ? markdown.length : next;
        const line = markdown.slice(cursor, lineEnd).trim();
        const fenceOnly = line.length >= fenceLength && [...line].every((char) => char === fenceChar);
        if (fenceOnly && line.startsWith(fence)) {
          close = next < 0 ? markdown.length : next + 1;
          break;
        }
        if (next < 0) break;
        cursor = next + 1;
      }
      const end = close < 0 ? markdown.length : close;
      output += markdown.slice(index, end);
      index = end;
      continue;
    }

    if (markdown[index] === "`") {
      let ticks = 0;
      while (markdown[index + ticks] === "`") ticks += 1;
      const token = "`".repeat(ticks);
      const close = markdown.indexOf(token, index + ticks);
      if (close < 0) {
        output += markdown.slice(index);
        break;
      }
      const end = close + ticks;
      output += markdown.slice(index, end);
      index = end;
      continue;
    }

    if (atLineStart && markdown.startsWith("$$", index) && !isEscaped(markdown, index)) {
      const lineBreak = markdown.indexOf("\n", index);
      const lineEnd = lineBreak < 0 ? markdown.length : lineBreak;
      const line = markdown.slice(index, lineEnd).trim();
      const sameLine = /^\$\$([\s\S]*?)\$\$$/u.exec(line);
      if (sameLine?.[1]?.trim()) {
        output += blockMathHtml(sameLine[1].trim());
        index = lineBreak < 0 ? markdown.length : lineBreak + 1;
        continue;
      }
      if (line === "$$") {
        const close = findClosingDelimiter(markdown, "$$", lineEnd + 1);
        const latex = close >= 0 ? markdown.slice(lineEnd + 1, close).trim() : "";
        const after = close + 2;
        const nextBreak = close >= 0 ? markdown.indexOf("\n", after) : -1;
        const restOfLine = close >= 0
          ? markdown.slice(after, nextBreak < 0 ? markdown.length : nextBreak).trim()
          : "kept";
        if (latex && restOfLine === "") {
          output += blockMathHtml(latex);
          index = nextBreak < 0 ? markdown.length : nextBreak + 1;
          continue;
        }
      }
    }

    if (markdown[index] === "$" && !markdown.startsWith("$$", index) && !isEscaped(markdown, index)) {
      const close = findClosingDelimiter(markdown, "$", index + 1);
      if (close > index && markdown[close + 1] !== "$") {
        const latex = markdown.slice(index + 1, close).trim();
        if (latex && !latex.includes("\n") && !isPureCurrency(latex)) {
          output += inlineMathHtml(latex);
          index = close + 1;
          continue;
        }
        if (latex && isPureCurrency(latex)) {
          output += markdown.slice(index, close + 1);
          index = close + 1;
          continue;
        }
      }
    }

    output += markdown[index];
    index += 1;
  }
  return output;
};

export const collectTextNodes = (root: Node) => {
  const nodes: Text[] = [];
  const visit = (node: Node) => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) nodes.push(child as Text);
      else visit(child);
    });
  };
  visit(root);
  return nodes;
};

export type MathPiece = string | { kind: "inline" | "block"; latex: string };

export const splitMathText = (source: string): MathPiece[] => {
  const parts: MathPiece[] = [];
  let cursor = 0;
  let plainStart = 0;
  const pushPlain = (end: number) => {
    if (end > plainStart) parts.push(source.slice(plainStart, end));
  };
  while (cursor < source.length) {
    if (source[cursor] !== "$" || isEscaped(source, cursor)) {
      cursor += 1;
      continue;
    }
    if (source.startsWith("$$", cursor)) {
      const close = findClosingDelimiter(source, "$$", cursor + 2);
      const latex = close >= 0 ? source.slice(cursor + 2, close).trim() : "";
      if (!latex) {
        cursor += 2;
        continue;
      }
      pushPlain(cursor);
      parts.push({ kind: "block", latex });
      cursor = close + 2;
      plainStart = cursor;
      continue;
    }
    const close = findClosingDelimiter(source, "$", cursor + 1);
    if (close < 0 || source[close + 1] === "$") {
      cursor += 1;
      continue;
    }
    const latex = source.slice(cursor + 1, close).trim();
    if (!latex || latex.includes("\n") || isPureCurrency(latex)) {
      if (latex && isPureCurrency(latex)) {
        cursor = close + 1;
        continue;
      }
      cursor += 1;
      continue;
    }
    pushPlain(cursor);
    parts.push({ kind: "inline", latex });
    cursor = close + 1;
    plainStart = cursor;
  }
  pushPlain(source.length);
  return parts;
};

export const convertTaskLists = (root: HTMLElement, accent: string | null) => {
  const markerColor = accent || "#1a1d21";
  const items = new Set<HTMLElement>();
  root.querySelectorAll<HTMLElement>('li[data-checked], li[data-type="taskItem"]').forEach((item) => items.add(item));
  root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((input) => {
    const item = input.closest("li");
    if (item) items.add(item);
  });

  items.forEach((item) => {
    const input = item.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const flag = item.getAttribute("data-checked");
    const checked = flag === "true" || (flag !== "false" && Boolean(input?.hasAttribute("checked") || input?.checked));
    item.querySelectorAll('input[type="checkbox"]').forEach((box) => box.remove());
    item.querySelectorAll("label").forEach((label) => {
      if (!label.textContent?.trim()) label.remove();
    });
    const marker = document.createElement("span");
    marker.setAttribute("data-ee-task", checked ? "checked" : "open");
    marker.textContent = checked ? "☑ " : "☐ ";
    marker.style.cssText = `color: ${markerColor}; text-decoration: none; font-weight: 400;`;
    const paragraph = item.querySelector("p");
    const target = paragraph ?? item;
    target.insertBefore(marker, target.firstChild);
    if (checked) {
      target.style.color = CHECKED_TASK_COLOR;
      target.style.textDecoration = "line-through";
    }
    item.style.listStyle = "none";
    const list = item.parentElement;
    if (list && (list.tagName === "UL" || list.tagName === "OL")) {
      const kept = list.style.cssText
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part && !/^(list-style|padding-left)\b/i.test(part));
      list.style.cssText = `${kept.join("; ")}; list-style: none; padding-left: 0;`;
    }
  });
};

const classNamesOf = (properties?: { className?: string | string[] }) => {
  const value = properties?.className;
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
};

const tokenStyle = (classNames: string[]) => {
  if (classNames.includes("hljs-variable") && classNames.includes("language_")) return "color: #d73a49;";
  let color = "";
  for (const name of classNames) {
    const next = HLJS_COLORS[name];
    if (next) color = next;
  }
  if (!color) return "";
  let style = `color: ${color};`;
  if (classNames.includes("hljs-section") || classNames.includes("hljs-strong")) style += " font-weight: 700;";
  if (classNames.includes("hljs-emphasis")) style += " font-style: italic;";
  if (classNames.includes("hljs-addition")) style += " background-color: #f0fff4;";
  if (classNames.includes("hljs-deletion")) style += " background-color: #ffeef0;";
  return style;
};

const appendHast = (parent: Node, node: HastNode) => {
  if (node.type === "text") {
    parent.appendChild(document.createTextNode(node.value ?? ""));
    return;
  }
  if (node.type === "root") {
    node.children?.forEach((child) => appendHast(parent, child));
    return;
  }
  if (node.type !== "element") return;
  const element = document.createElement(node.tagName || "span");
  const style = tokenStyle(classNamesOf(node.properties));
  if (style) element.setAttribute("style", style);
  node.children?.forEach((child) => appendHast(element, child));
  parent.appendChild(element);
};

const languageOf = (code: HTMLElement) => {
  const named = code.className.split(/\s+/u).find((item) => item.startsWith("language-"));
  if (!named) return null;
  const raw = named.slice("language-".length).toLowerCase();
  if (!raw || raw === "mermaid" || raw === "plaintext" || raw === "text" || raw === "none") return null;
  if (raw === "sh" || raw === "zsh") return "bash";
  if (raw === "yml") return "yaml";
  return raw;
};

export const highlightCodeForWeChat = (root: HTMLElement) => {
  root.querySelectorAll<HTMLElement>("pre > code").forEach((code) => {
    const language = languageOf(code);
    if (!language || !publishLowlight.registered(language)) return;
    const source = code.textContent ?? "";
    if (!source.trim()) return;
    try {
      const tree = publishLowlight.highlight(language, source) as HastNode;
      code.replaceChildren();
      appendHast(code, tree);
      code.style.color = "#24292e";
    } catch {
      // Leave the source readable when the grammar rejects it.
    }
  });
};

export const neutralizeWeChatTopics = (root: HTMLElement) => {
  for (const node of collectTextNodes(root)) {
    const parent = node.parentElement;
    if (!parent || parent.closest("[data-ee-math], .katex")) continue;
    if (!node.data.includes("#")) continue;
    node.data = node.data.replace(/#(?=[\p{L}\p{N}_])/gu, "#\u200b");
  }
};

export const convertImageGalleriesForWeChat = (root: HTMLElement) => {
  root.querySelectorAll<HTMLElement>("[data-edgeever-image-gallery]").forEach((gallery) => {
    const images = Array.from(gallery.children).filter(
      (child): child is HTMLImageElement => child.tagName === "IMG",
    );
    if (images.length < 2) return;

    // Zhihu imports only the first image from a presentation table. Publish
    // each original separately so neither images nor animation frames disappear.
    const fragment = document.createDocumentFragment();
    images.forEach((image) => {
      const paragraph = document.createElement("p");
      paragraph.style.cssText = "margin: 1em 0; text-align: center;";
      image.style.cssText = "display: inline-block; max-width: 100%; height: auto; margin: 0; border-radius: 6px;";
      paragraph.appendChild(image);
      fragment.appendChild(paragraph);
    });
    gallery.replaceWith(fragment);
  });
};
