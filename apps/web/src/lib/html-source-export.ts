import { createHtmlDocument } from "@edgeever/shared";

export const downloadHtmlNoteSource = async (
  source: string,
  { height, title, fallbackTitle }: { height: number; title: string; fallbackTitle: string },
) => {
  if (!source.trim()) {
    throw new Error("Empty HTML source");
  }
  const document = createHtmlDocument(source, height);
  const { downloadHtmlFile } = await import("@/lib/note-html-export");
  return downloadHtmlFile(document.html, title, fallbackTitle);
};
