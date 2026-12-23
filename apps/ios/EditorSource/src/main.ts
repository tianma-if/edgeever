import "./styles.css";
import "katex/dist/katex.min.css";
import { Graph } from "@antv/x6";
import { Editor } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import CodeBlock from "@tiptap/extension-code-block";
import {
  createEdgeEverDocumentExtensions,
  createNativeUnsupportedContentExtensions,
  DETAILS_EDITOR_CSS,
  MIND_MAP_CONNECTOR_NAME,
  mindMapConnector,
  NativeAttachmentMetadata,
  prepareNativeEditorContent,
  parseDiagramDocument,
  stripDiagramDocumentMarker,
  resolveNativeAttachmentContent,
  restoreNativeEditorContent,
  wrapDetailsContentHtml,
  type TiptapDoc,
} from "@edgeever/shared";
import {
  MOBILE_EDITOR_TOOLBAR_ACTIONS,
  clearMobileEditorUndoHistory,
  executeMobileBlockAction,
  filterMobileSlashCommands,
  getMobileEditorCopy,
  getMobileEditorToolbarActionLabel,
  getMobileSlashTrigger,
  resolveEditorFocusPosition,
  type MobileEditorLocale,
  type MobileEditorToolbarActionId,
  type MobileSlashCommandId,
  type MobileSlashTrigger,
  type MobileViewerBodyFocusTarget,
} from "@edgeever/shared/mobile-editor";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import {
  createImageInsertTransaction,
  groupUploadedImages,
  NATIVE_IMAGE_GALLERY_CSS,
} from "@edgeever/shared/native-image-gallery";
import {
  createNativeVideoPreviewExtension,
  NATIVE_VIDEO_PREVIEW_CSS,
} from "@edgeever/shared/native-video-preview";
import { installPhoneImageFillStyle, NEW_IMAGE_WIDTH_PERCENT } from "@edgeever/shared/image-display";
import { createIosImageGallery } from "./document-nodes";
import {
  postBridgeMessage as post,
  type EdgeEverEditorAPI,
} from "./bridge-types";
import { createResourceLoader, decorateAttachmentLinks } from "./resource-helpers";
import { createViewerDiagramController, renderMermaidBlocks } from "./diagram-and-mermaid";
import { createEdgeEverImageExtension } from "./image-node";
import {
  getAiSelectionContext,
  getEditorSearchMatches,
  parseAiSelectionReplacement,
  serializeEditorMarkdown,
} from "./ai-selection";
import { exportNoteImage } from "./note-image-export";
import { createOutlineAndScrollController } from "./outline-and-scroll";
import {
  createResourceInteractionHandlers,
  installViewerTapToEdit,
} from "./viewer-gestures";

import { createToolbarButtonIcon } from "./toolbar-icons";

export type { EdgeEverEditorAPI } from "./bridge-types";

const galleryStyle = document.createElement("style");
galleryStyle.textContent = NATIVE_IMAGE_GALLERY_CSS;
document.head.append(galleryStyle);
installPhoneImageFillStyle();

const detailsStyle = document.createElement("style");
detailsStyle.textContent = DETAILS_EDITOR_CSS;
document.head.append(detailsStyle);

const videoPreviewStyle = document.createElement("style");
videoPreviewStyle.textContent = NATIVE_VIDEO_PREVIEW_CSS;
document.head.append(videoPreviewStyle);

Graph.registerConnector(MIND_MAP_CONNECTOR_NAME, mindMapConnector, true);

const startedAt = performance.now();

