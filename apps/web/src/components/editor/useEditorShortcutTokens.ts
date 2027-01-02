import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import type { TFunction } from "i18next";
import type { MemoDetail } from "@edgeever/shared";
import { formatConnectorProviderShortName } from "@/components/settings/ConnectorProviderIcon";
import { api } from "@/lib/api";
import { writeDesktopReadingProtectionPreference } from "@/lib/app-helpers";
import { saveAndSyncEditor } from "@/lib/editor-shortcuts";
import { isLocalMemoId } from "@/lib/local-mirror";
import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";
import { isEditorReady } from "./editor-pane-helpers";
import type { ImagePreviewRequestDetail } from "./ResizableImage";
import type { ResourceDialogState } from "./useEditorResourceActions";

type UseEditorShortcutTokensParams = {
  memoId: string | undefined;
  memoRef: MutableRefObject<MemoDetail | null>;
  editorRef: MutableRefObject<Editor | null>;
  titleInputRef: MutableRefObject<HTMLInputElement | null>;
  markdownSourceEditorRef: MutableRefObject<MarkdownSourceEditorRef | null>;
  hasUnsavedChanges: boolean;
  hasUnsavedChangesRef: MutableRefObject<boolean>;
  readOnly: boolean;
  effectiveReadOnly: boolean;
  isMobileViewport: boolean;
  isMarkdownMode: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  desktopReadingProtection: boolean;
  setDesktopReadingProtection: (value: boolean) => void;
  toggleDesktopReadingProtection: () => void;
  handleMarkdownModeChange: () => void;
  toggleEditorOutline: () => void;
  openAiAssistant: () => void;
  focusMobileInputTarget: () => void;
  saveState: string;
  saveMutationPending: boolean;
  mutateSaveAsync: () => Promise<unknown>;
  onSyncRequested: () => Promise<void>;
  historyOpen: boolean;
  shareOpen: boolean;
  mobileNotebookSheetOpen: boolean;
  noteLinkPickerOpen: boolean;
  externalLinkDialogOpen: boolean;
  resourceDialog: ResourceDialogState | null;
  imagePreview: ImagePreviewRequestDetail | null;
  aiAssistantOpenToken: number;
  readingProtectionToggleToken: number;
  editorModeToggleToken: number;
  outlineToggleToken: number;
  titleFocusToken: number;
  bodyFocusToken: number;
  saveAndSyncToken: number;
  t: TFunction;
};

