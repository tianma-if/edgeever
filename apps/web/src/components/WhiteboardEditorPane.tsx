import "@excalidraw/excalidraw/index.css";
import {
  Excalidraw,
  MainMenu,
  exportToBlob,
  exportToSvg,
  getNonDeletedElements,
  loadFromBlob,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import {
  createWhiteboardDocument,
  normalizeWhiteboardTexts,
  parseWhiteboardDocument,
  type MemoDetail,
  type MemoEditSession,
  type Notebook,
  type WhiteboardDocument,
} from "@edgeever/shared";
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  Download,
  LoaderCircle,
  RefreshCw,
  Save,
  Upload,
} from "lucide-react";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAppearanceTheme } from "@/components/ThemeProvider";
import { api } from "@/lib/api";
import { getNotebookMoveOptions } from "@/lib/app-helpers";
import { copyImageBlobToClipboard } from "@/lib/clipboard";
import { downloadBlob } from "@/lib/infographic-image-export";
import { isLocalMemoId } from "@/lib/local-mirror";
import type { EdgeEverRepository } from "@/lib/repository";
import { advanceStructuredMemoSyncBase, retainNewerStructuredMemoSyncBase } from "@/lib/structured-memo-sync";
import { MEMO_ID_REMAPPED_EVENT, MEMO_SYNC_ACKNOWLEDGED_EVENT, notifySyncQueueChanged } from "@/lib/sync-events";
import { parseTagsText } from "@/lib/utils";
import {
  classifyWhiteboardUpdate,
  clearWhiteboardDraft,
  migrateWhiteboardDraft,
  readWhiteboardDraft,
  saveWhiteboardMemo,
  shouldRestoreWhiteboardDraft,
  shouldScheduleWhiteboardAutoSave,
  shouldUploadWhiteboardScene,
  validateWhiteboardSceneBlob,
  writeWhiteboardDraft,
} from "@/lib/whiteboard-save";
import {
  createLocalEditSession,
  requiresLocalEditSession,
} from "./editor/editor-pane-helpers";
import { IconTooltip } from "./editor/EditorPaneChrome";
import {
  MEMO_EDITOR_METADATA_ROW_CLASS_NAME,
  MEMO_EDITOR_TOP_ROW_CLASS_NAME,
} from "./MemoEditorChromeDensity";
import { MemoEditorHeaderActions } from "./MemoEditorHeaderActions";
import { MemoEditorMetadataRow } from "./MemoEditorMetadataRow";
import {
  MemoEditorFocusModeButton,
  MemoEditorTopRowLeading,
} from "./MemoEditorTopRowLeading";
import { MemoTitleInput } from "./MemoTitleInput";

type ExcalidrawComponentProps = ComponentProps<typeof Excalidraw>;
type ExcalidrawChangeHandler = NonNullable<ExcalidrawComponentProps["onChange"]>;
type ExcalidrawElements = Parameters<ExcalidrawChangeHandler>[0];
type ExcalidrawAppState = Parameters<ExcalidrawChangeHandler>[1];
type ExcalidrawFiles = Parameters<ExcalidrawChangeHandler>[2];
type ExcalidrawApi = Parameters<NonNullable<ExcalidrawComponentProps["excalidrawAPI"]>>[0];
type ExcalidrawInitialData = Awaited<
  Exclude<ExcalidrawComponentProps["initialData"], (() => unknown) | undefined>
>;

const EXCALIDRAW_LANG_MAP: Record<string, string> = {
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  "en-US": "en",
  en: "en",
  ja: "ja-JP",
  pl: "pl-PL",
  ru: "ru-RU",
  es: "es-ES",
  de: "de-DE",
  fr: "fr-FR",
};

const resolveExcalidrawLangCode = (language: string) =>
  EXCALIDRAW_LANG_MAP[language] ?? EXCALIDRAW_LANG_MAP[language.split("-")[0] ?? ""] ?? "en";

const computeSceneFingerprint = (
  elements: ExcalidrawElements,
  appState: Partial<ExcalidrawAppState>,
  files: ExcalidrawFiles,
) => {
  const nonDeleted = getNonDeletedElements(elements);
  const elementsDigest = elements
    .map((element) => `${element.id}:${element.version}:${element.versionNonce ?? ""}:${element.isDeleted ? 1 : 0}`)
    .join("|");
  const fileIds = Object.keys(files)
    .sort()
    .map((id) => `${id}:${files[id]?.dataURL?.length ?? 0}`)
    .join(",");
  return `${nonDeleted.length}:${appState.viewBackgroundColor ?? ""}:${fileIds}:${elementsDigest}`;
};

