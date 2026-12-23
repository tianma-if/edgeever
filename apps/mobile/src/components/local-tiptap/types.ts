import type {
  AiAction,
  AiPromptParameterKind,
  AiPromptResultMode,
  AiStreamEvent,
  AiTargetLanguage,
  AiTone,
  TableRowHeight,
  TiptapDoc,
} from "@edgeever/shared";
import { canReplaceAiSource } from "@edgeever/shared";
import type { AiDraftIncompleteReason } from "@edgeever/shared/ai-generation";
import type { MobileEditorLocale } from "@edgeever/shared/mobile-editor";
import type {
  NoteImageCardWidth,
  NoteImageFontSize,
  NoteImageFontStyle,
  NoteImageTheme,
} from "@edgeever/shared/note-image-card";
import type { DOMImperativeFactory, DOMProps } from "expo/dom";
import type { Ref } from "react";

export type EditorDoc = TiptapDoc;

export type DOMValue = Parameters<DOMImperativeFactory[string]>[0];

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

export type LocalTiptapEditorProps = {
  tableRowHeight?: TableRowHeight;
  baseUrl: string;
  content: EditorDoc;
  dom?: DOMProps;
  onLoadResource: (source: string) => Promise<string | null>;
  onLoadVideoThumbnail?: (targetJson: string) => Promise<string | null>;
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
  onRecordAudio?: () => Promise<void>;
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

export type MermaidRendererProps = {
  diagramsJson: string;
  dom?: DOMProps;
  mode: "mermaid-renderer";
  onRendered: (resultsJson: string) => Promise<void>;
  theme: "light" | "dark";
};

export const CHANGE_IDLE_MS = 500;
export const TRANSIENT_IMAGE_UPLOAD_META = "edgeeverImageUploadPlaceholder";
export const AI_PROMPT_OPTION_PREFIX = "prompt:";
export const IMAGE_EXPORT_CHUNK_BYTES = 192 * 1024;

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

export const fallbackPromptParameterKind = (action: AiAction): AiPromptParameterKind =>
  action === "translate" ? "target-language" : action === "change-tone" ? "tone" : "none";

export const fallbackPromptResultMode = (action: AiAction): AiPromptResultMode =>
  canReplaceAiSource(action) ? "both" : "append";

export type MobileAiSelection = {
  from: number;
  to: number;
  wholeNote: boolean;
  isInline: boolean;
  markdown: string;
  documentFingerprint: string;
};

export type MobileAiPanelState = {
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

export type MobileAiBridgePayload = {
  requestId: string;
  event: AiStreamEvent;
};

export type MobileAiPickerKind = "action" | "language" | "tone";

export type MobileAiPickerOption = {
  active: boolean;
  label: string;
  value: string;
};

export type EditorResourceTarget = {
  filename: string;
  href: string;
  kind: "attachment" | "image";
  mimeType?: string;
  resourceId: string;
};
