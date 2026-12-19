import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import {
  createPosterDocument,
  parsePosterDocument,
  PosterDocumentSchema,
  posterFallbackMarkdown,
  type MemoDetail,
  type Notebook,
  type PosterDocument,
  type PosterElement,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { AI_ASSISTANT_LAUNCHER_POSITION } from "@/lib/ai-assistant-launcher";
import { getNotebookMoveOptions } from "@/lib/app-helpers";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import { createClientUuid } from "@/lib/client-id";
import { createFontLoadState } from "@/lib/font-load-state";
import { platformFor } from "@/lib/poster-design/templates";
import { posterArtworkSnapshot } from "@/lib/poster-save";
import type { EdgeEverRepository } from "@/lib/repository";
import { MEMO_ID_REMAPPED_EVENT } from "@/lib/sync-events";
import {
  AiSidebar,
  readAiSidebarOpen,
  writeAiSidebarOpen,
} from "./ai-sidebar/AiSidebar";
import { AiSidebarErrorBoundary } from "./ai-sidebar/AiSidebarErrorBoundary";
import {
  createEditorInstanceMemoIdentity,
  reconcileEditorInstanceMemoIdentity,
  remapEditorInstanceMemoIdentity,
} from "./editor/editor-instance-identity";
import { IconTooltip } from "./editor/EditorPaneChrome";
import {
  alignPosterElements,
  createPosterShapeElement,
  createPosterTextElement,
  duplicatePosterElements,
  movePosterElementsLayer,
  nudgePosterElements,
  patchPosterElements,
  type PosterTextPreset,
} from "./poster/poster-document-ops";
import { PosterAssetsPanel } from "./poster/PosterAssetsPanel";
import { PosterCanvasSettings } from "./poster/PosterCanvasSettings";
import {
  PosterEditorHeader,
  PosterEditorToolbar,
} from "./poster/PosterEditorChrome";
import {
  PosterCanvasViewport,
  PosterExportDialog,
} from "./poster/PosterCanvasViewport";
import { PosterInspector, type PosterAlign } from "./poster/PosterInspector";
import { PosterLayers } from "./poster/PosterLayers";
import { PosterTemplatePanel } from "./poster/PosterTemplatePanel";
import { usePosterCanvasController } from "./poster/usePosterCanvasController";
import { usePosterMediaActions } from "./poster/usePosterMediaActions";
import { usePosterPersistence } from "./poster/usePosterPersistence";

const artwork = posterArtworkSnapshot;

type Props = {
  memo: MemoDetail;
  repository: EdgeEverRepository;
  readOnly: boolean;
  companionAvailable?: boolean;
  beforeCompanionApply?: () => Promise<void>;
  onCompanionNotesChanged?: () => Promise<void>;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onBackToList: () => void;
  onRegisterPendingSave?: (save: (() => Promise<boolean>) | null) => void;
  onOpenCompanionNote?: (id: string, notebookId: string) => void;
  notebooks?: Notebook[];
  desktopFocusMode?: boolean;
  onOpenExecutionCenter?: () => void;
  onToggleDesktopFocusMode?: () => void;
  aiAssistantOpenToken?: number;
  shortcutSettings?: unknown;
};

export default function PosterEditorPane(props: Props) {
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
  return <PosterEditorSession key={identity.current.instanceKey} {...props} />;
}

function PosterEditorSession({
  memo,
  repository,
  readOnly,
  onSaved,
  onBackToList,
  onRegisterPendingSave,
  onOpenCompanionNote,
  notebooks = [],
  desktopFocusMode = false,
  onToggleDesktopFocusMode,
  onOpenExecutionCenter,
  aiAssistantOpenToken,
  companionAvailable = false,
  beforeCompanionApply,
  onCompanionNotesChanged,
}: Props) {
  const { t, i18n } = useTranslation();
  const zh = prefersChineseContent(i18n.language);
  const initial = useMemo(
    () => parsePosterDocument(memo.contentMarkdown),
    [memo.contentMarkdown],
  );
  const [document, setDocument] = useState<PosterDocument>(
    initial ?? createPosterDocument(),
  );
  const [aiAssistantOpen, setAiAssistantOpen] = useState(readAiSidebarOpen);
  const setAiSidebarOpen = useCallback((open: boolean) => {
    setAiAssistantOpen(open);
    writeAiSidebarOpen(open);
  }, []);
  const handledAiToken = useRef(aiAssistantOpenToken);
  useEffect(() => {
    if (handledAiToken.current === aiAssistantOpenToken) return;
    handledAiToken.current = aiAssistantOpenToken;
    if (!readOnly) setAiSidebarOpen(true);
  }, [aiAssistantOpenToken, readOnly, setAiSidebarOpen]);

  const notebookOptions = useMemo(
    () => getNotebookMoveOptions(notebooks),
    [notebooks],
  );
  const [mobileNotebookPickerOpen, setMobileNotebookPickerOpen] =
    useState(false);
  const [notebookUpdatePending, setNotebookUpdatePending] = useState(false);
  const [tagsText, setTagsText] = useState(memo.tags.join(", "));
  const [title, setTitle] = useState(memo.title ?? "");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [fontLoadState] = useState(createFontLoadState);
  const [canvasRevision, setCanvasRevision] = useState(0);
  const [error, setError] = useState<string | null>(
    initial ? null : t("poster.invalid"),
  );
  const [leftTab, setLeftTab] = useState<"templates" | "assets">("templates");
  const [rightTab, setRightTab] = useState<"properties" | "layers" | "canvas">(
    "canvas",
  );
  const [leftOpen, setLeftOpen] = useState(() => window.innerWidth >= 760);
  const [rightOpen, setRightOpen] = useState(() => window.innerWidth >= 1100);
  const [tool, setTool] = useState<"select" | "hand" | "draw">("select");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [brushColor, setBrushColor] = useState("#16a06e");
  const [brushWidth, setBrushWidth] = useState(8);
  const [grid, setGrid] = useState(false);
  const [safeArea, setSafeArea] = useState(false);
  const [snap, setSnap] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<"png" | "jpeg" | "webp">(
    "png",
  );
  const [exportScale, setExportScale] = useState(1);
  const [exportQuality, setExportQuality] = useState(0.92);
  const [toast, setToast] = useState("");
  const [templateFontsLoading, setTemplateFontsLoading] = useState(false);
  const [, setHistoryVersion] = useState(0);

  const workbenchHost = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const replacementTarget = useRef<string | null>(null);
  const requestImageUploadRef = useRef<(id?: string) => void>(() => {});
  const current = useRef({ title, document, tagsText });
  current.current = { title, document, tagsText };
  const selected = useRef(selectedIds);
  selected.current = selectedIds;
  const undo = useRef<PosterDocument[]>([]);
  const redo = useRef<PosterDocument[]>([]);
  const actions = useRef<{
    commit: (next: PosterDocument, redraw?: boolean) => void;
    add: (element: PosterElement) => void;
  }>({} as never);

  const fontStatus = useSyncExternalStore(
    fontLoadState.subscribe,
    fontLoadState.getSnapshot,
    fontLoadState.getSnapshot,
  );
  const selectedElements = document.elements.filter((element) =>
    selectedIds.includes(element.id),
  );
  const active =
    selectedElements.length === 1 ? selectedElements[0] : undefined;
  const platform = platformFor(
    document.width,
    document.height,
    document.platformId,
  );
  const readResource = useMemo(() => {
    const cache = new Map<string, Promise<Blob>>();
    return (id: string) => {
      if (!cache.has(id)) {
        cache.set(
          id,
          repository.readResource(id).catch((caught) => {
            cache.delete(id);
            throw caught;
          }),
        );
      }
      return cache.get(id)!;
    };
  }, [repository]);

  const {
    canvasReady,
    zoom,
    setZoom,
    fitZoom,
    setAutoFit,
    guides,
    syncSelection,
    exitActiveTextEditing,
    isEditingCanvasText,
  } = usePosterCanvasController({
    canvasHost,
    viewport,
    document,
    currentRef: current,
    selectedRef: selected,
    setSelectedIds,
    actionsRef: actions,
    requestImageUploadRef,
    readResource,
    fontLoadState,
    canvasRevision,
    readOnly,
    busy,
    tool,
    setTool,
    spaceHeld,
    brushColor,
    brushWidth,
    snap,
    leftOpen,
    rightOpen,
    setRightTab,
    setError,
    canvasAriaLabel: t("poster.canvas"),
    drawingName: t("poster.design.drawing"),
    defaultErrorText: t("poster.error"),
  });

  const {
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
  } = usePosterPersistence({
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
    currentRef: current,
    undoRef: undo,
    redoRef: redo,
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
  });

  const editable = !readOnly && Boolean(initial) && ready && !busy;

  const commit = (next: PosterDocument, redraw = true) => {
    const validated = PosterDocumentSchema.safeParse(next);
    if (!validated.success) {
      setError(t("poster.invalid"));
      if (!redraw) setCanvasRevision((version) => version + 1);
      return;
    }
    if (artwork(next) === artwork(current.current.document)) return;
    undo.current = [...undo.current.slice(-49), current.current.document];
    redo.current = [];
    current.current.document = validated.data;
    setDocument(validated.data);
    if (redraw) setCanvasRevision((version) => version + 1);
    setHistoryVersion((version) => version + 1);
    setError(null);
  };

  const patchIds = (
    ids: string[],
    patch: Partial<PosterElement>,
    allowLocked = false,
  ) => {
    commit(
      patchPosterElements(current.current.document, ids, patch, allowLocked),
    );
  };

  const updateElement = (patch: Partial<PosterElement>) =>
    patchIds(selected.current, patch, "locked" in patch || "name" in patch);

  const travel = (back: boolean) => {
    const from = back ? undo.current : redo.current;
    const to = back ? redo.current : undo.current;
    const next = from.pop();
    if (!next) return;
    to.push(current.current.document);
    current.current.document = next;
    setDocument(next);
    setCanvasRevision((version) => version + 1);
    setHistoryVersion((version) => version + 1);
  };

  const selectLayer = (id: string, append: boolean) => {
    const element = current.current.document.elements.find(
      (entry) => entry.id === id,
    );
    const ids =
      element?.groupId && !append
        ? current.current.document.elements
            .filter((entry) => entry.groupId === element.groupId)
            .map((entry) => entry.id)
        : [id];
    syncSelection(
      append
        ? selected.current.includes(id)
          ? selected.current.filter((entry) => entry !== id)
          : [...selected.current, id]
        : ids,
    );
  };

  const removeSelected = () => {
    const value = current.current.document;
    commit({
      ...value,
      elements: value.elements.filter(
        (element) => !selected.current.includes(element.id) || element.locked,
      ),
    });
    syncSelection([]);
  };

  const duplicate = () => {
    const { document: nextDoc, copiedIds } = duplicatePosterElements(
      current.current.document,
      selected.current,
    );
    commit(nextDoc);
    selected.current = copiedIds;
    setSelectedIds(copiedIds);
  };

  const add = (element: PosterElement) => {
    commit({
      ...current.current.document,
      elements: [...current.current.document.elements, element],
    });
    selected.current = [element.id];
    setSelectedIds([element.id]);
    setRightTab("properties");
    setRightOpen(true);
    setTool("select");
  };

  const addText = (style: PosterTextPreset) => {
    add(
      createPosterTextElement(
        current.current.document,
        style,
        t(`poster.design.textStyles.${style}`),
        zh,
      ),
    );
  };

  const addShape = (shape: string) => {
    add(
      createPosterShapeElement(
        current.current.document,
        shape,
        t(`poster.design.shapes.${shape}`),
      ),
    );
  };

  const align = (direction: PosterAlign) => {
    const next = alignPosterElements(
      current.current.document,
      selected.current,
      direction,
    );
    if (next) commit(next);
  };

  const group = (ungroup: boolean) => {
    patchIds(selected.current, {
      groupId: ungroup ? undefined : createClientUuid(),
    });
  };

  const moveLayer = (front: boolean, oneStep = false) => {
    const next = movePosterElementsLayer(
      current.current.document,
      selected.current,
      front,
      oneStep,
    );
    if (next) commit(next);
  };

  actions.current = { commit, add };

  const requestImageUpload = (id?: string) => {
    if (!editable) return;
    replacementTarget.current = id ?? null;
    fileInput.current?.click();
  };
  requestImageUploadRef.current = requestImageUpload;

  const {
    exportImage,
    insertInSource,
    applyTemplate,
    resize,
    changePlatform,
    upload,
    imageFit,
    copyImage,
  } = usePosterMediaActions({
    repository,
    zh,
    title,
    document,
    active,
    busy,
    setBusy,
    setError,
    setToast,
    setTemplateFontsLoading,
    setAutoFit,
    exportScale,
    setExportScale,
    exportQuality,
    currentRef: current,
    currentMemoRef,
    saveRef,
    onSavedRef,
    readResource,
    exitActiveTextEditing,
    waitForMappedMemoId,
    commit,
    add,
    updateElement,
    syncSelection,
    onOpenCompanionNote,
    t,
  });

  useEffect(() => {
    const host = workbenchHost.current;
    if (!host) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width < 760) setLeftOpen(false);
      if (entry.contentRect.width < 1000) setRightOpen(false);
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      if (fontLoadState.getSnapshot() === "error") {
        setCanvasRevision((value) => value + 1);
      }
      setRemapRevision((value) => value + 1);
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [fontLoadState, setRemapRevision]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const keyboardActionsRef = useRef({
    travel,
    duplicate,
    group,
    removeSelected,
    commit,
  });
  keyboardActionsRef.current = {
    travel,
    duplicate,
    group,
    removeSelected,
    commit,
  };

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const input =
        event.target instanceof HTMLElement &&
        (event.target.closest("input,textarea,select,[contenteditable=true]") ||
          isEditingCanvasText());
      const command = event.metaKey || event.ctrlKey;
      if (command && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveRef.current({ flushSync: true });
        return;
      }
      if (input || !editable) return;
      if (event.code === "Space") {
        event.preventDefault();
        setSpaceHeld(true);
        return;
      }
      if (command && event.key.toLowerCase() === "z") {
        event.preventDefault();
        keyboardActionsRef.current.travel(!event.shiftKey);
      } else if (command && event.key.toLowerCase() === "d") {
        event.preventDefault();
        keyboardActionsRef.current.duplicate();
      } else if (command && event.key.toLowerCase() === "g") {
        event.preventDefault();
        keyboardActionsRef.current.group(event.shiftKey);
      } else if (command && event.key.toLowerCase() === "a") {
        event.preventDefault();
        syncSelection(
          current.current.document.elements
            .filter((element) => !element.locked && element.visible !== false)
            .map((element) => element.id),
        );
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        keyboardActionsRef.current.removeSelected();
      } else if (event.key === "Escape") {
        syncSelection([]);
        setTool("select");
      } else if (
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
          event.key,
        ) &&
        selected.current.length
      ) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const dx =
          event.key === "ArrowLeft"
            ? -step
            : event.key === "ArrowRight"
              ? step
              : 0;
        const dy =
          event.key === "ArrowUp"
            ? -step
            : event.key === "ArrowDown"
              ? step
              : 0;
        keyboardActionsRef.current.commit(
          nudgePosterElements(current.current.document, selected.current, dx, dy),
        );
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpaceHeld(false);
    };
    const blur = () => setSpaceHeld(false);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [editable, isEditingCanvasText, saveRef, syncSelection]);

  const safeMargin =
    Math.min(document.width, document.height) * (platform?.margin ?? 0.06);

  return (
    <div
      className="relative flex h-full min-h-0 min-w-0 bg-card"
      data-poster-workbench
    >
      <div
        ref={workbenchHost}
        className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col"
      >
        <PosterEditorHeader
          memo={memo}
          currentMemo={currentMemoRef.current}
          initial={initial}
          document={document}
          title={title}
          onTitleChange={setTitle}
          tagsText={tagsText}
          onTagsChange={setTagsText}
          editable={editable}
          readOnly={readOnly}
          saving={saving}
          dirty={dirty}
          busy={busy}
          canvasReady={canvasReady}
          toast={toast}
          error={error}
          recovery={recovery}
          templateFontsLoading={templateFontsLoading}
          fontStatus={fontStatus}
          repository={repository}
          notebookOptions={notebookOptions}
          mobileNotebookPickerOpen={mobileNotebookPickerOpen}
          notebookUpdatePending={notebookUpdatePending}
          desktopFocusMode={desktopFocusMode}
          onMobileNotebookPickerOpenChange={setMobileNotebookPickerOpen}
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
              await repository.moveMemos({
                memoIds: [targetMemoId],
                notebookId,
              });
              const result = await repository.getMemo(targetMemoId);
              currentMemoRef.current = result.memo;
              await onSaved(result.memo);
            })()
              .catch((caught) =>
                setError(
                  caught instanceof Error ? caught.message : t("poster.error"),
                ),
              )
              .finally(() => {
                setNotebookUpdatePending(false);
                setMobileNotebookPickerOpen(false);
              });
          }}
          onToggleDesktopFocusMode={onToggleDesktopFocusMode}
          onOpenExecutionCenter={onOpenExecutionCenter}
          onBack={() => {
            void (async () => {
              if (
                (!dirty && !needsPreview) ||
                (await saveRef.current({ flushSync: true }))
              ) {
                onBackToList();
              }
            })();
          }}
          onSave={() => {
            void saveRef.current({ flushSync: true });
          }}
          onCopyImage={() => void copyImage()}
          onOpenExport={() => setExportOpen(true)}
          onInsertInSource={() => void insertInSource()}
          onRetryCanvas={() => setCanvasRevision((value) => value + 1)}
          onRestoreDraft={(draft) => {
            commit(draft.document);
            setTitle(draft.title);
            if (typeof draft.tagsText === "string") setTagsText(draft.tagsText);
            setRecovery(null);
          }}
          onDismissRecovery={() => setRecovery(null)}
          onSetError={setError}
        />
        <PosterEditorToolbar
          zh={zh}
          editable={editable}
          document={document}
          platform={platform}
          zoom={zoom}
          fitZoom={fitZoom}
          selectedCount={selectedIds.length}
          leftOpen={leftOpen}
          rightOpen={rightOpen}
          tool={tool}
          brushColor={brushColor}
          brushWidth={brushWidth}
          canUndo={undo.current.length > 0}
          canRedo={redo.current.length > 0}
          grid={grid}
          snap={snap}
          safeArea={safeArea}
          onToggleLeft={() => setLeftOpen(!leftOpen)}
          onToggleRight={() => setRightOpen(!rightOpen)}
          onOpenCanvasSettings={() => {
            setRightTab("canvas");
            setRightOpen(true);
          }}
          onChangePlatform={changePlatform}
          onSetZoom={(nextZoom, nextAutoFit) => {
            setAutoFit(nextAutoFit);
            setZoom(nextZoom);
          }}
          onAddHeading={() => addText("heading")}
          onOpenAssets={() => {
            setLeftTab("assets");
            setLeftOpen(true);
          }}
          onUploadImage={() => requestImageUpload()}
          onSetTool={setTool}
          onSetBrushColor={setBrushColor}
          onSetBrushWidth={setBrushWidth}
          onUndo={() => travel(true)}
          onRedo={() => travel(false)}
          onToggleGrid={() => setGrid(!grid)}
          onToggleSnap={() => setSnap(!snap)}
          onToggleSafeArea={() => setSafeArea(!safeArea)}
        />
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            const targetId = replacementTarget.current;
            replacementTarget.current = null;
            if (file && editable) void upload(file, targetId);
          }}
        />
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {leftOpen && (
            <aside className="flex w-[252px] shrink-0 flex-col border-r bg-card">
              <div className="grid h-11 shrink-0 grid-cols-2 border-b px-2 text-xs">
                {(["templates", "assets"] as const).map((tab) => (
                  <button
                    key={tab}
                    className={`border-b-2 ${leftTab === tab ? "border-foreground font-semibold text-foreground" : "border-transparent text-slate-500"}`}
                    onClick={() => setLeftTab(tab)}
                  >
                    {t(`poster.design.${tab}`)}
                  </button>
                ))}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {leftTab === "templates" ? (
                  <PosterTemplatePanel
                    platformId={platform?.id}
                    templateId={document.templateId}
                    zh={zh}
                    disabled={!editable}
                    onApply={(id) => void applyTemplate(id)}
                  />
                ) : (
                  <PosterAssetsPanel
                    repository={repository}
                    disabled={!editable}
                    onUpload={() => requestImageUpload()}
                    onResource={(resource) => {
                      void readResource(resource.id)
                        .then((blob) =>
                          upload(
                            new File([blob], resource.filename ?? "image.png", {
                              type: resource.mimeType ?? blob.type,
                            }),
                          ),
                        )
                        .catch((caught) => setError(String(caught)));
                    }}
                    onText={addText}
                    onShape={addShape}
                  />
                )}
              </div>
            </aside>
          )}
          <PosterCanvasViewport
            viewportRef={viewport}
            canvasHostRef={canvasHost}
            document={document}
            zoom={zoom}
            zh={zh}
            editable={editable}
            tool={tool}
            spaceHeld={spaceHeld}
            grid={grid}
            safeArea={safeArea}
            safeMargin={safeMargin}
            platform={platform}
            guides={guides}
            canvasReady={canvasReady}
            selectedCount={selectedIds.length}
            onUploadFile={(file) => void upload(file)}
            onDuplicate={duplicate}
            onGroup={group}
            onMoveLayer={(front) => moveLayer(front)}
            onDelete={removeSelected}
          />
          {rightOpen && (
            <aside className="flex w-[280px] shrink-0 flex-col border-l bg-card">
              <div className="grid h-11 shrink-0 grid-cols-2 border-b px-2 text-xs">
                {(["properties", "layers", "canvas"] as const).map((tab) => (
                  <button
                    key={tab}
                    className={`border-b-2 ${rightTab === tab ? "border-foreground font-semibold text-foreground" : "border-transparent text-slate-500"}`}
                    onClick={() => setRightTab(tab)}
                  >
                    {tab === "canvas"
                      ? t("poster.design.canvasTab")
                      : t(`poster.${tab}`)}
                  </button>
                ))}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {rightTab === "properties" ? (
                  <PosterInspector
                    fontStatus={fontStatus}
                    onRetryFont={() => {
                      setError(null);
                      setCanvasRevision((value) => value + 1);
                    }}
                    elements={selectedElements}
                    disabled={!editable}
                    zh={zh}
                    onPatch={updateElement}
                    onAlign={align}
                    onDuplicate={duplicate}
                    onDelete={removeSelected}
                    onImageFit={(cover) => void imageFit(cover)}
                  />
                ) : rightTab === "layers" ? (
                  <PosterLayers
                    elements={document.elements}
                    selected={selectedIds}
                    disabled={!editable}
                    onSelect={selectLayer}
                    onChange={(id, patch) => patchIds([id], patch, true)}
                    onGroup={group}
                    onMove={moveLayer}
                  />
                ) : (
                  <PosterCanvasSettings
                    document={document}
                    disabled={!editable}
                    zh={zh}
                    onChange={commit}
                    onResize={(width, height) => void resize(width, height)}
                    onPlatform={changePlatform}
                  />
                )}
              </div>
            </aside>
          )}
        </div>
        <PosterExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          document={document}
          fontStatus={fontStatus}
          onRetryFont={() => setCanvasRevision((value) => value + 1)}
          exportFormat={exportFormat}
          onExportFormatChange={setExportFormat}
          exportScale={exportScale}
          onExportScaleChange={setExportScale}
          exportQuality={exportQuality}
          onExportQualityChange={setExportQuality}
          busy={busy}
          onDownload={(format) => void exportImage(format)}
        />
        {!readOnly && !aiAssistantOpen && (
          <IconTooltip side="left" label={t("aiAssistant.open")}>
            <Button
              variant="outline"
              size="icon"
              data-ai-assistant-launcher=""
              aria-label={t("aiAssistant.open")}
              className={`${AI_ASSISTANT_LAUNCHER_POSITION} absolute z-30 size-11 rounded-full border-slate-200 bg-card text-slate-950 shadow-[0_8px_24px_rgba(15,23,42,0.14)]`}
              onClick={() => setAiSidebarOpen(true)}
            >
              <Sparkles className="size-5" strokeWidth={1.75} />
            </Button>
          </IconTooltip>
        )}
      </div>
      <AiSidebarErrorBoundary
        open={aiAssistantOpen}
        onOpenChange={setAiSidebarOpen}
      >
        <AiSidebar
          open={aiAssistantOpen}
          onOpenChange={setAiSidebarOpen}
          companionAvailable={companionAvailable}
          contentMarkdown={`${posterFallbackMarkdown(document)}\n\nEditable poster canvas: ${document.width} × ${document.height}. Use get_poster and update_poster to edit elements; do not replace the note Markdown.`}
          selectionMarkdown={
            selectedIds.length
              ? `Selected poster element IDs: ${selectedIds.join(", ")}. Preserve elements outside this selection unless the user explicitly asks to change the whole poster.`
              : undefined
          }
          memoId={currentMemoRef.current.id}
          notebookId={currentMemoRef.current.notebookId}
          noteTitle={title}
          notebookTitle={
            notebookOptions.find(
              (item) => item.id === currentMemoRef.current.notebookId,
            )?.name
          }
          beforeCompanionApply={async () => {
            if (!(await saveRef.current({ flushSync: true }))) {
              throw new Error("save failed");
            }
            await beforeCompanionApply?.();
          }}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenCompanionNote}
        />
      </AiSidebarErrorBoundary>
    </div>
  );
}