const safeLocalStorage = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

const DRAFT_UNSAVED_FINGERPRINT = "__draft_unsaved__";

const extractWhiteboardTexts = (elements: ExcalidrawElements): string[] => {
  const texts: string[] = [];
  for (const element of getNonDeletedElements(elements)) {
    if (element.type === "text" && typeof element.text === "string" && element.text.trim()) {
      texts.push(element.text);
    }
  }
  return normalizeWhiteboardTexts(texts);
};

const sanitizeFilename = (title: string, fallback: string) =>
  title.trim().replace(/[\\/:*?"<>|]/g, "_") || fallback;

type Props = {
  memo: MemoDetail;
  repository: EdgeEverRepository;
  readOnly: boolean;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onBackToList: () => void;
  onRegisterPendingSave?: (save: (() => Promise<boolean>) | null) => void;
  notebooks?: Notebook[];
  desktopFocusMode?: boolean;
  onOpenExecutionCenter?: () => void;
  onToggleDesktopFocusMode?: () => void;
};

export default function WhiteboardEditorPane({
  memo,
  repository,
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
  const [sceneLoading, setSceneLoading] = useState(Boolean(initialDoc?.sceneResourceId));
  const [sceneLoadError, setSceneLoadError] = useState<string | null>(null);
  const [initialScene, setInitialScene] = useState<ExcalidrawInitialData>(null);
  const [canvasKey, setCanvasKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [conflictMemo, setConflictMemo] = useState<MemoDetail | null>(null);
  const [toast, setToast] = useState("");
  const [exporting, setExporting] = useState(false);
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
  const activeSavePromiseRef = useRef<Promise<boolean> | null>(null);
  const loadRequestIdRef = useRef(0);
  const remapWaitersRef = useRef<Array<(memoId: string) => void>>([]);
  const savedFingerprintRef = useRef<string | null>(null);
  const lastSavedSceneJsonRef = useRef<string | null>(null);
  const latestSceneRef = useRef<{
    elements: ExcalidrawElements;
    appState: ExcalidrawAppState;
    files: ExcalidrawFiles;
    fingerprint: string;
  } | null>(null);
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

  const metadataDirty = useMemo(() => {
    const baseTitle = currentMemoRef.current.title ?? "";
    const baseTags = currentMemoRef.current.tags.join(", ");
    return title !== baseTitle || tagsText !== baseTags;
  }, [title, tagsText]);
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

  const getCurrentScene = useCallback(() => {
    const instance = excalidrawApiRef.current;
    if (instance) {
      const elements = instance.getSceneElements();
      const appState = instance.getAppState();
      const files = instance.getFiles();
      return {
        elements,
        appState,
        files,
        fingerprint: computeSceneFingerprint(elements, appState, files),
      };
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
      setSceneDirty(false);
      setSceneLoadError(null);
      const effectiveDoc = targetDocument ?? documentRef.current;
      const candidateDraft = editableRef.current
        ? readWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id)
        : null;
      const matchingDraft =
        candidateDraft && shouldRestoreWhiteboardDraft(candidateDraft, { ...effectiveDoc, sceneResourceId })
          ? candidateDraft
          : null;

      if (!sceneResourceId) {
        if (matchingDraft) {
          try {
            const draftRestored = await loadFromBlob(
              new Blob([matchingDraft.sceneJson], { type: "application/vnd.excalidraw+json" }),
              null,
              null,
            );
            if (requestId !== loadRequestIdRef.current) return;
            savedFingerprintRef.current = DRAFT_UNSAVED_FINGERPRINT;
            setTitle(matchingDraft.title);
            setTagsText(matchingDraft.tagsText);
            setInitialScene({
              elements: draftRestored.elements,
              appState: { ...draftRestored.appState, theme: undefined },
              files: draftRestored.files ?? {},
              scrollToContent: true,
            });
            setSceneDirty(true);
            setSceneLoading(false);
            setCanvasKey((value) => value + 1);
            return;
          } catch {
            clearWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id);
          }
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
          await repository.readResource(sceneResourceId),
          t("whiteboard.loadError"),
        );
        const persistedSceneJson = await blob.text();
        const restored = await loadFromBlob(blob, null, null);
        if (requestId !== loadRequestIdRef.current) return;
        lastSavedSceneJsonRef.current = persistedSceneJson;

        if (matchingDraft) {
          try {
            const draftRestored = await loadFromBlob(
              new Blob([matchingDraft.sceneJson], { type: "application/vnd.excalidraw+json" }),
              null,
              null,
            );
            if (requestId !== loadRequestIdRef.current) return;
            savedFingerprintRef.current = DRAFT_UNSAVED_FINGERPRINT;
            setTitle(matchingDraft.title);
            setTagsText(matchingDraft.tagsText);
            setInitialScene({
              elements: draftRestored.elements,
              appState: { ...draftRestored.appState, theme: undefined },
              files: draftRestored.files ?? {},
              scrollToContent: true,
            });
            setSceneDirty(true);
            setCanvasKey((value) => value + 1);
            return;
          } catch {
            clearWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id);
          }
        } else if (candidateDraft) {
          clearWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id);
        }

        setInitialScene({
          elements: restored.elements,
          appState: {
            ...restored.appState,
            theme: undefined,
          },
          files: restored.files ?? {},
          scrollToContent: true,
        });
        setCanvasKey((value) => value + 1);
      } catch (caught) {
        if (requestId !== loadRequestIdRef.current) return;
        if (matchingDraft) {
          try {
            const draftRestored = await loadFromBlob(
              new Blob([matchingDraft.sceneJson], { type: "application/vnd.excalidraw+json" }),
              null,
              null,
            );
            if (requestId !== loadRequestIdRef.current) return;
            savedFingerprintRef.current = DRAFT_UNSAVED_FINGERPRINT;
            setTitle(matchingDraft.title);
            setTagsText(matchingDraft.tagsText);
            setInitialScene({
              elements: draftRestored.elements,
              appState: { ...draftRestored.appState, theme: undefined },
              files: draftRestored.files ?? {},
              scrollToContent: true,
            });
            setSceneDirty(true);
            setError(caught instanceof Error ? caught.message : t("whiteboard.loadError"));
            setCanvasKey((value) => value + 1);
            return;
          } catch {
            clearWhiteboardDraft(safeLocalStorage(), currentMemoRef.current.id);
          }
        }
        setSceneLoadError(caught instanceof Error ? caught.message : t("whiteboard.loadError"));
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
      remapWaitersRef.current.splice(0).forEach((resolve) => resolve(currentMemoRef.current.id));
    };
  }, []);

  // Reconcile incoming remote/parent memo updates without clobbering active edits.
  useEffect(() => {
    const decision = classifyWhiteboardUpdate(
      memo,
      currentMemoRef.current,
      dirtyRef.current,
      savingRef.current,
      previousSaveBaseRef.current,
    );
    if (decision === "ignore" || decision === "defer") return;
    if (decision === "rebase") {
      currentMemoRef.current = retainNewerStructuredMemoSyncBase(memo, currentMemoRef.current);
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
  }, [memo, loadSceneResource]);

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

  const runSingleSavePass = useCallback(async (options?: { flushSync?: boolean }): Promise<boolean> => {
    if (!editableRef.current) return false;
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
        if (mountedRef.current) {
          setSceneDirty(false);
        }
      }
      return true;
    }

    if (shouldUploadScene && isLocalMemoId(currentMemoRef.current.id)) {
      const resolvedId = await waitForMappedMemoId();
      if (isLocalMemoId(resolvedId)) {
        if (mountedRef.current) {
          setError(t("whiteboard.offline"));
        }
        return false;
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
      if (mountedRef.current) {
        setDocument(result.document);
        setConflictMemo(null);
        if ((savedFingerprint !== null || hasSceneChange) && sceneStillMatches) {
          setSceneDirty(false);
        }
      }
      await onSavedRef.current(mergedMemo);
      if (options?.flushSync) {
        notifySyncQueueChanged();
      }
      return true;
    } catch (caught) {
      if (mountedRef.current) {
        setError(caught instanceof Error ? caught.message : t("whiteboard.error"));
      }
      return false;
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
      if (!dirtyRef.current) return true;
    }
    let overallSuccess = true;
    for (let pass = 0; pass < 3; pass += 1) {
      const promise = runSingleSavePass(options);
      activeSavePromiseRef.current = promise;
      try {
        overallSuccess = await promise;
      } finally {
        if (activeSavePromiseRef.current === promise) {
          activeSavePromiseRef.current = null;
        }
      }
      if (!overallSuccess || !dirtyRef.current) break;
    }
    return overallSuccess;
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

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      flushDraftToStorage();
      mountedRef.current = false;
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

  const handleExportPng = async () => {
    const scene = getCurrentScene();
    const nonDeleted = scene ? getNonDeletedElements(scene.elements) : [];
    if (!scene || nonDeleted.length === 0) {
      setError(t("whiteboard.emptyCanvas"));
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const blob = await exportToBlob({
        elements: nonDeleted,
        appState: {
          ...scene.appState,
          exportWithDarkMode: excalidrawTheme === "dark",
          exportBackground: true,
        },
        files: scene.files,
        mimeType: "image/png",
      });
      downloadBlob(blob, `${sanitizeFilename(title, "whiteboard")}.png`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.error"));
    } finally {
      setExporting(false);
    }
  };

  const handleExportSvg = async () => {
    const scene = getCurrentScene();
    const nonDeleted = scene ? getNonDeletedElements(scene.elements) : [];
    if (!scene || nonDeleted.length === 0) {
      setError(t("whiteboard.emptyCanvas"));
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const svg = await exportToSvg({
        elements: nonDeleted,
        appState: {
          ...scene.appState,
          exportWithDarkMode: excalidrawTheme === "dark",
          exportBackground: true,
        },
        files: scene.files,
      });
      const serialized = new XMLSerializer().serializeToString(svg);
      downloadBlob(
        new Blob([serialized], { type: "image/svg+xml;charset=utf-8" }),
        `${sanitizeFilename(title, "whiteboard")}.svg`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.error"));
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcalidrawFile = () => {
    const scene = getCurrentScene();
    if (!scene) return;
    const json = serializeAsJSON(scene.elements, scene.appState, scene.files, "local");
    downloadBlob(
      new Blob([json], { type: "application/vnd.excalidraw+json" }),
      `${sanitizeFilename(title, "whiteboard")}.excalidraw`,
    );
  };

  const handleCopyImage = async () => {
    const scene = getCurrentScene();
    const nonDeleted = scene ? getNonDeletedElements(scene.elements) : [];
    if (!scene || nonDeleted.length === 0) {
      setError(t("whiteboard.emptyCanvas"));
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const blob = await exportToBlob({
        elements: nonDeleted,
        appState: {
          ...scene.appState,
          exportWithDarkMode: excalidrawTheme === "dark",
          exportBackground: true,
        },
        files: scene.files,
        mimeType: "image/png",
      });
      if (!(await copyImageBlobToClipboard(blob))) {
        throw new Error(t("whiteboard.copyFailed"));
      }
      setToast(t("whiteboard.copied"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.copyFailed"));
    } finally {
      setExporting(false);
    }
  };

  const handleImportFile = async (file: File) => {
    if (!editable) return;
    setError(null);
    try {
      const loaded = await loadFromBlob(file, null, null);
      const instance = excalidrawApiRef.current;
      if (instance) {
        if (loaded.files && Object.keys(loaded.files).length > 0) {
          instance.addFiles(Object.values(loaded.files));
        }
        instance.updateScene({
          elements: loaded.elements,
          appState: loaded.appState,
        });
        instance.scrollToContent(loaded.elements, { fitToContent: true });
      }
      setSceneDirty(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.loadError"));
    }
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
      <header className="shrink-0 border-b border-slate-200 bg-card">
        <div className={MEMO_EDITOR_TOP_ROW_CLASS_NAME}>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 px-4 sm:flex-nowrap">
            <MemoEditorTopRowLeading
              mobileBackButton={
                <IconTooltip label={t("whiteboard.back")}>
                  <Button
                    className="lg:hidden"
                    variant="ghost"
                    size="icon"
                    aria-label={t("whiteboard.back")}
                    onClick={() => {
                      void (async () => {
                        if (!dirty || (await saveRef.current({ flushSync: true }))) onBackToList();
                      })();
                    }}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                </IconTooltip>
              }
              titleInput={
                <MemoTitleInput
                  value={title}
                  onValueChange={(value) => {
                    if (errorRef.current) setError(null);
                    setTitle(value);
                  }}
                  readOnly={!editable}
                  placeholder={t("whiteboard.name")}
                  ariaLabel={t("whiteboard.title")}
                />
              }
            />
            <MemoEditorMetadataRow
              rowClassName={MEMO_EDITOR_METADATA_ROW_CLASS_NAME}
              contentMarkdown={memo.contentMarkdown}
              disabled={!editable}
              mobileNotebookPickerOpen={mobileNotebookPickerOpen}
              notebookOptions={notebookOptions}
              notebookUpdatePending={notebookUpdatePending || saving}
              repository={repository}
              selectedNotebookId={currentMemoRef.current.notebookId}
              tagsText={tagsText}
              title={title}
              onMobileNotebookPickerOpenChange={setMobileNotebookPickerOpen}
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
            />
          </div>

          <div className="flex shrink-0 items-center gap-1 pr-2">
            {toast ? (
              <span role="status" className="hidden text-xs text-emerald-600 md:inline-flex">
                {toast}
              </span>
            ) : (
              <span role="status" className="hidden text-xs text-slate-500 sm:inline-flex">
                {t(
                  readOnly
                    ? "whiteboard.readOnly"
                    : saving
                      ? "whiteboard.saving"
                      : dirty
                        ? "whiteboard.unsaved"
                        : "whiteboard.saved",
                )}
              </span>
            )}
            <IconTooltip label={t("whiteboard.save")}>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={t("whiteboard.save")}
                disabled={!editable || saving || !dirty}
                onClick={() => {
                  void saveRef.current({ flushSync: true });
                }}
              >
                {saving ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
              </Button>
            </IconTooltip>
            <IconTooltip label={t("whiteboard.copyImage")}>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={t("whiteboard.copyImage")}
                disabled={sceneLoading || exporting || !initialDoc}
                onClick={() => {
                  void handleCopyImage();
                }}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </IconTooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1 px-2.5 text-xs"
                  disabled={sceneLoading || exporting || !initialDoc}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t("whiteboard.exportPng")}</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onSelect={() => void handleExportPng()}>
                  <Download className="mr-2 h-4 w-4" />
                  {t("whiteboard.exportPng")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void handleExportSvg()}>
                  <Download className="mr-2 h-4 w-4" />
                  {t("whiteboard.exportSvg")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={handleExportExcalidrawFile}>
                  <Download className="mr-2 h-4 w-4" />
                  {t("whiteboard.exportFile")}
                </DropdownMenuItem>
                {editable && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                      <Upload className="mr-2 h-4 w-4" />
                      {t("whiteboard.importFile")}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {onToggleDesktopFocusMode && (
              <MemoEditorFocusModeButton
                desktopFocusMode={desktopFocusMode}
                onToggleDesktopFocusMode={onToggleDesktopFocusMode}
              />
            )}
            {onOpenExecutionCenter && (
              <MemoEditorHeaderActions
                onOpenExecutionCenter={onOpenExecutionCenter}
                moreMenuItems={
                  <>
                    <DropdownMenuItem
                      disabled={sceneLoading || exporting || !initialDoc}
                      onSelect={() => void handleExportPng()}
                    >
                      {t("whiteboard.exportPng")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={sceneLoading || exporting || !initialDoc}
                      onSelect={() => void handleExportSvg()}
                    >
                      {t("whiteboard.exportSvg")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={sceneLoading || !initialDoc}
                      onSelect={handleExportExcalidrawFile}
                    >
                      {t("whiteboard.exportFile")}
                    </DropdownMenuItem>
                  </>
                }
              />
            )}
          </div>
        </div>

        {(error || conflictMemo || !initialDoc) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-amber-50/70 px-4 py-1.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <span>{error ?? (conflictMemo ? t("whiteboard.conflict") : t("whiteboard.loadError"))}</span>
            <div className="flex items-center gap-2">
              {conflictMemo && (
                <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={handleReloadFromConflict}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t("whiteboard.reload")}
                </Button>
              )}
              {!initialDoc && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() =>
                    downloadBlob(
                      new Blob([memo.contentMarkdown], { type: "text/markdown" }),
                      "whiteboard-source.md",
                    )
                  }
                >
                  {t("whiteboard.downloadSource")}
                </Button>
              )}
            </div>
          </div>
        )}
      </header>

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
