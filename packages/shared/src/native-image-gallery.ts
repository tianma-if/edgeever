import type { Editor, NodeViewRenderer } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, type EditorState } from "@tiptap/pm/state";
import { IMAGE_GALLERY_FITS, IMAGE_GALLERY_LAYOUTS, IMAGE_GALLERY_NODE_TYPE, resolveImageGalleryFit, resolveImageGalleryLayout } from "./image-gallery";
import { mergeUploadedImagesIntoAdjacentGalleries } from "./image-gallery-editing";

/** Adding images while an image/gallery is selected must not replace that content. */
export const getImageInsertionRange = (doc: ProseMirrorNode, selection: { from: number; to: number }) => {
  const from = Math.min(selection.from, doc.content.size);
  const to = Math.min(selection.to, doc.content.size);
  const resolved = doc.resolve(from);
  for (let depth = resolved.depth; depth > 0; depth -= 1) {
    if (resolved.node(depth).type.name === IMAGE_GALLERY_NODE_TYPE) {
      const after = resolved.after(depth);
      return { from: after, to: after };
    }
  }
  const node = doc.nodeAt(from);
  if (to > from && (node?.type.name === "image" || node?.type.name === IMAGE_GALLERY_NODE_TYPE)) {
    const after = from + node.nodeSize;
    return { from: after, to: after };
  }
  return { from, to };
};

export const createImageInsertTransaction = (
  state: EditorState,
  attrs: Record<string, unknown>,
  selection = state.selection as { from: number; to: number },
) => {
  const { from, to } = getImageInsertionRange(state.doc, selection);
  const image = state.schema.nodes.image.create(attrs);
  const tr = state.tr.replaceRangeWith(from, to, image);
  // ProseMirror may keep the first image selected after an insertion. Explicitly
  // advance to the inserted node so a batch of 3+ images cannot reverse order.
  tr.doc.descendants((node, pos) => {
    if (node === image) tr.setSelection(NodeSelection.create(tr.doc, pos));
  });
  return tr;
};

/** Group a completed upload with the adjacent images or gallery, without crossing text. */
export const groupUploadedImages = (editor: Editor, sources: readonly string[]): boolean => {
  if (!editor.isEditable || editor.isDestroyed || sources.length === 0) return false;
  const type = editor.schema.nodes[IMAGE_GALLERY_NODE_TYPE];
  if (!type) return false;
  const wanted = new Set(sources);
  const groups: Array<{ from: number; to: number; images: ProseMirrorNode[] }> = [];
  let current: typeof groups[number] | null = null;
  editor.state.doc.forEach((node, pos) => {
    if (node.type.name === "image" && wanted.has(node.attrs.src)) {
      if (!current) current = { from: pos, to: pos, images: [] };
      current.images.push(node);
      current.to = pos + node.nodeSize;
    } else {
      if (current) groups.push(current);
      current = null;
    }
  });
  if (current) groups.push(current);
  if (!groups.length) return false;
  const tr = editor.state.tr;
  const uploadedNodes: ProseMirrorNode[] = [];
  for (const group of groups.reverse()) {
    if (group.images.length === 1) {
      uploadedNodes.push(group.images[0]!);
    } else {
      const gallery = type.create({ layout: "auto" }, group.images);
      tr.replaceWith(group.from, group.to, gallery);
      uploadedNodes.push(gallery);
    }
  }
  mergeUploadedImagesIntoAdjacentGalleries(tr, uploadedNodes);
  if (!tr.docChanged) return false;
  editor.view.dispatch(tr);
  return true;
};

const IMAGE_GALLERY_COPY = {
  "zh-CN": { label: "图片画廊布局", auto: "自动", single: "单列", columns: (count: string) => `${count} 栏`, width: "适应宽度", height: "适应高度" },
  "en-US": { label: "Image gallery layout", auto: "Auto", single: "Single", columns: (count: string) => `${count} columns`, width: "Fit width", height: "Fit height" },
  ja: { label: "画像ギャラリーのレイアウト", auto: "自動", single: "1列", columns: (count: string) => `${count}列`, width: "幅に合わせる", height: "高さに合わせる" },
  pl: { label: "Układ galerii obrazów", auto: "Auto", single: "1 kolumna", columns: (count: string) => `${count} kolumny`, width: "Dopasuj szerokość", height: "Dopasuj wysokość" },
};

export const imageGalleryCopy = (locale: string) =>
  IMAGE_GALLERY_COPY[locale as keyof typeof IMAGE_GALLERY_COPY] ?? IMAGE_GALLERY_COPY["zh-CN"];

