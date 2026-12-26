import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { MemoDetail, Notebook } from "@edgeever/shared";
import { readAiSidebarOpen, writeAiSidebarOpen } from "@/components/ai-sidebar/AiSidebar";
import { api } from "@/lib/api";
import {
  getNotebookMoveOptions,
  readDesktopReadingProtectionPreference,
  readEditorOutlineCollapsedPreference,
  readEditorPhonePreviewPreference,
  readEditorToolbarVisiblePreference,
  writeDesktopReadingProtectionPreference,
  writeEditorOutlineCollapsedPreference,
  writeEditorPhonePreviewPreference,
  writeEditorToolbarVisiblePreference,
  type DesktopFocusWidth,
} from "@/lib/app-helpers";
import {
  EDITOR_ARTICLE_ROW_GAP_PX,
  EDITOR_PANE_TIGHT_PX,
  resolveDesktopFocusWidthLayout,
  shouldCompactEditorReadingGutter,
} from "@/lib/editor-reading-gutter";
import { isLocalMemoId } from "@/lib/local-mirror";
import { memoShareQueryKey } from "@/lib/memo-share-query";
import { EDITOR_CONTENT_MAX_WIDTH, EDITOR_OUTLINE_WIDTH } from "@/lib/workspace-ui";
import { MOBILE_EDITOR_QUERY } from "./editor-pane-helpers";
import { getEditorSaveChrome } from "./editor-save-chrome";
import type { EditorSavePhase } from "./useEditorSaveStatus";

type UseEditorPanePreferencesParams = {
  memo: MemoDetail | null;
  notebooks: Notebook[];
  isTrashView: boolean;
  readOnlyProp: boolean;
  sharedNotebookName: string | null;
  mobileDefaultEditMemoId: string | null;
  demoMode: boolean;
  closeNoteReplaceRef: MutableRefObject<() => void>;
};

export function useEditorPanePreferences({
  memo,
  notebooks,
  isTrashView,
  readOnlyProp,
  sharedNotebookName,
  mobileDefaultEditMemoId,
  demoMode,
  closeNoteReplaceRef,
}: UseEditorPanePreferencesParams) {
  const [aiAssistantOpen, setAiAssistantOpenState] = useState(readAiSidebarOpen);
  const setAiSidebarOpen = useCallback((open: boolean) => {
    setAiAssistantOpenState(open);
    writeAiSidebarOpen(open);
  }, []);
  const [mobileNotebookSheetOpen, setMobileNotebookSheetOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia(MOBILE_EDITOR_QUERY).matches,
  );
  const [isDesktopColumn, setIsDesktopColumn] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia("(min-width: 1024px)").matches,
  );
  const [isMobileEditing, setIsMobileEditing] = useState(false);
  const [desktopReadingProtection, setDesktopReadingProtection] = useState(readDesktopReadingProtectionPreference);
  const [mobileToolbarOpen, setMobileToolbarOpen] = useState(false);
  const [desktopToolbarVisible, setDesktopToolbarVisible] = useState(readEditorToolbarVisiblePreference);
  const [editorOutlineCollapsed, setEditorOutlineCollapsed] = useState(() =>
    readEditorOutlineCollapsedPreference({ defaultCollapsed: !demoMode }),
  );
  const [phonePreviewOpen, setPhonePreviewOpen] = useState(readEditorPhonePreviewPreference);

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

  const toggleDesktopToolbarVisible = useCallback(() => {
    setDesktopToolbarVisible((visible) => {
      const nextVisible = !visible;
      writeEditorToolbarVisiblePreference(nextVisible);
      return nextVisible;
    });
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
  }, [closeNoteReplaceRef, desktopReadingProtection, setAiSidebarOpen]);

  return {
    aiAssistantOpen,
    setAiSidebarOpen,
    mobileNotebookSheetOpen,
    setMobileNotebookSheetOpen,
    isMobileViewport,
    setIsMobileViewport,
    isDesktopColumn,
    setIsDesktopColumn,
    isMobileEditing,
    setIsMobileEditing,
    desktopReadingProtection,
    setDesktopReadingProtection,
    mobileToolbarOpen,
    setMobileToolbarOpen,
    desktopToolbarVisible,
    toggleDesktopToolbarVisible,
    editorOutlineCollapsed,
    phonePreviewOpen,
    notebookOptions,
    notebookName,
    isTrashReadOnly,
    readOnly,
    isMemoShared,
    mobileEditingActive,
    effectiveReadOnly,
    useMobilePlainTextEditor,
    toggleDesktopReadingProtection,
    handleEditorOutlineCollapsedChange,
    handlePhonePreviewChange,
    toggleEditorOutline,
  };
}

type ComputeEditorPaneChromeParams = {
  hasUnsavedChanges: boolean;
  saveState: EditorSavePhase;
  saveMutationPending: boolean;
  notebookUpdatePending: boolean;
  imageUploadState: "idle" | "compressing" | "uploading" | "error";
  uploadProgressText: string | null;
  uploadConfirmedLabel: string | null;
  characterCount: number;
  editorColumnWidth: number;
  editorScrollbarGutter: number;
  isDesktopColumn: boolean;
  isMobileViewport: boolean;
  useMobilePlainTextEditor: boolean;
  useMarkdownSourceEditor: boolean;
  phonePreviewOpen: boolean;
  editorOutlineCollapsed: boolean;
  desktopFocusMode: boolean;
  desktopFocusWidth: DesktopFocusWidth;
  t: TFunction;
};

export function computeEditorPaneChrome({
  hasUnsavedChanges,
  saveState,
  saveMutationPending,
  notebookUpdatePending,
  imageUploadState,
  uploadProgressText,
  uploadConfirmedLabel,
  characterCount,
  editorColumnWidth,
  editorScrollbarGutter,
  isDesktopColumn,
  isMobileViewport,
  useMobilePlainTextEditor,
  useMarkdownSourceEditor,
  phonePreviewOpen,
  editorOutlineCollapsed,
  desktopFocusMode,
  desktopFocusWidth,
  t,
}: ComputeEditorPaneChromeParams) {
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

  const mobileDoneDisabled =
    saveMutationPending ||
    notebookUpdatePending ||
    imageUploadState === "compressing" ||
    imageUploadState === "uploading";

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

  return {
    saveLabel,
    saveStateClassName,
    mobileStatusLabel,
    mobileStatusClassName,
    mobileDoneDisabled,
    editorColumnMatchesArticle,
    editorPaneTight,
    showDocumentOutline,
    showCompactDocumentOutline,
    focusWidthLayout,
    focusContentMaxWidth,
    compactEditorReadingGutter,
    savedQuietly,
    saveStatusLabel,
  };
}
