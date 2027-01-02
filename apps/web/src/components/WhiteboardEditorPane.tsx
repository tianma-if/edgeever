import "@excalidraw/excalidraw/index.css";
import {
  Excalidraw,
  MainMenu,
  exportToBlob,
  getNonDeletedElements,
  loadFromBlob,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import {
  createWhiteboardDocument,
  parseWhiteboardDocument,
  type MemoDetail,
  type MemoEditSession,
  type Notebook,
  type WhiteboardDocument,
} from "@edgeever/shared";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useAppearanceTheme } from "@/components/ThemeProvider";
import {
  createEditorInstanceMemoIdentity,
  reconcileEditorInstanceMemoIdentity,
  remapEditorInstanceMemoIdentity,
} from "@/components/editor/editor-instance-identity";
import { api } from "@/lib/api";
import { getNotebookMoveOptions } from "@/lib/app-helpers";
import { isLocalMemoId } from "@/lib/local-mirror";
import type { EdgeEverRepository } from "@/lib/repository";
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
  classifyWhiteboardUpdate,
  clearWhiteboardDraft,
  getPendingWhiteboardSave,
  migrateWhiteboardDraft,
  readWhiteboardDraft,
  registerPendingWhiteboardSave,
  remapPendingWhiteboardSave,
  saveWhiteboardMemo,
  shouldRestoreWhiteboardDraft,
  shouldScheduleWhiteboardAutoSave,
  shouldUploadWhiteboardScene,
  validateWhiteboardSceneBlob,
  writeWhiteboardDraft,
  type CompletedWhiteboardSave,
} from "@/lib/whiteboard-save";
import {
  createLocalEditSession,
  requiresLocalEditSession,
} from "./editor/editor-pane-helpers";
import { useWhiteboardImportExport } from "./whiteboard/useWhiteboardImportExport";
import { WhiteboardNotePicker } from "./whiteboard/WhiteboardNotePicker";
import { selectedWhiteboardReference } from "./whiteboard/whiteboard-note-reference";
import { WhiteboardEditorHeader } from "./whiteboard/WhiteboardEditorHeader";
import {
  buildWhiteboardSceneSnapshot,
  computeSceneFingerprint,
  DRAFT_UNSAVED_FINGERPRINT,
  extractWhiteboardTexts,
  resolveExcalidrawLangCode,
  safeLocalStorage,
  toExcalidrawInitialScene,
  type ExcalidrawApi,
  type ExcalidrawChangeHandler,
  type ExcalidrawInitialData,
  type WhiteboardSceneSnapshot,
} from "./whiteboard/whiteboard-scene-helpers";

type Props = {
  memo: MemoDetail;
  repository: EdgeEverRepository;
  localDataScope: string;
  onOpenMemo?: (id: string) => void | Promise<void>;
  readOnly: boolean;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onBackToList: () => void;
  onRegisterPendingSave?: (save: (() => Promise<boolean>) | null) => void;
  notebooks?: Notebook[];
  desktopFocusMode?: boolean;
  onOpenExecutionCenter?: () => void;
  onToggleDesktopFocusMode?: () => void;
};

export default function WhiteboardEditorPane(props: Props) {
  const identity = useRef(createEditorInstanceMemoIdentity(props.memo.id));
  identity.current = reconcileEditorInstanceMemoIdentity(
    identity.current,
    props.memo.id,
  );
  useLayoutEffect(() => {
    const remap = (event: Event) => {
      identity.current = remapEditorInstanceMemoIdentity(
        identity.current,
        (event as CustomEvent<ReadonlyMap<string, string>>).detail,
      );
    };
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, remap);
    return () => window.removeEventListener(MEMO_ID_REMAPPED_EVENT, remap);
  }, []);
  // A real note switch resets state; a temporary ID receiving its durable ID does not.
  return <WhiteboardEditorSession key={identity.current.instanceKey} {...props} />;
}