const TOOLBAR_LABELS: Record<string, Record<MobileEditorLocale, string>> = {
  undo: { "zh-CN": "撤销", "zh-TW": "復原", "en-US": "Undo", ja: "元に戻す", pl: "Cofnij", ru: "Отменить", es: "Deshacer", de: "Rückgängig", fr: "Annuler" },
  redo: { "zh-CN": "重做", "zh-TW": "重做", "en-US": "Redo", ja: "やり直す", pl: "Ponów", ru: "Повторить", es: "Rehacer", de: "Wiederholen", fr: "Rétablir" },
  image: { "zh-CN": "插入图片", "zh-TW": "插入圖片", "en-US": "Insert image", ja: "画像を挿入", pl: "Wstaw obraz", ru: "Вставить изображение", es: "Insertar imagen", de: "Bild einfügen", fr: "Insérer une image" },
  bold: { "zh-CN": "粗体", "zh-TW": "粗體", "en-US": "Bold", ja: "太字", pl: "Pogrubienie", ru: "Полужирный", es: "Negrita", de: "Fett", fr: "Gras" },
  bullet: { "zh-CN": "项目符号列表", "zh-TW": "項目符號清單", "en-US": "Bullet list", ja: "箇条書き", pl: "Lista punktowana", ru: "Маркированный список", es: "Lista con viñetas", de: "Aufzählung", fr: "Liste à puces" },
  task: { "zh-CN": "任务清单", "zh-TW": "待辦清單", "en-US": "Task list", ja: "タスクリスト", pl: "Lista zadań", ru: "Список задач", es: "Lista de tareas", de: "Aufgabenliste", fr: "Liste de tâches" },
  indent: { "zh-CN": "增加列表缩进", "zh-TW": "增加清單縮排", "en-US": "Increase list indent", ja: "リストのインデントを増やす", pl: "Zwiększ wcięcie listy", ru: "Увеличить отступ списка", es: "Aumentar sangría", de: "Einzug vergrößern", fr: "Augmenter le retrait" },
  outdent: { "zh-CN": "减少列表缩进", "zh-TW": "減少清單縮排", "en-US": "Decrease list indent", ja: "リストのインデントを減らす", pl: "Zmniejsz wcięcie listy", ru: "Уменьшить отступ списка", es: "Reducir sangría", de: "Einzug verkleinern", fr: "Diminuer le retrait" },
  quote: { "zh-CN": "引用", "zh-TW": "引用", "en-US": "Block quote", ja: "引用", pl: "Cytat", ru: "Цитата", es: "Cita", de: "Zitat", fr: "Citation" },
  hr: { "zh-CN": "分隔线", "zh-TW": "分隔線", "en-US": "Horizontal rule", ja: "区切り線", pl: "Linia pozioma", ru: "Горизонтальная линия", es: "Línea divisoria", de: "Trennlinie", fr: "Ligne horizontale" },
};

const SUPPORTED_EDITOR_LOCALES = new Set<MobileEditorLocale>([
  "zh-CN",
  "zh-TW",
  "en-US",
  "ja",
  "pl",
  "ru",
  "es",
  "de",
  "fr",
]);

const MOBILE_EDITOR_TOOLBAR_ACTIONS_DATA: Record<MobileEditorToolbarActionId, string> = {
  undo: "undo",
  redo: "redo",
  image: "image",
  bold: "bold",
  heading1: "heading1",
  heading2: "heading2",
  heading3: "heading3",
  bulletList: "bullet",
  orderedList: "orderedList",
  taskList: "task",
  increaseListIndent: "indent",
  decreaseListIndent: "outdent",
  blockquote: "quote",
  codeBlock: "codeBlock",
  table: "table",
  details: "details",
  horizontalRule: "hr",
};

let mode: "viewer" | "editor" = "viewer";
let locale: MobileEditorLocale = "zh-CN";
let currentPlaceholder = "开始输入…";
let tapToEdit = false;
let suppressChange = false;
let pendingAiSelection: { from: number; to: number; isInline: boolean; documentFingerprint: string } | null = null;

const shellEl = document.getElementById("shell")!;
const editorEl = document.getElementById("editor")!;
const toolbarEl = document.getElementById("toolbar")!;
const slashMenuEl = document.createElement("div");
slashMenuEl.id = "slash-menu";
slashMenuEl.setAttribute("role", "listbox");
slashMenuEl.hidden = true;
shellEl.appendChild(slashMenuEl);

