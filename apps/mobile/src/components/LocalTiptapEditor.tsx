'use dom';

import { prepareNoteImageAssets } from "@edgeever/shared/note-image-fonts";
import { noteImageAssetUrls } from "./note-image-asset-urls";
import "katex/dist/katex.min.css";
import { attachMobileReaderScroll } from "../lib/mobile-reader-scroll";
import { Graph } from "@antv/x6";
import Image from "@tiptap/extension-image";
import CodeBlock from "@tiptap/extension-code-block";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, Extension, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { EdgeEverLink } from "@edgeever/shared/editor-link";
import * as Clipboard from "expo-clipboard";
import {
  TABLE_ROW_HEIGHTS, type TableRowHeight,
  AI_SELECTED_TEXT_ACTIONS,
  AI_TARGET_LANGUAGES,
  AI_TONES,
  AI_WHOLE_NOTE_ACTIONS,
  buildAiAssistantLastActionPreference,
  canReplaceAiSource,
  createNativeUnsupportedContentExtensions,
  docToMarkdown,
  getDefaultAiTargetLanguage,
  readStoredAiAssistantLastActionPreference,
  resolveAiAssistantOpenAction,
  writeStoredAiAssistantLastActionPreference,
  getAiDocumentFingerprint,
  getRichTextAiSelectionContext,
  getRichTextAiSelectionReplacement,
  isAiSelectionSnapshotCurrent,
  markdownToDoc,
  MEMO_CONTENT_STYLE,
  createEdgeEverDocumentExtensions,
  applyImageAlignment,
  DETAILS_EDITOR_CSS,
  wrapDetailsContentHtml,
  isAttachmentMoreControlTap,
  isNativeVideoAttachment,
  NativeAttachmentMetadata,
  normalizeAiSelectionReplacement,
  prepareNativeEditorContent,
  restoreNativeEditorContent,
  getImageReferrerPolicy,
  ImageGallery,
  getResourceIdFromUrl,
  DIAGRAM_CANVAS_DARK,
  DIAGRAM_CANVAS_LIGHT,
  diagramDocumentToX6Cells,
  attachDiagramReader,
  MIND_MAP_CONNECTOR_NAME,
  mindMapConnector,
  type AiAction,
  type AiPromptParameterKind,
  type AiPromptResultMode,
  type AiPromptTemplate,
  type AiStreamEvent,
  type AiTargetLanguage,
  type AiTone,
  type TiptapDoc,
  type DiagramDocument,
} from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import {
  NEW_IMAGE_WIDTH_PERCENT,
  IMAGE_WIDTH_PRESETS,
  PHONE_IMAGE_FILL_CSS,
  clampImageWidth,
  parseImageWidth,
} from "@edgeever/shared/image-display";
import {
  MOBILE_EDITOR_TOOLBAR_ACTIONS,
  executeMobileBlockAction,
  filterMobileSlashCommands,
  getMobileEditorToolbarActiveState,
  getMobileSlashTrigger,
  type MobileSlashCommandId,
  type MobileSlashTrigger,
  VIEWER_TAP_MAX_MOVE_PX,
  clearMobileEditorUndoHistory,
  getMobileEditorInputAttributes,
  getMobileEditorImageScaleLabel,
  getMobileEditorImageWidthPresetLabel,
  getMobileEditorCopy,
  type MobileEditorLocale,
  type MobileViewerBodyFocusTarget,
  getMobileEditorPlaceholder,
  getMobileEditorToolbarActionLabel,
  getMobileEditorToolbarLabel,
  isInteractiveViewerBodyTarget,
  isViewerTapWithinThreshold,
  resolveEditorFocusPosition,
  resolveViewerBodyCursorTarget,
  type MobileEditorToolbarActionId,
} from "@edgeever/shared/mobile-editor";
import { formatAiPartList, type AiDraftIncompleteReason } from "@edgeever/shared/ai-generation";
import {
  type NoteImageTheme,
  type NoteImageFontStyle,
  type NoteImageFontSize,
  type NoteImageCardWidth,
  NOTE_IMAGE_CARD_WIDTH_PIXELS,
  NOTE_IMAGE_BACKGROUND_COLORS,
  NOTE_IMAGE_THEMES,
  resolveTheme,
  buildImageExportBasename,
  buildNoteImageCardMarkup,
  generateCardCss,
  prepareNoteImageContent,
} from "@edgeever/shared/note-image-card";
import { useDOMImperativeHandle, type DOMImperativeFactory, type DOMProps } from "expo/dom";
import { toCanvas } from "html-to-image";
import { createImageInsertTransaction, createNativeImageGalleryView, groupUploadedImages, NATIVE_IMAGE_GALLERY_CSS } from "@edgeever/shared/native-image-gallery";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type Ref, type SetStateAction } from "react";
import {
  createMobileImageUploadPlaceholderSource,
  isMobileImageUploadPlaceholderSource,
  stripMobileImageUploadPlaceholders,
} from "../lib/mobile-image-upload-placeholder";
import {
  getMobileAttachmentLinkClass,
  resolveMobileAttachmentContent,
} from "../lib/mobile-attachment-content";
import {
  getMobileAiSourceRange,
  resolveMobileAiSelectionTriggerPosition,
  type MobileAiSelectionTriggerPosition,
} from "../lib/mobile-ai-selection";
import {
  MOBILE_NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY,
  createMobileNoteSearchHighlightPlugin,
  getMobileNoteSearchMatches,
} from "../lib/mobile-note-search";
import {
  areMobileOutlineItemsEqual,
  findActiveMobileOutlineItem,
  type MobileOutlineItem,
} from "../lib/mobile-outline";
import { planMobileNoteImageRender } from "../lib/mobile-note-image-export";
import { createMobileDiagramImageBridge } from "../lib/mobile-diagram-images";
import { toProtectedResourceLoadPath } from "../lib/mobile-protected-resources";

type EditorDoc = TiptapDoc;

type DOMValue = Parameters<DOMImperativeFactory[string]>[0];

export interface LocalTiptapEditorRef extends DOMImperativeFactory {
  beginImageUpload: (uploadId: DOMValue, previewDataUrl: DOMValue) => void;
  cancelImageUpload: (uploadId: DOMValue) => void;
  completeImageUpload: (uploadId: DOMValue, imageUrl: DOMValue, alt: DOMValue) => void;
  finishImageBatch: (sources: DOMValue) => void;
  appendAttachment: (attachmentUrl: DOMValue, filename: DOMValue, mimeType: DOMValue, byteSize: DOMValue) => void;
  removeResource: (targetJson: DOMValue) => void;
  renameResource: (targetJson: DOMValue, filename: DOMValue) => void;
  /** Replace body without remounting the DomWebView (JSON string of TipTap doc). */
  setContent: (contentJsonSerialized: DOMValue) => void;
  flush: () => void;
  focusEnd: () => void;
  replaceAll: (query: DOMValue, replacement: DOMValue) => void;
  search: (query: DOMValue, index: DOMValue) => void;
  scrollToHeading: (pos: DOMValue) => void;
  pushAiStreamEvent: (payloadJson: DOMValue) => void;
  exportImage: (requestJson: DOMValue) => void;
}

type LocalTiptapEditorSharedProps = {
  tableRowHeight?: TableRowHeight;
  baseUrl: string;
  content: EditorDoc;
  dom?: DOMProps;
  onLoadResource: (source: string) => Promise<string | null>;
  onResourcePress?: (targetJson: string) => Promise<void>;
  onReady?: (startupMs: number) => Promise<void>;
  onSearchResult?: (count: number, index: number, query: string) => Promise<void>;
  onOutlineChange?: (payloadJson: string) => Promise<void>;
  onReaderScroll?: (collapsed: boolean) => Promise<void>;
  onImageExportEvent?: (payloadJson: string) => Promise<void>;
  ref: Ref<LocalTiptapEditorRef>;
  locale: MobileEditorLocale;
  theme: "light" | "dark";
  /** Live-switchable. The same DomWebView stays mounted across viewer → editor. */
  mode?: "editor" | "viewer";
  aiPromptsJson?: string;
  autoFocus?: boolean;
  initialBodyTargetJson?: string;
  tapToEdit?: boolean;
  onChange?: (content: EditorDoc) => Promise<void>;
  onPickImage?: () => Promise<void>;
  onAiRequest?: (requestJson: string) => Promise<void>;
  onAiCancel?: (requestId: string) => Promise<void>;
  visualDiagramJson?: string;
  visualDiagramNote?: boolean;
  previewImageLabel?: string;
  onImagePreview?: (payloadJson: string) => Promise<void>;
  onVideoPreview?: (targetJson: string) => Promise<void>;
  onDoublePress?: (targetJson?: string) => Promise<void>;
  onTapPress?: (targetJson?: string) => Promise<void>;
};

type LocalTiptapEditorProps = LocalTiptapEditorSharedProps;

type MermaidRendererProps = {
  diagramsJson: string;
  dom?: DOMProps;
  mode: "mermaid-renderer";
  onRendered: (resultsJson: string) => Promise<void>;
  theme: "light" | "dark";
};

const CHANGE_IDLE_MS = 500;
const TRANSIENT_IMAGE_UPLOAD_META = "edgeeverImageUploadPlaceholder";
const ignoreSearchResult = async () => undefined;
const ignoreAiRequest = async () => undefined;
const AI_PROMPT_OPTION_PREFIX = "prompt:";
const IMAGE_EXPORT_CHUNK_BYTES = 192 * 1024;

type ImageExportRequest = {
  requestId: string;
  format: "jpeg" | "png";
  title: string;
  fallbackTitle: string;
  notebook?: string;
  tags?: string[];
  updatedAt?: string;
  background?: "mint" | "slate" | "warm" | NoteImageTheme;
  theme?: NoteImageTheme;
  fontStyle?: NoteImageFontStyle;
  fontSize?: NoteImageFontSize;
  cardWidth?: NoteImageCardWidth;
  showTitle?: boolean;
  showNotebook?: boolean;
  showTags?: boolean;
  showUpdatedAt?: boolean;
  branding?: boolean;
};

const fallbackPromptParameterKind = (action: AiAction): AiPromptParameterKind =>
  action === "translate" ? "target-language" : action === "change-tone" ? "tone" : "none";

const fallbackPromptResultMode = (action: AiAction): AiPromptResultMode =>
  canReplaceAiSource(action) ? "both" : "append";

type MobileAiSelection = {
  from: number;
  to: number;
  wholeNote: boolean;
  isInline: boolean;
  markdown: string;
  documentFingerprint: string;
};

type MobileAiPanelState = {
  selection: MobileAiSelection;
  action: AiAction;
  promptId: string | null;
  parameterKind: AiPromptParameterKind;
  resultMode: AiPromptResultMode;
  targetLanguage: AiTargetLanguage;
  tone: AiTone;
  customInstruction: string;
  refineInstruction: string;
  output: string;
  error: string | null;
  generating: boolean;
  requestId: string | null;
  /**
   * Why the draft is incomplete; an incomplete draft must not replace the selection (#652).
   * A new request starts as "interrupted" and only a clean finish clears it.
   */
  incomplete?: AiDraftIncompleteReason | null;
  /** The part a long run is working on, and the parts that kept their source text (#652). */
  progress?: { part: number; parts: number } | null;
  incompleteParts?: number[];
};

type MobileAiBridgePayload = {
  requestId: string;
  event: AiStreamEvent;
};

type MobileAiPickerKind = "action" | "language" | "tone";

type MobileAiPickerOption = {
  active: boolean;
  label: string;
  value: string;
};

type EditorResourceTarget = {
  filename: string;
  href: string;
  kind: "attachment" | "image";
  mimeType?: string;
  resourceId: string;
};

const parseMobileResourceTarget = (value: string): EditorResourceTarget | null => {
  try {
    const parsed = JSON.parse(value) as Partial<EditorResourceTarget>;
    if (typeof parsed.href !== "string" || typeof parsed.filename !== "string") return null;
    if (parsed.kind !== "attachment" && parsed.kind !== "image") return null;
    const resourceId = getResourceIdFromUrl(parsed.href);
    if (!resourceId || (parsed.resourceId && parsed.resourceId !== resourceId)) return null;
    return { filename: parsed.filename, href: parsed.href, kind: parsed.kind, resourceId };
  } catch {
    return null;
  }
};

const normalizeEditorAttachmentFilename = (label: string, resourceId: string) =>
  label.replace(/^\s*(?:附件[：:]|Attachment:)\s*/i, "").trim() || resourceId;