function WhiteboardEditorSession({
  memo,
  repository,
  localDataScope,
  onOpenMemo,
  readOnly,
  onSaved,
  onBackToList,
  onRegisterPendingSave,
  notebooks = [],
  desktopFocusMode = false,
  onOpenExecutionCenter,
  onToggleDesktopFocusMode,
}: Props) {
  const { t, i18n } = useTranslation();
  const { resolvedTheme } = useAppearanceTheme();
  const initialDoc = useMemo(
    () => parseWhiteboardDocument(memo.contentMarkdown),
    [memo.contentMarkdown],
  );
  const editable = !readOnly && Boolean(initialDoc);

  const [document, setDocument] = useState<WhiteboardDocument>(
    () => initialDoc ?? createWhiteboardDocument(),
  );
  const [title, setTitle] = useState(memo.title ?? "");
  const [tagsText, setTagsText] = useState(memo.tags.join(", "));
  const [saving, setSaving] = useState(false);
  const [sceneDirty, setSceneDirty] = useState(false);
  const [sceneLoading, setSceneLoading] = useState(
    () =>
      Boolean(initialDoc?.sceneResourceId) ||
      Boolean(getPendingWhiteboardSave(memo.id)) ||
      Boolean(!readOnly && initialDoc && readWhiteboardDraft(safeLocalStorage(), memo.id)),
  );
  const [sceneLoadError, setSceneLoadError] = useState<string | null>(null);
  const [initialScene, setInitialScene] = useState<ExcalidrawInitialData>(null);
  const [canvasKey, setCanvasKey] = useState(0);
  const [pendingSaveSettledTick, setPendingSaveSettledTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [conflictMemo, setConflictMemo] = useState<MemoDetail | null>(null);
  const [toast, setToast] = useState("");
  const [notePickerOpen, setNotePickerOpen] = useState(false);
  const [selectedReference, setSelectedReference] = useState<string | null>(null);
  const allowReferences = editable && Boolean(onOpenMemo) && !sceneLoading && !sceneLoadError && !conflictMemo;
  const [mobileNotebookPickerOpen, setMobileNotebookPickerOpen] = useState(false);
  const [notebookUpdatePending, setNotebookUpdatePending] = useState(false);

  const mountedRef = useRef(true);
  const excalidrawApiRef = useRef<ExcalidrawApi | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentMemoRef = useRef(memo);
  const previousSaveBaseRef = useRef<MemoDetail | null>(null);
  const editSessionRef = useRef<MemoEditSession | null>(null);
  const savingRef = useRef(false);
  const awaitingPendingSaveRef = useRef(false);
  const activeSavePromiseRef = useRef<Promise<boolean> | null>(null);
  const loadRequestIdRef = useRef(0);
  const remapWaitersRef = useRef<Array<(memoId: string) => void>>([]);
  const savedFingerprintRef = useRef<string | null>(null);
  const lastSavedSceneJsonRef = useRef<string | null>(null);
  const latestSceneRef = useRef<WhiteboardSceneSnapshot | null>(null);
  const documentRef = useRef(document);
  documentRef.current = document;
  const titleRef = useRef(title);
  titleRef.current = title;
  const tagsTextRef = useRef(tagsText);
  tagsTextRef.current = tagsText;
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const sceneDirtyRef = useRef(sceneDirty);
  sceneDirtyRef.current = sceneDirty;
  const errorRef = useRef(error);
  errorRef.current = error;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const metadataDirty =
    title !== (currentMemoRef.current.title ?? "") ||
    tagsText !== currentMemoRef.current.tags.join(", ");
  const dirty = sceneDirty || metadataDirty;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const notebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const excalidrawTheme = resolvedTheme === "dark" ? "dark" : "light";
  const excalidrawLangCode = resolveExcalidrawLangCode(i18n.language);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const getCurrentScene = useCallback((): WhiteboardSceneSnapshot | null => {
    // Excalidraw's class component wipes `this.scene` and `this.files` inside
    // `componentWillUnmount` before passive `useEffect` cleanups run, so never
    // read from `excalidrawApiRef` once unmounting has begun.
    const instance = mountedRef.current ? excalidrawApiRef.current : null;
    if (instance) {
      return buildWhiteboardSceneSnapshot(
        instance.getSceneElements(),
        instance.getAppState(),
        instance.getFiles(),
      );
    }
    return latestSceneRef.current;
  }, []);

  const flushDraftToStorage = useCallback(() => {
    if (!editableRef.current || !dirtyRef.current) return;
    const scene = getCurrentScene();
    if (!scene) return;
    const nonDeleted = getNonDeletedElements(scene.elements);
    writeWhiteboardDraft(safeLocalStorage(), {
      memoId: currentMemoRef.current.id,
      sceneJson: serializeAsJSON(scene.elements, scene.appState, scene.files, "local"),
      title: titleRef.current,
      tagsText: tagsTextRef.current,
      elementCount: nonDeleted.length,
      texts: extractWhiteboardTexts(scene.elements),
      fingerprint: scene.fingerprint,
      baseSceneResourceId: documentRef.current.sceneResourceId,
      updatedAt: new Date().toISOString(),
    });
  }, [getCurrentScene]);

  const loadSceneResource = useCallback(
    async (sceneResourceId: string | undefined, targetDocument?: WhiteboardDocument) => {
      const requestId = ++loadRequestIdRef.current;
      savedFingerprintRef.current = null;
      lastSavedSceneJsonRef.current = null;
      latestSceneRef.current = null;
      setNotePickerOpen(false);
      setSelectedReference(null);
      setSceneDirty(false);
      setSceneLoadError(null);
      let effectiveSceneResourceId = sceneResourceId;
      let effectiveDoc = targetDocument ?? documentRef.current;

      const restoreDraftToCanvas = async (
        draft: NonNullable<ReturnType<typeof readWhiteboardDraft>>,
        options?: { stopLoading?: boolean; errorMessage?: string },
      ): Promise<"restored" | "stale" | "failed"> => {
        try {
          const restored = await loadFromBlob(
            new Blob([draft.sceneJson], { type: "application/vnd.excalidraw+json" }),
            null,
            null,
          );
          if (requestId !== loadRequestIdRef.current) return "stale";
          const files = restored.files ?? {};
          savedFingerprintRef.current = DRAFT_UNSAVED_FINGERPRINT;
          latestSceneRef.current = buildWhiteboardSceneSnapshot(restored.elements, restored.appState, files);
          setTitle(draft.title);
          setTagsText(draft.tagsText);
          setInitialScene(toExcalidrawInitialScene(restored.elements, restored.appState, files));
          setSceneDirty(true);
          if (options?.errorMessage) setError(options.errorMessage);
          if (options?.stopLoading) setSceneLoading(false);
          setCanvasKey((value) => value + 1);
          return "restored";
        } catch {
          clearWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id);
          return "failed";
        }
      };

      const pendingSave = getPendingWhiteboardSave(currentMemoRef.current.id);
      if (pendingSave) {
        awaitingPendingSaveRef.current = true;
        setSceneLoading(true);
        let completed: CompletedWhiteboardSave | null = null;
        try {
          completed = await pendingSave;
        } catch {
          completed = null;
        } finally {
          awaitingPendingSaveRef.current = false;
          if (mountedRef.current) {
            setPendingSaveSettledTick((value) => value + 1);
          }
        }
        if (requestId !== loadRequestIdRef.current) return;
        if (completed) {
          previousSaveBaseRef.current = currentMemoRef.current;
          const merged = retainNewerStructuredMemoSyncBase(completed.memo, currentMemoRef.current);
          currentMemoRef.current = !isLocalMemoId(completed.memo.id)
            ? { ...merged, id: completed.memo.id }
            : merged;
          documentRef.current = completed.document;
          effectiveDoc = completed.document;
          effectiveSceneResourceId = completed.document.sceneResourceId;
          setDocument(completed.document);
          setConflictMemo(null);
          setTitle(currentMemoRef.current.title ?? "");
          setTagsText(currentMemoRef.current.tags.join(", "));
          if (completed.sceneJson !== undefined) {
            try {
              const restored = await loadFromBlob(
                new Blob([completed.sceneJson], { type: "application/vnd.excalidraw+json" }),
                null,
                null,
              );
              if (requestId !== loadRequestIdRef.current) return;
              const files = restored.files ?? {};
              lastSavedSceneJsonRef.current = completed.sceneJson;
              latestSceneRef.current = buildWhiteboardSceneSnapshot(restored.elements, restored.appState, files);
              setInitialScene(toExcalidrawInitialScene(restored.elements, restored.appState, files));
              setSceneLoading(false);
              setCanvasKey((value) => value + 1);
              return;
            } catch {
              // Fall back to loading the persisted resource below.
            }
          }
        }
      }

      const candidateDraft = editableRef.current
        ? readWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id)
        : null;
      const matchingDraft =
        candidateDraft &&
        shouldRestoreWhiteboardDraft(candidateDraft, {
          ...effectiveDoc,
          sceneResourceId: effectiveSceneResourceId,
        })
          ? candidateDraft
          : null;

      if (!effectiveSceneResourceId) {
        if (matchingDraft) {
          const outcome = await restoreDraftToCanvas(matchingDraft, { stopLoading: true });
          if (outcome !== "failed") return;
        }
        setInitialScene({
          elements: [],
          appState: { viewBackgroundColor: "#ffffff" },
          files: {},
        });
        setSceneLoading(false);
        setCanvasKey((value) => value + 1);
        return;
      }

      setSceneLoading(true);
      try {
        const blob = await validateWhiteboardSceneBlob(
          await repository.readResource(effectiveSceneResourceId),
          t("whiteboard.loadError"),
        );
        const persistedSceneJson = await blob.text();
        const restored = await loadFromBlob(blob, null, null);
        if (requestId !== loadRequestIdRef.current) return;
        lastSavedSceneJsonRef.current = persistedSceneJson;

        if (matchingDraft) {
          const outcome = await restoreDraftToCanvas(matchingDraft);
          if (outcome !== "failed") return;
        } else if (candidateDraft) {
          clearWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id);
        }

        const files = restored.files ?? {};
        latestSceneRef.current = buildWhiteboardSceneSnapshot(restored.elements, restored.appState, files);
        setInitialScene(toExcalidrawInitialScene(restored.elements, restored.appState, files));
        setCanvasKey((value) => value + 1);
      } catch (caught) {
        if (requestId !== loadRequestIdRef.current) return;
        const message = caught instanceof Error ? caught.message : t("whiteboard.loadError");
        if (matchingDraft) {
          const outcome = await restoreDraftToCanvas(matchingDraft, { errorMessage: message });
          if (outcome !== "failed") return;
        }
        setSceneLoadError(message);
      } finally {
        if (requestId === loadRequestIdRef.current) {
          setSceneLoading(false);
        }
      }
    },
    [repository, t],
  );

  // Initial load for this memo instance.
  useEffect(() => {
    void loadSceneResource(initialDoc?.sceneResourceId, initialDoc ?? undefined);
    // Intentionally scoped to mount (WorkspaceApp keys WhiteboardEditorPane by memo.id).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep concurrency base and draft key current when sync acknowledges or remaps the memo.
  useEffect(() => {
    const handleMemoSyncAcknowledged = (event: Event) => {
      const receipt = (event as CustomEvent<MemoDetail>).detail;
      if (!receipt || receipt.id !== currentMemoRef.current.id) return;
      const advanced = advanceStructuredMemoSyncBase(currentMemoRef.current, receipt);
      if (advanced !== currentMemoRef.current) {
        currentMemoRef.current = advanced;
      }
    };
    const handleMemoIdRemapped = (event: Event) => {
      const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      if (!(mappings instanceof Map)) return;
      const nextId = mappings.get(currentMemoRef.current.id);
      if (!nextId) return;
      migrateWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id, nextId);
      remapPendingWhiteboardSave(currentMemoRef.current.id, nextId);
      currentMemoRef.current = { ...currentMemoRef.current, id: nextId };
      if (editSessionRef.current?.memoId && mappings.has(editSessionRef.current.memoId)) {
        editSessionRef.current = null;
      }
      remapWaitersRef.current.splice(0).forEach((resolve) => resolve(nextId));
    };
    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, handleMemoSyncAcknowledged);
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, handleMemoIdRemapped);
    return () => {
      window.removeEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, handleMemoSyncAcknowledged);
      window.removeEventListener(MEMO_ID_REMAPPED_EVENT, handleMemoIdRemapped);
    };
  }, []);

  // Reconcile incoming remote/parent memo updates without clobbering active edits.
  useEffect(() => {
    const decision = classifyWhiteboardUpdate(
      memo,
      currentMemoRef.current,
      dirtyRef.current,
      savingRef.current || awaitingPendingSaveRef.current,
      previousSaveBaseRef.current,
    );
    if (decision === "ignore" || decision === "defer") return;
    if (decision === "rebase") {
      const merged = retainNewerStructuredMemoSyncBase(memo, currentMemoRef.current);
      currentMemoRef.current = !isLocalMemoId(memo.id) ? { ...merged, id: memo.id } : merged;
      const parsed = parseWhiteboardDocument(memo.contentMarkdown);
      if (parsed) setDocument(parsed);
      return;
    }
    if (decision === "conflict") {
      setConflictMemo(memo);
      return;
    }
    currentMemoRef.current = memo;
    setConflictMemo(null);
    setTitle(memo.title ?? "");
    setTagsText(memo.tags.join(", "));
    const parsed = parseWhiteboardDocument(memo.contentMarkdown) ?? createWhiteboardDocument();
    setDocument(parsed);
    void loadSceneResource(parsed.sceneResourceId, parsed);
  }, [memo, loadSceneResource, pendingSaveSettledTick]);

  const ensureEditSession = useCallback(async (targetMemo: MemoDetail) => {
    const existing = editSessionRef.current;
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
      editSessionRef.current = local;
      return local.id;
    }
    try {
      const { editSession } = await api.createMemoEditSession(targetMemo.id);
      editSessionRef.current = editSession;
      return editSession.id;
    } catch {
      const fallback = createLocalEditSession(targetMemo);
      editSessionRef.current = fallback;
      return fallback.id;
    }
  }, []);

  const waitForMappedMemoId = useCallback(async () => {
    if (!isLocalMemoId(currentMemoRef.current.id)) return currentMemoRef.current.id;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return currentMemoRef.current.id;
    notifySyncQueueChanged();
    await new Promise<string>((resolve) => {
      let settled = false;
      const finish = (nextId: string) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener(MEMO_ID_REMAPPED_EVENT, onRemapEvent);
        const index = remapWaitersRef.current.indexOf(finish);
        if (index >= 0) remapWaitersRef.current.splice(index, 1);
        resolve(nextId);
      };
      const onRemapEvent = (event: Event) => {
        const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
        if (!(mappings instanceof Map)) return;
        const mapped = mappings.get(currentMemoRef.current.id);
        if (!mapped) return;
        migrateWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id, mapped);
        remapPendingWhiteboardSave(currentMemoRef.current.id, mapped);
        currentMemoRef.current = { ...currentMemoRef.current, id: mapped };
        if (editSessionRef.current?.memoId && mappings.has(editSessionRef.current.memoId)) {
          editSessionRef.current = null;
        }
        finish(mapped);
      };
      const timer = window.setTimeout(() => finish(currentMemoRef.current.id), 5000);
      remapWaitersRef.current.push(finish);
      window.addEventListener(MEMO_ID_REMAPPED_EVENT, onRemapEvent);
    });
    return currentMemoRef.current.id;
  }, []);

  const runSingleSavePass = useCallback(
    async (options?: {
      flushSync?: boolean;
    }): Promise<{ ok: boolean; completed: CompletedWhiteboardSave | null }> => {
    if (!editableRef.current) return { ok: false, completed: null };
    flushDraftToStorage();
    const rawTitleBeforeSave = titleRef.current;
    const rawTagsBeforeSave = tagsTextRef.current;
    const currentTitle = rawTitleBeforeSave.trim() || t("whiteboard.name");
    const currentTags = parseTagsText(rawTagsBeforeSave);
    const liveScene = getCurrentScene();
    if (liveScene) latestSceneRef.current = liveScene;

    const baseMemoSnapshot = currentMemoRef.current;
    const baseTags = baseMemoSnapshot.tags.join(", ");
    const hasMetaChange =
      rawTitleBeforeSave !== (baseMemoSnapshot.title ?? "") || rawTagsBeforeSave !== baseTags;
    const hasSceneChange = Boolean(
      liveScene &&
      (sceneDirtyRef.current ||
        (savedFingerprintRef.current !== null && liveScene.fingerprint !== savedFingerprintRef.current)),
    );
    const nonDeleted = liveScene ? getNonDeletedElements(liveScene.elements) : [];
    const candidateSceneJson = hasSceneChange && liveScene
      ? serializeAsJSON(liveScene.elements, liveScene.appState, liveScene.files, "local")
      : undefined;
    const shouldUploadScene = shouldUploadWhiteboardScene({
      hasSceneChange,
      existingSceneResourceId: documentRef.current.sceneResourceId,
      nonDeletedCount: nonDeleted.length,
      fileCount: liveScene ? Object.keys(liveScene.files).length : 0,
      sceneJson: candidateSceneJson,
      lastSavedSceneJson: lastSavedSceneJsonRef.current,
    });
    if (!hasMetaChange && !shouldUploadScene) {
      if (hasSceneChange && liveScene) {
        savedFingerprintRef.current = liveScene.fingerprint;
        sceneDirtyRef.current = false;
        dirtyRef.current = false;
        if (mountedRef.current) {
          setSceneDirty(false);
        }
      }
      return { ok: true, completed: null };
    }

    if (shouldUploadScene && isLocalMemoId(currentMemoRef.current.id)) {
      const resolvedId = await waitForMappedMemoId();
      if (isLocalMemoId(resolvedId)) {
        if (mountedRef.current) {
          setError(t("whiteboard.offline"));
        }
        return { ok: false, completed: null };
      }
    }

    const baseMemo = currentMemoRef.current;
    savingRef.current = true;
    if (mountedRef.current) {
      setSaving(true);
      setError(null);
    }

    try {
      const editSessionId = await ensureEditSession(baseMemo);
      let sceneJson: string | undefined;
      let previewPng: Blob | null | undefined;
      let elementCount: number | undefined;
      let texts: string[] | undefined;
      let savedFingerprint: string | null = null;

      if (shouldUploadScene && liveScene && candidateSceneJson !== undefined) {
        sceneJson = candidateSceneJson;
        elementCount = nonDeleted.length;
        texts = extractWhiteboardTexts(liveScene.elements);
        savedFingerprint = liveScene.fingerprint;
        if (nonDeleted.length > 0) {
          previewPng = await exportToBlob({
            elements: nonDeleted,
            appState: {
              ...liveScene.appState,
              exportWithDarkMode: false,
              exportBackground: true,
            },
            files: liveScene.files,
            mimeType: "image/png",
            maxWidthOrHeight: 2048,
          });
        } else {
          previewPng = null;
        }
      }

      previousSaveBaseRef.current = baseMemo;
      const result = await saveWhiteboardMemo(
        repository,
        baseMemo,
        documentRef.current,
        currentTitle,
        editSessionId,
        {
          sceneJson,
          previewPng,
          elementCount,
          texts,
          tags: currentTags,
          offlineMessage: t("whiteboard.offline"),
          getLatestMemo: () => currentMemoRef.current,
          getEditSessionId: ensureEditSession,
        },
      );

      const mergedMemo = retainNewerStructuredMemoSyncBase(result.memo, currentMemoRef.current);
      currentMemoRef.current = mergedMemo;
      documentRef.current = result.document;
      if (sceneJson !== undefined) {
        lastSavedSceneJsonRef.current = sceneJson;
      }
      if (savedFingerprint !== null) {
        savedFingerprintRef.current = savedFingerprint;
      } else if (hasSceneChange && liveScene) {
        savedFingerprintRef.current = liveScene.fingerprint;
      }
      const nextNormalizedTitle = mergedMemo.title ?? "";
      const nextNormalizedTags = mergedMemo.tags.join(", ");
      if (titleRef.current === rawTitleBeforeSave && titleRef.current !== nextNormalizedTitle) {
        titleRef.current = nextNormalizedTitle;
        if (mountedRef.current) setTitle(nextNormalizedTitle);
      }
      if (tagsTextRef.current === rawTagsBeforeSave && tagsTextRef.current !== nextNormalizedTags) {
        tagsTextRef.current = nextNormalizedTags;
        if (mountedRef.current) setTagsText(nextNormalizedTags);
      }
      const newestScene = getCurrentScene();
      const sceneStillMatches =
        savedFingerprint !== null
          ? !newestScene || newestScene.fingerprint === savedFingerprint
          : !hasSceneChange || !liveScene || !newestScene || newestScene.fingerprint === liveScene.fingerprint;
      const metaStillMatches =
        titleRef.current === nextNormalizedTitle && tagsTextRef.current === nextNormalizedTags;

      if (sceneStillMatches && metaStillMatches) {
        clearWhiteboardDraft(safeLocalStorage(), mergedMemo.id, {
          ...(savedFingerprint ? { fingerprint: savedFingerprint } : {}),
          title: titleRef.current,
          tagsText: tagsTextRef.current,
        });
      }
      if ((savedFingerprint !== null || hasSceneChange) && sceneStillMatches) {
        sceneDirtyRef.current = false;
      }
      dirtyRef.current = sceneDirtyRef.current || !metaStillMatches;
      if (mountedRef.current) {
        setDocument(result.document);
        setConflictMemo(null);
        if (!sceneDirtyRef.current) {
          setSceneDirty(false);
        }
      }
      await onSavedRef.current(mergedMemo);
      if (options?.flushSync) {
        notifySyncQueueChanged();
      }
      return {
        ok: true,
        completed: {
          memo: mergedMemo,
          document: result.document,
          ...(sceneJson !== undefined ? { sceneJson } : {}),
        },
      };
    } catch (caught) {
      if (mountedRef.current) {
        setError(caught instanceof Error ? caught.message : t("whiteboard.error"));
      }
      return { ok: false, completed: null };
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }, [ensureEditSession, flushDraftToStorage, getCurrentScene, repository, t, waitForMappedMemoId]);

  const save = useCallback(async (options?: { flushSync?: boolean }): Promise<boolean> => {
    if (!editableRef.current) return false;
    if (activeSavePromiseRef.current) {
      await activeSavePromiseRef.current.catch(() => false);
      if (!dirtyRef.current) {
        if (options?.flushSync) notifySyncQueueChanged();
        return true;
      }
    }
    const existingPending = getPendingWhiteboardSave(currentMemoRef.current.id);
    if (existingPending) {
      await existingPending.catch(() => null);
      if (!dirtyRef.current) {
        if (options?.flushSync) notifySyncQueueChanged();
        return true;
      }
    }
    let lastCompleted: CompletedWhiteboardSave | null = null;
    let overallSuccess = true;
    const saveOperation = (async (): Promise<CompletedWhiteboardSave | null> => {
      for (let pass = 0; pass < 3; pass += 1) {
        const result = await runSingleSavePass(options);
        if (!result.ok) {
          overallSuccess = false;
          break;
        }
        if (result.completed) {
          lastCompleted = result.completed;
        }
        if (!dirtyRef.current) break;
      }
      return lastCompleted;
    })();
    const trackedPromise = saveOperation.then(() => overallSuccess);
    activeSavePromiseRef.current = trackedPromise;
    registerPendingWhiteboardSave(currentMemoRef.current.id, saveOperation);
    try {
      return await trackedPromise;
    } finally {
      if (activeSavePromiseRef.current === trackedPromise) {
        activeSavePromiseRef.current = null;
      }
    }
  }, [runSingleSavePass]);

  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (!onRegisterPendingSave) return;
    onRegisterPendingSave(() => saveRef.current({ flushSync: true }));
    return () => onRegisterPendingSave(null);
  }, [onRegisterPendingSave]);

  // Persist dirty edits locally quickly and warn/flush on suspend or unmount.
  useEffect(() => {
    if (!editable || !dirty) return;
    const timer = window.setTimeout(() => flushDraftToStorage(), 200);
    return () => window.clearTimeout(timer);
  }, [editable, dirty, sceneDirty, title, tagsText, flushDraftToStorage]);

  useEffect(() => {
    if (!dirty && !saving) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      flushDraftToStorage();
      event.preventDefault();
    };
    const handlePageHide = () => {
      flushDraftToStorage();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [dirty, saving, flushDraftToStorage]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      excalidrawApiRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      excalidrawApiRef.current = null;
      flushDraftToStorage();
      if (
        editableRef.current &&
        dirtyRef.current &&
        (typeof navigator === "undefined" || navigator.onLine !== false)
      ) {
        void saveRef.current({ flushSync: true });
      }
    };
    // Run only on mount/unmount so memo switches never discard trailing strokes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced auto-save for smooth whiteboard editing.
  useEffect(() => {
    if (!shouldScheduleWhiteboardAutoSave({
      editable,
      dirty,
      saving,
      hasConflict: Boolean(conflictMemo),
      hasError: Boolean(error),
    })) return;
    const timer = window.setTimeout(() => {
      if (typeof navigator !== "undefined" && navigator.onLine === false && sceneDirty) {
        return;
      }
      void saveRef.current();
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [editable, dirty, saving, conflictMemo, error, sceneDirty, title, tagsText]);

  // Keep Excalidraw canvas dimensions synced when EdgeEver sidebars or focus mode resize the pane.
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    let raf = 0;
    const observer = new ResizeObserver(() => {
      if (raf) window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        excalidrawApiRef.current?.refresh();
      });
    });
    observer.observe(host);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  // Cmd/Ctrl + S shortcut.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveRef.current({ flushSync: true });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSceneChange: ExcalidrawChangeHandler = useCallback(
    (elements, appState, files) => {
      setSelectedReference(selectedWhiteboardReference(elements, appState.selectedElementIds, currentMemoRef.current.id));
      const fingerprint = computeSceneFingerprint(elements, appState, files);
      latestSceneRef.current = { elements, appState, files, fingerprint };
      if (savedFingerprintRef.current === null) {
        savedFingerprintRef.current = fingerprint;
        return;
      }
      if (fingerprint !== savedFingerprintRef.current) {
        if (!documentRef.current.sceneResourceId && getNonDeletedElements(elements).length === 0 && Object.keys(files).length === 0) {
          savedFingerprintRef.current = fingerprint;
          return;
        }
        if (errorRef.current) setError(null);
        setSceneDirty(true);
      }
    },
    [],
  );

  const {
    exporting,
    handleExportPng,
    handleExportSvg,
    handleExportExcalidrawFile,
    handleCopyImage,
    handleImportFile,
  } = useWhiteboardImportExport({
    editable,
    title,
    excalidrawTheme,
    excalidrawApiRef,
    getCurrentScene,
    setSceneDirty,
    setError,
    setToast,
    t,
  });

  const openReference = async () => {
    const canvas = excalidrawApiRef.current;
    if (!allowReferences || !canvas || !selectedReference || !onOpenMemo) return;
    const requestId = loadRequestIdRef.current;
    const stillSelected = () => mountedRef.current && editableRef.current && requestId === loadRequestIdRef.current
      && canvas === excalidrawApiRef.current
      && selectedWhiteboardReference(canvas.getSceneElements(), canvas.getAppState().selectedElementIds, currentMemoRef.current.id) === selectedReference;
    if (!stillSelected() || !(await saveRef.current({ flushSync: true })) || !stillSelected()) return;
    await onOpenMemo(selectedReference);
  };

  const handleReloadFromConflict = () => {
    const nextMemo = conflictMemo ?? currentMemoRef.current;
    clearWhiteboardDraft(safeLocalStorage(), nextMemo.id);
    currentMemoRef.current = nextMemo;
    setConflictMemo(null);
    setError(null);
    setTitle(nextMemo.title ?? "");
    setTagsText(nextMemo.tags.join(", "));
    const parsed = parseWhiteboardDocument(nextMemo.contentMarkdown) ?? createWhiteboardDocument();
    setDocument(parsed);
    void loadSceneResource(parsed.sceneResourceId, parsed);
  };

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-card" data-whiteboard-workbench>
      <WhiteboardEditorHeader
        memo={memo}
        selectedNotebookId={currentMemoRef.current.notebookId}
        initialDoc={initialDoc}
        editable={editable}
        readOnly={readOnly}
        title={title}
        tagsText={tagsText}
        saving={saving}
        dirty={dirty}
        toast={toast}
        error={error}
        conflictMemo={conflictMemo}
        sceneLoading={sceneLoading}
        exporting={exporting}
        repository={repository}
        notebookOptions={notebookOptions}
        mobileNotebookPickerOpen={mobileNotebookPickerOpen}
        notebookUpdatePending={notebookUpdatePending}
        desktopFocusMode={desktopFocusMode}
        onMobileNotebookPickerOpenChange={setMobileNotebookPickerOpen}
        onTitleChange={(value) => {
          if (errorRef.current) setError(null);
          setTitle(value);
        }}
        onTagsChange={(value) => {
          if (errorRef.current) setError(null);
          setTagsText(value);
        }}
        onNotebookChange={(notebookId) => {
          if (
            !editable ||
            notebookUpdatePending ||
            notebookId === currentMemoRef.current.notebookId
          ) {
            return;
          }
          setNotebookUpdatePending(true);
          void (async () => {
            if (!(await saveRef.current({ flushSync: true }))) return;
            const targetMemoId = currentMemoRef.current.id;
            await repository.moveMemos({ memoIds: [targetMemoId], notebookId });
            const result = await repository.getMemo(targetMemoId);
            currentMemoRef.current = result.memo;
            await onSaved(result.memo);
          })()
            .catch((caught) =>
              setError(caught instanceof Error ? caught.message : t("whiteboard.error")),
            )
            .finally(() => {
              setNotebookUpdatePending(false);
              setMobileNotebookPickerOpen(false);
            });
        }}
        onBack={() => {
          void (async () => {
            if (!dirty || (await saveRef.current({ flushSync: true }))) onBackToList();
          })();
        }}
        onSave={() => {
          void saveRef.current({ flushSync: true });
        }}
        onCopyImage={() => {
          void handleCopyImage();
        }}
        onExportPng={() => void handleExportPng()}
        onExportSvg={() => void handleExportSvg()}
        onExportFile={handleExportExcalidrawFile}
        onRequestImportFile={() => fileInputRef.current?.click()}
        onInsertReference={allowReferences ? () => setNotePickerOpen(true) : undefined}
        onOpenReference={allowReferences && selectedReference ? () => void openReference() : undefined}
        onReloadFromConflict={handleReloadFromConflict}
        onToggleDesktopFocusMode={onToggleDesktopFocusMode}
        onOpenExecutionCenter={onOpenExecutionCenter}
      />

      {notePickerOpen && allowReferences && excalidrawApiRef.current && (
        <WhiteboardNotePicker
          key={canvasKey}
          sourceId={memo.id}
          scope={localDataScope}
          repository={repository}
          canvas={excalidrawApiRef.current}
          onClose={() => setNotePickerOpen(false)}
        />
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept=".excalidraw,application/json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleImportFile(file);
        }}
      />

      <div ref={canvasHostRef} className="edgeever-whiteboard-canvas relative min-h-0 flex-1 overflow-hidden">
        {sceneLoading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            <span>{t("whiteboard.loading")}</span>
          </div>
        ) : sceneLoadError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="max-w-md text-sm text-slate-600">{sceneLoadError}</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void loadSceneResource(document.sceneResourceId)}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              {t("whiteboard.reload")}
            </Button>
          </div>
        ) : (
          <Excalidraw
            key={canvasKey}
            excalidrawAPI={(apiInstance) => {
              excalidrawApiRef.current = apiInstance;
            }}
            initialData={initialScene}
            theme={excalidrawTheme}
            langCode={excalidrawLangCode}
            viewModeEnabled={!editable}
            onChange={handleSceneChange}
            UIOptions={{
              canvasActions: {
                loadScene: false,
                saveToActiveFile: false,
                export: false,
              },
            }}
          >
            <MainMenu>
              {editable && (
                <MainMenu.Item onSelect={() => void saveRef.current({ flushSync: true })}>
                  {t("whiteboard.save")}
                </MainMenu.Item>
              )}
              <MainMenu.Item onSelect={() => void handleExportPng()}>
                {t("whiteboard.exportPng")}
              </MainMenu.Item>
              <MainMenu.Item onSelect={() => void handleExportSvg()}>
                {t("whiteboard.exportSvg")}
              </MainMenu.Item>
              <MainMenu.Item onSelect={handleExportExcalidrawFile}>
                {t("whiteboard.exportFile")}
              </MainMenu.Item>
              {editable && (
                <MainMenu.Item onSelect={() => fileInputRef.current?.click()}>
                  {t("whiteboard.importFile")}
                </MainMenu.Item>
              )}
              <MainMenu.Separator />
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.DefaultItems.ToggleTheme />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
              <MainMenu.DefaultItems.Help />
            </MainMenu>
          </Excalidraw>
        )}
      </div>
    </div>
  );
}