let activeSlashTrigger: MobileSlashTrigger | null = null;
let dismissedSlashFrom: number | null = null;
let slashSelectedIndex = 0;

const {
  requestResource,
  requestVideoThumbnail,
  resolveResource,
  hydrateProtectedImages,
} = createResourceLoader(post);
const diagramController = createViewerDiagramController(editorEl, () => locale);
const { handleResourcePointer } = createResourceInteractionHandlers({
  editorEl,
  getMode: () => mode,
  post,
});

function refreshToolbarLabels() {
  toolbarEl.querySelectorAll<HTMLButtonElement>("button[data-action]").forEach((btn) => {
    const id = (btn.dataset.sharedAction ?? btn.dataset.action ?? "") as MobileEditorToolbarActionId;
    btn.setAttribute(
      "aria-label",
      id in MOBILE_EDITOR_TOOLBAR_ACTIONS_DATA
        ? getMobileEditorToolbarActionLabel(id, locale)
        : (TOOLBAR_LABELS[btn.dataset.action ?? ""]?.[locale] ?? id),
    );
  });
}

function buildExtensions(placeholder: string) {
  return [
    ...createEdgeEverDocumentExtensions({
      mathematics: createEdgeEverMathematics(),
      starterKit: { codeBlock: false, link: false },
      image: createEdgeEverImageExtension({
        getMode: () => mode,
        requestResource,
        post,
      }),
      gallery: createIosImageGallery(() => locale),
      pdf: false,
      file: false,
      pluginEmbed: false,
      table: { table: { resizable: false, renderWrapper: true } },
      markdown: true,
    }),
    NativeAttachmentMetadata,
    createNativeVideoPreviewExtension({
      loadThumbnail: requestVideoThumbnail,
      onPlay: (targetJson) => post({ type: "videoPreview", targetJson }),
      onContextAction: (targetJson) => post({ type: "resourcePress", targetJson }),
      getPlayLabel: (filename) =>
        locale === "zh-CN" || locale === "zh-TW"
          ? `播放视频：${filename}`
          : `Play video: ${filename}`,
    }),
    CodeBlock.configure({
      languageClassPrefix: "language-",
    }),
    ...createNativeUnsupportedContentExtensions(),
    Placeholder.configure({
      placeholder,
    }),
  ];
}

function emitChange(ed: Editor) {
  try {
    const contentJson = JSON.stringify(restoreNativeEditorContent(ed.getJSON() as TiptapDoc));
    const contentMarkdown = serializeEditorMarkdown(ed);
    post({ type: "change", contentMarkdown, contentJson });
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
}

function hideSlashMenu() {
  activeSlashTrigger = null;
  slashMenuEl.hidden = true;
  slashMenuEl.innerHTML = "";
}

function runSlashCommand(commandId: MobileSlashCommandId, trigger: MobileSlashTrigger) {
  dismissedSlashFrom = null;
  hideSlashMenu();
  editor.chain().focus().deleteRange({ from: trigger.from, to: trigger.to }).run();
  if (commandId === "image") {
    post({ type: "pickImage" });
    return;
  }
  executeMobileBlockAction(editor, commandId);
  emitChange(editor);
  refreshToolbarState();
}

function syncSlashMenu() {
  if (mode !== "editor") {
    dismissedSlashFrom = null;
    hideSlashMenu();
    return;
  }
  const trigger = getMobileSlashTrigger(editor.state);
  if (!trigger) {
    dismissedSlashFrom = null;
    hideSlashMenu();
    return;
  }
  if (dismissedSlashFrom === trigger.from) {
    hideSlashMenu();
    return;
  }
  activeSlashTrigger = trigger;
  const items = filterMobileSlashCommands(trigger.query, locale);
  slashSelectedIndex = 0;
  slashMenuEl.setAttribute("aria-label", getMobileEditorCopy(locale).slash.title);
  slashMenuEl.innerHTML = "";
  slashMenuEl.classList.remove("is-above");
  try {
    const shellRect = shellEl.getBoundingClientRect();
    const coords = editor.view.coordsAtPos(trigger.to);
    const spaceBelow = shellRect.bottom - coords.bottom;
    const spaceAbove = coords.top - shellRect.top;
    if (spaceBelow < 210 && spaceAbove > spaceBelow) {
      slashMenuEl.classList.add("is-above");
      slashMenuEl.style.top = `${Math.max(48, coords.top - shellRect.top - 8)}px`;
    } else {
      slashMenuEl.style.top = `${Math.min(Math.max(48, coords.bottom - shellRect.top + 6), Math.max(48, shellRect.height - 64))}px`;
    }
  } catch {
    slashMenuEl.style.top = "56px";
  }

  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "slash-empty";
    empty.textContent = getMobileEditorCopy(locale).slash.empty;
    slashMenuEl.appendChild(empty);
  } else {
    items.forEach((item, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = index === slashSelectedIndex ? "slash-item is-selected" : "slash-item";
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", String(index === slashSelectedIndex));
      const badge = document.createElement("span");
      badge.className = "slash-badge";
      badge.textContent = item.badge;
      const label = document.createElement("span");
      label.className = "slash-label";
      label.textContent = item.label;
      btn.append(badge, label);
      btn.addEventListener("pointerdown", (e) => e.preventDefault());
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => runSlashCommand(item.id, trigger));
      slashMenuEl.appendChild(btn);
    });
  }
  slashMenuEl.hidden = false;
}

