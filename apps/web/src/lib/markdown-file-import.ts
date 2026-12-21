import { getMappedNoteProperties, splitMarkdownFrontMatter } from "@edgeever/shared";

const MARKDOWN_FILE_EXTENSION_PATTERN = /\.(?:md|markdown)$/i;
const MAX_MEMO_TITLE_LENGTH = 160;

export const isMarkdownFile = (file: Pick<File, "name">) =>
  MARKDOWN_FILE_EXTENSION_PATTERN.test(file.name.trim());

export const getMarkdownFileTitle = (fileName: string) => {
  const title = fileName.trim().replace(MARKDOWN_FILE_EXTENSION_PATTERN, "").trim();
  return title.slice(0, MAX_MEMO_TITLE_LENGTH);
};

export const parseMarkdownFileContent = (fileName: string, rawContent: string) => {
  const contentMarkdown = rawContent.replace(/^\uFEFF/, "");
  const properties = splitMarkdownFrontMatter(contentMarkdown);
  const mapped = properties?.values ? getMappedNoteProperties(properties.values) : {};
  return { title: getMarkdownFileTitle(fileName), ...mapped, contentMarkdown };
};

export const readMarkdownFile = async (file: Pick<File, "name" | "text">) =>
  parseMarkdownFileContent(file.name, await file.text());
