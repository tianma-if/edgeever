import { getMemoDisplayTitle } from "./memo-title.ts";

/** Markdown body for a public note. A title already used as the first heading is kept once. */
export const publicShareMarkdown = (title: string | null, body: string) => {
  // The stored zh-CN default title means "untitled"; it is not a heading.
  const heading = getMemoDisplayTitle(title, "").replace(/[\r\n]+/g, " ").trim();
  if (!heading) return body;
  const firstLine = body.split(/\r?\n/, 1)[0] ?? "";
  if (firstLine.replace(/^#\s+/, "").trim() === heading) return body;
  return body ? `# ${heading}\n\n${body}` : `# ${heading}\n`;
};

/** Only unwrap a single literal code block. A later edit adding other blocks must
 * invalidate the text link instead of turning prose into configuration data. */
export function publicSharePlainText(markdown: string): string | null {
  const opening = /^(`{3,})(?:text|plaintext|txt|json|yaml|yml|toml)?\r?\n/i.exec(markdown);
  if (!opening) return null;
  const remainder = markdown.slice(opening[0].length);
  for (const match of remainder.matchAll(/^ {0,3}(`{3,})[ \t]*\r?$/gm)) {
    if (match[1].length < opening[1].length) continue;
    if (remainder.slice(match.index + match[0].length).trim()) return null;
    return remainder.slice(0, match.index).replace(/\r?\n$/, "");
  }
  return null;
}