const editor = new Editor({
  element: editorEl,
  extensions: buildExtensions("开始书写…"),
  editable: false,
  content: { type: "doc", content: [{ type: "paragraph" }] },
  onUpdate: ({ editor: ed }) => {
    refreshToolbarState();
    syncSlashMenu();
    requestAnimationFrame(() => decorateAttachmentLinks(editorEl));
    if (suppressChange || mode !== "editor") return;
    emitChange(ed);
  },
  onSelectionUpdate: () => {
    refreshToolbarState();
    syncSlashMenu();
  },
  editorProps: {
    attributes: {
      class: "edgeever-prose",
      spellcheck: "true",
    },
    transformPastedHTML(html) {
      return wrapDetailsContentHtml(html);
    },
    handleClick(_view, _pos, event) {
      return handleResourcePointer(event as MouseEvent, "click");
    },
    handleDOMEvents: {
      contextmenu(_view, event) {
        return handleResourcePointer(event, "contextmenu");
      },
      keydown(_view, event) {
        if (slashMenuEl.hidden || !activeSlashTrigger) return false;
        const items = filterMobileSlashCommands(activeSlashTrigger.query, locale);
        if (event.key === "Escape") {
          event.preventDefault();
          dismissedSlashFrom = activeSlashTrigger.from;
          hideSlashMenu();
          return true;
        }
        if (items.length === 0) return false;
        if (event.key === "ArrowDown") {
          event.preventDefault();
          slashSelectedIndex = (slashSelectedIndex + 1) % items.length;
          slashMenuEl.querySelectorAll<HTMLButtonElement>(".slash-item").forEach((el, idx) => {
            el.classList.toggle("is-selected", idx === slashSelectedIndex);
            el.setAttribute("aria-selected", String(idx === slashSelectedIndex));
          });
          return true;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          slashSelectedIndex = (slashSelectedIndex - 1 + items.length) % items.length;
          slashMenuEl.querySelectorAll<HTMLButtonElement>(".slash-item").forEach((el, idx) => {
            el.classList.toggle("is-selected", idx === slashSelectedIndex);
            el.setAttribute("aria-selected", String(idx === slashSelectedIndex));
          });
          return true;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          const chosen = items[Math.min(slashSelectedIndex, items.length - 1)];
          if (chosen) runSlashCommand(chosen.id, activeSlashTrigger);
          return true;
        }
        return false;
      },
    },
  },
});

