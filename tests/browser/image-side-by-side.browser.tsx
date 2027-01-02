import { createRoot } from "react-dom/client";
import { Editor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { EditableImageGallery } from "../../apps/web/src/components/editor/ImageGallery";
import { ResizableImage } from "../../apps/web/src/components/editor/ResizableImage";
import "../../apps/web/src/i18n/index";
import "../../apps/web/src/styles/globals.css";

const svg = (label: string, color: string, width: number, height: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${color}"/><text x="50%" y="50%" text-anchor="middle" fill="white" font-size="96" font-family="sans-serif">${label}</text></svg>`)}`;
const image = (label: string, width: number) => ({
  type: "image",
  attrs: {
    alt: label, width,
    src: { A: svg("A", "#3b5b8c", 1200, 750), B: svg("B", "#9c5a3c", 600, 1100), C: svg("C", "#4f6f52", 800, 800), D: svg("D", "#6b4f7f", 1000, 700) }[label],
  },
});
const text = (value: string) => ({ type: "paragraph", content: [{ type: "text", text: value }] });
const heading = (value: string) => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: value }] });
const list = (...content: object[]) => ({ type: "bulletList", content: [{ type: "listItem", content }] });
const gallery = (...labels: string[]) => ({
  type: "edgeeverImageGallery", attrs: { layout: "2", fit: "width" }, content: labels.map((label) => image(label, 50)),
});
const documents = {
  standalone: [text("top"), image("A", 50), text("middle text"), image("B", 30), text("end")],
  full: [text("top"), image("A", 100), text("middle text"), image("B", 30), text("end")],
  gallery: [text("top"), gallery("A", "B"), text("middle text"), image("C", 30), text("end")],
  odd: [text("top"), gallery("A", "B", "C"), text("middle text"), image("D", 30), text("end")],
  four: [text("top"), gallery("A", "B", "C", "D"), text("end")],
  list: [text("top"), image("C", 30), list(text("step"), image("A", 30), image("B", 30)), text("end")],
  heading: [text("top"), image("A", 50), heading("Title"), image("B", 30), text("end")],
  code: [text("top"), image("A", 50), { type: "codeBlock", content: [{ type: "text", text: "x = 1" }] }, image("B", 30), text("end")],
  last: [text("top"), image("B", 30), text("middle text"), image("A", 50)],
};
const name = new URLSearchParams(location.search).get("doc") as keyof typeof documents | null;
const zoom = new URLSearchParams(location.search).get("zoom");

const editor = new Editor({
  extensions: [StarterKit, ResizableImage.configure({ allowBase64: true }), EditableImageGallery],
  content: { type: "doc", content: documents[name ?? "standalone"] },
});
const column = document.getElementById("column")!;
if (zoom) column.style.setProperty("zoom", zoom);
createRoot(column).render(<EditorContent editor={editor} />);

type Block = { type: string; attrs?: { alt?: string }; content?: Block[]; text?: string };
/** Compact outline such as "top | [A B] | middle text | (list item)". */
const describe = (block: Block): string =>
  block.type === "image" ? block.attrs?.alt ?? ""
    : block.type === "edgeeverImageGallery" ? `[${block.content?.map(describe).join(" ")}]`
      : block.type === "bulletList" ? `(${block.content?.[0]?.content?.map(describe).join(" ")})`
        : block.content?.map((child) => child.text ?? "").join("") ?? "";
const outline = () => (editor.getJSON().content as Block[]).map(describe).join(" | ");
Object.assign(window, { outline, editor });
