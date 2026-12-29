import { useEffect, useLayoutEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Editor } from "@tiptap/react";
import type { Transaction } from "@tiptap/pm/state";
import {
  docToMarkdown,
  getFrontMatterSource,
  markdownToDoc,
  PLUGIN_EMBED_NODE_TYPE,
  pluginEmbedToMarkdown,
  resolveMemoContentDoc,
  type MemoDetail,
  type MemoEditSession,
  type TiptapDoc,
} from "@edgeever/shared";
import {
  getRichTextAiSelectionContext,
  getRichTextAiSelectionReplacement,
} from "@/lib/ai-selection-replacement";
import { api } from "@/lib/api";
import { isDesktopResourceRuntime } from "@/lib/desktop-resources";
import { scrollEditorToHeadingAnchor } from "@/lib/editor-heading-anchor";
import { readEmergencyDraft, removeEmergencyDraft } from "@/lib/emergency-draft";
import { localDb, selectNewestLocalDraft, type MemoUpdateSyncPayload } from "@/lib/local-db";
import { remapLocalDraftMemoId } from "@/lib/local-mirror";
import { shouldAcceptRemoteMemoDetail } from "@/lib/memo-detail-freshness";
import { getMemoSaveConflictInfoFromQueueItem, type MemoSaveConflictInfo } from "@/lib/memo-save-conflict";
import type { EdgeEverPluginHost, PluginEditorAdapter } from "@/lib/plugins/plugin-host";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  contentReferencesStagedResourceUrl,
  repairMemoStagedResourceUrls,
  repairTiptapStagedResourceUrls,
} from "@/lib/staged-resource-repair";
import { MEMO_ID_REMAPPED_EVENT } from "@/lib/sync-events";
import { getMemoUpdateQueueId, isMemoUpdateAlreadyApplied } from "@/lib/sync-queue";
import {
  resolveEditorDraftState,
  shouldReplaceEditorDocument,
  type EditorMemoFields,
} from "./editor-draft-state";
import {
  isEditorInstanceHydratedForMemo,
  remapEditorInstanceMemoIdentity,
  type EditorInstanceMemoIdentity,
} from "./editor-instance-identity";
import {
  createLocalEditSession,
  isCreatedMemoEditorFocused,
  isEditorReady,
  MOBILE_EDITOR_QUERY,
  releaseEditorMedia,
  requiresLocalEditSession,
  resetEditorDocument,
  setMobilePlainTextElementValue,
  shouldRetryCreatedMemoFocus,
  syncStatusToSaveState,
  type MobilePlainTextElement,
} from "./editor-pane-helpers";
import {
  pendingEditorInsertMatchesMemo,
  shouldInsertPendingEditorFiles,
  usablePendingInsertFiles,
} from "./editor-pending-insert";
import { resetEditorScrollPosition } from "./editor-mode-scroll";
import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";
import type { ImagePreviewRequestDetail } from "./ResizableImage";
import type { useEditorMarkdownMode } from "./useEditorMarkdownMode";
import type { EditorSavePhase } from "./useEditorSaveStatus";