/** A shared touch-sized, in-flow toolbar for Android and iOS WebView editors. */
export const createNativeImageGalleryView = (getLocale: () => string): NodeViewRenderer => (
  ({ editor, node, getPos }) => {
    let current = node;
    const dom = document.createElement("div");
    dom.className = "edgeever-native-image-gallery";
    dom.dataset.edgeeverImageGallery = "true";
    const toolbar = document.createElement("div");
    toolbar.className = "edgeever-native-gallery-toolbar";
    toolbar.contentEditable = "false";
    toolbar.setAttribute("role", "toolbar");
    const contentDOM = document.createElement("div");
    contentDOM.className = "edgeever-native-gallery-content";
    const controls = [
      ...IMAGE_GALLERY_LAYOUTS.map((value) => ({ attribute: "layout" as const, value })),
      ...IMAGE_GALLERY_FITS.map((value) => ({ attribute: "fit" as const, value })),
    ];
    const buttons = controls.map(({ attribute, value }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.addEventListener("pointerdown", (event) => event.stopPropagation());
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const pos = getPos();
        if (!editor.isEditable || typeof pos !== "number") return;
        const target = editor.state.doc.nodeAt(pos);
        if (target?.type.name !== IMAGE_GALLERY_NODE_TYPE) return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...target.attrs, [attribute]: value }));
      });
      toolbar.appendChild(button);
      return { button, attribute, value };
    });
    dom.appendChild(toolbar);
    dom.appendChild(contentDOM);
    const sync = () => {
      const copy = imageGalleryCopy(getLocale());
      const layout = resolveImageGalleryLayout(current.attrs.layout);
      const fit = resolveImageGalleryFit(current.attrs.fit);
      dom.dataset.imageGalleryLayout = layout;
      dom.dataset.imageGalleryFit = fit;
      dom.dataset.imageCount = String(current.childCount);
      toolbar.hidden = !editor.isEditable;
      toolbar.setAttribute("aria-label", copy.label);
      for (const item of buttons) {
        item.button.textContent = item.attribute === "fit"
          ? copy[item.value as "width" | "height"]
          : item.value === "auto" ? copy.auto
          : item.value === "1" ? copy.single
          : copy.columns(item.value);
        item.button.setAttribute("aria-pressed", String(item.value === (item.attribute === "fit" ? fit : layout)));
      }
    };
    sync();
    editor.on("transaction", sync);
    // setEditable emits update without a document transaction.
    editor.on("update", sync);
    return {
      dom,
      contentDOM,
      update: (next) => {
        if (next.type !== current.type) return false;
        current = next;
        sync();
        return true;
      },
      stopEvent: (event) => toolbar.contains(event.target as globalThis.Node),
      ignoreMutation: (mutation) => mutation.type !== "selection" && !contentDOM.contains(mutation.target),
      destroy: () => {
        editor.off("transaction", sync);
        editor.off("update", sync);
      },
    };
  }
);

