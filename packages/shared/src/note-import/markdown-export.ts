import type { ImportFormat } from "./types";

// Notion adds a page ID to exported paths. Keep the original path as the
// identity/link target; remove the suffix only from user-visible names.
export const markdownExportName = (format: ImportFormat, name: string, csv = false) => {
  if (format !== "notion") return name;
  const id = csv ? / [a-f0-9]{32}(?=_all$|$)/i : / [a-f0-9]{32}$/i;
  return name.replace(id, "") || name;
};

const stripTolariaInlineMarkdown = (text: string) => {
  const withoutLinks = text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1");
  let result = "";
  for (let index = 0; index < withoutLinks.length; index += 1) {
    const character = withoutLinks[index]!;
    if (character === "\\" && index + 1 < withoutLinks.length && "*_`~".includes(withoutLinks[index + 1]!)) {
      result += withoutLinks[index + 1]!;
      index += 1;
      continue;
    }
    if (character === "*" || character === "`" || character === "~") continue;
    if (character === "_") {
      const previous = withoutLinks[index - 1];
      const next = withoutLinks[index + 1];
      if (previous && next && /[\p{L}\p{N}]/u.test(previous) && /[\p{L}\p{N}]/u.test(next)) result += character;
      continue;
    }
    result += character;
  }
  return result;
};

const tolariaOpeningTitle = (markdown: string) => {
  // Tolaria uses the first H1 of the body as title, falling back to the
  // frontmatter title and then the filename. An indented code block is not H1.
  const line = markdown.split(/\r?\n/).find(item => item.trim().length > 0);
  const heading = line && /^ {0,3}#[ \t]+([^\r\n]+)/.exec(line)?.[1];
  if (!heading) return;
  return stripTolariaInlineMarkdown(heading.replace(/[ \t]+#+[ \t]*$/, "")).trim() || undefined;
};

export const markdownExportTitle = (format: ImportFormat, markdown: string, fallback: string) => {
  if (format === "tolaria") return tolariaOpeningTitle(markdown) ?? fallback;
  if (format !== "notion" && format !== "siyuan") return fallback;
  // Only the opening heading is a document title, not a heading inside a code
  // block or an arbitrary later section. Front matter is handled separately.
  const heading = /^(?:[ \t]*\r?\n)* {0,3}#(?=[ \t])([^\r\n]+)/.exec(markdown)?.[1];
  return heading?.replace(/[ \t]+#+[ \t]*$/, "").trim() || markdownExportName(format, fallback);
};