type UseEditorHydrationParams = {
  memo: MemoDetail | null;
  editor: Editor | null;
  repository: EdgeEverRepository;
  pluginHost: EdgeEverPluginHost;
  isTrashView: boolean;
  readOnly: boolean;
  effectiveReadOnly: boolean;
  isMobileViewport: boolean;
  isMarkdownMode: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  markdownSource: string;
  setMarkdownSource: ReturnType<typeof useEditorMarkdownMode>["setMarkdownSource"];
  clearMarkdownSnapshot: ReturnType<typeof useEditorMarkdownMode>["clearMarkdownSnapshot"];
  hydrateMarkdownSource: ReturnType<typeof useEditorMarkdownMode>["hydrateMarkdownSource"];
  resetMarkdownMode: ReturnType<typeof useEditorMarkdownMode>["resetMarkdownMode"];
  title: string;
  tagsText: string;
  hydratedEditorMemoId: string | null;
  editorIsHydratedForCurrentMemo: boolean;
  hasUnsavedChanges: boolean;
  saveMutationPending: boolean;
  mobileDefaultEditMemoId: string | null;
  pendingInsertFiles: { memoId: string; files: File[] } | null;
  onPendingInsertFilesConsumed?: () => void;
  onMobileDefaultEditConsumed: () => void;
  pluginNavigationRequest?: { id: number; noteId: string; search?: string; heading?: string | null } | null;
  memoRef: MutableRefObject<MemoDetail | null>;
  editorRef: MutableRefObject<Editor | null>;
  editSessionRef: MutableRefObject<MemoEditSession | null>;
  memoFieldsRef: MutableRefObject<EditorMemoFields>;
  hydratingRef: MutableRefObject<boolean>;
  hydratedMemoIdRef: MutableRefObject<string | null>;
  editingMemoIdRef: MutableRefObject<string | null>;
  appliedEditorSourceKeyRef: MutableRefObject<string | null>;
  editorInstanceMemoIdentityRef: MutableRefObject<EditorInstanceMemoIdentity>;
  hasUnsavedChangesRef: MutableRefObject<boolean>;
  mobileTextAreaRef: MutableRefObject<MobilePlainTextElement | null>;
  editorScrollContainerRef: MutableRefObject<HTMLDivElement | null>;
  markdownSourceEditorRef: MutableRefObject<MarkdownSourceEditorRef | null>;
  editorInstanceKey: string | null;
  handledPluginNavigationRequestRef: MutableRefObject<number>;
  setIsMobileViewport: Dispatch<SetStateAction<boolean>>;
  setIsDesktopColumn: Dispatch<SetStateAction<boolean>>;
  setIsMobileEditing: Dispatch<SetStateAction<boolean>>;
  setMobileToolbarOpen: Dispatch<SetStateAction<boolean>>;
  setMemoFields: Dispatch<SetStateAction<EditorMemoFields>>;
  setMobilePlainText: Dispatch<SetStateAction<string>>;
  setHydratedEditorMemoId: Dispatch<SetStateAction<string | null>>;
  setImagePreview: Dispatch<SetStateAction<ImagePreviewRequestDetail | null>>;
  setHasUnsavedChanges: Dispatch<SetStateAction<boolean>>;
  setSaveState: Dispatch<SetStateAction<EditorSavePhase>>;
  setSaveConflictInfo: Dispatch<SetStateAction<MemoSaveConflictInfo | null>>;
  setStorageSaveError: Dispatch<SetStateAction<boolean>>;
  markDirtyStatus: () => void;
  markDirty: () => void;
  persistCurrentDraft: () => Promise<unknown>;
  applyPropertyFields: (source: string | null) => void;
  focusMobileInputTarget: () => void;
  insertResourceFiles: (files: File[], insertPos?: number) => boolean;
  openNoteSearchWithQuery: (query: string) => void;
};

