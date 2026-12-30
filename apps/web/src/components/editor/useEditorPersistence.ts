import { scheduleBeforeSuspend } from "@/lib/deferred-web-save";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { useMutation, type QueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import type { TFunction } from "i18next";
import {
  countMemoCharacters,
  docToMarkdown,
  getFrontMatterSource,
  getMappedNoteProperties,
  markdownToDoc,
  normalizeImageGalleries,
  parseNoteProperties,
  resolveMemoContentDoc,
  splitMarkdownFrontMatter,
  updateNoteProperty,
  type MemoDetail,
  type MemoEditSession,
  type TiptapDoc,
} from "@edgeever/shared";
import { api } from "@/lib/api";
import { EDITOR_LOCAL_SAVE_DELAY_MS, getEditableMemoTitle } from "@/lib/app-helpers";
import { copyTextToClipboard } from "@/lib/clipboard";
import { persistEmergencyDraft, removeEmergencyDraft } from "@/lib/emergency-draft";
import { LOCAL_DATABASE_INTERRUPTED_EVENT, localDb, type MemoUpdateSyncPayload } from "@/lib/local-db";
import { isLocalMemoId } from "@/lib/local-mirror";
import { getMemoSaveConflictInfoFromQueueItem, type MemoSaveConflictInfo } from "@/lib/memo-save-conflict";
import type { EdgeEverRepository } from "@/lib/repository";
import { MEMO_SYNC_ACKNOWLEDGED_EVENT } from "@/lib/sync-events";
import { getMemoUpdateQueueId, queueMemoUpdate } from "@/lib/sync-queue";
import { parseTagsText } from "@/lib/utils";
import {
  getWritableEditorMemoFields,
  updateEditorMemoFieldsForRenderedMemo,
  type EditorMemoFields,
} from "./editor-draft-state";
import type { EditorInstanceMemoIdentity } from "./editor-instance-identity";
import { analyzeMarkdownModeContent, resolveMarkdownModeContent } from "./editor-mode-content";
import {
  createLocalEditSession,
  getMobilePlainTextElementValue,
  isEditorReady,
  requiresLocalEditSession,
  setMobilePlainTextElementValue,
  type MobilePlainTextElement,
} from "./editor-pane-helpers";
import { classifyEditorSaveFailure } from "./editor-save-failure";
import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";
import type { EditorSavePhase } from "./useEditorSaveStatus";
import { useEditorSaveConflictActions } from "./useEditorSaveConflictActions";
import type { useEditorMarkdownMode } from "./useEditorMarkdownMode";

type UseEditorPersistenceParams = {
  memo: MemoDetail | null;
  editor: Editor | null;
  repository: EdgeEverRepository;
  queryClient: QueryClient;
  effectiveReadOnly: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  memoFields: EditorMemoFields;
  setMemoFields: Dispatch<SetStateAction<EditorMemoFields>>;
  memoFieldsRef: MutableRefObject<EditorMemoFields>;
  mobilePlainText: string;
  setMobilePlainText: Dispatch<SetStateAction<string>>;
  mobileTextAreaRef: MutableRefObject<MobilePlainTextElement | null>;
  memoRef: MutableRefObject<MemoDetail | null>;
  editorRef: MutableRefObject<Editor | null>;
  editSessionRef: MutableRefObject<MemoEditSession | null>;
  hydratingRef: MutableRefObject<boolean>;
  hydratedMemoIdRef: MutableRefObject<string | null>;
  editingMemoIdRef: MutableRefObject<string | null>;
  appliedEditorSourceKeyRef: MutableRefObject<string | null>;
  editorInstanceMemoIdentityRef: MutableRefObject<EditorInstanceMemoIdentity>;
  persistResourceInsertionDraftRef: MutableRefObject<() => Promise<unknown>>;
  markdownSource: string;
  setMarkdownSource: ReturnType<typeof useEditorMarkdownMode>["setMarkdownSource"];
  getMarkdownSource: ReturnType<typeof useEditorMarkdownMode>["getMarkdownSource"];
  hydrateMarkdownSource: ReturnType<typeof useEditorMarkdownMode>["hydrateMarkdownSource"];
  markdownModeSnapshotRef: ReturnType<typeof useEditorMarkdownMode>["markdownModeSnapshotRef"];
  markdownSourceEditorRef: MutableRefObject<MarkdownSourceEditorRef | null>;
  setRichTableEditBlocked: Dispatch<SetStateAction<boolean>>;
  setHydratedEditorMemoId: Dispatch<SetStateAction<string | null>>;
  setMobileNotebookSheetOpen: Dispatch<SetStateAction<boolean>>;
  dirtyVersion: number;
  editorContentVersion: number;
  hasUnsavedChanges: boolean;
  hasUnsavedChangesRef: MutableRefObject<boolean>;
  saveState: EditorSavePhase;
  saveConflictInfo: MemoSaveConflictInfo | null;
  markDirtyStatus: () => void;
  setHasUnsavedChanges: Dispatch<SetStateAction<boolean>>;
  setSaveState: Dispatch<SetStateAction<EditorSavePhase>>;
  setSaveConflictInfo: Dispatch<SetStateAction<MemoSaveConflictInfo | null>>;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onRegisterPendingSave?: (save: (() => Promise<boolean>) | null) => void;
  t: TFunction;
};

export function useEditorPersistence({
  memo,
  editor,
  repository,
  queryClient,
  effectiveReadOnly,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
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
  markdownSource,
  setMarkdownSource,
  getMarkdownSource,
  hydrateMarkdownSource,
  markdownModeSnapshotRef,
  markdownSourceEditorRef,
  setRichTableEditBlocked,
  setHydratedEditorMemoId,
  setMobileNotebookSheetOpen,
  dirtyVersion,
  editorContentVersion,
  hasUnsavedChanges,
  hasUnsavedChangesRef,
  saveState,
  saveConflictInfo,
  markDirtyStatus,
  setHasUnsavedChanges,
  setSaveState,
  setSaveConflictInfo,
  onSaved,
  onRegisterPendingSave,
  t,
}: UseEditorPersistenceParams) {
  const { memoId: fieldsMemoId, title, tagsText } = memoFields;
  const [storageSaveError, setStorageSaveError] = useState(false);
  const [saveErrorReasonKey, setSaveErrorReasonKey] = useState<string | null>(null);
  const [notebookUpdatePending, setNotebookUpdatePending] = useState(false);
  const [memoIdCopyNotice, setMemoIdCopyNotice] = useState<{ status: "copied" | "error"; id: string } | null>(null);
  const revertingUnsafeMarkdownRef = useRef(false);

  useEffect(() => {
    setStorageSaveError(false);
  }, [memo?.id]);

  const applyPropertyFields = useCallback((source: string | null) => {
    if (source === null || hydratingRef.current) return;
    const fields = memoFieldsRef.current;
    if (fields.memoId !== memoRef.current?.id) return;
    const properties = parseNoteProperties(source);
    if (!properties.values) return;
    const mapped = getMappedNoteProperties(properties.values);
    const next = {
      ...fields,
      ...(mapped.title !== undefined ? { title: mapped.title } : {}),
      ...(mapped.tags !== undefined ? { tagsText: mapped.tags.join(", ") } : {}),
    };
    if (next.title === fields.title && next.tagsText === fields.tagsText) return;
    memoFieldsRef.current = next;
    setMemoFields(next);
  }, [hydratingRef, memoFieldsRef, memoRef, setMemoFields]);

  const updatePropertyField = useCallback((name: string, value: unknown) => {
    if (!isEditorReady(editor)) return;
    const source = useMarkdownSourceEditor
      ? splitMarkdownFrontMatter(getMarkdownSource())?.source ?? null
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
  }, [editor, getMarkdownSource, markdownSourceEditorRef, setMarkdownSource, useMarkdownSourceEditor]);

  const getMobilePlainTextValue = useCallback(
    () => (mobileTextAreaRef.current ? getMobilePlainTextElementValue(mobileTextAreaRef.current) : mobilePlainText),
    [mobilePlainText, mobileTextAreaRef],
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
    [
      editorRef,
      getMobilePlainTextValue,
      hydratedMemoIdRef,
      hydratingRef,
      markdownModeSnapshotRef,
      markdownSource,
      memoFieldsRef,
      memoRef,
      useMarkdownSourceEditor,
      useMobilePlainTextEditor,
    ],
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
  }, [hydratedMemoIdRef, hydratingRef, markDirtyStatus, memoFieldsRef, memoRef]);

  const getCurrentMarkdownForAi = useCallback(() => {
    if (useMobilePlainTextEditor) return getMobilePlainTextValue();
    if (useMarkdownSourceEditor) return markdownSource;
    return isEditorReady(editor)
      ? docToMarkdown(editor.getJSON() as TiptapDoc)
      : memoRef.current?.contentMarkdown ?? "";
  }, [editor, getMobilePlainTextValue, markdownSource, memoRef, useMarkdownSourceEditor, useMobilePlainTextEditor]);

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
  }, [editorRef, getMobilePlainTextValue, markdownModeSnapshotRef, markdownSource, memoRef, useMarkdownSourceEditor, useMobilePlainTextEditor]);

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
  }, [getCurrentContentJson, hydratedMemoIdRef, hydratingRef, memoFields, memoRef, setHasUnsavedChanges, setSaveConflictInfo, setSaveState, tagsText, title]);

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
  }, [editSessionRef, hasUnsavedChangesRef, memoRef, setSaveConflictInfo, setSaveState]);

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
  }, [applyPropertyFields, getMarkdownSource, markdownSourceEditorRef, markDirty, setMarkdownSource]);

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
  }, [getMobilePlainTextValue, hasUnsavedChangesRef, persistCurrentDraft, tagsText, title]);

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

    if (!window.edgeeverDesktop?.isAvailable) {
      return scheduleBeforeSuspend(mutateSave, EDITOR_LOCAL_SAVE_DELAY_MS);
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
  }, [
    appliedEditorSourceKeyRef,
    editSessionRef,
    editingMemoIdRef,
    editorRef,
    hydrateMarkdownSource,
    hydratedMemoIdRef,
    hydratingRef,
    memoRef,
    mobileTextAreaRef,
    onSaved,
    queryClient,
    repository,
    setHasUnsavedChanges,
    setHydratedEditorMemoId,
    setMemoFields,
    setMobilePlainText,
    setSaveConflictInfo,
    setSaveState,
  ]);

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

  const updateMemoNotebook = useCallback((notebookId: string, sourceMemo?: MemoDetail) => {
    const activeMemo = sourceMemo ?? memoRef.current ?? memo;
    if (!activeMemo || effectiveReadOnly || notebookId === activeMemo.notebookId || notebookUpdatePending) {
      setMobileNotebookSheetOpen(false);
      return;
    }

    setNotebookUpdatePending(true);
    setSaveState("saving");

    void repository
      .moveMemo(activeMemo.id, {
        expectedRevision: activeMemo.revision,
        notebookId,
      })
      .then(async (data) => {
        if (memoRef.current?.id === data.memo.id) memoRef.current = data.memo;
        await onSaved(data.memo);
        if (memoRef.current?.id !== data.memo.id) return;
        if (data.queued) {
          setSaveState("queued");
          return;
        }
        setSaveState((current) => current === "saving" ? "saved" : current);
        window.setTimeout(() => {
          if (memoRef.current?.id === data.memo.id) setSaveState((current) => current === "saved" ? "idle" : current);
        }, 1200);
      })
      .catch(() => {
        if (memoRef.current?.id === activeMemo.id) setSaveState("error");
      })
      .finally(() => {
        setNotebookUpdatePending(false);
        if (memoRef.current?.id === activeMemo.id) setMobileNotebookSheetOpen(false);
      });
  }, [effectiveReadOnly, memo, memoRef, notebookUpdatePending, onSaved, repository, setMobileNotebookSheetOpen, setSaveState]);

  const handleNotebookChange = useCallback((notebookId: string) => {
    if (!hasUnsavedChanges || saveMutationPending) {
      updateMemoNotebook(notebookId);
      return;
    }

    mutateSave(undefined, {
      onSuccess: ({ memo: savedMemo }) => updateMemoNotebook(notebookId, savedMemo),
    });
  }, [hasUnsavedChanges, mutateSave, saveMutationPending, updateMemoNotebook]);

  const handleTitleChange = useCallback((nextTitle: string) => {
    const renderedMemoId = memo?.id;
    if (!renderedMemoId) return;
    const nextFields = updateEditorMemoFieldsForRenderedMemo(
      memoFieldsRef.current,
      editorInstanceMemoIdentityRef.current,
      renderedMemoId,
      memoRef.current?.id,
      { title: nextTitle },
    );
    if (!nextFields) return;
    memoFieldsRef.current = nextFields;
    setMemoFields((fields) => updateEditorMemoFieldsForRenderedMemo(
      fields,
      editorInstanceMemoIdentityRef.current,
      renderedMemoId,
      memoRef.current?.id,
      { title: nextTitle },
    ) ?? fields);
    updatePropertyField("title", nextTitle);
    void persistCurrentDraft(nextTitle, nextFields.tagsText, getMobilePlainTextValue());
    markDirty();
  }, [editorInstanceMemoIdentityRef, getMobilePlainTextValue, markDirty, memo?.id, memoFieldsRef, memoRef, persistCurrentDraft, setMemoFields, updatePropertyField]);

  const handleTagsChange = useCallback((nextTagsText: string) => {
    const renderedMemoId = memo?.id;
    if (!renderedMemoId) return;
    const nextFields = updateEditorMemoFieldsForRenderedMemo(
      memoFieldsRef.current,
      editorInstanceMemoIdentityRef.current,
      renderedMemoId,
      memoRef.current?.id,
      { tagsText: nextTagsText },
    );
    if (!nextFields) return;
    memoFieldsRef.current = nextFields;
    setMemoFields((fields) => updateEditorMemoFieldsForRenderedMemo(
      fields,
      editorInstanceMemoIdentityRef.current,
      renderedMemoId,
      memoRef.current?.id,
      { tagsText: nextTagsText },
    ) ?? fields);
    updatePropertyField("tags", parseTagsText(nextTagsText));
    void persistCurrentDraft(nextFields.title, nextTagsText, getMobilePlainTextValue());
    markDirty();
  }, [editorInstanceMemoIdentityRef, getMobilePlainTextValue, markDirty, memo?.id, memoFieldsRef, memoRef, persistCurrentDraft, setMemoFields, updatePropertyField]);

  return {
    storageSaveError,
    setStorageSaveError,
    notebookUpdatePending,
    memoIdCopyNotice,
    applyPropertyFields,
    updatePropertyField,
    handleTitleChange,
    handleTagsChange,
    getMobilePlainTextValue,
    persistCurrentDraft,
    markDirty,
    getCurrentMarkdownForAi,
    characterCount,
    handleMarkdownSourceChange,
    handleCopyMemoId,
    saveMutation,
    mutateSave,
    mutateSaveAsync,
    saveMutationPending,
    conflictActionMessage,
    conflictActionPending,
    handleAdoptCloudAndReload,
    handleCopyLocalDraft,
    saveConflictReason,
    saveStatusReason,
    handleNotebookChange,
  };
}