export const NATIVE_IMAGE_GALLERY_CSS = `
[data-edgeever-image-gallery] { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: stretch; gap: 5px; margin: 12px 0; }
[data-edgeever-image-gallery].edgeever-native-image-gallery { display: block; }
.edgeever-native-gallery-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; line-height: 1.2; }
.edgeever-native-gallery-toolbar[hidden] { display: none; }
.edgeever-native-gallery-toolbar button { min-height: 44px; padding: 8px 12px; border: 1px solid var(--ee-gallery-toolbar-border, rgba(100, 116, 139, 0.28)); border-radius: 8px; background: transparent; color: inherit; font: inherit; font-size: 13px; }
.edgeever-native-gallery-toolbar button[aria-pressed="true"] { color: inherit; border-color: var(--ee-gallery-toolbar-active-border, rgba(100, 116, 139, 0.5)); background: var(--ee-gallery-toolbar-active-bg, rgba(100, 116, 139, 0.16)); font-weight: 600; }
.edgeever-native-gallery-toolbar button:focus-visible { outline: 2px solid var(--ee-gallery-toolbar-active-border, rgba(100, 116, 139, 0.6)); outline-offset: 2px; }
.edgeever-native-gallery-content { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: stretch; gap: 5px; }
[data-edgeever-image-gallery][data-image-gallery-layout="auto"][data-image-count="2"],
[data-edgeever-image-gallery][data-image-gallery-layout="auto"][data-image-count="4"],
[data-edgeever-image-gallery]:not([data-image-gallery-layout])[data-image-count="2"],
[data-edgeever-image-gallery]:not([data-image-gallery-layout])[data-image-count="4"],
[data-edgeever-image-gallery][data-image-gallery-layout="2"],
[data-edgeever-image-gallery][data-image-gallery-layout="auto"][data-image-count="2"] > .edgeever-native-gallery-content,
[data-edgeever-image-gallery][data-image-gallery-layout="auto"][data-image-count="4"] > .edgeever-native-gallery-content,
[data-edgeever-image-gallery]:not([data-image-gallery-layout])[data-image-count="2"] > .edgeever-native-gallery-content,
[data-edgeever-image-gallery]:not([data-image-gallery-layout])[data-image-count="4"] > .edgeever-native-gallery-content,
[data-edgeever-image-gallery][data-image-gallery-layout="2"] > .edgeever-native-gallery-content { grid-template-columns: repeat(2, minmax(0, 1fr)); }
[data-edgeever-image-gallery][data-image-gallery-layout="3"],
[data-edgeever-image-gallery][data-image-gallery-layout="3"] > .edgeever-native-gallery-content { grid-template-columns: repeat(3, minmax(0, 1fr)); }
[data-edgeever-image-gallery][data-image-gallery-layout="1"],
[data-edgeever-image-gallery][data-image-gallery-layout="1"] > .edgeever-native-gallery-content { grid-template-columns: minmax(0, 1fr); gap: 8px; }
[data-edgeever-image-gallery]:not(.edgeever-native-image-gallery) > .edgeever-image-node,
[data-edgeever-image-gallery]:not(.edgeever-native-image-gallery) > img,
.edgeever-native-gallery-content > * { width: 100% !important; min-width: 0; height: auto; aspect-ratio: 1 / 1; min-height: 0; max-height: none; margin: 0 !important; overflow: hidden; border-radius: 8px; border: 1px solid var(--ee-image-border, rgba(15, 23, 42, 0.08)); box-sizing: border-box; background: var(--ee-image-placeholder-bg, #f1f5f9); }
[data-edgeever-image-gallery]:not(.edgeever-native-image-gallery) > .edgeever-image-node > img,
[data-edgeever-image-gallery]:not(.edgeever-native-image-gallery) > img,
.edgeever-native-gallery-content > img,
.edgeever-native-gallery-content > * > img { width: 100% !important; height: 100% !important; min-height: 0; max-height: none; margin: 0 !important; object-fit: cover; border: 0; border-radius: 0; }
.edgeever-native-gallery-content .edgeever-image-node.is-loading,
.edgeever-native-gallery-content .edgeever-image-node.is-failed,
.edgeever-native-gallery-content .edgeever-image-loading { height: 100%; min-height: 0; padding: 8px; }
[data-edgeever-image-gallery][data-image-gallery-layout="1"]:not(.edgeever-native-image-gallery) > .edgeever-image-node,
[data-edgeever-image-gallery][data-image-gallery-layout="1"]:not(.edgeever-native-image-gallery) > img,
[data-edgeever-image-gallery][data-image-gallery-layout="1"] > .edgeever-native-gallery-content > * { aspect-ratio: auto; height: auto; border-radius: 10px; }
[data-edgeever-image-gallery][data-image-gallery-layout="1"]:not(.edgeever-native-image-gallery) > .edgeever-image-node > img,
[data-edgeever-image-gallery][data-image-gallery-layout="1"]:not(.edgeever-native-image-gallery) > img,
[data-edgeever-image-gallery][data-image-gallery-layout="1"] > .edgeever-native-gallery-content > img,
[data-edgeever-image-gallery][data-image-gallery-layout="1"] > .edgeever-native-gallery-content > * > img { height: auto !important; object-fit: contain; }
[data-edgeever-image-gallery][data-image-gallery-fit="height"]:not(.edgeever-native-image-gallery) > .edgeever-image-node,
[data-edgeever-image-gallery][data-image-gallery-fit="height"]:not(.edgeever-native-image-gallery) > img,
[data-edgeever-image-gallery][data-image-gallery-fit="height"] > .edgeever-native-gallery-content > * { aspect-ratio: auto; height: 180px; background: var(--ee-image-fit-bg, rgba(15, 23, 42, 0.03)); }
[data-edgeever-image-gallery][data-image-gallery-fit="height"] > img,
[data-edgeever-image-gallery][data-image-gallery-fit="height"] > .edgeever-image-node > img,
[data-edgeever-image-gallery][data-image-gallery-fit="height"] > .edgeever-native-gallery-content > img,
[data-edgeever-image-gallery][data-image-gallery-fit="height"] > .edgeever-native-gallery-content > * > img { width: 100% !important; height: 100% !important; min-height: 0; object-fit: contain; }
.edgeever-native-gallery-content .edgeever-image-size-controls { display: none !important; }
`;
