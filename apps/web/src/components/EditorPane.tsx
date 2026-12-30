import { useRef, useState, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import "katex/dist/katex.min.css";
import type { MemoDetail, MemoEditSession } from "@edgeever/shared";
import { useNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import { useMemoReadingStyle } from "@/lib/memo-reading-style";
import { readAiSpaceShortcutPreference } from "@/lib/ai-space-shortcut-preference";
import { useStandaloneMobileEditor } from "@/hooks/useStandaloneMobileEditor";
import { useEditorSpellcheckPreference } from "@/lib/editor-spellcheck-preference";
import { useMarkdownTheme } from "./ThemeProvider";
import { AiSidebar } from "./ai-sidebar/AiSidebar";
import { AiSidebarErrorBoundary } from "./ai-sidebar/AiSidebarErrorBoundary";
import {
  createEditorInstanceMemoIdentity,
  isEditorInstanceHydratedForMemo,
  reconcileEditorInstanceMemoIdentity,
} from "./editor/editor-instance-identity";
import { useEditorMarkdownMode } from "./editor/useEditorMarkdownMode";
import { useNoteReferenceCardSync } from "./editor/useNoteReferenceCards";
import type { ImagePreviewRequestDetail } from "./editor/ResizableImage";
import { useEditorDocumentActions } from "./editor/useEditorDocumentActions";
import { useEditorSaveStatus } from "./editor/useEditorSaveStatus";
import { useEditorNoteSearchController } from "./editor/useEditorNoteSearchController";
import { useBrowserImgBedFailure } from "./editor/useBrowserImgBedFailure";
import type { EditorMemoFields } from "./editor/editor-draft-state";
import { useEditorResourceActions } from "./editor/useEditorResourceActions";
import { useEditorResourceUpload } from "./editor/useEditorResourceUpload";
import { useEditorLinkAndMathDialogs } from "./editor/useEditorLinkAndMathDialogs";
import { useAiBubbleMenu } from "./editor/useAiBubbleMenu";
import { useEditorSelectionAi } from "./editor/useEditorSelectionAi";
import { useEditorMobilePlainText } from "./editor/useEditorMobilePlainText";
import { useEditorExtensionSetup } from "./editor/useEditorExtensionSetup";
import { useEditorTiptapInstance } from "./editor/useEditorTiptapInstance";
import { useEditorPersistence } from "./editor/useEditorPersistence";
import { useEditorHydration } from "./editor/useEditorHydration";
import { useEditorReadingPosition } from "./editor/useEditorReadingPosition";
import { useEditorLayoutAndFocusZoom } from "./editor/useEditorFocusZoomAndLayout";
import { useEditorLinkInteractions } from "./editor/useEditorLinkInteractions";
import { useEditorResourceHandlers } from "./editor/useEditorResourceHandlers";
import { useEditorShortcutTokens } from "./editor/useEditorShortcutTokens";
import {
  computeEditorPaneChrome,
  useEditorPanePreferences,
} from "./editor/useEditorPanePreferences";
import type { EditorPaneProps, RichEditorPaneProps } from "./editor/editor-pane-types";
import { EditorPaneEmptyState } from "./editor/EditorPaneEmptyState";
import { EditorPaneLinkDialogs } from "./editor/EditorPaneLinkDialogs";
import { EditorPaneCanvas } from "./editor/EditorPaneCanvas";
import { EditorPaneHeader } from "./editor/EditorPaneHeader";
import { EditorPaneOverlays } from "./editor/EditorPaneOverlays";
import {
  focusMobilePlainTextElement,
  type MobilePlainTextElement,
} from "./editor/editor-pane-helpers";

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
  rowTableLink,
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
  const isSelectionMode = Boolean(selectionActionBar);

  // Keep field ownership and values in one React state update. memoRef changes
  // synchronously during hydration, before a new title/tags render can commit.
  const [memoFields, setMemoFields] = useState<EditorMemoFields>({ memoId: null, title: "", tagsText: "" });
  const memoFieldsRef = useRef(memoFields);
  memoFieldsRef.current = memoFields;
  const { title, tagsText } = memoFields;

  const saveStatus = useEditorSaveStatus();
  const [richTableEditBlocked, setRichTableEditBlocked] = useState(false);
  const [hydratedEditorMemoId, setHydratedEditorMemoId] = useState<string | null>(null);
  const [editorStateVersion, setEditorStateVersion] = useState(0);
  const [editorContentVersion, setEditorContentVersion] = useState(0);
  const imgBed = useBrowserImgBedFailure(`${localDataScope}:${memo?.id ?? ""}`);
  const [imagePreview, setImagePreview] = useState<ImagePreviewRequestDetail | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [mobilePlainText, setMobilePlainText] = useState("");
  const [readingStyleSaveError, setReadingStyleSaveError] = useState<string | null>(null);
  const aiBubbleMenu = useAiBubbleMenu();
  const spellcheckEnabled = useEditorSpellcheckPreference();
  // Mobile reading zoom is temporary and must not affect exports or synced preferences.
  const [readingSize, setReadingSize] = useState<typeof noteProse.fontSize>();
  const noteProseStyle = useNoteProseStylePreference();
  const readingStyle = useMemoReadingStyle(localDataScope, memo?.id);
  const resourceActions = useEditorResourceActions();

  const shouldBypassHeadingZeroForFocusZoomRef = useRef<() => boolean>(() => false);
  const handledPluginNavigationRequestRef = useRef(0);
  const openNoteSearchFromSelectionRef = useRef<(text: string, showReplace?: boolean) => void>(() => undefined);
  const closeNoteReplaceRef = useRef<() => void>(() => undefined);
  const openNoteLinkPickerRef = useRef<() => void>(() => undefined);
  const onBookmarkUrlPastedRef = useRef<(memoId: string | null, url: string | null) => void>(() => undefined);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const memoRef = useRef<MemoDetail | null>(memo);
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
  const mathClickRef = useRef<(node: { attrs: Record<string, unknown> }, pos: number, kind: "inline" | "block") => void>(() => undefined);
  const hydratingRef = useRef(false);
  const hydratedMemoIdRef = useRef<string | null>(null);
  const appliedEditorSourceKeyRef = useRef<string | null>(null);
  const editingMemoIdRef = useRef<string | null>(memo?.id ?? null);
  const imageCompressionEnabledRef = useRef(imageCompressionEnabled);

  useEffect(() => {
    imageCompressionEnabledRef.current = imageCompressionEnabled;
  }, [imageCompressionEnabled]);

  const prefs = useEditorPanePreferences({
    memo,
    notebooks,
    isTrashView,
    readOnlyProp,
    sharedNotebookName,
    mobileDefaultEditMemoId,
    demoMode,
    closeNoteReplaceRef,
  });

  const editorInstanceMemoIdentityRef = useRef(createEditorInstanceMemoIdentity(memo?.id ?? null));
  editorInstanceMemoIdentityRef.current = reconcileEditorInstanceMemoIdentity(
    editorInstanceMemoIdentityRef.current,
    memo?.id ?? null,
  );
  const editorInstanceMemoKey = editorInstanceMemoIdentityRef.current.instanceKey;
  const editorIsHydratedForCurrentMemo = isEditorInstanceHydratedForMemo(
    editorInstanceMemoIdentityRef.current,
    hydratedEditorMemoId,
    memo?.id ?? null,
  );

  const focusMobileInputTarget = useCallback(() => {
    if (mobileTextAreaRef.current) focusMobilePlainTextElement(mobileTextAreaRef.current);
  }, []);

  const extensions = useEditorExtensionSetup({
    t,
    i18n,
    repository,
    pluginHost,
    memoId: memo?.id ?? null,
    memoRef,
    openAiAssistantRef,
    fileInputRef,
    openExternalLinkDialogRef,
    openMathFormulaRef,
    mathClickRef,
    openNoteLinkPickerRef,
  });

  const upload = useEditorResourceUpload({
    repository,
    queryClient,
    t,
    effectiveReadOnly: prefs.effectiveReadOnly,
    editorInstanceMemoKey,
    chooseImgBedFailure: imgBed.chooseFailure,
    markDirtyStatus: saveStatus.markDirtyStatus,
    memoRef,
    editorRef,
    editorInstanceMemoIdentityRef,
    editorCanvasInteractionVersionRef,
    imageCompressionEnabledRef,
    memoFieldsRef,
    hydratedMemoIdRef,
    hydratingRef,
    hasUnsavedChangesRef: saveStatus.hasUnsavedChangesRef,
    persistResourceInsertionDraftRef,
  });

  const editor = useEditorTiptapInstance({
    memo,
    memoRef,
    editorRef,
    effectiveReadOnly: prefs.effectiveReadOnly,
    editorIsHydratedForCurrentMemo,
    spellcheckEnabled,
    aiSpaceShortcutEnabledRef,
    shouldBypassHeadingZeroForFocusZoomRef,
    openAiAssistantRef,
    openExternalLinkDialogRef,
    openNoteSearchFromSelectionRef,
    onBookmarkUrlPastedRef,
    insertResourceFiles: upload.insertResourceFiles,
    onOpenMemo,
    extensionSetup: extensions,
    setEditorContentVersion,
    setEditorStateVersion,
    t,
  });

  const mdMode = useEditorMarkdownMode({
    editor,
    editorScrollContainerRef,
    // Reading protection is a view, so it must not block switching back to rich text or Markdown.
    effectiveReadOnly: prefs.readOnly || (prefs.isMobileViewport && !prefs.mobileEditingActive),
    getMemoId: () => memoRef.current?.id,
    hydratingRef,
    onUnsafeRichTableEdit: setRichTableEditBlocked,
  });
  const useMarkdownSourceEditor = !prefs.useMobilePlainTextEditor && mdMode.isMarkdownMode;
  headingShortcutSurfaceRef.current = {
    markdown: useMarkdownSourceEditor,
    plainText: prefs.useMobilePlainTextEditor,
  };

  const noteCardSync = useNoteReferenceCardSync({
    editor,
    snapshotRef: extensions.noteReferenceCardSnapshotRef,
    memoId: memo?.id ?? null,
    hydratedEditorMemoId,
    editorStateVersion,
    repository,
    localDataScope,
    notebooks,
    editable: Boolean(memo && !prefs.effectiveReadOnly && editorIsHydratedForCurrentMemo),
    labels: extensions.noteReferenceCardLabels,
  });

  const linkInteractions = useEditorLinkInteractions({
    editor,
    editorRef,
    memoId: memo?.id ?? null,
    memoRef,
    repository,
    repositoryRef: extensions.repositoryRef,
    effectiveReadOnly: prefs.effectiveReadOnly,
    isMobileViewport: prefs.isMobileViewport,
    isMarkdownMode: mdMode.isMarkdownMode,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    desktopReadingProtection: prefs.desktopReadingProtection,
    noteReferenceCardLabels: extensions.noteReferenceCardLabels,
    validateTargetForInsert: noteCardSync.validateTargetForInsert,
    retryNoteCard: noteCardSync.retryNoteCard,
    onOpenMemo,
    editorCanvasInteractionVersionRef,
    openNoteLinkPickerRef,
    insertEmbeddedWhiteboardRef: extensions.insertEmbeddedWhiteboardRef,
    validateSuggestedNoteTargetRef: extensions.validateSuggestedNoteTargetRef,
    loadTargetMemoHeadingsRef: extensions.loadTargetMemoHeadingsRef,
    onBookmarkUrlPastedRef,
    resourceMenuTarget: resourceActions.menuTarget,
    showResourceMenu: resourceActions.showMenu,
    hideResourceMenu: resourceActions.hideMenu,
    resetResourceActions: resourceActions.reset,
    setImagePreview,
    t,
  });

  const linkDialogs = useEditorLinkAndMathDialogs({
    editor,
    memo,
    effectiveReadOnly: prefs.effectiveReadOnly,
    desktopReadingProtection: prefs.desktopReadingProtection,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    markdownSource: mdMode.markdownSource,
    setMarkdownSource: mdMode.setMarkdownSource,
    markdownSourceEditorRef: mdMode.markdownSourceEditorRef,
    markDirtyStatus: saveStatus.markDirtyStatus,
    editorStateVersion,
    openExternalLinkDialogRef,
    openMathFormulaRef,
    mathClickRef,
  });

  const noteSearch = useEditorNoteSearchController({
    markdownMode: useMarkdownSourceEditor,
    markdownSource: mdMode.markdownSource,
    markdownSourceEditorRef: mdMode.markdownSourceEditorRef,
    contentSearchQuery,
    dirtyVersion: saveStatus.dirtyVersion,
    editor,
    editorInstanceKey: editorInstanceMemoKey,
    editorScrollContainerRef,
    memoId: memo?.id ?? null,
    readOnly: prefs.effectiveReadOnly,
    replaceFocusToken,
    searchFocusToken,
  });
  openNoteSearchFromSelectionRef.current = noteSearch.openFromSelection;
  closeNoteReplaceRef.current = noteSearch.closeReplace;

  const persistence = useEditorPersistence({
    memo,
    editor,
    repository,
    queryClient,
    effectiveReadOnly: prefs.effectiveReadOnly,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    memoFields,
    setMemoFields,
    memoFieldsRef,
    mobilePlainText,
    setMobilePlainText,
    mobileTextAreaRef,
    memoRef,
    editorRef,
    editSessionRef,
    hydratingRef,
    hydratedMemoIdRef,
    editingMemoIdRef,
    appliedEditorSourceKeyRef,
    editorInstanceMemoIdentityRef,
    persistResourceInsertionDraftRef,
    markdownSource: mdMode.markdownSource,
    setMarkdownSource: mdMode.setMarkdownSource,
    getMarkdownSource: mdMode.getMarkdownSource,
    hydrateMarkdownSource: mdMode.hydrateMarkdownSource,
    markdownModeSnapshotRef: mdMode.markdownModeSnapshotRef,
    markdownSourceEditorRef: mdMode.markdownSourceEditorRef,
    setRichTableEditBlocked,
    setHydratedEditorMemoId,
    setMobileNotebookSheetOpen: prefs.setMobileNotebookSheetOpen,
    dirtyVersion: saveStatus.dirtyVersion,
    editorContentVersion,
    hasUnsavedChanges: saveStatus.hasUnsavedChanges,
    hasUnsavedChangesRef: saveStatus.hasUnsavedChangesRef,
    saveState: saveStatus.saveState,
    saveConflictInfo: saveStatus.saveConflictInfo,
    markDirtyStatus: saveStatus.markDirtyStatus,
    setHasUnsavedChanges: saveStatus.setHasUnsavedChanges,
    setSaveState: saveStatus.setSaveState,
    setSaveConflictInfo: saveStatus.setSaveConflictInfo,
    onSaved,
    onRegisterPendingSave,
    t,
  });

  const selectionAi = useEditorSelectionAi({
    memoId: memo?.id,
    editor,
    editorRef,
    memoRef,
    markdownSourceEditorRef: mdMode.markdownSourceEditorRef,
    openAiAssistantRef,
    effectiveReadOnly: prefs.effectiveReadOnly,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    getCurrentMarkdownForAi: persistence.getCurrentMarkdownForAi,
    setMarkdownSource: mdMode.setMarkdownSource,
    setAiSidebarOpen: prefs.setAiSidebarOpen,
    markDirty: persistence.markDirty,
  });

  const layout = useEditorLayoutAndFocusZoom({
    editor,
    editorRef,
    editorScrollContainerRef,
    headingShortcutSurfaceRef,
    shouldBypassHeadingZeroForFocusZoomRef,
    desktopFocusMode,
    aiAssistantOpen: prefs.aiAssistantOpen,
    isLoading,
    memo,
    effectiveReadOnly: prefs.effectiveReadOnly,
    hydratedEditorMemoId,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    characterCount: persistence.characterCount,
    hasUnsavedChanges: saveStatus.hasUnsavedChanges,
    saveState: saveStatus.saveState,
  });

  useEditorHydration({
    memo,
    editor,
    repository,
    pluginHost,
    isTrashView,
    readOnly: prefs.readOnly,
    effectiveReadOnly: prefs.effectiveReadOnly,
    isMobileViewport: prefs.isMobileViewport,
    isMarkdownMode: mdMode.isMarkdownMode,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    markdownSource: mdMode.markdownSource,
    setMarkdownSource: mdMode.setMarkdownSource,
    clearMarkdownSnapshot: mdMode.clearMarkdownSnapshot,
    hydrateMarkdownSource: mdMode.hydrateMarkdownSource,
    resetMarkdownMode: mdMode.resetMarkdownMode,
    title,
    tagsText,
    hydratedEditorMemoId,
    editorIsHydratedForCurrentMemo,
    hasUnsavedChanges: saveStatus.hasUnsavedChanges,
    saveMutationPending: persistence.saveMutationPending,
    mobileDefaultEditMemoId,
    pendingInsertFiles,
    onPendingInsertFilesConsumed,
    onMobileDefaultEditConsumed,
    pluginNavigationRequest,
    memoRef,
    editorRef,
    editSessionRef,
    memoFieldsRef,
    hydratingRef,
    hydratedMemoIdRef,
    editingMemoIdRef,
    appliedEditorSourceKeyRef,
    editorInstanceMemoIdentityRef,
    hasUnsavedChangesRef: saveStatus.hasUnsavedChangesRef,
    mobileTextAreaRef,
    editorScrollContainerRef,
    markdownSourceEditorRef: mdMode.markdownSourceEditorRef,
    editorInstanceKey: editorInstanceMemoKey,
    handledPluginNavigationRequestRef,
    setIsMobileViewport: prefs.setIsMobileViewport,
    setIsDesktopColumn: prefs.setIsDesktopColumn,
    setIsMobileEditing: prefs.setIsMobileEditing,
    setMobileToolbarOpen: prefs.setMobileToolbarOpen,
    setMemoFields,
    setMobilePlainText,
    setHydratedEditorMemoId,
    setImagePreview,
    setHasUnsavedChanges: saveStatus.setHasUnsavedChanges,
    setSaveState: saveStatus.setSaveState,
    setSaveConflictInfo: saveStatus.setSaveConflictInfo,
    setStorageSaveError: persistence.setStorageSaveError,
    markDirtyStatus: saveStatus.markDirtyStatus,
    markDirty: persistence.markDirty,
    persistCurrentDraft: persistence.persistCurrentDraft,
    applyPropertyFields: persistence.applyPropertyFields,
    focusMobileInputTarget,
    insertResourceFiles: upload.insertResourceFiles,
    openNoteSearchWithQuery: noteSearch.openWithQuery,
  });

  useEditorReadingPosition({
    scope: localDataScope,
    memoId: editorIsHydratedForCurrentMemo && memo ? memo.id : null,
    instanceKey: editorInstanceMemoKey,
    editor,
    container: layout.editorScrollContainer,
    markdown: useMarkdownSourceEditor,
    markdownEditor: mdMode.readyMarkdownEditor,
    mobileInput: prefs.useMobilePlainTextEditor ? mobileTextAreaRef : null,
    allowCaret: !prefs.isMobileViewport && !prefs.effectiveReadOnly,
    explicitNavigation: Boolean(
      noteSearch.highlightQuery.trim()
      || (pluginNavigationRequest && pluginNavigationRequest.noteId === memo?.id)
      || (memo && memo.id === mobileDefaultEditMemoId),
    ),
  });

  const docActions = useEditorDocumentActions({
    canShareMemo: Boolean(memo && !prefs.readOnly),
    documentActionRequest,
    editor,
    editorInstanceMemoKey,
    editorIsHydratedForCurrentMemo,
    effectiveReadOnly: prefs.effectiveReadOnly,
    getMobilePlainTextValue: persistence.getMobilePlainTextValue,
    hydratedEditorMemoId,
    markdownSource: mdMode.markdownSource,
    markdownSourceEditorRef: mdMode.markdownSourceEditorRef,
    mobileTextAreaRef,
    memo,
    noteProse,
    notebookName: prefs.notebookName ?? "",
    onDocumentActionConsumed,
    onSaveAsTemplate,
    tagsText,
    title,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
  });

  const shortcuts = useEditorShortcutTokens({
    memoId: memo?.id,
    memoRef,
    editorRef,
    titleInputRef,
    markdownSourceEditorRef: mdMode.markdownSourceEditorRef,
    hasUnsavedChanges: saveStatus.hasUnsavedChanges,
    hasUnsavedChangesRef: saveStatus.hasUnsavedChangesRef,
    readOnly: prefs.readOnly,
    effectiveReadOnly: prefs.effectiveReadOnly,
    isMobileViewport: prefs.isMobileViewport,
    isMarkdownMode: mdMode.isMarkdownMode,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    desktopReadingProtection: prefs.desktopReadingProtection,
    setDesktopReadingProtection: prefs.setDesktopReadingProtection,
    toggleDesktopReadingProtection: prefs.toggleDesktopReadingProtection,
    handleMarkdownModeChange: mdMode.handleMarkdownModeChange,
    toggleEditorOutline: prefs.toggleEditorOutline,
    openAiAssistant: selectionAi.openAiAssistant,
    focusMobileInputTarget,
    saveState: saveStatus.saveState,
    saveMutationPending: persistence.saveMutationPending,
    mutateSaveAsync: persistence.mutateSaveAsync,
    onSyncRequested,
    historyOpen,
    shareOpen: docActions.shareOpen,
    mobileNotebookSheetOpen: prefs.mobileNotebookSheetOpen,
    noteLinkPickerOpen: linkInteractions.noteLinkPickerOpen,
    externalLinkDialogOpen: linkDialogs.externalLinkDialogOpen,
    resourceDialog: resourceActions.dialog,
    imagePreview,
    aiAssistantOpenToken,
    readingProtectionToggleToken,
    editorModeToggleToken,
    outlineToggleToken,
    titleFocusToken,
    bodyFocusToken,
    saveAndSyncToken,
    t,
  });

  const resourceHandlers = useEditorResourceHandlers({
    memoId: memo?.id,
    memoRef,
    editor,
    editorRef,
    repository,
    queryClient,
    isMarkdownMode: mdMode.isMarkdownMode,
    effectiveReadOnly: prefs.effectiveReadOnly,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    insertResourceFiles: upload.insertResourceFiles,
    startVoiceRecordingRef: extensions.startVoiceRecordingRef,
    resourceDialog: resourceActions.dialog,
    resourceFilename: resourceActions.filename,
    resourceActionPending: resourceActions.pending,
    clearResourceActionError: resourceActions.clearError,
    completeResourceAction: resourceActions.completeAction,
    failResourceAction: resourceActions.failAction,
    hideResourceMenu: resourceActions.hideMenu,
    openResourceActionDialog: resourceActions.openDialog,
    startResourceAction: resourceActions.startAction,
    t,
  });

  const mobilePlain = useEditorMobilePlainText({
    editor,
    readOnly: prefs.readOnly,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    memoFields,
    title,
    tagsText,
    hasUnsavedChanges: saveStatus.hasUnsavedChanges,
    saveMutationPending: persistence.saveMutationPending,
    saveState: saveStatus.saveState,
    memoRef,
    hydratingRef,
    hydratedMemoIdRef,
    hasUnsavedChangesRef: saveStatus.hasUnsavedChangesRef,
    mobileTextAreaRef,
    mobileDraftTimerRef,
    mobileSaveTimerRef,
    getMobilePlainTextValue: persistence.getMobilePlainTextValue,
    persistCurrentDraft: persistence.persistCurrentDraft,
    focusMobileInputTarget,
    mutateSave: persistence.mutateSave,
    saveMutation: persistence.saveMutation,
    setMobilePlainText,
    setHasUnsavedChanges: saveStatus.setHasUnsavedChanges,
    setSaveState: saveStatus.setSaveState,
    setIsMobileEditing: prefs.setIsMobileEditing,
    setMobileToolbarOpen: prefs.setMobileToolbarOpen,
    onMobileDefaultEditConsumed,
    onBackToList,
    t,
  });

  if (isSelectionMode) return <EditorPaneEmptyState kind="selection" selectionActionBar={selectionActionBar} />;
  if (isLoading && !memo) return <EditorPaneEmptyState kind="loading" selectionActionBar={selectionActionBar} />;
  if (!memo) return <EditorPaneEmptyState kind="empty" selectionActionBar={selectionActionBar} />;

  const { aiDraftEditor } = selectionAi;

  const chrome = computeEditorPaneChrome({
    hasUnsavedChanges: saveStatus.hasUnsavedChanges,
    saveState: saveStatus.saveState,
    saveMutationPending: persistence.saveMutationPending,
    notebookUpdatePending: persistence.notebookUpdatePending,
    imageUploadState: upload.imageUploadState,
    uploadProgressText: upload.uploadProgressText,
    uploadConfirmedLabel: upload.uploadConfirmedLabel,
    characterCount: persistence.characterCount,
    editorColumnWidth: layout.editorColumnWidth,
    editorScrollbarGutter: layout.editorScrollbarGutter,
    isDesktopColumn: prefs.isDesktopColumn,
    isMobileViewport: prefs.isMobileViewport,
    useMobilePlainTextEditor: prefs.useMobilePlainTextEditor,
    useMarkdownSourceEditor,
    phonePreviewOpen: prefs.phonePreviewOpen,
    editorOutlineCollapsed: prefs.editorOutlineCollapsed,
    desktopFocusMode: Boolean(desktopFocusMode),
    desktopFocusWidth,
    t,
  });
  const currentMarkdownForAi = persistence.getCurrentMarkdownForAi();

  return (
    <div className="relative flex h-full min-w-0 bg-transparent">
      <div ref={layout.editorColumnRef} className="relative flex h-full min-w-0 min-h-0 flex-1 flex-col">
        {selectionActionBar}
        <EditorPaneLinkDialogs
          memoId={memo.id}
          useMarkdownSourceEditor={useMarkdownSourceEditor}
          useMobilePlainTextEditor={prefs.useMobilePlainTextEditor}
          linkDialogs={linkDialogs}
          linkInteractions={linkInteractions}
          loadTargetMemoHeadingsRef={extensions.loadTargetMemoHeadingsRef}
        />
        <EditorPaneHeader
          memo={memo}
          editor={editor}
          repository={repository}
          localDataScope={localDataScope}
          title={title}
          tagsText={tagsText}
          currentMarkdownForAi={currentMarkdownForAi}
          characterCount={persistence.characterCount}
          readOnly={prefs.readOnly}
          effectiveReadOnly={prefs.effectiveReadOnly}
          isTrashReadOnly={prefs.isTrashReadOnly}
          desktopFocusMode={Boolean(desktopFocusMode)}
          desktopFocusWidth={desktopFocusWidth}
          onToggleDesktopFocusMode={onToggleDesktopFocusMode}
          onChangeDesktopFocusWidth={onChangeDesktopFocusWidth}
          focusWidthLayout={chrome.focusWidthLayout}
          focusContentMaxWidth={chrome.focusContentMaxWidth}
          isDesktopColumn={prefs.isDesktopColumn}
          editorColumnMatchesArticle={chrome.editorColumnMatchesArticle}
          editorScrollbarGutter={layout.editorScrollbarGutter}
          editorColumnWidth={layout.editorColumnWidth}
          titleStatusClearancePx={layout.titleStatusClearancePx}
          setHeaderTitleSlot={layout.setHeaderTitleSlot}
          setHeaderStatusCluster={layout.setHeaderStatusCluster}
          titleInputRef={titleInputRef}
          onFocusBody={shortcuts.focusBody}
          readingSize={readingSize ?? noteProse.fontSize}
          onReadingSizeChange={setReadingSize}
          fileInputRef={fileInputRef}
          editingMemoIdRef={editingMemoIdRef}
          noteSearchInputRef={noteSearch.inputRef}
          editorScrollContainer={layout.editorScrollContainer}
          hasUnsavedChanges={saveStatus.hasUnsavedChanges}
          saveState={saveStatus.saveState}
          saveLabel={chrome.saveLabel}
          saveStateClassName={chrome.saveStateClassName}
          savedQuietly={chrome.savedQuietly}
          saveStatusLabel={chrome.saveStatusLabel}
          saveStatusReason={persistence.saveStatusReason}
          saveConflictReason={persistence.saveConflictReason}
          storageSaveError={persistence.storageSaveError}
          saveMutationPending={persistence.saveMutationPending}
          conflictActionPending={persistence.conflictActionPending}
          conflictActionMessage={persistence.conflictActionMessage}
          imageUploadState={upload.imageUploadState}
          uploadProgressText={upload.uploadProgressText}
          uploadConfirmedLabel={upload.uploadConfirmedLabel}
          mobileStatusLabel={chrome.mobileStatusLabel}
          mobileStatusClassName={chrome.mobileStatusClassName}
          mobileDoneDisabled={chrome.mobileDoneDisabled}
          mobileEditingActive={prefs.mobileEditingActive}
          mobileToolbarOpen={prefs.mobileToolbarOpen}
          setMobileToolbarOpen={prefs.setMobileToolbarOpen}
          desktopToolbarVisible={prefs.desktopToolbarVisible}
          onToggleDesktopToolbarVisible={prefs.toggleDesktopToolbarVisible}
          mobileNotebookSheetOpen={prefs.mobileNotebookSheetOpen}
          setMobileNotebookSheetOpen={prefs.setMobileNotebookSheetOpen}
          notebookOptions={prefs.notebookOptions}
          notebookUpdatePending={persistence.notebookUpdatePending}
          rowTableLink={rowTableLink}
          desktopReadingProtection={prefs.desktopReadingProtection}
          shortcutSettings={shortcutSettings}
          showCompactDocumentOutline={chrome.showCompactDocumentOutline}
          editorIsHydratedForCurrentMemo={editorIsHydratedForCurrentMemo}
          useMarkdownSourceEditor={useMarkdownSourceEditor}
          useMobilePlainTextEditor={prefs.useMobilePlainTextEditor}
          isMobileViewport={prefs.isMobileViewport}
          editorView={shortcuts.editorView}
          showMagazineCover={readingStyle.showMagazineCover}
          showChapterNavigation={readingStyle.showChapterNavigation}
          readingStyleSaveError={readingStyleSaveError}
          setReadingStyleSaveError={setReadingStyleSaveError}
          isMemoShared={prefs.isMemoShared}
          canRecordVoice={resourceHandlers.canRecordVoice}
          isVoiceRecordingActive={resourceHandlers.isVoiceRecordingActive}
          voiceRecorder={resourceHandlers.voiceRecorder}
          primaryConnectorLink={shortcuts.primaryConnectorLink}
          memoConnectorLinksCount={shortcuts.memoConnectorLinks.length}
          connectorHasConflict={shortcuts.connectorHasConflict}
          connectorHasLocalChanges={shortcuts.connectorHasLocalChanges}
          connectorButtonTooltip={shortcuts.connectorButtonTooltip}
          phonePreviewOpen={prefs.phonePreviewOpen}
          wechatCopyState={docActions.wechatCopyState}
          sharedOwnerLabel={sharedOwnerLabel}
          sharedNotebookName={sharedNotebookName}
          noteSearchOpen={noteSearch.searchOpen}
          noteSearchFocusRequestToken={noteSearch.focusRequestToken}
          noteSearchQuery={noteSearch.query}
          noteSearchReplacement={noteSearch.replacement}
          noteSearchReplaceOpen={noteSearch.replaceOpen}
          noteSearchRegexEnabled={noteSearch.regexEnabled}
          noteSearchRegexInvalid={noteSearch.regexInvalid}
          noteSearchMatchCount={noteSearch.matches.length}
          noteSearchMatchLabel={noteSearch.matchLabel}
          setNoteSearchQuery={noteSearch.setQuery}
          setNoteSearchReplacement={noteSearch.setReplacement}
          toggleNoteSearchRegex={noteSearch.toggleRegex}
          moveNoteSearchMatch={noteSearch.moveMatch}
          replaceAllNoteSearchMatches={noteSearch.replaceAllMatches}
          closeNoteSearch={noteSearch.closeSearch}
          openNoteSearch={() => noteSearch.openSearch()}
          openNoteReplace={noteSearch.openReplace}
          externalLinkActive={linkDialogs.externalLinkActive}
          pluginTaskActions={extensions.pluginTaskActions}
          pastedBookmarkPrompt={linkInteractions.pastedBookmarkPrompt}
          setPastedBookmarkPrompt={linkInteractions.setPastedBookmarkPrompt}
          onTitleChange={persistence.handleTitleChange}
          onTagsChange={persistence.handleTagsChange}
          onNotebookChange={persistence.handleNotebookChange}
          onOpenRowTableLink={() => {
            if (!rowTableLink) return;
            void (async () => {
              if (saveStatus.hasUnsavedChangesRef.current) await persistence.mutateSaveAsync();
              rowTableLink.onOpen();
            })().catch(() => saveStatus.setSaveState("error"));
          }}
          onToggleDesktopReadingProtection={prefs.toggleDesktopReadingProtection}
          onOpenShare={() => docActions.setShareOpen(true)}
          onOpenConnectorPush={() => shortcuts.setConnectorPushOpen(true)}
          onOpenHistory={() => setHistoryOpen(true)}
          onOpenExecutionCenter={onOpenExecutionCenter}
          onMobileBack={mobilePlain.handleMobileBack}
          onMobileDone={mobilePlain.handleMobileDone}
          onInsertResourceFiles={upload.insertResourceFiles}
          onToggleVoiceRecording={resourceHandlers.handleToggleVoiceRecording}
          onCreatePoster={onCreatePoster ? () => {
            const selection = editor?.state.selection;
            const text = selection && !selection.empty ? editor?.state.doc.textBetween(selection.from, selection.to, "\n") ?? "" : editor?.getText() ?? memo?.contentText ?? "";
            void (async () => { if (!memo) return; if (saveStatus.hasUnsavedChangesRef.current) await persistence.mutateSaveAsync(); await onCreatePoster(memoRef.current ?? memo, text); })().catch(() => saveStatus.setSaveState("error"));
          } : undefined}
          onTogglePhonePreview={() => prefs.handlePhonePreviewChange(!prefs.phonePreviewOpen)}
          onCopyToWeChat={() => void docActions.handleCopyToWeChat()}
          onCopyMemoId={() => void persistence.handleCopyMemoId()}
          onCopyMarkdown={() => void docActions.handleCopyMarkdown()}
          onCopySelectedMarkdown={() => void docActions.handleCopySelectedMarkdown(true)}
          hasSelectionInMoreMenu={docActions.hasSelectionInMoreMenu}
          onDuplicateMemo={onDuplicateMemo ? () => onDuplicateMemo(memo) : undefined}
          onOpenInNewWindow={onOpenInNewWindow ? () => onOpenInNewWindow(memo.id) : undefined}
          onExportMarkdown={docActions.handleExportMarkdown}
          onExportHtml={() => void docActions.handleExportHtml()}
          onExportPdf={() => docActions.handleExportPdf()}
          onOpenImageShare={docActions.handleOpenImageShare}
          onMoreMenuOpenChange={docActions.handleMoreMenuOpenChange}
          onRestoreMemo={() => void onRestored(memo.id)}
          onPermanentDeleteMemo={() => void onPermanentDeleted(memo.id)}
          onSaveAsTemplate={docActions.handleSaveAsTemplate}
          onDeleteMemo={() => void onDeleted(memo.id)}
          onSelectEditorView={shortcuts.selectEditorView}
          onMarkdownModeChange={mdMode.handleMarkdownModeChange}
          onPickExternalLink={linkDialogs.openExternalLinkDialog}
          onPickNoteLink={linkInteractions.openNoteLinkPicker}
          onPickMathFormula={() => linkDialogs.openMathFormula()}
          onInsertEmbeddedWhiteboard={() => extensions.insertEmbeddedWhiteboardRef.current()}
          onConvertPastedUrlToBookmarkCard={linkInteractions.convertPastedUrlToBookmarkCard}
          onAdoptCloudAndReload={persistence.handleAdoptCloudAndReload}
          onCopyLocalDraft={persistence.handleCopyLocalDraft}
          onRetrySave={persistence.mutateSave}
        />

        <EditorPaneCanvas
          memo={memo}
          editor={editor}
          title={title}
          tagsText={tagsText}
          noteProse={prefs.isMobileViewport && !prefs.mobileEditingActive && readingSize ? { ...noteProse, fontSize: readingSize } : noteProse}
          noteProseStyle={noteProseStyle}
          showMagazineCover={readingStyle.showMagazineCover}
          showChapterNavigation={readingStyle.showChapterNavigation}
          desktopFocusMode={Boolean(desktopFocusMode)}
          focusZoom={layout.focusZoom}
          focusZoomVisible={layout.focusZoomVisible}
          focusWidthLayout={chrome.focusWidthLayout}
          focusContentMaxWidth={chrome.focusContentMaxWidth}
          isDesktopColumn={prefs.isDesktopColumn}
          isMobileViewport={prefs.isMobileViewport}
          effectiveReadOnly={prefs.effectiveReadOnly}
          useMobilePlainTextEditor={prefs.useMobilePlainTextEditor}
          useMarkdownSourceEditor={useMarkdownSourceEditor}
          editorPaneTight={chrome.editorPaneTight}
          compactEditorReadingGutter={chrome.compactEditorReadingGutter}
          editorScrollbarGutter={layout.editorScrollbarGutter}
          setEditorScrollContainerRef={layout.setEditorScrollContainerRef}
          editorScrollContainer={layout.editorScrollContainer}
          editorCanvasInteractionVersionRef={editorCanvasInteractionVersionRef}
          insertResourceFiles={upload.insertResourceFiles}
          mobileTextAreaRef={mobileTextAreaRef}
          mobilePlainText={mobilePlainText}
          spellcheckEnabled={spellcheckEnabled}
          onMobileClipboardInput={mobilePlain.handleMobileClipboardInput}
          onMobilePromptInput={mobilePlain.handleMobilePromptInput}
          markdownMenuAnchorRef={selectionAi.markdownMenuAnchorRef}
          richTableEditBlocked={richTableEditBlocked}
          markdownSourceEditorRef={mdMode.markdownSourceEditorRef}
          editorInstanceKey={editorInstanceMemoKey}
          noteSearchHighlightQuery={noteSearch.highlightQuery}
          noteSearchHighlightIndex={noteSearch.highlightIndex}
          noteSearchHighlightRegex={noteSearch.highlightRegex}
          markdownSource={mdMode.markdownSource}
          onMarkdownSourceChange={persistence.handleMarkdownSourceChange}
          onUploadMarkdownPasteFiles={upload.uploadMarkdownPasteFiles}
          markdownTheme={markdownTheme}
          onOpenAiAssistant={selectionAi.openAiAssistant}
          onOpenExternalLinkDialog={linkDialogs.openExternalLinkDialog}
          onSyncMarkdownAiMenu={selectionAi.syncMarkdownAiMenu}
          onMarkdownSourceReady={mdMode.handleMarkdownSourceReady}
          markdownAiMenu={selectionAi.markdownAiMenu}
          onRequestSelectionAi={selectionAi.requestSelectionAi}
          onCopySelectedMarkdown={() => void docActions.handleCopySelectedMarkdown(false)}
          onEditorClickCapture={linkInteractions.handleEditorClickCapture}
          onEditorMouseOver={linkInteractions.handleEditorMouseOver}
          onEditorMouseOut={linkInteractions.handleEditorMouseOut}
          onEditorFocusCapture={linkInteractions.handleEditorFocusCapture}
          onEditorBlurCapture={linkInteractions.handleEditorBlurCapture}
          aiBubbleMenu={aiBubbleMenu}
          attachmentTranscriptContext={resourceHandlers.attachmentTranscriptContext}
          phonePreviewOpen={prefs.phonePreviewOpen}
          showDocumentOutline={chrome.showDocumentOutline}
          editorIsHydratedForCurrentMemo={editorIsHydratedForCurrentMemo}
          editingMemoIdRef={editingMemoIdRef}
          setOutlineContent={layout.setOutlineContent}
          collapsedOutlineAnchor={layout.collapsedOutlineAnchor}
          setCollapsedOutlineAnchor={layout.setCollapsedOutlineAnchor}
          editorOutlineCollapsed={prefs.editorOutlineCollapsed}
          shortcutSettings={shortcutSettings}
          onEditorOutlineCollapsedChange={prefs.handleEditorOutlineCollapsedChange}
        />

        <EditorPaneOverlays
          memo={memo}
          editor={editor}
          repository={repository}
          title={title}
          readOnly={prefs.readOnly}
          effectiveReadOnly={prefs.effectiveReadOnly}
          isMobileViewport={prefs.isMobileViewport}
          mobileEditingActive={prefs.mobileEditingActive}
          useMobilePlainTextEditor={prefs.useMobilePlainTextEditor}
          aiAssistantOpen={prefs.aiAssistantOpen}
          shortcutSettings={shortcutSettings}
          editorScrollContainerRef={editorScrollContainerRef}
          setAiLauncher={layout.setAiLauncher}
          noteLinkHintPosition={linkInteractions.noteLinkHintPosition}
          noteLinkModifier={linkInteractions.noteLinkModifier}
          imagePreview={imagePreview}
          onCloseImagePreview={() => setImagePreview(null)}
          resourceMenuTarget={resourceActions.menuTarget}
          resourceMenuLabels={resourceHandlers.resourceMenuLabels}
          onResourceDownload={(target) => void resourceHandlers.handleResourceDownload(target)}
          onResourceCopy={resourceHandlers.handleResourceCopy}
          onResourceTranscribe={(target) => void resourceHandlers.handleResourceTranscribe(target)}
          onOpenResourceDialog={resourceHandlers.openResourceDialog}
          onCancelResourceMenuHide={linkInteractions.cancelResourceMenuHide}
          onScheduleResourceMenuHide={linkInteractions.scheduleResourceMenuHide}
          resourceDialog={resourceActions.dialog}
          resourceDialogLabels={resourceHandlers.resourceDialogLabels}
          resourceFilename={resourceActions.filename}
          resourceActionPending={resourceActions.pending}
          resourceActionError={resourceActions.error}
          onResourceFilenameChange={resourceActions.setFilename}
          onCloseResourceDialog={resourceActions.closeDialog}
          onResourceRename={resourceHandlers.handleResourceRename}
          onResourceDelete={resourceHandlers.handleResourceDelete}
          memoIdCopyNotice={persistence.memoIdCopyNotice}
          markdownCopyNotice={docActions.markdownCopyNotice}
          resourceCopyNotice={resourceHandlers.resourceCopyNotice}
          wechatCopyState={docActions.wechatCopyState}
          wechatCopyError={docActions.wechatCopyError}
          onOpenAiAssistant={selectionAi.openAiAssistant}
          onRequestMobileNativeEdit={onRequestMobileNativeEdit}
          onStartMobileEditing={() => {
            prefs.setIsMobileEditing(true);
            window.requestAnimationFrame(() => focusMobileInputTarget());
          }}
          historyOpen={historyOpen}
          getMobilePlainTextValue={persistence.getMobilePlainTextValue}
          onCloseHistory={() => setHistoryOpen(false)}
          onHistoryRestored={async (restoredMemo) => {
            saveStatus.setHasUnsavedChanges(false);
            await onSaved(restoredMemo);
            setHistoryOpen(false);
          }}
          imgBedFailureDialog={imgBed.failureDialog}
          shareOpen={docActions.shareOpen}
          onShareOpenChange={docActions.setShareOpen}
          connectorPushOpen={shortcuts.connectorPushOpen}
          onConnectorPushOpenChange={shortcuts.setConnectorPushOpen}
          onConnectorMemoUpdated={() => {
            void onRestored(memo.id);
          }}
          imageShareSource={docActions.imageShareSource}
          onImageShareOpenChange={docActions.handleImageShareOpenChange}
        />
      </div>
      <AiSidebarErrorBoundary open={prefs.aiAssistantOpen} onOpenChange={prefs.setAiSidebarOpen}>
        <AiSidebar
          open={prefs.aiAssistantOpen}
          onOpenChange={prefs.setAiSidebarOpen}
          companionAvailable={companionAvailable}
          selectionMarkdown={selectionAi.selectionPin?.memoId === memo.id ? selectionAi.selectionPin.sentText : ""}
          selectionPin={selectionAi.selectionPin?.memoId === memo.id ? selectionAi.selectionPin : null}
          selectionRequest={selectionAi.selectionRequest}
          onDismissSelectionPin={() => selectionAi.setSelectionPin(null)}
          onReplaceSelection={selectionAi.replacePinnedSelection}
          aiDraftEditor={aiDraftEditor}
          localDataScope={localDataScope}
          contentMarkdown={currentMarkdownForAi}
          memoId={memo.id}
          notebookId={memo.notebookId}
          notebookTitle={prefs.notebookName}
          noteTitle={title}
          beforeCompanionApply={beforeCompanionApply}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenCompanionNote}
        />
      </AiSidebarErrorBoundary>
    </div>
  );
};