export function useEditorHydration({
  memo,
  editor,
  repository,
  pluginHost,
  isTrashView,
  readOnly,
  effectiveReadOnly,
  isMobileViewport,
  isMarkdownMode,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  markdownSource,
  setMarkdownSource,
  clearMarkdownSnapshot,
  hydrateMarkdownSource,
  resetMarkdownMode,
  title,
  tagsText,
  hydratedEditorMemoId,
  editorIsHydratedForCurrentMemo,
  hasUnsavedChanges,
  saveMutationPending,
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
  hasUnsavedChangesRef,
  mobileTextAreaRef,
  editorScrollContainerRef,
  markdownSourceEditorRef,
  editorInstanceKey,
  handledPluginNavigationRequestRef,
  setIsMobileViewport,
  setIsDesktopColumn,
  setIsMobileEditing,
  setMobileToolbarOpen,
  setMemoFields,
  setMobilePlainText,
  setHydratedEditorMemoId,
  setImagePreview,
  setHasUnsavedChanges,
  setSaveState,
  setSaveConflictInfo,
  setStorageSaveError,
  markDirtyStatus,
  markDirty,
  persistCurrentDraft,
  applyPropertyFields,
  focusMobileInputTarget,
  insertResourceFiles,
  openNoteSearchWithQuery,
}: UseEditorHydrationParams) {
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
      setMemoFields((fields) => (fields.memoId === previousMemoId
        ? { ...fields, memoId: nextMemoId }
        : fields));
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
  }, [editSessionRef, editingMemoIdRef, editorInstanceMemoIdentityRef, hydratedMemoIdRef, memoFieldsRef, memoRef, setHydratedEditorMemoId, setMemoFields]);

  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_EDITOR_QUERY);
    const updateMobileViewport = () => setIsMobileViewport(mediaQuery.matches);

    updateMobileViewport();
    mediaQuery.addEventListener("change", updateMobileViewport);

    return () => mediaQuery.removeEventListener("change", updateMobileViewport);
  }, [setIsMobileViewport]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const updateDesktopColumn = () => setIsDesktopColumn(mediaQuery.matches);
    updateDesktopColumn();
    mediaQuery.addEventListener("change", updateDesktopColumn);
    return () => mediaQuery.removeEventListener("change", updateDesktopColumn);
  }, [setIsDesktopColumn]);

  useEffect(() => {
    setIsMobileEditing(false);
    setMobileToolbarOpen(false);
  }, [memo?.id, setIsMobileEditing, setMobileToolbarOpen]);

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
  }, [
    editorInstanceMemoIdentityRef,
    editorRef,
    focusMobileInputTarget,
    hydratedMemoIdRef,
    isMobileViewport,
    memo?.id,
    memoRef,
    mobileDefaultEditMemoId,
    mobileTextAreaRef,
    onMobileDefaultEditConsumed,
    readOnly,
    setIsMobileEditing,
  ]);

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
    if (!editor.isEditable) editor.setEditable(true, false);
    if (!insertResourceFiles(files)) return;
    onPendingInsertFilesConsumed?.();
  }, [
    editor,
    editorInstanceMemoIdentityRef,
    editorIsHydratedForCurrentMemo,
    effectiveReadOnly,
    hydratedEditorMemoId,
    insertResourceFiles,
    memo?.id,
    onPendingInsertFilesConsumed,
    pendingInsertFiles,
  ]);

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
  }, [
    editor,
    editorScrollContainerRef,
    handledPluginNavigationRequestRef,
    hydratedEditorMemoId,
    memo,
    memoRef,
    openNoteSearchWithQuery,
    pluginNavigationRequest,
    useMarkdownSourceEditor,
  ]);

  const previousEditorInstanceKeyRef = useRef(editorInstanceKey);
  const resetScrollPositions = () => resetEditorScrollPosition(
    editorScrollContainerRef.current,
    markdownSourceEditorRef.current?.getScrollContainer(),
    mobileTextAreaRef.current,
  );

  useLayoutEffect(() => {
    if (previousEditorInstanceKeyRef.current === editorInstanceKey) {
      return;
    }
    previousEditorInstanceKeyRef.current = editorInstanceKey;
    resetScrollPositions();
  }, [editorInstanceKey, editorScrollContainerRef, markdownSourceEditorRef, mobileTextAreaRef]);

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
      resetScrollPositions();
      return;
    }

    const previousMemo = memoRef.current;
    if (
      editingMemoIdRef.current
      && editingMemoIdRef.current !== memo.id
      && isEditorInstanceHydratedForMemo(editorInstanceMemoIdentityRef.current, editingMemoIdRef.current, memo.id)
    ) {
      return;
    }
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
      resetScrollPositions();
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
        tagsText === nextTagsText,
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
  }, [editor, memo, mobileTextAreaRef, setMobilePlainText, useMobilePlainTextEditor]);

  useEffect(() => {
    if (isEditorReady(editor)) {
      const nextEditable = Boolean(
        memo
        && !effectiveReadOnly
        && isEditorInstanceHydratedForMemo(
          editorInstanceMemoIdentityRef.current,
          hydratedEditorMemoId,
          memo.id,
        ),
      );
      if (Boolean(editor.options.editable) !== nextEditable) {
        editor.setEditable(nextEditable, false);
        editor.view.dispatch(
          editor.state.tr.setMeta("addToHistory", false).setMeta("preventUpdate", true),
        );
      }
    }
  }, [editor, editorInstanceMemoIdentityRef, effectiveReadOnly, hydratedEditorMemoId, memo]);

  useEffect(() => {
    if (!isEditorReady(editor) || !memo) {
      return;
    }

    let previousProperties = getFrontMatterSource(editor.getJSON() as TiptapDoc);
    const persistDraft = ({
      transaction,
      appendedTransactions,
    }: {
      transaction?: Transaction;
      appendedTransactions?: readonly Transaction[];
    } = {}) => {
      const source = getFrontMatterSource(editor.getJSON() as TiptapDoc);
      if (source !== previousProperties) applyPropertyFields(source);
      previousProperties = source;
      const docChanged = !transaction
        || transaction.docChanged
        || Boolean(appendedTransactions?.some((item) => item.docChanged));
      if (hydratingRef.current || memoRef.current?.isDeleted || !docChanged) {
        return;
      }
      void persistCurrentDraft();
      markDirty();
    };

    editor.on("update", persistDraft);
    return () => {
      editor.off("update", persistDraft);
    };
  }, [applyPropertyFields, editor, hydratingRef, markDirty, memo, memoRef, persistCurrentDraft]);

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
        hasUnsavedChanges: hasUnsavedChanges || saveMutationPending,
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
  }, [editor, effectiveReadOnly, hasUnsavedChanges, hydratedEditorMemoId, isMarkdownMode, markdownSource, markDirty, pluginEditorMemoId, pluginHost, saveMutationPending, setMarkdownSource]);
}
