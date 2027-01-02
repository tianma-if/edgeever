import { Node, mergeAttributes } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { createEdgeEverDocumentExtensions, getImageReferrerPolicy, parseImageWidth } from "@edgeever/shared";
import { EdgeEverCodeBlock, codeBlockLowlight } from "@/lib/code-block";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { PdfAttachment } from "@/components/editor/PdfAttachment";
import { FileAttachment } from "@/components/editor/FileAttachment";
import { createVideoEmbedExtension } from "@/components/editor/VideoEmbedNode";
import { createBookmarkCardExtension } from "@/components/editor/BookmarkCardNode";
import { createEmbeddedCanvasExtension } from "@/components/editor/EmbeddedCanvasNode";

const SharedImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => parseImageWidth(element.getAttribute("data-width") ?? element.style.width),
        renderHTML: (attributes) => {
          const width = parseImageWidth(attributes.width);
          return width ? { "data-width": String(width), style: `width: ${width}%` } : {};
        },
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const referrerPolicy = getImageReferrerPolicy(HTMLAttributes.src);
    return [
      "img",
      mergeAttributes(
        this.options.HTMLAttributes,
        HTMLAttributes,
        referrerPolicy ? { referrerpolicy: referrerPolicy } : {},
      ),
    ];
  },
});

const SharedThemeBlock = Node.create({
  name: "edgeeverThemeBlock",
  group: "block",
  content: "block+",
  defining: true,
  isolating: true,
  addAttributes() {
    return {
      kind: {
        default: "intro",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-theme-block-kind") || "intro",
        renderHTML: (attributes: { kind?: string }) => ({ "data-theme-block-kind": attributes.kind || "intro" }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "section[data-theme-block-kind]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["section", mergeAttributes(HTMLAttributes, { "data-edgeever-theme-block": "true" }), 0];
  },
});

// Keep the reader and published notes on the same schema without attaching
// workspace commands, upload handlers or autosave to a read-only document.
export const createReadOnlyExtensions = (codeBlock = EdgeEverCodeBlock) => [
  ...createEdgeEverDocumentExtensions({
    mathematics: createEdgeEverMathematics(),
    codeBlock: false,
    starterKit: { codeBlock: false, link: { openOnClick: true } },
    image: SharedImage.configure({ allowBase64: false, inline: false }),
    pdf: PdfAttachment,
    file: FileAttachment,
    videoEmbed: createVideoEmbedExtension(),
    bookmarkCard: createBookmarkCardExtension(),
    embeddedCanvas: createEmbeddedCanvasExtension(),
    table: { table: { renderWrapper: true } },
  }),
  codeBlock.configure({ lowlight: codeBlockLowlight, defaultLanguage: "plaintext" }),
  SharedThemeBlock,
];
