import { autoUpdate } from "@floating-ui/react-dom";
import { AI_ASSISTANT_LAUNCHER_POSITION } from "@/lib/ai-assistant-launcher";
import { editorClipboardTextSerializer } from "@/lib/editor-clipboard";
import { normalizeWheelDelta } from "@/lib/editor-outline";
import { useRef, useState, useEffect, useLayoutEffect, useCallback, useMemo, lazy, Suspense, type CSSProperties, type FocusEvent as ReactFocusEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import Placeholder from "@tiptap/extension-placeholder";
import { useTranslation } from "react-i18next";
import * as m from "motion/react-m";
import "katex/dist/katex.min.css";
import {
  ChevronLeft,
  History,
  RotateCcw,
  Trash2,
  ReplaceAll,
  Paperclip,
  Pencil,
  Sparkles,
  Type,
  Check,
  CircleAlert,
  LoaderCircle,
  FileDown,
  FileCode2,
  Printer,
  Image as ImageIcon,
  Share2,
  Globe,
  Copy,
  AppWindow,
  CopyPlus,
  ClipboardType,
  Lock,
  LockOpen,
  Plug,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EditorTableContextMenu } from "@/components/EditorTableContextMenu";
import { ClipboardCopyNotice } from "@/components/ClipboardCopyNotice";
import { MemoEditorHeaderActions } from "@/components/MemoEditorHeaderActions";
import { MemoEditorMetadataRow } from "@/components/MemoEditorMetadataRow";
import { MemoEditorFocusModeButton, MemoEditorFocusWidthMenu, MemoEditorTopRowLeading } from "@/components/MemoEditorTopRowLeading";
import { MemoEditorToolbarDivider } from "@/components/MemoEditorToolbarChrome";
import {
  MEMO_EDITOR_METADATA_ROW_CLASS_NAME,
  MEMO_EDITOR_READING_GUTTER_CLASS_NAME,
  MEMO_EDITOR_READING_GUTTER_PROPERTIES_CLASS_NAME,
  MEMO_EDITOR_TOP_ROW_CLASS_NAME,
  nextTitleStatusClearance,
} from "@/components/MemoEditorChromeDensity";
import { MemoTitleInput } from "@/components/MemoTitleInput";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EditorToolbar } from "./EditorToolbar";
import { EditorOutline, EditorOutlineDrawer } from "./EditorOutline";
import {
  buildTaskScheduleTransaction,
  findTaskItemAtPos,
  readTaskScheduleFromDoc,
} from "./editor/todo-schedule-editor";
import { createInlineFieldExtension, type TodoScheduleEditTarget } from "./editor/InlineField";
import { TextSelection } from "@tiptap/pm/state";
import { SelectionAiActions } from "./editor/SelectionAiActions";
import { EditorMagazineHeader } from "./editor/EditorMagazineHeader";
import { useAiBubbleMenu } from "./editor/useAiBubbleMenu";
import {
  createEditorInstanceMemoIdentity,
  isEditorInstanceHydratedForMemo,
  reconcileEditorInstanceMemoIdentity,
  remapEditorInstanceMemoIdentity,
  resolveEditorInsertionMemoId,
} from "./editor/editor-instance-identity";
import {
  analyzeMarkdownModeContent,
  resolveMarkdownModeContent,
} from "./editor/editor-mode-content";
import { useEditorMarkdownMode } from "./editor/useEditorMarkdownMode";
import { ActiveHeadingIndicator } from "./editor/active-heading-indicator";
import {
  ImageUploadPlaceholderExtension,
  addImageUploadPlaceholder,
  createResourceUploadPlaceholder,
  getImageUploadPlaceholderPosition,
  removeImageUploadPlaceholder,
  updateImageUploadPlaceholder,
} from "./editor/image-upload-placeholder";
import { registerImageUploadPreview, pruneImageUploadPreviews } from "./editor/image-upload-preview";
import {
  clampResourceInsertionTarget,
  clearNodeSelectionAtDocumentEnd,
  getResourceInsertionTarget,
  mapResourceInsertionTarget,
  shouldSelectInsertedResources,
} from "@/lib/resource-insertion-target";
import { insertUploadedResources } from "@/lib/resource-insertion";
import {
  createSlashCommandExtension,
  type SlashCommandActions,
  type SlashCommandLabels,
} from "./editor/SlashCommandMenu";
import {
  formatNoteHeadingLinkText,
  type LoadTargetMemoHeadings,
} from "./editor/note-link-headings";
import {
  createNoteLinkSuggestionExtension,
  type NoteLinkSuggestionLabels,
} from "./editor/NoteLinkSuggestion";
import {
  resolveInvalidReasonLabel,
  type NoteReferenceCardLabels,
} from "./editor/NoteReferenceCardExtension";
import {
  useNoteReferenceCardExtension,
  useNoteReferenceCardSync,
} from "./editor/useNoteReferenceCards";
import {
  classifyNoteLinkLookupError,
  type NoteLinkInvalidReason,
  type NoteLinkResolution,
} from "@/lib/note-link-validation";
import { useMarkdownTheme } from "./ThemeProvider";
const EditorPhonePreview = lazy(() => import("./EditorPhonePreview").then((module) => ({ default: module.EditorPhonePreview })));

const ShareNoteImageDialog = lazy(() => import("./dialogs/ShareNoteImageDialog").then((module) => ({ default: module.ShareNoteImageDialog })));

const RevisionHistoryDialog = lazy(() => import("./dialogs/RevisionHistoryDialog").then((module) => ({ default: module.RevisionHistoryDialog })));

const ShareMemoDialog = lazy(() => import("./dialogs/ShareMemoDialog").then((module) => ({ default: module.ShareMemoDialog })));
const ConnectorPushDialog = lazy(() => import("./ConnectorPushDialog").then((module) => ({ default: module.ConnectorPushDialog })));
const TodoSchedulePopover = lazy(() => import("./editor/TodoSchedulePopover").then((module) => ({ default: module.TodoSchedulePopover })));
import { ConnectorProviderIcon, formatConnectorProviderShortName } from "./settings/ConnectorProviderIcon";

const MarkdownSourceEditor = lazy(() =>
  import("./editor/MarkdownSourceEditor").then((module) => ({
    default: module.MarkdownSourceEditor,
  })),
);
import { sanitizeAndScopeCss } from "@/lib/css-sandbox";
const ExternalLinkDialog = lazy(() => import("./dialogs/ExternalLinkDialog").then((module) => ({ default: module.ExternalLinkDialog })));
const MathFormulaDialog = lazy(() => import("./dialogs/MathFormulaDialog").then((module) => ({ default: module.MathFormulaDialog })));
import { SpeechProviderReachabilityError } from "@/lib/speech-transcription-error";
import {
  applyMathFormula,
  deleteMathFormula,
  resolveMathFormulaTarget,
  selectedTextAsLatex,
  type MathFormulaDraft,
} from "./editor/math-formula";
import { memoShareQueryKey } from "@/lib/memo-share-query";
import { AiSidebar, readAiSidebarOpen, readAiSidebarWidth, writeAiSidebarOpen } from "./ai-sidebar/AiSidebar";
import { AiSidebarErrorBoundary } from "./ai-sidebar/AiSidebarErrorBoundary";
import { api, MAX_SINGLE_REQUEST_UPLOAD_BYTES, type ResourceUploadProgressOptions } from "@/lib/api";
import { formatTransferBytes, isDesktopResourceRuntime, stageDesktopResource, toDesktopResourceDownloadUrl, toDesktopResourceUrl } from "@/lib/desktop-resources";
import { contentReferencesStagedResourceUrl, findMatchingMemoResource, repairMemoStagedResourceUrls, repairTiptapStagedResourceUrls } from "@/lib/staged-resource-repair";
import { noteCoverTagCssVariables } from "@/lib/note-cover-tags";
import { cn, parseTagsText } from "@/lib/utils";
import {
  EDITOR_ARTICLE_ROW_GAP_PX,
  EDITOR_COMPACT_READING_GUTTER,
  EDITOR_PANE_TIGHT_PX,
  resolveDesktopFocusWidthLayout,
  shouldCompactEditorReadingGutter,
} from "@/lib/editor-reading-gutter";
import { EDITOR_CONTENT_MAX_WIDTH, EDITOR_OUTLINE_WIDTH } from "@/lib/workspace-ui";
import {
  resolveResourceUploadMimeType,
  countMemoCharacters,
  createEdgeEverDocumentExtensions,
  getFrontMatterSource,
  getMappedNoteProperties,
  parseNoteProperties,
  splitMarkdownFrontMatter,
  updateNoteProperty,
  docToMarkdown,
  MEMO_CONTENT_STYLE,
  noteProseCssVariables,
  noteProseStyleCssVariables,
  markdownToDoc,
  normalizeImageGalleries,
  PLUGIN_EMBED_NODE_TYPE,
  pluginEmbedToMarkdown,
  wrapDetailsContentHtml,
  isPdfAttachment,
  resolveMemoContentDoc,
  type Notebook,
  type ResolvedNoteProse,
  type MemoDetail,
  type MemoSummary,
  type MemoEditSession,
  type TiptapDoc,
  createMemoLinkHref,
  extractDocHeadingAnchors,
  getAiDocumentFingerprint,
  isAiSelectionSnapshotCurrent,
  parseMemoLinkHref,
  parseMemoLinkTarget,
  getMemoDisplayTitle,
} from "@edgeever/shared";
import { NEW_IMAGE_WIDTH_PERCENT } from "@edgeever/shared/image-display";
import { EdgeEverLink } from "@edgeever/shared/editor-link";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { codeBlockLowlight, EdgeEverCodeBlock } from "@/lib/code-block";
import { activeExternalImageHost, uploadImageWithPicGo } from "@/lib/picgo";
import { compressImageForUpload } from "@/lib/image-compression";
import { LOCAL_DATABASE_INTERRUPTED_EVENT, localDb, selectNewestLocalDraft, type MemoUpdateSyncPayload } from "@/lib/local-db";
import { persistEmergencyDraft, readEmergencyDraft, removeEmergencyDraft } from "@/lib/emergency-draft";
import { getMemoUpdateQueueId, isMemoUpdateAlreadyApplied, queueMemoUpdate } from "@/lib/sync-queue";
import {
  getMemoSaveConflictInfoFromQueueItem,
} from "@/lib/memo-save-conflict";
import { copyResourceToClipboard, copyTextToClipboard } from "@/lib/clipboard";
import { useNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import { updateMemoReadingStyle, useMemoReadingStyle } from "@/lib/memo-reading-style";
import { createClientUuid } from "@/lib/client-id";
import { isLocalMemoId, remapLocalDraftMemoId } from "@/lib/local-mirror";
import { shouldAcceptRemoteMemoDetail } from "@/lib/memo-detail-freshness";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  EDITOR_LOCAL_SAVE_DELAY_MS,
  formatShortcutBinding,
  getEditableMemoTitle,
  isPrimaryModifierPressed,
  getNotebookMoveOptions,
  readDesktopReadingProtectionPreference,
  readEditorOutlineCollapsedPreference,
  readEditorPhonePreviewPreference,
  writeDesktopReadingProtectionPreference,
  writeEditorOutlineCollapsedPreference,
  writeEditorPhonePreviewPreference,
  type DesktopFocusWidth,
  type MemoDocumentActionRequest,
  type ShortcutSettings,
} from "@/lib/app-helpers";
import { ThemeBlock } from "./ThemeBlock";
import { PhonePreviewGlyph } from "./PhonePreviewGlyph";
import { DeferredToolLoading } from "./DeferredToolLoading";
import {
  applyHeadingLevelShortcut,
  applyPlainTextTab,
  getAiSlashCommandStart,
  headingShortcutLevelFromEvent,
  preserveEmptyListIndentOnBackspace,
  saveAndSyncEditor,
  shouldOpenAiFromSpace,
} from "@/lib/editor-shortcuts";
import {
  AI_SPACE_SHORTCUT_CHANGED_EVENT,
  readAiSpaceShortcutPreference,
} from "@/lib/ai-space-shortcut-preference";
import {
  EDITOR_LINK_OPEN_MODE_CHANGED_EVENT,
  getStoredEditorLinkOpenMode,
  resolveEditorLinkRequireModifier,
  shouldOpenEditorLink,
  shouldOpenInternalNoteLink,
  shouldShowEditorLinkOpenHint,
  type EditorLinkOpenMode,
} from "@/lib/editor-link-click";
import {
  activateHeadingAnchorClick,
  parseHeadingAnchorHref,
  scrollEditorToHeadingAnchor,
} from "@/lib/editor-heading-anchor";
import {
  formatMarkdownLink,
  insertMarkdownSnippet,
  isAttachmentLinkHref,
} from "@/lib/editor-external-link";
import { createFileBatchQueue, processFileUploadBatch } from "@/lib/file-batch";
import { resourceToMarkdown } from "@/lib/markdown-resource-paste";
import { pasteBlockMarkdown } from "@/lib/markdown-text-paste";
import { MEMO_ID_REMAPPED_EVENT, MEMO_SYNC_ACKNOWLEDGED_EVENT } from "@/lib/sync-events";
import { useStandaloneMobileEditor } from "@/hooks/useStandaloneMobileEditor";
import { statusSettleMotion } from "@/lib/motion";
import {
  getRichTextAiSelectionContext,
  getRichTextAiSelectionReplacement,
} from "@/lib/ai-selection-replacement";
import { hashAiDraftSource, type AiDraftEditorApi, type AiDraftSelectionSnapshot } from "@/lib/ai-body-draft-store";
import {
  AI_SELECTION_MENU_CHANGED_EVENT,
  readAiSelectionMenuPreference,
} from "@/lib/ai-selection-menu-preference";
import { useEditorSpellcheckPreference } from "@/lib/editor-spellcheck-preference";
import {
  clipSelectionForSend,
  translationReplacement,
  type SelectionAiPin,
  type SelectionAiRequest,
} from "@/lib/selection-ai";
import { getAttachmentResourceId } from "@/lib/attachment-links";
import {
  getAttachmentHoverTarget,
  getAttachmentLinkFromEventTarget,
  isInsideAttachmentHoverRegion,
  resolveAttachmentMenuFilename,
} from "./editor/attachment-resource-menu";
import {
  IMAGE_MENU_HIDE_EVENT,
  IMAGE_MENU_SHOW_EVENT,
  IMAGE_PREVIEW_SHOW_EVENT,
  ResizableImage,
  type ImageMenuRequestDetail,
  type ImagePreviewRequestDetail,
} from "./editor/ResizableImage";
import { EditableImageGallery } from "./editor/ImageGallery";
import { imageSelectionKey } from "./editor/image-selection";
import { PdfAttachment } from "./editor/PdfAttachment";
import { FileAttachment } from "./editor/FileAttachment";
import { createPluginEmbedExtension } from "./editor/PluginEmbed";
import { useEditorDocumentActions } from "./editor/useEditorDocumentActions";
import { useEditorSaveStatus } from "./editor/useEditorSaveStatus";
import { getEditorSaveChrome } from "./editor/editor-save-chrome";
import { classifyEditorSaveFailure, shouldLeaveEditorAfterSaveError } from "./editor/editor-save-failure";
import { useEditorSaveConflictActions } from "./editor/useEditorSaveConflictActions";
import { useEditorNoteSearchController } from "./editor/useEditorNoteSearchController";
import { useBrowserImgBedFailure } from "./editor/useBrowserImgBedFailure";
import { EditorSaveRecoveryBanner } from "./editor/EditorSaveRecoveryBanner";
const EditorResourceDialogs = lazy(() =>
  import("./editor/EditorResourceDialogs").then((module) => ({ default: module.EditorResourceDialogs })),
);
const EditorNoteLinkPicker = lazy(() =>
  import("./editor/EditorNoteLinkPicker").then((module) => ({ default: module.EditorNoteLinkPicker })),
);
const EditorNoteSearchBar = lazy(() =>
  import("./editor/EditorNoteSearchBar").then((module) => ({ default: module.EditorNoteSearchBar })),
);
const WeChatCopyProgress = lazy(() =>
  import("@/components/WeChatCopyProgress").then((module) => ({ default: module.WeChatCopyProgress })),
);
const ImageViewer = lazy(() =>
  import("./editor/ImageViewer").then((module) => ({ default: module.ImageViewer })),
);
import {
  EmptyEditorHeader,
  IconTooltip,
  NoteLinkInteractionHint,
  ResourceActionMenu,
  type NoteLinkHintPosition,
} from "./editor/EditorPaneChrome";
import {
  getWritableEditorMemoFields,
  resolveEditorDraftState,
  shouldReplaceEditorDocument,
  type EditorMemoFields,
} from "./editor/editor-draft-state";
import {
  pendingEditorInsertMatchesMemo,
  shouldInsertPendingEditorFiles,
  usablePendingInsertFiles,
} from "./editor/editor-pending-insert";
import type { EdgeEverPluginHost, PluginEditorAdapter } from "@/lib/plugins/plugin-host";
import {
  useEditorResourceActions,
  type AttachmentMenuTarget,
  type ResourceDialogState,
  type ResourceMenuTarget,
} from "./editor/useEditorResourceActions";
import { insertTranscriptAfterAttachment, removeAttachmentAt, renameAttachmentAt } from "./editor/attachment-editor-range";
import { AttachmentTranscriptContext, type AttachmentTranscript, type AttachmentTranscriptContextValue } from "./editor/AttachmentTranscriptContext";
import { CodeCollapseMinLinesContext } from "@/lib/code-collapse-min-lines";
import {
  createLocalEditSession,
  focusMobilePlainTextElement,
  getEditorNavigableLinkFromEventTarget,
  getMobilePlainTextElementValue,
  getNoteLinkFromEventTarget,
  getNoteLinkHintPosition,
  getNoteReferenceCardActionFromEventTarget,
  getNoteReferenceCardFromEventTarget,
  getResourceFilesFromDataTransfer,
  handleResourceFileDrop,
  isCreatedMemoEditorFocused,
  isEditorReady,
  releaseEditorMedia,
  resetEditorDocument,
  shouldRetryCreatedMemoFocus,
  MOBILE_DRAFT_PERSIST_DELAY_MS,
  MOBILE_EDITOR_QUERY,
  requiresLocalEditSession,
  setMobilePlainTextElementValue,
  SUPPORTED_PASTE_IMAGE_TYPES,
  syncStatusToSaveState,
  type MobilePlainTextElement,
} from "./editor/editor-pane-helpers";

type EditorPaneProps = {
  onCreatePoster?: (memo: MemoDetail, text: string) => Promise<void>;
  memo: MemoDetail | null;
  repository: EdgeEverRepository;
  /** `instance|user` scope of this device's local data; keeps unapplied AI drafts (#652 PR B). */
  localDataScope: string;
  desktopFocusMode: boolean;
  onToggleDesktopFocusMode: () => void;
  desktopFocusWidth?: DesktopFocusWidth;
  onChangeDesktopFocusWidth?: (width: DesktopFocusWidth) => void;
  noteProse: ResolvedNoteProse;
  mobileDefaultEditMemoId: string | null;
  pendingInsertFiles?: { memoId: string; files: File[] } | null;
  onPendingInsertFilesConsumed?: () => void;
  preserveUnsavedContentFromMemoId?: string | null;
  saveBlocked?: boolean;
  isTrashView: boolean;
  notebooks: Notebook[];
  isLoading: boolean;
  contentSearchQuery?: string;
  imageCompressionEnabled: boolean;
  onBackToList: () => void;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onDeleted: (memoId: string) => Promise<void>;
  onPermanentDeleted: (memoId: string) => Promise<void>;
  onRestored: (memoId: string) => Promise<void>;
  onMobileDefaultEditConsumed: () => void;
  onSaveAsTemplate: (memo: MemoDetail, name: string) => Promise<void>;
  onDuplicateMemo?: (memo: MemoDetail) => void;
  /** Desktop only: move this note to its own window. */
  onOpenInNewWindow?: (memoId: string) => void;
  /** Receives a function that saves pending edits and reports whether nothing is left unsaved. */
  onRegisterPendingSave?: (save: (() => Promise<boolean>) | null) => void;
  searchFocusToken: number;
  replaceFocusToken: number;
  aiAssistantOpenToken: number;
  saveAndSyncToken: number;
  readingProtectionToggleToken: number;
  editorModeToggleToken: number;
  outlineToggleToken: number;
  titleFocusToken?: number;
  bodyFocusToken?: number;
  shortcutSettings: ShortcutSettings;
  onSyncRequested: () => Promise<void>;
  documentActionRequest?: MemoDocumentActionRequest | null;
  onDocumentActionConsumed?: (requestId: number) => void;
  selectionActionBar?: ReactNode;
  onOpenMemo?: (memoId: string, options?: { heading?: string | null }) => void;
  onOpenAiPrompts?: () => void;
  companionAvailable?: boolean;
  beforeCompanionApply?: () => Promise<void>;
  onCompanionNotesChanged?: () => Promise<void>;
  onOpenCompanionNote?: (id: string, notebookId: string, options?: { search?: string; heading?: string | null }) => void;
  pluginHost: EdgeEverPluginHost;
  pluginNavigationRequest?: { id: number; noteId: string; search?: string; heading?: string | null } | null;
  onOpenExecutionCenter: () => void;
  demoMode?: boolean;
  readOnly?: boolean;
  sharedOwnerLabel?: string | null;
  sharedNotebookName?: string | null;
};

type RichEditorPaneProps = EditorPaneProps & {
  onRequestMobileNativeEdit?: () => void;
};