export function useEditorShortcutTokens({
  memoId,
  memoRef,
  editorRef,
  titleInputRef,
  markdownSourceEditorRef,
  hasUnsavedChanges,
  hasUnsavedChangesRef,
  readOnly,
  effectiveReadOnly,
  isMobileViewport,
  isMarkdownMode,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  desktopReadingProtection,
  setDesktopReadingProtection,
  toggleDesktopReadingProtection,
  handleMarkdownModeChange,
  toggleEditorOutline,
  openAiAssistant,
  focusMobileInputTarget,
  saveState,
  saveMutationPending,
  mutateSaveAsync,
  onSyncRequested,
  historyOpen,
  shareOpen,
  mobileNotebookSheetOpen,
  noteLinkPickerOpen,
  externalLinkDialogOpen,
  resourceDialog,
  imagePreview,
  aiAssistantOpenToken,
  readingProtectionToggleToken,
  editorModeToggleToken,
  outlineToggleToken,
  titleFocusToken,
  bodyFocusToken,
  saveAndSyncToken,
  t,
}: UseEditorShortcutTokensParams) {
  const [connectorPushOpen, setConnectorPushOpen] = useState(false);

  const handledSaveAndSyncTokenRef = useRef(saveAndSyncToken);
  const handledReadingProtectionToggleTokenRef = useRef(readingProtectionToggleToken);
  const handledEditorModeToggleTokenRef = useRef(editorModeToggleToken);
  const handledOutlineToggleTokenRef = useRef(outlineToggleToken);
  const handledTitleFocusTokenRef = useRef(titleFocusToken);
  const handledBodyFocusTokenRef = useRef(bodyFocusToken);
  const handledAiAssistantOpenTokenRef = useRef(aiAssistantOpenToken);

  const memoConnectorLinksQuery = useQuery({
    queryKey: ["memo-connector-links", memoId],
    queryFn: () => api.listMemoConnectorLinks(memoId!),
    enabled: Boolean(memoId && !isLocalMemoId(memoId) && !readOnly),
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
      imagePreview,
  );

  useEffect(() => {
    if (handledAiAssistantOpenTokenRef.current === aiAssistantOpenToken) return;
    handledAiAssistantOpenTokenRef.current = aiAssistantOpenToken;
    if (editorShortcutBlocked || effectiveReadOnly || !memoRef.current) return;
    openAiAssistant();
  }, [aiAssistantOpenToken, editorShortcutBlocked, effectiveReadOnly, memoRef, openAiAssistant]);

  useEffect(() => {
    if (handledReadingProtectionToggleTokenRef.current === readingProtectionToggleToken) return;
    handledReadingProtectionToggleTokenRef.current = readingProtectionToggleToken;
    if (editorShortcutBlocked || isMobileViewport || readOnly || !memoRef.current) return;
    toggleDesktopReadingProtection();
  }, [editorShortcutBlocked, isMobileViewport, memoRef, readOnly, readingProtectionToggleToken, toggleDesktopReadingProtection]);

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
  }, [
    desktopReadingProtection,
    editorModeToggleToken,
    editorShortcutBlocked,
    handleMarkdownModeChange,
    setDesktopReadingProtection,
    useMobilePlainTextEditor,
  ]);

  const editorView = useMarkdownSourceEditor ? "markdown" as const : "rich" as const;
  const selectEditorView = useCallback((view: "rich" | "markdown") => {
    if (desktopReadingProtection) {
      setDesktopReadingProtection(false);
      writeDesktopReadingProtectionPreference(false);
    }
    if (view === "markdown" && !isMarkdownMode) handleMarkdownModeChange();
    if (view === "rich" && isMarkdownMode) handleMarkdownModeChange();
  }, [desktopReadingProtection, handleMarkdownModeChange, isMarkdownMode, setDesktopReadingProtection]);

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
  }, [editorShortcutBlocked, effectiveReadOnly, titleFocusToken, titleInputRef]);

  const focusBody = useCallback(() => {
    if (editorShortcutBlocked || effectiveReadOnly) return false;
    if (useMobilePlainTextEditor) {
      focusMobileInputTarget();
    } else if (useMarkdownSourceEditor) {
      if (!markdownSourceEditorRef.current) return false;
      markdownSourceEditorRef.current.focus();
    } else if (isEditorReady(editorRef.current) && editorRef.current.isEditable) {
      // Without a position Tiptap restores the caret from before the body lost focus.
      editorRef.current.commands.focus();
    } else {
      return false;
    }
    return true;
  }, [
    editorRef,
    editorShortcutBlocked,
    effectiveReadOnly,
    focusMobileInputTarget,
    markdownSourceEditorRef,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  ]);

  useEffect(() => {
    if (handledBodyFocusTokenRef.current === bodyFocusToken) return;
    handledBodyFocusTokenRef.current = bodyFocusToken;
    focusBody();
  }, [bodyFocusToken, focusBody]);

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
    editorRef,
    editorShortcutBlocked,
    effectiveReadOnly,
    hasUnsavedChangesRef,
    memoRef,
    mutateSaveAsync,
    onSyncRequested,
    saveAndSyncToken,
    saveMutationPending,
    saveState,
  ]);

  return {
    focusBody,
    connectorPushOpen,
    setConnectorPushOpen,
    memoConnectorLinks,
    primaryConnectorLink,
    connectorHasConflict,
    connectorHasLocalChanges,
    connectorButtonTooltip,
    editorView,
    selectEditorView,
  };
}
