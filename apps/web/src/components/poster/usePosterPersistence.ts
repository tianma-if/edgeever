import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  parsePosterDocument,
  type MemoDetail,
  type MemoEditSession,
  type PosterDocument,
} from "@edgeever/shared";
import { api } from "@/lib/api";
import type { EdgeEverRepository } from "@/lib/repository";
import { renderPosterBlob } from "@/lib/poster-canvas";
import {
  classifyPosterUpdate,
  clearPosterDraft,
  migratePosterDraft,
  posterArtworkSnapshot,
  posterDraftDiffersFromMemo,
  posterDraftSnapshot,
  posterMemoContent,
  readPosterDraft,
  renderBoundedPosterPreview,
  savePosterMemo,
  writePosterDraft,
  type PosterDraft,
} from "@/lib/poster-save";
import { isLocalMemoId } from "@/lib/local-mirror";
import {
  advanceStructuredMemoSyncBase,
  retainNewerStructuredMemoSyncBase,
} from "@/lib/structured-memo-sync";
import {
  MEMO_ID_REMAPPED_EVENT,
  MEMO_SYNC_ACKNOWLEDGED_EVENT,
  notifySyncQueueChanged,
} from "@/lib/sync-events";
import { parseTagsText } from "@/lib/utils";
import {
  createLocalEditSession,
  requiresLocalEditSession,
} from "../editor/editor-pane-helpers";

const artwork = posterArtworkSnapshot;
const snapshot = posterDraftSnapshot;

const safeLocalStorage = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

export type PosterPersistenceOptions = {
  memo: MemoDetail;
  initial: PosterDocument | null;
  repository: EdgeEverRepository;
  readOnly: boolean;
  title: string;
  setTitle: Dispatch<SetStateAction<string>>;
  document: PosterDocument;
  setDocument: Dispatch<SetStateAction<PosterDocument>>;
  tagsText: string;
  setTagsText: Dispatch<SetStateAction<string>>;
  currentRef: MutableRefObject<{
    title: string;
    document: PosterDocument;
    tagsText: string;
  }>;
  undoRef: MutableRefObject<PosterDocument[]>;
  redoRef: MutableRefObject<PosterDocument[]>;
  setCanvasRevision: Dispatch<SetStateAction<number>>;
  setHistoryVersion: Dispatch<SetStateAction<number>>;
  canvasReady: boolean;
  busy: boolean;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  readResource: (id: string) => Promise<Blob>;
  exitActiveTextEditing: () => void;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onRegisterPendingSave?: (save: (() => Promise<boolean>) | null) => void;
  t: (key: string) => string;
};