/** Accept both `/api/v1/resources/:id/blob` and bare `/api/v1/resources/:id` image srcs. */
const getMobileImageResourceId = (href: string): string | null => {
  const fromBlob = getResourceIdFromUrl(href);
  if (fromBlob) return fromBlob;
  try {
    const parsed = new URL(href, "http://edgeever.local");
    const match = parsed.pathname.match(/^\/api\/v1\/resources\/([^/]+)\/?$/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
};

const normalizeMobileResourceHref = (href: string, resourceId: string) => {
  if (getResourceIdFromUrl(href)) return href;
  if (href.startsWith("/api/v1/resources/")) {
    return `/api/v1/resources/${encodeURIComponent(resourceId)}/blob`;
  }
  return href;
};

const buildImageResourceTargetJson = (figure: HTMLElement): string | null => {
  const href = figure.dataset.resourceHref ?? "";
  const resourceId = getMobileImageResourceId(href);
  if (!resourceId) return null;
  return JSON.stringify({
    filename: figure.dataset.resourceFilename || `image-${resourceId}`,
    href: normalizeMobileResourceHref(href, resourceId),
    kind: "image",
    resourceId,
  } satisfies EditorResourceTarget);
};

const buildMobileImagePreviewPayload = (figure: HTMLElement): string => {
  const source = figure.dataset.resourceHref ?? "";
  const alt = figure.dataset.resourceFilename || "";
  const allFigures = typeof document !== "undefined"
    ? Array.from(document.querySelectorAll<HTMLElement>("figure.edgeever-image-node[data-resource-href]"))
    : [];
  const images = allFigures
    .map((fig) => ({
      alt: fig.dataset.resourceFilename || "",
      source: fig.dataset.resourceHref || "",
    }))
    .filter((img) => Boolean(img.source));

  let index = allFigures.indexOf(figure);
  if (index < 0 && source) {
    index = images.findIndex((img) => img.source === source);
  }

  return JSON.stringify({
    alt,
    source,
    index: Math.max(0, index),
    images: images.length > 0 ? images : [{ alt, source }],
  });
};

const handleMobileResourceEvent = (
  event: Event,
  onResourcePress?: (targetJson: string) => Promise<void>,
  options?: {
    allowImagePreview?: boolean;
    allowVideoPreview?: boolean;
    onImagePreview?: (payloadJson: string) => Promise<void>;
    onVideoPreview?: (targetJson: string) => Promise<void>;
  }
) => {
  const element = event.target instanceof Element ? event.target : null;
  const link = element?.closest<HTMLAnchorElement>('a.edgeever-attachment-link, a[href*="/api/v1/resources/"]');
  const href = link?.getAttribute("href") ?? "";
  const resourceId = getResourceIdFromUrl(href) ?? getMobileImageResourceId(href);
  if (link && resourceId) {
    const filename = normalizeEditorAttachmentFilename(link.textContent ?? "", resourceId);
    const mimeType = link.getAttribute("data-attachment-mime-type")?.trim() || undefined;
    const targetJson = JSON.stringify({
      filename,
      href: normalizeMobileResourceHref(href, resourceId),
      kind: "attachment",
      ...(mimeType ? { mimeType } : {}),
      resourceId,
    } satisfies EditorResourceTarget);
    const isVideo = isNativeVideoAttachment(filename, mimeType, link.className);
    const moreControlTap = event instanceof MouseEvent
      && isAttachmentMoreControlTap(event, link.getBoundingClientRect());
    if (isVideo && event.type !== "contextmenu" && !moreControlTap && options?.allowVideoPreview && options.onVideoPreview) {
      event.preventDefault();
      event.stopPropagation();
      void options.onVideoPreview(targetJson);
      return true;
    }
    if (onResourcePress) {
      event.preventDefault();
      event.stopPropagation();
      void onResourcePress(targetJson);
      return true;
    }
  }

  const imageFigure = element?.closest<HTMLElement>("figure.edgeever-image-node");
  const imageHref = imageFigure?.dataset.resourceHref ?? "";
  if (!imageFigure || !imageHref) return false;

  const imageActionRequested = event.type === "contextmenu" || Boolean(element?.closest(".edgeever-image-actions"));
  if (imageActionRequested && onResourcePress) {
    const targetJson = buildImageResourceTargetJson(imageFigure);
    if (!targetJson) return false;
    event.preventDefault();
    event.stopPropagation();
    void onResourcePress(targetJson);
    return true;
  }

  // Viewer: plain image tap opens native fullscreen preview.
  if (options?.allowImagePreview && options.onImagePreview && !imageActionRequested) {
    event.preventDefault();
    event.stopPropagation();
    void options.onImagePreview(buildMobileImagePreviewPayload(imageFigure));
    return true;
  }

  return false;
};

export default function LocalTiptapEditor(props: LocalTiptapEditorProps | MermaidRendererProps) {
  return props.mode === "mermaid-renderer"
    ? <MermaidRenderRuntime {...props} />
    : <LocalTiptapEditorImpl {...props} />;
}

const MermaidRenderRuntime = (props: MermaidRendererProps) => {
  useEffect(() => {
    let cancelled = false;

    const renderDiagrams = async () => {
      let sources: string[] = [];
      try {
        const parsed = JSON.parse(props.diagramsJson) as unknown;
        sources = Array.isArray(parsed)
          ? parsed.filter((source): source is string => typeof source === "string" && source.trim().length > 0)
          : [];
      } catch {
        sources = [];
      }

      const results: Array<{ source: string; svg: string | null }> = [];
      for (const source of sources) {
        if (cancelled) return;
        try {
          const { svg } = await renderMobileMermaid(source, props.theme, false);
          results.push({ source, svg: inlineMermaidSvgStyles(svg) });
        } catch {
          results.push({ source, svg: null });
        }
      }

      if (!cancelled) {
        await props.onRendered(JSON.stringify(results));
      }
    };

    void renderDiagrams().catch(() => {
      if (!cancelled) {
        void props.onRendered("[]");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [props.diagramsJson, props.onRendered, props.theme]);

  return null;
};

Graph.registerConnector(MIND_MAP_CONNECTOR_NAME, mindMapConnector, true);

const ReadOnlyX6Diagram = ({
  diagram,
  images,
  locale,
  previewImageLabel,
  theme,
}: {
  diagram: DiagramDocument;
  images: ReturnType<typeof createMobileDiagramImageBridge>;
  locale: MobileEditorLocale;
  previewImageLabel?: string;
  theme: "light" | "dark";
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const interactiveImages = Boolean(images.preview && diagram.kind === "mind-map" && diagram.nodes.some((node) => node.imageResourceId));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const parent = container.parentElement;
    const measureWidth = () => {
      if (!parent) return Math.max(1, container.clientWidth);
      const style = getComputedStyle(parent);
      const containerStyle = getComputedStyle(container);
      const horizontalPadding = Number.parseFloat(style.paddingLeft || "0")
        + Number.parseFloat(style.paddingRight || "0");
      const horizontalMargin = Number.parseFloat(containerStyle.marginLeft || "0")
        + Number.parseFloat(containerStyle.marginRight || "0");
      return Math.max(1, parent.clientWidth - horizontalPadding - horizontalMargin);
    };
    const cells = diagramDocumentToX6Cells(diagram, theme, {
      resolveResourceUrl: images.resolveResourceUrl,
      previewImageLabel: images.preview ? previewImageLabel : undefined,
    });
    const graph = new Graph({
      container,
      // The empty mount node can report 0 before X6 assigns its own inline size.
      // Measure the stable parent instead so the graph never locks itself to 1px.
      width: measureWidth(),
      height: Math.max(1, container.clientHeight),
      background: { color: cells.canvas },
      grid: false,
      interacting: false,
      panning: { enabled: true },
      mousewheel: { enabled: true, minScale: 0.1, maxScale: 2.5 },
    });
    graph.addNodes(cells.nodes);
    graph.addEdges(cells.edges);

    const loading = new AbortController();
    void images.hydrate(diagram, (id, href) => {
      graph.getCellById(id)?.attr({ nodeImage: { href, xlinkHref: href } });
    }, loading.signal);
    const reader = attachDiagramReader(graph, container, {
      ...diagram,
      nodes: diagram.nodes.map((node, index) => ({ ...node, width: cells.nodes[index].width, height: cells.nodes[index].height })),
    }, locale, theme === "dark", images.preview);
    const fit = () => reader.resize(measureWidth(), Math.max(1, container.clientHeight));
    const frame = window.requestAnimationFrame(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(parent ?? container);
    return () => {
      loading.abort();
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      reader.dispose();
      graph.dispose();
    };
  }, [diagram, images, theme, locale, previewImageLabel]);

  const title = diagram.kind === "mind-map"
    ? getMobileEditorCopy(locale).diagram.mindMap
    : diagram.kind === "architecture"
      ? getMobileEditorCopy(locale).diagram.architecture
      : getMobileEditorCopy(locale).diagram.flowchart;
  return (
    <section className="edgeever-x6-document">
      <div aria-label={title} className="edgeever-x6-diagram" key={diagram.kind} ref={containerRef} role={interactiveImages ? "group" : "img"} />
    </section>
  );
};

const inlineMermaidSvgStyles = (svg: string) => {
  const container = document.createElement("div");
  container.style.cssText = "position:fixed;left:-10000px;top:-10000px;visibility:hidden;";
  container.innerHTML = svg;
  document.body.append(container);

  const root = container.querySelector("svg");
  if (!root) {
    container.remove();
    return svg;
  }

  for (const foreignObject of root.querySelectorAll("foreignObject")) {
    const label = foreignObject.textContent?.replace(/\s+/g, " ").trim();
    if (!label) {
      foreignObject.remove();
      continue;
    }
    const x = Number.parseFloat(foreignObject.getAttribute("x") ?? "0");
    const y = Number.parseFloat(foreignObject.getAttribute("y") ?? "0");
    const width = Number.parseFloat(foreignObject.getAttribute("width") ?? "0");
    const height = Number.parseFloat(foreignObject.getAttribute("height") ?? "0");
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", String(x + width / 2));
    text.setAttribute("y", String(y + height / 2));
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("dominant-baseline", "central");
    text.setAttribute("font-size", "16px");
    text.textContent = label;
    foreignObject.replaceWith(text);
  }

  const properties = [
    "color",
    "fill",
    "fill-opacity",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "opacity",
    "stroke",
    "stroke-dasharray",
    "stroke-dashoffset",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-opacity",
    "stroke-width",
    "text-anchor",
  ] as const;

  for (const element of root.querySelectorAll<SVGElement>("*")) {
    const computed = getComputedStyle(element);
    for (const property of properties) {
      const value = computed.getPropertyValue(property);
      if (value) {
        element.setAttribute(property, value);
      }
    }
  }

  const serialized = new XMLSerializer().serializeToString(root);
  container.remove();
  return serialized;
};

const getEditorScrollContainer = (editor: Editor) =>
  editor.view.dom.closest<HTMLElement>(".edgeever-editor-scroll");

const updateEditorKeyboardInset = (editor: Editor) => {
  const scrollContainer = getEditorScrollContainer(editor);
  if (!scrollContainer) {
    return;
  }
  const visualViewport = window.visualViewport;
  const visibleBottom = visualViewport
    ? visualViewport.offsetTop + visualViewport.height
    : window.innerHeight;
  const keyboardInset = Math.max(0, window.innerHeight - visibleBottom);
  scrollContainer.style.setProperty("--edgeever-keyboard-inset", `${Math.round(keyboardInset)}px`);
};

const scrollEditorPositionIntoView = (
  editor: Editor,
  position: number,
  options: { behavior?: ScrollBehavior; center?: boolean } = {}
) => {
  const scrollContainer = getEditorScrollContainer(editor);
  if (!scrollContainer) {
    return;
  }
  try {
    const containerRect = scrollContainer.getBoundingClientRect();
    const positionRect = editor.view.coordsAtPos(position);
    const visualViewport = window.visualViewport;
    const visibleTop = Math.max(containerRect.top, visualViewport?.offsetTop ?? containerRect.top);
    const visibleBottom = Math.min(
      containerRect.bottom,
      visualViewport ? visualViewport.offsetTop + visualViewport.height : containerRect.bottom
    );
    const padding = 24;
    const isAbove = positionRect.top < visibleTop + padding;
    const isBelow = positionRect.bottom > visibleBottom - padding;
    if (!isAbove && !isBelow) {
      return;
    }
    const targetTop = options.center
      ? scrollContainer.scrollTop + positionRect.top - visibleTop
        - (visibleBottom - visibleTop - Math.max(positionRect.bottom - positionRect.top, 1)) / 2
      : scrollContainer.scrollTop + (isAbove
        ? positionRect.top - visibleTop - padding
        : positionRect.bottom - visibleBottom + padding);
    scrollContainer.scrollTo({
      behavior: options.behavior ?? "auto",
      top: Math.max(0, targetTop),
    });
  } catch {
    // The selection can disappear while content is being replaced. The next
    // selection/viewport update will retry with a valid document position.
  }
};

function LocalTiptapEditorImpl(props: LocalTiptapEditorProps) {
  const isViewer = props.mode === "viewer";
  const [previewHeight, setPreviewHeight] = useState<TableRowHeight>();
  const height = isViewer && props.tableRowHeight ? previewHeight ?? props.tableRowHeight : undefined;
  const heights = props.locale === "zh-CN" ? ["行高", "低", "中等", "高", "超高", "自适应"]
    : props.locale === "zh-TW" ? ["列高", "低", "中等", "高", "超高", "自適應"]
    : ["Row height", "Low", "Medium", "High", "Extra high", "Auto"];
  const isViewerRef = useRef(isViewer);
  isViewerRef.current = isViewer;
  const visualDiagram = useMemo(() => {
    if (props.mode !== "viewer" || !props.visualDiagramJson) return null;
    try {
      return JSON.parse(props.visualDiagramJson) as DiagramDocument;
    } catch {
      return null;
    }
  }, [props.mode, props.mode === "viewer" ? props.visualDiagramJson : undefined]);
  const autoFocus = props.mode === "viewer" ? false : Boolean(props.autoFocus);
  const aiPromptsJson = props.mode === "viewer" ? "[]" : (props.aiPromptsJson ?? "[]");
  const aiPrompts = useMemo(() => {
    try {
      const parsed = JSON.parse(aiPromptsJson) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((prompt): prompt is AiPromptTemplate =>
        Boolean(prompt)
        && typeof prompt === "object"
        && typeof (prompt as Partial<AiPromptTemplate>).id === "string"
        && typeof (prompt as Partial<AiPromptTemplate>).name === "string"
        && typeof (prompt as Partial<AiPromptTemplate>).action === "string");
    } catch {
      return [];
    }
  }, [aiPromptsJson]);
  const startedAtRef = useRef(performance.now());
  const changeTimerRef = useRef<number | null>(null);
  const imageUploadInFlightRef = useRef(false);
  const pendingImageSelectionRef = useRef<{ from: number; to: number } | null>(null);
  const onChangeRef = useRef(props.mode === "viewer" ? undefined : props.onChange);
  const onLoadResourceRef = useRef(props.onLoadResource);
  const onResourcePressRef = useRef(props.onResourcePress);
  const onImagePreviewRef = useRef(props.mode === "viewer" ? props.onImagePreview : undefined);
  const onVideoPreviewRef = useRef(props.mode === "viewer" ? props.onVideoPreview : undefined);
  const onDoublePressRef = useRef(props.mode === "viewer" ? props.onDoublePress : undefined);
  const onTapPressRef = useRef(props.mode === "viewer" ? props.onTapPress : undefined);
  const tapToEditRef = useRef(props.mode === "viewer" && Boolean(props.tapToEdit));
  const onPickImageRef = useRef(props.mode === "viewer" ? undefined : props.onPickImage);
  const onAiRequestRef = useRef(props.mode === "viewer" ? undefined : props.onAiRequest);
  const onAiCancelRef = useRef(props.mode === "viewer" ? undefined : props.onAiCancel);
  const onReadyRef = useRef(props.onReady ?? (async () => undefined));
  const onSearchResultRef = useRef(props.onSearchResult ?? ignoreSearchResult);
  const onOutlineChangeRef = useRef(props.onOutlineChange);
  const onReaderScrollRef = useRef(props.onReaderScroll);
  const onImageExportEventRef = useRef(props.onImageExportEvent);
  const searchStateRef = useRef({ activeIndex: -1, query: "" });
  const outlineItemsRef = useRef<MobileOutlineItem[]>([]);
  const outlineActivePosRef = useRef<number | null>(null);
  const outlineScrollPausedUntilRef = useRef(0);
  const [aiPanel, setAiPanel] = useState<MobileAiPanelState | null>(null);
  const [aiSelectionTrigger, setAiSelectionTrigger] = useState<MobileAiSelectionTriggerPosition | null>(null);
  const [aiSelectionHint, setAiSelectionHint] = useState(false);
  const aiSelectionHintTimerRef = useRef<number | null>(null);
  const [aiUndoFingerprint, setAiUndoFingerprint] = useState<string | null>(null);
  const aiUndoTimerRef = useRef<number | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [slashMenu, setSlashMenu] = useState<{ trigger: MobileSlashTrigger; top: number; placeAbove: boolean } | null>(null);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const dismissedSlashFromRef = useRef<number | null>(null);

  useEffect(() => {
    setAiPanel((current) => {
      if (!current) return current;
      if (current.promptId) {
        const selected = aiPrompts.find((prompt) => prompt.id === current.promptId);
        if (!selected) {
          return {
            ...current,
            action: "custom",
            promptId: null,
            parameterKind: "none",
            resultMode: "both",
            output: "",
            incomplete: null,
            error: getMobileEditorCopy(props.locale).ai.promptMissing,
          };
        }
        return {
          ...current,
          action: selected.action,
          parameterKind: selected.parameterKind,
          resultMode: selected.resultMode,
        };
      }
      if (current.action === "custom" || aiPrompts.length === 0) return current;
      const preferred = aiPrompts.find((prompt) => prompt.seedKey === current.action)
        ?? aiPrompts[0];
      return preferred ? {
        ...current,
        action: preferred.action,
        promptId: preferred.id,
        parameterKind: preferred.parameterKind,
        resultMode: preferred.resultMode,
      } : current;
    });
  }, [aiPrompts, props.locale]);

  onChangeRef.current = props.mode === "viewer" ? undefined : props.onChange;
  onLoadResourceRef.current = props.onLoadResource;
  onResourcePressRef.current = props.onResourcePress;
  onImagePreviewRef.current = props.mode === "viewer" ? props.onImagePreview : undefined;
  onVideoPreviewRef.current = props.mode === "viewer" ? props.onVideoPreview : undefined;
  onDoublePressRef.current = props.mode === "viewer" ? props.onDoublePress : undefined;
  onTapPressRef.current = props.mode === "viewer" ? props.onTapPress : undefined;
  tapToEditRef.current = props.mode === "viewer" && Boolean(props.tapToEdit);
  onPickImageRef.current = props.mode === "viewer" ? undefined : props.onPickImage;
  onAiRequestRef.current = props.mode === "viewer" ? undefined : props.onAiRequest;
  onAiCancelRef.current = props.mode === "viewer" ? undefined : props.onAiCancel;
  onReadyRef.current = props.onReady ?? (async () => undefined);
  onSearchResultRef.current = props.onSearchResult ?? ignoreSearchResult;
  onOutlineChangeRef.current = props.onOutlineChange;
  onReaderScrollRef.current = props.onReaderScroll;
  onImageExportEventRef.current = props.onImageExportEvent;
  const canPreviewImages = Boolean(isViewer && props.onImagePreview);
  const diagramImages = useMemo(() => createMobileDiagramImageBridge(
    (source) => onLoadResourceRef.current(source),
    canPreviewImages ? (payload) => void onImagePreviewRef.current?.(payload) : undefined,
  ), [canPreviewImages]);
  const protectedImageExtension = useMemo(
    () => createProtectedImageExtension(
      props.baseUrl,
      props.locale,
      (source) => onLoadResourceRef.current(source),
      {
        readOnly: () => isViewerRef.current,
        // NodeView binds ⋯ / image taps directly — Android WebView often drops
        // click after pointerdown preventDefault, so PM handleClick is not enough.
        onResourcePress: (targetJson) => onResourcePressRef.current?.(targetJson),
        onImagePreview: (payloadJson) => onImagePreviewRef.current?.(payloadJson),
      }
    ),
    [props.baseUrl, props.locale]
  );
  const diagramViewer = isViewer && Boolean(props.mode === "viewer" && props.visualDiagramNote);
  const mermaidCodeBlockExtension = useMemo(
    () => createMobileCodeBlockExtension(props.locale, props.theme, diagramViewer),
    [diagramViewer, props.locale, props.theme]
  );
  const searchHighlightExtension = useMemo(
    () => Extension.create({
      name: "edgeeverMobileNoteSearchHighlight",
      addProseMirrorPlugins() {
        return [createMobileNoteSearchHighlightPlugin({
          getActiveIndex: () => searchStateRef.current.activeIndex,
          getQuery: () => searchStateRef.current.query,
        })];
      },
    }),
    []
  );

  const editor = useEditor({
    editable: !isViewer,
    // Focus only after the DOM view reports ready. Initial TipTap autofocus plus
    // the Android bridge retry raced each other and could leave the WebView stuck.
    autofocus: false,
    extensions: [
      ...createEdgeEverDocumentExtensions({
        mathematics: createEdgeEverMathematics(),
        starterKit: { codeBlock: false, link: false },
        image: protectedImageExtension,
        gallery: ImageGallery.extend({
          addNodeView() { return createNativeImageGalleryView(() => props.locale); },
        }),
        pdf: false,
        file: false,
        pluginEmbed: false,
        table: { table: { renderWrapper: true } },
      }),
      EdgeEverLink.configure({ openOnClick: false }),
      NativeAttachmentMetadata,
      mermaidCodeBlockExtension,
      searchHighlightExtension,
      ...createNativeUnsupportedContentExtensions(),
      Placeholder.configure({
        placeholder: () => isViewerRef.current ? "" : getMobileEditorPlaceholder(props.locale),
      }),
    ],
    content: prepareNativeEditorContent(
      resolveImageSources(resolveMobileAttachmentContent(props.content), props.baseUrl),
      props.locale,
    ),
    editorProps: {
      attributes: getMobileEditorInputAttributes(
        isViewer ? "edgeever-editor-content edgeever-viewer-content" : "edgeever-editor-content"
      ),
      transformPastedHTML: (html) => wrapDetailsContentHtml(html),
      handleDOMEvents: {
        // Intercept attachment anchors before ProseMirror's later click phase so
        // the embedded file:// WebView never follows relative resource URLs.
        click: (_view, event) => handleMobileResourceEvent(event, onResourcePressRef.current, {
          allowImagePreview: isViewerRef.current,
          allowVideoPreview: isViewerRef.current,
          onImagePreview: onImagePreviewRef.current,
          onVideoPreview: onVideoPreviewRef.current,
        }),
        contextmenu: (_view, event) => handleMobileResourceEvent(event, onResourcePressRef.current, {
          allowImagePreview: false,
          allowVideoPreview: false,
          onImagePreview: onImagePreviewRef.current,
        }),
      },
    },
    onUpdate: ({ editor: activeEditor, transaction }) => {
      if (isViewerRef.current || !onChangeRef.current) {
        return;
      }
      if (transaction.getMeta(TRANSIENT_IMAGE_UPLOAD_META)) {
        return;
      }
      if (changeTimerRef.current !== null) {
        window.clearTimeout(changeTimerRef.current);
      }
      changeTimerRef.current = window.setTimeout(() => {
        changeTimerRef.current = null;
        void onChangeRef.current?.(getPersistableEditorDoc(activeEditor.getJSON() as EditorDoc, props.baseUrl));
      }, CHANGE_IDLE_MS);
    },
  });

  const flush = useCallback(() => {
    if (isViewerRef.current || !editor || editor.isDestroyed || !onChangeRef.current) {
      return;
    }
    if (changeTimerRef.current !== null) {
      window.clearTimeout(changeTimerRef.current);
      changeTimerRef.current = null;
    }
    void onChangeRef.current(getPersistableEditorDoc(editor.getJSON() as EditorDoc, props.baseUrl));
  }, [editor, props.baseUrl]);

  const setContent = useCallback((contentJsonSerialized: DOMValue) => {
    if (!editor || editor.isDestroyed || typeof contentJsonSerialized !== "string") {
      return;
    }
    try {
      const parsed = JSON.parse(contentJsonSerialized) as EditorDoc;
      const next = prepareNativeEditorContent(
        resolveImageSources(resolveMobileAttachmentContent(parsed), props.baseUrl),
        props.locale,
      );
      // Do not focus while replacing content. Callers decide when the editor should
      // take focus and place the caret via focusEnd().
      // This command synchronizes native-owned state (draft restore/template/new
      // composer reset). Callers already own persistence for that state, so an
      // emitted update would create a delayed stale write during screen teardown.
      editor.commands.setContent(next, { emitUpdate: false });
      clearMobileEditorUndoHistory(editor);
    } catch {
      // Ignore malformed payloads from the native bridge.
    }
  }, [editor, props.baseUrl, props.locale]);

  const search = useCallback((query: DOMValue, requestedIndex: DOMValue) => {
    const normalizedQuery = typeof query === "string" ? query : "";
    const matches = editor && !editor.isDestroyed
      ? getMobileNoteSearchMatches(editor.state.doc, normalizedQuery)
      : [];
    const requestedMatchIndex = typeof requestedIndex === "number" ? requestedIndex : 0;
    const index = matches.length > 0
      ? requestedMatchIndex < 0
        ? -1
        : Math.min(Math.max(requestedMatchIndex, 0), matches.length - 1)
      : 0;
    searchStateRef.current = {
      activeIndex: matches.length > 0 ? index : -1,
      query: normalizedQuery,
    };
    const match = index >= 0 ? matches[index] : undefined;
    if (editor && !editor.isDestroyed) {
      if (match) {
        editor.chain().setTextSelection({ from: match.from, to: match.to }).scrollIntoView().run();
        window.requestAnimationFrame(() => {
          scrollEditorPositionIntoView(editor, match.from, { behavior: "smooth", center: true });
        });
      } else {
        editor.view.dispatch(editor.state.tr.setMeta(MOBILE_NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY, true));
      }
    }
    void onSearchResultRef.current(matches.length, index, normalizedQuery);
  }, [editor]);

  const scrollToHeading = useCallback((posValue: DOMValue) => {
    if (!editor || editor.isDestroyed) {
      return;
    }
    const pos = typeof posValue === "number" ? posValue : Number(posValue);
    if (!Number.isFinite(pos) || pos < 0) {
      return;
    }

    const resolveHeadingEl = (): HTMLElement | null => {
      const domNode = editor.view.nodeDOM(pos);
      if (domNode instanceof HTMLElement) return domNode;
      try {
        const domAtPos = editor.view.domAtPos(pos);
        if (domAtPos.node instanceof HTMLElement) return domAtPos.node;
        if (domAtPos.node.parentElement instanceof HTMLElement) return domAtPos.node.parentElement;
      } catch {
        // ignore DOM resolution errors
      }
      return null;
    };

    const headingEl = resolveHeadingEl();
    if (!headingEl) return;

    for (let parent = headingEl.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches('[data-type="details"]:not(.is-open)')) {
        parent.querySelector<HTMLButtonElement>(":scope > button")?.click();
      }
    }

    outlineScrollPausedUntilRef.current = Date.now() + 800;
    outlineActivePosRef.current = pos;
    void onOutlineChangeRef.current?.(JSON.stringify({ items: outlineItemsRef.current, activePos: pos }));

    window.requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      const targetEl = headingEl.isConnected ? headingEl : resolveHeadingEl();
      if (!targetEl) return;
      const scrollContainer = document.querySelector<HTMLElement>(".edgeever-editor-scroll") ?? getEditorScrollContainer(editor);
      if (scrollContainer) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const headingRect = targetEl.getBoundingClientRect();
        const targetTop = Math.max(0, scrollContainer.scrollTop + headingRect.top - containerRect.top - 16);
        scrollContainer.scrollTo({ top: targetTop, behavior: "smooth" });
      } else {
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }, [editor]);

  const replaceAll = useCallback((query: DOMValue, replacement: DOMValue) => {
    const normalizedQuery = typeof query === "string" ? query : "";
    const normalizedReplacement = typeof replacement === "string" ? replacement : "";
    const matches = editor && !editor.isDestroyed
      ? getMobileNoteSearchMatches(editor.state.doc, normalizedQuery)
      : [];
    if (!editor || editor.isDestroyed || matches.length === 0) {
      void onSearchResultRef.current(0, 0, normalizedQuery);
      return;
    }
    editor
      .chain()
      .focus()
      .command(({ tr, dispatch }) => {
        for (const match of [...matches].reverse()) {
          tr.insertText(normalizedReplacement, match.from, match.to);
        }
        dispatch?.(tr);
        return true;
      })
      .run();
    window.requestAnimationFrame(() => search(normalizedQuery, 0));
  }, [editor, search]);

  const beginImageUpload = useCallback((uploadIdValue: DOMValue, previewDataUrlValue: DOMValue) => {
    if (isViewer || !editor || typeof uploadIdValue !== "string" || typeof previewDataUrlValue !== "string") {
      return;
    }
    insertImageUploadPlaceholder(
      editor,
      createMobileImageUploadPlaceholderSource(uploadIdValue),
      getMobileEditorCopy(props.locale).image.uploading,
      previewDataUrlValue,
      pendingImageSelectionRef.current
    );
    // The initial selection is consumed once; subsequent batch images follow
    // the previous placeholder instead of replacing it.
    pendingImageSelectionRef.current = null;
  }, [editor, isViewer, props.locale]);

  const cancelImageUpload = useCallback((uploadIdValue: DOMValue) => {
    if (!editor || typeof uploadIdValue !== "string") {
      return;
    }
    removeImageUploadPlaceholder(editor, createMobileImageUploadPlaceholderSource(uploadIdValue));
  }, [editor]);

  const completeImageUpload = useCallback((uploadIdValue: DOMValue, imageUrlValue: DOMValue, altValue: DOMValue) => {
    if (!editor || typeof uploadIdValue !== "string" || typeof imageUrlValue !== "string") {
      return;
    }
    replaceImageUploadPlaceholder(
      editor,
      uploadIdValue ? createMobileImageUploadPlaceholderSource(uploadIdValue) : "",
      resolveUrl(imageUrlValue, props.baseUrl),
      typeof altValue === "string" ? altValue : ""
    );
  }, [editor, props.baseUrl]);

  const finishImageBatch = useCallback((sources: DOMValue) => {
    if (!editor || !Array.isArray(sources)) return;
    groupUploadedImages(editor, sources.filter((source): source is string => typeof source === "string")
      .map((source) => resolveUrl(source, props.baseUrl)));
  }, [editor, props.baseUrl]);

  const appendAttachment = useCallback((
    attachmentUrlValue: DOMValue,
    filenameValue: DOMValue,
    mimeTypeValue: DOMValue,
    byteSizeValue: DOMValue,
  ) => {
    if (!editor || typeof attachmentUrlValue !== "string" || typeof filenameValue !== "string") {
      return;
    }
    const mimeType = typeof mimeTypeValue === "string" ? mimeTypeValue : "";
    const byteSize = typeof byteSizeValue === "number" || typeof byteSizeValue === "string" ? Number(byteSizeValue) : null;

    editor.chain().focus().insertContent({
      type: "paragraph",
      content: [{
        type: "text",
        text: `${getMobileEditorCopy(props.locale).attachmentPrefix}${filenameValue}`,
        marks: [{
          type: "link",
          attrs: {
            href: resolveUrl(attachmentUrlValue, props.baseUrl),
            target: "_blank",
            class: getMobileAttachmentLinkClass(filenameValue, mimeType),
            attachmentFilename: filenameValue,
            attachmentMimeType: mimeType,
            attachmentByteSize: byteSize !== null && Number.isFinite(byteSize) && byteSize > 0 ? byteSize : null,
          },
        }],
      }],
    }).run();
  }, [editor, props.baseUrl, props.locale]);

  const renameResource = useCallback((targetJsonValue: DOMValue, filenameValue: DOMValue) => {
    if (!editor || typeof targetJsonValue !== "string" || typeof filenameValue !== "string") return;
    const target = parseMobileResourceTarget(targetJsonValue);
    if (!target) return;
    if (target.kind === "image") {
      const match = findMobileImageRange(editor, target.resourceId);
      if (!match) return;
      const imageNode = editor.state.doc.nodeAt(match.pos);
      if (!imageNode) return;
      editor.view.dispatch(editor.state.tr.setNodeMarkup(match.pos, imageNode.type, {
        ...imageNode.attrs,
        alt: filenameValue,
        title: filenameValue,
      }));
      return;
    }
    const range = findMobileAttachmentRange(editor, target.resourceId);
    if (!range) return;
    const linkMark = editor.schema.marks.link?.create({
      ...range.linkAttrs,
      class: getMobileAttachmentLinkClass(filenameValue, null, range.linkAttrs.class),
    });
    if (!linkMark) return;
    editor.view.dispatch(editor.state.tr.replaceWith(
      range.from,
      range.to,
      editor.schema.text(`${getMobileEditorCopy(props.locale).attachmentPrefix}${filenameValue}`, [linkMark])
    ));
  }, [editor, props.locale]);

  const removeResource = useCallback((targetJsonValue: DOMValue) => {
    if (!editor || typeof targetJsonValue !== "string") return;
    const target = parseMobileResourceTarget(targetJsonValue);
    if (!target) return;
    if (target.kind === "image") {
      const match = findMobileImageRange(editor, target.resourceId);
      if (match) editor.view.dispatch(editor.state.tr.delete(match.pos, match.pos + match.nodeSize));
      return;
    }
    const range = findMobileAttachmentRange(editor, target.resourceId);
    if (!range) return;
    const resolved = editor.state.doc.resolve(range.from);
    let from = range.from;
    let to = range.to;
    for (let depth = resolved.depth; depth > 0; depth -= 1) {
      const node = resolved.node(depth);
      if (node.type.name !== "paragraph") continue;
      const nodeFrom = resolved.before(depth);
      if (range.from === nodeFrom + 1 && range.to === nodeFrom + node.nodeSize - 1) {
        from = nodeFrom;
        to = nodeFrom + node.nodeSize;
      }
      break;
    }
    editor.view.dispatch(editor.state.tr.delete(from, to));
  }, [editor]);

  const openAiForSelection = useCallback(() => {
    if (isViewer || !editor || editor.isDestroyed || !onAiRequestRef.current) return false;
    const sourceRange = getMobileAiSourceRange(editor.state.selection, editor.state.doc.content.size);
    if (!sourceRange) return false;
    const { from: sourceFrom, to: sourceTo, wholeNote } = sourceRange;
    const richSelection = wholeNote
      ? null
      : getRichTextAiSelectionContext(editor.state.doc, editor.state.selection);
    if (!wholeNote && !richSelection) return false;
    const from = richSelection?.from ?? sourceFrom;
    const to = richSelection?.to ?? sourceTo;
    const markdown = richSelection?.contentMarkdown ?? docToMarkdown(getPersistableEditorDoc({
      type: "doc",
      content: editor.state.doc.slice(from, to).content.toJSON(),
    } as EditorDoc, props.baseUrl)).trim();
    if (!markdown) return false;
    const resolved = resolveAiAssistantOpenAction({
      hasSelection: !wholeNote,
      preference: readStoredAiAssistantLastActionPreference(wholeNote ? "wholeNote" : "selected"),
      prompts: aiPrompts,
    });
    const preferredPrompt = resolved.selectedPromptId
      ? aiPrompts.find((prompt) => prompt.id === resolved.selectedPromptId) ?? null
      : null;
    const initialAction = preferredPrompt?.action ?? resolved.action;
    setAiPanel({
      selection: {
        from,
        to,
        wholeNote,
        isInline: richSelection?.isInline ?? false,
        markdown,
        documentFingerprint: getAiDocumentFingerprint(getPersistableEditorDoc(editor.getJSON() as EditorDoc, props.baseUrl)),
      },
      action: initialAction,
      promptId: preferredPrompt?.id ?? null,
      parameterKind: preferredPrompt?.parameterKind ?? fallbackPromptParameterKind(initialAction),
      resultMode: preferredPrompt?.resultMode ?? fallbackPromptResultMode(initialAction),
      targetLanguage: resolved.targetLanguage ?? getDefaultAiTargetLanguage(props.locale),
      tone: resolved.tone ?? "professional",
      customInstruction: "",
      refineInstruction: "",
      output: "",
      incomplete: null,
      error: null,
      generating: false,
      requestId: null,
    });
    editor.commands.blur();
    return true;
  }, [aiPrompts, editor, isViewer, props.baseUrl, props.locale]);

  const closeAiPanel = useCallback(() => {
    if (!aiPanel || !editor) return;
    if (aiPanel.requestId) void (onAiCancelRef.current ?? ignoreAiRequest)(aiPanel.requestId);
    const { from, to } = aiPanel.selection;
    setAiPanel(null);
    window.requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      if (aiPanel.selection.wholeNote) {
        editor.chain().focus().selectAll().run();
      } else {
        editor.chain().focus().setTextSelection({ from, to }).run();
      }
    });
  }, [aiPanel, editor]);

  const runAiSelectionRequest = useCallback((refinement?: string) => {
    if (!aiPanel || !onAiRequestRef.current) return;
    const instruction = refinement?.trim();
    const requestId = globalThis.crypto?.randomUUID?.() ?? `ai-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const source = instruction ? aiPanel.output : aiPanel.selection.markdown;
    const action = instruction ? "custom" : aiPanel.action;
    const promptId = instruction ? null : aiPanel.promptId;
    setAiPanel((current) => current ? {
      ...current,
      output: "",
      incomplete: "interrupted",
      progress: null,
      incompleteParts: [],
      error: null,
      generating: true,
      requestId,
      refineInstruction: instruction ? "" : current.refineInstruction,
    } : current);
    void onAiRequestRef.current(JSON.stringify({
      requestId,
      action,
      locale: props.locale,
      ...(promptId ? { promptId } : {}),
      contentMarkdown: source,
      ...(aiPanel.parameterKind === "target-language" && !instruction ? { targetLanguage: aiPanel.targetLanguage } : {}),
      ...(aiPanel.parameterKind === "tone" && !instruction ? { tone: aiPanel.tone } : {}),
      ...(!promptId && action === "custom" ? { instruction: instruction ?? aiPanel.customInstruction.trim() } : {}),
    })).catch((requestError) => {
      setAiPanel((current) => current?.requestId === requestId ? {
        ...current,
        generating: false,
        requestId: null,
        incomplete: current.incomplete === "stopped" ? "stopped" : "interrupted",
        error: requestError instanceof Error ? requestError.message : getMobileEditorCopy(props.locale).ai.generationFailed,
      } : current);
    });
  }, [aiPanel, props.locale]);

  const pushAiStreamEvent = useCallback((payloadJsonValue: DOMValue) => {
    if (typeof payloadJsonValue !== "string") return;
    try {
      const payload = JSON.parse(payloadJsonValue) as MobileAiBridgePayload;
      if (!payload.requestId || !payload.event) return;
      setAiPanel((current) => {
        if (!current || current.requestId !== payload.requestId) return current;
        if (payload.event.type === "text-delta") {
          return { ...current, output: current.output + payload.event.text };
        }
        if (payload.event.type === "text-reset") {
          return { ...current, output: payload.event.text };
        }
        if (payload.event.type === "progress") {
          return { ...current, progress: { part: payload.event.part, parts: payload.event.parts } };
        }
        if (payload.event.type === "error") {
          // Text that arrived before the error stays an incomplete draft.
          return {
            ...current,
            generating: false,
            requestId: null,
            incomplete: "interrupted",
            // An interrupted stream is explained by the incomplete notice instead.
            error: payload.event.code === "ai_stream_interrupted" ? null : payload.event.message,
          };
        }
        if (payload.event.type === "finish") {
          const incompleteParts = payload.event.incompleteParts ?? [];
          return {
            ...current,
            generating: false,
            requestId: null,
            progress: null,
            incompleteParts,
            incomplete: payload.event.truncated || incompleteParts.length ? "truncated" : null,
          };
        }
        return current;
      });
    } catch {
      // Ignore malformed native bridge payloads.
    }
  }, []);

  const stopAiSelectionRequest = useCallback(() => {
    if (!aiPanel?.requestId) return;
    void (onAiCancelRef.current ?? ignoreAiRequest)(aiPanel.requestId);
    setAiPanel((current) => current ? {
      ...current,
      generating: false,
      requestId: null,
      incomplete: current.output ? "stopped" : null,
    } : current);
  }, [aiPanel?.requestId]);

  const applyAiSelectionDraft = useCallback((mode: "append" | "replace") => {
    if (!aiPanel?.output || !editor || editor.isDestroyed) return;
    const currentDocument = getPersistableEditorDoc(editor.getJSON() as EditorDoc, props.baseUrl);
    if (!isAiSelectionSnapshotCurrent(aiPanel.selection, currentDocument, editor.state.doc.content.size)) {
      setAiPanel((current) => current ? {
        ...current,
        error: getMobileEditorCopy(props.locale).ai.selectionExpired,
      } : current);
      return;
    }
    if (mode === "append" && aiPanel.resultMode === "replace") return;
    if (mode === "replace" && aiPanel.resultMode === "append") return;
    if (mode === "replace" && aiPanel.incomplete) return;
    const replacementDraft = mode === "replace"
      ? normalizeAiSelectionReplacement(aiPanel.output)
      : aiPanel.output;
    if (!replacementDraft) return;
    const replacementDoc = mode === "replace"
      ? { type: "doc", content: getRichTextAiSelectionReplacement(replacementDraft, aiPanel.selection.isInline) } as EditorDoc
      : markdownToDoc(replacementDraft);
    const parsed = resolveImageSources(replacementDoc, props.baseUrl);
    const content = parsed.content ?? [];
    const range = mode === "append"
      ? { from: aiPanel.selection.to, to: aiPanel.selection.to }
      : { from: aiPanel.selection.from, to: aiPanel.selection.to };
    editor.chain().focus().insertContentAt(range, content).run();
    setAiUndoFingerprint(getAiDocumentFingerprint(getPersistableEditorDoc(editor.getJSON() as EditorDoc, props.baseUrl)));
    if (aiUndoTimerRef.current !== null) window.clearTimeout(aiUndoTimerRef.current);
    aiUndoTimerRef.current = window.setTimeout(() => {
      aiUndoTimerRef.current = null;
      setAiUndoFingerprint(null);
    }, 6500);
    setAiPanel(null);
  }, [aiPanel, editor, props.baseUrl, props.locale]);

  const undoAiSelectionDraft = useCallback(() => {
    if (!aiUndoFingerprint || !editor || editor.isDestroyed) return;
    const currentFingerprint = getAiDocumentFingerprint(getPersistableEditorDoc(editor.getJSON() as EditorDoc, props.baseUrl));
    if (currentFingerprint === aiUndoFingerprint) editor.chain().focus().undo().run();
    setAiUndoFingerprint(null);
    if (aiUndoTimerRef.current !== null) {
      window.clearTimeout(aiUndoTimerRef.current);
      aiUndoTimerRef.current = null;
    }
  }, [aiUndoFingerprint, editor, props.baseUrl]);

  const exportImage = useCallback((requestJsonValue: DOMValue) => {
    if (typeof requestJsonValue !== "string" || !editor || editor.isDestroyed || !onImageExportEventRef.current) return;

    let request: ImageExportRequest;
    try {
      request = JSON.parse(requestJsonValue) as ImageExportRequest;
      if (!request.requestId || (request.format !== "png" && request.format !== "jpeg")) return;
    } catch {
      return;
    }

    const notify = (payload: Record<string, unknown>) =>
      onImageExportEventRef.current?.(JSON.stringify({ requestId: request.requestId, ...payload }));
    const exportStartedAt = performance.now();
    const reportProgress = (stage: "prepare" | "render" | "transfer") => {
      void Promise.resolve(notify({ type: "progress", stage, elapsedMs: Math.round(performance.now() - exportStartedAt) })).catch(() => {});
    };
    const missingImagePlaceholder = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";

    void (async () => {
      reportProgress("prepare");
      const resolvedTheme = resolveTheme(request.background, request.theme);
      const fontStyle = request.fontStyle ?? "auto";
      const fontSize = request.fontSize ?? "lg";
      const cardWidth = request.cardWidth ?? "wide";
      const targetWidth = NOTE_IMAGE_CARD_WIDTH_PIXELS[cardWidth] || NOTE_IMAGE_CARD_WIDTH_PIXELS.wide;
      const themeCfg = NOTE_IMAGE_THEMES[resolvedTheme] || NOTE_IMAGE_THEMES.aurora;

      const editorClone = editor.view.dom.cloneNode(true) as HTMLElement;
      editorClone.removeAttribute("contenteditable");
      editorClone.querySelectorAll("button, [contenteditable='true']").forEach((element) => {
        element.removeAttribute("contenteditable");
        if (element instanceof HTMLButtonElement) element.remove();
      });

      prepareNoteImageContent(editorClone);
      const bodyHtml = editorClone.innerHTML;

      const host = document.createElement("div");
      host.style.cssText = `position:fixed;left:-100000px;top:0;width:${targetWidth}px;pointer-events:none;`;
      const style = document.createElement("style");
      style.textContent = generateCardCss({ theme: resolvedTheme, fontStyle, fontSize, cardWidth });

      const cardMarkup = buildNoteImageCardMarkup({
        title: request.title || request.fallbackTitle,
        notebook: request.notebook,
        tags: request.tags,
        updatedAt: request.updatedAt,
        bodyHtml,
        theme: resolvedTheme,
        fontStyle,
        showTitle: request.showTitle ?? false,
        showNotebook: request.showNotebook ?? false,
        showTags: request.showTags ?? false,
        showUpdatedAt: request.showUpdatedAt ?? true,
        showBranding: request.branding ?? true,
      });

      host.appendChild(style);
      host.insertAdjacentHTML("beforeend", cardMarkup);
      const documentRoot = host.lastElementChild as HTMLElement;
      documentRoot.style.width = `${targetWidth}px`;
      documentRoot.style.maxWidth = "none";
      documentRoot.style.margin = "0";

      document.body.appendChild(host);

      try {
        await notify({ type: "font-status", status: "loading" });
        const assets = await prepareNoteImageAssets({ theme: resolvedTheme, fontStyle, text: [request.title, request.notebook, ...(request.tags || []), request.updatedAt, bodyHtml].join(" "), urls: noteImageAssetUrls });
        await notify({ type: "font-status", status: assets.fontFallback ? "fallback" : "ready" });
        void assets.fontsReady?.then(() => notify({ type: "fonts-ready" }), () => {}).catch(() => {});
        style.textContent = assets.css + generateCardCss({ theme: resolvedTheme, fontStyle, fontSize, cardWidth });
        const images = Array.from(documentRoot.querySelectorAll<HTMLImageElement>("img"));
        await Promise.race([
          Promise.all([
            document.fonts?.ready,
            ...images.map(async (image) => {
              if (image.complete) return;
              try { await image.decode(); } catch { /* Export the readable remainder. */ }
            }),
          ]),
          new Promise<void>((resolve) => window.setTimeout(resolve, 8_000)),
        ]);
        const exportedImages = Array.from(
          documentRoot.querySelectorAll<HTMLImageElement>(".edgeever-card-body img"),
        );
        const failedImages = exportedImages.filter((image) => !image.complete || image.naturalWidth === 0).length;
        const totalHeight = Math.max(1, Math.ceil(documentRoot.getBoundingClientRect().height));
        const renderPlan = planMobileNoteImageRender(targetWidth, totalHeight);
        let embedFailedImages = 0;
        let captureRoot = documentRoot;
        let captureWrapper: HTMLDivElement | null = null;
        if (renderPlan.sourceScale < 1) {
          const wrapper = document.createElement("div");
          wrapper.style.cssText = `position:relative;width:${renderPlan.sourceWidth}px;height:${renderPlan.sourceHeight}px;overflow:hidden;`;
          documentRoot.replaceWith(wrapper);
          wrapper.appendChild(documentRoot);
          documentRoot.style.transform = `scale(${renderPlan.sourceScale})`;
          documentRoot.style.transformOrigin = "top left";
          captureRoot = wrapper;
          captureWrapper = wrapper;
        }
        const backgroundColor = NOTE_IMAGE_BACKGROUND_COLORS[resolvedTheme] || themeCfg.canvasBg;

        reportProgress("render");
        const renderCanvas = (root: HTMLElement, width: number, height: number) => toCanvas(root, {
          backgroundColor,
          cacheBust: false,
          height,
          imagePlaceholder: missingImagePlaceholder,
          onImageErrorHandler: (event) => {
            embedFailedImages += 1;
            if (event instanceof Event && event.target instanceof HTMLImageElement) {
              event.target.src = missingImagePlaceholder;
            }
          },
          pixelRatio: renderPlan.pixelRatio,
          fontEmbedCSS: assets.fontCss,
          width,
        });
        let canvas: HTMLCanvasElement;
        try {
          canvas = await renderCanvas(captureRoot, renderPlan.sourceWidth, renderPlan.sourceHeight);
        } catch {
          // Android WebView can reject a large SVG image without an Error message.
          // Try a smaller source once while keeping the entire card visible.
          const retryScale = renderPlan.sourceScale * 0.75;
          const retryWidth = Math.max(1, Math.floor(targetWidth * retryScale));
          const retryHeight = Math.max(1, Math.floor(totalHeight * retryScale));
          if (retryScale < 0.5) throw new Error("NOTE_IMAGE_RENDER_FAILED");
          if (!captureWrapper) {
            captureWrapper = document.createElement("div");
            documentRoot.replaceWith(captureWrapper);
            captureWrapper.appendChild(documentRoot);
          }
          captureWrapper.style.cssText = `position:relative;width:${retryWidth}px;height:${retryHeight}px;overflow:hidden;`;
          documentRoot.style.transform = `scale(${retryScale})`;
          documentRoot.style.transformOrigin = "top left";
          try {
            canvas = await renderCanvas(captureWrapper, retryWidth, retryHeight);
          } catch {
            throw new Error("NOTE_IMAGE_RENDER_FAILED");
          }
        }
        const extension = request.format === "jpeg" ? "jpg" : "png";
        const basename = buildImageExportBasename(request.title, request.fallbackTitle);
        const filename = `${basename}.${extension}`;
        const mimeType = request.format === "jpeg" ? "image/jpeg" : "image/png";
        // Android WebView can take many seconds to return canvas.toBlob for a
        // long note. This encodes promptly and gives the bridge base64 directly.
        const dataUrl = canvas.toDataURL(mimeType, request.format === "jpeg" ? 0.92 : 1);
        const dataUrlPrefix = `data:${mimeType};base64,`;
        if (!dataUrl.startsWith(dataUrlPrefix)) throw new Error("Image renderer returned an empty file");
        const base64 = dataUrl.slice(dataUrlPrefix.length);

        reportProgress("transfer");
        const chunkChars = (IMAGE_EXPORT_CHUNK_BYTES / 3) * 4;
        for (let offset = 0; offset < base64.length; offset += chunkChars) {
          await notify({ type: "chunk", chunk: base64.slice(offset, offset + chunkChars) });
        }
        await notify({
          type: "complete",
          fontFallback: assets.fontFallback,
          filename,
          mimeType,
          width: canvas.width,
          height: canvas.height,
          totalImages: exportedImages.length,
          failedImages: Math.min(exportedImages.length, failedImages + embedFailedImages),
        });
      } catch (error) {
        await notify({ type: "error", message: error instanceof Error ? error.message : "Image export failed" });
      } finally {
        host.remove();
      }
    })().catch((error: unknown) => {
      void notify({ type: "error", message: error instanceof Error ? error.message : "Image export failed" });
    });
  }, [editor]);

  useDOMImperativeHandle(
    props.ref,
    () => ({
      beginImageUpload,
      cancelImageUpload,
      completeImageUpload,
      finishImageBatch,
      appendAttachment,
      setContent,
      flush,
      focusEnd: () => {
        if (!isViewer && editor && !editor.isDestroyed) {
          editor.commands.focus("end");
          window.requestAnimationFrame(() => {
            scrollEditorPositionIntoView(editor, editor.state.selection.head);
          });
        }
      },
      removeResource,
      renameResource,
      replaceAll,
      search,
      scrollToHeading,
      pushAiStreamEvent,
      exportImage,
    }),
    [appendAttachment, beginImageUpload, cancelImageUpload, completeImageUpload, finishImageBatch, editor, exportImage, flush, isViewer, pushAiStreamEvent, removeResource, renameResource, replaceAll, scrollToHeading, search, setContent]
  );

  useEffect(() => {
    if (!editor || editor.isDestroyed) {
      return;
    }
    editor.setEditable(!isViewer);
    editor.view.dom.classList.toggle("edgeever-viewer-content", isViewer);
  }, [editor, isViewer]);

  useEffect(() => {
    if (!editor) {
      return;
    }

    void onReadyRef.current(Math.round(performance.now() - startedAtRef.current));
    const handlePageHide = () => flush();
    const handleBlur = () => {
      if (changeTimerRef.current !== null) {
        flush();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (changeTimerRef.current !== null) {
        window.clearTimeout(changeTimerRef.current);
      }
      if (aiSelectionHintTimerRef.current !== null) {
        window.clearTimeout(aiSelectionHintTimerRef.current);
      }
      if (aiUndoTimerRef.current !== null) {
        window.clearTimeout(aiUndoTimerRef.current);
      }
    };
  }, [editor, flush]);

  const parsedInitialBodyTarget = useMemo<MobileViewerBodyFocusTarget | null>(() => {
    if (!props.initialBodyTargetJson) {
      return null;
    }
    try {
      const parsed = JSON.parse(props.initialBodyTargetJson) as Partial<MobileViewerBodyFocusTarget>;
      if (typeof parsed?.pos === "number" && Number.isFinite(parsed.pos)) {
        return {
          pos: parsed.pos,
          textOffset: typeof parsed.textOffset === "number" && Number.isFinite(parsed.textOffset) ? parsed.textOffset : 0,
          viewportOffsetY: typeof parsed.viewportOffsetY === "number" && Number.isFinite(parsed.viewportOffsetY) ? parsed.viewportOffsetY : undefined,
          scrollTop: typeof parsed.scrollTop === "number" && Number.isFinite(parsed.scrollTop) ? parsed.scrollTop : undefined,
        };
      }
    } catch {
      // Ignore malformed body focus target payloads.
    }
    return null;
  }, [props.initialBodyTargetJson]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || isViewer || !autoFocus) {
      return;
    }
    const focusAtTarget = (isRetry: boolean) => {
      if (editor.isDestroyed) {
        return;
      }
      if (!editor.isEditable) {
        editor.setEditable(true);
      }
      if (parsedInitialBodyTarget) {
        if (isRetry && editor.isFocused) {
          scrollEditorPositionIntoView(editor, editor.state.selection.head);
          return;
        }
        const targetPos = resolveEditorFocusPosition(editor, parsedInitialBodyTarget);
        editor.commands.focus(targetPos, { scrollIntoView: false });
        window.requestAnimationFrame(() => {
          if (!editor.isDestroyed) {
            scrollEditorPositionIntoView(editor, editor.state.selection.head);
          }
        });
        return;
      }
      if (!isRetry || !editor.isFocused) {
        editor.commands.focus("end");
      }
    };
    const focusFrame = window.requestAnimationFrame(() => focusAtTarget(false));
    // The DOM view can report ready one bridge turn before Android attaches
    // its input connection. Keep the HTML selection ready for the native IME
    // handoff without delaying the editor's first visible frame.
    const focusRetry = window.setTimeout(() => focusAtTarget(true), 120);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.clearTimeout(focusRetry);
    };
  }, [autoFocus, editor, isViewer, parsedInitialBodyTarget]);

  // Keep the viewer in sync when the parent swaps memo content.
  useEffect(() => {
    if (!editor || editor.isDestroyed || !isViewer) {
      return;
    }
    const next = prepareNativeEditorContent(
      resolveImageSources(resolveMobileAttachmentContent(props.content), props.baseUrl),
      props.locale,
    );
    const current = JSON.stringify(editor.getJSON());
    const incoming = JSON.stringify(next);
    if (current !== incoming) {
      editor.commands.setContent(next, { emitUpdate: false });
      clearMobileEditorUndoHistory(editor);
    }
  }, [editor, isViewer, props.baseUrl, props.content, props.locale]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || isViewer) {
      return;
    }

    let scrollFrame = 0;
    let triggerFrame = 0;
    let settledScrollTimer: number | null = null;
    const scrollContainer = getEditorScrollContainer(editor);
    const updateAiSelectionTrigger = () => {
      if (!onAiRequestRef.current || editor.isDestroyed) {
        setAiSelectionTrigger(null);
        return;
      }
      const { empty, from, to } = editor.state.selection;
      if (empty || from >= to || !editor.state.doc.textBetween(from, to, " ").trim()) {
        setAiSelectionTrigger(null);
        return;
      }
      const shell = editor.view.dom.closest<HTMLElement>(".edgeever-editor-shell");
      if (!shell || !scrollContainer) {
        setAiSelectionTrigger(null);
        return;
      }
      try {
        const shellRect = shell.getBoundingClientRect();
        const containerRect = scrollContainer.getBoundingClientRect();
        const viewport = window.visualViewport;
        const next = resolveMobileAiSelectionTriggerPosition({
          selectionStart: editor.view.coordsAtPos(from),
          selectionEnd: editor.view.coordsAtPos(to),
          shell: shellRect,
          visibleBounds: {
            top: Math.max(containerRect.top, viewport?.offsetTop ?? containerRect.top),
            bottom: Math.min(
              containerRect.bottom,
              viewport ? viewport.offsetTop + viewport.height : containerRect.bottom,
            ),
          },
        });
        setAiSelectionTrigger((current) => current?.left === next.left && current.top === next.top ? current : next);
      } catch {
        setAiSelectionTrigger(null);
      }
    };
    const scheduleAiSelectionTriggerUpdate = () => {
      window.cancelAnimationFrame(triggerFrame);
      triggerFrame = window.requestAnimationFrame(updateAiSelectionTrigger);
    };
    const ensureSelectionVisible = () => {
      updateEditorKeyboardInset(editor);
      scheduleAiSelectionTriggerUpdate();
      window.cancelAnimationFrame(scrollFrame);
      scrollFrame = window.requestAnimationFrame(() => {
        if (!editor.isDestroyed && editor.isFocused) {
          scrollEditorPositionIntoView(editor, editor.state.selection.head);
        }
      });
      if (settledScrollTimer !== null) {
        window.clearTimeout(settledScrollTimer);
      }
      // Android IMEs animate the visible viewport after focus. Recheck once the
      // animation settles so the last line stays above the keyboard.
      settledScrollTimer = window.setTimeout(() => {
        settledScrollTimer = null;
        if (!editor.isDestroyed && editor.isFocused) {
          updateEditorKeyboardInset(editor);
          scrollEditorPositionIntoView(editor, editor.state.selection.head);
        }
      }, 180);
    };

    const handleSelectionUpdate = () => {
      scheduleAiSelectionTriggerUpdate();
      if (editor.isFocused) {
        ensureSelectionVisible();
      }
    };
    const visualViewport = window.visualViewport;
    window.addEventListener("resize", ensureSelectionVisible);
    visualViewport?.addEventListener("resize", ensureSelectionVisible);
    visualViewport?.addEventListener("scroll", ensureSelectionVisible);
    scrollContainer?.addEventListener("scroll", scheduleAiSelectionTriggerUpdate, { passive: true });
    editor.on("focus", ensureSelectionVisible);
    editor.on("selectionUpdate", handleSelectionUpdate);
    updateEditorKeyboardInset(editor);
    scheduleAiSelectionTriggerUpdate();

    return () => {
      window.cancelAnimationFrame(scrollFrame);
      window.cancelAnimationFrame(triggerFrame);
      if (settledScrollTimer !== null) {
        window.clearTimeout(settledScrollTimer);
      }
      window.removeEventListener("resize", ensureSelectionVisible);
      visualViewport?.removeEventListener("resize", ensureSelectionVisible);
      visualViewport?.removeEventListener("scroll", ensureSelectionVisible);
      scrollContainer?.removeEventListener("scroll", scheduleAiSelectionTriggerUpdate);
      editor.off("focus", ensureSelectionVisible);
      editor.off("selectionUpdate", handleSelectionUpdate);
    };
  }, [editor, isViewer]);

  useEffect(() => {
    if (!editor || !isViewer) return;
    const scrollContainer = document.querySelector<HTMLElement>(".edgeever-editor-scroll");
    if (!scrollContainer) return;

    const detachScroll = attachMobileReaderScroll(scrollContainer, (collapsed) => {
      void onReaderScrollRef.current?.(collapsed);
    });

    if (visualDiagram) {
      return detachScroll;
    }

    let touchGesture: {
      startX: number;
      startY: number;
      startTime: number;
      moved: boolean;
      multiTouch: boolean;
    } | null = null;

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        touchGesture = { startX: 0, startY: 0, startTime: Date.now(), moved: true, multiTouch: true };
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      touchGesture = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        moved: false,
        multiTouch: false,
      };
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!touchGesture) return;
      if (event.touches.length > 1) {
        touchGesture.multiTouch = true;
        touchGesture.moved = true;
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      if (Math.hypot(touch.clientX - touchGesture.startX, touch.clientY - touchGesture.startY) > VIEWER_TAP_MAX_MOVE_PX) {
        touchGesture.moved = true;
      }
    };

    const handleTouchCancel = () => {
      touchGesture = null;
    };

    const handleClick = (event: MouseEvent) => {
      const gesture = touchGesture;
      touchGesture = null;
      if (!isViewerRef.current || !tapToEditRef.current || !onTapPressRef.current || event.defaultPrevented) {
        return;
      }
      if (gesture) {
        const validTap = !gesture.moved
          && !gesture.multiTouch
          && isViewerTapWithinThreshold({
            startX: gesture.startX,
            startY: gesture.startY,
            endX: event.clientX,
            endY: event.clientY,
            durationMs: Date.now() - gesture.startTime,
          });
        if (!validTap) return;
      }
      if (isInteractiveViewerBodyTarget(event.target)) {
        return;
      }
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().length > 0) {
        return;
      }
      const target = resolveViewerBodyCursorTarget(editor, {
        clientX: event.clientX,
        clientY: event.clientY,
        scrollContainer,
      });
      event.preventDefault();
      event.stopPropagation();
      void onTapPressRef.current(JSON.stringify(target));
    };

    const handleDoubleClick = (event: MouseEvent) => {
      if (!isViewerRef.current || tapToEditRef.current || !onDoublePressRef.current || event.defaultPrevented) {
        return;
      }
      if (isInteractiveViewerBodyTarget(event.target)) {
        return;
      }
      const target = resolveViewerBodyCursorTarget(editor, {
        clientX: event.clientX,
        clientY: event.clientY,
        scrollContainer,
      });
      event.preventDefault();
      event.stopPropagation();
      void onDoublePressRef.current(JSON.stringify(target));
    };

    scrollContainer.addEventListener("touchstart", handleTouchStart, { passive: true });
    scrollContainer.addEventListener("touchmove", handleTouchMove, { passive: true });
    scrollContainer.addEventListener("touchcancel", handleTouchCancel, { passive: true });
    scrollContainer.addEventListener("click", handleClick);
    scrollContainer.addEventListener("dblclick", handleDoubleClick);

    return () => {
      detachScroll();
      scrollContainer.removeEventListener("touchstart", handleTouchStart);
      scrollContainer.removeEventListener("touchmove", handleTouchMove);
      scrollContainer.removeEventListener("touchcancel", handleTouchCancel);
      scrollContainer.removeEventListener("click", handleClick);
      scrollContainer.removeEventListener("dblclick", handleDoubleClick);
    };
  }, [editor, isViewer, visualDiagram]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || !isViewer || visualDiagram) {
      if (outlineItemsRef.current.length > 0 || outlineActivePosRef.current !== null) {
        outlineItemsRef.current = [];
        outlineActivePosRef.current = null;
        void onOutlineChangeRef.current?.(JSON.stringify({ items: [], activePos: null }));
      }
      return;
    }

    const collectItems = (): MobileOutlineItem[] => {
      const next: MobileOutlineItem[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name !== "heading") return;
        const text = node.textContent.trim();
        if (!text) return;
        next.push({ level: Number(node.attrs.level) || 1, pos, text });
      });
      return next;
    };

    const scrollContainer = document.querySelector<HTMLElement>(".edgeever-editor-scroll") ?? getEditorScrollContainer(editor);
    let headingElements: Array<HTMLElement | null> = [];
    let frameId: number | null = null;

    const computeActivePos = (items: readonly MobileOutlineItem[]): number | null => {
      if (items.length === 0) return null;
      if (!scrollContainer) return items[0]?.pos ?? null;
      const threshold = scrollContainer.getBoundingClientRect().top + 96;
      const active = findActiveMobileOutlineItem(
        items,
        (item, index) => {
          let element = headingElements[index];
          if (!element || !element.isConnected) {
            const domNode = editor.view.nodeDOM(item.pos);
            element = domNode instanceof HTMLElement ? domNode : null;
            headingElements[index] = element;
          }
          if (!element || element.getClientRects().length === 0) return null;
          return element.getBoundingClientRect().top;
        },
        threshold,
      );
      return active?.pos ?? items[0]?.pos ?? null;
    };

    const syncOutline = (forceEmit = false) => {
      if (editor.isDestroyed) return;
      const nextItems = collectItems();
      const itemsChanged = !areMobileOutlineItemsEqual(outlineItemsRef.current, nextItems);
      if (itemsChanged) {
        outlineItemsRef.current = nextItems;
        headingElements = Array.from({ length: nextItems.length }, () => null);
      }
      const nextActivePos = Date.now() < outlineScrollPausedUntilRef.current && !itemsChanged
        ? outlineActivePosRef.current
        : computeActivePos(nextItems);
      const activeChanged = outlineActivePosRef.current !== nextActivePos;
      if (itemsChanged || activeChanged || forceEmit) {
        outlineActivePosRef.current = nextActivePos;
        void onOutlineChangeRef.current?.(JSON.stringify({ items: nextItems, activePos: nextActivePos }));
      }
    };

    const handleScroll = () => {
      if (frameId !== null) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        if (editor.isDestroyed || Date.now() < outlineScrollPausedUntilRef.current) return;
        const items = outlineItemsRef.current;
        if (items.length === 0) return;
        const nextActivePos = computeActivePos(items);
        if (nextActivePos !== outlineActivePosRef.current) {
          outlineActivePosRef.current = nextActivePos;
          void onOutlineChangeRef.current?.(JSON.stringify({ items, activePos: nextActivePos }));
        }
      });
    };

    const handleUpdate = () => syncOutline(false);
    syncOutline(true);
    editor.on("update", handleUpdate);
    scrollContainer?.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      editor.off("update", handleUpdate);
      scrollContainer?.removeEventListener("scroll", handleScroll);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, [editor, isViewer, visualDiagram]);

  const toolbarState = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => getMobileEditorToolbarActiveState(activeEditor),
  });
  const historyState = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => {
      if (!activeEditor) return 0;
      const available = (command: "undo" | "redo") => {
        try {
          return activeEditor.can().chain().focus()[command]().run();
        } catch {
          return false;
        }
      };
      return (available("undo") ? 1 : 0) | (available("redo") ? 2 : 0);
    },
  });
  const requestOpenAiForSelection = () => {
    if (openAiForSelection()) {
      setAiSelectionHint(false);
      if (aiSelectionHintTimerRef.current !== null) {
        window.clearTimeout(aiSelectionHintTimerRef.current);
        aiSelectionHintTimerRef.current = null;
      }
      return;
    }
    setAiSelectionHint(true);
    if (aiSelectionHintTimerRef.current !== null) window.clearTimeout(aiSelectionHintTimerRef.current);
    aiSelectionHintTimerRef.current = window.setTimeout(() => {
      aiSelectionHintTimerRef.current = null;
      setAiSelectionHint(false);
    }, 2200);
  };

  const insertImage = async () => {
    if (isViewer || !editor || imageUploadInFlightRef.current || !onPickImageRef.current) {
      return;
    }

    imageUploadInFlightRef.current = true;
    pendingImageSelectionRef.current = {
      from: editor.state.selection.from,
      to: editor.state.selection.to,
    };

    try {
      await onPickImageRef.current();
    } finally {
      pendingImageSelectionRef.current = null;
      imageUploadInFlightRef.current = false;
    }
  };

  const slashItems = useMemo(
    () => (slashMenu ? filterMobileSlashCommands(slashMenu.trigger.query, props.locale) : []),
    [props.locale, slashMenu],
  );
  const slashMenuRef = useRef(slashMenu);
  slashMenuRef.current = slashMenu;
  const slashItemsRef = useRef(slashItems);
  slashItemsRef.current = slashItems;
  const slashSelectedIndexRef = useRef(slashSelectedIndex);
  slashSelectedIndexRef.current = slashSelectedIndex;

  const runSlashCommand = useCallback((commandId: MobileSlashCommandId, overrideTrigger?: MobileSlashTrigger) => {
    const activeTrigger = overrideTrigger ?? slashMenuRef.current?.trigger;
    if (!editor || editor.isDestroyed || !activeTrigger) return;
    dismissedSlashFromRef.current = null;
    setSlashMenu(null);
    editor.chain().focus().deleteRange({ from: activeTrigger.from, to: activeTrigger.to }).run();
    if (commandId === "image") {
      void insertImage();
      return;
    }
    executeMobileBlockAction(editor, commandId);
  }, [editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || isViewer) {
      setSlashMenu(null);
      return;
    }

    const syncSlashMenu = () => {
      const trigger = getMobileSlashTrigger(editor.state);
      if (!trigger) {
        dismissedSlashFromRef.current = null;
        setSlashMenu(null);
        return;
      }
      if (dismissedSlashFromRef.current === trigger.from) {
        setSlashMenu(null);
        return;
      }
      const shellEl = shellRef.current;
      let top = 56;
      let placeAbove = false;
      if (shellEl) {
        try {
          const shellRect = shellEl.getBoundingClientRect();
          const coords = editor.view.coordsAtPos(trigger.to);
          const spaceBelow = shellRect.bottom - coords.bottom;
          const spaceAbove = coords.top - shellRect.top;
          if (spaceBelow < 210 && spaceAbove > spaceBelow) {
            placeAbove = true;
            top = Math.max(48, coords.top - shellRect.top - 8);
          } else {
            top = Math.min(Math.max(48, coords.bottom - shellRect.top + 6), Math.max(48, shellRect.height - 64));
          }
        } catch {
          top = 56;
        }
      }
      setSlashSelectedIndex(0);
      setSlashMenu({ trigger, top, placeAbove });
    };

    const handleDomKeyDown = (event: KeyboardEvent) => {
      const activeMenu = slashMenuRef.current;
      if (!activeMenu) return;
      const items = slashItemsRef.current;
      if (event.key === "Escape") {
        event.preventDefault();
        dismissedSlashFromRef.current = activeMenu.trigger.from;
        setSlashMenu(null);
        return;
      }
      if (items.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSlashSelectedIndex((index) => (index + 1) % items.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setSlashSelectedIndex((index) => (index - 1 + items.length) % items.length);
      } else if (event.key === "Enter") {
        event.preventDefault();
        const chosen = items[Math.min(slashSelectedIndexRef.current, items.length - 1)];
        if (chosen) {
          runSlashCommand(chosen.id, activeMenu.trigger);
        }
      }
    };

    const dom = editor.view.dom;
    syncSlashMenu();
    editor.on("selectionUpdate", syncSlashMenu);
    editor.on("transaction", syncSlashMenu);
    dom.addEventListener("keydown", handleDomKeyDown, true);
    return () => {
      editor.off("selectionUpdate", syncSlashMenu);
      editor.off("transaction", syncSlashMenu);
      dom.removeEventListener("keydown", handleDomKeyDown, true);
    };
  }, [editor, isViewer, runSlashCommand]);

  const toolbarIcons: Record<MobileEditorToolbarActionId, ReactNode> = {
    undo: <UndoIcon />,
    redo: <RedoIcon />,
    image: <ImagePlusIcon />,
    bold: <BoldIcon />,
    heading1: <HeadingLabelIcon label="H1" />,
    heading2: <HeadingLabelIcon label="H2" />,
    heading3: <HeadingLabelIcon label="H3" />,
    bulletList: <ListIcon />,
    orderedList: <OrderedListIcon />,
    taskList: <ListTodoIcon />,
    increaseListIndent: <ListIndentIncreaseIcon />,
    decreaseListIndent: <ListIndentDecreaseIcon />,
    blockquote: <QuoteIcon />,
    codeBlock: <CodeBlockIcon />,
    table: <TableIcon />,
    details: <DetailsIcon />,
    horizontalRule: <MinusIcon />,
  };
  const activeListItemType = editor?.isActive("taskItem") ? "taskItem" : "listItem";
  const toolbarHandlers: Record<MobileEditorToolbarActionId, () => void> = {
    undo: () => editor?.chain().focus().undo().run(),
    redo: () => editor?.chain().focus().redo().run(),
    image: () => void insertImage(),
    bold: () => executeMobileBlockAction(editor, "bold"),
    heading1: () => executeMobileBlockAction(editor, "heading1"),
    heading2: () => executeMobileBlockAction(editor, "heading2"),
    heading3: () => executeMobileBlockAction(editor, "heading3"),
    bulletList: () => executeMobileBlockAction(editor, "bulletList"),
    orderedList: () => executeMobileBlockAction(editor, "orderedList"),
    taskList: () => executeMobileBlockAction(editor, "taskList"),
    increaseListIndent: () => executeMobileBlockAction(editor, "increaseListIndent"),
    decreaseListIndent: () => executeMobileBlockAction(editor, "decreaseListIndent"),
    blockquote: () => executeMobileBlockAction(editor, "blockquote"),
    codeBlock: () => executeMobileBlockAction(editor, "codeBlock"),
    table: () => executeMobileBlockAction(editor, "table"),
    details: () => executeMobileBlockAction(editor, "details"),
    horizontalRule: () => executeMobileBlockAction(editor, "horizontalRule"),
  };

  return (
    <div ref={shellRef} data-grid-height={height} className={isViewer ? "edgeever-editor-shell edgeever-viewer-shell" : "edgeever-editor-shell"}>
      <style>{getEditorStyles(props.theme, { viewer: isViewer })}</style>
      {height && <label className="grid-height-picker">
        {heights[0]}
        <select value={height} onChange={event => setPreviewHeight(event.target.value as TableRowHeight)}>
          {TABLE_ROW_HEIGHTS.map((key, index) => <option key={key} value={key}>{heights[index + 1]}</option>)}
        </select>
      </label>}
      {!isViewer ? (
        <div aria-label={getMobileEditorToolbarLabel(props.locale)} className="edgeever-editor-toolbar" role="toolbar">
          {MOBILE_EDITOR_TOOLBAR_ACTIONS.map((action) => (
              <ToolbarButton
                key={action.id}
                active={action.activeFlag > 0 && Boolean(toolbarState & action.activeFlag)}
                disabled={(action.id === "undo" && ((historyState ?? 0) & 1) === 0)
                  || (action.id === "redo" && ((historyState ?? 0) & 2) === 0)
                  || (action.id === "increaseListIndent"
                    && !editor?.can().chain().focus().sinkListItem(activeListItemType).run())
                  || (action.id === "decreaseListIndent"
                    && !editor?.can().chain().focus().liftListItem(activeListItemType).run())}
                icon={toolbarIcons[action.id]}
                label={getMobileEditorToolbarActionLabel(action.id, props.locale)}
                onRun={toolbarHandlers[action.id]}
              />
            ))}
          {onAiRequestRef.current ? (
            <button
              aria-label={getMobileEditorCopy(props.locale).ai.openForNote}
              className="edgeever-ai-toolbar-button"
              onClick={requestOpenAiForSelection}
              onMouseDown={(event) => event.preventDefault()}
              type="button"
            >
              <SparklesIcon />
              <span>AI</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {isViewer && visualDiagram ? (
        <div className="edgeever-editor-scroll">
          <ReadOnlyX6Diagram
            diagram={visualDiagram}
            images={diagramImages}
            locale={props.locale}
            previewImageLabel={props.previewImageLabel}
            theme={props.theme}
          />
        </div>
      ) : (
        <EditorContent className="edgeever-editor-scroll" editor={editor} />
      )}
      {aiSelectionTrigger && !aiPanel ? (
        <button
          aria-label={getMobileEditorCopy(props.locale).ai.openForSelection}
          className="edgeever-ai-selection-trigger"
          onClick={requestOpenAiForSelection}
          onMouseDown={(event) => event.preventDefault()}
          onPointerDown={(event) => event.preventDefault()}
          style={{ left: aiSelectionTrigger.left, top: aiSelectionTrigger.top }}
          type="button"
        >
          <SparklesIcon />
          <span>AI</span>
        </button>
      ) : null}
      {aiSelectionHint ? (
        <div aria-live="polite" className="edgeever-ai-selection-hint" role="status">
          {getMobileEditorCopy(props.locale).ai.emptyNote}
        </div>
      ) : null}
      {aiUndoFingerprint && !aiPanel ? (
        <div aria-live="polite" className="edgeever-ai-undo" role="status">
          <span>{getMobileEditorCopy(props.locale).ai.selectionUpdated}</span>
          <button onClick={undoAiSelectionDraft} onMouseDown={(event) => event.preventDefault()} type="button">
            {getMobileEditorCopy(props.locale).actions.undo}
          </button>
        </div>
      ) : null}
      {!isViewer && slashMenu ? (
        <div
          aria-label={getMobileEditorCopy(props.locale).slash.title}
          className={slashMenu.placeAbove ? "edgeever-slash-menu is-above" : "edgeever-slash-menu"}
          role="listbox"
          style={{ top: slashMenu.top }}
        >
          {slashItems.length > 0 ? slashItems.map((item, index) => (
            <button
              key={item.id}
              aria-selected={index === slashSelectedIndex}
              className={index === slashSelectedIndex ? "edgeever-slash-item is-selected" : "edgeever-slash-item"}
              onClick={() => runSlashCommand(item.id)}
              onMouseDown={(event) => event.preventDefault()}
              role="option"
              type="button"
            >
              <span className="edgeever-slash-badge">{item.badge}</span>
              <span className="edgeever-slash-label">{item.label}</span>
            </button>
          )) : (
            <div className="edgeever-slash-empty">{getMobileEditorCopy(props.locale).slash.empty}</div>
          )}
        </div>
      ) : null}
      {aiPanel ? (
        <MobileSelectionAiPanel
          locale={props.locale}
          onApply={applyAiSelectionDraft}
          onChange={setAiPanel}
          onClose={closeAiPanel}
          onGenerate={() => runAiSelectionRequest()}
          onRefine={(instruction) => runAiSelectionRequest(instruction)}
          onStop={stopAiSelectionRequest}
          panel={aiPanel}
          prompts={aiPrompts}
        />
      ) : null}
    </div>
  );
}

const ToolbarButton = ({ active = false, disabled = false, icon, label, onRun }: { active?: boolean; disabled?: boolean; icon: ReactNode; label: string; onRun: () => void }) => (
  <button
    aria-label={label}
    aria-pressed={active}
    className={active ? "is-active" : undefined}
    disabled={disabled}
    onMouseDown={(event) => event.preventDefault()}
    onClick={onRun}
    type="button"
  >
    {icon}
  </button>
);

const MobileSelectionAiPanel = ({
  locale,
  onApply,
  onChange,
  onClose,
  onGenerate,
  onRefine,
  onStop,
  panel,
  prompts,
}: {
  locale: MobileEditorLocale;
  onApply: (mode: "append" | "replace") => void;
  onChange: Dispatch<SetStateAction<MobileAiPanelState | null>>;
  onClose: () => void;
  onGenerate: () => void;
  onRefine: (instruction: string) => void;
  onStop: () => void;
  panel: MobileAiPanelState;
  prompts: AiPromptTemplate[];
}) => {
  const [picker, setPicker] = useState<MobileAiPickerKind | null>(null);
  const actionLabels: Record<AiAction, string> = getMobileEditorCopy(locale).ai.actions;
  const languageLabels: Record<AiTargetLanguage, string> = getMobileEditorCopy(locale).ai.languages;
  const toneLabels: Record<AiTone, string> = getMobileEditorCopy(locale).ai.tones;
  const update = (next: Partial<MobileAiPanelState>) => onChange((current) => current ? { ...current, ...next } : current);
  const generateDisabled = panel.generating || (!panel.promptId && panel.action === "custom" && !panel.customInstruction.trim());
  const appendDisabled = panel.generating || !panel.output || panel.resultMode === "replace";
  const replaceDisabled = panel.generating || !panel.output || panel.resultMode === "append" || Boolean(panel.incomplete);
  const selectedPrompt = panel.promptId ? prompts.find((prompt) => prompt.id === panel.promptId) ?? null : null;

  const persistLastAction = (
    nextAction: AiAction,
    nextPromptId: string | null,
    nextTargetLanguage = panel.targetLanguage,
    nextTone = panel.tone,
  ) => {
    const prompt = nextPromptId ? prompts.find((item) => item.id === nextPromptId) : null;
    writeStoredAiAssistantLastActionPreference(
      panel.selection.wholeNote ? "wholeNote" : "selected",
      buildAiAssistantLastActionPreference({
        action: nextAction,
        promptId: nextPromptId,
        seedKey: prompt?.seedKey ?? null,
        targetLanguage: nextTargetLanguage,
        tone: nextTone,
      }),
    );
  };

  const selectPromptOrAction = (value: string) => {
    if (value.startsWith(AI_PROMPT_OPTION_PREFIX)) {
      const promptId = value.slice(AI_PROMPT_OPTION_PREFIX.length);
      const prompt = prompts.find((item) => item.id === promptId);
      if (!prompt) return;
      persistLastAction(prompt.action, prompt.id);
      update({
        action: prompt.action,
        promptId: prompt.id,
        parameterKind: prompt.parameterKind,
        resultMode: prompt.resultMode,
        output: "",
        incomplete: null,
        error: null,
      });
      return;
    }
    const action = value as AiAction;
    persistLastAction(action, null);
    update({
      action,
      promptId: null,
      parameterKind: fallbackPromptParameterKind(action),
      resultMode: fallbackPromptResultMode(action),
      output: "",
      incomplete: null,
      error: null,
    });
  };

  const pickerOptions: MobileAiPickerOption[] = picker === "action"
    ? (prompts.length > 0
      ? [
          ...prompts.map((prompt) => ({
            active: panel.promptId === prompt.id,
            label: prompt.name,
            value: `${AI_PROMPT_OPTION_PREFIX}${prompt.id}`,
          })),
          { active: !panel.promptId && panel.action === "custom", label: actionLabels.custom, value: "custom" },
        ]
      : (panel.selection.wholeNote ? AI_WHOLE_NOTE_ACTIONS : AI_SELECTED_TEXT_ACTIONS).map((action) => ({
          active: !panel.promptId && panel.action === action,
          label: actionLabels[action],
          value: action,
        })))
    : picker === "language"
      ? AI_TARGET_LANGUAGES.map((language) => ({
          active: panel.targetLanguage === language,
          label: languageLabels[language],
          value: language,
        }))
      : picker === "tone"
        ? AI_TONES.map((tone) => ({
            active: panel.tone === tone,
            label: toneLabels[tone],
            value: tone,
          }))
        : [];

  const pickerTitle = picker === "action"
    ? getMobileEditorCopy(locale).ai.chooseAction
    : picker === "language"
      ? getMobileEditorCopy(locale).ai.chooseTargetLanguage
      : getMobileEditorCopy(locale).ai.chooseTone;

  const choosePickerOption = (value: string) => {
    if (picker === "action") selectPromptOrAction(value);
    if (picker === "language") {
      const targetLanguage = value as AiTargetLanguage;
      persistLastAction(panel.action, panel.promptId, targetLanguage);
      update({ targetLanguage, output: "", error: null, incomplete: null });
    }
    if (picker === "tone") {
      const tone = value as AiTone;
      persistLastAction(panel.action, panel.promptId, panel.targetLanguage, tone);
      update({ tone, output: "", error: null, incomplete: null });
    }
    setPicker(null);
  };

  useEffect(() => {
    if (!picker) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicker(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [picker]);

  return (
    <section
      aria-label={panel.selection.wholeNote
        ? getMobileEditorCopy(locale).ai.noteTitle
        : getMobileEditorCopy(locale).ai.selectionTitle}
      aria-modal="true"
      className="edgeever-ai-panel"
      role="dialog"
    >
      <header className="edgeever-ai-panel-header">
        <div>
          <strong>{panel.selection.wholeNote
            ? getMobileEditorCopy(locale).ai.noteTitle
            : getMobileEditorCopy(locale).ai.selectionTitle}</strong>
          <small>{panel.selection.wholeNote
            ? getMobileEditorCopy(locale).ai.noteScopeHint
            : getMobileEditorCopy(locale).ai.selectionScopeHint}</small>
        </div>
        <button aria-label={getMobileEditorCopy(locale).close} onClick={onClose} type="button">×</button>
      </header>
      <div className="edgeever-ai-panel-body">
        <MobileAiPickerField
          disabled={panel.generating}
          expanded={picker === "action"}
          label={getMobileEditorCopy(locale).ai.action}
          onOpen={() => setPicker("action")}
          value={selectedPrompt?.name ?? actionLabels[panel.action]}
        />
        {panel.parameterKind === "target-language" ? (
          <MobileAiPickerField
            disabled={panel.generating}
            expanded={picker === "language"}
            label={getMobileEditorCopy(locale).ai.targetLanguage}
            onOpen={() => setPicker("language")}
            value={languageLabels[panel.targetLanguage]}
          />
        ) : null}
        {panel.parameterKind === "tone" ? (
          <MobileAiPickerField
            disabled={panel.generating}
            expanded={picker === "tone"}
            label={getMobileEditorCopy(locale).ai.tone}
            onOpen={() => setPicker("tone")}
            value={toneLabels[panel.tone]}
          />
        ) : null}
        {!panel.promptId && panel.action === "custom" ? (
          <label>
            <span>{getMobileEditorCopy(locale).ai.instruction}</span>
            <textarea
              disabled={panel.generating}
              maxLength={2000}
              onChange={(event) => update({ customInstruction: event.target.value })}
              placeholder={getMobileEditorCopy(locale).ai.instructionPlaceholder}
              rows={3}
              value={panel.customInstruction}
            />
          </label>
        ) : null}
        <div className="edgeever-ai-result-heading">
          <span>{getMobileEditorCopy(locale).ai.draft}</span>
          {panel.generating ? <small>{getMobileEditorCopy(locale).ai.generating}</small> : null}
        </div>
        <div aria-live="polite" className="edgeever-ai-result">
          {panel.output || <span>{getMobileEditorCopy(locale).ai.draftPlaceholder}</span>}
        </div>
        {panel.output && !panel.generating ? (
          <label>
            <span>{getMobileEditorCopy(locale).ai.refineResult}</span>
            <div className="edgeever-ai-refine-row">
              <input
                maxLength={2000}
                onChange={(event) => update({ refineInstruction: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing && panel.refineInstruction.trim()) {
                    event.preventDefault();
                    onRefine(panel.refineInstruction);
                  }
                }}
                placeholder={getMobileEditorCopy(locale).ai.refinePlaceholder}
                value={panel.refineInstruction}
              />
              <button disabled={!panel.refineInstruction.trim()} onClick={() => onRefine(panel.refineInstruction)} type="button">
                {getMobileEditorCopy(locale).ai.refine}
              </button>
            </div>
          </label>
        ) : null}
        {panel.generating && panel.progress ? (
          <p aria-live="polite" className="edgeever-ai-progress">
            {getMobileEditorCopy(locale).ai.progressPart
              .replace("{{part}}", String(panel.progress.part))
              .replace("{{parts}}", String(panel.progress.parts))}
          </p>
        ) : null}
        {panel.incomplete && panel.output && !panel.generating ? (
          <p className="edgeever-ai-error" role="alert">
            {panel.incomplete === "truncated" && panel.incompleteParts?.length
              ? getMobileEditorCopy(locale).ai.incompleteParts.replace("{{parts}}", formatAiPartList(panel.incompleteParts, locale))
              : panel.incomplete === "truncated"
              ? getMobileEditorCopy(locale).ai.incompleteTruncated
              : panel.incomplete === "stopped"
                ? getMobileEditorCopy(locale).ai.incompleteStopped
                : getMobileEditorCopy(locale).ai.incompleteInterrupted}
          </p>
        ) : null}
        {panel.error ? <p className="edgeever-ai-error" role="alert">{panel.error}</p> : null}
      </div>
      <footer className="edgeever-ai-panel-footer">
        <div>
          <button disabled={appendDisabled} onClick={() => onApply("append")} type="button">
            {getMobileEditorCopy(locale).ai.insertAfter}
          </button>
          <button disabled={replaceDisabled} onClick={() => onApply("replace")} type="button">
            {getMobileEditorCopy(locale).ai.replaceSelection}
          </button>
        </div>
        {panel.generating ? (
          <button className="is-primary" onClick={onStop} type="button">{getMobileEditorCopy(locale).ai.stop}</button>
        ) : (
          <button className="is-primary" disabled={generateDisabled} onClick={onGenerate} type="button">
            {panel.output ? getMobileEditorCopy(locale).ai.regenerate : getMobileEditorCopy(locale).ai.generate}
          </button>
        )}
      </footer>
      {picker ? (
        <div className="edgeever-ai-picker-backdrop" onClick={() => setPicker(null)} role="presentation">
          <section
            aria-label={pickerTitle}
            aria-modal="true"
            className="edgeever-ai-picker-sheet"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div aria-hidden="true" className="edgeever-ai-picker-handle" />
            <header className="edgeever-ai-picker-header">
              <strong>{pickerTitle}</strong>
              <button aria-label={getMobileEditorCopy(locale).close} onClick={() => setPicker(null)} type="button">×</button>
            </header>
            <div aria-label={pickerTitle} className="edgeever-ai-picker-options" role="radiogroup">
              {pickerOptions.map((option) => (
                <button
                  aria-checked={option.active}
                  autoFocus={option.active}
                  className={option.active ? "is-selected" : undefined}
                  key={option.value}
                  onClick={() => choosePickerOption(option.value)}
                  role="radio"
                  type="button"
                >
                  <span>{option.label}</span>
                  <span aria-hidden="true" className="edgeever-ai-picker-check">✓</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
};

const MobileAiPickerField = ({
  disabled,
  expanded,
  label,
  onOpen,
  value,
}: {
  disabled: boolean;
  expanded: boolean;
  label: string;
  onOpen: () => void;
  value: string;
}) => (
  <div className="edgeever-ai-picker-field">
    <span>{label}</span>
    <button
      aria-expanded={expanded}
      aria-haspopup="dialog"
      className="edgeever-ai-picker-trigger"
      disabled={disabled}
      onClick={onOpen}
      type="button"
    >
      <span>{value}</span>
      <span aria-hidden="true" className="edgeever-ai-picker-chevron" />
    </button>
  </div>
);

const EditorIcon = ({ children, size, strokeWidth }: { children: ReactNode; size: number; strokeWidth: number }) => (
  <svg aria-hidden="true" fill="none" height={size} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} viewBox="0 0 24 24" width={size}>
    {children}
  </svg>
);

// Keep the same Lucide paths as the PWA toolbar without pulling the full icon
// barrel into the standalone DOM bundle (which adds roughly 1.8 MB in Metro).
const UndoIcon = () => (
  <EditorIcon size={18} strokeWidth={2}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
  </EditorIcon>
);

const RedoIcon = () => (
  <EditorIcon size={18} strokeWidth={2}>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
  </EditorIcon>
);

const ImagePlusIcon = () => (
  <EditorIcon size={18} strokeWidth={2}>
    <path d="M16 5h6" />
    <path d="M19 2v6" />
    <path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5" />
    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    <circle cx="9" cy="9" r="2" />
  </EditorIcon>
);

const BoldIcon = () => (
  <EditorIcon size={17} strokeWidth={2.4}>
    <path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />
  </EditorIcon>
);

const ListIcon = () => (
  <EditorIcon size={18} strokeWidth={2.2}>
    <path d="M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13" />
  </EditorIcon>
);

const ListTodoIcon = () => (
  <EditorIcon size={18} strokeWidth={2.1}>
    <rect height="6" rx="1" width="6" x="3" y="3" />
    <path d="m4.5 6 1 1 2-2M13 6h8" />
    <rect height="6" rx="1" width="6" x="3" y="15" />
    <path d="M13 18h8" />
  </EditorIcon>
);

const ListIndentIncreaseIcon = () => (
  <EditorIcon size={18} strokeWidth={2.1}>
    <path d="M4 5h16M4 12h10M4 19h16" />
    <path d="m14 9 3 3-3 3" />
  </EditorIcon>
);

const ListIndentDecreaseIcon = () => (
  <EditorIcon size={18} strokeWidth={2.1}>
    <path d="M4 5h16M10 12h10M4 19h16" />
    <path d="m10 9-3 3 3 3" />
  </EditorIcon>
);

const QuoteIcon = () => (
  <EditorIcon size={17} strokeWidth={2.2}>
    <path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
    <path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
  </EditorIcon>
);

const MinusIcon = () => (
  <EditorIcon size={18} strokeWidth={2.4}>
    <path d="M5 12h14" />
  </EditorIcon>
);

const HeadingLabelIcon = ({ label }: { label: string }) => (
  <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1 }}>{label}</span>
);

const OrderedListIcon = () => (
  <EditorIcon size={18} strokeWidth={2.1}>
    <path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
  </EditorIcon>
);

const CodeBlockIcon = () => (
  <EditorIcon size={17} strokeWidth={2.1}>
    <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13 6l-2 12" />
  </EditorIcon>
);

const TableIcon = () => (
  <EditorIcon size={17} strokeWidth={2.1}>
    <rect height="16" rx="2" width="18" x="3" y="4" />
    <path d="M3 10h18M9 4v16M15 4v16" />
  </EditorIcon>
);

const DetailsIcon = () => (
  <EditorIcon size={17} strokeWidth={2.1}>
    <path d="m6 9 6 6 6-6" />
  </EditorIcon>
);

const SparklesIcon = () => (
  <EditorIcon size={16} strokeWidth={2.1}>
    <path d="m12 3-1.9 4.1L6 9l4.1 1.9L12 15l1.9-4.1L18 9l-4.1-1.9Z" />
    <path d="m5 16-.8 1.8L2.5 19l1.7.8L5 21.5l.8-1.7 1.7-.8-1.7-.8Z" />
    <path d="m19 15-.7 1.4L17 17l1.3.6.7 1.4.7-1.4L21 17l-1.3-.6Z" />
  </EditorIcon>
);

const mapImageSources = (doc: EditorDoc, mapSource: (source: string) => string): EditorDoc => {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(visit);
    }
    if (!value || typeof value !== "object") {
      return value;
    }
    const node = value as Record<string, unknown>;
    const next = Object.fromEntries(Object.entries(node).map(([key, child]) => [key, visit(child)]));
    if (node.type === "image" && next.attrs && typeof next.attrs === "object") {
      const attrs = next.attrs as Record<string, unknown>;
      if (typeof attrs.src === "string") {
        next.attrs = { ...attrs, src: mapSource(attrs.src) };
      }
    }
    return next;
  };

  return visit(doc) as EditorDoc;
};

const resolveImageSources = (doc: EditorDoc, baseUrl: string) => mapImageSources(doc, (source) => resolveUrl(source, baseUrl));

const normalizeImageSources = (doc: EditorDoc, baseUrl: string) => {
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");
  return mapImageSources(doc, (source) => source.startsWith(`${normalizedBaseUrl}/`) ? source.slice(normalizedBaseUrl.length) : source);
};

const getPersistableEditorDoc = (doc: EditorDoc, baseUrl: string) =>
  normalizeImageSources(
    restoreNativeEditorContent(stripMobileImageUploadPlaceholders(doc)),
    baseUrl,
  );

const normalizeProtectedResourceSource = (source: string, baseUrl: string) =>
  // Shared normalizer adds `/blob` so editor loads hit the API blob route even when
  // note content stores the bare `/api/v1/resources/:id` form.
  toProtectedResourceLoadPath(source, baseUrl);

const resolveUrl = (source: string, baseUrl: string) => {
  if (!source.startsWith("/")) {
    return source;
  }
  return `${baseUrl.replace(/\/+$/, "")}${source}`;
};

const applyImageWidth = (
  element: HTMLElement,
  attributes: Record<string, unknown>
): number => {
  const width = parseImageWidth(attributes.width) ?? NEW_IMAGE_WIDTH_PERCENT;
  element.style.width = `${width}%`;
  element.dataset.width = String(width);
  applyImageAlignment(element, attributes.alignment);
  return width;
};

let mermaidRenderSequence = 0;

const getMobileMermaidThemeVariables = (theme: "light" | "dark") => {
  const ink = theme === "dark" ? "#cbd5e1" : "#26384a";
  const surface = theme === "dark" ? "#0f172a" : "#ffffff";
  return {
    background: "transparent",
    primaryColor: surface,
    primaryTextColor: ink,
    primaryBorderColor: ink,
    lineColor: ink,
    textColor: ink,
    mainBkg: surface,
    nodeBorder: ink,
    edgeLabelBackground: surface,
    actorBkg: surface,
    actorBorder: ink,
    actorTextColor: ink,
    signalColor: ink,
    signalTextColor: ink,
  };
};

let mermaidRuntime: Promise<typeof import("mermaid")["default"]> | null = null;

const loadMermaid = () => {
  mermaidRuntime ??= import("mermaid/dist/mermaid.min.js").then(() => {
    const mermaid = (globalThis as typeof globalThis & {
      mermaid?: typeof import("mermaid")["default"];
    }).mermaid;
    if (!mermaid) throw new Error("Mermaid runtime unavailable");
    return mermaid;
  });
  return mermaidRuntime;
};

let mermaidRenderQueue: Promise<unknown> = Promise.resolve();

const renderMobileMermaid = (source: string, theme: "light" | "dark", htmlLabels = true) => {
  // Mermaid shares its configuration across renders, including different themes.
  const result = mermaidRenderQueue.then(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: "base",
      themeVariables: getMobileMermaidThemeVariables(theme),
      htmlLabels,
      flowchart: { nodeSpacing: 25, rankSpacing: 30, subGraphTitleMargin: { bottom: 12 } },
    });
    return mermaid.render(`edgeever-mobile-mermaid-${++mermaidRenderSequence}`, source);
  });
  mermaidRenderQueue = result.catch(() => undefined);
  return result;
};

const createMobileCodeBlockExtension = (
  locale: MobileEditorLocale,
  theme: "light" | "dark",
  hideCopyForVisualDiagram = false,
) => CodeBlock.extend({
  addNodeView() {
    return ({ node }) => {
      const wrapper = document.createElement("div");
      const preview = document.createElement("div");
      const message = document.createElement("p");
      const svgContainer = document.createElement("div");
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      const copyButton = document.createElement("button");
      let copyResetTimer: number | null = null;
      preview.contentEditable = "false";
      preview.className = "edgeever-mermaid-preview";
      preview.tabIndex = 0;
      preview.setAttribute("role", "button");
      preview.addEventListener("click", () => wrapper.classList.toggle("is-source-visible"));
      preview.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          wrapper.classList.toggle("is-source-visible");
        }
      });
      message.className = "edgeever-mermaid-message";
      svgContainer.className = "edgeever-mermaid-svg";
      svgContainer.setAttribute("role", "img");
      svgContainer.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.mermaidPreview);
      copyButton.type = "button";
      copyButton.className = "edgeever-code-copy-button";
      copyButton.contentEditable = "false";
      copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copy);
      copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copy;
      copyButton.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      copyButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void Clipboard.setStringAsync(currentNode.textContent).then(() => {
          copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copied;
          copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copied);
          if (copyResetTimer !== null) window.clearTimeout(copyResetTimer);
          copyResetTimer = window.setTimeout(() => {
            copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copy;
            copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copy);
            copyResetTimer = null;
          }, 1800);
        }).catch(() => {
          copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copyFailed;
          copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copyFailed);
          if (copyResetTimer !== null) window.clearTimeout(copyResetTimer);
          copyResetTimer = window.setTimeout(() => {
            copyButton.textContent = getMobileEditorCopy(locale).codeBlock.copy;
            copyButton.setAttribute("aria-label", getMobileEditorCopy(locale).codeBlock.copy);
            copyResetTimer = null;
          }, 1800);
        });
      });
      pre.append(code);
      wrapper.append(...(hideCopyForVisualDiagram ? [preview, pre] : [copyButton, preview, pre]));

      let currentNode = node;
      let renderTimer: number | null = null;
      let renderRequest = 0;

      const clearRender = () => {
        renderRequest += 1;
        if (renderTimer !== null) {
          window.clearTimeout(renderTimer);
          renderTimer = null;
        }
      };

      const renderNode = () => {
        clearRender();
        const language = typeof currentNode.attrs.language === "string"
          ? currentNode.attrs.language.toLowerCase()
          : "plaintext";
        const isMermaid = language === "mermaid";
        wrapper.className = isMermaid ? "edgeever-mermaid-code-block" : "edgeever-code-block";
        wrapper.dataset.language = language;
        preview.hidden = !isMermaid;
        code.setAttribute("aria-label", isMermaid
          ? getMobileEditorCopy(locale).codeBlock.mermaidSource
          : getMobileEditorCopy(locale).codeBlock.codeSource);
        if (!isMermaid) {
          preview.replaceChildren();
          return;
        }

        const source = currentNode.textContent.trim();
        if (!source) {
          message.className = "edgeever-mermaid-message";
          message.textContent = getMobileEditorCopy(locale).codeBlock.mermaidEmpty;
          preview.replaceChildren(message);
          return;
        }

        const activeRequest = renderRequest;
        renderTimer = window.setTimeout(() => {
          message.className = "edgeever-mermaid-message";
          message.textContent = getMobileEditorCopy(locale).codeBlock.rendering;
          preview.replaceChildren(message);
          void renderMobileMermaid(source, theme)
            .then(({ svg }) => {
              if (activeRequest !== renderRequest) {
                return;
              }
              svgContainer.innerHTML = svg;
              const renderedSvg = svgContainer.querySelector("svg");
              const viewBox = renderedSvg?.viewBox.baseVal;
              if (renderedSvg && viewBox && viewBox.width > 0 && viewBox.height > 0) {
                renderedSvg.style.width = `${Math.ceil(viewBox.width)}px`;
                renderedSvg.style.height = `${Math.ceil(viewBox.height)}px`;
                renderedSvg.style.maxWidth = "none";
              }
              preview.replaceChildren(svgContainer);
            })
            .catch(() => {
              if (activeRequest !== renderRequest) {
                return;
              }
              message.className = "edgeever-mermaid-error";
              message.textContent = getMobileEditorCopy(locale).codeBlock.renderFailed;
              preview.replaceChildren(message);
            });
        }, 300);
      };

      renderNode();
      return {
        dom: wrapper,
        contentDOM: code,
        update: (updatedNode) => {
          if (updatedNode.type !== currentNode.type) {
            return false;
          }
          currentNode = updatedNode;
          renderNode();
          return true;
        },
        destroy: () => {
          clearRender();
          if (copyResetTimer !== null) window.clearTimeout(copyResetTimer);
        },
      };
    };
  },
});

const createMobileImageSizeControls = (
  locale: MobileEditorLocale,
  updateWidth: (width: number) => void
) => {
  const controls = document.createElement("div");
  controls.className = "edgeever-image-size-controls";
  controls.contentEditable = "false";
  controls.hidden = true;
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", getMobileEditorImageScaleLabel(locale));

  const buttons = IMAGE_WIDTH_PRESETS.map((preset) => {
    const button = document.createElement("button");
    const label = getMobileEditorImageWidthPresetLabel(preset.id, locale);
    button.type = "button";
    button.className = "edgeever-image-size-button";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", "false");

    const labelNode = document.createElement("span");
    labelNode.textContent = label;
    button.append(labelNode);

    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      updateWidth(preset.width);
    });
    controls.append(button);
    return { button, width: preset.width };
  });

  return {
    dom: controls,
    setActiveWidth: (width: number) => {
      for (const item of buttons) {
        const active = item.width === width;
        item.button.classList.toggle("is-active", active);
        item.button.setAttribute("aria-pressed", String(active));
      }
    },
    setVisible: (visible: boolean) => {
      controls.hidden = !visible;
    },
  };
};

const createProtectedImageExtension = (
  baseUrl: string,
  locale: MobileEditorLocale,
  loadResource: (source: string) => Promise<string | null>,
  options?: {
    readOnly?: boolean | (() => boolean);
    onResourcePress?: (targetJson: string) => void | Promise<void>;
    onImagePreview?: (payloadJson: string) => void | Promise<void>;
  }
) => Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) =>
          parseImageWidth(element.getAttribute("data-width") ?? element.getAttribute("width") ?? element.style.width),
        renderHTML: (attributes) => {
          const width = parseImageWidth(attributes.width);
          return width ? { "data-width": String(width), style: `width: ${width}%` } : {};
        },
      },
    };
  },
  addNodeView() {
    return ({ editor, getPos, node }) => {
      const isReadOnly = () => {
        const option = options?.readOnly;
        const fromOption = typeof option === "function" ? option() : Boolean(option);
        return fromOption || !editor.isEditable;
      };
      const readOnly = isReadOnly();
      const updateWidth = (width: number) => {
        if (isReadOnly()) {
          return;
        }
        const position = getPos();
        if (typeof position !== "number") {
          return;
        }
        editor
          .chain()
          .focus()
          .setNodeSelection(position)
          .updateAttributes("image", { width: clampImageWidth(width) })
          .run();
      };
      const sizeControls = createMobileImageSizeControls(locale, updateWidth);
      if (readOnly) {
        sizeControls.setVisible(false);
      }

      const emitImageResourcePress = (figure: HTMLElement) => {
        const targetJson = buildImageResourceTargetJson(figure);
        if (!targetJson || !options?.onResourcePress) return false;
        void options.onResourcePress(targetJson);
        return true;
      };

      const emitImagePreview = (figure: HTMLElement) => {
        if (!options?.onImagePreview) return false;
        const source = figure.dataset.resourceHref ?? "";
        if (!source) return false;
        void options.onImagePreview(buildMobileImagePreviewPayload(figure));
        return true;
      };

      const bindImageActionButton = (figure: HTMLElement, button: HTMLButtonElement) => {
        // Only stop bubbling so the editor doesn't steal focus/selection.
        // preventDefault on pointerdown suppresses click on Android WebView.
        button.addEventListener("pointerdown", (event) => {
          event.stopPropagation();
        });
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          emitImageResourcePress(figure);
        });
      };

      if (isMobileImageUploadPlaceholderSource(node.attrs.src)) {
        const placeholder = document.createElement("div");
        placeholder.className = "edgeever-image-upload-placeholder";
        placeholder.contentEditable = "false";
        placeholder.setAttribute("role", "status");
        placeholder.setAttribute("aria-live", "polite");

        const preview = document.createElement("img");
        preview.className = "edgeever-image-upload-preview";
        preview.alt = "";
        const previewSource = String(node.attrs.title ?? "");
        if (previewSource) {
          const previewReferrerPolicy = getImageReferrerPolicy(previewSource);
          if (previewReferrerPolicy) {
            preview.referrerPolicy = previewReferrerPolicy;
          }
          preview.src = previewSource;
        }

        const overlay = document.createElement("div");
        overlay.className = "edgeever-image-upload-overlay";
        const spinner = document.createElement("span");
        spinner.className = "edgeever-image-upload-spinner";
        spinner.setAttribute("aria-hidden", "true");
        overlay.append(spinner, getMobileEditorCopy(locale).image.uploading);
        if (previewSource) {
          placeholder.append(preview);
        }
        placeholder.append(overlay, sizeControls.dom);
        sizeControls.setActiveWidth(applyImageWidth(placeholder, node.attrs));

        let requestId = 0;
        let renderedSource = String(node.attrs.src ?? "");
        let completed = false;
        let selected = false;

        const applyImageAttributes = (attributes: Record<string, unknown>) => {
          preview.alt = String(attributes.alt ?? "");
          const title = String(attributes.title ?? "");
          if (title && !title.startsWith("data:")) {
            preview.title = title;
          } else {
            preview.removeAttribute("title");
          }
        };

        const revealLoadedImage = (
          displaySource: string,
          attributes: Record<string, unknown>,
          activeRequestId: number
        ) => {
          const preload = document.createElement("img");
          const preloadReferrerPolicy = getImageReferrerPolicy(displaySource);
          if (preloadReferrerPolicy) {
            preload.referrerPolicy = preloadReferrerPolicy;
          }
          preload.onload = () => {
            if (activeRequestId !== requestId) {
              return;
            }
            applyImageAttributes(attributes);
            preview.src = displaySource;
            preview.className = "";
            overlay.remove();
            placeholder.className = "edgeever-image-upload-result";
            completed = true;
            if (selected) {
              placeholder.classList.add("is-selected");
              sizeControls.setVisible(true);
            }
            placeholder.removeAttribute("role");
            placeholder.removeAttribute("aria-live");
          };
          // Keep the upload preview until decode succeeds — never swap to a
          // 401-prone bare resource URL that flashes a broken icon.
          preload.onerror = () => {
            if (activeRequestId !== requestId) {
              return;
            }
            overlay.textContent = getMobileEditorCopy(locale).image.loadFailed;
          };
          preload.src = displaySource;
        };

        const loadCompletedImage = (attributes: Record<string, unknown>) => {
          requestId += 1;
          const activeRequestId = requestId;
          const source = String(attributes.src ?? "");
          renderedSource = source;
          const protectedSource = normalizeProtectedResourceSource(source, baseUrl);
          if (!protectedSource) {
            revealLoadedImage(resolveUrl(source, baseUrl), attributes, activeRequestId);
            return;
          }

          void loadResource(protectedSource)
            .then((dataUrl) => {
              if (activeRequestId !== requestId) {
                return;
              }
              if (dataUrl) {
                revealLoadedImage(dataUrl, attributes, activeRequestId);
                return;
              }
              overlay.textContent = getMobileEditorCopy(locale).image.loadFailed;
            })
            .catch(() => {
              if (activeRequestId === requestId) {
                overlay.textContent = getMobileEditorCopy(locale).image.loadFailed;
              }
            });
        };

        return {
          dom: placeholder,
          update: (updatedNode) => {
            if (updatedNode.type !== node.type) {
              return false;
            }
            const source = String(updatedNode.attrs.src ?? "");
            sizeControls.setActiveWidth(applyImageWidth(placeholder, updatedNode.attrs));
            if (isMobileImageUploadPlaceholderSource(source)) {
              return true;
            }
            if (source === renderedSource) {
              applyImageAttributes(updatedNode.attrs);
              return true;
            }
            loadCompletedImage(updatedNode.attrs);
            return true;
          },
          selectNode: () => {
            selected = true;
            if (completed) {
              placeholder.classList.add("is-selected");
              sizeControls.setVisible(true);
            }
          },
          deselectNode: () => {
            selected = false;
            placeholder.classList.remove("is-selected");
            sizeControls.setVisible(false);
          },
          destroy: () => {
            requestId += 1;
          },
        };
      }

      const wrapper = document.createElement("figure");
      wrapper.className = "edgeever-image-node is-loading";
      wrapper.contentEditable = "false";
      wrapper.setAttribute("role", "img");
      wrapper.setAttribute("aria-busy", "true");

      const loading = document.createElement("div");
      loading.className = "edgeever-image-loading";
      loading.setAttribute("aria-hidden", "true");
      const spinner = document.createElement("span");
      spinner.className = "edgeever-image-upload-spinner";
      loading.append(spinner);

      const image = document.createElement("img");
      // Never leave <img> without a successful src — empty/401 src paints the
      // browser broken-image glyph before the authenticated data URL arrives.
      image.hidden = true;

      const actionButton = document.createElement("button");
      actionButton.type = "button";
      actionButton.className = "edgeever-image-actions";
      actionButton.contentEditable = "false";
      actionButton.hidden = true;
      actionButton.setAttribute("aria-label", getMobileEditorCopy(locale).image.actions);
      actionButton.textContent = "⋯";
      bindImageActionButton(wrapper, actionButton);
      image.addEventListener("click", (event) => {
        if (!isReadOnly()) {
          return;
        }
        // Ignore taps that originated on the ⋯ control (event target would be button).
        if (event.target instanceof Element && event.target.closest(".edgeever-image-actions")) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        emitImagePreview(wrapper);
      });
      wrapper.append(loading, image, actionButton, sizeControls.dom);
      const imageType = node.type;
      let requestId = 0;
      let renderedSource = "";
      let displayReady = false;

      const clearRequest = () => {
        requestId += 1;
      };

      const setImagePhase = (phase: "loading" | "ready" | "failed") => {
        wrapper.classList.toggle("is-loading", phase === "loading");
        wrapper.classList.toggle("is-failed", phase === "failed");
        wrapper.setAttribute("aria-busy", phase === "loading" ? "true" : "false");
        loading.hidden = phase === "ready";
        image.hidden = phase !== "ready";
        actionButton.hidden = phase !== "ready";
        if (phase === "failed") {
          loading.replaceChildren();
          const label = document.createElement("span");
          label.className = "edgeever-image-loading-label";
          label.textContent = getMobileEditorCopy(locale).image.loadFailed;
          loading.append(label);
          loading.hidden = false;
        } else if (phase === "loading") {
          loading.replaceChildren(spinner);
        }
      };

      const applyImageMeta = (attributes: Record<string, unknown>) => {
        const alt = String(attributes.alt ?? "");
        const title = String(attributes.title ?? "");
        const source = String(attributes.src ?? "");
        wrapper.dataset.resourceHref = source;
        wrapper.dataset.resourceFilename = alt || title;
        image.alt = alt;
        if (alt) {
          wrapper.setAttribute("aria-label", alt);
        } else {
          wrapper.removeAttribute("aria-label");
        }
        const referrerPolicy = getImageReferrerPolicy(source);
        if (referrerPolicy) {
          image.referrerPolicy = referrerPolicy;
        } else {
          image.removeAttribute("referrerpolicy");
        }
        if (title) {
          image.title = title;
        } else {
          image.removeAttribute("title");
        }
      };

      /** Decode off-DOM first so the visible <img> never paints a broken glyph. */
      const revealDisplaySource = (displaySource: string, activeRequestId: number) => {
        const preload = document.createElement("img");
        const preloadReferrerPolicy = getImageReferrerPolicy(displaySource);
        if (preloadReferrerPolicy) {
          preload.referrerPolicy = preloadReferrerPolicy;
        }
        preload.onload = () => {
          if (activeRequestId !== requestId) {
            return;
          }
          image.src = displaySource;
          displayReady = true;
          setImagePhase("ready");
        };
        preload.onerror = () => {
          if (activeRequestId !== requestId) {
            return;
          }
          displayReady = false;
          image.removeAttribute("src");
          setImagePhase("failed");
        };
        preload.src = displaySource;
      };

      const renderNode = (attributes: Record<string, unknown>) => {
        sizeControls.setActiveWidth(applyImageWidth(wrapper, attributes));
        applyImageMeta(attributes);
        const source = String(attributes.src ?? "");

        // Width / alt-only updates must not tear down a successfully loaded image.
        if (source === renderedSource && displayReady && image.getAttribute("src")) {
          return;
        }

        clearRequest();
        renderedSource = source;
        displayReady = false;
        image.removeAttribute("src");
        setImagePhase("loading");

        const activeRequestId = requestId;
        const protectedSource = normalizeProtectedResourceSource(source, baseUrl);
        if (!protectedSource) {
          revealDisplaySource(resolveUrl(source, baseUrl), activeRequestId);
          return;
        }

        void loadResource(protectedSource)
          .then((dataUrl) => {
            if (activeRequestId !== requestId) {
              return;
            }
            // Do not fall back to an unauthenticated absolute URL — that 401s and
            // briefly shows the broken-image icon before any error UI.
            if (!dataUrl) {
              setImagePhase("failed");
              return;
            }
            revealDisplaySource(dataUrl, activeRequestId);
          })
          .catch(() => {
            if (activeRequestId === requestId) {
              setImagePhase("failed");
            }
          });
      };

      renderNode(node.attrs);

      return {
        dom: wrapper,
        update: (updatedNode) => {
          if (updatedNode.type !== imageType) {
            return false;
          }
          renderNode(updatedNode.attrs);
          return true;
        },
        selectNode: () => {
          wrapper.classList.add("is-selected");
          sizeControls.setVisible(!isReadOnly() && displayReady);
        },
        deselectNode: () => {
          wrapper.classList.remove("is-selected");
          sizeControls.setVisible(false);
        },
        destroy: clearRequest,
      };
    };
  },
}).configure({
  allowBase64: false,
  inline: false,
});

type TiptapEditor = NonNullable<ReturnType<typeof useEditor>>;
type ImageUploadPlaceholderMatch = { nodeSize: number; pos: number };
type AttachmentRange = { from: number; linkAttrs: Record<string, unknown>; to: number };

const findMobileAttachmentRange = (editor: TiptapEditor, resourceId: string): AttachmentRange | null => {
  let match: AttachmentRange | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const resourceLink = node.marks.find((mark) =>
      mark.type.name === "link" &&
      typeof mark.attrs.href === "string" &&
      getResourceIdFromUrl(mark.attrs.href) === resourceId
    );
    if (!resourceLink) return;
    match = { from: pos, linkAttrs: resourceLink.attrs, to: pos + node.nodeSize };
    return false;
  });
  return match;
};

const findMobileImageRange = (editor: TiptapEditor, resourceId: string): ImageUploadPlaceholderMatch | null => {
  let match: ImageUploadPlaceholderMatch | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "image" && typeof node.attrs.src === "string" && getResourceIdFromUrl(node.attrs.src) === resourceId) {
      match = { nodeSize: node.nodeSize, pos };
      return false;
    }
  });
  return match;
};

const findImageUploadPlaceholder = (
  editor: TiptapEditor,
  source: string
): ImageUploadPlaceholderMatch | null => {
  let match: ImageUploadPlaceholderMatch | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "image" && node.attrs.src === source) {
      match = { nodeSize: node.nodeSize, pos };
      return false;
    }
  });
  return match as ImageUploadPlaceholderMatch | null;
};

const insertImageUploadPlaceholder = (
  editor: TiptapEditor,
  source: string,
  alt: string,
  previewDataUrl: string,
  selection: { from: number; to: number } | null
) => {
  const imageType = editor.schema.nodes.image;
  if (!imageType) {
    return;
  }
  const tr = createImageInsertTransaction(editor.state, {
      alt,
      src: source,
      title: previewDataUrl,
      width: NEW_IMAGE_WIDTH_PERCENT,
  }, selection ?? editor.state.selection);
  tr.setMeta(TRANSIENT_IMAGE_UPLOAD_META, true);
  editor.view.dispatch(tr);
};

const replaceImageUploadPlaceholder = (
  editor: TiptapEditor,
  placeholderSource: string,
  imageSource: string,
  alt: string
) => {
  const match = placeholderSource ? findImageUploadPlaceholder(editor, placeholderSource) : null;
  if (!match) {
    if (!editor.schema.nodes.image) {
      return;
    }
    const tr = createImageInsertTransaction(editor.state, {
      alt,
      src: imageSource,
      title: null,
      width: NEW_IMAGE_WIDTH_PERCENT,
    }, editor.state.selection);
    editor.view.dispatch(tr);
    return;
  }
  editor.chain().command(({ tr, dispatch }) => {
    const node = tr.doc.nodeAt(match.pos);
    if (!node) {
      return false;
    }
    tr.setNodeMarkup(match.pos, node.type, { ...node.attrs, alt, src: imageSource, title: null });
    dispatch?.(tr);
    return true;
  }).run();
};

const removeImageUploadPlaceholder = (editor: TiptapEditor, source: string) => {
  const match = findImageUploadPlaceholder(editor, source);
  if (!match) {
    return;
  }
  editor.chain().command(({ tr, dispatch }) => {
    tr.delete(match.pos, match.pos + match.nodeSize);
    tr.setMeta(TRANSIENT_IMAGE_UPLOAD_META, true);
    dispatch?.(tr);
    return true;
  }).run();
};

const getEditorStyles = (theme: "light" | "dark", options?: { viewer?: boolean }) => {
  const bodyFontSize = MEMO_CONTENT_STYLE.body.fontSize;
  const bodyLineHeight = MEMO_CONTENT_STYLE.body.lineHeight / bodyFontSize;
  const paragraphSpacing = 6;
  return `
  :root {
    color-scheme: ${theme};
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-feature-settings: "chws" 1;
    /* Keep the shared body font size while using tighter spacing on mobile. */
    --editor-body-font-size: ${bodyFontSize}px;
    --editor-body-line-height: ${bodyLineHeight};
    --editor-paragraph-spacing: ${paragraphSpacing}px;
  }
  * { box-sizing: border-box; }
  /* Cap layout to the WebView viewport. Wide tables/attachments must scroll
     inside their own wrappers — never expand the page and clip on the right. */
  html, body, #root {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    height: 100%;
    margin: 0;
    background: ${theme === "dark" ? "#0f172a" : "#fff"};
  }
  html { font-size: var(--editor-body-font-size); }
  body { overflow: hidden; color: ${theme === "dark" ? "#f8fafc" : "#0f172a"}; font-size: 1rem; }
  .edgeever-editor-shell {
    position: relative;
    display: flex;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 100%;
    flex-direction: column;
    background: ${theme === "dark" ? "#0f172a" : "#fff"};
    overflow: hidden;
  }
  .edgeever-viewer-shell { -webkit-user-select: text; user-select: text; }
  .edgeever-editor-toolbar { display: flex; flex: 0 0 auto; align-items: center; gap: 4px; min-height: 38px; overflow-x: auto; padding: 6px 12px; border-block: 1px solid ${theme === "dark" ? "#334155" : "#f1f5f9"}; background: ${theme === "dark" ? "#0f172a" : "#fff"}; scrollbar-width: none; }
  .edgeever-editor-toolbar::-webkit-scrollbar { display: none; }
  .edgeever-editor-toolbar button { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; width: 36px; min-height: 32px; padding: 0; border: 1px solid transparent; border-radius: 999px; background: transparent; color: ${theme === "dark" ? "#cbd5e1" : "#64748b"}; }
  .edgeever-editor-toolbar button:active, .edgeever-editor-toolbar button.is-active { border-color: ${theme === "dark" ? "#166534" : "#bbf7d0"}; background: ${theme === "dark" ? "#14532d" : "#ecfdf5"}; color: ${theme === "dark" ? "#86efac" : "#047857"}; }
  .edgeever-editor-toolbar button:disabled { opacity: 0.38; }
  .edgeever-editor-toolbar .edgeever-ai-toolbar-button { width: auto; gap: 4px; padding: 0 10px; border-color: ${theme === "dark" ? "#166534" : "#bbf7d0"}; background: ${theme === "dark" ? "#052e24" : "#ecfdf5"}; color: ${theme === "dark" ? "#6ee7b7" : "#047857"}; font-weight: 750; }
  .edgeever-ai-selection-trigger { position: absolute; z-index: 18; display: inline-flex; min-width: 74px; min-height: 38px; align-items: center; justify-content: center; gap: 6px; padding: 0 13px; border: 1px solid ${theme === "dark" ? "#166534" : "#a7f3d0"}; border-radius: 999px; background: ${theme === "dark" ? "#052e24" : "#fff"}; color: ${theme === "dark" ? "#6ee7b7" : "#047857"}; box-shadow: 0 8px 24px rgb(2 44 34 / 20%); font-size: 14px; font-weight: 800; touch-action: manipulation; animation: edgeever-ai-selection-trigger-in 130ms ease-out; }
  .edgeever-ai-selection-trigger:active { border-color: #16a06e; background: ${theme === "dark" ? "#0b3b2d" : "#ecfdf5"}; transform: scale(.97); }
  .edgeever-ai-selection-trigger svg { width: 16px; height: 16px; }
  @keyframes edgeever-ai-selection-trigger-in { from { opacity: 0; transform: translateY(4px) scale(.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
  @media (prefers-reduced-motion: reduce) { .edgeever-ai-selection-trigger { animation: none; } }
  .tiptap { min-height: 100%; max-width: 100%; min-width: 0; outline: none; }
  .edgeever-editor-scroll {
    --edgeever-keyboard-inset: 0px;
    min-height: 0;
    min-width: 0;
    flex: 1;
    width: 100%;
    max-width: 100%;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
  }
  .edgeever-ai-selection-hint { position: absolute; z-index: 15; top: 64px; left: 50%; max-width: calc(100% - 32px); transform: translateX(-50%); padding: 9px 13px; border-radius: 999px; background: ${theme === "dark" ? "#1e293b" : "#0f172a"}; color: #fff; font-size: 13px; font-weight: 650; box-shadow: 0 8px 24px rgb(15 23 42 / 24%); }
  .edgeever-slash-menu { position: absolute; z-index: 19; right: 12px; left: 12px; display: grid; max-height: 224px; gap: 2px; overflow-y: auto; padding: 6px; border: 1px solid ${theme === "dark" ? "#334155" : "#dbe4df"}; border-radius: 14px; background: ${theme === "dark" ? "#111c18" : "#fff"}; box-shadow: 0 12px 32px rgb(2 6 23 / 20%); overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .edgeever-slash-menu.is-above { transform: translateY(-100%); }
  .edgeever-slash-item { display: flex; min-height: 42px; align-items: center; gap: 10px; width: 100%; padding: 6px 10px; border: 0; border-radius: 9px; background: transparent; color: ${theme === "dark" ? "#f8fafc" : "#0f172a"}; text-align: left; font: inherit; font-size: 14px; font-weight: 600; }
  .edgeever-slash-item.is-selected, .edgeever-slash-item:active { background: ${theme === "dark" ? "#0b3328" : "#ecfdf5"}; color: ${theme === "dark" ? "#6ee7b7" : "#047857"}; }
  .edgeever-slash-badge { display: inline-flex; min-width: 34px; height: 24px; align-items: center; justify-content: center; border-radius: 7px; background: ${theme === "dark" ? "#1e293b" : "#f1f5f9"}; color: ${theme === "dark" ? "#94a3b8" : "#475569"}; font-size: 12px; font-weight: 800; }
  .edgeever-slash-empty { padding: 12px 10px; color: ${theme === "dark" ? "#94a3b8" : "#64748b"}; font-size: 13px; text-align: center; }
  .edgeever-ai-undo { position: absolute; z-index: 15; top: 64px; right: 14px; left: 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 10px 9px 13px; border-radius: 10px; background: ${theme === "dark" ? "#1e293b" : "#0f172a"}; color: #fff; font-size: 13px; font-weight: 650; box-shadow: 0 8px 24px rgb(15 23 42 / 24%); }
  .edgeever-ai-undo button { min-height: 32px; padding: 0 11px; border: 1px solid rgb(255 255 255 / 28%); border-radius: 8px; background: transparent; color: #6ee7b7; font: inherit; font-weight: 750; }
  .edgeever-ai-panel { position: absolute; z-index: 20; inset: 0; display: flex; min-width: 0; flex-direction: column; background: ${theme === "dark" ? "#0f172a" : "#f8fafc"}; color: ${theme === "dark" ? "#f8fafc" : "#0f172a"}; }
  .edgeever-ai-panel button, .edgeever-ai-panel input, .edgeever-ai-panel textarea { font: inherit; }
  .edgeever-ai-panel-header { display: flex; flex: 0 0 auto; align-items: center; justify-content: space-between; gap: 12px; min-height: 58px; padding: 10px 14px; border-bottom: 1px solid ${theme === "dark" ? "#334155" : "#e2e8f0"}; background: ${theme === "dark" ? "#111c18" : "#fff"}; }
  .edgeever-ai-panel-header div { display: grid; min-width: 0; gap: 2px; }
  .edgeever-ai-panel-header strong { font-size: 16px; }
  .edgeever-ai-panel-header small { color: ${theme === "dark" ? "#94a3b8" : "#64748b"}; font-size: 12px; }
  .edgeever-ai-panel-header > button { width: 36px; height: 36px; border: 0; border-radius: 999px; background: transparent; color: ${theme === "dark" ? "#cbd5e1" : "#475569"}; font-size: 25px; }
  .edgeever-ai-panel-body { display: grid; min-height: 0; flex: 1 1 auto; align-content: start; gap: 14px; overflow-y: auto; padding: 14px; }
  .edgeever-ai-panel label, .edgeever-ai-picker-field { display: grid; gap: 6px; color: ${theme === "dark" ? "#e2e8f0" : "#334155"}; font-size: 13px; font-weight: 700; }
  .edgeever-ai-panel input, .edgeever-ai-panel textarea { width: 100%; border: 1px solid ${theme === "dark" ? "#475569" : "#cbd5e1"}; border-radius: 9px; outline: none; background: ${theme === "dark" ? "#111c18" : "#fff"}; color: ${theme === "dark" ? "#f8fafc" : "#0f172a"}; font-size: 15px; font-weight: 500; }
  .edgeever-ai-panel input { min-height: 44px; padding: 0 11px; }
  .edgeever-ai-panel textarea { min-height: 78px; resize: vertical; padding: 10px 11px; }
  .edgeever-ai-panel input:focus, .edgeever-ai-panel textarea:focus { border-color: #16a06e; box-shadow: 0 0 0 2px rgb(22 160 110 / 14%); }
  .edgeever-ai-picker-trigger { display: flex; width: 100%; min-height: 46px; align-items: center; justify-content: space-between; gap: 12px; padding: 0 13px; border: 1px solid ${theme === "dark" ? "#475569" : "#cbd5e1"}; border-radius: 10px; outline: none; background: ${theme === "dark" ? "#111c18" : "#fff"}; color: ${theme === "dark" ? "#f8fafc" : "#0f172a"}; text-align: left; font-size: 15px; font-weight: 550; }
  .edgeever-ai-picker-trigger:focus-visible, .edgeever-ai-picker-trigger[aria-expanded="true"] { border-color: #16a06e; box-shadow: 0 0 0 2px rgb(22 160 110 / 14%); }
  .edgeever-ai-picker-trigger > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .edgeever-ai-picker-chevron { flex: 0 0 auto; width: 9px; height: 9px; margin: -4px 2px 0 0; border-right: 2px solid ${theme === "dark" ? "#94a3b8" : "#64748b"}; border-bottom: 2px solid ${theme === "dark" ? "#94a3b8" : "#64748b"}; transform: rotate(45deg); }
  .edgeever-ai-picker-backdrop { position: absolute; z-index: 40; inset: 0; display: flex; align-items: flex-end; background: rgb(2 6 23 / 48%); animation: edgeever-ai-picker-fade 150ms ease-out; }
  .edgeever-ai-picker-sheet { display: flex; width: 100%; max-height: min(74%, 560px); min-height: 0; flex-direction: column; padding: 8px 12px max(12px, env(safe-area-inset-bottom)); border: 1px solid ${theme === "dark" ? "#33453d" : "#dbe4df"}; border-bottom: 0; border-radius: 22px 22px 0 0; background: ${theme === "dark" ? "#111c18" : "#fff"}; color: ${theme === "dark" ? "#f8fafc" : "#0f172a"}; box-shadow: 0 -18px 48px rgb(2 6 23 / 24%); animation: edgeever-ai-picker-rise 180ms cubic-bezier(.2,.8,.2,1); }
  .edgeever-ai-picker-handle { width: 38px; height: 4px; margin: 0 auto 5px; border-radius: 999px; background: ${theme === "dark" ? "#475569" : "#cbd5e1"}; }
  .edgeever-ai-picker-header { display: flex; flex: 0 0 auto; min-height: 48px; align-items: center; justify-content: space-between; gap: 12px; padding: 0 4px 4px 8px; }
  .edgeever-ai-picker-header strong { font-size: 17px; font-weight: 780; }
  .edgeever-ai-picker-header button { width: 36px; height: 36px; padding: 0; border: 0; border-radius: 999px; background: ${theme === "dark" ? "#17251f" : "#f1f5f9"}; color: ${theme === "dark" ? "#cbd5e1" : "#475569"}; font-size: 24px; line-height: 1; }
  .edgeever-ai-picker-options { min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .edgeever-ai-picker-options > button { display: flex; width: 100%; min-height: 50px; align-items: center; justify-content: space-between; gap: 14px; padding: 8px 12px; border: 0; border-bottom: 1px solid ${theme === "dark" ? "#26382f" : "#edf2ef"}; border-radius: 9px; outline: none; background: transparent; color: ${theme === "dark" ? "#e2e8f0" : "#0f172a"}; text-align: left; font-size: 15px; font-weight: 550; }
  .edgeever-ai-picker-options > button:last-child { border-bottom-color: transparent; }
  .edgeever-ai-picker-options > button.is-selected { background: ${theme === "dark" ? "#0b3328" : "#ecfdf5"}; color: ${theme === "dark" ? "#6ee7b7" : "#047857"}; font-weight: 720; }
  .edgeever-ai-picker-options > button:focus-visible { box-shadow: inset 0 0 0 2px #16a06e; }
  .edgeever-ai-picker-check { display: grid; width: 20px; height: 20px; flex: 0 0 auto; place-items: center; border-radius: 999px; background: #16a06e; color: #fff; font-size: 13px; font-weight: 850; opacity: 0; }
  .edgeever-ai-picker-options > button.is-selected .edgeever-ai-picker-check { opacity: 1; }
  @keyframes edgeever-ai-picker-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes edgeever-ai-picker-rise { from { transform: translateY(20px); opacity: .7; } to { transform: translateY(0); opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .edgeever-ai-picker-backdrop, .edgeever-ai-picker-sheet { animation: none; } }
  .edgeever-ai-result-heading { display: flex; align-items: center; justify-content: space-between; color: ${theme === "dark" ? "#e2e8f0" : "#334155"}; font-size: 13px; font-weight: 750; }
  .edgeever-ai-result-heading small { color: #16a06e; }
  .edgeever-ai-result { min-height: 170px; max-height: min(42vh, 360px); overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; padding: 12px; border: 1px solid ${theme === "dark" ? "#334155" : "#dbe4df"}; border-radius: 10px; background: ${theme === "dark" ? "#17251f" : "#fff"}; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15px; line-height: 1.55; }
  .edgeever-ai-result > span { color: ${theme === "dark" ? "#94a3b8" : "#64748b"}; }
  .edgeever-ai-refine-row { display: flex; gap: 8px; }
  .edgeever-ai-refine-row input { min-width: 0; flex: 1; }
  .edgeever-ai-refine-row button, .edgeever-ai-panel-footer button { min-height: 40px; padding: 0 12px; border: 1px solid ${theme === "dark" ? "#475569" : "#cbd5e1"}; border-radius: 9px; background: ${theme === "dark" ? "#111c18" : "#fff"}; color: ${theme === "dark" ? "#f8fafc" : "#0f172a"}; font-weight: 700; }
  .edgeever-ai-panel button:disabled { opacity: 0.42; }
  .edgeever-ai-progress { margin: 0; color: ${theme === "dark" ? "#a1a1aa" : "#52525b"}; font-size: 13px; line-height: 1.45; }
  .edgeever-ai-error { margin: 0; color: ${theme === "dark" ? "#fda4af" : "#be123c"}; font-size: 13px; line-height: 1.45; }
  .edgeever-ai-panel-footer { display: grid; flex: 0 0 auto; gap: 9px; padding: 10px 12px max(10px, env(safe-area-inset-bottom)); border-top: 1px solid ${theme === "dark" ? "#334155" : "#e2e8f0"}; background: ${theme === "dark" ? "#111c18" : "#fff"}; }
  .edgeever-ai-panel-footer > div { display: flex; gap: 8px; }
  .edgeever-ai-panel-footer > div button { min-width: 0; flex: 1; }
  .edgeever-ai-panel-footer .is-primary { border-color: #16a06e; background: #16a06e; color: #fff; }
  .edgeever-editor-content {
    min-height: 100%;
    max-width: 100%;
    min-width: 0;
    padding: 18px 12px calc(32px + var(--edgeever-keyboard-inset));
    scroll-padding-bottom: calc(32px + var(--edgeever-keyboard-inset));
    font-size: 1rem;
    line-height: var(--editor-body-line-height);
    overflow-wrap: anywhere;
    word-break: break-word;
    font-feature-settings: "chws" 1;
    caret-color: ${options?.viewer ? "transparent" : "#0f766e"};
  }
  .edgeever-viewer-content { -webkit-user-select: text; user-select: text; cursor: text; }
  .edgeever-search-match {
    border-radius: 0.2rem;
    background-color: rgb(254 240 138 / 0.8);
    box-shadow: 0 0 0 1px rgb(234 179 8 / 0.25);
  }
  .edgeever-search-match-active {
    background-color: rgb(251 191 36 / 0.9);
    box-shadow: 0 0 0 2px rgb(217 119 6 / 0.45);
  }
  .edgeever-editor-content > :first-child { margin-top: 0; }
  .edgeever-editor-content p {
    margin: 0 0 var(--editor-paragraph-spacing) 0;
    padding: 0;
    max-width: 100%;
    font-size: 1rem;
    line-height: var(--editor-body-line-height);
  }
  .edgeever-editor-content p.is-editor-empty:first-child::before { float: left; height: 0; color: #94a3b8; content: attr(data-placeholder); pointer-events: none; }
  .edgeever-editor-content h1,
  .edgeever-editor-content h2,
  .edgeever-editor-content h3,
  .edgeever-editor-content h4,
  .edgeever-editor-content h5,
  .edgeever-editor-content h6 {
    max-width: 100%;
    overflow-wrap: anywhere;
    line-height: 1.35;
    font-weight: 600;
    color: ${theme === "dark" ? "#f8fafc" : "#27272a"};
  }
  .edgeever-editor-content h1 { margin: 0.75em 0 0.5em; font-size: 1.875rem; font-weight: 650; line-height: 1.26; color: ${theme === "dark" ? "#f8fafc" : "#1a1d21"}; }
  .edgeever-editor-content h2 { margin: 1.15em 0 0.45em; font-size: 1.5rem; line-height: 1.3; }
  .edgeever-editor-content h3 { margin: 1em 0 0.4em; font-size: 1.25rem; line-height: 1.35; }
  .edgeever-editor-content h4 { margin: 0.9em 0 0.35em; font-size: 1.125rem; line-height: 1.38; }
  .edgeever-editor-content h5 { margin: 0.8em 0 0.3em; font-size: 1.0625rem; line-height: 1.4; }
  .edgeever-editor-content h6 { margin: 0.75em 0 0.28em; font-size: 1rem; line-height: 1.42; }
  .edgeever-editor-content ul[data-type="taskList"] { margin: 0 0 var(--editor-paragraph-spacing); padding-left: 0; list-style: none; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] { display: flex; align-items: flex-start; gap: 9px; margin: 4px 0; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] > label { display: inline-flex; flex: 0 0 auto; align-items: center; margin-top: 3px; user-select: none; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] > label input { width: 18px; height: 18px; margin: 0; border-radius: 3px; accent-color: #1a1d21; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] > div { min-width: 0; flex: 1 1 auto; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] > div > p { margin-bottom: 0; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked="true"] > div > p { color: #94a3b8; text-decoration: line-through; }
  .edgeever-editor-content ul[data-type="taskList"] ul[data-type="taskList"] { margin: 4px 0 0; padding-left: 24px; }
  .edgeever-editor-content blockquote { margin: 0 0 1rem; max-width: 100%; border: 0; border-radius: 8px; padding: 0.75rem 1rem; background: ${theme === "dark" ? "rgba(255, 255, 255, 0.05)" : "#f3f5f7"}; color: ${theme === "dark" ? "#f8fafc" : "#3d4450"}; }
  .edgeever-editor-content blockquote > :last-child { margin-bottom: 0; }
  .edgeever-editor-content [data-leeef-excerpt-timestamp] { font-size: 0.875em; opacity: 0.75; }
  .edgeever-editor-content pre { max-width: 100%; overflow-x: auto; border-radius: 8px; border: 1px solid ${theme === "dark" ? "#334155" : "#e2e8f0"}; padding: 12px 90px 12px 14px; background: ${theme === "dark" ? "#1e293b" : "#f8fafc"}; color: ${theme === "dark" ? "#e2e8f0" : "#0f172a"}; font-size: 0.88rem; box-shadow: 0 1px 2px ${theme === "dark" ? "rgba(0, 0, 0, 0.2)" : "rgba(15, 23, 42, 0.03)"}; }
  .edgeever-editor-content code { border-radius: 4px; padding: 2px 5px; border: 1px solid ${theme === "dark" ? "rgba(255, 255, 255, 0.12)" : "#e1e5ea"}; background: ${theme === "dark" ? "rgba(255, 255, 255, 0.06)" : "#f3f5f7"}; color: ${theme === "dark" ? "#f8fafc" : "#3d4450"}; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.88em; font-weight: 400; }
  .edgeever-editor-content pre code { padding: 0; border: 0; background: transparent; font-size: inherit; font-weight: normal; color: inherit; }
  .edgeever-editor-content .tiptap-mathematics-render[data-type="block-math"] { max-width: 100%; margin: 16px 0; overflow-x: auto; overflow-y: hidden; padding: 4px 0; text-align: center; -webkit-overflow-scrolling: touch; }
  .edgeever-editor-content .inline-math-error, .edgeever-editor-content .block-math-error { color: ${theme === "dark" ? "#fda4af" : "#be123c"}; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  /* External hyperlinks (match Web default ProseMirror). Attachment chips override below. */
  .edgeever-editor-content a {
    color: ${theme === "dark" ? "#cad4ce" : "#404040"};
    font-weight: 500;
    text-decoration: underline;
    text-decoration-color: ${theme === "dark" ? "rgba(202, 212, 206, 0.45)" : "rgba(64, 64, 64, 0.45)"};
    text-underline-offset: 2px;
    cursor: pointer;
  }
  .edgeever-editor-content a:active {
    color: ${theme === "dark" ? "#eef3f0" : "#0a0a0a"};
    text-decoration-color: ${theme === "dark" ? "#eef3f0" : "#0a0a0a"};
  }
  /* Compact attachment chips: still ≥48px touch height, less vertical bulk than 58px. */
  .edgeever-editor-content a.edgeever-attachment-link, .edgeever-editor-content a[href*="/api/v1/resources/"] {
    display: flex;
    min-width: 0;
    max-width: 100%;
    min-height: 48px;
    align-items: center;
    gap: 8px;
    margin: 6px 0;
    border: 1px solid ${theme === "dark" ? "#334155" : "#cbd5e1"};
    border-radius: 10px;
    padding: 7px 10px;
    background: ${theme === "dark" ? "#172033" : "#f8fafc"};
    color: ${theme === "dark" ? "#f1f5f9" : "#1e293b"};
    font-size: 0.93rem;
    font-weight: 700;
    line-height: 1.3;
    text-decoration: none;
    overflow: hidden;
  }
  .edgeever-editor-content a.edgeever-attachment-link::before, .edgeever-editor-content a[href*="/api/v1/resources/"]::before {
    display: inline-flex;
    width: 30px;
    height: 30px;
    flex: 0 0 30px;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    background: ${theme === "dark" ? "#134e4a" : "#ecfdf5"};
    color: ${theme === "dark" ? "#cbd5e1" : "#64748b"};
    content: "FILE";
    font-size: 8px;
    font-weight: 800;
    letter-spacing: -0.2px;
  }
  .edgeever-editor-content a.edgeever-attachment-kind-image::before { background: ${theme === "dark" ? "#064e3b" : "#ecfdf5"}; color: ${theme === "dark" ? "#6ee7b7" : "#10b981"}; content: "▧"; font-size: 20px; }
  .edgeever-editor-content a.edgeever-attachment-kind-audio::before { background: ${theme === "dark" ? "#0c4a6e" : "#f0f9ff"}; color: ${theme === "dark" ? "#7dd3fc" : "#0ea5e9"}; content: "♪"; font-size: 21px; }
  .edgeever-editor-content a.edgeever-attachment-kind-video::before { background: ${theme === "dark" ? "#881337" : "#fff1f2"}; color: ${theme === "dark" ? "#fda4af" : "#f43f5e"}; content: "▶"; font-size: 15px; }
  .edgeever-editor-content a.edgeever-attachment-kind-pdf::before { background: ${theme === "dark" ? "#881337" : "#fff1f2"}; color: ${theme === "dark" ? "#fda4af" : "#e11d48"}; content: "PDF"; }
  .edgeever-editor-content a.edgeever-attachment-kind-spreadsheet::before { background: ${theme === "dark" ? "#14532d" : "#f0fdf4"}; color: ${theme === "dark" ? "#86efac" : "#16a34a"}; content: "XLS"; }
  .edgeever-editor-content a.edgeever-attachment-kind-document::before { background: ${theme === "dark" ? "#1e3a8a" : "#eff6ff"}; color: ${theme === "dark" ? "#93c5fd" : "#2563eb"}; content: "DOC"; }
  .edgeever-editor-content a.edgeever-attachment-kind-presentation::before { background: ${theme === "dark" ? "#7c2d12" : "#fff7ed"}; color: ${theme === "dark" ? "#fdba74" : "#f97316"}; content: "PPT"; }
  .edgeever-editor-content a.edgeever-attachment-kind-archive::before { background: ${theme === "dark" ? "#713f12" : "#fffbeb"}; color: ${theme === "dark" ? "#fde68a" : "#d97706"}; content: "ZIP"; }
  .edgeever-editor-content a.edgeever-attachment-kind-code::before { background: ${theme === "dark" ? "#581c87" : "#faf5ff"}; color: ${theme === "dark" ? "#d8b4fe" : "#8b5cf6"}; content: "</>"; }
  .edgeever-editor-content a.edgeever-attachment-kind-text::before { background: ${theme === "dark" ? "#334155" : "#f1f5f9"}; color: ${theme === "dark" ? "#cbd5e1" : "#64748b"}; content: "TXT"; }
  .edgeever-editor-content a.edgeever-attachment-kind-apk::before { background: ${theme === "dark" ? "#064e3b" : "#ecfdf5"}; color: ${theme === "dark" ? "#6ee7b7" : "#059669"}; content: "APK"; }
  .edgeever-editor-content a.edgeever-attachment-kind-exe::before { background: ${theme === "dark" ? "#0c4a6e" : "#f0f9ff"}; color: ${theme === "dark" ? "#7dd3fc" : "#0284c7"}; content: "EXE"; }
  .edgeever-editor-content a.edgeever-attachment-kind-dmg::before { background: ${theme === "dark" ? "#4c1d95" : "#f5f3ff"}; color: ${theme === "dark" ? "#c4b5fd" : "#7c3aed"}; content: "DMG"; }
  .edgeever-editor-content a.edgeever-attachment-kind-linux::before { background: ${theme === "dark" ? "#7c2d12" : "#fff7ed"}; color: ${theme === "dark" ? "#fdba74" : "#ea580c"}; content: "LINUX"; }
  .edgeever-editor-content a.edgeever-attachment-kind-executable::before { background: ${theme === "dark" ? "#134e4a" : "#ccfbf1"}; color: ${theme === "dark" ? "#5eead4" : "#0d9488"}; content: "BIN"; }
  .edgeever-editor-content a.edgeever-attachment-kind-book::before { background: ${theme === "dark" ? "#78350f" : "#fef3c7"}; color: ${theme === "dark" ? "#fcd34d" : "#b45309"}; content: "BOOK"; }
  .edgeever-editor-content a.edgeever-attachment-kind-font::before { background: ${theme === "dark" ? "#312e81" : "#e0e7ff"}; color: ${theme === "dark" ? "#a5b4fc" : "#4f46e5"}; content: "FONT"; }
  .edgeever-editor-content a.edgeever-attachment-kind-diskimage::before { background: ${theme === "dark" ? "#164e63" : "#cffafe"}; color: ${theme === "dark" ? "#67e8f9" : "#0891b2"}; content: "ISO"; }
  .edgeever-editor-content a.edgeever-attachment-kind-database::before { background: ${theme === "dark" ? "#701a75" : "#fae8ff"}; color: ${theme === "dark" ? "#f0abfc" : "#c026d3"}; content: "DB"; }
  .edgeever-editor-content a.edgeever-attachment-kind-design::before { background: ${theme === "dark" ? "#831843" : "#fdf2f8"}; color: ${theme === "dark" ? "#f472b6" : "#db2777"}; content: "DESIGN"; }
  .edgeever-editor-content a.edgeever-attachment-kind-model3d::before { background: ${theme === "dark" ? "#1e3a8a" : "#eff6ff"}; color: ${theme === "dark" ? "#93c5fd" : "#2563eb"}; content: "3D"; }
  .edgeever-editor-content a.edgeever-attachment-kind-script::before { background: ${theme === "dark" ? "#064e3b" : "#ecfdf5"}; color: ${theme === "dark" ? "#6ee7b7" : "#059669"}; content: "SHELL"; }
  .edgeever-editor-content a.edgeever-attachment-kind-log::before { background: ${theme === "dark" ? "#27272a" : "#f4f4f5"}; color: ${theme === "dark" ? "#a1a1aa" : "#71717a"}; content: "LOG"; }
  .edgeever-editor-content a.edgeever-attachment-kind-certificate::before { background: ${theme === "dark" ? "#713f12" : "#fefce8"}; color: ${theme === "dark" ? "#fde047" : "#ca8a04"}; content: "KEY"; }
  .edgeever-editor-content a.edgeever-attachment-kind-diagram::before { background: ${theme === "dark" ? "#134e4a" : "#f0fdfa"}; color: ${theme === "dark" ? "#5eead4" : "#0d9488"}; content: "DIAG"; }
  .edgeever-editor-content .edgeever-unsupported-content {
    border: 1px dashed ${theme === "dark" ? "#64748b" : "#94a3b8"};
    border-radius: 8px;
    background: ${theme === "dark" ? "#1e293b" : "#f8fafc"};
    color: ${theme === "dark" ? "#cbd5e1" : "#475569"};
    font-size: 12px;
    font-weight: 600;
  }
  ${DETAILS_EDITOR_CSS}
  .edgeever-editor-content .edgeever-unsupported-content--block { display: block; margin: 8px 0; padding: 12px; }
  .edgeever-editor-content .edgeever-unsupported-content--inline { display: inline-block; margin: 0 2px; padding: 2px 6px; }
  .edgeever-editor-content .edgeever-unsupported-mark { border-bottom: 1px dashed ${theme === "dark" ? "#94a3b8" : "#64748b"}; }
  .edgeever-editor-content .edgeever-bookmark-card {
    margin: 12px 0;
    border: 1px solid ${theme === "dark" ? "#334155" : "#e2e8f0"};
    border-radius: 12px;
    overflow: hidden;
    background: ${theme === "dark" ? "#0f172a" : "#ffffff"};
  }
  .edgeever-editor-content .edgeever-bookmark-card-link {
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    gap: 12px;
    text-decoration: none;
    color: inherit;
  }
  .edgeever-editor-content .edgeever-bookmark-card-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    flex: 1;
    padding: 12px 14px;
  }
  .edgeever-editor-content .edgeever-bookmark-card-title {
    font-size: 14px;
    font-weight: 600;
    color: ${theme === "dark" ? "#f1f5f9" : "#1e293b"};
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .edgeever-editor-content .edgeever-bookmark-card-description {
    margin: 0;
    font-size: 12px;
    line-height: 1.45;
    color: ${theme === "dark" ? "#94a3b8" : "#64748b"};
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .edgeever-editor-content .edgeever-bookmark-card-domain {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: ${theme === "dark" ? "#94a3b8" : "#64748b"};
  }
  .edgeever-editor-content .edgeever-bookmark-card-favicon { width: 14px; height: 14px; border-radius: 2px; object-fit: contain; }
  .edgeever-editor-content .edgeever-bookmark-card-cover { width: 104px; max-height: 96px; object-fit: cover; flex-shrink: 0; }
  .edgeever-editor-content a.edgeever-attachment-link::after, .edgeever-editor-content a[href*="/api/v1/resources/"]::after {
    margin-left: auto;
    flex: 0 0 auto;
    color: ${theme === "dark" ? "#94a3b8" : "#64748b"};
    content: attr(data-attachment-meta) "  ⋯";
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .edgeever-code-block, .edgeever-mermaid-code-block { position: relative; margin: 18px 0; overflow: visible; background: transparent; }
  .edgeever-code-copy-button { position: absolute; top: 8px; right: 8px; z-index: 1; border: 1px solid ${theme === "dark" ? "#475569" : "#cbded1"}; border-radius: 6px; padding: 5px 8px; background: ${theme === "dark" ? "rgba(30, 41, 59, 0.94)" : "rgba(247, 251, 248, 0.94)"}; color: ${theme === "dark" ? "#cbd5e1" : "#475569"}; font: inherit; font-size: 12px; line-height: 1.35; }
  .edgeever-code-copy-button:active { border-color: #0f766e; color: ${theme === "dark" ? "#86efac" : "#0f766e"}; }
  .edgeever-editor-scroll:has(.edgeever-x6-document) { display: flex; flex-direction: column; overflow: hidden; }
  .edgeever-x6-document, .edgeever-diagram-reader-host { display: flex; flex-direction: column; height: 100%; min-height: 100%; padding: 8px 12px 12px; background: ${theme === "dark" ? "#0f172a" : "#fff"}; }
  .edgeever-diagram-reader-controls { flex: 0 0 auto; }
  .edgeever-x6-diagram { flex: 1 1 auto; width: 100%; height: auto; min-height: 240px; overflow: hidden; border: 1px solid ${theme === "dark" ? "#26382f" : "#e3ece7"}; border-radius: 14px; background: ${theme === "dark" ? DIAGRAM_CANVAS_DARK : DIAGRAM_CANVAS_LIGHT}; touch-action: none; }
  .edgeever-x6-diagram .x6-graph-svg { overflow: hidden; }
  .edgeever-x6-diagram .x6-node { cursor: pointer; }
  .edgeever-mermaid-code-block > pre { display: none; margin: 8px 0 0; }
  .edgeever-mermaid-code-block.is-source-visible > pre { display: block; }
  .edgeever-mermaid-preview { display: flex; min-height: 72px; align-items: center; justify-content: flex-start; overflow-x: auto; padding: 8px 4px; background: transparent; }
  .edgeever-mermaid-preview[hidden] { display: none; }
  .edgeever-mermaid-svg { display: flex; width: max-content; min-width: 100%; flex: none; justify-content: center; }
  .edgeever-mermaid-svg svg { display: block; max-width: none; max-height: none; flex: none; }
  .edgeever-mermaid-message, .edgeever-mermaid-error { margin: 0; font-size: 14px; line-height: 1.5; text-align: center; }
  .edgeever-mermaid-message { color: ${theme === "dark" ? "#94a3b8" : "#64748b"}; }
  .edgeever-mermaid-error { color: ${theme === "dark" ? "#fda4af" : "#be123c"}; }
  .edgeever-editor-content img { display: block; max-width: 100%; height: auto; margin: 14px auto; border-radius: 10px; }
  /* Shared by preview + edit (same LocalTiptapEditor styles).
     Let 1-3 columns size naturally by content with a readable floor; once a
     table reaches 4+ columns, expand to a comfortable per-column budget and
     scroll inside .tableWrapper — never crush cells to a single word or widen
     the page via 100vw / desktop col widths. */
  .edgeever-editor-content .tableWrapper {
    --mobile-table-column-width: clamp(7.5rem, 38cqi, 12rem);
    container-type: inline-size;
    display: block;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    margin-top: 20px;
    margin-right: 0;
    margin-bottom: 20px;
    margin-left: 0;
    border: 1px solid ${theme === "dark" ? "#334155" : "#e2e8f0"};
    border-radius: 6px;
    background: ${theme === "dark" ? "#0f172a" : "#fff"};
    box-shadow: 0 1px 3px ${theme === "dark" ? "rgba(0, 0, 0, 0.2)" : "rgba(15, 23, 42, 0.03)"};
    overscroll-behavior-inline: contain;
    scrollbar-width: thin;
    scrollbar-color: rgba(100, 116, 139, 0.45) transparent;
  }
  .edgeever-editor-content .tableWrapper::-webkit-scrollbar {
    height: 6px;
  }
  .edgeever-editor-content .tableWrapper::-webkit-scrollbar-thumb {
    border-radius: 999px;
    background: rgba(100, 116, 139, 0.4);
  }
  .edgeever-editor-content table {
    width: 100%;
    max-width: none;
    min-width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    table-layout: fixed;
  }
  /* 1-3 columns size by content while keeping a readable minimum width. */
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(-n+3)) {
    --mobile-table-column-width: initial;
    table-layout: auto;
    width: 100%;
    min-width: 100%;
  }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(2)) {
    --mobile-table-min-column-width: 5.5rem;
  }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(3)) {
    --mobile-table-min-column-width: 6.5rem;
  }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(-n+3)) col {
    width: auto !important;
    min-width: 0 !important;
  }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(n+4)) {
    width: max-content;
    --mobile-table-column-width: clamp(7.5rem, 38cqi, 12rem);
    --mobile-table-min-column-width: var(--mobile-table-column-width);
  }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(n+4)) col {
    width: var(--mobile-table-column-width) !important;
    min-width: var(--mobile-table-column-width) !important;
  }
  .edgeever-editor-content table:not(:has(colgroup)) {
    --mobile-table-column-width: initial;
    --mobile-table-min-column-width: clamp(7rem, 34cqi, 11rem);
    table-layout: auto;
    width: 100%;
    min-width: 100%;
  }
  .edgeever-editor-content th, .edgeever-editor-content td {
    position: relative;
    width: var(--mobile-table-column-width, auto);
    min-width: var(--mobile-table-min-column-width, var(--mobile-table-column-width, 0));
    max-width: var(--mobile-table-column-width, none);
    border: 0;
    border-right: 1px solid ${theme === "dark" ? "#334155" : "#e2e8f0"};
    border-bottom: 1px solid ${theme === "dark" ? "#334155" : "#e2e8f0"};
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
    white-space: normal;
    overflow-wrap: break-word;
    word-break: normal;
    line-height: 1.4;
    transition: background-color 120ms ease;
  }
  .edgeever-editor-content th { background: ${theme === "dark" ? "#1e293b" : "#f8fafc"}; color: ${theme === "dark" ? "#f8fafc" : "#0f172a"}; font-size: 1em; font-weight: 600; word-break: keep-all; }
  .edgeever-editor-content table:not(:has([rowspan])) th:last-child, .edgeever-editor-content table:not(:has([rowspan])) td:last-child { border-right: 0; }
  .edgeever-editor-content table:not(:has([rowspan])) tr:last-child th, .edgeever-editor-content table:not(:has([rowspan])) tr:last-child td { border-bottom: 0; }
  .edgeever-editor-content table:has([rowspan]) { margin-bottom: -1px; }
  .edgeever-editor-content tbody tr:nth-child(even) td { background: ${theme === "dark" ? "rgba(15, 23, 42, 0.6)" : "#fafafa"}; }
  .edgeever-editor-content tbody tr:hover td { background: ${theme === "dark" ? "#1e293b" : "#f1f5f9"}; }
  .edgeever-editor-content th p, .edgeever-editor-content td p { margin: 0; }
  .grid-height-picker { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 14px; }
  .grid-height-picker select { padding: 6px; font: inherit; background: transparent; color: inherit; border: 1px solid #94a3b8; border-radius: 6px; }
  [data-grid-height="low"] { --grid-height: 40px; --grid-lines: 1; }
  [data-grid-height="medium"] { --grid-height: 64px; --grid-lines: 2; }
  [data-grid-height="high"] { --grid-height: 88px; --grid-lines: 3; }
  [data-grid-height="extraHigh"] { --grid-height: 136px; --grid-lines: 5; }
  [data-grid-height] .edgeever-viewer-content td { box-sizing: border-box; height: var(--grid-height, 40px); }
  [data-grid-height="low"] .edgeever-viewer-content td { vertical-align: middle; }
  [data-grid-height] .edgeever-viewer-content td p {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--grid-lines, none);
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: 22px;
  }
  .edgeever-editor-content .selectedCell::after { position: absolute; inset: 0; content: ""; pointer-events: none; background: rgba(16, 185, 129, 0.14); }
  .edgeever-image-upload-placeholder { position: relative; max-width: 100%; min-height: 112px; margin: 14px auto; overflow: hidden; border-radius: 10px; background: ${theme === "dark" ? "#1e293b" : "#f1f5f9"}; }
  .edgeever-image-upload-preview { display: block; width: 100%; max-height: 360px; margin: 0 !important; object-fit: contain; border-radius: 10px; }
  .edgeever-image-upload-overlay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 10px; border-radius: 10px; background: rgba(15, 23, 42, 0.38); color: #fff; font-size: 14px; font-weight: 600; text-shadow: 0 1px 2px rgba(15, 23, 42, 0.45); }
  .edgeever-image-node, .edgeever-image-upload-result { position: relative; display: block; max-width: 100%; margin: 14px auto; line-height: 0; }
  .edgeever-image-node.is-loading, .edgeever-image-node.is-failed { min-height: 120px; overflow: hidden; border-radius: 10px; background: ${theme === "dark" ? "#1e293b" : "#f1f5f9"}; }
  .edgeever-image-loading { display: flex; min-height: 120px; align-items: center; justify-content: center; gap: 10px; padding: 16px; color: ${theme === "dark" ? "#94a3b8" : "#64748b"}; font-size: 13px; font-weight: 600; line-height: 1.3; }
  .edgeever-image-loading[hidden] { display: none; }
  .edgeever-image-loading-label { text-align: center; }
  .edgeever-image-node > img, .edgeever-image-upload-result > img { display: block; width: 100%; margin: 0; border-radius: 10px; }
  .edgeever-image-node > img[hidden] { display: none; }
  [data-edgeever-image-gallery] { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: stretch; gap: 8px; margin: 14px 0; }
  [data-edgeever-image-gallery][data-image-gallery-layout="3"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  [data-edgeever-image-gallery][data-image-gallery-layout="1"] { grid-template-columns: minmax(0, 1fr); }
  [data-edgeever-image-gallery] > .edgeever-image-node, [data-edgeever-image-gallery] > img { width: 100% !important; min-width: 0; height: 100%; min-height: 112px; max-height: 220px; margin: 0 !important; overflow: hidden; border-radius: 10px; background: ${theme === "dark" ? "#1e293b" : "#f1f5f9"}; }
  [data-edgeever-image-gallery] > .edgeever-image-node > img, [data-edgeever-image-gallery] > img { width: 100%; height: 100%; min-height: 112px; max-height: 220px; object-fit: cover; }
  ${NATIVE_IMAGE_GALLERY_CSS}
  .edgeever-image-node.is-selected > img, .edgeever-image-upload-result.is-selected > img { outline: 2px solid #0f766e; outline-offset: 3px; }
  .edgeever-image-actions { position: absolute; right: 8px; bottom: 8px; z-index: 3; display: inline-flex; width: 42px; height: 42px; appearance: none; align-items: center; justify-content: center; border: 1px solid ${theme === "dark" ? "#475569" : "#cbd5e1"}; border-radius: 999px; background: ${theme === "dark" ? "rgba(15, 23, 42, 0.9)" : "rgba(255, 255, 255, 0.92)"}; color: ${theme === "dark" ? "#e2e8f0" : "#334155"}; font-size: 24px; font-weight: 700; line-height: 1; box-shadow: 0 3px 12px rgba(15, 23, 42, 0.2); }
  .edgeever-image-actions[hidden] { display: none; }
  .edgeever-image-size-controls { position: absolute; top: 8px; left: 50%; z-index: 2; display: flex; width: max-content; max-width: calc(100vw - 40px); align-items: center; gap: 3px; transform: translateX(-50%); border: 1px solid ${theme === "dark" ? "#475569" : "#bbf7d0"}; border-radius: 9px; padding: 4px; background: ${theme === "dark" ? "rgba(15, 23, 42, 0.96)" : "rgba(255, 255, 255, 0.96)"}; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.2); line-height: 1.15; }
  .edgeever-image-size-controls[hidden] { display: none; }
  .edgeever-image-size-button { display: inline-flex; min-width: 52px; min-height: 38px; appearance: none; align-items: center; justify-content: center; border: 0; border-radius: 7px; padding: 4px 7px; background: transparent; color: ${theme === "dark" ? "#cbd5e1" : "#475569"}; font: inherit; font-size: 12px; font-weight: 700; }
  .edgeever-image-size-button.is-active { background: ${theme === "dark" ? "#134e4a" : "#ccfbf1"}; color: ${theme === "dark" ? "#99f6e4" : "#0f766e"}; }
  .edgeever-image-upload-spinner { width: 18px; height: 18px; border: 2px solid ${theme === "dark" ? "#475569" : "#cbd5e1"}; border-top-color: #0f766e; border-radius: 999px; animation: edgeever-image-upload-spin 0.8s linear infinite; }
  @keyframes edgeever-image-upload-spin { to { transform: rotate(360deg); } }
  .edgeever-editor-content hr { margin: 24px 0; border: 0; border-top: 1px solid #cbd5e1; }
  ${PHONE_IMAGE_FILL_CSS}
`;
};
