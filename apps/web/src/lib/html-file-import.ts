import { createHtmlDocument, htmlFallbackMarkdown, markdownToDoc, serializeHtmlDocument } from "@edgeever/shared";

const HTML_FILE_EXTENSION_PATTERN = /\.html?$/i;
const MAX_MEMO_TITLE_LENGTH = 160;

export const isHtmlFile = (file: Pick<File, "name">) =>
  HTML_FILE_EXTENSION_PATTERN.test(file.name.trim());

export const getHtmlFileTitle = (fileName: string) => {
  const title = fileName.trim().replace(HTML_FILE_EXTENSION_PATTERN, "").trim();
  return title.slice(0, MAX_MEMO_TITLE_LENGTH);
};

export const readHtmlFile = async (file: Pick<File, "name" | "text">) => {
  const html = (await file.text()).replace(/^\uFEFF/, "");
  if (!html.trim()) {
    throw new Error("Empty HTML file");
  }
  const document = createHtmlDocument(html);
  const contentMarkdown = serializeHtmlDocument(document);
  const contentJson = markdownToDoc(htmlFallbackMarkdown(document));
  return { title: getHtmlFileTitle(file.name), contentJson, contentMarkdown, tags: [] as string[] };
};