export function usePosterPersistence({
  memo,
  initial,
  repository,
  readOnly,
  title,
  setTitle,
  document,
  setDocument,
  tagsText,
  setTagsText,
  currentRef,
  undoRef,
  redoRef,
  setCanvasRevision,
  setHistoryVersion,
  canvasReady,
  busy,
  error,
  setError,
  readResource,
  exitActiveTextEditing,
  onSaved,
  onRegisterPendingSave,
  t,
}: PosterPersistenceOptions) {
  const [saved, setSaved] = useState(() => snapshot(memo.title ?? "", document));
  const [savedTags, setSavedTags] = useState(memo.tags.join(", "));
  const [remapRevision, setRemapRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const [recovery, setRecovery] = useState<PosterDraft | null>(null);

  const sessionRef = useRef<MemoEditSession | null>(null);
  const currentMemoRef = useRef(memo);
  const previousSaveBaseRef = useRef<MemoDetail | null>(null);
  const remapWaitersRef = useRef<Array<(memoId: string) => void>>([]);
  const mountedRef = useRef(true);
  const loadedArtRef = useRef(initial?.previewResourceId ? artwork(document) : "");
  const saveLockRef = useRef<Promise<boolean> | null>(null);
  const saveRef = useRef<(options?: { flushSync?: boolean }) => Promise<boolean>>(
    async () => false,
  );
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const tRef = useRef(t);
  tRef.current = t;

  const dirty = snapshot(title, document) !== saved || tagsText !== savedTags;
  const needsPreview = !readOnly && Boolean(initial) && !document.previewResourceId;

  const ensureEditSession = useCallback(async (targetMemo: MemoDetail) => {
    const existing = sessionRef.current;
    if (
      existing &&
      existing.memoId === targetMemo.id &&
      existing.baseRevision === targetMemo.revision &&
      existing.baseContentHash === targetMemo.contentHash
    ) {
      return existing.id;
    }
    if (requiresLocalEditSession(targetMemo)) {
      const local = createLocalEditSession(targetMemo);
      sessionRef.current = local;
      return local.id;
    }
    const { editSession } = await api.createMemoEditSession(targetMemo.id);
    sessionRef.current = editSession;
    return editSession.id;
  }, []);

  const waitForMappedMemoId = useCallback(async () => {
    if (!isLocalMemoId(currentMemoRef.current.id)) return currentMemoRef.current.id;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return currentMemoRef.current.id;
    }
    notifySyncQueueChanged();
    await new Promise<string>((resolve) => {
      const timer = window.setTimeout(() => {
        const index = remapWaitersRef.current.indexOf(onMapped);
        if (index >= 0) remapWaitersRef.current.splice(index, 1);
        resolve(currentMemoRef.current.id);
      }, 5000);
      const onMapped = (nextId: string) => {
        window.clearTimeout(timer);
        resolve(nextId);
      };
      remapWaitersRef.current.push(onMapped);
    });
    return currentMemoRef.current.id;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const handleMemoSyncAcknowledged = (event: Event) => {
      const receipt = (event as CustomEvent<MemoDetail>).detail;
      if (!receipt || receipt.id !== currentMemoRef.current.id) return;
      const advanced = advanceStructuredMemoSyncBase(currentMemoRef.current, receipt);
      if (advanced !== currentMemoRef.current) {
        currentMemoRef.current = advanced;
      }
      const parsedReceipt = parsePosterDocument(receipt.contentMarkdown);
      if (
        parsedReceipt?.previewResourceId &&
        artwork(parsedReceipt) === artwork(currentRef.current.document)
      ) {
        loadedArtRef.current = artwork(parsedReceipt);
        if (!currentRef.current.document.previewResourceId) {
          setDocument((latest) =>
            latest.previewResourceId
              ? latest
              : { ...latest, previewResourceId: parsedReceipt.previewResourceId },
          );
        }
      }
    };
    const handleMemoIdRemapped = (event: Event) => {
      const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      if (!(mappings instanceof Map)) return;
      const nextId = mappings.get(currentMemoRef.current.id);
      if (!nextId) return;
      migratePosterDraft(safeLocalStorage(), currentMemoRef.current.id, nextId);
      currentMemoRef.current = { ...currentMemoRef.current, id: nextId };
      if (sessionRef.current?.memoId && mappings.has(sessionRef.current.memoId)) {
        sessionRef.current = null;
      }
      remapWaitersRef.current.splice(0).forEach((resolve) => resolve(nextId));
      setRemapRevision((version) => version + 1);
    };
    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, handleMemoSyncAcknowledged);
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, handleMemoIdRemapped);
    return () => {
      mountedRef.current = false;
      window.removeEventListener(
        MEMO_SYNC_ACKNOWLEDGED_EVENT,
        handleMemoSyncAcknowledged,
      );
      window.removeEventListener(MEMO_ID_REMAPPED_EVENT, handleMemoIdRemapped);
      remapWaitersRef.current
        .splice(0)
        .forEach((resolve) => resolve(currentMemoRef.current.id));
    };
  }, [currentRef, setDocument]);

  useEffect(() => {
    if (!initial || readOnly) return;
    let cancelled = false;
    if (requiresLocalEditSession(currentMemoRef.current)) {
      sessionRef.current = createLocalEditSession(currentMemoRef.current);
      setReady(true);
    } else {
      void api
        .createMemoEditSession(currentMemoRef.current.id)
        .then(({ editSession }) => {
          if (!cancelled) {
            sessionRef.current = editSession;
            setReady(true);
          }
        })
        .catch(() => {
          if (!cancelled) setError(tRef.current("poster.error"));
        });
    }
    try {
      const stored = readPosterDraft(safeLocalStorage(), currentMemoRef.current.id);
      if (stored) {
        if (posterDraftDiffersFromMemo(stored, currentMemoRef.current, initial)) {
          setRecovery(stored);
        } else {
          clearPosterDraft(safeLocalStorage(), currentMemoRef.current.id);
        }
      }
    } catch {
      setError(tRef.current("poster.recoveryError"));
    }
    return () => {
      cancelled = true;
    };
  }, [initial, readOnly, setError]);

  useEffect(() => {
    const update = classifyPosterUpdate(
      memo,
      currentMemoRef.current,
      dirty,
      Boolean(saveLockRef.current),
      previousSaveBaseRef.current,
    );
    if (update === "defer" || update === "ignore") return;
    if (update === "rebase") {
      // Advance optimistic checks while retaining any newer local edits and
      // absorb any newly synced preview resource so we do not re-upload it.
      const merged = retainNewerStructuredMemoSyncBase(memo, currentMemoRef.current);
      currentMemoRef.current = !isLocalMemoId(memo.id)
        ? { ...merged, id: memo.id }
        : merged;
      const next = parsePosterDocument(memo.contentMarkdown);
      if (
        next?.previewResourceId &&
        artwork(next) === artwork(currentRef.current.document)
      ) {
        loadedArtRef.current = artwork(next);
        if (!currentRef.current.document.previewResourceId) {
          setDocument((latest) =>
            latest.previewResourceId
              ? latest
              : { ...latest, previewResourceId: next.previewResourceId },
          );
        }
      }
      return;
    }
    if (update === "conflict") {
      setError(tRef.current("poster.remoteChanged"));
      return;
    }
    const next = parsePosterDocument(memo.contentMarkdown);
    if (!next) {
      setError(tRef.current("poster.invalid"));
      return;
    }
    if (
      snapshot(memo.title ?? "", next) ===
      snapshot(currentRef.current.title, currentRef.current.document)
    ) {
      currentMemoRef.current = retainNewerStructuredMemoSyncBase(
        memo,
        currentMemoRef.current,
      );
      setTagsText(memo.tags.join(", "));
      setSavedTags(memo.tags.join(", "));
      loadedArtRef.current = next.previewResourceId ? artwork(next) : "";
      if (next.previewResourceId && !currentRef.current.document.previewResourceId) {
        setDocument((latest) =>
          latest.previewResourceId
            ? latest
            : { ...latest, previewResourceId: next.previewResourceId },
        );
      }
      setSaved(snapshot(memo.title ?? "", next));
      return;
    }
    currentMemoRef.current = memo;
    setTagsText(memo.tags.join(", "));
    setSavedTags(memo.tags.join(", "));
    loadedArtRef.current = next.previewResourceId ? artwork(next) : "";
    setDocument(next);
    setCanvasRevision((version) => version + 1);
    setTitle(memo.title ?? "");
    setSaved(snapshot(memo.title ?? "", next));
    undoRef.current = [];
    redoRef.current = [];
    setHistoryVersion((version) => version + 1);
  }, [
    currentRef,
    dirty,
    memo,
    memo.contentHash,
    memo.id,
    memo.revision,
    redoRef,
    saving,
    setCanvasRevision,
    setDocument,
    setError,
    setHistoryVersion,
    setTagsText,
    setTitle,
    undoRef,
  ]);

  saveRef.current = (saveOptions?: { flushSync?: boolean }) => {
    if (saveLockRef.current) return saveLockRef.current;
    exitActiveTextEditing();
    const data = { ...currentRef.current };
    const hasUserChanges =
      snapshot(data.title, data.document) !== saved || data.tagsText !== savedTags;
    const needsNewPreview =
      artwork(data.document) !== loadedArtRef.current ||
      !data.document.previewResourceId;
    if (!hasUserChanges && !needsNewPreview) return Promise.resolve(true);
    if (!canvasReady || readOnly || !initial) return Promise.resolve(false);
    if (
      !hasUserChanges &&
      typeof navigator !== "undefined" &&
      navigator.onLine === false
    ) {
      return Promise.resolve(false);
    }
    const operation = (async () => {
      if (needsNewPreview && isLocalMemoId(currentMemoRef.current.id)) {
        const resolvedId = await waitForMappedMemoId();
        if (isLocalMemoId(resolvedId)) {
          if (hasUserChanges && mountedRef.current) {
            setError(tRef.current("poster.offline"));
          }
          return false;
        }
      }
      if (mountedRef.current) {
        setSaving(true);
        setError(null);
      }
      try {
        const captured = snapshot(data.title, data.document);
        const preview = needsNewPreview
          ? await renderBoundedPosterPreview(data.document, (scale) =>
              renderPosterBlob(data.document, readResource, "png", false, scale),
            )
          : undefined;
        const saveBase = currentMemoRef.current;
        const editSessionId = await ensureEditSession(saveBase);
        const result = await savePosterMemo(
          repository,
          saveBase,
          data.document,
          data.title,
          editSessionId,
          preview,
          parseTagsText(data.tagsText),
          {
            getLatestMemo: () => currentMemoRef.current,
            getEditSessionId: ensureEditSession,
          },
        );
        previousSaveBaseRef.current = saveBase;
        const mergedMemo = retainNewerStructuredMemoSyncBase(
          result.memo,
          currentMemoRef.current,
        );
        currentMemoRef.current = mergedMemo;
        if (preview) loadedArtRef.current = artwork(data.document);
        if (mountedRef.current) {
          setSaved(captured);
          setSavedTags(data.tagsText);
          if (result.document.previewResourceId) {
            setDocument((latest) => ({
              ...latest,
              previewResourceId: result.document.previewResourceId,
            }));
          }
        }
        if (
          snapshot(currentRef.current.title, currentRef.current.document) ===
            captured &&
          currentRef.current.tagsText === data.tagsText
        ) {
          clearPosterDraft(safeLocalStorage(), mergedMemo.id);
        }
        await onSavedRef.current(mergedMemo);
        if (preview || saveOptions?.flushSync) {
          notifySyncQueueChanged();
        }
        return true;
      } catch (caught) {
        if (mountedRef.current) {
          setError(
            caught instanceof Error ? caught.message : tRef.current("poster.error"),
          );
        }
        return false;
      } finally {
        if (mountedRef.current) setSaving(false);
        saveLockRef.current = null;
      }
    })();
    saveLockRef.current = operation;
    return operation;
  };

  useEffect(() => {
    if (!onRegisterPendingSave) return;
    onRegisterPendingSave(() => saveRef.current({ flushSync: true }));
    return () => onRegisterPendingSave(null);
  }, [onRegisterPendingSave]);

  useEffect(() => {
    if (readOnly || !initial) return;
    if (dirty) {
      try {
        writePosterDraft(safeLocalStorage(), currentMemoRef.current.id, {
          title,
          document,
          tagsText,
          baseHash: currentMemoRef.current.contentHash,
          baseContent: posterMemoContent(currentMemoRef.current),
        });
      } catch {
        setError(tRef.current("poster.recoveryError"));
      }
    }
    const shouldGeneratePreview =
      needsPreview &&
      (typeof navigator === "undefined" || navigator.onLine !== false);
    if (!dirty && !shouldGeneratePreview) return;
    if (!ready || !canvasReady || saving || busy || recovery || error) return;
    const delay = dirty ? 2000 : 500;
    const timer = window.setTimeout(() => void saveRef.current(), delay);
    return () => window.clearTimeout(timer);
  }, [
    title,
    document,
    tagsText,
    dirty,
    needsPreview,
    readOnly,
    initial,
    ready,
    canvasReady,
    saving,
    busy,
    recovery,
    error,
    remapRevision,
    setError,
  ]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  return {
    currentMemoRef,
    saveRef,
    onSavedRef,
    saving,
    ready,
    dirty,
    needsPreview,
    recovery,
    setRecovery,
    setRemapRevision,
    waitForMappedMemoId,
  };
}