const outlineController = createOutlineAndScrollController({
  getEditor: () => editor,
  editorEl,
  getMode: () => mode,
  hasViewerDiagram: () => Boolean(diagramController.getDiagram()),
  post,
});

installViewerTapToEdit({
  editor,
  editorEl,
  getMode: () => mode,
  getTapToEdit: () => tapToEdit,
  hasViewerDiagram: () => Boolean(diagramController.getDiagram()),
  post,
});

const activeListItemType = () => (editor.isActive("taskItem") ? "taskItem" : "listItem");

function setToolbarVisible(visible: boolean) {
  toolbarEl.classList.toggle("editor-mode", visible);
  toolbarEl.innerHTML = "";
  if (!visible) {
    hideSlashMenu();
    return;
  }
  const runAction = (actionId: MobileEditorToolbarActionId) => {
    if (actionId === "undo") editor.chain().focus().undo().run();
    else if (actionId === "redo") editor.chain().focus().redo().run();
    else if (actionId === "image") post({ type: "pickImage" });
    else if (actionId === "increaseListIndent") editor.chain().focus().sinkListItem(activeListItemType()).run();
    else if (actionId === "decreaseListIndent") editor.chain().focus().liftListItem(activeListItemType()).run();
    else executeMobileBlockAction(editor, actionId);
  };
  for (const { id } of MOBILE_EDITOR_TOOLBAR_ACTIONS) {
    const dataAction = MOBILE_EDITOR_TOOLBAR_ACTIONS_DATA[id];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.appendChild(createToolbarButtonIcon(id));
    btn.dataset.action = dataAction;
    btn.dataset.sharedAction = id;
    btn.setAttribute("aria-label", getMobileEditorToolbarActionLabel(id, locale));
    btn.addEventListener("pointerdown", (e) => e.preventDefault());
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      runAction(id);
      if (id !== "image") emitChange(editor);
      refreshToolbarState();
    });
    toolbarEl.appendChild(btn);
  }
  refreshToolbarState();
}

function refreshToolbarState() {
  const active: Record<string, boolean> = {
    bold: editor.isActive("bold"),
    heading1: editor.isActive("heading", { level: 1 }),
    heading2: editor.isActive("heading", { level: 2 }),
    heading3: editor.isActive("heading", { level: 3 }),
    bullet: editor.isActive("bulletList"),
    orderedList: editor.isActive("orderedList"),
    task: editor.isActive("taskList"),
    quote: editor.isActive("blockquote"),
    codeBlock: editor.isActive("codeBlock"),
    table: editor.isActive("table"),
    details: editor.isActive("details"),
  };
  const historyEnabled = (command: "undo" | "redo") => {
    try {
      return editor.can().chain().focus()[command]().run();
    } catch {
      return false;
    }
  };
  const enabled: Record<string, boolean> = {
    undo: historyEnabled("undo"),
    redo: historyEnabled("redo"),
  };
  toolbarEl.querySelectorAll<HTMLButtonElement>("button[data-action]").forEach((button) => {
    const actionId = button.dataset.action ?? "";
    button.classList.toggle("is-active", active[actionId] ?? false);
    if (actionId in enabled) button.disabled = !enabled[actionId];
  });
}

async function afterContentSet(theme: "light" | "dark" = "light") {
  editorEl.querySelectorAll<HTMLElement>("[data-placeholder]").forEach((element) => {
    element.dataset.placeholder = currentPlaceholder;
  });
  decorateAttachmentLinks(editorEl);
  await hydrateProtectedImages(editorEl);
  if (mode === "viewer") {
    const diagram = diagramController.getDiagram();
    if (!diagram || !diagramController.render(editorEl, diagram, theme)) {
      diagramController.clear();
      await renderMermaidBlocks(editorEl, theme);
    }
  }
}

