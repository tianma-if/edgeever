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