export const EditorPane = (props: EditorPaneProps) => {
  const { t } = useTranslation();
  const readOnly = Boolean(props.readOnly) || props.isTrashView || Boolean(props.memo?.isDeleted);
  const { editingActive, requestEdit } = useStandaloneMobileEditor({
    memoId: props.memo?.id ?? null,
    mobileDefaultEditMemoId: props.mobileDefaultEditMemoId,
    onBackToList: props.onBackToList,
    onDefaultEditConsumed: props.onMobileDefaultEditConsumed,
    readOnly,
  });

  if (editingActive) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center bg-transparent text-sm font-medium text-slate-400">
        {t("editor.openEditor")}
      </div>
    );
  }

  return (
    <RichEditorPane
      {...props}
      mobileDefaultEditMemoId={props.mobileDefaultEditMemoId}
      onRequestMobileNativeEdit={requestEdit}
    />
  );
};
const RichEditorPane = ({
  memo,
  repository,
  localDataScope,
  desktopFocusMode,
  onToggleDesktopFocusMode,
  desktopFocusWidth = "standard",
  onChangeDesktopFocusWidth,
  noteProse,
  mobileDefaultEditMemoId,
  pendingInsertFiles = null,
  onPendingInsertFilesConsumed,
  preserveUnsavedContentFromMemoId: _preserveUnsavedContentFromMemoId,
  saveBlocked: _saveBlocked = false,
  isTrashView,
  readOnly: readOnlyProp = false,
  sharedOwnerLabel = null,
  sharedNotebookName = null,
  notebooks,
  isLoading,
  contentSearchQuery = "",
  imageCompressionEnabled,
  onBackToList,
  onSaved,
  onDeleted,
  onPermanentDeleted,
  onRestored,
  onMobileDefaultEditConsumed,
  onSaveAsTemplate,
  onDuplicateMemo,
  onOpenInNewWindow,
  onRegisterPendingSave,
  onCreatePoster,
  searchFocusToken,
  replaceFocusToken,
  aiAssistantOpenToken,
  saveAndSyncToken,
  readingProtectionToggleToken,
  editorModeToggleToken,
  outlineToggleToken,
  titleFocusToken = 0,
  bodyFocusToken = 0,
  shortcutSettings,
  onSyncRequested,
  documentActionRequest,
  onDocumentActionConsumed,
  selectionActionBar,
  onOpenMemo,
  companionAvailable = false,
  beforeCompanionApply,
  onCompanionNotesChanged,
  onOpenCompanionNote,
  pluginHost,
  pluginNavigationRequest,
  onOpenExecutionCenter,
  demoMode = false,
  onRequestMobileNativeEdit,
}: RichEditorPaneProps) => {
  const { t, i18n } = useTranslation();
  const { markdownTheme } = useMarkdownTheme();
  const queryClient = useQueryClient();
  const resourceInsertionLimit = useMemo(createFileBatchQueue, []);
  const isSelectionMode = Boolean(selectionActionBar);
  // Keep field ownership and values in one React state update. memoRef changes
  // synchronously during hydration, before a new title/tags render can commit.
  const [memoFields, setMemoFields] = useState<EditorMemoFields>({ memoId: null, title: "", tagsText: "" });
  const memoFieldsRef = useRef(memoFields);
  memoFieldsRef.current = memoFields;
  const { memoId: fieldsMemoId, title, tagsText } = memoFields;
  const {
    dirtyVersion,
    hasUnsavedChanges,
    hasUnsavedChangesRef,
    markDirtyStatus,
    saveConflictInfo,
    saveState,
    setHasUnsavedChanges,
    setSaveConflictInfo,
    setSaveState,
  } = useEditorSaveStatus();
  const [storageSaveError, setStorageSaveError] = useState(false);
  const [saveErrorReasonKey, setSaveErrorReasonKey] = useState<string | null>(null);
  const [richTableEditBlocked, setRichTableEditBlocked] = useState(false);
  const revertingUnsafeMarkdownRef = useRef(false);
  const [hydratedEditorMemoId, setHydratedEditorMemoId] = useState<string | null>(null);

  useEffect(() => {
    setStorageSaveError(false);
  }, [memo?.id]);
  const [editorStateVersion, setEditorStateVersion] = useState(0);
  const [editorContentVersion, setEditorContentVersion] = useState(0);
  const { chooseFailure: chooseImgBedFailure, failureDialog: imgBedFailureDialog } = useBrowserImgBedFailure(`${localDataScope}:${memo?.id ?? ""}`);
  const [imageUploadState, setImageUploadState] = useState<"idle" | "compressing" | "uploading" | "error">("idle");
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [uploadConfirmedLabel, setUploadConfirmedLabel] = useState<string | null>(null);
  const uploadConfirmedTimerRef = useRef<number | null>(null);
  const [imagePreview, setImagePreview] = useState<ImagePreviewRequestDetail | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [aiAssistantOpen, setAiAssistantOpenState] = useState(readAiSidebarOpen);
  const setAiSidebarOpen = useCallback((open: boolean) => {
    setAiAssistantOpenState(open);
    writeAiSidebarOpen(open);
  }, []);
  const aiBubbleMenu = useAiBubbleMenu();
  const spellcheckEnabled = useEditorSpellcheckPreference();
  const [selectionPin, setSelectionPin] = useState<SelectionAiPin | null>(null);
  const [selectionRequest, setSelectionRequest] = useState<SelectionAiRequest | null>(null);
  const selectionPinRef = useRef<SelectionAiPin | null>(null);
  selectionPinRef.current = selectionPin;
  const markdownMenuAnchorRef = useRef<HTMLDivElement | null>(null);
  const [markdownAiMenu, setMarkdownAiMenu] = useState<{ top: number; left: number; below: boolean } | null>(null);
  const [mobileNotebookSheetOpen, setMobileNotebookSheetOpen] = useState(false);
  const [notebookUpdatePending, setNotebookUpdatePending] = useState(false);
  const handledPluginNavigationRequestRef = useRef(0);
  const openNoteSearchFromSelectionRef = useRef<(text: string, showReplace?: boolean) => void>(() => undefined);
  const closeNoteReplaceRef = useRef<() => void>(() => undefined);
  const [noteLinkPickerOpen, setNoteLinkPickerOpen] = useState(false);
  const [noteLinkQuery, setNoteLinkQuery] = useState("");
  const [noteLinkValidatingMemoId, setNoteLinkValidatingMemoId] = useState<string | null>(null);
  const [noteLinkPickerError, setNoteLinkPickerError] = useState<string | null>(null);
  const [noteLinkNotice, setNoteLinkNotice] = useState<string | null>(null);
  const noteLinkNoticeTimerRef = useRef<number | null>(null);
  const showNoteLinkNotice = useCallback((message: string) => {
    setNoteLinkNotice(message);
    if (noteLinkNoticeTimerRef.current !== null) {
      window.clearTimeout(noteLinkNoticeTimerRef.current);
    }
    noteLinkNoticeTimerRef.current = window.setTimeout(() => {
      noteLinkNoticeTimerRef.current = null;
      setNoteLinkNotice(null);
    }, 4000);
  }, []);
  useEffect(() => () => {
    if (noteLinkNoticeTimerRef.current !== null) {
      window.clearTimeout(noteLinkNoticeTimerRef.current);
    }
  }, []);
  const getNoteLinkInsertBlockedMessage = useCallback((resolution: Exclude<NoteLinkResolution, { status: "valid" }>) => {
    if (resolution.status === "offline") return t("noteLinkPicker.insertFailedOffline");
    if (resolution.reason === "deleted") return t("noteLinkPicker.insertFailedDeleted");
    if (resolution.reason === "forbidden") return t("noteLinkPicker.insertFailedForbidden");
    return t("noteLinkPicker.insertFailedUnavailable");
  }, [t]);
  const [noteLinkHintPosition, setNoteLinkHintPosition] = useState<NoteLinkHintPosition | null>(null);
  const noteLinkHintVisibleRef = useRef(false);
  noteLinkHintVisibleRef.current = noteLinkHintPosition !== null;
  const clearNoteLinkHint = useCallback(() => {
    if (noteLinkHintVisibleRef.current) {
      setNoteLinkHintPosition(null);
    }
  }, []);
  const [externalLinkDialogOpen, setExternalLinkDialogOpen] = useState(false);
  const [externalLinkDraft, setExternalLinkDraft] = useState<{ href: string; text: string; showTextField: boolean; canRemove: boolean }>({
    href: "",
    text: "",
    showTextField: true,
    canRemove: false,
  });
  const [mathFormulaOpen, setMathFormulaOpen] = useState(false);
  const [attachmentTranscript, setAttachmentTranscript] = useState<AttachmentTranscript | null>(null);
  const attachmentTranscriptAbortRef = useRef<AbortController | null>(null);
  const [mathFormulaDraft, setMathFormulaDraft] = useState<MathFormulaDraft | null>(null);
  const {
    menuTarget: resourceMenuTarget,
    dialog: resourceDialog,
    filename: resourceFilename,
    pending: resourceActionPending,
    error: resourceActionError,
    clearError: clearResourceActionError,
    closeDialog: closeResourceDialog,
    completeAction: completeResourceAction,
    failAction: failResourceAction,
    hideMenu: hideResourceMenu,
    openDialog: openResourceActionDialog,
    reset: resetResourceActions,
    setFilename: setResourceFilename,
    showMenu: showResourceMenu,
    startAction: startResourceAction,
  } = useEditorResourceActions();
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia(MOBILE_EDITOR_QUERY).matches
  );
  const [isDesktopColumn, setIsDesktopColumn] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia("(min-width: 1024px)").matches
  );
  const [isMobileEditing, setIsMobileEditing] = useState(false);
  const [desktopReadingProtection, setDesktopReadingProtection] = useState(readDesktopReadingProtectionPreference);
  const [mobilePlainText, setMobilePlainText] = useState("");
  const [mobileToolbarOpen, setMobileToolbarOpen] = useState(false);
  const [editorOutlineCollapsed, setEditorOutlineCollapsed] = useState(() =>
    readEditorOutlineCollapsedPreference({ defaultCollapsed: !demoMode })
  );
  const editorColumnRef = useRef<HTMLDivElement>(null);
  // Projected editor-column width. While the sidebar is opening, its width is
  // still animating, so reserve it immediately or the outline and the 6rem
  // gutters keep crushing the article for the whole slide.
  const [editorColumnWidth, setEditorColumnWidth] = useState(0);
  useLayoutEffect(() => {
    const node = editorColumnRef.current;
    if (!node) return;
    const update = () => {
      const column = node.getBoundingClientRect().width;
      const parent = node.parentElement?.getBoundingClientRect().width ?? column;
      const projected = aiAssistantOpen ? Math.max(0, parent - readAiSidebarWidth()) : column;
      setEditorColumnWidth((current) => (Math.abs(current - projected) < 0.5 ? current : projected));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [aiAssistantOpen, isLoading, memo?.id]);
  const [phonePreviewOpen, setPhonePreviewOpen] = useState(readEditorPhonePreviewPreference);
  const [memoIdCopyNotice, setMemoIdCopyNotice] = useState<{ status: "copied" | "error"; id: string } | null>(null);
  const [resourceCopyNotice, setResourceCopyNotice] = useState<"copied" | "error" | null>(null);
  const resourceCopyNoticeTimerRef = useRef<number | null>(null);
  const handledSaveAndSyncTokenRef = useRef(saveAndSyncToken);
  const handledReadingProtectionToggleTokenRef = useRef(readingProtectionToggleToken);
  const handledEditorModeToggleTokenRef = useRef(editorModeToggleToken);
  const handledOutlineToggleTokenRef = useRef(outlineToggleToken);
  const handledTitleFocusTokenRef = useRef(titleFocusToken);
  const handledBodyFocusTokenRef = useRef(bodyFocusToken);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const handledAiAssistantOpenTokenRef = useRef(aiAssistantOpenToken);
  const noteLinkModifier = useMemo(
    () => typeof navigator !== "undefined" && /mac|iphone|ipad|ipod/i.test(navigator.platform) ? "⌘" : "Ctrl",
    []
  );
  const [editorLinkOpenMode, setEditorLinkOpenMode] = useState<EditorLinkOpenMode>(() =>
    getStoredEditorLinkOpenMode()
  );

  useEffect(() => {
    const syncMode = () => setEditorLinkOpenMode(getStoredEditorLinkOpenMode());
    const onPreferenceChanged = (event: Event) => {
      const detail = (event as CustomEvent<EditorLinkOpenMode>).detail;
      if (detail === "click" || detail === "modifier") {
        setEditorLinkOpenMode(detail);
        return;
      }
      syncMode();
    };
    window.addEventListener(EDITOR_LINK_OPEN_MODE_CHANGED_EVENT, onPreferenceChanged);
    window.addEventListener("storage", syncMode);
    return () => {
      window.removeEventListener(EDITOR_LINK_OPEN_MODE_CHANGED_EVENT, onPreferenceChanged);
      window.removeEventListener("storage", syncMode);
    };
  }, []);
  const noteLinkResultsQuery = useQuery({
    queryKey: ["memo-link-search", noteLinkQuery],
    queryFn: () => repository.listMemos({ q: noteLinkQuery, limit: 20, includeTotal: false }),
    enabled: noteLinkPickerOpen,
  });
  const [editorScrollContainer, setEditorScrollContainer] = useState<HTMLDivElement | null>(null);
  const [collapsedOutlineAnchor, setCollapsedOutlineAnchor] = useState<HTMLDivElement | null>(null);
  const [outlineContent, setOutlineContent] = useState<HTMLElement | null>(null);
  const [aiLauncher, setAiLauncher] = useState<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!outlineContent || !aiLauncher) return;
    const container = aiLauncher.offsetParent;
    if (!(container instanceof HTMLElement)) return;
    // Follow the visible content edge, excluding the outline's scrollbar and
    // inner padding, without polling every animation frame during scroll/idle.
    let lastRight: string | null = null;
    const syncRight = () => {
      const contentRight = outlineContent.getBoundingClientRect().right
        - Number.parseFloat(getComputedStyle(outlineContent).paddingRight || "0");
      const nextRight = `${Math.round((container.getBoundingClientRect().right - contentRight) * 100) / 100}px`;
      if (nextRight !== lastRight) {
        lastRight = nextRight;
        aiLauncher.style.right = nextRight;
      }
    };
    const stopAutoUpdate = autoUpdate(outlineContent, aiLauncher, syncRight, {
      ancestorScroll: false,
      ancestorResize: true,
      elementResize: true,
      layoutShift: false,
    });
    const containerObserver = new ResizeObserver(syncRight);
    containerObserver.observe(container);
    const scrollElement = editorScrollContainer;
    scrollElement?.addEventListener("transitionend", syncRight);
    return () => {
      stopAutoUpdate();
      containerObserver.disconnect();
      scrollElement?.removeEventListener("transitionend", syncRight);
    };
  }, [outlineContent, aiLauncher, editorScrollContainer]);
  useLayoutEffect(() => {
    if (!outlineContent) aiLauncher?.style.removeProperty("right");
  }, [outlineContent, aiLauncher]);
  const [editorScrollbarGutter, setEditorScrollbarGutter] = useState(0);
  const [headerTitleSlot, setHeaderTitleSlot] = useState<HTMLDivElement | null>(null);
  const [headerStatusCluster, setHeaderStatusCluster] = useState<HTMLDivElement | null>(null);
  const [titleStatusClearancePx, setTitleStatusClearancePx] = useState(0);
  useLayoutEffect(() => {
    const element = editorScrollContainer;
    if (!element) return;
    const measure = () => {
      const reserved = element.offsetWidth - element.clientWidth;
      setEditorScrollbarGutter(reserved > 1 ? reserved / 2 : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [editorScrollContainer]);
  const setEditorScrollContainerRef = useCallback((element: HTMLDivElement | null) => {
    editorScrollContainerRef.current = element;
    setEditorScrollContainer(element);
  }, []);
  const notebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const notebookName = sharedNotebookName ?? notebookOptions.find((notebook) => notebook.id === memo?.notebookId)?.name;
  const isTrashReadOnly = isTrashView || Boolean(memo?.isDeleted);
  const readOnly = Boolean(readOnlyProp) || isTrashReadOnly;
  const shareMemoId = memo && !readOnly && !isLocalMemoId(memo.id) ? memo.id : null;
  const shareStatusQuery = useQuery({
    queryKey: memoShareQueryKey(shareMemoId ?? ""),
    queryFn: () => {
      if (!shareMemoId) throw new Error("Memo share query requires a memo id");
      return api.getMemoShare(shareMemoId);
    },
    enabled: Boolean(shareMemoId),
    retry: false,
    staleTime: 30_000,
  });
  const isMemoShared = Boolean(shareStatusQuery.data?.share);
  const mobileDefaultEditRequested = Boolean(memo?.id && memo.id === mobileDefaultEditMemoId && !readOnly);
  const mobileEditingActive = isMobileEditing || mobileDefaultEditRequested;

  const effectiveReadOnly = readOnly
    || (isMobileViewport && !mobileEditingActive)
    || (!isMobileViewport && desktopReadingProtection);
  const useMobilePlainTextEditor = isMobileViewport && mobileEditingActive && !readOnly;

  const toggleDesktopReadingProtection = useCallback(() => {
    setDesktopReadingProtection((protectedMode) => {
      const nextProtectedMode = !protectedMode;
      writeDesktopReadingProtectionPreference(nextProtectedMode);
      return nextProtectedMode;
    });
  }, []);

  const handleEditorOutlineCollapsedChange = useCallback((collapsed: boolean) => {
    setEditorOutlineCollapsed(collapsed);
    writeEditorOutlineCollapsedPreference(collapsed);
  }, []);

  const handlePhonePreviewChange = useCallback((open: boolean) => {
    setPhonePreviewOpen(open);
    writeEditorPhonePreviewPreference(open);
  }, []);

  const toggleEditorOutline = useCallback(() => {
    setEditorOutlineCollapsed((collapsed) => {
      const nextCollapsed = !collapsed;
      writeEditorOutlineCollapsedPreference(nextCollapsed);
      return nextCollapsed;
    });
  }, []);

  useEffect(() => {
    if (!isMobileViewport && mobileDefaultEditRequested && desktopReadingProtection) {
      setDesktopReadingProtection(false);
      writeDesktopReadingProtectionPreference(false);
    }
  }, [desktopReadingProtection, isMobileViewport, mobileDefaultEditRequested]);

  useEffect(() => {
    if (!desktopReadingProtection) return;
    setAiSidebarOpen(false);
    closeNoteReplaceRef.current();
    setExternalLinkDialogOpen(false);
    setMathFormulaOpen(false);
    setNoteLinkPickerOpen(false);
    setNoteLinkPickerError(null);
    setNoteLinkValidatingMemoId(null);
  }, [desktopReadingProtection, setAiSidebarOpen]);

  const memoRef = useRef<MemoDetail | null>(memo);
  const noteProseStyle = useNoteProseStylePreference();
  const { showMagazineCover, showChapterNavigation } = useMemoReadingStyle(localDataScope, memo?.id);
  const [readingStyleSaveError, setReadingStyleSaveError] = useState<string | null>(null);
  const editSessionRef = useRef<MemoEditSession | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const headingShortcutSurfaceRef = useRef({ markdown: false, plainText: false });
  const editorCanvasInteractionVersionRef = useRef(0);
  const persistResourceInsertionDraftRef = useRef<() => Promise<unknown>>(() => Promise.resolve());
  const openAiAssistantRef = useRef<() => void>(() => undefined);
  const aiSpaceShortcutEnabledRef = useRef(readAiSpaceShortcutPreference());
  const editorScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const mobileTextAreaRef = useRef<MobilePlainTextElement | null>(null);
  const mobileDraftTimerRef = useRef<number | null>(null);
  const mobileSaveTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const openExternalLinkDialogRef = useRef<() => void>(() => undefined);
  const openMathFormulaRef = useRef<(kind?: "inline" | "block", range?: { from: number; to: number }) => void>(() => undefined);
  const mathFormulaDraftRef = useRef<MathFormulaDraft | null>(null);
  const mathClickRef = useRef<(node: { attrs: Record<string, unknown> }, pos: number, kind: "inline" | "block") => void>(() => undefined);
  const mathematicsExtensionsRef = useRef(createEdgeEverMathematics({
    onInlineClick: (node, pos) => mathClickRef.current(node, pos, "inline"),
    onBlockClick: (node, pos) => mathClickRef.current(node, pos, "block"),
  }));
  const slashCommandLabelsRef = useRef<SlashCommandLabels>({
    menu: "",
    empty: "",
    close: "",
    groups: { suggested: "", basic: "", insert: "" },
    items: {
      ai: "",
      paragraph: "",
      "heading-1": "",
      "heading-2": "",
      "heading-3": "",
      "heading-4": "",
      "heading-5": "",
      "heading-6": "",
      "bullet-list": "",
      "ordered-list": "",
      "task-list": "",
      blockquote: "",
      "code-block": "",
      divider: "",
      fold: "",
      table: "",
      "inline-math": "",
      "block-math": "",
      "current-date": "",
      "current-time": "",
      "current-date-time": "",
      attachment: "",
      "note-link": "",
      "external-link": "",
    },
  });
  slashCommandLabelsRef.current = {
    menu: t("slashMenu.menu"),
    empty: t("slashMenu.empty"),
    close: t("slashMenu.close"),
    groups: {
      suggested: t("slashMenu.groups.suggested"),
      basic: t("slashMenu.groups.basic"),
      insert: t("slashMenu.groups.insert"),
    },
    items: {
      ai: t("slashMenu.items.ai"),
      paragraph: t("editorToolbar.paragraph"),
      "heading-1": t("editorToolbar.heading1"),
      "heading-2": t("editorToolbar.heading2"),
      "heading-3": t("editorToolbar.heading3"),
      "heading-4": t("editorToolbar.heading4"),
      "heading-5": t("editorToolbar.heading5"),
      "heading-6": t("editorToolbar.heading6"),
      "bullet-list": t("editorToolbar.bulletList"),
      "ordered-list": t("editorToolbar.orderedList"),
      "task-list": t("editorToolbar.taskList"),
      blockquote: t("editorToolbar.quote"),
      "code-block": t("editorToolbar.codeBlock"),
      divider: t("editorToolbar.horizontalRule"),
      fold: t("editorToolbar.fold"),
      table: t("editorToolbar.table"),
      "inline-math": t("editorToolbar.math"),
      "block-math": t("editorToolbar.blockMath"),
      "current-date": t("slashMenu.items.currentDate"),
      "current-time": t("slashMenu.items.currentTime"),
      "current-date-time": t("slashMenu.items.currentDateTime"),
      attachment: t("editorToolbar.attachment"),
      "note-link": t("editorToolbar.noteLink"),
      "external-link": t("editorToolbar.externalLink"),
    },
  };
  const slashCommandActionsRef = useRef<SlashCommandActions | null>(null);
  if (!slashCommandActionsRef.current) {
    slashCommandActionsRef.current = {
      openAi: () => openAiAssistantRef.current(),
      openAttachmentPicker: () => fileInputRef.current?.click(),
      openExternalLinkPicker: () => openExternalLinkDialogRef.current(),
      openNoteLinkPicker: () => {
        setNoteLinkPickerError(null);
        setNoteLinkValidatingMemoId(null);
        setNoteLinkPickerOpen(true);
      },
      openMathFormula: (kind, range) => openMathFormulaRef.current(kind, range),
    };
  }
  const slashCommandExtensionRef = useRef<ReturnType<typeof createSlashCommandExtension> | null>(null);
  if (!slashCommandExtensionRef.current) {
    slashCommandExtensionRef.current = createSlashCommandExtension({
      actions: slashCommandActionsRef.current,
      getLabels: () => slashCommandLabelsRef.current,
    });
  }
  const noteLinkSuggestionLabelsRef = useRef<NoteLinkSuggestionLabels>({
    menu: "",
    empty: "",
    close: "",
    untitled: "",
    locale: "",
  });
  noteLinkSuggestionLabelsRef.current = {
    menu: t("noteLinkPicker.title"),
    empty: t("noteLinkPicker.empty"),
    close: t("noteLinkPicker.close"),
    untitled: t("common.untitledMemo"),
    locale: i18n.resolvedLanguage ?? i18n.language,
    chooseSection: t("noteLinkPicker.chooseSection"),
    searchSectionPlaceholder: t("noteLinkPicker.searchSectionPlaceholder"),
    wholeNote: t("noteLinkPicker.wholeNote"),
    wholeNoteHint: t("noteLinkPicker.wholeNoteHint"),
    loadingHeadings: t("noteLinkPicker.loadingHeadings"),
    noHeadings: t("noteLinkPicker.noHeadings"),
    emptyHeadings: t("noteLinkPicker.emptyHeadings"),
    backToNotes: t("noteLinkPicker.backToNotes"),
  };
  const repositoryRef = useRef(repository);
  repositoryRef.current = repository;
  const validateSuggestedNoteTargetRef = useRef<(item: MemoSummary) => Promise<boolean>>(async () => true);
  const loadTargetMemoHeadingsRef = useRef<LoadTargetMemoHeadings>(async () => ({ ok: true, headings: [] }));
  const noteReferenceCardLabels = useMemo<NoteReferenceCardLabels>(() => ({
    linkedNoteFallback: t("noteLinkPicker.cardFallback"),
    loading: t("noteLinkPicker.cardLoading"),
    unavailable: t("noteLinkPicker.cardUnavailable"),
    deleted: t("noteLinkPicker.cardDeleted"),
    forbidden: t("noteLinkPicker.cardForbidden"),
    offline: t("noteLinkPicker.cardOffline"),
    retry: t("noteLinkPicker.cardRetry"),
    remove: t("noteLinkPicker.cardRemove"),
  }), [t]);
  const {
    extension: noteReferenceCardExtension,
    snapshotRef: noteReferenceCardSnapshotRef,
  } = useNoteReferenceCardExtension(noteReferenceCardLabels);
  const noteLinkSuggestionExtensionRef = useRef<ReturnType<typeof createNoteLinkSuggestionExtension> | null>(null);
  if (!noteLinkSuggestionExtensionRef.current) {
    noteLinkSuggestionExtensionRef.current = createNoteLinkSuggestionExtension({
      getCurrentMemoId: () => memoRef.current?.id ?? null,
      getLabels: () => noteLinkSuggestionLabelsRef.current,
      searchMemos: async (query) => {
        const result = await repositoryRef.current.listMemos({ q: query, limit: 20, includeTotal: false });
        return result.memos;
      },
      validateTarget: (item) => validateSuggestedNoteTargetRef.current(item),
      loadTargetHeadings: (item) => loadTargetMemoHeadingsRef.current(item),
    });
  }
  const hydratingRef = useRef(false);
  const hydratedMemoIdRef = useRef<string | null>(null);
  const editorInstanceMemoIdentityRef = useRef(
    createEditorInstanceMemoIdentity(memo?.id ?? null),
  );
  editorInstanceMemoIdentityRef.current = reconcileEditorInstanceMemoIdentity(
    editorInstanceMemoIdentityRef.current,
    memo?.id ?? null,
  );
  const editorInstanceMemoKey = editorInstanceMemoIdentityRef.current.instanceKey;
  useEffect(() => {
    setImageUploadState("idle");
    setUploadProgressText(null);
    setUploadConfirmedLabel(null);
  }, [editorInstanceMemoKey]);
  const editorIsHydratedForCurrentMemo = isEditorInstanceHydratedForMemo(
    editorInstanceMemoIdentityRef.current,
    hydratedEditorMemoId,
    memo?.id ?? null,
  );
  /** Last content source applied to the editor — used to skip redundant setContent. */
  const appliedEditorSourceKeyRef = useRef<string | null>(null);
  const editingMemoIdRef = useRef<string | null>(memo?.id ?? null);
  const imageCompressionEnabledRef = useRef(imageCompressionEnabled);
  const resourceMenuHideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleMemoIdRemapped = (event: Event) => {
      const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      const currentMemo = memoRef.current;
      if (!currentMemo || !mappings) return;

      const nextMemoId = mappings.get(currentMemo.id);
      if (!nextMemoId || nextMemoId === currentMemo.id) return;

      const previousMemoId = currentMemo.id;
      editorInstanceMemoIdentityRef.current = remapEditorInstanceMemoIdentity(
        editorInstanceMemoIdentityRef.current,
        mappings,
      );
      memoRef.current = { ...currentMemo, id: nextMemoId };
      if (memoFieldsRef.current.memoId === previousMemoId) {
        memoFieldsRef.current = { ...memoFieldsRef.current, memoId: nextMemoId };
      }
      setMemoFields((fields) => fields.memoId === previousMemoId
        ? { ...fields, memoId: nextMemoId }
        : fields);
      if (editingMemoIdRef.current === previousMemoId) editingMemoIdRef.current = nextMemoId;
      if (hydratedMemoIdRef.current === previousMemoId) {
        hydratedMemoIdRef.current = nextMemoId;
        setHydratedEditorMemoId(nextMemoId);
      }
      if (editSessionRef.current?.memoId === previousMemoId) {
        editSessionRef.current = {
          ...editSessionRef.current,
          id: `local-edit:${nextMemoId}`,
          memoId: nextMemoId,
        };
      }

      // A draft may already have been persisted during image processing.
      // Move it to the durable server id so a reload cannot orphan it under
      // the temporary id.
      void remapLocalDraftMemoId(previousMemoId, nextMemoId).catch(() => {
        // The live editor content remains authoritative; draft persistence can
        // retry on the next editor update.
      });
    };

    window.addEventListener(MEMO_ID_REMAPPED_EVENT, handleMemoIdRemapped);
    return () => window.removeEventListener(MEMO_ID_REMAPPED_EVENT, handleMemoIdRemapped);
  }, []);

  const focusMobileInputTarget = useCallback(() => {
    if (mobileTextAreaRef.current) {
      focusMobilePlainTextElement(mobileTextAreaRef.current);
    }
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_EDITOR_QUERY);
    const updateMobileViewport = () => setIsMobileViewport(mediaQuery.matches);

    updateMobileViewport();
    mediaQuery.addEventListener("change", updateMobileViewport);

    return () => mediaQuery.removeEventListener("change", updateMobileViewport);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const updateDesktopColumn = () => setIsDesktopColumn(mediaQuery.matches);
    updateDesktopColumn();
    mediaQuery.addEventListener("change", updateDesktopColumn);
    return () => mediaQuery.removeEventListener("change", updateDesktopColumn);
  }, []);

  useEffect(() => {
    setIsMobileEditing(false);
    setMobileToolbarOpen(false);
  }, [memo?.id]);

  useEffect(() => {
    if (memo?.id && memo.id === mobileDefaultEditMemoId) {
      setIsMobileEditing(true);
      let frame = 0;
      let cancelled = false;

      const focusWhenReady = (attempt = 0) => {
        frame = window.requestAnimationFrame(() => {
          if (cancelled) {
            return;
          }

          if (isMobileViewport && !readOnly) {
            if (mobileTextAreaRef.current) {
              focusMobileInputTarget();
              return;
            }
          }

          const currentEditor = editorRef.current;
          if (!isMobileViewport) {
            const hydratedForMemo = isEditorInstanceHydratedForMemo(
              editorInstanceMemoIdentityRef.current,
              hydratedMemoIdRef.current,
              memo.id,
            );
            if (isEditorReady(currentEditor) && hydratedForMemo && currentEditor.isEditable) {
              currentEditor.commands.focus("end");
            }

            if (shouldRetryCreatedMemoFocus({
              attempt,
              editorEditable: Boolean(currentEditor?.isEditable),
              editorFocused: isCreatedMemoEditorFocused(currentEditor),
              editorReady: isEditorReady(currentEditor),
              hydratedForMemo,
            })) {
              focusWhenReady(attempt + 1);
              return;
            }

            // Consuming the create request updates the parent and can
            // briefly blur the editor during that rerender. Desktop sync
            // remapping can also change the memo id before this timeout.
            window.setTimeout(() => {
              if (cancelled) {
                return;
              }

              const activeMemoId = memoRef.current?.id;
              if (
                !activeMemoId
                || !editorInstanceMemoIdentityRef.current.aliases.has(activeMemoId)
                || !editorInstanceMemoIdentityRef.current.aliases.has(memo.id)
              ) {
                return;
              }

              const activeEditor = editorRef.current;
              if (isEditorReady(activeEditor) && activeEditor.isEditable) {
                activeEditor.commands.focus("end");
              }
            }, 0);
            return;
          }

          // The editor is mounted before its memo hydration/edit session
          // finishes. Keep retrying across that async boundary so a newly
          // created note reliably receives the caret on desktop as well.
          if (attempt < 120) {
            focusWhenReady(attempt + 1);
            return;
          }
        });
      };

      focusWhenReady();

      return () => {
        cancelled = true;
        window.cancelAnimationFrame(frame);
      };
    }
  }, [focusMobileInputTarget, isMobileViewport, memo?.id, mobileDefaultEditMemoId, onMobileDefaultEditConsumed, readOnly]);

  const uploadEditorResource = useCallback(async (
    targetMemoId: string,
    uploadFile: File,
    isImage: boolean,
    uploadOptions?: ResourceUploadProgressOptions,
  ) => {
    const mimeType = resolveResourceUploadMimeType(uploadFile.name, uploadFile.type);
    if (mimeType !== uploadFile.type) uploadFile = new File([uploadFile], uploadFile.name, { type: mimeType, lastModified: uploadFile.lastModified });
    const imageHost = isImage ? activeExternalImageHost() : null;
    if (imageHost) {
      const instanceKey = editorInstanceMemoIdentityRef.current.instanceKey;
      const failure = imageHost === "imgbed" ? "settings.picgo.imgbed" : "settings.picgo";
      const external = await uploadImageWithPicGo(uploadFile, {
        title: t(`${failure}.failedTitle`), message: t(`${failure}.failedMessage`),
        retry: t("settings.picgo.retry"), fallback: t("settings.picgo.fallback"), cancel: t("settings.picgo.cancel"),
      }, { memoId: targetMemoId, chooseFailure: chooseImgBedFailure,
        isActive: () => memoRef.current?.id === targetMemoId && editorInstanceMemoIdentityRef.current.instanceKey === instanceKey,
      });
      // PicGo or its failure dialog may outlive the original note/instance.
      if (memoRef.current?.id !== targetMemoId || editorInstanceMemoIdentityRef.current.instanceKey !== instanceKey) {
        throw new Error("The active note changed during image upload");
      }
      if (external) return external;
    }
    if (isDesktopResourceRuntime() && uploadFile.size > MAX_SINGLE_REQUEST_UPLOAD_BYTES) {
      const staged = await stageDesktopResource(targetMemoId, uploadFile);
      if (staged) {
        return {
          kind: isImage ? "image" as const : "attachment" as const,
          filename: uploadFile.name,
          mimeType: uploadFile.type || null,
          byteSize: uploadFile.size,
          url: `edgeever-staged://${staged.id}`,
        };
      }
    }
    try {
      const resource = (await repository.uploadMemoResource(targetMemoId, uploadFile, uploadOptions)).resource;
      return { ...resource, url: toDesktopResourceUrl(resource.url) };
    } catch (error) {
      if (!isDesktopResourceRuntime()) throw error;
      const listed = await repository.listResources().catch(() => ({ resources: [] as Array<{ memoId?: string; url: string; filename?: string | null; kind?: string | null; mimeType?: string | null; byteSize?: number }> }));
      const existing = findMatchingMemoResource(
        listed.resources.filter((item) => item.memoId === targetMemoId),
        uploadFile.name,
        isImage ? "image" : "attachment",
      );
      if (existing) {
        return {
          kind: isImage ? "image" as const : "attachment" as const,
          filename: existing.filename || uploadFile.name,
          mimeType: existing.mimeType || uploadFile.type || null,
          byteSize: existing.byteSize ?? uploadFile.size,
          url: toDesktopResourceUrl(existing.url),
        };
      }
      const staged = await stageDesktopResource(targetMemoId, uploadFile);
      if (!staged) throw error;
      return {
        kind: isImage ? "image" as const : "attachment" as const,
        filename: uploadFile.name,
        mimeType: uploadFile.type || null,
        byteSize: uploadFile.size,
        url: `edgeever-staged://${staged.id}`,
      };
    }
  }, [repository, t, chooseImgBedFailure]);

  const insertResourceFiles = useCallback((files: File[], dropPosition?: number) => {
    const currentMemo = memoRef.current;
    const currentEditor = editorRef.current;

    if (!currentMemo || currentMemo.isDeleted || !currentEditor || !currentEditor.isEditable || files.length === 0) {
      return false;
    }

    const requestedMemoId = currentMemo.id;
    const requestedInstanceKey = editorInstanceMemoIdentityRef.current.instanceKey;
    const resolveTargetMemoId = () => resolveEditorInsertionMemoId(
      editorInstanceMemoIdentityRef.current,
      requestedInstanceKey,
      requestedMemoId,
      memoRef.current?.id,
    );
    const interactionVersionAtRequest = editorCanvasInteractionVersionRef.current;
    const placeholderPosition = dropPosition ?? currentEditor.state.selection.from;
    const placeholderByFile = new Map(files.map((file) => [file,
      createResourceUploadPlaceholder(file, {
        imagePreparing: t("editor.uploadState.imagePreparing"),
        fileWaiting: t("editor.uploadState.waitingToUpload"),
      }),
    ] as const));
    const placeholders = [...placeholderByFile.values()];
    placeholders.forEach((placeholder) => {
      addImageUploadPlaceholder(currentEditor, placeholder, placeholderPosition);
    });

    void resourceInsertionLimit(async () => {
      let resumeDesktopSync: (() => void) | null = null;
      let stopTrackingInsertion: (() => void) | undefined;
      try {
        // A new desktop note can receive its durable ID while a file is being
        // staged. Keep the note ID and staged resource together until the
        // attachment has been inserted and its draft is durable locally.
        if (isDesktopResourceRuntime()) {
          resumeDesktopSync = await (await import("@/lib/desktop-sync")).pauseDesktopSyncForImport();
        }
        const insertionEditor = editorRef.current;
        if (!resolveTargetMemoId() || !isEditorReady(insertionEditor) || !insertionEditor.isEditable) {
          throw new Error("The note changed before the attachment could be inserted");
        }

        // Read the selection only after earlier resource insertions complete.
        // Rapid consecutive pastes otherwise race with the same stale cursor.
        let insertionTarget = dropPosition ?? getResourceInsertionTarget(insertionEditor.state.selection);
        const trackInsertion: Parameters<typeof insertionEditor.on<"transaction">>[1] = ({ transaction }) => {
          insertionTarget = mapResourceInsertionTarget(insertionTarget, transaction.mapping);
        };
        insertionEditor.on("transaction", trackInsertion);
        stopTrackingInsertion = () => insertionEditor.off("transaction", trackInsertion);
        setImageUploadState("uploading");

        const results = await processFileUploadBatch(files, async (file) => {
          const isImage = SUPPORTED_PASTE_IMAGE_TYPES.has(resolveResourceUploadMimeType(file.name, file.type));
          const shouldCompress = isImage && imageCompressionEnabledRef.current;
          const placeholder = placeholderByFile.get(file);
          if (placeholder) updateImageUploadPlaceholder(editorRef.current, placeholder,
            t(shouldCompress ? "editor.uploadState.imageCompressing" : "editor.uploadState.waitingToUpload"));
          setImageUploadState(shouldCompress ? "compressing" : "uploading");
          const preparedFile = shouldCompress ? (await compressImageForUpload(file)).file : file;
          if (placeholder) updateImageUploadPlaceholder(editorRef.current, placeholder,
            t("editor.uploadState.waitingToUpload"));
          return preparedFile;
        }, async (uploadFile, file) => {
          const targetMemoId = resolveTargetMemoId();
          if (!targetMemoId) throw new Error("The active note changed during attachment upload");
          const isImage = SUPPORTED_PASTE_IMAGE_TYPES.has(resolveResourceUploadMimeType(file.name, file.type));
          const placeholder = placeholderByFile.get(file);
          setImageUploadState("uploading");
          setUploadProgressText(null);
          if (placeholder) updateImageUploadPlaceholder(editorRef.current, placeholder,
            t("editor.uploadState.uploading"));
          const resource = await uploadEditorResource(targetMemoId, uploadFile, isImage, {
            onPartUploaded: (uploadedBytes, totalBytes = uploadFile.size) => {
              const safeTotal = Math.max(1, totalBytes);
              const label = t("editor.uploadState.uploadingProgress", {
                percent: Math.min(100, Math.round((uploadedBytes / safeTotal) * 100)),
                uploaded: formatTransferBytes(uploadedBytes),
                total: formatTransferBytes(safeTotal),
              });
              setUploadProgressText(label);
              if (placeholder) updateImageUploadPlaceholder(editorRef.current, placeholder, label);
            },
            onCompleting: () => {
              const label = t("editor.uploadState.confirmingUpload");
              setUploadProgressText(label);
              if (placeholder) updateImageUploadPlaceholder(editorRef.current, placeholder, label);
            },
          });
          if (!isDesktopResourceRuntime() && uploadFile.size > MAX_SINGLE_REQUEST_UPLOAD_BYTES) {
            setUploadConfirmedLabel(t("editor.uploadState.uploadConfirmed"));
            if (uploadConfirmedTimerRef.current) window.clearTimeout(uploadConfirmedTimerRef.current);
            uploadConfirmedTimerRef.current = window.setTimeout(() => {
              setUploadConfirmedLabel(null);
            }, 3500);
          }
          return resource;
        });

        const successfulResults = results.filter((result) => result.status === "fulfilled");
        if (successfulResults.length > 0) {
          void queryClient.invalidateQueries({ queryKey: ["resources"] });
        }

        const activeEditor = editorRef.current;
        const activeMemoId = resolveTargetMemoId();
        if (!activeMemoId || !isEditorReady(activeEditor) || !activeEditor.isEditable) {
          throw new Error("The note changed before the attachment could be inserted");
        }

        const content = successfulResults.map(({ file, value: resource }) => {
          const filename = resource.filename || file.name;
          if (resource.kind === "image") {
            registerImageUploadPreview(activeEditor, resource.url, file);
            return {
              type: "image",
              attrs: {
                src: resource.url,
                alt: file.name,
                title: file.name,
                width: NEW_IMAGE_WIDTH_PERCENT,
              },
            };
          }
          if (isPdfAttachment(file.type, filename)) {
            return {
              type: "paragraph",
              content: [{
                type: "edgeeverPdfAttachment",
                attrs: {
                  url: resource.url,
                  label: t("editor.attachmentLabel", { filename }),
                  filename,
                  mimeType: resource.mimeType || file.type || "application/pdf",
                  byteSize: resource.byteSize,
                  displayMode: "compact",
                },
              }],
            };
          }
          return {
            type: "paragraph",
            content: [{
              type: "edgeeverFileAttachment",
              attrs: {
                url: resource.url,
                label: t("editor.attachmentLabel", { filename }),
                filename,
                mimeType: file.type,
                byteSize: resource.byteSize,
              },
            }],
          };
        });

        if (content.length > 0) {
          // Drop anchors follow every document transaction, including edits made
          // while this upload was queued. Never fall back to an unrelated caret
          // if the user deleted the drop location or reset the document.
          const mappedDropPosition = dropPosition === undefined ? undefined
            : getImageUploadPlaceholderPosition(activeEditor.state, placeholders[0]!.id);
          if (mappedDropPosition === null) {
            throw new Error("The attachment drop location no longer exists");
          }
          const safeInsertionTarget = clampResourceInsertionTarget(
            mappedDropPosition ?? insertionTarget,
            activeEditor.state.doc.content.size,
          );
          const updateSelection = shouldSelectInsertedResources(
            interactionVersionAtRequest,
            editorCanvasInteractionVersionRef.current,
          );
          const insertion = activeEditor.chain();
          if (updateSelection) {
            insertion.focus();
          }
          const inserted = insertion
            .command(insertUploadedResources(
              safeInsertionTarget,
              content,
              updateSelection,
            ))
            .run();
          if (!inserted) throw new Error("The attachment could not be inserted into the note");
          if (!updateSelection) {
            // ProseMirror can still map a cursor at the document boundary to a
            // NodeSelection for the newly inserted block image. Honor the newer
            // canvas click deterministically instead of trusting that mapping.
            clearNodeSelectionAtDocumentEnd(activeEditor);
          }
          if (!getWritableEditorMemoFields(
            memoFieldsRef.current,
            activeMemoId,
            hydratedMemoIdRef.current,
            hydratingRef.current,
          )) {
            throw new Error("The attachment was inserted before the note finished loading");
          }
          await persistResourceInsertionDraftRef.current();
          if (!hasUnsavedChangesRef.current) markDirtyStatus();
        }

        const failures = results.filter((result) => result.status === "rejected");
        failures.forEach((result) => console.error("[editor] Attachment upload failed", result.reason));
        setUploadProgressText(null);
        setImageUploadState(failures.length > 0 ? "error" : "idle");
      } catch (error) {
        console.error("[editor] Attachment insertion failed", error);
        setUploadProgressText(null);
        setImageUploadState("error");
      } finally {
        stopTrackingInsertion?.();
        resumeDesktopSync?.();
        const placeholderEditor = editorRef.current;
        placeholders.forEach((placeholder) => {
          removeImageUploadPlaceholder(placeholderEditor, placeholder);
        });
        if (isEditorReady(placeholderEditor)) pruneImageUploadPreviews(placeholderEditor, placeholderEditor.state.doc);
      }
    });
    return true;
  }, [markDirtyStatus, queryClient, resourceInsertionLimit, t, uploadEditorResource]);

  const [todoScheduleTarget, setTodoScheduleTarget] = useState<TodoScheduleEditTarget | null>(null);
  useEffect(() => {
    setTodoScheduleTarget(null);
  }, [memo?.id, effectiveReadOnly]);
  const pluginEmbedExtension = useMemo(() => createPluginEmbedExtension(pluginHost), [pluginHost]);
  const inlineFieldExtension = useMemo(
    () => createInlineFieldExtension(i18n.getFixedT(i18n.language), {
      onEditTodoSchedule: (target) => setTodoScheduleTarget(target),
      scheduleTriggerLabel: i18n.getFixedT(i18n.language)("todoReminders.inlineTriggerLabel"),
    }),
    [i18n, i18n.language],
  );
  const editor = useEditor({
    extensions: [
      ...createEdgeEverDocumentExtensions({
        mathematics: mathematicsExtensionsRef.current,
        starterKit: {
          codeBlock: false,
          link: false,
          dropcursor: { color: "#16A06E", width: 2 },
        },
        image: false,
        gallery: EditableImageGallery,
        pdf: PdfAttachment,
        file: FileAttachment,
        pluginEmbed: pluginEmbedExtension,
        table: { table: { renderWrapper: true } },
      }),
      EdgeEverLink.configure({ openOnClick: false }),
      inlineFieldExtension,
      EdgeEverCodeBlock.configure({ lowlight: codeBlockLowlight, defaultLanguage: "plaintext" }),
      ThemeBlock,
      ResizableImage.configure({
        allowBase64: false,
        inline: false,
      }),
      ImageUploadPlaceholderExtension,
      ActiveHeadingIndicator,
      Placeholder.configure({
        placeholder: () => aiSpaceShortcutEnabledRef.current
          ? t("editor.placeholder")
          : t("editor.placeholderCommands"),
      }),
      slashCommandExtensionRef.current,
      noteLinkSuggestionExtensionRef.current,
      noteReferenceCardExtension,
    ],
    content: memo
      ? resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown)
      : { type: "doc", content: [{ type: "paragraph" }] },
    editable: Boolean(memo && !effectiveReadOnly && editorIsHydratedForCurrentMemo),
    editorProps: {
      clipboardTextSerializer: editorClipboardTextSerializer,
      attributes: {
        class: "edgeever-note-rich-editor prose prose-slate max-w-none focus:outline-none min-h-[240px] lg:min-h-[180px]",
        spellcheck: spellcheckEnabled ? "true" : "false",
      },
      handleKeyDown: (view, event) => {
        if (view.editable) {
          const headingLevel = headingShortcutLevelFromEvent(event);
          if (
            headingLevel !== null
            && applyHeadingLevelShortcut(view.state, view.dispatch, headingLevel)
          ) {
            event.preventDefault();
            return true;
          }
        }

        const { selection } = view.state;
        const currentNode = selection.$from.parent;
        if (event.key === "Backspace" && preserveEmptyListIndentOnBackspace(view.state, view.dispatch)) {
          event.preventDefault();
          return true;
        }

        if (event.key === "Tab" && applyPlainTextTab(view.state, view.dispatch, event.shiftKey)) {
          event.preventDefault();
          return true;
        }

        if (aiSpaceShortcutEnabledRef.current && shouldOpenAiFromSpace({
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          isComposing: event.isComposing,
          isEmptyParagraph: currentNode.type.name === "paragraph" && currentNode.content.size === 0,
          key: event.key,
          keyCode: event.keyCode,
          metaKey: event.metaKey,
          repeat: event.repeat,
          selectionEmpty: selection.empty,
          shiftKey: event.shiftKey,
        })) {
          event.preventDefault();
          window.requestAnimationFrame(() => openAiAssistantRef.current());
          return true;
        }

        const shortcutKey = event.key.toLowerCase();
        // Command on Apple, Control elsewhere. Control stays free for macOS text movement.
        if (isPrimaryModifierPressed(event) && !event.altKey && !event.shiftKey && shortcutKey === "k") {
          event.preventDefault();
          openExternalLinkDialogRef.current();
          return true;
        }

        if (
          (shortcutKey !== "f" && shortcutKey !== "h") ||
          !isPrimaryModifierPressed(event) ||
          event.altKey ||
          (shortcutKey === "f" && event.shiftKey)
        ) {
          return false;
        }

        const { from, to } = selection;
        if (from === to) {
          return false;
        }

        const selectedText = view.state.doc.textBetween(from, to, "\n").trim();
        if (!selectedText) {
          return false;
        }

        event.preventDefault();
        openNoteSearchFromSelectionRef.current(selectedText, shortcutKey === "h");
        return true;
      },
      handleTextInput: (view, from, to, text) => {
        if (from !== to) return false;
        const resolved = view.state.doc.resolve(from);
        if (resolved.parent.type.name !== "paragraph") return false;
        const textBefore = view.state.doc.textBetween(resolved.start(), from, "\n", "\n");
        const commandStart = getAiSlashCommandStart({
          caretPosition: from,
          insertedText: text,
          textBefore,
        });
        if (commandStart === null) return false;

        view.dispatch(view.state.tr.delete(commandStart, from));
        window.requestAnimationFrame(() => openAiAssistantRef.current());
        return true;
      },
      handleClick: (_view, _pos, event) => {
        const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
        if (!target) {
          return false;
        }

        // Attachment chips use the resource action menu — never treat as a plain hyperlink open.
        if (getAttachmentLinkFromEventTarget(target)) {
          return false;
        }

        // In-note `#heading` links scroll inside this note. They must not open a new window.
        if (activateHeadingAnchorClick(event, _view)) {
          return true;
        }

        // Read preference/viewport at click time so settings changes apply without remounting the editor.
        const isMobile =
          typeof window !== "undefined" && window.matchMedia(MOBILE_EDITOR_QUERY).matches;
        const requireModifier = resolveEditorLinkRequireModifier(isMobile);
        if (!shouldOpenEditorLink(event, _view.editable, { requireModifier })) {
          return false;
        }

        const href = target.getAttribute("href");
        const memoTarget = parseMemoLinkTarget(href);
        event.preventDefault();
        if (memoTarget) {
          onOpenMemo?.(memoTarget.memoId, memoTarget.heading ? { heading: memoTarget.heading } : undefined);
        } else if (href) {
          window.open(target.href, "_blank", "noopener,noreferrer");
        }
        return true;
      },
      transformPastedHTML: (html) => wrapDetailsContentHtml(html),
      handlePaste: (view, event) => {
        const files = getResourceFilesFromDataTransfer(event.clipboardData);

        if (files.length === 0) {
          return pasteBlockMarkdown(view, event.clipboardData);
        }

        event.preventDefault();
        insertResourceFiles(files);
        return true;
      },
      handleDrop: (view, event) => handleResourceFileDrop(view, event, insertResourceFiles),
    },
  }, [
    // Keep one TipTap view for the pane lifetime. A newly created memo already
    // reuses this instance across local→durable id remaps; switching notes now
    // also reuses it and resets undo history via resetEditorDocument.
  ]);

  const {
    clearMarkdownSnapshot,
    handleMarkdownModeChange,
    handleMarkdownSourceReady,
    getMarkdownSource,
    hydrateMarkdownSource,
    isMarkdownMode,
    markdownModeSnapshotRef,
    markdownSource,
    markdownSourceEditorRef,
    resetMarkdownMode,
    setMarkdownSource,
  } = useEditorMarkdownMode({
    editor,
    editorScrollContainerRef,
    // Reading protection is a view, so it must not block switching back to rich text or Markdown.
    effectiveReadOnly: readOnly || (isMobileViewport && !mobileEditingActive),
    getMemoId: () => memoRef.current?.id,
    hydratingRef,
    onUnsafeRichTableEdit: setRichTableEditBlocked,
  });
  const useMarkdownSourceEditor = !useMobilePlainTextEditor && isMarkdownMode;
  const {
    retryNoteCard,
    validateTargetForInsert,
  } = useNoteReferenceCardSync({
    editor,
    snapshotRef: noteReferenceCardSnapshotRef,
    memoId: memo?.id ?? null,
    hydratedEditorMemoId,
    editorStateVersion,
    repository,
    localDataScope,
    notebooks,
    editable: Boolean(memo && !effectiveReadOnly && editorIsHydratedForCurrentMemo),
    labels: noteReferenceCardLabels,
  });
  validateSuggestedNoteTargetRef.current = async (target: MemoSummary) => {
    const validation = await validateTargetForInsert(target);
    if (validation.status !== "valid") {
      showNoteLinkNotice(getNoteLinkInsertBlockedMessage(validation));
      return false;
    }
    return true;
  };
  loadTargetMemoHeadingsRef.current = async (target: MemoSummary) => {
    try {
      const { memo: detail } = await repositoryRef.current.getMemo(target.id, true);
      if (detail.isDeleted) {
        return {
          ok: false,
          error: getNoteLinkInsertBlockedMessage({ status: "invalid", reason: "deleted" }),
        };
      }
      if (
        detail.structuredTable
        || detail.diagramKind
        || detail.infographic
        || detail.poster
        || detail.whiteboard
        || detail.videoNote
      ) {
        return { ok: true, headings: [] };
      }
      const doc = resolveMemoContentDoc(detail.contentJson, detail.contentMarkdown);
      return { ok: true, headings: extractDocHeadingAnchors(doc) };
    } catch (error) {
      return {
        ok: false,
        error: getNoteLinkInsertBlockedMessage(classifyNoteLinkLookupError(error)),
      };
    }
  };
  headingShortcutSurfaceRef.current = {
    markdown: useMarkdownSourceEditor,
    plainText: useMobilePlainTextEditor,
  };

  const applyPropertyFields = useCallback((source: string | null) => {
    if (source === null || hydratingRef.current) return;
    const fields = memoFieldsRef.current;
    if (fields.memoId !== memoRef.current?.id) return;
    const properties = parseNoteProperties(source);
    if (!properties.values) return;
    const mapped = getMappedNoteProperties(properties.values);
    const next = { ...fields, ...(mapped.title !== undefined ? { title: mapped.title } : {}),
      ...(mapped.tags !== undefined ? { tagsText: mapped.tags.join(", ") } : {}) };
    if (next.title === fields.title && next.tagsText === fields.tagsText) return;
    memoFieldsRef.current = next;
    setMemoFields(next);
  }, []);

  const updatePropertyField = (name: string, value: unknown) => {
    if (!isEditorReady(editor)) return;
    const source = useMarkdownSourceEditor ? splitMarkdownFrontMatter(getMarkdownSource())?.source ?? null
      : getFrontMatterSource(editor.getJSON() as TiptapDoc);
    if (source === null) return;
    const properties = parseNoteProperties(source);
    if (!properties.values || !Object.hasOwn(properties.values, name)) return;
    const next = updateNoteProperty(source, name, value);
    if (useMarkdownSourceEditor) {
      const split = splitMarkdownFrontMatter(getMarkdownSource())!;
      const markdown = `---\n${next}\n---\n${split.body}`;
      setMarkdownSource(markdown);
      markdownSourceEditorRef.current?.replaceDocument(markdown);
    } else {
      const node = editor.state.doc.firstChild!;
      editor.view.dispatch(editor.state.tr.insertText(next, 1, node.nodeSize - 1));
    }
  };

  const uploadMarkdownPasteFiles = useCallback(async (files: File[]) => {
    const targetMemoId = memoRef.current?.id;
    if (!targetMemoId || effectiveReadOnly) return "";
    setImageUploadState("uploading");
    const results = await processFileUploadBatch(files, async (file) => {
      const shouldCompress = SUPPORTED_PASTE_IMAGE_TYPES.has(resolveResourceUploadMimeType(file.name, file.type)) && imageCompressionEnabledRef.current;
      if (!shouldCompress) return file;
      setImageUploadState("compressing");
      return (await compressImageForUpload(file)).file;
    }, async (uploadFile, file) => {
      if (memoRef.current?.id !== targetMemoId) throw new Error("The active note changed during upload");
      setImageUploadState("uploading");
      return uploadEditorResource(targetMemoId, uploadFile, SUPPORTED_PASTE_IMAGE_TYPES.has(resolveResourceUploadMimeType(file.name, file.type)));
    });
    if (results.some((result) => result.status === "fulfilled")) {
      void queryClient.invalidateQueries({ queryKey: ["resources"] });
    }
    const failed = results.some((result) => result.status === "rejected");
    setImageUploadState(failed ? "error" : "idle");
    if (failed) window.setTimeout(() => setImageUploadState("idle"), 2200);
    return results
      .filter((result) => result.status === "fulfilled")
      .map((result) => resourceToMarkdown(result.value, result.file.name))
      .join("\n\n");
  }, [effectiveReadOnly, queryClient, uploadEditorResource]);

  useEffect(() => {
    const syncPreference = (event?: Event) => {
      const detail = event && event.type === AI_SPACE_SHORTCUT_CHANGED_EVENT
        ? (event as CustomEvent<boolean>).detail
        : undefined;
      aiSpaceShortcutEnabledRef.current = typeof detail === "boolean"
        ? detail
        : readAiSpaceShortcutPreference();
      if (isEditorReady(editor)) {
        editor.view.dispatch(editor.state.tr);
      }
    };
    window.addEventListener(AI_SPACE_SHORTCUT_CHANGED_EVENT, syncPreference);
    window.addEventListener("storage", syncPreference);
    return () => {
      window.removeEventListener(AI_SPACE_SHORTCUT_CHANGED_EVENT, syncPreference);
      window.removeEventListener("storage", syncPreference);
    };
  }, [editor]);

  const insertMemoLink = useCallback(async (target: MemoSummary, heading?: string | null) => {
    if (!isEditorReady(editor) || effectiveReadOnly || target.id === memo?.id) {
      return;
    }

    const activeMemoId = memo?.id ?? null;
    setNoteLinkPickerError(null);
    setNoteLinkValidatingMemoId(target.id);
    const validation = await validateTargetForInsert(target);
    setNoteLinkValidatingMemoId((current) => (current === target.id ? null : current));

    if (!isEditorReady(editor) || memoRef.current?.id !== activeMemoId) {
      return;
    }
    if (validation.status !== "valid") {
      setNoteLinkPickerError(getNoteLinkInsertBlockedMessage(validation));
      return;
    }

    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, " ").trim();
    const displayTitle = getMemoDisplayTitle(validation.memo.title ?? target.title, t("common.untitledMemo"));
    editor
      .chain()
      .focus()
      .insertContent({
        type: "text",
        text: selectedText || formatNoteHeadingLinkText(displayTitle, heading),
        marks: [{ type: "link", attrs: { href: createMemoLinkHref(validation.memo.id, heading), class: "edgeever-note-link" } }],
      })
      .run();
    setNoteLinkPickerOpen(false);
    setNoteLinkPickerError(null);
    setNoteLinkQuery("");
  }, [editor, effectiveReadOnly, getNoteLinkInsertBlockedMessage, memo?.id, t, validateTargetForInsert]);

  const openExternalLinkDialog = useCallback(() => {
    if (effectiveReadOnly || !memo) {
      return;
    }

    if (useMarkdownSourceEditor) {
      const selection = markdownSourceEditorRef.current?.getSelection() ?? { from: markdownSource.length, to: markdownSource.length };
      const start = selection.from;
      const end = selection.to;
      const selected = markdownSource.slice(start, end);
      const looksLikeUrl = /^(https?:\/\/\S+|www\.\S+)$/i.test(selected.trim());
      setExternalLinkDraft({
        href: looksLikeUrl ? selected.trim() : "",
        text: looksLikeUrl ? "" : selected,
        showTextField: !selected.trim() || looksLikeUrl,
        canRemove: false,
      });
      setExternalLinkDialogOpen(true);
      return;
    }

    if (!isEditorReady(editor) || useMobilePlainTextEditor) {
      return;
    }

    if (editor.isActive("link")) {
      const href = String(editor.getAttributes("link").href ?? "");
      if (isAttachmentLinkHref(href)) {
        return;
      }
      editor.chain().focus().extendMarkRange("link").run();
    }

    const { from, to, empty } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, " ");
    const activeHref = editor.isActive("link") ? String(editor.getAttributes("link").href ?? "") : "";
    const looksLikeUrl = empty
      ? false
      : /^(https?:\/\/\S+|www\.\S+)$/i.test(selectedText.trim());

    setExternalLinkDraft({
      href: activeHref || (looksLikeUrl ? selectedText.trim() : ""),
      text: selectedText,
      showTextField: empty && !activeHref,
      canRemove: Boolean(activeHref) && !isAttachmentLinkHref(activeHref),
    });
    setExternalLinkDialogOpen(true);
  }, [
    editor,
    effectiveReadOnly,
    markdownSource,
    memo,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  ]);

  openExternalLinkDialogRef.current = openExternalLinkDialog;

  const openMathFormula = useCallback((kind: "inline" | "block" = "inline", range?: { from: number; to: number }) => {
    if (effectiveReadOnly || !isEditorReady(editor) || useMarkdownSourceEditor || useMobilePlainTextEditor) {
      return;
    }

    if (!range) {
      const existing = resolveMathFormulaTarget(editor);
      if (existing) {
        mathFormulaDraftRef.current = existing;
        setMathFormulaDraft(existing);
        setMathFormulaOpen(true);
        return;
      }
    }

    const from = range?.from ?? editor.state.selection.from;
    const to = range?.to ?? editor.state.selection.to;
    const draft: MathFormulaDraft = {
      kind,
      latex: range ? "" : selectedTextAsLatex(editor),
      from,
      to,
    };
    mathFormulaDraftRef.current = draft;
    setMathFormulaDraft(draft);
    setMathFormulaOpen(true);
  }, [editor, effectiveReadOnly, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  openMathFormulaRef.current = openMathFormula;
  mathClickRef.current = (_node, pos, kind) => {
    if (effectiveReadOnly || !isEditorReady(editor) || useMarkdownSourceEditor || useMobilePlainTextEditor) {
      return;
    }
    const existing = resolveMathFormulaTarget(editor, pos) ?? {
      kind,
      latex: String(_node.attrs.latex ?? ""),
      pos,
    };
    mathFormulaDraftRef.current = existing;
    setMathFormulaDraft(existing);
    setMathFormulaOpen(true);
  };

  const applyExternalLink = useCallback(
    ({ href, text }: { href: string; text: string }) => {
      if (effectiveReadOnly) {
        return;
      }

      if (useMarkdownSourceEditor) {
        const selection = markdownSourceEditorRef.current?.getSelection() ?? { from: markdownSource.length, to: markdownSource.length };
        const start = selection.from;
        const end = selection.to;
        const selected = markdownSource.slice(start, end);
        const label = selected.trim() ? selected : text;
        const snippet = formatMarkdownLink(label, href);
        const { next, caret } = insertMarkdownSnippet(markdownSource, snippet, start, end);
        setMarkdownSource(next);
        markDirtyStatus();
        window.requestAnimationFrame(() => {
          markdownSourceEditorRef.current?.focus();
          markdownSourceEditorRef.current?.setSelection(caret, caret);
        });
        return;
      }

      if (!isEditorReady(editor)) {
        return;
      }

      const inLink = editor.isActive("link");
      if (inLink) {
        editor.chain().focus().extendMarkRange("link").run();
      }

      const { from, to, empty } = editor.state.selection;
      const selectedText = editor.state.doc.textBetween(from, to, "\n");

      if (!empty || inLink) {
        const label = selectedText || text || href;
        editor
          .chain()
          .focus()
          .insertContentAt(
            { from, to },
            {
              type: "text",
              text: label,
              marks: [{ type: "link", attrs: { href, target: "_blank" } }],
            }
          )
          .run();
        return;
      }

      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: text || href,
          marks: [{ type: "link", attrs: { href, target: "_blank" } }],
        })
        .run();
    },
    [editor, effectiveReadOnly, markdownSource, useMarkdownSourceEditor]
  );

  const removeExternalLink = useCallback(() => {
    if (!isEditorReady(editor) || effectiveReadOnly) {
      return;
    }
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
  }, [editor, effectiveReadOnly]);

  const externalLinkActive = useMemo(() => {
    if (!isEditorReady(editor) || useMarkdownSourceEditor || useMobilePlainTextEditor) {
      return false;
    }
    try {
      if (!editor.isActive("link")) {
        return false;
      }
      const href = String(editor.getAttributes("link").href ?? "");
      return Boolean(href) && !isAttachmentLinkHref(href);
    } catch {
      return false;
    }
  }, [editor, editorStateVersion, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const cancelResourceMenuHide = useCallback(() => {
    if (resourceMenuHideTimerRef.current !== null) {
      window.clearTimeout(resourceMenuHideTimerRef.current);
      resourceMenuHideTimerRef.current = null;
    }
  }, []);

  const scheduleResourceMenuHide = useCallback(() => {
    cancelResourceMenuHide();
    resourceMenuHideTimerRef.current = window.setTimeout(() => {
      resourceMenuHideTimerRef.current = null;
      hideResourceMenu();
    }, 160);
  }, [cancelResourceMenuHide, hideResourceMenu]);

  useEffect(() => {
    const showImageMenu = (event: Event) => {
      const detail = (event as CustomEvent<ImageMenuRequestDetail>).detail;
      if (!detail?.element) return;
      if (isMobileViewport && !detail.actionsElement) return;
      cancelResourceMenuHide();
      const rect = detail.element.getBoundingClientRect();
      showResourceMenu({
        ...detail,
        kind: "image",
        position: {
          left: rect.left + rect.width / 2,
          top: rect.bottom + 8,
          placement: "below",
        },
      });
    };
    const hideImageMenu = () => scheduleResourceMenuHide();
    window.addEventListener(IMAGE_MENU_SHOW_EVENT, showImageMenu);
    window.addEventListener(IMAGE_MENU_HIDE_EVENT, hideImageMenu);
    return () => {
      window.removeEventListener(IMAGE_MENU_SHOW_EVENT, showImageMenu);
      window.removeEventListener(IMAGE_MENU_HIDE_EVENT, hideImageMenu);
    };
  }, [cancelResourceMenuHide, isMobileViewport, scheduleResourceMenuHide, showResourceMenu]);

  useEffect(() => {
    const showImagePreview = (event: Event) => {
      const detail = (event as CustomEvent<ImagePreviewRequestDetail>).detail;
      if (!detail?.url) return;
      setImagePreview(detail);
    };
    window.addEventListener(IMAGE_PREVIEW_SHOW_EVENT, showImagePreview);
    return () => window.removeEventListener(IMAGE_PREVIEW_SHOW_EVENT, showImagePreview);
  }, []);

  useEffect(() => {
    setImagePreview(null);
  }, [memo?.id]);

  const showAttachmentMenu = useCallback((target: EventTarget | null) => {
    if (isMobileViewport) return false;
    const hover = getAttachmentHoverTarget(target);
    if (!hover) return false;

    const href = hover.link.getAttribute("href") || "";
    cancelResourceMenuHide();
    clearNoteLinkHint();
    showResourceMenu({
      kind: "attachment",
      element: hover.toolbar ?? undefined,
      url: href,
      filename: resolveAttachmentMenuFilename(hover, href),
      resourceId: getAttachmentResourceId(href),
      position: hover.toolbar ? { left: 0, top: 0, placement: "above" } : getNoteLinkHintPosition(hover.link),
    });
    return true;
  }, [cancelResourceMenuHide, clearNoteLinkHint, isMobileViewport, showResourceMenu]);

  const showEditorLinkOpenHint = useCallback((target: EventTarget | null) => {
    const link = getEditorNavigableLinkFromEventTarget(target);
    if (!link) {
      clearNoteLinkHint();
      return;
    }

    const href = link.getAttribute("href");
    if (parseMemoLinkHref(href) || parseHeadingAnchorHref(href)) {
      clearNoteLinkHint();
      return;
    }

    if (!shouldShowEditorLinkOpenHint(Boolean(editor?.isEditable), isMobileViewport, editorLinkOpenMode)) {
      return;
    }

    setNoteLinkHintPosition(getNoteLinkHintPosition(link));
  }, [clearNoteLinkHint, editor?.isEditable, editorLinkOpenMode, isMobileViewport]);

  const handleEditorMouseOver = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (showAttachmentMenu(event.target)) return;
    showEditorLinkOpenHint(event.target);
  }, [showAttachmentMenu, showEditorLinkOpenHint]);

  const handleEditorMouseOut = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const attachmentHover = getAttachmentHoverTarget(event.target);
    if (attachmentHover) {
      if (isInsideAttachmentHoverRegion(attachmentHover, event.relatedTarget)) return;
      scheduleResourceMenuHide();
      return;
    }

    const link = getEditorNavigableLinkFromEventTarget(event.target);
    if (!link || (event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) {
      return;
    }
    clearNoteLinkHint();
  }, [clearNoteLinkHint, scheduleResourceMenuHide]);

  const handleEditorClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const noteCardAction = getNoteReferenceCardActionFromEventTarget(event.target);
    if (noteCardAction) {
      event.preventDefault();
      event.stopPropagation();
      setNoteLinkHintPosition(null);
      if (noteCardAction.dataset.noteCardAction === "retry") {
        const targetMemoId = noteCardAction.dataset.noteCardMemoId;
        if (targetMemoId) void retryNoteCard(targetMemoId);
      } else if (noteCardAction.dataset.noteCardAction === "remove") {
        const pos = Number(noteCardAction.dataset.noteCardPos);
        const size = Number(noteCardAction.dataset.noteCardSize);
        if (
          Number.isInteger(pos)
          && Number.isInteger(size)
          && pos >= 0
          && size > 0
          && isEditorReady(editor)
          && !effectiveReadOnly
        ) {
          const node = editor.state.doc.nodeAt(pos);
          if (node && node.type.name === "paragraph" && node.nodeSize === size) {
            editor.chain().focus().deleteRange({ from: pos, to: pos + size }).run();
          }
        }
      }
      return;
    }

    const noteCard = getNoteReferenceCardFromEventTarget(event.target);
    if (noteCard) {
      const cardMemoId = noteCard.dataset.noteCardMemoId ?? null;
      const cardStatus = noteCard.dataset.noteCardStatus;
      if (cardStatus === "invalid") {
        event.preventDefault();
        event.stopPropagation();
        setNoteLinkHintPosition(null);
        const reason = (noteCard.dataset.noteCardReason ?? null) as NoteLinkInvalidReason | null;
        showNoteLinkNotice(resolveInvalidReasonLabel(reason, noteReferenceCardLabels));
        return;
      }
      if (shouldOpenInternalNoteLink(event, cardMemoId)) {
        event.preventDefault();
        event.stopPropagation();
        setNoteLinkHintPosition(null);
        const cardHeading = noteCard.dataset.noteCardHeading ?? null;
        onOpenMemo?.(cardMemoId as string, cardHeading ? { heading: cardHeading } : undefined);
        return;
      }
    }

    const noteLink = getNoteLinkFromEventTarget(event.target);
    const memoTarget = parseMemoLinkTarget(noteLink?.getAttribute("href"));
    if (shouldOpenInternalNoteLink(event, memoTarget?.memoId ?? null)) {
      event.preventDefault();
      event.stopPropagation();
      setNoteLinkHintPosition(null);
      onOpenMemo?.(memoTarget!.memoId, memoTarget?.heading ? { heading: memoTarget.heading } : undefined);
      return;
    }

    if (activateHeadingAnchorClick(event, editor && !editor.isDestroyed ? editor.view : null)) {
      setNoteLinkHintPosition(null);
      return;
    }

    if (event.button === 0 && !event.ctrlKey && !event.metaKey) {
      showEditorLinkOpenHint(event.target);

      const target = event.target;
      const proseMirror = event.currentTarget.querySelector<HTMLElement>(".ProseMirror");
      const clickedEmptyCanvas = target === proseMirror || (
        target instanceof Node &&
        proseMirror !== null &&
        !proseMirror.contains(target)
      );
      if (clickedEmptyCanvas) {
        editorCanvasInteractionVersionRef.current += 1;
        if (
          target === event.currentTarget &&
          !isMobileViewport &&
          !effectiveReadOnly &&
          isEditorReady(editor) &&
          editor.isEditable &&
          editor.isEmpty &&
          proseMirror &&
          event.clientY >= proseMirror.getBoundingClientRect().bottom
        ) {
          editor.view.focus();
          return;
        }
        // This handler runs in capture phase, before ProseMirror translates the
        // click coordinates into a selection. In a desktop WebView that later
        // selection can map the empty area beside/below a block image back onto
        // the image, undoing an immediate clear. Reconcile after ProseMirror's
        // click handling has completed instead.
        window.requestAnimationFrame(() => {
          const activeEditor = editorRef.current;
          if (activeEditor !== editor || !isEditorReady(activeEditor)) {
            return;
          }
          if (clearNodeSelectionAtDocumentEnd(activeEditor)) {
            activeEditor.commands.focus();
          }
        });
      }
    }
  }, [editor, effectiveReadOnly, isMobileViewport, noteReferenceCardLabels, onOpenMemo, retryNoteCard, showEditorLinkOpenHint, showNoteLinkNotice]);

  const handleEditorFocusCapture = useCallback((event: ReactFocusEvent<HTMLDivElement>) => {
    if (showAttachmentMenu(event.target)) return;
    showEditorLinkOpenHint(event.target);
  }, [showAttachmentMenu, showEditorLinkOpenHint]);

  const handleEditorBlurCapture = useCallback((event: ReactFocusEvent<HTMLDivElement>) => {
    if (!getEditorNavigableLinkFromEventTarget(event.relatedTarget)) {
      setNoteLinkHintPosition(null);
    }
  }, []);

  useEffect(() => {
    if (!noteLinkHintPosition) {
      return;
    }

    const hideHint = () => setNoteLinkHintPosition(null);
    window.addEventListener("resize", hideHint);
    window.addEventListener("scroll", hideHint, true);
    return () => {
      window.removeEventListener("resize", hideHint);
      window.removeEventListener("scroll", hideHint, true);
    };
  }, [noteLinkHintPosition]);

  useEffect(() => {
    if (!resourceMenuTarget) return;
    if (resourceMenuTarget.kind === "image" && resourceMenuTarget.actionsElement) return;
    const hideMenu = () => hideResourceMenu();
    window.addEventListener("resize", hideMenu);
    window.addEventListener("scroll", hideMenu, true);
    return () => {
      window.removeEventListener("resize", hideMenu);
      window.removeEventListener("scroll", hideMenu, true);
    };
  }, [hideResourceMenu, resourceMenuTarget]);

  useEffect(() => {
    setNoteLinkHintPosition(null);
    resetResourceActions();
    setAttachmentTranscript(null);
  }, [memo?.id, isMarkdownMode, resetResourceActions]);

  useEffect(() => () => {
    attachmentTranscriptAbortRef.current?.abort();
    attachmentTranscriptAbortRef.current = null;
  }, [memo?.id, isMarkdownMode]);

  useEffect(() => () => {
    if (resourceMenuHideTimerRef.current !== null) {
      window.clearTimeout(resourceMenuHideTimerRef.current);
    }
  }, []);

  useEffect(() => {
    imageCompressionEnabledRef.current = imageCompressionEnabled;
  }, [imageCompressionEnabled]);

  useEffect(() => {
    editorRef.current = editor;
    return () => {
      if (editorRef.current === editor) {
        editorRef.current = null;
      }
    };
  }, [editor]);

  useEffect(() => {
    if (!pendingInsertFiles || !pendingEditorInsertMatchesMemo(
      pendingInsertFiles,
      memo?.id,
      editorInstanceMemoIdentityRef.current.aliases,
    )) return;
    const files = usablePendingInsertFiles(pendingInsertFiles);
    if (files.length === 0) {
      onPendingInsertFilesConsumed?.();
      return;
    }
    if (!shouldInsertPendingEditorFiles({
      pendingInsertFiles,
      memoId: memo?.id,
      memoAliases: editorInstanceMemoIdentityRef.current.aliases,
      editorHydratedForMemo: editorIsHydratedForCurrentMemo,
      editorReady: isEditorReady(editor),
      readOnly: effectiveReadOnly,
    }) || !isEditorReady(editor)) return;
    // Hydration leaves the editor non-editable until a later effect calls
    // setEditable. That later effect does not re-render, so waiting on
    // editor.isEditable here would drop the screenshot forever.
    if (!editor.isEditable) editor.setEditable(true);
    if (!insertResourceFiles(files)) return;
    onPendingInsertFilesConsumed?.();
  }, [
    editor,
    editorIsHydratedForCurrentMemo,
    effectiveReadOnly,
    hydratedEditorMemoId,
    insertResourceFiles,
    memo?.id,
    onPendingInsertFilesConsumed,
    pendingInsertFiles,
  ]);

  useEffect(() => {
    if (!isEditorReady(editor)) {
      return;
    }

    const refreshCharacterCount = () => setEditorContentVersion((version) => version + 1);
    editor.on("update", refreshCharacterCount);

    return () => {
      editor.off("update", refreshCharacterCount);
    };
  }, [editor]);

  const {
    closeReplace: closeNoteReplace,
    highlightQuery: noteSearchHighlightQuery,
    highlightIndex: noteSearchHighlightIndex,
    highlightRegex: noteSearchHighlightRegex,
    regexEnabled: noteSearchRegexEnabled,
    regexInvalid: noteSearchRegexInvalid,
    toggleRegex: toggleNoteSearchRegex,
    closeSearch: closeNoteSearch,
    inputRef: noteSearchInputRef,
    matchLabel: noteSearchMatchLabel,
    matches: noteSearchMatches,
    moveMatch: moveNoteSearchMatch,
    openFromSelection: openNoteSearchFromSelection,
    openReplace: openNoteReplace,
    openSearch: openNoteSearch,
    openWithQuery: openNoteSearchWithQuery,
    query: noteSearchQuery,
    replaceAllMatches: replaceAllNoteSearchMatches,
    replaceOpen: noteSearchReplaceOpen,
    replacement: noteSearchReplacement,
    searchOpen: noteSearchOpen,
    setQuery: setNoteSearchQuery,
    setReplacement: setNoteSearchReplacement,
  } = useEditorNoteSearchController({
    markdownMode: useMarkdownSourceEditor,
    markdownSource,
    markdownSourceEditorRef,
    contentSearchQuery,
    dirtyVersion,
    editor,
    editorInstanceKey: editorInstanceMemoKey,
    editorScrollContainerRef,
    memoId: memo?.id ?? null,
    readOnly: effectiveReadOnly,
    replaceFocusToken,
    searchFocusToken,
  });
  openNoteSearchFromSelectionRef.current = openNoteSearchFromSelection;
  closeNoteReplaceRef.current = closeNoteReplace;

  useEffect(() => {
    if (
      !pluginNavigationRequest
      || !memo
      || pluginNavigationRequest.id === handledPluginNavigationRequestRef.current
      || pluginNavigationRequest.noteId !== memo.id
      || hydratedEditorMemoId !== memo.id
      || !isEditorReady(editor)
    ) return;
    handledPluginNavigationRequestRef.current = pluginNavigationRequest.id;
    if (pluginNavigationRequest.search) {
      openNoteSearchWithQuery(pluginNavigationRequest.search);
    }
    const targetHeading = pluginNavigationRequest.heading?.trim();
    if (!targetHeading || useMarkdownSourceEditor) return;
    const targetMemoId = memo.id;
    const frame = requestAnimationFrame(() => {
      if (memoRef.current?.id !== targetMemoId || !isEditorReady(editor)) return;
      if (!scrollEditorToHeadingAnchor(editor.view, targetHeading)) {
        const prefersReducedMotion = typeof window.matchMedia === "function"
          && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        editorScrollContainerRef.current?.scrollTo({
          top: 0,
          behavior: prefersReducedMotion ? "instant" : "smooth",
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, hydratedEditorMemoId, memo?.id, openNoteSearchWithQuery, pluginNavigationRequest, useMarkdownSourceEditor]);

  useEffect(() => {
    if (!isEditorReady(editor)) {
      return;
    }

    const refreshToolbar = () => setEditorStateVersion((version) => version + 1);
    editor.on("selectionUpdate", refreshToolbar);
    editor.on("transaction", refreshToolbar);

    return () => {
      editor.off("selectionUpdate", refreshToolbar);
      editor.off("transaction", refreshToolbar);
    };
  }, [editor]);

  const getMobilePlainTextValue = useCallback(
    () => (mobileTextAreaRef.current ? getMobilePlainTextElementValue(mobileTextAreaRef.current) : mobilePlainText),
    [mobilePlainText]
  );

  const persistCurrentDraft = useCallback(
    (nextTitle = memoFieldsRef.current.title, nextTagsText = memoFieldsRef.current.tagsText, nextMobilePlainText = getMobilePlainTextValue()) => {
      const currentMemo = memoRef.current;
      const currentEditor = editorRef.current;

      if (
        !currentMemo ||
        currentMemo.isDeleted ||
        !getWritableEditorMemoFields(memoFieldsRef.current, currentMemo.id, hydratedMemoIdRef.current, hydratingRef.current) ||
        (!useMobilePlainTextEditor && !isEditorReady(currentEditor))
      ) {
        return Promise.resolve();
      }

      return localDb.drafts.put({
        memoId: currentMemo.id,
        title: nextTitle,
        tagsText: nextTagsText,
        contentJson: useMobilePlainTextEditor
          ? markdownToDoc(nextMobilePlainText)
          : useMarkdownSourceEditor
            ? resolveMarkdownModeContent(
                markdownModeSnapshotRef.current,
                currentMemo.id,
                markdownSource,
              )
            : normalizeImageGalleries(currentEditor?.getJSON() as TiptapDoc),
        updatedAt: new Date().toISOString(),
      });
    },
    [getMobilePlainTextValue, markdownSource, useMarkdownSourceEditor, useMobilePlainTextEditor]
  );
  persistResourceInsertionDraftRef.current = () => persistCurrentDraft();

  const markDirty = useCallback(() => {
    const currentMemo = memoRef.current;
    if (
      hydratingRef.current ||
      currentMemo?.isDeleted ||
      !currentMemo ||
      !getWritableEditorMemoFields(memoFieldsRef.current, currentMemo.id, hydratedMemoIdRef.current, hydratingRef.current)
    ) {
      return;
    }

    markDirtyStatus();
  }, [markDirtyStatus]);

  const getCurrentMarkdownForAi = useCallback(() => {
    if (useMobilePlainTextEditor) return getMobilePlainTextValue();
    if (useMarkdownSourceEditor) return markdownSource;
    return isEditorReady(editor)
      ? docToMarkdown(editor.getJSON() as TiptapDoc)
      : memoRef.current?.contentMarkdown ?? "";
  }, [editor, getMobilePlainTextValue, markdownSource, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const openAiAssistant = useCallback(() => {
    if (effectiveReadOnly) return;
    setAiSidebarOpen(true);
  }, [effectiveReadOnly, setAiSidebarOpen]);

  useEffect(() => {
    openAiAssistantRef.current = openAiAssistant;
  }, [openAiAssistant]);

  const selectionMemoIdRef = useRef(memo?.id);
  useEffect(() => {
    if (selectionMemoIdRef.current === memo?.id) return;
    selectionMemoIdRef.current = memo?.id;
    setSelectionPin((current) => !current || current.memoId === memo?.id ? current : null);
    setSelectionRequest(null);
  }, [memo?.id]);

  const requestSelectionAi = useCallback((kind: SelectionAiRequest["kind"]) => {
    if (effectiveReadOnly || useMobilePlainTextEditor) return;
    const currentMemo = memoRef.current;
    if (!currentMemo) return;
    let pin: SelectionAiPin | null = null;
    if (useMarkdownSourceEditor) {
      const sourceEditor = markdownSourceEditorRef.current;
      if (!sourceEditor) return;
      const selection = sourceEditor.getSelection();
      const text = sourceEditor.sliceText(selection.from, selection.to);
      if (!text.trim() || selection.to <= selection.from) return;
      const clipped = clipSelectionForSend(text);
      pin = {
        memoId: currentMemo.id,
        text,
        sentText: clipped.sentText,
        displayText: clipped.sentText,
        truncated: clipped.truncated,
        from: selection.from,
        to: selection.to,
        isInline: true,
        // The whole source, so a later replace can tell that the document moved under the selection.
        documentFingerprint: sourceEditor.sliceText(0, sourceEditor.getDocumentLength()),
        mode: "markdown",
      };
    } else if (isEditorReady(editor)) {
      const context = getRichTextAiSelectionContext(editor.state.doc, editor.state.selection);
      if (!context?.contentMarkdown.trim()) return;
      const clipped = clipSelectionForSend(context.contentMarkdown);
      const plain = editor.state.doc.textBetween(context.from, context.to, "\n");
      const visible = clipSelectionForSend(plain.trim() ? plain : context.contentMarkdown);
      pin = {
        memoId: currentMemo.id,
        text: context.contentMarkdown,
        sentText: clipped.sentText,
        displayText: visible.sentText,
        truncated: visible.truncated,
        from: context.from,
        to: context.to,
        isInline: context.isInline,
        documentFingerprint: getAiDocumentFingerprint(editor.state.doc.toJSON()),
        mode: "rich",
      };
    }
    if (!pin) return;
    setSelectionPin(pin);
    setSelectionRequest({ id: createClientUuid(), kind });
    setAiSidebarOpen(true);
  }, [editor, effectiveReadOnly, setAiSidebarOpen, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const replacePinnedSelection = useCallback((replacement: string) => {
    const pin = selectionPinRef.current;
    const currentMemo = memoRef.current;
    if (!pin || !currentMemo || pin.memoId !== currentMemo.id) return false;
    const body = translationReplacement(replacement);
    if (!body) return false;
    if (pin.mode === "markdown") {
      const sourceEditor = markdownSourceEditorRef.current;
      if (!sourceEditor) return false;
      if (sourceEditor.sliceText(pin.from, pin.to) !== pin.text) return false;
      const next = `${sourceEditor.sliceText(0, pin.from)}${body}${sourceEditor.sliceText(pin.to, sourceEditor.getDocumentLength())}`;
      sourceEditor.insertText(body, pin.from, pin.to);
      setMarkdownSource(next);
      markDirty();
      setSelectionPin(null);
      return true;
    }
    const currentEditor = editorRef.current;
    if (!isEditorReady(currentEditor)) return false;
    const document = currentEditor.state.doc.toJSON();
    if (!isAiSelectionSnapshotCurrent(
      { from: pin.from, to: pin.to, documentFingerprint: pin.documentFingerprint },
      document,
      currentEditor.state.doc.content.size,
    )) return false;
    const content = getRichTextAiSelectionReplacement(body, pin.isInline);
    const inserted = currentEditor.chain().focus().insertContentAt({ from: pin.from, to: pin.to }, content).run();
    if (!inserted) return false;
    setSelectionPin(null);
    return true;
  }, [markDirty, setMarkdownSource]);

  /**
   * What the AI sidebar may do with a body draft (#652 PR B). A selection target applies only
   * while the text at it is unchanged; the sidebar asks the user before using a new target.
   */
  const aiDraftEditor = useMemo<AiDraftEditorApi | null>(() => {
    if (effectiveReadOnly || useMobilePlainTextEditor) return null;
    const richSnapshotIsCurrent = (snapshot: AiDraftSelectionSnapshot) => {
      const currentEditor = editorRef.current;
      if (!isEditorReady(currentEditor)) return false;
      const size = currentEditor.state.doc.content.size;
      return snapshot.from >= 0 && snapshot.to > snapshot.from && snapshot.to <= size
        && hashAiDraftSource(getAiDocumentFingerprint(currentEditor.state.doc.toJSON())) === snapshot.documentHash;
    };
    const applyAtSelection = (snapshot: AiDraftSelectionSnapshot, markdown: string, placement: "replace" | "after") => {
      const currentMemo = memoRef.current;
      const body = markdown.trim();
      if (!currentMemo || !body) return false;
      if (snapshot.mode === "markdown") {
        const sourceEditor = markdownSourceEditorRef.current;
        if (!useMarkdownSourceEditor || !sourceEditor) return false;
        if (sourceEditor.sliceText(snapshot.from, snapshot.to) !== snapshot.text) return false;
        // The same text can move to the old offsets after other edits; any change asks again.
        if (hashAiDraftSource(sourceEditor.sliceText(0, sourceEditor.getDocumentLength())) !== snapshot.documentHash) return false;
        const insertion = placement === "replace" ? body : `${snapshot.text.includes("\n") ? "\n\n" : " "}${body}`;
        const [from, to] = placement === "replace" ? [snapshot.from, snapshot.to] : [snapshot.to, snapshot.to];
        const next = `${sourceEditor.sliceText(0, from)}${insertion}${sourceEditor.sliceText(to, sourceEditor.getDocumentLength())}`;
        sourceEditor.insertText(insertion, from, to);
        setMarkdownSource(next);
        markDirty();
        return true;
      }
      const currentEditor = editorRef.current;
      if (useMarkdownSourceEditor || !isEditorReady(currentEditor) || !richSnapshotIsCurrent(snapshot)) return false;
      const content = getRichTextAiSelectionReplacement(placement === "after" && snapshot.isInline ? ` ${body}` : body, snapshot.isInline);
      const range = placement === "replace" ? { from: snapshot.from, to: snapshot.to } : snapshot.to;
      return currentEditor.chain().focus().insertContentAt(range, content).run();
    };
    return {
      noteMarkdown: () => getCurrentMarkdownForAi(),
      replaceNote: (markdown) => {
        const currentEditor = editorRef.current;
        if (useMarkdownSourceEditor) setMarkdownSource(markdown);
        else if (isEditorReady(currentEditor)) currentEditor.commands.setContent(markdownToDoc(markdown));
        else return false;
        markDirty();
        return true;
      },
      appendToNote: (markdown) => {
        const body = markdown.trim();
        if (!body) return false;
        const currentEditor = editorRef.current;
        if (useMarkdownSourceEditor) {
          setMarkdownSource((current) => `${current.trimEnd()}${current.trim() ? "\n\n" : ""}${body}\n`);
        } else if (isEditorReady(currentEditor)) {
          currentEditor.chain().focus().insertContentAt(currentEditor.state.doc.content.size, getRichTextAiSelectionReplacement(body, false)).run();
        } else {
          return false;
        }
        markDirty();
        return true;
      },
      replaceSelection: (snapshot, markdown) => applyAtSelection(snapshot, markdown, "replace"),
      insertAfterSelection: (snapshot, markdown) => applyAtSelection(snapshot, markdown, "after"),
      currentSelection: () => {
        if (useMarkdownSourceEditor) {
          const sourceEditor = markdownSourceEditorRef.current;
          if (!sourceEditor) return null;
          const selection = sourceEditor.getSelection();
          const text = sourceEditor.sliceText(selection.from, selection.to);
          if (!text.trim() || selection.to <= selection.from) return null;
          return {
            text, from: selection.from, to: selection.to, isInline: true, mode: "markdown",
            documentHash: hashAiDraftSource(sourceEditor.sliceText(0, sourceEditor.getDocumentLength())),
          };
        }
        const currentEditor = editorRef.current;
        if (!isEditorReady(currentEditor)) return null;
        const context = getRichTextAiSelectionContext(currentEditor.state.doc, currentEditor.state.selection);
        if (!context?.contentMarkdown.trim()) return null;
        return {
          text: context.contentMarkdown,
          from: context.from,
          to: context.to,
          isInline: context.isInline,
          mode: "rich",
          documentHash: hashAiDraftSource(getAiDocumentFingerprint(currentEditor.state.doc.toJSON())),
        };
      },
    };
  }, [effectiveReadOnly, getCurrentMarkdownForAi, markDirty, setMarkdownSource, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const syncMarkdownAiMenu = useCallback(() => {
    if (!useMarkdownSourceEditor || effectiveReadOnly || useMobilePlainTextEditor || !readAiSelectionMenuPreference()) {
      setMarkdownAiMenu((current) => current ? null : current);
      return;
    }
    const sourceEditor = markdownSourceEditorRef.current;
    const anchor = markdownMenuAnchorRef.current;
    if (!sourceEditor || !anchor) {
      setMarkdownAiMenu((current) => current ? null : current);
      return;
    }
    const selection = sourceEditor.getSelection();
    const text = sourceEditor.sliceText(selection.from, selection.to);
    const coords = text.trim() ? sourceEditor.getSelectionCoordinates() : null;
    if (!coords) {
      setMarkdownAiMenu((current) => current ? null : current);
      return;
    }
    const bounds = anchor.getBoundingClientRect();
    const above = coords.top - bounds.top;
    const left = Math.min(
      Math.max(0, coords.left - bounds.left),
      Math.max(0, bounds.width - 196),
    );
    const next = {
      top: above < 48 ? coords.bottom - bounds.top + 8 : above,
      left,
      below: above < 48,
    };
    setMarkdownAiMenu((current) => (
      current && current.top === next.top && current.left === next.left && current.below === next.below
        ? current
        : next
    ));
  }, [effectiveReadOnly, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  useEffect(() => {
    if (!useMarkdownSourceEditor) {
      setMarkdownAiMenu(null);
      return;
    }
    let scroller: HTMLElement | null = null;
    const bind = () => {
      const next = markdownSourceEditorRef.current?.getScrollContainer() ?? null;
      if (next === scroller) return;
      scroller?.removeEventListener("scroll", syncMarkdownAiMenu);
      scroller = next;
      scroller?.addEventListener("scroll", syncMarkdownAiMenu, { passive: true });
    };
    bind();
    const timer = window.setInterval(() => {
      bind();
      if (scroller) window.clearInterval(timer);
    }, 200);
    window.addEventListener("resize", syncMarkdownAiMenu);
    window.addEventListener(AI_SELECTION_MENU_CHANGED_EVENT, syncMarkdownAiMenu);
    return () => {
      window.clearInterval(timer);
      scroller?.removeEventListener("scroll", syncMarkdownAiMenu);
      window.removeEventListener("resize", syncMarkdownAiMenu);
      window.removeEventListener(AI_SELECTION_MENU_CHANGED_EVENT, syncMarkdownAiMenu);
    };
  }, [memo?.id, syncMarkdownAiMenu, useMarkdownSourceEditor]);

  const getCurrentContentJson = useCallback((): TiptapDoc | null => {
    if (useMobilePlainTextEditor) {
      return markdownToDoc(getMobilePlainTextValue());
    }

    if (useMarkdownSourceEditor) {
      return resolveMarkdownModeContent(
        markdownModeSnapshotRef.current,
        memoRef.current?.id,
        markdownSource,
      );
    }

    const currentEditor = editorRef.current;
    if (!isEditorReady(currentEditor)) {
      return null;
    }

    return normalizeImageGalleries(currentEditor.getJSON() as TiptapDoc);
  }, [getMobilePlainTextValue, markdownSource, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const characterCount = useMemo(() => {
    const contentJson = getCurrentContentJson()
      ?? (memo ? resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown) : null);

    return countMemoCharacters(contentJson);
  }, [dirtyVersion, editorContentVersion, getCurrentContentJson, memo]);

  const currentSnapshot = useCallback(() => {
    const contentJson = getCurrentContentJson();
    if (!contentJson) {
      return null;
    }

    return JSON.stringify({
      memoId: fieldsMemoId,
      title,
      tagsText,
      contentJson,
    });
  }, [fieldsMemoId, getCurrentContentJson, tagsText, title]);

  useEffect(() => {
    const handleLocalDatabaseInterrupted = () => {
      const currentMemo = memoRef.current;
      const contentJson = getCurrentContentJson();
      if (currentMemo && contentJson && !currentMemo.isDeleted &&
        getWritableEditorMemoFields(memoFields, currentMemo.id, hydratedMemoIdRef.current, hydratingRef.current)) {
        persistEmergencyDraft({
          memoId: currentMemo.id,
          expectedRevision: currentMemo.revision,
          title,
          tagsText,
          contentJson,
          updatedAt: new Date().toISOString(),
        });
        setHasUnsavedChanges(true);
      }
      setStorageSaveError(true);
      setSaveConflictInfo(null);
      setSaveState("error");
    };

    window.addEventListener(LOCAL_DATABASE_INTERRUPTED_EVENT, handleLocalDatabaseInterrupted);
    return () => window.removeEventListener(LOCAL_DATABASE_INTERRUPTED_EVENT, handleLocalDatabaseInterrupted);
  }, [getCurrentContentJson, memoFields, setHasUnsavedChanges, setSaveConflictInfo, setSaveState, tagsText, title]);

  useEffect(() => {
    const currentEditor = editorRef.current;
    let cancelled = false;

    if (!memo) {
      memoRef.current = null;
      editSessionRef.current = null;
      hydratedMemoIdRef.current = null;
      appliedEditorSourceKeyRef.current = null;
      resetMarkdownMode();
      setHydratedEditorMemoId(null);
      editingMemoIdRef.current = null;
      setHasUnsavedChanges(false);
      setMemoFields({ memoId: null, title: "", tagsText: "" });
      setMobilePlainText("");
      setMobilePlainTextElementValue(mobileTextAreaRef.current, "");
      setSaveState("idle");
      setStorageSaveError(false);
      if (isEditorReady(currentEditor)) {
        releaseEditorMedia(currentEditor);
        currentEditor.commands.clearContent();
      }
      return;
    }

    const previousMemo = memoRef.current;
    const sameMemo = editingMemoIdRef.current === memo.id;

    if (!sameMemo) {
      hydratedMemoIdRef.current = null;
      editSessionRef.current = null;
      appliedEditorSourceKeyRef.current = null;
      clearMarkdownSnapshot();
      const immediateDraft = resolveEditorDraftState({ memo, draft: null, queuedUpdate: null });
      editingMemoIdRef.current = memo.id;
      setImagePreview(null);
      setHasUnsavedChanges(false);
      setSaveState("idle");
      setSaveConflictInfo(null);
      setMemoFields({ memoId: memo.id, title: immediateDraft.title, tagsText: immediateDraft.tagsText });
      setMobilePlainText(immediateDraft.contentMarkdown);
      setMobilePlainTextElementValue(mobileTextAreaRef.current, immediateDraft.contentMarkdown);
      hydrateMarkdownSource(memo.id, immediateDraft.contentJson, immediateDraft.contentMarkdown);
      if (isEditorReady(currentEditor)) {
        try {
          resetEditorDocument(currentEditor, immediateDraft.contentJson);
        } catch (err) {
          console.error("Failed to reset TipTap document, falling back to setContent:", err);
          currentEditor.commands.setContent(immediateDraft.contentJson);
        }
      }
      appliedEditorSourceKeyRef.current = immediateDraft.sourceKey;
      hydratedMemoIdRef.current = memo.id;
      setHydratedEditorMemoId(memo.id);
    }

    // While the user still has unsaved keystrokes, ignore memo prop churn entirely
    // unless the incoming snapshot is strictly fresher (e.g. another device).
    if (sameMemo && hasUnsavedChangesRef.current && !memo.isDeleted) {
      if (previousMemo && shouldAcceptRemoteMemoDetail(previousMemo, memo)) {
        memoRef.current = memo;
      }
      return;
    }

    // After local autosave clears dirty, reject stale remote props that would
    // call setContent and roll the document back (cursor jump / deleted text returns).
    if (
      sameMemo &&
      !memo.isDeleted &&
      previousMemo &&
      previousMemo.id === memo.id &&
      !shouldAcceptRemoteMemoDetail(previousMemo, memo)
    ) {
      return;
    }

    // Same memo already on screen and the query only re-emitted an equivalent
    // snapshot (common when switching away/back triggers a detail refetch).
    // Refresh the edit session quietly — never touch document or selection.
    if (
      sameMemo &&
      !memo.isDeleted &&
      hydratedMemoIdRef.current === memo.id &&
      previousMemo &&
      previousMemo.id === memo.id &&
      previousMemo.revision === memo.revision &&
      previousMemo.updatedAt === memo.updatedAt &&
      previousMemo.contentHash === memo.contentHash &&
      previousMemo.title === memo.title &&
      previousMemo.tags.length === memo.tags.length &&
      previousMemo.tags.every((tag, index) => tag === memo.tags[index])
    ) {
      memoRef.current = memo;
      if (!requiresLocalEditSession(memo)) {
        void api.createMemoEditSession(memo.id).then((response) => {
          if (cancelled || editingMemoIdRef.current !== memo.id) return;
          editSessionRef.current = response.editSession;
        }).catch(() => {
          // Keep the previous session; the next save can open a new one.
        });
      }
      return;
    }

    memoRef.current = memo;

    void (async () => {
      let [indexedDbDraft, queuedUpdate] = memo.isDeleted
        ? [null, null]
        : await Promise.all([
            localDb.drafts.get(memo.id),
            localDb.syncQueue.get(getMemoUpdateQueueId(memo.id)),
          ]);
      let draft = selectNewestLocalDraft(indexedDbDraft, readEmergencyDraft(memo.id));

      if (cancelled) {
        return;
      }

      const queuedPayload = queuedUpdate?.kind === "memo.update"
        ? queuedUpdate.payload as MemoUpdateSyncPayload
        : null;
      if (
        isDesktopResourceRuntime()
        && (
          contentReferencesStagedResourceUrl(draft?.contentJson)
          || contentReferencesStagedResourceUrl(queuedPayload?.contentJson)
          || contentReferencesStagedResourceUrl(queuedPayload?.contentMarkdown)
        )
      ) {
        const [listed, staged] = await Promise.all([
          repository.listResources().catch(() => ({ resources: [] as Array<{ memoId?: string; url: string; filename?: string | null; kind?: string | null }> })),
          window.edgeeverDesktop?.listStagedResources?.().catch(() => []) ?? Promise.resolve([]),
        ]);
        if (cancelled) return;
        const liveStagedIds = new Set((staged ?? []).filter((item) => item.memoId === memo.id).map((item) => item.id));
        const memoResources = listed.resources.filter((resource) => resource.memoId === memo.id);
        if (draft && contentReferencesStagedResourceUrl(draft.contentJson)) {
          draft = {
            ...draft,
            contentJson: repairTiptapStagedResourceUrls(draft.contentJson, memoResources, liveStagedIds),
          };
        }
        if (queuedUpdate && queuedPayload) {
          const repairedQueue = repairMemoStagedResourceUrls({
            contentJson: queuedPayload.contentJson,
            contentMarkdown: queuedPayload.contentMarkdown,
          }, memoResources, liveStagedIds);
          queuedUpdate = {
            ...queuedUpdate,
            payload: {
              ...queuedPayload,
              contentJson: repairedQueue.contentJson ?? queuedPayload.contentJson,
              contentMarkdown: repairedQueue.contentMarkdown,
            },
          };
        }
      }

      if (queuedUpdate && isMemoUpdateAlreadyApplied(memo, queuedUpdate)) {
        await Promise.all([
          localDb.syncQueue.delete(queuedUpdate.id),
          localDb.drafts.delete(memo.id),
        ]);
        removeEmergencyDraft(memo.id);
        draft = null;
        queuedUpdate = undefined;
      }

      const resolvedDraft = resolveEditorDraftState({ memo, draft, queuedUpdate });
      if (draft && !queuedUpdate && resolvedDraft.source === "memo") {
        await localDb.drafts.delete(memo.id);
        removeEmergencyDraft(memo.id);
      }
      // Draft cleanup is async; the selected memo may have changed meanwhile.
      if (cancelled || editingMemoIdRef.current !== memo.id) return;
      const {
        title: nextTitle,
        tagsText: nextTagsText,
        contentJson: nextContent,
        contentMarkdown: nextMarkdown,
        hasUnsavedChanges: nextHasUnsavedChanges,
        sourceKey,
      } = resolvedDraft;

      const alreadyHydratedSameMemo = sameMemo && hydratedMemoIdRef.current === memo.id;
      const currentEditorDocument = isEditorReady(currentEditor)
        ? currentEditor.getJSON() as TiptapDoc
        : null;
      const shouldReplaceDocument = shouldReplaceEditorDocument(currentEditorDocument, nextContent);
      const editorMarkdownMatches = Boolean(
        alreadyHydratedSameMemo &&
        currentEditorDocument &&
        docToMarkdown(currentEditorDocument) === nextMarkdown &&
        title === nextTitle &&
        tagsText === nextTagsText
      );
      const sourceAlreadyApplied = appliedEditorSourceKeyRef.current === sourceKey;

      // Skip a full document replace when content already matches — setContent
      // always resets the selection and feels like a line jump / jump-to-end.
      if (sourceAlreadyApplied || editorMarkdownMatches) {
        editingMemoIdRef.current = memo.id;
        appliedEditorSourceKeyRef.current = sourceKey;
        if (queuedUpdate) {
          const nextState = syncStatusToSaveState(queuedUpdate.status);
          setSaveState(nextState);
          setSaveConflictInfo(nextState === "conflict" ? getMemoSaveConflictInfoFromQueueItem(queuedUpdate) : null);
        }
        if (requiresLocalEditSession(memo)) {
          editSessionRef.current = editSessionRef.current ?? createLocalEditSession(memo);
        } else {
          void api.createMemoEditSession(memo.id).then((response) => {
            if (cancelled || editingMemoIdRef.current !== memo.id) return;
            editSessionRef.current = response.editSession;
          }).catch(() => {
            // Keep any previous session for this memo.
          });
        }
        return;
      }

      const previousSelection = alreadyHydratedSameMemo && isEditorReady(currentEditor)
        ? {
            from: currentEditor.state.selection.from,
            to: currentEditor.state.selection.to,
          }
        : null;

      hydratingRef.current = true;
      editingMemoIdRef.current = memo.id;
      if (nextHasUnsavedChanges) {
        // A recovered draft is a real save request, not merely a label state.
        // Incrementing dirtyVersion guarantees the autosave effect is armed
        // after the editor and local edit session finish hydrating.
        markDirtyStatus();
      } else {
        setHasUnsavedChanges(false);
      }
      if (queuedUpdate) {
        const nextState = syncStatusToSaveState(queuedUpdate.status);
        setSaveState(nextState);
        setSaveConflictInfo(nextState === "conflict" ? getMemoSaveConflictInfoFromQueueItem(queuedUpdate) : null);
      } else {
        setSaveState("idle");
        setSaveConflictInfo(null);
      }
      setMemoFields({ memoId: memo.id, title: nextTitle, tagsText: nextTagsText });
      setMobilePlainText(nextMarkdown);
      const keptLiveMarkdown = hydrateMarkdownSource(memo.id, nextContent, nextMarkdown);
      setMobilePlainTextElementValue(mobileTextAreaRef.current, nextMarkdown);

      if (isEditorReady(currentEditor) && shouldReplaceDocument && !keptLiveMarkdown) {
        try {
          if (sameMemo) {
            currentEditor.commands.setContent(nextContent);
          } else {
            resetEditorDocument(currentEditor, nextContent);
          }
        } catch (err) {
          console.error("Failed to set TipTap contentJson, falling back to markdownToDoc:", err);
          releaseEditorMedia(currentEditor);
          currentEditor.commands.setContent(markdownToDoc(nextMarkdown));
        }

        // Re-applying content on an already-open note (e.g. draft vs server)
        // must not yank the caret to the document end.
        if (previousSelection) {
          const maxPos = currentEditor.state.doc.content.size;
          const from = Math.max(1, Math.min(previousSelection.from, maxPos));
          const to = Math.max(1, Math.min(previousSelection.to, maxPos));
          currentEditor.commands.setTextSelection({ from, to });
        }
      }

      appliedEditorSourceKeyRef.current = sourceKey;
      hydratedMemoIdRef.current = memo.id;
      setHydratedEditorMemoId(memo.id);

      if (requiresLocalEditSession(memo)) {
        editSessionRef.current = createLocalEditSession(memo);
      } else {
        // Do not block first paint / caret on the edit-session network round-trip.
        void api.createMemoEditSession(memo.id).then((response) => {
          if (cancelled || editingMemoIdRef.current !== memo.id) return;
          editSessionRef.current = response.editSession;
        }).catch(() => {
          if (cancelled || editingMemoIdRef.current !== memo.id) return;
          editSessionRef.current = createLocalEditSession(memo);
        });
      }

      window.setTimeout(() => {
        hydratingRef.current = false;
      }, 0);
    })();

    return () => {
      cancelled = true;
    };
    // title/tagsText are read only for same-content skip detection; re-running on
    // every keystroke would re-hydrate the editor while the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [isTrashView, memo, editor]);

  useEffect(() => {
    if (!useMobilePlainTextEditor) {
      return;
    }

    if (isEditorReady(editor)) {
      const nextMarkdown = docToMarkdown(editor.getJSON() as TiptapDoc);
      setMobilePlainText(nextMarkdown);
      setMobilePlainTextElementValue(mobileTextAreaRef.current, nextMarkdown);
      return;
    }

    if (memo) {
      const nextMarkdown = docToMarkdown(resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown));
      setMobilePlainText(nextMarkdown);
      setMobilePlainTextElementValue(mobileTextAreaRef.current, nextMarkdown);
    }
  }, [editor, memo?.id, useMobilePlainTextEditor]);

  useEffect(() => {
    if (isEditorReady(editor)) {
      editor.setEditable(Boolean(
        memo
        && !effectiveReadOnly
        && isEditorInstanceHydratedForMemo(
          editorInstanceMemoIdentityRef.current,
          hydratedEditorMemoId,
          memo.id,
        )
      ));
    }
  }, [editor, effectiveReadOnly, hydratedEditorMemoId, memo]);

  useEffect(() => {
    if (!isEditorReady(editor)) {
      window.edgeeverDesktop?.setRichTextHeadingShortcutActive?.(false);
      return;
    }

    const syncHeadingShortcutTarget = () => {
      const surface = headingShortcutSurfaceRef.current;
      const active = editor.isEditable
        && editor.isFocused
        && !surface.markdown
        && !surface.plainText;
      window.edgeeverDesktop?.setRichTextHeadingShortcutActive?.(active);
    };
    editor.on("focus", syncHeadingShortcutTarget);
    editor.on("blur", syncHeadingShortcutTarget);
    syncHeadingShortcutTarget();
    return () => {
      editor.off("focus", syncHeadingShortcutTarget);
      editor.off("blur", syncHeadingShortcutTarget);
      window.edgeeverDesktop?.setRichTextHeadingShortcutActive?.(false);
    };
  }, [editor, effectiveReadOnly, hydratedEditorMemoId, memo, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  useEffect(() => {
    const unsubscribe = window.edgeeverDesktop?.onHeadingShortcut?.((level) => {
      if (level !== 0) return;
      const surface = headingShortcutSurfaceRef.current;
      if (surface.markdown || surface.plainText) return;
      const current = editorRef.current;
      if (!current || current.isDestroyed || !current.isEditable || !current.isFocused) return;
      let editorView;
      try {
        editorView = current.view;
      } catch {
        return;
      }
      if (!editorView.editable) return;
      applyHeadingLevelShortcut(current.state, editorView.dispatch, 0);
    });
    return () => unsubscribe?.();
  }, []);

  useEffect(() => {
    if (!isEditorReady(editor) || !memo) {
      return;
    }

    let previousProperties = getFrontMatterSource(editor.getJSON() as TiptapDoc);
    const persistDraft = () => {
      const source = getFrontMatterSource(editor.getJSON() as TiptapDoc);
      if (source !== previousProperties) applyPropertyFields(source);
      previousProperties = source;
      if (hydratingRef.current || memoRef.current?.isDeleted) {
        return;
      }
      persistCurrentDraft();
      markDirty();
    };

    editor.on("update", persistDraft);
    return () => {
      editor.off("update", persistDraft);
    };
  }, [applyPropertyFields, editor, markDirty, memo, persistCurrentDraft]);

  useEffect(() => {
    const advanceMemoSyncBase = (syncedMemo: MemoDetail | null | undefined) => {
      const currentMemo = memoRef.current;
      if (!syncedMemo || currentMemo?.id !== syncedMemo.id || syncedMemo.revision < currentMemo.revision) {
        return;
      }

      // Keep the live document, title, and tags intact while moving its
      // concurrency base to the revision acknowledged for this device.
      memoRef.current = {
        ...currentMemo,
        revision: syncedMemo.revision,
        contentHash: syncedMemo.contentHash,
        updatedAt: syncedMemo.updatedAt,
      };
      if (editSessionRef.current?.memoId === syncedMemo.id) {
        editSessionRef.current = {
          ...editSessionRef.current,
          baseRevision: syncedMemo.revision,
          baseContentHash: syncedMemo.contentHash,
        };
      }
    };

    const handleMemoSyncAcknowledged = (event: Event) => {
      advanceMemoSyncBase((event as CustomEvent<MemoDetail>).detail);
    };

    const handleSyncCompleted = (event: Event) => {
      const result = (event as CustomEvent<{
        failed?: number;
        conflicted?: number;
        syncedMemos?: ReadonlyMap<string, MemoDetail>;
      }>).detail;
      const memoId = memoRef.current?.id;

      const syncedMemo = memoId ? result?.syncedMemos?.get(memoId) : null;
      advanceMemoSyncBase(syncedMemo);

      // A newly created note keeps a local ID until its create request has
      // been acknowledged and remapped. A different queue item completing
      // must not make that note claim it is already synced.
      if (!memoId || isLocalMemoId(memoId)) {
        return;
      }

      if (memoId && (result?.conflicted ?? 0) > 0) {
        void localDb.syncQueue.get(getMemoUpdateQueueId(memoId)).then((item) => {
          if (!item || item.status !== "conflict" || memoRef.current?.id !== memoId) {
            return;
          }
          setSaveState("conflict");
          setSaveConflictInfo(getMemoSaveConflictInfoFromQueueItem(item));
        });
        return;
      }

      if ((result?.failed ?? 0) > 0 || hasUnsavedChangesRef.current) {
        return;
      }

      // Sync runs are workspace-wide. Confirm that this memo has no successor
      // request left in the outbox before changing its per-note status.
      void localDb.syncQueue.where("memoId").equals(memoId).first().then((item) => {
        if (item || memoRef.current?.id !== memoId || hasUnsavedChangesRef.current) {
          return;
        }
        setSaveState((current) => {
          if (current !== "queued") {
            return current;
          }
          setSaveConflictInfo(null);
          return "saved";
        });
      });
    };

    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, handleMemoSyncAcknowledged);
    window.addEventListener("edgeever:sync-completed", handleSyncCompleted);
    return () => {
      window.removeEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, handleMemoSyncAcknowledged);
      window.removeEventListener("edgeever:sync-completed", handleSyncCompleted);
    };
  }, []);

  const handleMarkdownSourceChange = useCallback((value: string) => {
    if (revertingUnsafeMarkdownRef.current) return;
    const previousProperties = splitMarkdownFrontMatter(getMarkdownSource())?.source ?? null;
    if (!setMarkdownSource(value)) {
      revertingUnsafeMarkdownRef.current = true;
      try {
        markdownSourceEditorRef.current?.replaceDocument(getMarkdownSource());
      } finally {
        revertingUnsafeMarkdownRef.current = false;
      }
      return;
    }
    const properties = splitMarkdownFrontMatter(value)?.source ?? null;
    if (properties !== previousProperties) applyPropertyFields(properties);
    markDirty();
  }, [applyPropertyFields, getMarkdownSource, markDirty, setMarkdownSource]);

  const {
    handleCopyToWeChat,
    handleExportHtml,
    handleExportMarkdown,
    handleExportPdf,
    handleOpenImageShare,
    handleSaveAsTemplate,
    imageShareOpen,
    imageShareSource,
    setImageShareOpen,
    setShareOpen,
    shareOpen,
    wechatCopyState,
    wechatCopyError,
  } = useEditorDocumentActions({
    canShareMemo: Boolean(memo && !readOnly),
    documentActionRequest,
    editor,
    effectiveReadOnly,
    getMobilePlainTextValue,
    hydratedEditorMemoId,
    markdownSource,
    memo,
    noteProse,
    notebookName: notebookName ?? "",
    onDocumentActionConsumed,
    onSaveAsTemplate,
    tagsText,
    title,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  });

  const handleCopyMemoId = useCallback(async () => {
    if (!memo || isLocalMemoId(memo.id)) {
      return;
    }
    const copied = await copyTextToClipboard(memo.id);
    setMemoIdCopyNotice({ status: copied ? "copied" : "error", id: memo.id });
    window.setTimeout(() => setMemoIdCopyNotice(null), copied ? 2200 : 3000);
  }, [memo]);

  useEffect(() => {
    const persistBeforeSuspend = () => {
      if (hasUnsavedChangesRef.current) {
        void persistCurrentDraft(title, tagsText, getMobilePlainTextValue());
      }
    };
    const persistWhenHidden = () => {
      if (document.visibilityState === "hidden") {
        persistBeforeSuspend();
      }
    };

    window.addEventListener("pagehide", persistBeforeSuspend);
    document.addEventListener("visibilitychange", persistWhenHidden);
    const stopHibernatePrepare = window.edgeeverDesktop?.onHibernatePrepare?.(async () => {
      await persistCurrentDraft(title, tagsText, getMobilePlainTextValue());
    });

    return () => {
      window.removeEventListener("pagehide", persistBeforeSuspend);
      document.removeEventListener("visibilitychange", persistWhenHidden);
      stopHibernatePrepare?.();
    };
  }, [getMobilePlainTextValue, persistCurrentDraft, tagsText, title]);

  const saveMutation = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const currentMemo = memoRef.current;
      if (useMarkdownSourceEditor && analyzeMarkdownModeContent(
        markdownModeSnapshotRef.current,
        currentMemo?.id,
        markdownSource,
      ).hasUnsafeRichTableEdit) {
        setRichTableEditBlocked(true);
        throw new Error("Rich table cell cannot be safely converted from Markdown");
      }
      const contentJson = getCurrentContentJson();
      const editSession = editSessionRef.current;
      const writableFields = getWritableEditorMemoFields(
        memoFields,
        currentMemo?.id ?? null,
        hydratedMemoIdRef.current,
        hydratingRef.current,
      );

      if (!currentMemo || !contentJson || !editSession || editSession.memoId !== currentMemo.id ||
        !writableFields) {
        throw new Error("No memo selected");
      }

      if (currentMemo.isDeleted) {
        throw new Error("Deleted memos are read-only");
      }

      const snapshot = currentSnapshot();
      if (!snapshot) {
        throw new Error("Editor is not ready");
      }

      const payload: MemoUpdateSyncPayload = {
        memoId: currentMemo.id,
        expectedRevision: currentMemo.revision,
        expectedContentHash: currentMemo.contentHash,
        editSessionId: editSession.id,
        title: writableFields.title,
        contentJson,
        contentMarkdown: useMarkdownSourceEditor ? markdownSource : undefined,
        tags: parseTagsText(writableFields.tagsText),
      };
      persistEmergencyDraft({
        memoId: currentMemo.id,
        expectedRevision: currentMemo.revision,
        title: writableFields.title,
        tagsText: writableFields.tagsText,
        contentJson,
        updatedAt: new Date().toISOString(),
      });
      const { memo: localMemo } = await repository.updateMemo(currentMemo, payload);
      return { memo: localMemo, snapshot, queued: true };
    },
    onMutate: () => {
      setStorageSaveError(false);
      setSaveState("saving");
    },
    onSuccess: async ({ memo: savedMemo, snapshot, queued }) => {
      removeEmergencyDraft(savedMemo.id);
      // A previous note's save may finish after the user switches notes.
      // Update its cache, but leave the active editor and save state alone.
      if (memoRef.current?.id !== savedMemo.id) {
        await onSaved(savedMemo);
        return;
      }
      setStorageSaveError(false);
      memoRef.current = savedMemo;
      const currentEditSession = editSessionRef.current;
      if (currentEditSession?.memoId === savedMemo.id) {
        editSessionRef.current = {
          ...currentEditSession,
          baseRevision: savedMemo.revision,
          baseContentHash: savedMemo.contentHash,
        };
      }

      if (useMobilePlainTextEditor && isEditorReady(editorRef.current)) {
        hydratingRef.current = true;
        try {
          editorRef.current.commands.setContent(savedMemo.contentJson);
        } catch (err) {
          console.error("Failed to update mobile editor contentJson, falling back to markdownToDoc:", err);
          editorRef.current.commands.setContent(markdownToDoc(savedMemo.contentMarkdown ?? ""));
        }
        window.setTimeout(() => {
          hydratingRef.current = false;
        }, 0);
      }

      await onSaved(savedMemo);
      if (memoRef.current?.id !== savedMemo.id) return;

      if (currentSnapshot() === snapshot) {
        setMobilePlainText(docToMarkdown(savedMemo.contentJson));
        setHasUnsavedChanges(false);
        void localDb.drafts.delete(savedMemo.id).catch(() => undefined);
        setSaveConflictInfo(null);
        setSaveState(queued ? "queued" : "saved");
        if (!queued) {
          void queryClient.invalidateQueries({ queryKey: ["memo-connector-links", savedMemo.id] });
          window.setTimeout(() => setSaveState("idle"), 1400);
        }
        return;
      }

      persistCurrentDraft();
      setHasUnsavedChanges(true);
      setSaveConflictInfo(null);
      setSaveState("idle");
    },
    onError: async (error) => {
      const failure = classifyEditorSaveFailure(error);
      if (failure.kind === "storage") {
        setStorageSaveError(true);
        setSaveConflictInfo(null);
        setSaveState("error");
        return;
      }
      setStorageSaveError(false);

      if (failure.kind === "conflict") {
        setSaveConflictInfo(failure.conflict);
        setSaveState("conflict");
        return;
      }

      if (failure.kind === "queue") {
        await queueMemoUpdate(failure.payload);
        await localDb.drafts.put({
          memoId: failure.payload.memoId,
          title: failure.payload.title,
          tagsText: failure.tagsText,
          contentJson: failure.payload.contentJson,
          updatedAt: new Date().toISOString(),
        });
        removeEmergencyDraft(failure.payload.memoId);

        setHasUnsavedChanges(false);
        setSaveConflictInfo(null);
        setSaveState("queued");
        return;
      }

      setSaveConflictInfo(null);
      setSaveErrorReasonKey(failure.reasonKey);
      setSaveState("error");
    },
  });

  const pluginEditorMemoId = memo?.id ?? null;
  useEffect(() => {
    if (!editor || !pluginEditorMemoId || effectiveReadOnly || hydratedEditorMemoId !== pluginEditorMemoId) {
      return;
    }

    const adapter: PluginEditorAdapter = {
      getSelection: () => {
        const { selection, doc } = editor.state;
        const context = getRichTextAiSelectionContext(doc, selection);
        return {
          noteId: pluginEditorMemoId,
          from: selection.from,
          to: selection.to,
          empty: selection.empty,
          text: doc.textBetween(selection.from, selection.to, "\n"),
          contentMarkdown: context?.contentMarkdown ?? "",
        };
      },
      getDocument: () => ({
        noteId: pluginEditorMemoId,
        contentMarkdown: isMarkdownMode
          ? markdownSource
          : docToMarkdown(editor.getJSON() as TiptapDoc),
        hasUnsavedChanges: hasUnsavedChanges || saveMutation.isPending,
      }),
      replaceDocument: (contentMarkdown) => {
        if (isMarkdownMode) setMarkdownSource(contentMarkdown);
        else editor.commands.setContent(markdownToDoc(contentMarkdown));
        markDirty();
      },
      insertEmbed: (embed) => {
        const attributes = {
          id: embed.id,
          pluginId: embed.pluginId,
          type: embed.type,
          resourceId: embed.resourceId,
          previewResourceId: embed.previewResourceId,
          title: embed.title,
          dataJson: JSON.stringify(embed.data),
        };
        if (isMarkdownMode) {
          setMarkdownSource((current) => `${current.trimEnd()}${current.trim() ? "\n\n" : ""}${pluginEmbedToMarkdown(attributes)}\n`);
        } else {
          editor.chain().focus().insertContent({ type: PLUGIN_EMBED_NODE_TYPE, attrs: attributes }).run();
        }
        markDirty();
      },
      replaceSelection: (contentMarkdown) => {
        const { selection, doc } = editor.state;
        const context = getRichTextAiSelectionContext(doc, selection);
        const content = getRichTextAiSelectionReplacement(contentMarkdown, context?.isInline ?? true);
        editor.chain().focus().insertContentAt({ from: selection.from, to: selection.to }, content).run();
      },
      insertAtCursor: (contentMarkdown) => {
        const content = getRichTextAiSelectionReplacement(contentMarkdown, true);
        editor.chain().focus().insertContent(content).run();
      },
    };
    return pluginHost.setEditorAdapter(adapter);
  }, [editor, effectiveReadOnly, hasUnsavedChanges, hydratedEditorMemoId, isMarkdownMode, markdownSource, markDirty, pluginEditorMemoId, pluginHost, saveMutation.isPending]);
  // useMutation returns a new result object on every render. Depending on the
  // whole object makes autosave timers restart during unrelated renders and
  // can starve a recovered draft indefinitely. These members are stable (or
  // primitive) and are safe effect dependencies.
  const mutateSave = saveMutation.mutate;
  const mutateSaveAsync = saveMutation.mutateAsync;
  const saveMutationPending = saveMutation.isPending;
  const saveMutationPendingRef = useRef(saveMutationPending);
  saveMutationPendingRef.current = saveMutationPending;

  // Used before the note moves to another window or its window closes: wait
  // for a save in flight, then save what is left. A conflict or storage error
  // reports false so the caller keeps the note where it is.
  const savePendingEdits = async () => {
    if (!memoRef.current || memoRef.current.isDeleted) return true;
    persistCurrentDraft();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      for (let waited = 0; saveMutationPendingRef.current && waited < 15_000; waited += 50) {
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      if (saveMutationPendingRef.current) return false;
      if (!hasUnsavedChangesRef.current) return true;
      try {
        // Storage that stops answering must surface as a failed handover, not a hang.
        const saved = await Promise.race([
          mutateSaveAsync().then(() => true),
          new Promise<false>((resolve) => window.setTimeout(() => resolve(false), 15_000)),
        ]);
        if (!saved) return false;
      } catch {
        return !hasUnsavedChangesRef.current;
      }
    }
    return !hasUnsavedChangesRef.current;
  };
  const savePendingEditsRef = useRef(savePendingEdits);
  savePendingEditsRef.current = savePendingEdits;
  useEffect(() => {
    if (!onRegisterPendingSave) return;
    onRegisterPendingSave(() => savePendingEditsRef.current());
    return () => onRegisterPendingSave(null);
  }, [onRegisterPendingSave]);

  const [connectorPushOpen, setConnectorPushOpen] = useState(false);
  const memoConnectorLinksQuery = useQuery({
    queryKey: ["memo-connector-links", memo?.id],
    queryFn: () => api.listMemoConnectorLinks(memo!.id),
    enabled: Boolean(memo?.id && !isLocalMemoId(memo.id) && !readOnly),
    staleTime: 30_000,
    retry: false,
  });
  const memoConnectorLinks = memoConnectorLinksQuery.data?.links ?? [];
  const primaryConnectorLink = useMemo(
    () => memoConnectorLinks.find((link) => link.syncState === "conflict" || link.syncState === "error")
      ?? memoConnectorLinks.find((link) => link.hasLocalChanges)
      ?? memoConnectorLinks[0]
      ?? null,
    [memoConnectorLinks],
  );
  const connectorHasConflict = memoConnectorLinks.some((link) => link.syncState === "conflict" || link.syncState === "error");
  const connectorHasLocalChanges = hasUnsavedChanges || memoConnectorLinks.some((link) => link.hasLocalChanges);
  const connectorLinkNames = useMemo(
    () =>
      memoConnectorLinks
        .map((link) => link.connectorName || formatConnectorProviderShortName(link.providerId, t))
        .filter((name, index, list) => Boolean(name) && list.indexOf(name) === index)
        .join(" / "),
    [memoConnectorLinks, t],
  );
  const connectorStatusTooltip = connectorHasConflict
    ? t("connectors.pushDialog.headerConflictTooltip")
    : connectorHasLocalChanges
      ? t("connectors.pushDialog.headerDirtyTooltip")
      : t("connectors.pushDialog.headerSyncedTooltip");
  const connectorButtonTooltip = connectorLinkNames
    ? `${connectorLinkNames} · ${connectorStatusTooltip}`
    : connectorStatusTooltip;
  const editorShortcutBlocked = Boolean(
    historyOpen ||
      shareOpen ||
      connectorPushOpen ||
      mobileNotebookSheetOpen ||
      noteLinkPickerOpen ||
      externalLinkDialogOpen ||
      resourceDialog ||
      imagePreview
  );

  useEffect(() => {
    if (handledAiAssistantOpenTokenRef.current === aiAssistantOpenToken) return;
    handledAiAssistantOpenTokenRef.current = aiAssistantOpenToken;
    if (editorShortcutBlocked || effectiveReadOnly || !memoRef.current) return;
    openAiAssistant();
  }, [aiAssistantOpenToken, editorShortcutBlocked, effectiveReadOnly, openAiAssistant]);

  useEffect(() => {
    if (handledReadingProtectionToggleTokenRef.current === readingProtectionToggleToken) return;
    handledReadingProtectionToggleTokenRef.current = readingProtectionToggleToken;
    if (editorShortcutBlocked || isMobileViewport || readOnly || !memoRef.current) return;
    toggleDesktopReadingProtection();
  }, [editorShortcutBlocked, isMobileViewport, readOnly, readingProtectionToggleToken, toggleDesktopReadingProtection]);

  useEffect(() => {
    if (handledEditorModeToggleTokenRef.current === editorModeToggleToken) {
      return;
    }

    handledEditorModeToggleTokenRef.current = editorModeToggleToken;
    if (editorShortcutBlocked || useMobilePlainTextEditor) {
      return;
    }

    if (desktopReadingProtection) {
      setDesktopReadingProtection(false);
      writeDesktopReadingProtectionPreference(false);
    }
    handleMarkdownModeChange();
  }, [desktopReadingProtection, editorModeToggleToken, editorShortcutBlocked, handleMarkdownModeChange, useMobilePlainTextEditor]);

  const editorView = useMarkdownSourceEditor ? "markdown" : "rich";
  const selectEditorView = useCallback((view: "rich" | "markdown") => {
    if (desktopReadingProtection) {
      setDesktopReadingProtection(false);
      writeDesktopReadingProtectionPreference(false);
    }
    if (view === "markdown" && !isMarkdownMode) handleMarkdownModeChange();
    if (view === "rich" && isMarkdownMode) handleMarkdownModeChange();
  }, [desktopReadingProtection, handleMarkdownModeChange, isMarkdownMode]);

  useEffect(() => {
    if (handledOutlineToggleTokenRef.current === outlineToggleToken) {
      return;
    }

    handledOutlineToggleTokenRef.current = outlineToggleToken;
    if (editorShortcutBlocked || isMobileViewport || useMobilePlainTextEditor || useMarkdownSourceEditor) {
      return;
    }

    toggleEditorOutline();
  }, [editorShortcutBlocked, isMobileViewport, outlineToggleToken, toggleEditorOutline, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  useEffect(() => {
    if (handledTitleFocusTokenRef.current === titleFocusToken) return;
    handledTitleFocusTokenRef.current = titleFocusToken;
    const input = titleInputRef.current;
    if (editorShortcutBlocked || effectiveReadOnly || !input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [editorShortcutBlocked, effectiveReadOnly, titleFocusToken]);

  useEffect(() => {
    if (handledBodyFocusTokenRef.current === bodyFocusToken) return;
    handledBodyFocusTokenRef.current = bodyFocusToken;
    if (editorShortcutBlocked || effectiveReadOnly) return;
    if (useMobilePlainTextEditor) {
      focusMobileInputTarget();
    } else if (useMarkdownSourceEditor) {
      markdownSourceEditorRef.current?.focus();
    } else if (isEditorReady(editorRef.current) && editorRef.current.isEditable) {
      // Without a position Tiptap restores the caret from before the body lost focus.
      editorRef.current.commands.focus();
    }
  }, [bodyFocusToken, editorShortcutBlocked, effectiveReadOnly, focusMobileInputTarget, markdownSourceEditorRef, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  useEffect(() => {
    if (handledSaveAndSyncTokenRef.current === saveAndSyncToken || saveMutationPending) {
      return;
    }

    handledSaveAndSyncTokenRef.current = saveAndSyncToken;
    if (
      editorShortcutBlocked ||
      effectiveReadOnly ||
      !memoRef.current ||
      !isEditorReady(editorRef.current) ||
      saveState === "conflict"
    ) {
      return;
    }

    void (async () => {
      try {
        await saveAndSyncEditor({
          hasUnsavedChanges: hasUnsavedChangesRef.current,
          save: mutateSaveAsync,
          sync: onSyncRequested,
        });
      } catch {
        // The save mutation owns its visible error/conflict state. Do not sync
        // after a failed save because the queue may not contain this snapshot.
      }
    })();
  }, [
    editorShortcutBlocked,
    effectiveReadOnly,
    mutateSaveAsync,
    onSyncRequested,
    saveAndSyncToken,
    saveMutationPending,
    saveState,
  ]);

  const replaceAttachmentLabel = useCallback((target: AttachmentMenuTarget, filename: string) => {
    const activeEditor = editorRef.current;
    if (!isEditorReady(activeEditor)) return;
    renameAttachmentAt(activeEditor, target, filename, t("editor.attachmentLabel", { filename }));
  }, [t]);

  const removeAttachmentLink = useCallback((target: AttachmentMenuTarget) => {
    const activeEditor = editorRef.current;
    if (!isEditorReady(activeEditor)) return;
    removeAttachmentAt(activeEditor, target);
  }, []);

  const getResourceActionFailure = useCallback((target: ResourceMenuTarget) =>
    target.kind === "image" ? t("editor.imageActions.failed") : t("editor.attachmentActions.failed"), [t]);

  const fetchResourceResponse = useCallback(async (target: ResourceMenuTarget) => {
    const response = target.url.startsWith("edgeever-resource:") || target.url.startsWith("edgeever-staged:")
      ? await fetch(target.url)
      : await api.getResourceResponse(target.url);
    if (!response.ok) throw new Error(response.statusText || getResourceActionFailure(target));
    return response;
  }, [getResourceActionFailure]);

  const downloadResourceDirectly = useCallback((target: ResourceMenuTarget) => {
    const anchor = document.createElement("a");
    anchor.href = toDesktopResourceDownloadUrl(target.url, target.filename);
    anchor.download = target.filename;
    anchor.click();
  }, []);

  const handleResourceDownload = useCallback(async (target: ResourceMenuTarget) => {
    if (target.kind !== "image" || !target.actionsElement) hideResourceMenu();
    clearResourceActionError();
    downloadResourceDirectly(target);
  }, [clearResourceActionError, downloadResourceDirectly, hideResourceMenu]);

  const handleResourceTranscribe = useCallback(async (target: ResourceMenuTarget) => {
    const currentMemoId = memoRef.current?.id;
    if (!currentMemoId || target.kind !== "attachment" || !target.resourceId) return;
    attachmentTranscriptAbortRef.current?.abort();
    const controller = new AbortController();
    attachmentTranscriptAbortRef.current = controller;
    hideResourceMenu();
    setAttachmentTranscript({ memoId: currentMemoId, target, text: "", loading: true, completedSegments: 0, error: null });
    try {
      const { transcribeNoteResource } = await import("@/lib/transcribe-note-resource");
      const result = await transcribeNoteResource(currentMemoId, target.resourceId, controller.signal, (completedSegments) => {
        if (attachmentTranscriptAbortRef.current !== controller) return;
        setAttachmentTranscript((current) => current?.memoId === currentMemoId && current.target.element === target.element
          ? { ...current, completedSegments }
          : current);
      });
      if (attachmentTranscriptAbortRef.current !== controller) return;
      const activeEditor = editorRef.current;
      if (result.text.trim() && activeEditor?.isEditable && memoRef.current?.id === currentMemoId) {
        try {
          if (insertTranscriptAfterAttachment(
            activeEditor,
            target,
            result.text,
            t("speechTranscription.resultTitle"),
            target.element,
          )) {
            setAttachmentTranscript(null);
            return;
          }
        } catch {
          // Keep the recognized text available in the inline card if insertion fails.
        }
      }
      setAttachmentTranscript((current) => current?.memoId === currentMemoId && current.target.element === target.element
        ? { ...current, text: result.text, loading: false,
          error: result.text.trim() ? null : t("speechTranscription.recognizeFailed") }
        : current);
    } catch (error) {
      if (attachmentTranscriptAbortRef.current !== controller || controller.signal.aborted) return;
      setAttachmentTranscript((current) => current?.memoId === currentMemoId && current.target.element === target.element
        ? { ...current, loading: false, error: error instanceof SpeechProviderReachabilityError
          ? t(error.platform === "browser"
            ? "speechTranscription.browserDirectUnavailable" : "speechTranscription.desktopDirectUnavailable")
          : error instanceof Error ? error.message : t("speechTranscription.recognizeFailed") }
        : current);
    } finally {
      if (attachmentTranscriptAbortRef.current === controller) attachmentTranscriptAbortRef.current = null;
    }
  }, [hideResourceMenu, t]);

  const dismissAttachmentTranscript = useCallback(() => {
    attachmentTranscriptAbortRef.current?.abort();
    attachmentTranscriptAbortRef.current = null;
    setAttachmentTranscript(null);
  }, []);

  const retryAttachmentTranscript = useCallback(() => {
    if (attachmentTranscript) void handleResourceTranscribe(attachmentTranscript.target);
  }, [attachmentTranscript, handleResourceTranscribe]);

  const insertAttachmentTranscript = useCallback(() => {
    const activeEditor = editorRef.current;
    if (!activeEditor?.isEditable || !attachmentTranscript?.text ||
      attachmentTranscript.memoId !== memoRef.current?.id) return;
    if (insertTranscriptAfterAttachment(
      activeEditor,
      attachmentTranscript.target,
      attachmentTranscript.text,
      t("speechTranscription.resultTitle"),
      attachmentTranscript.target.element,
    )) setAttachmentTranscript(null);
  }, [attachmentTranscript, t]);

  const attachmentTranscriptContext = useMemo<AttachmentTranscriptContextValue>(() => ({
    transcript: attachmentTranscript?.memoId === memo?.id ? attachmentTranscript : null,
    canInsert: Boolean(editor?.isEditable && !effectiveReadOnly && !useMarkdownSourceEditor && !useMobilePlainTextEditor),
    onDismiss: dismissAttachmentTranscript,
    onRetry: retryAttachmentTranscript,
    onInsert: insertAttachmentTranscript,
  }), [attachmentTranscript, dismissAttachmentTranscript, editor?.isEditable, effectiveReadOnly,
    insertAttachmentTranscript, memo?.id, retryAttachmentTranscript, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const showResourceCopyNotice = useCallback((status: "copied" | "error") => {
    if (resourceCopyNoticeTimerRef.current !== null) window.clearTimeout(resourceCopyNoticeTimerRef.current);
    setResourceCopyNotice(status);
    resourceCopyNoticeTimerRef.current = window.setTimeout(() => {
      resourceCopyNoticeTimerRef.current = null;
      setResourceCopyNotice(null);
    }, status === "copied" ? 2200 : 3200);
  }, []);

  useEffect(() => () => {
    if (resourceCopyNoticeTimerRef.current !== null) window.clearTimeout(resourceCopyNoticeTimerRef.current);
  }, []);

  const handleResourceCopy = useCallback((target: ResourceMenuTarget) => {
    if (target.kind !== "image" || !target.actionsElement) hideResourceMenu();
    clearResourceActionError();
    // Start the clipboard write in this turn so Safari still has the click gesture.
    void copyResourceToClipboard({
      filename: target.filename,
      asImage: target.kind === "image",
      load: () => fetchResourceResponse(target),
    }).then((copied) => {
      showResourceCopyNotice(copied ? "copied" : "error");
    });
  }, [clearResourceActionError, fetchResourceResponse, hideResourceMenu, showResourceCopyNotice]);

  const openResourceDialog = useCallback((action: ResourceDialogState["action"], target: ResourceMenuTarget) => {
    openResourceActionDialog(action, target);
    if (target.kind === "image" && isEditorReady(editor)) {
      editor.view.dispatch(editor.state.tr.setMeta(imageSelectionKey, null));
    }
  }, [editor, openResourceActionDialog]);

  const handleResourceRename = useCallback(async () => {
    const target = resourceDialog?.action === "rename" ? resourceDialog.target : null;
    const filename = resourceFilename.trim();
    if (!target?.resourceId || !filename || resourceActionPending) return;

    startResourceAction();
    try {
      const result = await repository.renameResource(target.resourceId, filename);
      const nextFilename = result.resource.filename || filename;
      if (target.kind === "image") {
        target.updateAttributes({ alt: nextFilename, title: nextFilename });
      } else {
        replaceAttachmentLabel(target, nextFilename);
      }
      await queryClient.invalidateQueries({ queryKey: ["resources"] });
      completeResourceAction();
    } catch (error) {
      failResourceAction(error instanceof Error ? error.message : getResourceActionFailure(target));
    }
  }, [completeResourceAction, failResourceAction, getResourceActionFailure, queryClient, replaceAttachmentLabel, repository, resourceActionPending, resourceDialog, resourceFilename, startResourceAction]);

  const handleResourceDelete = useCallback(async () => {
    const target = resourceDialog?.action === "delete" ? resourceDialog.target : null;
    if (!target || resourceActionPending) return;

    startResourceAction();
    try {
      if (target.kind === "image" && target.url.startsWith("edgeever-staged://") && window.edgeeverDesktop) {
        const stagedUrl = new URL(target.url);
        const stagedId = decodeURIComponent(stagedUrl.hostname || stagedUrl.pathname.replace(/^\//, ""));
        if (stagedId) await window.edgeeverDesktop.removeStagedResource(stagedId);
      } else if (target.resourceId && !target.resourceId.startsWith("local_resource_")) {
        await repository.deleteResource(target.resourceId);
        await queryClient.invalidateQueries({ queryKey: ["resources"] });
      }
      if (target.kind === "image") {
        target.deleteNode();
      } else {
        removeAttachmentLink(target);
      }
      completeResourceAction();
    } catch (error) {
      failResourceAction(error instanceof Error ? error.message : getResourceActionFailure(target));
    }
  }, [completeResourceAction, failResourceAction, getResourceActionFailure, queryClient, removeAttachmentLink, repository, resourceActionPending, resourceDialog, startResourceAction]);

  const clearMobileEditorTimers = useCallback(() => {
    if (mobileDraftTimerRef.current !== null) {
      window.clearTimeout(mobileDraftTimerRef.current);
      mobileDraftTimerRef.current = null;
    }

    if (mobileSaveTimerRef.current !== null) {
      window.clearTimeout(mobileSaveTimerRef.current);
      mobileSaveTimerRef.current = null;
    }
  }, []);

  const markMobilePlainTextDirty = useCallback(() => {
    const currentMemo = memoRef.current;
    if (hydratingRef.current || currentMemo?.isDeleted ||
      !getWritableEditorMemoFields(memoFields, currentMemo?.id ?? null, hydratedMemoIdRef.current, hydratingRef.current)) {
      return;
    }

    if (!hasUnsavedChangesRef.current) {
      setHasUnsavedChanges(true);
      setSaveState((current) => (current === "conflict" ? current : "idle"));
    } else if (saveState === "saved" || saveState === "error") {
      setSaveState("idle");
    }

    if (mobileDraftTimerRef.current !== null) {
      window.clearTimeout(mobileDraftTimerRef.current);
    }
    mobileDraftTimerRef.current = window.setTimeout(() => {
      mobileDraftTimerRef.current = null;
      persistCurrentDraft(title, tagsText, getMobilePlainTextValue());
    }, MOBILE_DRAFT_PERSIST_DELAY_MS);

    if (mobileSaveTimerRef.current !== null) {
      window.clearTimeout(mobileSaveTimerRef.current);
    }
    mobileSaveTimerRef.current = window.setTimeout(() => {
      mobileSaveTimerRef.current = null;
      if (
        !memoRef.current ||
        memoRef.current.isDeleted ||
        !hasUnsavedChangesRef.current ||
        saveMutationPending ||
        saveState === "conflict" ||
        saveState === "error"
      ) {
        return;
      }

      mutateSave();
    }, EDITOR_LOCAL_SAVE_DELAY_MS);
  }, [getMobilePlainTextValue, memoFields, mutateSave, persistCurrentDraft, saveMutationPending, saveState, tagsText, title]);

  useEffect(() => {
    if (!useMobilePlainTextEditor) {
      return;
    }

    const plainTextElement = mobileTextAreaRef.current;
    if (!plainTextElement) {
      return;
    }

    const handleNativeInput = () => markMobilePlainTextDirty();
    plainTextElement.addEventListener("input", handleNativeInput);

    return () => {
      plainTextElement.removeEventListener("input", handleNativeInput);
    };
  }, [markMobilePlainTextDirty, useMobilePlainTextEditor]);

  useEffect(() => () => clearMobileEditorTimers(), [clearMobileEditorTimers]);

  useEffect(() => {
    if (!useMobilePlainTextEditor) {
      clearMobileEditorTimers();
    }
  }, [clearMobileEditorTimers, useMobilePlainTextEditor]);

  useEffect(() => {
    if (
      !memo ||
      memo.isDeleted ||
      useMobilePlainTextEditor ||
      !editor ||
      !hasUnsavedChanges ||
      saveMutationPending ||
      saveState === "conflict" ||
      saveState === "error"
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      mutateSave();
    }, EDITOR_LOCAL_SAVE_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [dirtyVersion, editor, hasUnsavedChanges, memo, mutateSave, saveMutationPending, saveState, useMobilePlainTextEditor]);

  const getLocalDraftMarkdown = useCallback(() => {
    if (useMobilePlainTextEditor) {
      return getMobilePlainTextValue();
    }
    if (useMarkdownSourceEditor) {
      return markdownSource;
    }
    const contentJson = getCurrentContentJson();
    if (contentJson) {
      return docToMarkdown(contentJson);
    }
    return memo?.contentMarkdown ?? "";
  }, [
    getCurrentContentJson,
    getMobilePlainTextValue,
    markdownSource,
    memo?.contentMarkdown,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  ]);

  const adoptCloudMemo = useCallback(async () => {
    const currentMemo = memoRef.current;
    if (!currentMemo) {
      return;
    }

    const { memo: remoteMemo } = await repository.adoptCloudMemo(currentMemo.id);
    await onSaved(remoteMemo);
    if (memoRef.current?.id !== remoteMemo.id) return;

    setHasUnsavedChanges(false);
    setSaveConflictInfo(null);
    setSaveState("idle");

    const nextTitle = getEditableMemoTitle(remoteMemo.title);
    const nextTagsText = remoteMemo.tags.join(", ");
    const nextContent = resolveMemoContentDoc(remoteMemo.contentJson, remoteMemo.contentMarkdown);
    const nextMarkdown = remoteMemo.contentMarkdown || docToMarkdown(nextContent);

    memoRef.current = remoteMemo;
    editSessionRef.current = null;
    hydratedMemoIdRef.current = remoteMemo.id;
    setHydratedEditorMemoId(remoteMemo.id);
    editingMemoIdRef.current = remoteMemo.id;
    appliedEditorSourceKeyRef.current = `memo:${remoteMemo.id}:${remoteMemo.revision}:${remoteMemo.updatedAt}:${remoteMemo.contentHash}:${nextTitle}:${nextTagsText}:${nextMarkdown}`;

    setMemoFields({ memoId: remoteMemo.id, title: nextTitle, tagsText: nextTagsText });
    setMobilePlainText(nextMarkdown);
    hydrateMarkdownSource(remoteMemo.id, nextContent, nextMarkdown, { force: true });
    setMobilePlainTextElementValue(mobileTextAreaRef.current, nextMarkdown);

    const currentEditor = editorRef.current;
    if (isEditorReady(currentEditor)) {
      hydratingRef.current = true;
      try {
        currentEditor.commands.setContent(nextContent);
      } catch (err) {
        console.error("Failed to apply cloud memo after conflict resolve:", err);
        currentEditor.commands.setContent(markdownToDoc(nextMarkdown));
      }
      window.setTimeout(() => {
        hydratingRef.current = false;
      }, 0);
    }

    if (requiresLocalEditSession(remoteMemo)) {
      editSessionRef.current = createLocalEditSession(remoteMemo);
    } else {
      void api.createMemoEditSession(remoteMemo.id).then((response) => {
        if (editingMemoIdRef.current !== remoteMemo.id) return;
        editSessionRef.current = response.editSession;
      }).catch(() => {
        if (editingMemoIdRef.current !== remoteMemo.id) return;
        editSessionRef.current = createLocalEditSession(remoteMemo);
      });
    }

    await queryClient.invalidateQueries({ queryKey: ["memo", remoteMemo.id] });
  }, [hydrateMarkdownSource, onSaved, queryClient, repository]);

  const {
    conflictActionMessage,
    conflictActionPending,
    handleAdoptCloudAndReload,
    handleCopyLocalDraft,
    saveConflictReason,
  } = useEditorSaveConflictActions({
    adoptCloudMemo,
    getLocalDraftMarkdown,
    saveConflictInfo,
    saveState,
    tagsText,
    title,
  });
  const saveStatusReason = saveConflictReason
    ?? (saveState === "error" && saveErrorReasonKey ? t(saveErrorReasonKey) : null);

  useLayoutEffect(() => {
    const title = headerTitleSlot;
    const status = headerStatusCluster;
    if (!title || !status) return;
    let frame = 0;
    const measure = () => {
      const titleRect = title.getBoundingClientRect();
      const statusRect = status.getBoundingClientRect();
      if (titleRect.width < 1 || statusRect.width < 1) return;
      const paddingRight = Number.parseFloat(getComputedStyle(title).paddingRight) || 0;
      const inputRight = titleRect.right - paddingRight;
      setTitleStatusClearancePx((current) => nextTitleStatusClearance(current, inputRight, statusRect.left));
    };
    measure();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(title);
    observer.observe(status);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [characterCount, hasUnsavedChanges, headerStatusCluster, headerTitleSlot, saveState]);

  if (isSelectionMode) {
    return (
      <div className="flex h-full min-w-0 flex-col bg-transparent">
        {selectionActionBar}
      </div>
    );
  }

  if (isLoading && !memo) {
    return (
      <div className="flex h-full min-w-0 flex-col bg-transparent">
        <EmptyEditorHeader />
        {selectionActionBar}
        <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-slate-500">{t("editor.loading")}</div>
      </div>
    );
  }

  if (!memo) {
    return (
      <div className="flex h-full min-w-0 flex-col bg-transparent">
        <EmptyEditorHeader />
        {selectionActionBar}
        <div className="flex min-h-0 flex-1 items-center justify-center px-8 text-center">
          <div>
            <Sparkles className="mx-auto mb-3 h-8 w-8 text-slate-300 animate-pulse" />
            <div className="text-sm font-medium text-slate-400">{t("editor.emptySelection")}</div>
          </div>
        </div>
      </div>
    );
  }

  const { saveLabel, saveStateClassName } = getEditorSaveChrome({
    hasUnsavedChanges,
    saveState,
    t,
  });

  const imageUploadLabel =
    imageUploadState === "error"
      ? t("editor.uploadState.failed")
      : imageUploadState === "compressing"
        ? t("editor.uploadState.compressing")
        : imageUploadState === "uploading"
          ? uploadProgressText ?? t("editor.uploadState.uploading")
          : uploadConfirmedLabel;

  const mobileStatusLabel = imageUploadLabel ?? saveLabel;
  const mobileStatusClassName =
    imageUploadState === "error"
      ? "bg-rose-50 text-rose-700"
      : imageUploadState !== "idle"
        ? "bg-slate-100 text-slate-700"
        : saveStateClassName;

  const currentMarkdownForAi = getCurrentMarkdownForAi();

  const mobileDoneDisabled =
    saveMutation.isPending ||
    notebookUpdatePending ||
    imageUploadState === "compressing" ||
    imageUploadState === "uploading";
  const appendMobilePlainText = (nextText: string) => {
    const currentText = getMobilePlainTextValue();
    const nextValue = `${currentText}${currentText ? "\n" : ""}${nextText}`;
    setMobilePlainText(nextValue);
    setMobilePlainTextElementValue(mobileTextAreaRef.current, nextValue);
    markMobilePlainTextDirty();
    window.requestAnimationFrame(() => focusMobileInputTarget());
  };

  const handleMobilePromptInput = () => {
    const nextText = window.prompt(t("editor.typeInput"));
    if (!nextText) {
      focusMobileInputTarget();
      return;
    }

    appendMobilePlainText(nextText);
  };

  const handleMobileClipboardInput = async () => {
    try {
      const nextText = await navigator.clipboard?.readText();
      if (!nextText?.trim()) {
        focusMobileInputTarget();
        return;
      }

      appendMobilePlainText(nextText);
    } catch {
      window.alert(t("editor.clipboardReadFailed"));
      focusMobileInputTarget();
    }
  };

  const updateMemoNotebook = (notebookId: string, sourceMemo: MemoDetail = memoRef.current ?? memo) => {
    if (effectiveReadOnly || notebookId === sourceMemo.notebookId || notebookUpdatePending) {
      setMobileNotebookSheetOpen(false);
      return;
    }

    setNotebookUpdatePending(true);
    setSaveState("saving");

    void api
      .updateMemo(sourceMemo.id, {
        expectedRevision: sourceMemo.revision,
        notebookId,
      })
      .then(async (data) => {
        if (memoRef.current?.id === data.memo.id) memoRef.current = data.memo;
        await onSaved(data.memo);
        if (memoRef.current?.id !== data.memo.id) return;
        setSaveState("saved");
        window.setTimeout(() => {
          if (memoRef.current?.id === data.memo.id) setSaveState("idle");
        }, 1200);
      })
      .catch(() => {
        if (memoRef.current?.id === sourceMemo.id) setSaveState("error");
      })
      .finally(() => {
        setNotebookUpdatePending(false);
        if (memoRef.current?.id === sourceMemo.id) setMobileNotebookSheetOpen(false);
      });
  };

  const handleNotebookChange = (notebookId: string) => {
    if (!hasUnsavedChanges || saveMutation.isPending) {
      updateMemoNotebook(notebookId);
      return;
    }

    saveMutation.mutate(undefined, {
      onSuccess: ({ memo: savedMemo }) => updateMemoNotebook(notebookId, savedMemo),
    });
  };

  const handleMobileBack = () => {
    if (readOnly || !editor || !hasUnsavedChanges) {
      onMobileDefaultEditConsumed();
      onBackToList();
      return;
    }

    saveMutation.mutate(undefined, {
      onSuccess: () => {
        onMobileDefaultEditConsumed();
        onBackToList();
      },
      onError: (error) => {
        if (shouldLeaveEditorAfterSaveError(error)) {
          onMobileDefaultEditConsumed();
          onBackToList();
        }
      },
    });
  };

  const handleMobileDone = () => {
    if (readOnly || !editor || !hasUnsavedChanges) {
      onMobileDefaultEditConsumed();
      setIsMobileEditing(false);
      setMobileToolbarOpen(false);
      return;
    }

    saveMutation.mutate(undefined, {
      onSuccess: () => {
        onMobileDefaultEditConsumed();
        setIsMobileEditing(false);
        setMobileToolbarOpen(false);
      },
      onError: (error) => {
        if (shouldLeaveEditorAfterSaveError(error)) {
          onMobileDefaultEditConsumed();
          setIsMobileEditing(false);
          setMobileToolbarOpen(false);
        }
      },
    });
  };

  const resourceMenuLabels = {
    download: t("editor.resourceActions.download"),
    copy: t("editor.resourceActions.copy"),
    transcribe: t("editor.resourceActions.transcribe"),
    rename: t("editor.resourceActions.rename"),
    delete: t("editor.resourceActions.delete"),
    unavailable: t("editor.resourceActions.unavailable"),
  };
  const resourceDialogLabels = resourceDialog?.target.kind === "image"
    ? {
        renameTitle: t("editor.imageActions.renameTitle"),
        renameDescription: t("editor.imageActions.renameDescription"),
        filenameLabel: t("editor.imageActions.filenameLabel"),
        deleteTitle: t("editor.imageActions.deleteTitle"),
        deleteDescription: t("editor.imageActions.deleteDescription"),
      }
    : {
        renameTitle: t("editor.attachmentActions.renameTitle"),
        renameDescription: t("editor.attachmentActions.renameDescription"),
        filenameLabel: t("editor.attachmentActions.filenameLabel"),
        deleteTitle: t("editor.attachmentActions.deleteTitle"),
        deleteDescription: t("editor.attachmentActions.deleteDescription"),
      };

  const editorColumnMatchesArticle = !useMarkdownSourceEditor;
  const editorPaneTight = editorColumnWidth > 0 && editorColumnWidth < EDITOR_PANE_TIGHT_PX;
  const showDocumentOutline = !editorPaneTight
    && !isMobileViewport
    && !useMobilePlainTextEditor
    && !useMarkdownSourceEditor
    && !phonePreviewOpen;
  const showCompactDocumentOutline = !showDocumentOutline
    && !useMobilePlainTextEditor
    && !useMarkdownSourceEditor
    && !phonePreviewOpen;
  const outlineReservesSpace = showDocumentOutline && !editorOutlineCollapsed;
  const focusWidthLayout = resolveDesktopFocusWidthLayout(desktopFocusWidth);
  const focusContentMaxWidth = focusWidthLayout.contentMaxWidth ?? `var(--editor-content-max-width, ${EDITOR_CONTENT_MAX_WIDTH})`;
  const compactEditorReadingGutter = (desktopFocusMode && focusWidthLayout.forceCompactGutter) || shouldCompactEditorReadingGutter({
    desktopColumn: isDesktopColumn,
    columnWidth: Math.max(0, editorColumnWidth - editorScrollbarGutter * 2),
    articleMaxWidth: desktopFocusMode
      ? focusWidthLayout.articleMaxWidthPx
      : Number.parseInt(EDITOR_CONTENT_MAX_WIDTH, 10),
    reservedBesideArticle: outlineReservesSpace
      ? Number.parseInt(EDITOR_OUTLINE_WIDTH, 10) + EDITOR_ARTICLE_ROW_GAP_PX
      : 0,
    focusRow: desktopFocusMode && focusWidthLayout.constrainRow,
  });
  const savedQuietly = saveState !== "saving"
    && saveState !== "error"
    && saveState !== "conflict"
    && saveState !== "queued"
    && !hasUnsavedChanges;
  const saveStatusLabel = `${saveLabel} · ${t("editor.characterCount", { count: characterCount })}`;

  return (
    <div className="relative flex h-full min-w-0 bg-transparent">
      <div ref={editorColumnRef} className="relative flex h-full min-w-0 min-h-0 flex-1 flex-col">
      {selectionActionBar}
      {externalLinkDialogOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ExternalLinkDialog
            open={externalLinkDialogOpen}
            onOpenChange={setExternalLinkDialogOpen}
            initialHref={externalLinkDraft.href}
            initialText={externalLinkDraft.text}
            showTextField={externalLinkDraft.showTextField}
            canRemove={externalLinkDraft.canRemove}
            onApply={applyExternalLink}
            onRemove={removeExternalLink}
          />
        </Suspense>
      )}
      {mathFormulaOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <MathFormulaDialog
            open={mathFormulaOpen}
            draft={mathFormulaDraft}
            onOpenChange={setMathFormulaOpen}
            onApply={(draft) => {
              if (!isEditorReady(editor) || effectiveReadOnly) return;
              const stored = mathFormulaDraftRef.current;
              applyMathFormula(editor, {
                ...draft,
                from: stored?.from ?? draft.from,
                to: stored?.to ?? draft.to,
                pos: stored?.pos ?? draft.pos,
              });
              // Keep the selection the insert left after the formula; focusing
              // `from` put the caret back in front of it, so typing went there.
              editor.chain().focus(null, { scrollIntoView: true }).run();
            }}
            onRemove={
              mathFormulaDraft && typeof mathFormulaDraft.pos === "number"
                ? () => {
                  if (!isEditorReady(editor) || effectiveReadOnly) return;
                  const stored = mathFormulaDraftRef.current;
                  const pos = stored?.pos ?? mathFormulaDraft.pos;
                  if (typeof pos !== "number") return;
                  deleteMathFormula(editor, { kind: stored?.kind ?? mathFormulaDraft.kind, pos });
                  editor.chain().focus(pos, { scrollIntoView: true }).run();
                }
                : undefined
            }
          />
        </Suspense>
      )}
      {noteLinkNotice && (
        <div
          role="alert"
          className="absolute left-3 right-3 top-14 z-30 flex max-w-xl items-center gap-2 rounded-lg border border-amber-200/90 bg-amber-50/95 px-3 py-2 text-xs font-medium text-amber-900 shadow-lg backdrop-blur sm:left-5 sm:right-auto dark:border-amber-900/70 dark:bg-amber-950/90 dark:text-amber-200"
        >
          <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{noteLinkNotice}</span>
          <button
            type="button"
            className="rounded p-0.5 text-amber-700 hover:bg-amber-200/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
            aria-label={t("noteLinkPicker.close")}
            onClick={() => setNoteLinkNotice(null)}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
      {noteLinkPickerOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <EditorNoteLinkPicker
            query={noteLinkQuery}
            isLoading={noteLinkResultsQuery.isLoading}
            memos={noteLinkResultsQuery.data?.memos ?? []}
            currentMemoId={memo.id}
            validatingMemoId={noteLinkValidatingMemoId}
            errorMessage={noteLinkPickerError}
            onQueryChange={(nextQuery) => {
              setNoteLinkPickerError(null);
              setNoteLinkQuery(nextQuery);
            }}
            onClose={() => {
              setNoteLinkPickerOpen(false);
              setNoteLinkPickerError(null);
              setNoteLinkValidatingMemoId(null);
            }}
            onInsert={(target, heading) => {
              void insertMemoLink(target, heading);
            }}
            onLoadHeadings={(target) => loadTargetMemoHeadingsRef.current(target)}
          />
        </Suspense>
      )}
      <header className="shrink-0 border-b border-[var(--workspace-divider)] bg-transparent">
        <div className={MEMO_EDITOR_TOP_ROW_CLASS_NAME}>
          <div
            className={cn(
              "flex min-w-0 flex-1",
              desktopFocusMode && (focusWidthLayout.constrainRow ? "mx-auto w-full max-w-[1400px]" : "mx-auto w-full"),
            )}
            style={editorColumnMatchesArticle && editorScrollbarGutter > 0 ? { paddingRight: editorScrollbarGutter } : undefined}
          >
          <div
            ref={setHeaderTitleSlot}
            className={cn(
              "min-w-0 w-full",
              isDesktopColumn && desktopFocusMode && "mx-auto",
            )}
            style={{
              ...(isDesktopColumn && desktopFocusMode && focusContentMaxWidth !== "none"
                ? { maxWidth: focusContentMaxWidth }
                : {}),
              ...(titleStatusClearancePx > 0 ? { paddingRight: titleStatusClearancePx } : {}),
            }}
          >
          <div
            className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-4 sm:flex-nowrap"
          >
          <MemoEditorTopRowLeading
            mobileBackButton={(
              <Button
                className="lg:hidden"
                size="icon"
                variant="ghost"
                title={hasUnsavedChanges && !readOnly ? t("editor.saveAndBack") : t("editor.backToList")}
                aria-label={hasUnsavedChanges && !readOnly ? t("editor.saveAndBack") : t("editor.backToList")}
                disabled={mobileDoneDisabled}
                onClick={handleMobileBack}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
            )}
            titleInput={(
              <MemoTitleInput
                ref={titleInputRef}
                className="w-full min-w-0 px-2"
                value={title}
                readOnly={effectiveReadOnly}
                onValueChange={(nextTitle) => {
                  if (memoFieldsRef.current.memoId === memo.id) memoFieldsRef.current = { ...memoFieldsRef.current, title: nextTitle };
                  setMemoFields((fields) => fields.memoId === memo.id
                    ? { ...fields, title: nextTitle }
                    : fields);
                  updatePropertyField("title", nextTitle);
                  persistCurrentDraft(nextTitle, tagsText, getMobilePlainTextValue());
                  markDirty();
                }}
                placeholder={t("common.untitledMemo")}
              />
            )}
          />
          <MemoEditorMetadataRow
            rowClassName={MEMO_EDITOR_METADATA_ROW_CLASS_NAME}
            contentMarkdown={currentMarkdownForAi}
            disabled={effectiveReadOnly}
            mobileNotebookPickerOpen={mobileNotebookSheetOpen}
            notebookOptions={notebookOptions}
            notebookUpdatePending={notebookUpdatePending || saveMutation.isPending}
            repository={repository}
            selectedNotebookId={memo.notebookId}
            tagsText={tagsText}
            title={title}
            onMobileNotebookPickerOpenChange={setMobileNotebookSheetOpen}
            onNotebookChange={handleNotebookChange}
            onTagsChange={(nextTagsText) => {
              if (memoFieldsRef.current.memoId === memo.id) memoFieldsRef.current = { ...memoFieldsRef.current, tagsText: nextTagsText };
              setMemoFields((fields) => fields.memoId === memo.id
                ? { ...fields, tagsText: nextTagsText }
                : fields);
              updatePropertyField("tags", parseTagsText(nextTagsText));
              persistCurrentDraft(title, nextTagsText, getMobilePlainTextValue());
              markDirty();
            }}
            trailingActions={(
              <>
                {!readOnly && (
                  <IconTooltip label={`${t(desktopReadingProtection ? "editor.disableReadingProtection" : "editor.enableReadingProtection")} (${formatShortcutBinding(shortcutSettings.toggleReadingProtection)})`}>
                    <Button
                      className={cn(
                        "hidden h-7 w-7 shrink-0 sm:inline-flex",
                        desktopReadingProtection && "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-200 hover:text-slate-900"
                      )}
                      size="icon"
                      variant={desktopReadingProtection ? "soft" : "ghost"}
                      aria-label={`${t(desktopReadingProtection ? "editor.disableReadingProtection" : "editor.enableReadingProtection")} (${formatShortcutBinding(shortcutSettings.toggleReadingProtection)})`}
                      aria-pressed={desktopReadingProtection}
                      onClick={toggleDesktopReadingProtection}
                    >
                      {desktopReadingProtection ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
                    </Button>
                  </IconTooltip>
                )}
              </>
            )}
          />
          </div>
          </div>
          </div>

          <div ref={setHeaderStatusCluster} className="absolute right-1 top-0 flex h-full shrink-0 items-center gap-1 sm:right-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="hidden shrink-0 whitespace-nowrap text-xs tabular-nums text-slate-400 sm:inline">
                {t("editor.characterCount", { count: characterCount })}
              </span>
            {(imageUploadState !== "idle" || Boolean(uploadConfirmedLabel)) && (
              <span
                className={cn(
                  "hidden rounded-md px-2 py-1 text-xs font-medium md:inline-flex",
                  imageUploadState === "error"
                    ? "bg-rose-50 text-rose-700"
                    : imageUploadState === "idle" && uploadConfirmedLabel
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-700"
                )}
              >
                {imageUploadState === "error"
                  ? t("editor.uploadState.fileFailed")
                  : imageUploadState === "compressing"
                    ? t("editor.uploadState.imageCompressing")
                    : imageUploadState === "uploading"
                      ? uploadProgressText ?? t("editor.uploadState.fileUploading")
                      : uploadConfirmedLabel}
              </span>
            )}
            <IconTooltip label={saveStatusReason ? `${saveStatusLabel}. ${saveStatusReason}` : saveStatusLabel}>
            <m.span
              key={`${saveState}-${String(hasUnsavedChanges)}`}
              tabIndex={0}
              className={cn(
                "hidden items-center gap-1 rounded-md text-xs font-medium sm:inline-flex",
                savedQuietly ? "px-1 text-slate-400" : cn("px-1.5 py-0.5", saveStateClassName),
              )}
              role="status"
              aria-live="polite"
              aria-label={saveStatusReason ? `${saveStatusLabel}. ${saveStatusReason}` : saveStatusLabel}
              {...statusSettleMotion}
            >
              {saveState === "saving" ? (
                <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : saveState === "error" || saveState === "conflict" || saveState === "queued" ? (
                <CircleAlert className="h-3 w-3" aria-hidden="true" />
              ) : hasUnsavedChanges ? (
                <Pencil className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Check className="h-3 w-3" aria-hidden="true" />
              )}
              {savedQuietly ? null : saveLabel}
            </m.span>
            </IconTooltip>
            <IconTooltip label={saveStatusReason ? `${mobileStatusLabel}. ${saveStatusReason}` : mobileStatusLabel}>
            <m.span
              key={`${imageUploadState}-${saveState}-${String(hasUnsavedChanges)}`}
              tabIndex={0}
              className={cn("inline-flex max-w-[5.5rem] truncate rounded-full px-2 py-1 text-xs font-medium sm:hidden", mobileStatusClassName)}
              role="status"
              aria-live="polite"
              aria-label={saveStatusReason ? `${mobileStatusLabel}. ${saveStatusReason}` : mobileStatusLabel}
              {...statusSettleMotion}
            >
              {mobileStatusLabel}
            </m.span>
            </IconTooltip>
            </div>
            <MemoEditorToolbarDivider className="mx-0.5 hidden h-4 sm:block" />
            <div className="flex items-center gap-0.5">
            {showCompactDocumentOutline && memo && hydratedEditorMemoId === memo.id && (
              <EditorOutlineDrawer
                key={`drawer-${memo.id}`}
                memoId={memo.id}
                editingMemoIdRef={editingMemoIdRef}
                editor={editor}
                scrollContainer={editorScrollContainer}
              />
            )}
            {!readOnly && !useMarkdownSourceEditor && !useMobilePlainTextEditor && (
              <DropdownMenu>
                <IconTooltip label={t("editor.readingStyle")}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      className={cn(
                        "h-8 w-8 text-slate-500",
                        (showMagazineCover || showChapterNavigation) && "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-200",
                      )}
                      size="icon"
                      variant="ghost"
                      type="button"
                      aria-label={t("editor.readingStyle")}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.85"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-4 w-4"
                        aria-hidden="true"
                      >
                        <rect
                          x="3"
                          y="3"
                          width="18"
                          height="9.5"
                          rx="2"
                          fill={showMagazineCover ? "currentColor" : "none"}
                          fillOpacity={showMagazineCover ? "0.16" : undefined}
                        />
                        <path d="M7 7.75h6" />
                        <rect
                          x="3"
                          y="15.5"
                          width="7.5"
                          height="5.5"
                          rx="1.5"
                          fill={showChapterNavigation ? "currentColor" : "none"}
                          fillOpacity={showChapterNavigation ? "0.16" : undefined}
                        />
                        <rect
                          x="13.5"
                          y="15.5"
                          width="7.5"
                          height="5.5"
                          rx="1.5"
                          fill={showChapterNavigation ? "currentColor" : "none"}
                          fillOpacity={showChapterNavigation ? "0.16" : undefined}
                        />
                      </svg>
                    </Button>
                  </DropdownMenuTrigger>
                </IconTooltip>
                <DropdownMenuContent align="end" className="min-w-36">
                  <DropdownMenuCheckboxItem
                    checked={showMagazineCover}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) => {
                      const saved = updateMemoReadingStyle(localDataScope, memo.id, { showMagazineCover: checked });
                      setReadingStyleSaveError(saved ? null : memo.id);
                    }}
                  >
                    {t("editor.magazineCover")}
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem
                    checked={showChapterNavigation}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) => {
                      const saved = updateMemoReadingStyle(localDataScope, memo.id, { showChapterNavigation: checked });
                      setReadingStyleSaveError(saved ? null : memo.id);
                    }}
                  >
                    {t("editor.chapterNavigation")}
                  </DropdownMenuCheckboxItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <MemoEditorFocusModeButton
              desktopFocusMode={desktopFocusMode}
              onToggleDesktopFocusMode={onToggleDesktopFocusMode}
            />
            {desktopFocusMode && onChangeDesktopFocusWidth && (
              <MemoEditorFocusWidthMenu
                value={desktopFocusWidth}
                onChange={onChangeDesktopFocusWidth}
              />
            )}
            {!readOnly && editorColumnWidth >= 960 && (!mobileEditingActive || isMemoShared) && (
              <IconTooltip label={t(isLocalMemoId(memo.id) ? "sharing.afterSync" : isMemoShared ? "sharing.manage" : "sharing.action")}>
                <Button
                  className="h-8 w-8 text-slate-500"
                  size="icon"
                  variant="ghost"
                  type="button"
                  aria-pressed={isMemoShared}
                  aria-label={t(isLocalMemoId(memo.id) ? "sharing.afterSync" : isMemoShared ? "sharing.manage" : "sharing.action")}
                  disabled={isLocalMemoId(memo.id)}
                  onClick={() => setShareOpen(true)}
                >
                  {isMemoShared ? <Globe className="h-4 w-4" aria-hidden="true" /> : <Share2 className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </IconTooltip>
            )}
            {mobileEditingActive && !readOnly && (
              <button
                className="inline-flex h-8 items-center justify-center rounded-full bg-slate-700 px-3 text-xs font-semibold text-slate-50 transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 sm:hidden"
                type="button"
                disabled={mobileDoneDisabled}
                onClick={handleMobileDone}
              >
                {saveMutation.isPending ? t("editor.saveState.saving") : t("editor.done")}
              </button>
            )}
            <input
              ref={fileInputRef}
              className="hidden"
              type="file"
              multiple
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                insertResourceFiles(files);
              }}
            />
            {mobileEditingActive && !readOnly && !useMobilePlainTextEditor && (
              <Button
                className="sm:hidden"
                size="icon"
                variant="ghost"
                title={t("editor.uploadAttachment")}
                aria-label={t("editor.uploadAttachment")}
                disabled={mobileDoneDisabled || effectiveReadOnly}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
            )}
            {mobileEditingActive && !readOnly && (
              <Button
                className="sm:hidden"
                size="icon"
                variant={mobileToolbarOpen ? "soft" : "ghost"}
                title={mobileToolbarOpen ? t("editor.collapseFormat") : t("editor.format")}
                aria-label={mobileToolbarOpen ? t("editor.collapseFormat") : t("editor.format")}
                aria-pressed={mobileToolbarOpen}
                disabled={effectiveReadOnly}
                onClick={() => setMobileToolbarOpen((open) => !open)}
              >
                <Type className="h-4 w-4" />
              </Button>
            )}
            {!readOnly && primaryConnectorLink ? (
              <IconTooltip
                side="bottom"
                label={connectorButtonTooltip}
              >
                <Button
                  type="button"
                  size={memoConnectorLinks.length > 1 ? "sm" : "icon"}
                  variant="ghost"
                  className={cn(
                    "relative h-8 text-slate-600 hover:text-slate-950",
                    memoConnectorLinks.length > 1 ? "gap-1 px-1.5" : "w-8",
                    connectorHasConflict && "bg-rose-50/80 text-rose-700 hover:bg-rose-100 hover:text-rose-800",
                  )}
                  aria-label={connectorButtonTooltip}
                  onClick={() => setConnectorPushOpen(true)}
                >
                  <span className="relative inline-flex shrink-0 items-center justify-center">
                    <ConnectorProviderIcon providerId={primaryConnectorLink.providerId} className="size-4" />
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-card",
                        connectorHasConflict
                          ? "bg-rose-500"
                          : connectorHasLocalChanges
                            ? "bg-amber-500"
                            : "bg-emerald-500",
                      )}
                    />
                  </span>
                  {memoConnectorLinks.length > 1 ? (
                    <span className="rounded bg-slate-200/80 px-1 text-[10px] font-semibold text-slate-700">
                      +{memoConnectorLinks.length - 1}
                    </span>
                  ) : null}
                </Button>
              </IconTooltip>
            ) : null}
            <MemoEditorHeaderActions
              moreButtonClassName={cn(!mobileEditingActive && !readOnly && "hidden sm:inline-flex")}
              moreMenuClassName="w-56 rounded-md"
              onOpenExecutionCenter={onOpenExecutionCenter}
              onSearch={() => openNoteSearch()}
              textNoteMenuItems={(
                <>
                  {onCreatePoster && !effectiveReadOnly && <DropdownMenuItem disabled={!memo || saveMutation.isPending} onSelect={() => {
                    const selection = editor?.state.selection;
                    const text = selection && !selection.empty ? editor?.state.doc.textBetween(selection.from, selection.to, "\n") ?? "" : editor?.getText() ?? memo?.contentText ?? "";
                    void (async () => { if (!memo) return; if (hasUnsavedChangesRef.current) await saveMutation.mutateAsync(); await onCreatePoster(memoRef.current ?? memo, text); })().catch(() => setSaveState("error"));
                  }}>{t("poster.createFromNote")}</DropdownMenuItem>}
                  {!isMobileViewport && !useMobilePlainTextEditor && !useMarkdownSourceEditor && (
                    <DropdownMenuItem
                      className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                      onClick={() => handlePhonePreviewChange(!phonePreviewOpen)}
                    >
                      <PhonePreviewGlyph className="h-4 w-4 text-slate-500" />
                      {phonePreviewOpen ? t("editor.hidePhonePreview") : t("editor.showPhonePreview")}
                    </DropdownMenuItem>
                  )}
                  <IconTooltip
                    side="left"
                    contentClassName="z-[110] max-w-xs whitespace-normal"
                    label={t("editor.copyToWeChatTooltip")}
                  >
                    <DropdownMenuItem
                      className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                      disabled={!editor || useMobilePlainTextEditor || wechatCopyState === "copying"}
                      onClick={() => void handleCopyToWeChat()}
                    >
                      {wechatCopyState === "copying" ? (
                        <LoaderCircle className="h-4 w-4 animate-spin text-slate-500" />
                      ) : wechatCopyState === "copied" ? (
                        <Check className="h-4 w-4 text-slate-500" />
                      ) : wechatCopyState === "error" ? (
                        <CircleAlert className="h-4 w-4 text-rose-600" />
                      ) : (
                        <ClipboardType className="h-4 w-4 text-slate-500" />
                      )}
                      {t(wechatCopyState === "copying" ? "editor.copyingToWeChat" : wechatCopyState === "copied" ? "editor.copiedToWeChat" : wechatCopyState === "error" ? "editor.copyToWeChatFailed" : "editor.copyToWeChat")}
                    </DropdownMenuItem>
                  </IconTooltip>
                </>
              )}
              moreMenuItems={(
                <>
                <DropdownMenuItem
                  className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                  disabled={isLocalMemoId(memo.id)}
                  onClick={() => void handleCopyMemoId()}
                >
                  <Copy className="h-4 w-4 text-slate-500" />
                  {t(isLocalMemoId(memo.id) ? "editor.copyNoteIdAfterSync" : "editor.copyNoteId")}
                </DropdownMenuItem>
                {!readOnly && (
                  <>
                    <DropdownMenuItem
                      className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                      onClick={openNoteReplace}
                      disabled={effectiveReadOnly}
                    >
                      <ReplaceAll className="h-4 w-4 text-slate-500" />
                      {t("editor.replaceCurrentMemo")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                      onClick={() => {
                        setHistoryOpen(true);
                      }}
                    >
                      <History className="h-4 w-4 text-slate-500" />
                      {t("editor.versionHistory")}
                    </DropdownMenuItem>
                  </>
                )}
                {!readOnly && (
                  <DropdownMenuItem
                    className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                    disabled={isLocalMemoId(memo.id)}
                    onClick={() => setConnectorPushOpen(true)}
                  >
                    <Plug className="h-4 w-4 text-slate-500" />
                    {t("connectors.pushMenuAction")}
                  </DropdownMenuItem>
                )}
                {!readOnly && (
                  <DropdownMenuItem
                    className={cn(
                      "flex h-9 w-full items-center gap-2 px-3 text-left text-xs hover:bg-slate-50 cursor-pointer outline-none",
                      isMemoShared ? "text-slate-950" : "text-slate-700",
                    )}
                    disabled={isLocalMemoId(memo.id)}
                    onClick={() => setShareOpen(true)}
                  >
                    {isMemoShared ? <Globe className="h-4 w-4 text-slate-950" /> : <Share2 className="h-4 w-4 text-slate-500" />}
                    {t(isLocalMemoId(memo.id) ? "sharing.afterSync" : isMemoShared ? "sharing.manage" : "sharing.action")}
                  </DropdownMenuItem>
                )}
                {!readOnly && onDuplicateMemo && (
                  <DropdownMenuItem
                    className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                    // The server copies the saved note, so wait until every edit is saved.
                    disabled={
                      isLocalMemoId(memo.id)
                      || hasUnsavedChanges
                      || saveMutationPending
                      || saveState === "conflict"
                      || saveState === "error"
                    }
                    onClick={() => onDuplicateMemo(memo)}
                  >
                    <CopyPlus className="h-4 w-4 text-slate-500" />
                    {t("editor.duplicate")}
                  </DropdownMenuItem>
                )}
                {onOpenInNewWindow && (
                  <DropdownMenuItem
                    className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                    // A note created offline gets its permanent ID on first sync.
                    disabled={isLocalMemoId(memo.id)}
                    onClick={() => onOpenInNewWindow(memo.id)}
                  >
                    <AppWindow className="h-4 w-4 text-slate-500" />
                    {t(isLocalMemoId(memo.id) ? "editor.openInNewWindowAfterSync" : "editor.openInNewWindow")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                  onClick={handleExportMarkdown}
                >
                  <FileDown className="h-4 w-4 text-slate-500" />
                  {t("editor.exportMarkdown")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                  onClick={() => void handleExportHtml()}
                >
                  <FileCode2 className="h-4 w-4 text-slate-500" />
                  {t("editor.exportHtml")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                  onClick={() => handleExportPdf()}
                >
                  <Printer className="h-4 w-4 text-slate-500" />
                  {t("editor.exportPdf")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                  onClick={handleOpenImageShare}
                >
                  <ImageIcon className="h-4 w-4 text-slate-500" />
                  {t("editor.imageShare.action")}
                </DropdownMenuItem>
                {isTrashReadOnly ? (
                  <>
                    <DropdownMenuItem
                      className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                      onClick={() => void onRestored(memo.id)}
                    >
                      <RotateCcw className="h-4 w-4 text-slate-500" />
                      {t("editor.restoreMemo")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="my-1 h-px bg-slate-100" />
                    <DropdownMenuItem
                      className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-rose-700 hover:bg-rose-50 cursor-pointer outline-none"
                      onClick={() => void onPermanentDeleted(memo.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                      {t("editor.deleteForever")}
                    </DropdownMenuItem>
                  </>
                ) : !readOnly ? (
                  <>
                    <DropdownMenuItem
                      className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
                      onClick={handleSaveAsTemplate}
                      disabled={effectiveReadOnly}
                    >
                      <Pencil className="h-4 w-4 text-slate-500" />
                      {t("templates.saveAsTemplate")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="my-1 h-px bg-slate-100" />
                    <DropdownMenuItem
                      className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-rose-700 hover:bg-rose-50 cursor-pointer outline-none"
                      onClick={() => void onDeleted(memo.id)}
                      disabled={effectiveReadOnly}
                    >
                      <Trash2 className="h-4 w-4" />
                      {t("editor.deleteMemo")}
                    </DropdownMenuItem>
                  </>
                ) : null}
                </>
              )}
            />
            </div>
          </div>
        </div>

        {sharedOwnerLabel && !isTrashReadOnly ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-1.5 text-xs text-slate-600">
            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
              {t("sharing.internalReadOnlyBadge")}
            </span>
            <span className="font-medium text-slate-800">
              {t("sharing.sharedWithMeOwner", { owner: sharedOwnerLabel })}
            </span>
            {sharedNotebookName ? (
              <span className="text-slate-500">· {sharedNotebookName}</span>
            ) : null}
            <span className="text-slate-500">· {t("sharing.sharedWithMeReadOnlyHint")}</span>
          </div>
        ) : null}
        {noteSearchOpen ? (
          <Suspense fallback={null}>
            <EditorNoteSearchBar
              inputRef={noteSearchInputRef}
              query={noteSearchQuery}
              replacement={noteSearchReplacement}
              replaceOpen={noteSearchReplaceOpen}
              readOnly={effectiveReadOnly}
              regexEnabled={noteSearchRegexEnabled}
              regexInvalid={noteSearchRegexInvalid}
              matchCount={noteSearchMatches.length}
              matchLabel={noteSearchMatchLabel}
              onQueryChange={setNoteSearchQuery}
              onReplacementChange={setNoteSearchReplacement}
              onToggleRegex={toggleNoteSearchRegex}
              onMoveMatch={moveNoteSearchMatch}
              onReplaceAll={replaceAllNoteSearchMatches}
              onClose={closeNoteSearch}
            />
          </Suspense>
        ) : null}
        {(!isMobileViewport || (mobileToolbarOpen && !useMobilePlainTextEditor)) && (
          <EditorToolbar
            editor={editor}
            readOnly={effectiveReadOnly}
            viewSwitchDisabled={readOnly}
            markdownMode={useMarkdownSourceEditor}
            editorView={editorView}
            onEditorViewChange={isMobileViewport ? undefined : selectEditorView}
            onMarkdownModeChange={handleMarkdownModeChange}
            markdownModeShortcut={shortcutSettings.toggleEditorMode}
            onPickAttachment={() => fileInputRef.current?.click()}
            onPickExternalLink={openExternalLinkDialog}
            externalLinkActive={externalLinkActive}
            onPickNoteLink={() => {
              setNoteLinkPickerError(null);
              setNoteLinkValidatingMemoId(null);
              setNoteLinkPickerOpen(true);
            }}
            onPickMathFormula={() => openMathFormula()}
            onPickTodoSchedule={() => {
              if (!isEditorReady(editor) || effectiveReadOnly) return;
              const target = findTaskItemAtPos(editor.state.doc, editor.state.selection.from);
              if (!target) return;
              const coords = editor.view.coordsAtPos(target.paragraphPos + 1);
              setTodoScheduleTarget({
                taskPos: target.taskPos,
                rect: new DOMRect(coords.left, coords.top, 0, Math.max(18, coords.bottom - coords.top)),
              });
            }}
          />
        )}
        {readingStyleSaveError === memo.id && (
          <p role="alert" className="px-4 py-2 text-xs text-rose-700 dark:text-rose-300">
            {t("editor.readingStyleSaveFailed")}
          </p>
        )}
        <EditorSaveRecoveryBanner
          saveState={saveState}
          conflictReason={saveConflictReason}
          storageSaveError={storageSaveError}
          savePending={saveMutationPending}
          actionPending={conflictActionPending}
          actionMessage={conflictActionMessage}
          onAdoptCloud={handleAdoptCloudAndReload}
          onCopyDraft={handleCopyLocalDraft}
          onRetry={mutateSave}
        />
      </header>

      <div className="relative min-h-0 min-w-0 flex-1">
      <div
        ref={setEditorScrollContainerRef}
        onDragOver={(event) => {
          if (useMobilePlainTextEditor || useMarkdownSourceEditor || effectiveReadOnly ||
            !isEditorReady(editor) || !editor.isEditable || editor.view.dragging ||
            !Array.from(event.dataTransfer.types).includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
          if (useMobilePlainTextEditor || useMarkdownSourceEditor || effectiveReadOnly ||
            !isEditorReady(editor)) return;
          // Bubble phase preserves node handlers; a handled drop is ignored by
          // the shared helper so each file is inserted only once.
          handleResourceFileDrop(editor.view, event.nativeEvent, insertResourceFiles);
        }}
        data-editor-theme="default"
        data-note-palette={noteProse.palette}
        data-note-heading-style={noteProseStyle.headingStyle}
        data-note-quote-style={noteProseStyle.quoteStyle}
        data-note-emphasis-style={noteProseStyle.emphasisStyle}
        data-code-collapse-style={noteProse.codeCollapseStyle}
        data-note-magazine-cover={showMagazineCover ? "true" : "false"}
        data-note-chapter-navigation={showChapterNavigation ? "true" : "false"}
        data-note-tags={JSON.stringify(parseTagsText(tagsText))}
        data-note-title={title || getEditableMemoTitle(memo?.title)}
        style={{
          ...noteCoverTagCssVariables(parseTagsText(tagsText)),
          ...noteProseCssVariables(noteProse),
          ...noteProseStyleCssVariables(noteProseStyle),
          "--memo-content-divider-spacing": `${MEMO_CONTENT_STYLE.divider.marginVertical}px`,
        } as CSSProperties}
        className={cn(
          "edgeever-editor relative h-full min-h-0 bg-transparent",
          MEMO_EDITOR_READING_GUTTER_PROPERTIES_CLASS_NAME,
          useMobilePlainTextEditor
            ? "overflow-visible"
            : useMarkdownSourceEditor
              // Source mode: fill the pane and scroll inside the textarea (not a 300px card).
              ? "flex flex-col overflow-hidden"
              : "overscroll-y-contain overflow-y-auto lg:[scrollbar-gutter:stable_both-edges]"
        )}
      >
        {noteProse.customCss.trim() ? (
            <style
              data-theme-custom-css
              data-original-css={noteProse.customCss}
              dangerouslySetInnerHTML={{ __html: sanitizeAndScopeCss(noteProse.customCss) }}
            />
          ) : null}
        <div
          onPointerDownCapture={() => { editorCanvasInteractionVersionRef.current += 1; }}
          onKeyDownCapture={() => { editorCanvasInteractionVersionRef.current += 1; }}
          onBeforeInputCapture={() => { editorCanvasInteractionVersionRef.current += 1; }}
          onClickCapture={
            !useMobilePlainTextEditor && !useMarkdownSourceEditor
              ? handleEditorClickCapture
              : undefined
          }
          className={cn(
            "flex gap-8 transition-[padding] duration-200",
            useMarkdownSourceEditor
              ? "h-full min-h-0 flex-1 items-stretch px-0 py-0"
              : cn("min-h-full items-start py-2", MEMO_EDITOR_READING_GUTTER_CLASS_NAME),
            desktopFocusMode
              ? focusWidthLayout.constrainRow
                ? "mx-auto w-full max-w-[1400px] justify-center"
                : "mx-auto w-full justify-center"
              : isDesktopColumn
                ? "w-full justify-center"
                : "w-full"
          )}
          style={(editorPaneTight || compactEditorReadingGutter) && !useMarkdownSourceEditor
            ? { "--editor-reading-gutter": EDITOR_COMPACT_READING_GUTTER } as CSSProperties
            : undefined}
        >
          <div
            className={cn(
              "min-w-0 flex-1 transition-[max-width] duration-200",
              useMarkdownSourceEditor && "flex h-full min-h-0 flex-col",
              isDesktopColumn && "mx-auto",
            )}
            style={isDesktopColumn ? { maxWidth: desktopFocusMode ? focusContentMaxWidth : `var(--editor-content-max-width, ${EDITOR_CONTENT_MAX_WIDTH})` } : undefined}
          >
            {useMobilePlainTextEditor ? (
              <>
                <textarea
                  ref={(element) => {
                    mobileTextAreaRef.current = element;
                  }}
                  defaultValue={mobilePlainText}
                  autoCapitalize="sentences"
                  autoComplete="on"
                  autoCorrect="on"
                  enterKeyHint="enter"
                  inputMode="text"
                  name="memo-body"
                  spellCheck={spellcheckEnabled}
                  data-edgeever-mobile-editor="plain-textarea"
                  aria-label={t("editor.noteBodyAria")}
                  className="block min-h-[60dvh] w-full resize-none border border-slate-200 bg-card px-4 py-3 pr-32 text-base leading-7 text-slate-950 outline-none placeholder:text-slate-400 sm:px-7"
                  placeholder={t("editor.placeholder")}
                  style={{
                    WebkitUserSelect: "text",
                    userSelect: "text",
                    caretColor: "auto",
                    fontSize: `${noteProse.fontSize}px`,
                    lineHeight: String(noteProse.lineHeight),
                  }}
                />
                <div className="absolute right-3 top-3 flex gap-2">
                  <button
                    className="rounded-full border border-slate-700 bg-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-50 shadow-sm"
                    type="button"
                    onClick={() => void handleMobileClipboardInput()}
                  >
                      {t("editor.paste")}
                  </button>
                  <button
                    className="rounded-full border border-slate-200 bg-card px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm"
                    type="button"
                    onClick={handleMobilePromptInput}
                  >
                      {t("editor.typeInput")}
                  </button>
                </div>
              </>
            ) : useMarkdownSourceEditor ? (
              <div ref={markdownMenuAnchorRef} className="relative min-h-0 flex-1">
                {richTableEditBlocked ? (
                  <div role="alert" className="absolute inset-x-3 bottom-3 z-50 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 shadow-sm dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                    {t("editor.richTableSourceProtection")}
                  </div>
                ) : null}
                <Suspense fallback={<div className="h-full w-full" />}>
                  <MarkdownSourceEditor
                    ref={markdownSourceEditorRef}
                    memoId={memo?.id ?? ""}
                    searchQuery={noteSearchHighlightQuery}
                    searchIndex={noteSearchHighlightIndex}
                    searchRegex={noteSearchHighlightRegex}
                    value={markdownSource}
                    onChange={handleMarkdownSourceChange}
                    onPasteFiles={uploadMarkdownPasteFiles}
                    themeName={markdownTheme}
                    readOnly={effectiveReadOnly}
                    placeholder={`# ${t("editor.placeholder")}`}
                    ariaLabel={t("editor.markdownSourceAria")}
                    onSlashCommandTrigger={() => {
                      openAiAssistant();
                    }}
                    onLinkShortcut={openExternalLinkDialog}
                    onSelectionChange={syncMarkdownAiMenu}
                    onReady={handleMarkdownSourceReady}
                    className="absolute inset-0 h-full w-full"
                  />
                </Suspense>
                {markdownAiMenu ? (
                  <div
                    className="absolute z-40"
                    style={{
                      top: markdownAiMenu.top,
                      left: markdownAiMenu.left,
                      transform: markdownAiMenu.below ? undefined : "translateY(calc(-100% - 8px))",
                    }}
                  >
                    <SelectionAiActions
                      onExplain={() => requestSelectionAi("explain")}
                      onTranslate={() => requestSelectionAi("translate")}
                      onAsk={() => requestSelectionAi("ask")}
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <div
                className="relative"
                onMouseOver={handleEditorMouseOver}
                onMouseOut={handleEditorMouseOut}
                onFocusCapture={handleEditorFocusCapture}
                onBlurCapture={handleEditorBlurCapture}
              >
                <BubbleMenu
                  editor={editor}
                  shouldShow={aiBubbleMenu.shouldShow}
                  options={aiBubbleMenu.options}
                >
                  <SelectionAiActions
                    onExplain={() => requestSelectionAi("explain")}
                    onTranslate={() => requestSelectionAi("translate")}
                    onAsk={() => requestSelectionAi("ask")}
                  />
                </BubbleMenu>
                {showMagazineCover || showChapterNavigation ? (
                  <EditorMagazineHeader
                    editor={editor}
                    showMagazineCover={showMagazineCover}
                    showChapterNavigation={showChapterNavigation}
                    title={title || getEditableMemoTitle(memo?.title)}
                    tags={parseTagsText(tagsText)}
                    updatedAt={memo?.updatedAt}
                    palette={noteProse.palette}
                  />
                ) : null}
                <EditorTableContextMenu editor={editor} readOnly={effectiveReadOnly}>
                  <AttachmentTranscriptContext.Provider value={attachmentTranscriptContext}>
                    <CodeCollapseMinLinesContext.Provider value={noteProse.codeCollapseMinLines}>
                      <EditorContent editor={editor} />
                    </CodeCollapseMinLinesContext.Provider>
                  </AttachmentTranscriptContext.Provider>
                </EditorTableContextMenu>
              </div>
            )}
          </div>
          {!isMobileViewport && !useMobilePlainTextEditor && !useMarkdownSourceEditor && phonePreviewOpen && (
            <Suspense fallback={<DeferredToolLoading />}>
              <EditorPhonePreview
                editor={editor}
                title={title || getEditableMemoTitle(memo?.title)}
                tagsKey={tagsText}
                showMagazineCover={showMagazineCover}
                showChapterNavigation={showChapterNavigation}
                scrollContainer={editorScrollContainer}
                noteProse={noteProse}
              />
            </Suspense>
          )}
          {showDocumentOutline && memo && hydratedEditorMemoId === memo.id && (
            <EditorOutline
              key={memo.id}
              memoId={memo.id}
              editingMemoIdRef={editingMemoIdRef}
              editor={editor}
              scrollContainer={editorScrollContainer}
              contentRef={setOutlineContent}
              collapsedAnchor={collapsedOutlineAnchor}
              collapsed={editorOutlineCollapsed}
              shortcutLabel={formatShortcutBinding(shortcutSettings.toggleOutline)}
              onCollapsedChange={handleEditorOutlineCollapsedChange}
            />
          )}
        </div>
      </div>
      {showDocumentOutline ? (
        <div
          ref={setCollapsedOutlineAnchor}
          className="pointer-events-none absolute bottom-20 top-6 z-20 flex flex-col items-end"
          style={{ right: editorScrollbarGutter }}
          data-editor-outline-anchor="collapsed"
        />
      ) : null}
      </div>

      {noteLinkHintPosition && (
        <NoteLinkInteractionHint
          label={t("noteLinkPicker.openHint", { modifier: noteLinkModifier })}
          position={noteLinkHintPosition}
        />
      )}

      {imagePreview ? (
        <Suspense fallback={null}>
          <ImageViewer
            alt={imagePreview.alt}
            closeLabel={t("editor.closeImagePreview")}
            open
            src={imagePreview.url}
            viewerLabel={t("editor.imageViewer")}
            zoomInLabel={t("editor.imageZoomIn")}
            zoomOutLabel={t("editor.imageZoomOut")}
            onClose={() => setImagePreview(null)}
          />
        </Suspense>
      ) : null}

      {resourceMenuTarget && (
        <ResourceActionMenu
          target={resourceMenuTarget}
          canRename={Boolean(
            resourceMenuTarget.resourceId &&
            !resourceMenuTarget.resourceId.startsWith("local_resource_") &&
            editor?.isEditable &&
            !effectiveReadOnly
          )}
          canDelete={Boolean(
            editor?.isEditable &&
            !effectiveReadOnly &&
            (resourceMenuTarget.kind === "image" || (
              resourceMenuTarget.resourceId && !resourceMenuTarget.resourceId.startsWith("local_resource_")
            ))
          )}
          canTranscribe={Boolean(
            memo?.id &&
            resourceMenuTarget.kind === "attachment" &&
            resourceMenuTarget.resourceId &&
            !resourceMenuTarget.resourceId.startsWith("local_resource_") &&
            /\.(flac|mp3|mp4|mpeg|mpga|m4a|ogg|wav|webm)$/i.test(resourceMenuTarget.filename)
          )}
          labels={resourceMenuLabels}
          onDownload={() => void handleResourceDownload(resourceMenuTarget)}
          onCopy={() => handleResourceCopy(resourceMenuTarget)}
          onTranscribe={() => void handleResourceTranscribe(resourceMenuTarget)}
          onRename={() => openResourceDialog("rename", resourceMenuTarget)}
          onDelete={() => openResourceDialog("delete", resourceMenuTarget)}
          onMouseEnter={cancelResourceMenuHide}
          onMouseLeave={scheduleResourceMenuHide}
        />
      )}

      {resourceDialog && (
        <Suspense fallback={null}>
          <EditorResourceDialogs
            dialog={resourceDialog}
            labels={resourceDialogLabels}
            filename={resourceFilename}
            pending={resourceActionPending}
            error={resourceActionError}
            onFilenameChange={setResourceFilename}
            onClose={closeResourceDialog}
            onRename={handleResourceRename}
            onDelete={handleResourceDelete}
          />
        </Suspense>
      )}

      {memoIdCopyNotice && (
        <ClipboardCopyNotice status={memoIdCopyNotice.status}>
          {t(memoIdCopyNotice.status === "copied" ? "editor.noteIdCopied" : "editor.noteIdCopyFailed", { id: memoIdCopyNotice.id })}
        </ClipboardCopyNotice>
      )}

      {resourceCopyNotice && (
        <ClipboardCopyNotice status={resourceCopyNotice}>
          {t(resourceCopyNotice === "copied" ? "editor.resourceActions.copied" : "editor.resourceActions.copyFailed")}
        </ClipboardCopyNotice>
      )}

      {wechatCopyState === "copying" && (
        <Suspense fallback={null}>
          <WeChatCopyProgress />
        </Suspense>
      )}

      {(wechatCopyState === "copied" || wechatCopyState === "error") && (
        <ClipboardCopyNotice status={wechatCopyState === "copied" ? "copied" : "error"}>
          {wechatCopyState === "error" && wechatCopyError ? wechatCopyError : t(wechatCopyState === "copied" ? "editor.copiedToWeChatNotice" : "editor.copyToWeChatFailed")}
        </ClipboardCopyNotice>
      )}

      {/* Overlay the article/outline; horizontal space belongs to the document. */}
      {!effectiveReadOnly && !aiAssistantOpen ? (
        <IconTooltip
          side="left"
          label={`${t("aiAssistant.open")} (${formatShortcutBinding(shortcutSettings.openAiAssistant)})`}
        >
          <Button
            type="button"
            variant="outline"
            size="icon"
            ref={setAiLauncher}
            data-ai-assistant-launcher=""
            className={cn(
              "absolute z-30 size-11 rounded-full border-slate-200 bg-card text-slate-950 shadow-[0_8px_24px_rgba(15,23,42,0.14)] hover:bg-card hover:text-slate-950",
              // The phone note view already has an edit button in this corner.
              isMobileViewport && !mobileEditingActive
                ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4"
                : AI_ASSISTANT_LAUNCHER_POSITION,
            )}
            aria-label={t("aiAssistant.open")}
            onWheel={(event) => {
              const scroller = editorScrollContainerRef.current;
              if (!scroller) return;
              const deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, scroller.clientHeight);
              const deltaX = normalizeWheelDelta(event.deltaX, event.deltaMode, scroller.clientWidth);
              if (deltaY !== 0) scroller.scrollTop += deltaY;
              if (deltaX !== 0) scroller.scrollLeft += deltaX;
            }}
            onClick={openAiAssistant}
          >
            <Sparkles className="size-5" strokeWidth={1.75} />
          </Button>
        </IconTooltip>
      ) : null}

      {isMobileViewport && !mobileEditingActive && !readOnly && (
        <Button
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-30 h-12 w-12 rounded-full shadow-lg sm:hidden"
          size="icon"
          variant="solid"
          title={t("editor.editMemo")}
          aria-label={t("editor.editMemo")}
          onClick={() => {
            if (onRequestMobileNativeEdit) {
              onRequestMobileNativeEdit();
              return;
            }
            setIsMobileEditing(true);
            window.requestAnimationFrame(() => focusMobileInputTarget());
          }}
        >
          <Pencil className="h-5 w-5" />
        </Button>
      )}

      {historyOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <RevisionHistoryDialog
            currentMarkdown={
              useMobilePlainTextEditor
                ? getMobilePlainTextValue()
                : isEditorReady(editor)
                  ? docToMarkdown(editor.getJSON() as TiptapDoc)
                  : memo.contentMarkdown
            }
            memo={memo}
            repository={repository}
            onClose={() => setHistoryOpen(false)}
            onRestored={async (restoredMemo) => {
              await localDb.drafts.delete(restoredMemo.id);
              setHasUnsavedChanges(false);
              await onSaved(restoredMemo);
              setHistoryOpen(false);
            }}
          />
        </Suspense>
      )}

      {imgBedFailureDialog}
      {todoScheduleTarget && !effectiveReadOnly && isEditorReady(editor) && (() => {
        const currentSchedule = readTaskScheduleFromDoc(editor.state.doc, todoScheduleTarget.taskPos);
        return (
          <Suspense fallback={null}>
            <TodoSchedulePopover
              anchorRect={todoScheduleTarget.rect}
              initialDue={currentSchedule.due}
              initialRemind={currentSchedule.remind}
              canEditRaw={typeof todoScheduleTarget.focusRawPos === "number"}
              onClose={() => setTodoScheduleTarget(null)}
              onEditRaw={() => {
                const rawPos = todoScheduleTarget.focusRawPos;
                setTodoScheduleTarget(null);
                if (typeof rawPos !== "number" || !isEditorReady(editor)) return;
                const clamped = Math.max(0, Math.min(rawPos, editor.state.doc.content.size));
                editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, clamped)));
                editor.view.focus();
              }}
              onSave={(schedule) => {
                if (!isEditorReady(editor)) return;
                const tr = buildTaskScheduleTransaction(editor.state, todoScheduleTarget.taskPos, schedule);
                if (tr) editor.view.dispatch(tr);
                setTodoScheduleTarget(null);
                editor.view.focus();
              }}
            />
          </Suspense>
        );
      })()}
      {shareOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ShareMemoDialog memoId={memo.id} open={shareOpen} onOpenChange={setShareOpen} />
        </Suspense>
      )}
      {connectorPushOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ConnectorPushDialog
            open={connectorPushOpen}
            onOpenChange={setConnectorPushOpen}
            memoId={memo.id}
            title={title || memo.title || "Untitled"}
            markdown={memo.contentMarkdown}
            tags={memo.tags}
            onMemoUpdated={() => {
              void onRestored(memo.id);
            }}
          />
        </Suspense>
      )}

      {imageShareSource && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ShareNoteImageDialog
            open={imageShareOpen}
            source={imageShareSource}
            onOpenChange={setImageShareOpen}
          />
        </Suspense>
      )}
      </div>
      <AiSidebarErrorBoundary open={aiAssistantOpen} onOpenChange={setAiSidebarOpen}>
        <AiSidebar
          open={aiAssistantOpen}
          onOpenChange={setAiSidebarOpen}
          companionAvailable={companionAvailable}
          selectionMarkdown={selectionPin?.memoId === memo.id ? selectionPin.sentText : ""}
          selectionPin={selectionPin?.memoId === memo.id ? selectionPin : null}
          selectionRequest={selectionRequest}
          onDismissSelectionPin={() => setSelectionPin(null)}
          onReplaceSelection={replacePinnedSelection}
          aiDraftEditor={aiDraftEditor}
          localDataScope={localDataScope}
          contentMarkdown={currentMarkdownForAi}
          memoId={memo.id}
          notebookId={memo.notebookId}
          notebookTitle={notebookName}
          noteTitle={title}
          beforeCompanionApply={beforeCompanionApply}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenCompanionNote}
        />
      </AiSidebarErrorBoundary>
    </div>
  );
};
