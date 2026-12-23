import type { MobileViewerBodyFocusTarget } from "@edgeever/shared/mobile-editor";
import type {
  NoteImageCardWidth,
  NoteImageFontSize,
  NoteImageFontStyle,
  NoteImageTheme,
} from "@edgeever/shared/note-image-card";

export type OutlineItem = {
  level: number;
  pos: number;
  text: string;
};

export type BridgeMessage =
  | { type: "ready"; startupMs: number }
  | { type: "change"; contentMarkdown: string; contentJson: string }
  | { type: "loadResource"; requestId: string; source: string }
  | { type: "loadVideoThumbnail"; requestId: string; targetJson: string }
  | { type: "resourcePress"; targetJson: string }
  | { type: "videoPreview"; targetJson: string }
  | { type: "imagePreview"; source: string; alt: string }
  | { type: "doubleTap"; pos?: number; textOffset?: number; viewportOffsetY?: number; scrollTop?: number }
  | { type: "tapEdit"; pos: number; textOffset: number; viewportOffsetY?: number; scrollTop?: number }
  | { type: "pickImage" }
  | { type: "searchResult"; count: number; index: number }
  | { type: "outline"; items: OutlineItem[]; activePos: number | null }
  | { type: "readerScroll"; collapsed: boolean }
  | { type: "imageExportFontStatus"; requestId: string; status: "loading" | "fallback" | "ready" }
  | { type: "imageExportFontsReady"; requestId: string }
  | { type: "imageExportChunk"; requestId: string; chunk: string }
  | {
      type: "imageExportComplete";
      fontFallback: boolean;
      requestId: string;
      filename: string;
      mimeType: string;
      width: number;
      height: number;
      totalImages: number;
      failedImages: number;
    }
  | { type: "imageExportError"; requestId: string; message: string }
  | { type: "activeFlags"; flags: number }
  | { type: "log"; message: string }
  | { type: "error"; message: string };

export type ConfigureOptions = {
  mode?: "viewer" | "editor";
  locale?: string;
  theme?: "light" | "dark";
  placeholder?: string;
  tapToEdit?: boolean;
  autoFocusEnd?: boolean;
};

export type ImageExportRequest = {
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

export type EdgeEverEditorAPI = {
  configure: (opts: ConfigureOptions) => void;
  setMarkdown: (md: string) => void;
  setDocumentFromJSON: (json: string) => void;
  resetReaderScroll: () => void;
  resolveResource: (requestId: string, dataUrl: string | null) => void;
  getMarkdown: () => string;
  getDocument: () => string;
  captureSelection: () => string | null;
  applySelectionDraft: (markdown: string, mode: "append" | "replace") => boolean;
  undo: () => boolean;
  focusEnd: () => void;
  focusAtTarget: (targetJsonOrObj: string | MobileViewerBodyFocusTarget) => void;
  ensureCaretVisible: () => void;
  flush: () => void;
  exec: (actionId: string) => void;
  beginImageUpload: (uploadId: string, previewDataUrl: string) => void;
  completeImageUpload: (uploadId: string, imageUrl: string, alt: string) => void;
  groupImages: (sources: string[]) => boolean;
  cancelImageUpload: (uploadId: string) => void;
  search: (query: string, requestedIndex: number) => void;
  scrollToHeading: (pos: number) => void;
  exportImage: (request: ImageExportRequest) => void;
};

export type PostBridgeMessage = (msg: BridgeMessage) => void;

export function postBridgeMessage(msg: BridgeMessage) {
  try {
    (window as unknown as { webkit?: { messageHandlers?: { edgeever?: { postMessage: (m: unknown) => void } } } })
      .webkit?.messageHandlers?.edgeever?.postMessage(msg);
  } catch {
    // native host unavailable (browser preview)
  }
}