const api: EdgeEverEditorAPI = {
  resetReaderScroll: outlineController.resetReaderScroll,
  scrollToHeading: outlineController.scrollToHeading,
  resolveResource,
  exportImage(request) {
    void exportNoteImage(editor, request, post);
  },
  configure(opts) {
    const nextMode = opts.mode === "editor" ? "editor" : "viewer";
    const modeChanged = nextMode !== mode;
    mode = nextMode;
    tapToEdit = mode === "viewer" && Boolean(opts.tapToEdit);
    locale = opts.locale && SUPPORTED_EDITOR_LOCALES.has(opts.locale as MobileEditorLocale)
      ? (opts.locale as MobileEditorLocale)
      : "zh-CN";
    refreshToolbarLabels();
    // Configuring a reused WebView is not a document edit. TipTap otherwise emits
    // an update for its old (often empty) body before native pushes the share seed.
    editor.setEditable(mode === "editor", false);
    if (modeChanged) {
      // Without that update event, node views that hide editing controls (the image
      // gallery toolbar) keep their old state. A no-op transaction refreshes them
      // without recording history or triggering a save.
      editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false).setMeta("preventUpdate", true));
    }
    setToolbarVisible(mode === "editor");
    document.documentElement.dataset.theme = opts.theme || "light";
    document.body.classList.toggle("viewer-mode", mode === "viewer");
    document.body.classList.toggle("editor-mode", mode === "editor");
    if (opts.placeholder) {
      currentPlaceholder = opts.placeholder;
      editorEl.querySelectorAll<HTMLElement>("[data-placeholder]").forEach((element) => {
        element.dataset.placeholder = currentPlaceholder;
      });
    }
    // Match Evernote-style edit entry: focus the surface when entering editor mode
    // unless the native runtime owns initial cursor positioning.
    if (mode === "editor" && modeChanged && opts.autoFocusEnd !== false) {
      requestAnimationFrame(() => {
        try {
          editor.commands.focus("end");
        } catch {
          /* ignore */
        }
      });
    }
    void afterContentSet(opts.theme || "light");
    outlineController.syncOutline(true);
  },

  setMarkdown(md) {
    suppressChange = true;
    const diagram = mode === "viewer" ? parseDiagramDocument(md) : null;
    diagramController.setDiagram(diagram);
    // Valid IR is drawn by read-only X6. Do not inject a hidden Mermaid
    // document into TipTap; invalid envelopes keep the stripped fence.
    const displayMarkdown = mode === "viewer"
      ? (diagram ? "" : stripDiagramDocumentMarker(md))
      : md;
    try {
      editor.commands.setContent(displayMarkdown || "", { contentType: "markdown" } as never);
    } catch {
      try {
        const manager = (editor.storage as { markdown?: { manager?: { parse: (s: string) => unknown } } }).markdown
          ?.manager;
        if (manager) {
          editor.commands.setContent(manager.parse(displayMarkdown || "") as never);
        } else {
          throw new Error("no markdown manager");
        }
      } catch {
        editor.commands.setContent({
          type: "doc",
          content: [{ type: "paragraph", content: displayMarkdown ? [{ type: "text", text: displayMarkdown }] : [] }],
        });
      }
    }
    // Keep editability. Do NOT focus("end") here — native re-pushes content on SwiftUI
    // updates while typing; focusing would yank the caret to the document bottom mid-edit.
    editor.setEditable(mode === "editor");
    clearMobileEditorUndoHistory(editor);
    refreshToolbarState();
    suppressChange = false;
    void afterContentSet((document.documentElement.dataset.theme as "light" | "dark") || "light");
    outlineController.syncOutline(true);
  },

  setDocumentFromJSON(json) {
    suppressChange = true;
    diagramController.setDiagram(null);
    diagramController.clear();
    try {
      const doc = JSON.parse(json) as TiptapDoc;
      editor.commands.setContent(prepareNativeEditorContent(
        resolveNativeAttachmentContent(doc),
        locale,
      ));
    } catch {
      editor.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] });
    }
    editor.setEditable(mode === "editor");
    clearMobileEditorUndoHistory(editor);
    refreshToolbarState();
    suppressChange = false;
    void afterContentSet((document.documentElement.dataset.theme as "light" | "dark") || "light");
    outlineController.syncOutline(true);
  },

  getMarkdown() {
    return serializeEditorMarkdown(editor);
  },

  getDocument() {
    return JSON.stringify(restoreNativeEditorContent(editor.getJSON() as TiptapDoc));
  },

  captureSelection() {
    const context = getAiSelectionContext(editor);
    if (!context) {
      pendingAiSelection = null;
      return null;
    }
    pendingAiSelection = {
      from: context.from,
      to: context.to,
      isInline: context.isInline,
      documentFingerprint: JSON.stringify(editor.getJSON()),
    };
    return JSON.stringify({
      from: context.from,
      to: context.to,
      markdown: context.markdown,
      text: context.text,
    });
  },

  applySelectionDraft(markdown, applyMode) {
    const range = pendingAiSelection;
    if (!range || !markdown.trim()) return false;
    if (JSON.stringify(editor.getJSON()) !== range.documentFingerprint) {
      pendingAiSelection = null;
      return false;
    }
    const docSize = editor.state.doc.content.size;
    const from = Math.min(Math.max(range.from, 0), docSize);
    const to = Math.min(Math.max(range.to, from), docSize);
    try {
      const manager = (editor.storage as { markdown?: { manager?: { parse?: (value: string) => { content?: unknown[] } } } })
        .markdown?.manager;
      const parsed = manager?.parse?.(markdown);
      const content = applyMode === "replace"
        ? parseAiSelectionReplacement(editor, markdown, range.isInline)
        : parsed?.content ?? markdown;
      const insertRange = applyMode === "append" ? { from: to, to } : { from, to };
      editor.chain().focus().insertContentAt(insertRange, content as never).run();
      pendingAiSelection = null;
      emitChange(editor);
      return true;
    } catch {
      return false;
    }
  },

  undo() {
    if (!editor.can().undo()) return false;
    const changed = editor.commands.undo();
    if (changed) emitChange(editor);
    return changed;
  },

  focusEnd() {
    try {
      editor.commands.focus("end");
    } catch {
      /* ignore */
    }
    // iOS WKWebView: TipTap selection alone may not move DOM focus to the contenteditable.
    // Explicitly focus ProseMirror so the software keyboard can attach after native first-responder.
    try {
      const dom = editor.view?.dom as HTMLElement | undefined;
      if (dom && typeof dom.focus === "function") {
        dom.focus({ preventScroll: true });
      }
    } catch {
      /* ignore */
    }
  },

  focusAtTarget(targetJsonOrObj) {
    let target: MobileViewerBodyFocusTarget | null = null;
    if (typeof targetJsonOrObj === "string") {
      try {
        const parsed = JSON.parse(targetJsonOrObj) as Partial<MobileViewerBodyFocusTarget>;
        if (typeof parsed?.pos === "number" && Number.isFinite(parsed.pos)) {
          target = {
            pos: parsed.pos,
            textOffset: typeof parsed.textOffset === "number" && Number.isFinite(parsed.textOffset) ? parsed.textOffset : 0,
            viewportOffsetY: typeof parsed.viewportOffsetY === "number" && Number.isFinite(parsed.viewportOffsetY) ? parsed.viewportOffsetY : undefined,
            scrollTop: typeof parsed.scrollTop === "number" && Number.isFinite(parsed.scrollTop) ? parsed.scrollTop : undefined,
          };
        }
      } catch {
        target = null;
      }
    } else if (targetJsonOrObj && typeof targetJsonOrObj.pos === "number" && Number.isFinite(targetJsonOrObj.pos)) {
      target = targetJsonOrObj;
    }
    if (!target) {
      api.focusEnd();
      return;
    }

    try {
      const pos = resolveEditorFocusPosition(editor, target);
      editor.commands.focus(pos, { scrollIntoView: false });
    } catch {
      /* ignore */
    }
    try {
      const dom = editor.view?.dom as HTMLElement | undefined;
      if (dom && typeof dom.focus === "function") {
        dom.focus({ preventScroll: true });
      }
    } catch {
      /* ignore */
    }
    requestAnimationFrame(() => {
      outlineController.scrollPositionIntoView(editor.state.selection.head, target?.viewportOffsetY);
    });
  },

  ensureCaretVisible() {
    try {
      const dom = editor.view?.dom as HTMLElement | undefined;
      if (dom && document.activeElement !== dom && typeof dom.focus === "function") {
        dom.focus({ preventScroll: true });
      }
      outlineController.scrollPositionIntoView(editor.state.selection.head);
    } catch {
      /* ignore */
    }
  },

  flush() {
    emitChange(editor);
  },

  exec(actionId) {
    const map: Record<string, () => void> = {
      bold: () => executeMobileBlockAction(editor, "bold"),
      heading1: () => executeMobileBlockAction(editor, "heading1"),
      heading2: () => executeMobileBlockAction(editor, "heading2"),
      heading3: () => executeMobileBlockAction(editor, "heading3"),
      bulletList: () => executeMobileBlockAction(editor, "bulletList"),
      orderedList: () => executeMobileBlockAction(editor, "orderedList"),
      taskList: () => executeMobileBlockAction(editor, "taskList"),
      blockquote: () => executeMobileBlockAction(editor, "blockquote"),
      horizontalRule: () => executeMobileBlockAction(editor, "horizontalRule"),
      codeBlock: () => executeMobileBlockAction(editor, "codeBlock"),
      table: () => executeMobileBlockAction(editor, "table"),
      details: () => executeMobileBlockAction(editor, "details"),
    };
    map[actionId]?.();
    emitChange(editor);
    refreshToolbarState();
  },

  beginImageUpload(uploadId, previewDataUrl) {
    editor
      .chain()
      .focus()
      .setImage({ src: previewDataUrl, alt: uploadId, width: NEW_IMAGE_WIDTH_PERCENT })
      .run();
    // mark last image
    const imgs = editorEl.querySelectorAll("img");
    const last = imgs[imgs.length - 1] as HTMLImageElement | undefined;
    if (last) last.dataset.uploadId = uploadId;
    emitChange(editor);
  },

  completeImageUpload(uploadId, imageUrl, alt) {
    if (!editor.isEditable) return;
    editor.view.dispatch(createImageInsertTransaction(editor.state, {
      src: imageUrl,
      alt: alt || uploadId || "",
      width: NEW_IMAGE_WIDTH_PERCENT,
    }));
    emitChange(editor);
  },

  groupImages(sources) {
    const grouped = groupUploadedImages(editor, sources);
    if (grouped) emitChange(editor);
    return grouped;
  },

  cancelImageUpload(uploadId) {
    const img = editorEl.querySelector(`img[data-upload-id="${uploadId}"]`);
    img?.remove();
    emitChange(editor);
  },

  search(query, requestedIndex) {
    const matches = getEditorSearchMatches(editor, query);
    const index = matches.length > 0
      ? Math.min(Math.max(Number.isFinite(requestedIndex) ? requestedIndex : 0, 0), matches.length - 1)
      : 0;
    const match = matches[index];
    if (match) {
      editor.commands.setTextSelection({ from: match.from, to: match.to });
      try {
        const dom = editor.view.domAtPos(match.from).node;
        const element = dom instanceof Element ? dom : dom.parentElement;
        element?.scrollIntoView({ block: "center", behavior: "smooth" });
      } catch {
        /* ignore */
      }
    }
    post({ type: "searchResult", count: matches.length, index });
  },
};

(window as unknown as { EdgeEverEditor: EdgeEverEditorAPI }).EdgeEverEditor = api;
setToolbarVisible(false);
post({ type: "ready", startupMs: Math.round(performance.now() - startedAt) });
