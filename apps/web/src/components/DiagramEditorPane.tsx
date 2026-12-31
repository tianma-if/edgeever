import { MindMapImageResizeHandle } from "./MindMapImageResizeHandle";
import { AI_ASSISTANT_LAUNCHER_POSITION } from "@/lib/ai-assistant-launcher";
import { diagramEditorSnapshot } from "@/lib/diagram-editor-snapshot";
import { formatMindMapOutline, type MindMapOutlineDraft, type MindMapOutlineError } from "@/lib/mind-map-outline";
import type { DiagramImage } from "./DiagramImagePreview";
import { MindMapOutlineEditor } from "@/components/MindMapOutlineEditor";
import { createEditorInstanceMemoIdentity, reconcileEditorInstanceMemoIdentity } from "@/components/editor/editor-instance-identity";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Graph, type Node } from "@antv/x6";
import {
  Box,
  Circle,
  Diamond,
  GitBranch,
  ListTree,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  MIND_MAP_CONNECTOR_NAME,
  mindMapImageNaturalSize,
  mindMapConnector,
  parseDiagramDocument,
  resolveDiagramStructure,
  resolveDiagramTheme,
  resolveFlowchartTheme,
  serializeDiagramDocument,
  type DiagramStructure,
  type DiagramTheme,
  type MemoDetail,
  type MemoEditSession,
  type Notebook,
} from "@edgeever/shared";
import { AiSidebar, readAiSidebarOpen, writeAiSidebarOpen } from "@/components/ai-sidebar/AiSidebar";
import { AiSidebarErrorBoundary } from "@/components/ai-sidebar/AiSidebarErrorBoundary";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { Button } from "@/components/ui/button";
import { DiagramToolbar } from "@/components/DiagramToolbar";
import { nextTitleStatusClearance } from "@/components/MemoEditorChromeDensity";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAppearanceTheme } from "@/components/ThemeProvider";
import { formatShortcutBinding, getNotebookMoveOptions, type ShortcutSettings } from "@/lib/app-helpers";
import type { DiagramAppearance } from "@/lib/diagram-theme";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";
import {
  ArchitectureComponentLibrary,
  DiagramInsertMenu,
} from "./diagram/architecture-library";
import {
  graphToDocument,
  nodeEditorState,
} from "./diagram/diagram-graph-cells";
import { applyGraphPalette } from "./diagram/diagram-graph-operations";
import type {
  ArchitectureLibraryItem,
  FlowPointerDragState,
  FlowQuickCreateState,
  MindMapInsertRelation,
  NodeData,
} from "./diagram/diagram-types";
import {
  diagramClientToLocalPoint,
  ensureDiagramPaperContainsNodes,
  readDiagramContent,
  removeFlowDraftEdge,
  zoomDiagram,
} from "./diagram/diagram-viewport";
import { DiagramCanvasOverlays } from "./diagram/DiagramCanvasOverlays";
import { DiagramEditorDialogs } from "./diagram/DiagramEditorDialogs";
import { DiagramEditorHeader } from "./diagram/DiagramEditorHeader";
import { DiagramToolbarSelectionEditor } from "./diagram/DiagramToolbarSelectionEditor";
import { useDiagramGraphActions } from "./diagram/useDiagramGraphActions";
import { useDiagramGraphLifecycle } from "./diagram/useDiagramGraphLifecycle";
import { useDiagramMindMapImages } from "./diagram/useDiagramMindMapImages";
import { useDiagramNodeEditing } from "./diagram/useDiagramNodeEditing";
import { useDiagramOutlineAndExport, type OutlinePendingBulk } from "./diagram/useDiagramOutlineAndExport";
import { useDiagramPersistence } from "./diagram/useDiagramPersistence";
import { useDiagramSearch } from "./diagram/useDiagramSearch";

Graph.registerConnector(MIND_MAP_CONNECTOR_NAME, mindMapConnector, true);

type DiagramEditorPaneProps = {
  memo: MemoDetail;
  notebooks: Notebook[];
  repository: EdgeEverRepository;
  readOnly: boolean;
  desktopFocusMode: boolean;
  onBackToList: () => void;
  onDeleted: (memoId: string) => Promise<void>;
  onPermanentDeleted: (memoId: string) => Promise<void>;
  onRestored: (memoId: string) => Promise<void>;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onSaveAsTemplate: (memo: MemoDetail, name: string) => Promise<void>;
  onToggleDesktopFocusMode: () => void;
  onOpenExecutionCenter: () => void;
  aiAssistantOpenToken: number;
  shortcutSettings: ShortcutSettings;
  companionAvailable: boolean;
  beforeCompanionApply?: () => Promise<void>;
  onCompanionNotesChanged?: () => Promise<void>;
  onOpenCompanionNote?: (id: string, notebookId: string) => void;
};

export const DiagramEditorPane = ({
  memo,
  notebooks,
  repository,
  readOnly,
  desktopFocusMode,
  onBackToList,
  onDeleted,
  onPermanentDeleted,
  onRestored,
  onSaved,
  onSaveAsTemplate,
  onToggleDesktopFocusMode,
  onOpenExecutionCenter,
  aiAssistantOpenToken,
  shortcutSettings,
  companionAvailable,
  beforeCompanionApply,
  onCompanionNotesChanged,
  onOpenCompanionNote,
}: DiagramEditorPaneProps) => {
  const { t } = useTranslation();
  const { resolvedTheme } = useAppearanceTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasSurfaceRef = useRef<HTMLDivElement | null>(null);
  const scrollerResumeTimerRef = useRef<number | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const insertNodeRef = useRef<(relation: MindMapInsertRelation, baseNodeId?: string) => void>(() => undefined);
  const openFlowQuickCreateRef = useRef<(node: Node) => void>(() => undefined);
  const memoRef = useRef(memo);
  const acknowledgedMemoRef = useRef<MemoDetail | null>(null);
  const memoIdentityRef = useRef(createEditorInstanceMemoIdentity(memo.id));
  memoIdentityRef.current = reconcileEditorInstanceMemoIdentity(memoIdentityRef.current, memo.id);
  const editorInstanceMemoKey = memoIdentityRef.current.instanceKey;
  const editSessionRef = useRef<MemoEditSession | null>(null);
  const saveRef = useRef<() => void>(() => undefined);
  const savingRef = useRef(false);
  const document = parseDiagramDocument(memoIdentityRef.current.aliases.has(memoRef.current.id) ? memoRef.current.contentMarkdown : memo.contentMarkdown);
  const denseArchitecture = document?.kind === "architecture"
    && document.edges.length >= 16
    && document.edges.length / Math.max(1, document.nodes.filter((node) => node.shape !== "boundary").length) >= 1.1;
  const documentTheme = document?.kind === "architecture"
    ? resolveDiagramTheme(document.theme ?? "brand")
    : document?.kind === "flowchart"
      ? resolveFlowchartTheme(document.theme)
      : resolveDiagramTheme(document?.theme);
  const documentStructure = resolveDiagramStructure(document?.structure);
  const [title, setTitle] = useState(memo.title ?? "");
  const [tagsText, setTagsText] = useState(memo.tags.join(", "));
  const [theme, setTheme] = useState<DiagramTheme>(documentTheme);
  const [structure, setStructure] = useState<DiagramStructure>(documentStructure);
  const titleRef = useRef(title);
  const tagsRef = useRef(tagsText);
  const themeRef = useRef<DiagramTheme>(documentTheme);
  const structureRef = useRef<DiagramStructure>(documentStructure);
  const appearanceRef = useRef<DiagramAppearance>(resolvedTheme);
  const savedSnapshotRef = useRef(document ? diagramEditorSnapshot(memo.title ?? "", document) : "");
  const viewOnlyRef = useRef(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedNodeLabel, setSelectedNodeLabel] = useState("");
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedEdgeLabel, setSelectedEdgeLabel] = useState("");
  const [hasSelection, setHasSelection] = useState(false);
  const [showAllArchitectureLabels, setShowAllArchitectureLabels] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [tagsDirty, setTagsDirty] = useState(false);
  const [dirtyVersion, setDirtyVersion] = useState(0);
  const [graphReloadVersion, setGraphReloadVersion] = useState(0);
  const [memoReconcileVersion, setMemoReconcileVersion] = useState(0);
  const deferredMemoBaselineRef = useRef<{ snapshot: string; tags: string } | null>(null);
  const [outlineMode, setOutlineMode] = useState(false);
  const [outlineDraft, setOutlineDraft] = useState<MindMapOutlineDraft | null>(null);
  const [outlineError, setOutlineError] = useState<MindMapOutlineError | null>(null);
  const [outlinePendingBulk, setOutlinePendingBulk] = useState<OutlinePendingBulk>(null);

  useEffect(() => {
    setOutlineMode(false);
    setOutlineDraft(null);
    setOutlineError(null);
    setOutlinePendingBulk(null);
  }, [editorInstanceMemoKey]);
  const [saving, setSaving] = useState(false);
  const [editSessionReady, setEditSessionReady] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [aiAssistantOpen, setAiAssistantOpenState] = useState(readAiSidebarOpen);
  const setAiSidebarOpen = useCallback((open: boolean) => {
    setAiAssistantOpenState(open);
    writeAiSidebarOpen(open);
  }, []);
  const handledAiAssistantOpenTokenRef = useRef(aiAssistantOpenToken);
  const [memoIdCopyNotice, setMemoIdCopyNotice] = useState<"copied" | "error" | null>(null);
  const memoIdCopyTimerRef = useRef<number | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [mobileNotebookSheetOpen, setMobileNotebookSheetOpen] = useState(false);
  const [headerTitleSlot, setHeaderTitleSlot] = useState<HTMLDivElement | null>(null);
  const [headerStatusCluster, setHeaderStatusCluster] = useState<HTMLDivElement | null>(null);
  const [titleStatusClearancePx, setTitleStatusClearancePx] = useState(0);
  const [notebookUpdatePending, setNotebookUpdatePending] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(100);
  // The resize gesture remains undoable after the editor's automatic local save.
  const resizeUndoGraphRef = useRef<Graph | null>(null);
  const [historyState, setHistoryState] = useState({ undo: false, redo: false });
  const [imagePreview, setImagePreview] = useState<DiagramImage | null>(null);
  const [uploadingNodeImage, setUploadingNodeImage] = useState(false);
  const [nodeImageRevision, setNodeImageRevision] = useState(0);
  const [nodeParentRevision, setNodeParentRevision] = useState(0);
  const [nodeStyleRevision, setNodeStyleRevision] = useState(0);
  const nodeImageInputRef = useRef<HTMLInputElement | null>(null);
  const singleTouchRef = useRef(false);
  const [flowQuickCreate, setFlowQuickCreate] = useState<FlowQuickCreateState | null>(null);
  const [pendingArchitectureItem, setPendingArchitectureItem] = useState<ArchitectureLibraryItem | null>(null);
  const notebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const flowQuickCreateRef = useRef<FlowQuickCreateState | null>(null);
  const flowPointerDragRef = useRef<FlowPointerDragState | null>(null);
  const pendingOutlineRef = useRef(false);
  pendingOutlineRef.current = Boolean(outlineError || outlinePendingBulk);

  const {
    spacePanActive,
    shiftSelectActive,
    spacePanActiveRef,
    nodeEditor,
    setNodeEditor,
    nodeEditorRef,
    beginNodeEdit,
    finishNodeEdit,
  } = useDiagramNodeEditing({
    readOnly,
    pendingArchitectureItem,
    setPendingArchitectureItem,
    graphRef,
    containerRef,
    canvasSurfaceRef,
    themeRef,
    structureRef,
    appearanceRef,
    setSelectedNodeLabel,
  });

  const editorDirty = dirty || tagsDirty || Boolean(outlineError) || Boolean(outlinePendingBulk)
    || Boolean(nodeEditor && nodeEditor.value !== nodeEditor.originalValue);

  useEffect(() => {
    setPendingArchitectureItem(null);
    setImagePreview(null);
  }, [editorInstanceMemoKey]);

  const dismissFlowQuickCreate = useCallback(() => {
    const pending = flowQuickCreateRef.current;
    flowQuickCreateRef.current = null;
    setFlowQuickCreate(null);
    if (!pending) return;
    const graph = graphRef.current;
    const draftEdge = graph?.getCellById(pending.draftEdgeId);
    if (graph && draftEdge?.isEdge()) removeFlowDraftEdge(graph, draftEdge, pending.restoreHistory);
    if (graph && pending.restoreHistory) graph.enableHistory();
  }, []);

  useEffect(() => () => {
    if (memoIdCopyTimerRef.current !== null) window.clearTimeout(memoIdCopyTimerRef.current);
  }, []);

  const {
    save,
    handleCopyMemoId,
    handleSaveAsTemplate,
    handleNotebookChange,
  } = useDiagramPersistence({
    memo,
    document,
    repository,
    readOnly,
    editorInstanceMemoKey,
    memoReconcileVersion,
    dirty,
    tagsDirty,
    dirtyVersion,
    editorDirty,
    saving,
    saveFailed,
    editSessionReady,
    notebookUpdatePending,
    outlineMode,
    outlineError,
    outlinePendingBulk,
    flowQuickCreate,
    nodeEditor,
    graphRef,
    memoRef,
    acknowledgedMemoRef,
    memoIdentityRef,
    editSessionRef,
    saveRef,
    savingRef,
    titleRef,
    tagsRef,
    themeRef,
    structureRef,
    savedSnapshotRef,
    deferredMemoBaselineRef,
    memoIdCopyTimerRef,
    resizeUndoGraphRef,
    flowQuickCreateRef,
    nodeEditorRef,
    pendingOutlineRef,
    onSaved,
    onSaveAsTemplate,
    setTitle,
    setTagsText,
    setDirty,
    setTagsDirty,
    setMobileNotebookSheetOpen,
    setSaveError,
    setSaveFailed,
    setSaving,
    setEditSessionReady,
    setNotebookUpdatePending,
    setSelectedNodeId,
    setSelectedNodeLabel,
    setSelectedEdgeId,
    setSelectedEdgeLabel,
    setHasSelection,
    setFlowQuickCreate,
    setNodeEditor,
    setTheme,
    setStructure,
    setHistoryOpen,
    setShareOpen,
    setMemoIdCopyNotice,
    setOutlineDraft,
    setGraphReloadVersion,
    setMemoReconcileVersion,
    setHistoryState,
    t,
  });

  useEffect(() => {
    if (handledAiAssistantOpenTokenRef.current === aiAssistantOpenToken) return;
    handledAiAssistantOpenTokenRef.current = aiAssistantOpenToken;
    if (readOnly || historyOpen || shareOpen || confirmDiscardOpen || mobileNotebookSheetOpen) return;
    setAiSidebarOpen(true);
    if (editorDirty) saveRef.current();
  }, [aiAssistantOpenToken, confirmDiscardOpen, editorDirty, historyOpen, mobileNotebookSheetOpen, readOnly, setAiSidebarOpen, shareOpen]);

  useEffect(() => {
    appearanceRef.current = resolvedTheme;
    const graph = graphRef.current;
    if (!graph || !document) return;
    viewOnlyRef.current = true;
    try {
      applyGraphPalette(graph, themeRef.current, document.kind, resolvedTheme, structureRef.current);
    } finally {
      viewOnlyRef.current = false;
    }
    const currentEditor = nodeEditorRef.current;
    if (!currentEditor) return;
    const node = graph.getCellById(currentEditor.nodeId);
    if (!node?.isNode()) return;
    const visualState = nodeEditorState(graph, node, themeRef.current, resolvedTheme, canvasSurfaceRef.current);
    const nextEditor = {
      ...currentEditor,
      color: visualState.color,
      background: visualState.background,
      borderColor: visualState.borderColor,
    };
    nodeEditorRef.current = nextEditor;
    setNodeEditor(nextEditor);
  }, [resolvedTheme, document?.kind]);

  useDiagramGraphLifecycle({
    document,
    documentTheme,
    documentStructure,
    editorInstanceMemoKey,
    graphReloadVersion,
    readOnly,
    containerRef,
    canvasSurfaceRef,
    scrollerResumeTimerRef,
    graphRef,
    insertNodeRef,
    openFlowQuickCreateRef,
    titleRef,
    themeRef,
    structureRef,
    appearanceRef,
    savedSnapshotRef,
    viewOnlyRef,
    spacePanActiveRef,
    resizeUndoGraphRef,
    singleTouchRef,
    flowQuickCreateRef,
    flowPointerDragRef,
    nodeEditorRef,
    beginNodeEdit,
    dismissFlowQuickCreate,
    setZoomPercent,
    setHistoryState,
    setDirty,
    setDirtyVersion,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedNodeLabel,
    setSelectedEdgeId,
    setSelectedEdgeLabel,
    setHasSelection,
    setNodeParentRevision,
    setImagePreview,
    setFlowQuickCreate,
    t,
  });

  useEffect(() => {
    if (!editorDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editorDirty]);

  useEffect(() => {
    if (readOnly) return;
    const handleSaveShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", handleSaveShortcut);
    return () => window.removeEventListener("keydown", handleSaveShortcut);
  }, [readOnly]);

  const {
    addNode,
    addSummary,
    changeSummary,
    handleArchitectureDragOver,
    handleArchitectureDrop,
    handlePendingArchitecturePlacement,
    updateSelectedLabel,
    updateSelectedResourceIcon,
    updateSelectedNodesColor,
    alignSelectedNodes,
    distributeSelectedNodes,
    groupSelectedNodes,
    ungroupSelectedNodes,
    assignSelectedParentBoundary,
    updateSelectedEdgeLabel,
    updateSelectedEdgeStyle,
    createConnectedFlowNode,
    removeSelected,
    runHistoryAction,
    applyAutoLayout,
    applyTheme,
    applyStructure,
  } = useDiagramGraphActions({
    document,
    readOnly,
    theme,
    structure,
    selectedNodeId,
    selectedNodeIds,
    selectedEdgeId,
    pendingArchitectureItem,
    flowQuickCreate,
    outlineMode,
    graphRef,
    containerRef,
    canvasSurfaceRef,
    scrollerResumeTimerRef,
    insertNodeRef,
    titleRef,
    themeRef,
    structureRef,
    appearanceRef,
    savedSnapshotRef,
    flowQuickCreateRef,
    beginNodeEdit,
    dismissFlowQuickCreate,
    setTheme,
    setStructure,
    setPendingArchitectureItem,
    setFlowQuickCreate,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedNodeLabel,
    setSelectedEdgeId,
    setSelectedEdgeLabel,
    setHasSelection,
    setDirty,
    setHistoryState,
    setNodeParentRevision,
    setNodeStyleRevision,
    setOutlineDraft,
    setOutlineError,
    setOutlinePendingBulk,
    t,
  });

  const {
    attachImageToMindMapNode,
    resizeMindMapNodeImage,
    removeImageFromSelectedMindMapNode,
  } = useDiagramMindMapImages({
    documentKind: document?.kind,
    readOnly,
    repository,
    selectedNodeId,
    uploadingNodeImage,
    imagePreview,
    graphRef,
    memoRef,
    titleRef,
    themeRef,
    structureRef,
    appearanceRef,
    savedSnapshotRef,
    scrollerResumeTimerRef,
    resizeUndoGraphRef,
    nodeEditorRef,
    setSaveError,
    setUploadingNodeImage,
    setNodeImageRevision,
    setSelectedNodeLabel,
    setHistoryState,
    setDirty,
    setDirtyVersion,
    t,
  });

  const {
    exportDiagram,
    openMindMapOutline,
    commitMindMapOutline,
    updateMindMapOutline,
    restoreMindMapOutline,
    closeMindMapOutline,
  } = useDiagramOutlineAndExport({
    document,
    title,
    readOnly,
    repository,
    outlineDraft,
    outlineError,
    outlinePendingBulk,
    graphRef,
    containerRef,
    titleRef,
    themeRef,
    structureRef,
    appearanceRef,
    savedSnapshotRef,
    setSaveError,
    setOutlineMode,
    setOutlineDraft,
    setOutlineError,
    setOutlinePendingBulk,
    setSelectedNodeId,
    setSelectedNodeLabel,
    setSelectedEdgeId,
    setSelectedEdgeLabel,
    setHasSelection,
    setHistoryState,
    setDirty,
    setDirtyVersion,
    t,
  });

  const {
    searchOpen,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    searchIndex,
    searchFocusRequestToken,
    searchInputRef,
    searchMatchesLength,
    moveSearchMatch,
    openSearch,
  } = useDiagramSearch({
    graphRef,
    dirtyVersion,
    editorInstanceMemoKey,
    setSelectedNodeId,
    setSelectedNodeLabel,
  });

  useLayoutEffect(() => {
    const titleSlot = headerTitleSlot;
    const status = headerStatusCluster;
    if (!titleSlot || !status) return;
    let frame = 0;
    const measure = () => {
      const titleRect = titleSlot.getBoundingClientRect();
      const statusRect = status.getBoundingClientRect();
      if (titleRect.width < 1 || statusRect.width < 1) return;
      const paddingRight = Number.parseFloat(getComputedStyle(titleSlot).paddingRight) || 0;
      const inputRight = titleRect.right - paddingRight;
      setTitleStatusClearancePx((current) => nextTitleStatusClearance(current, inputRight, statusRect.left));
    };
    measure();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(titleSlot);
    observer.observe(status);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [editorDirty, headerStatusCluster, headerTitleSlot, saveError, saving]);

  if (!document) return null;
  const kindLabel = document.kind === "mind-map" ? t("diagram.mindMap") : document.kind === "architecture" ? t("diagram.architecture") : t("diagram.flowchart");
  const canvasDocument = graphRef.current
    ? graphToDocument(graphRef.current, document.kind, themeRef.current, structureRef.current) : document;
  const assistantMarkdown = graphRef.current ? serializeDiagramDocument(canvasDocument) : memo.contentMarkdown;
  const currentMarkdown = historyOpen && dirty
    ? serializeDiagramDocument(canvasDocument)
    : memo.contentMarkdown;
  const saveStatus = saveError ? "error" : saving || notebookUpdatePending ? "saving" : editorDirty ? "unsaved" : "saved";
  const saveLabel = saveStatus === "error"
    ? t("editor.saveState.error")
    : saveStatus === "saving"
      ? t("editor.saveState.saving")
      : saveStatus === "unsaved"
        ? t("editor.saveState.unsaved")
        : t("editor.saveState.saved");
  const saveStatusClassName = saveStatus === "error"
    ? "bg-rose-50 text-rose-700"
    : saveStatus === "saved"
      ? "bg-slate-100 text-slate-500"
      : "bg-slate-100 text-slate-700";
  const selectedMindMapNode = selectedNodeId ? graphRef.current?.getCellById(selectedNodeId) : null;
  const selectedMindMapImage = selectedMindMapNode?.isNode() ? selectedMindMapNode.getData<NodeData>() : null;
  const selectedImageResourceId = selectedMindMapImage?.imageResourceId;
  const resizeGraph = graphRef.current;
  const resizeSurface = canvasSurfaceRef.current;
  const mindMapEnterAddsSibling = selectedMindMapNode?.isNode() && Boolean(selectedMindMapNode.getData<NodeData>()?.parentId);

  return (
    <TooltipProvider>
      <div className="relative flex h-full min-h-0 min-w-0 bg-card">
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <DiagramEditorHeader
        memo={memo}
        repository={repository}
        selectedNotebookId={memoRef.current.notebookId}
        notebookOptions={notebookOptions}
        title={title}
        tagsText={tagsText}
        kindLabel={kindLabel}
        readOnly={readOnly}
        editorDirty={editorDirty}
        desktopFocusMode={desktopFocusMode}
        titleStatusClearancePx={titleStatusClearancePx}
        mobileNotebookSheetOpen={mobileNotebookSheetOpen}
        notebookUpdatePending={notebookUpdatePending}
        saving={saving}
        saveStatus={saveStatus}
        saveLabel={saveLabel}
        saveStatusClassName={saveStatusClassName}
        saveError={saveError}
        saveFailed={saveFailed}
        editSessionReady={editSessionReady}
        searchOpen={searchOpen}
        searchInputRef={searchInputRef}
        searchFocusRequestToken={searchFocusRequestToken}
        searchQuery={searchQuery}
        searchMatchesLength={searchMatchesLength}
        searchIndex={searchIndex}
        setHeaderTitleSlot={setHeaderTitleSlot}
        setHeaderStatusCluster={setHeaderStatusCluster}
        onTitleChange={(nextTitle) => {
          titleRef.current = nextTitle;
          setTitle(nextTitle);
          setDirtyVersion((current) => current + 1);
          const graph = graphRef.current;
          if (graph) {
            setDirty(savedSnapshotRef.current !== diagramEditorSnapshot(
              nextTitle,
              graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
            ));
          }
        }}
        onTagsChange={(nextTagsText) => {
          tagsRef.current = nextTagsText;
          setTagsText(nextTagsText);
          setTagsDirty(true);
          setDirtyVersion((current) => current + 1);
        }}
        onMobileNotebookSheetOpenChange={setMobileNotebookSheetOpen}
        onNotebookChange={handleNotebookChange}
        onBackClick={() => editorDirty ? setConfirmDiscardOpen(true) : onBackToList()}
        onToggleDesktopFocusMode={onToggleDesktopFocusMode}
        onRetrySave={() => void save()}
        onOpenExecutionCenter={onOpenExecutionCenter}
        onOpenSearch={openSearch}
        onCopyMemoId={() => void handleCopyMemoId()}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenShare={() => setShareOpen(true)}
        onExportDiagram={(format) => void exportDiagram(format)}
        onSaveAsTemplate={handleSaveAsTemplate}
        onRestored={onRestored}
        onPermanentDeleted={onPermanentDeleted}
        onDeleted={onDeleted}
        onSearchQueryChange={setSearchQuery}
        onMoveSearchMatch={moveSearchMatch}
        onCloseSearch={() => setSearchOpen(false)}
        t={t}
      />

      <div className="flex min-h-0 flex-1 flex-col">
        <DiagramToolbar
          appearance={resolvedTheme}
          architectureLabels={denseArchitecture ? { showAll: showAllArchitectureLabels, onToggle: () => setShowAllArchitectureLabels((current) => !current) } : undefined}
          canRedo={historyState.redo}
          canUndo={historyState.undo}
          hasSelection={hasSelection}
          leading={!readOnly ? (
            document.kind === "mind-map" ? (
              <DiagramInsertMenu
                items={[
                  { icon: GitBranch, label: t("diagram.addTopic"), onSelect: () => addNode("topic", { relation: "child" }) },
                  { icon: ListTree, label: t("diagram.addSiblingTopic"), onSelect: () => addNode("topic", { relation: "sibling" }) },
                ]}
              />
            ) : document.kind === "architecture" ? (
              <ArchitectureComponentLibrary
                onPick={setPendingArchitectureItem}
                t={t}
              />
            ) : (
              <DiagramInsertMenu
                items={[
                  { icon: Box, label: t("diagram.addStep"), onSelect: () => addNode("process") },
                  { icon: Diamond, label: t("diagram.addDecision"), onSelect: () => addNode("decision") },
                  { icon: Circle, label: t("diagram.addTerminator"), onSelect: () => addNode("terminator") },
                ]}
              />
            )
          ) : undefined}
          onAutoLayout={applyAutoLayout}
          outlineView={document.kind === "mind-map" ? (() => {
            const outlineDocument = graphRef.current
              ? graphToDocument(graphRef.current, "mind-map", themeRef.current, structureRef.current)
              : document;
            const hasImageOnlyNode = outlineDocument.nodes.some((node) => node.imageResourceId && !node.label.trim());
            return {
              active: outlineMode,
              available: outlineMode || (!hasImageOnlyNode && Boolean(formatMindMapOutline(outlineDocument))),
              onToggle: outlineMode ? closeMindMapOutline : openMindMapOutline,
            };
          })() : undefined}
          onDeleteSelection={removeSelected}
          onExport={exportDiagram}
          onRedo={() => runHistoryAction("redo")}
          onThemeChange={applyTheme}
          showTheme={document.kind !== "architecture"}
          themeCatalog={document.kind === "flowchart" ? "flowchart" : "mind-map"}
          onStructureChange={document.kind === "mind-map" ? applyStructure : undefined}
          structure={structure}
          onUndo={() => runHistoryAction("undo")}
          zoomPercent={zoomPercent}
          onRead={document.kind === "flowchart" ? () => { if (graphRef.current) readDiagramContent(graphRef.current, document); } : undefined}
          onZoomTo={(percent) => {
            const graph = graphRef.current;
            if (!graph) return;
            zoomDiagram(graph, percent / 100, true);
            ensureDiagramPaperContainsNodes(graph);
          }}
          onZoomIn={() => {
            const graph = graphRef.current;
            if (!graph) return;
            zoomDiagram(graph, 0.1);
            ensureDiagramPaperContainsNodes(graph);
          }}
          onZoomOut={() => {
            const graph = graphRef.current;
            if (!graph) return;
            zoomDiagram(graph, -0.1);
            ensureDiagramPaperContainsNodes(graph);
          }}
          readOnly={readOnly}
          selectionEditor={(
            <DiagramToolbarSelectionEditor
              documentKind={document.kind}
              readOnly={readOnly}
              selectedNodeId={selectedNodeId}
              selectedNodeIds={selectedNodeIds}
              canvasDocument={canvasDocument}
              onAddSummary={addSummary}
              onChangeSummary={changeSummary}
              selectedNodeLabel={selectedNodeLabel}
              selectedEdgeId={selectedEdgeId}
              selectedEdgeLabel={selectedEdgeLabel}
              nodeImageRevision={nodeImageRevision}
              nodeParentRevision={nodeParentRevision}
              nodeStyleRevision={nodeStyleRevision}
              uploadingNodeImage={uploadingNodeImage}
              graphRef={graphRef}
              nodeImageInputRef={nodeImageInputRef}
              onAttachImage={(nodeId, file) => void attachImageToMindMapNode(nodeId, file)}
              onPreviewImage={setImagePreview}
              onRemoveImage={removeImageFromSelectedMindMapNode}
              onUpdateResourceIcon={updateSelectedResourceIcon}
              onUpdateNodesColor={updateSelectedNodesColor}
              onAlignNodes={alignSelectedNodes}
              onDistributeNodes={distributeSelectedNodes}
              onGroupNodes={groupSelectedNodes}
              onUngroupNodes={ungroupSelectedNodes}
              onAssignParentBoundary={assignSelectedParentBoundary}
              onUpdateLabel={updateSelectedLabel}
              onUpdateEdgeLabel={updateSelectedEdgeLabel}
              onUpdateEdgeStyle={updateSelectedEdgeStyle}
              t={t}
            />
          )}
          theme={theme}
        />
        <div
          ref={canvasSurfaceRef}
          className={cn("relative min-h-0 flex-1", pendingArchitectureItem && "cursor-crosshair")}
          onDragOver={handleArchitectureDragOver}
          onDrop={handleArchitectureDrop}
          onPointerDownCapture={handlePendingArchitecturePlacement}
        >
          <div
            ref={containerRef}
            className={cn("edgeever-diagram-canvas absolute inset-0 touch-none outline-none", pendingArchitectureItem && "cursor-crosshair")}
            inert={Boolean(imagePreview)}
            onTouchStartCapture={(event) => { singleTouchRef.current = event.touches.length === 1; }}
            data-architecture-placement={pendingArchitectureItem ? "active" : undefined}
            data-diagram-appearance={resolvedTheme}
            data-diagram-kind={document.kind}
            data-label-mode={denseArchitecture && !showAllArchitectureLabels ? "focus" : "all"}
            data-diagram-theme={theme}
            data-node-editing={nodeEditor ? "true" : undefined}
            data-shift-select={shiftSelectActive ? "active" : undefined}
            data-space-pan={spacePanActive ? "active" : undefined}
            tabIndex={0}
            aria-label={t("diagram.canvas", { type: kindLabel })}
          />
          {!readOnly && document.kind === "mind-map" && !outlineMode && !imagePreview && !nodeEditor
            && resizeGraph && resizeSurface && selectedNodeId && selectedMindMapImage && selectedImageResourceId
            && mindMapImageNaturalSize(selectedMindMapImage) ? (
              <MindMapImageResizeHandle
                key={`${selectedNodeId}:${selectedImageResourceId}`}
                graph={resizeGraph}
                surface={resizeSurface}
                nodeId={selectedNodeId}
                image={selectedMindMapImage}
                label={t("diagram.resizeNodeImage")}
                clientToLocal={diagramClientToLocalPoint}
                onCommit={(size) => resizeMindMapNodeImage(selectedNodeId, selectedImageResourceId, size)}
              />
            ) : null}
          <DiagramCanvasOverlays
            readOnly={readOnly}
            documentKind={document.kind}
            shiftSelectActive={shiftSelectActive}
            denseArchitecture={denseArchitecture}
            showAllArchitectureLabels={showAllArchitectureLabels}
            mindMapEnterAddsSibling={Boolean(mindMapEnterAddsSibling)}
            pendingArchitectureItem={pendingArchitectureItem}
            flowQuickCreate={flowQuickCreate}
            nodeEditor={nodeEditor}
            containerRef={containerRef}
            insertNodeRef={insertNodeRef}
            openFlowQuickCreateRef={openFlowQuickCreateRef}
            onCreateConnectedFlowNode={createConnectedFlowNode}
            onDismissFlowQuickCreate={dismissFlowQuickCreate}
            onChangeNodeEditorValue={(nextValue) => {
              if (!nodeEditor) return;
              const nextEditor = { ...nodeEditor, value: nextValue };
              nodeEditorRef.current = nextEditor;
              setNodeEditor(nextEditor);
            }}
            onFinishNodeEdit={finishNodeEdit}
            t={t}
          />
          {outlineMode && outlineDraft ? (
            <MindMapOutlineEditor
              hasSummaries={outlineDraft.hasSummaries}
              value={outlineDraft.text}
              error={outlineError}
              readOnly={readOnly}
              onChange={updateMindMapOutline}
              onUndo={() => runHistoryAction("undo")}
              onRedo={() => runHistoryAction("redo")}
              pendingRemovalCount={outlinePendingBulk?.removedCount ?? 0}
              onApplyRemoval={() => { if (outlinePendingBulk) commitMindMapOutline({ ...outlinePendingBulk, ok: true }); }}
              onRestore={restoreMindMapOutline}
            />
          ) : null}
        </div>
      </div>
        <DiagramEditorDialogs
          memo={memo}
          repository={repository}
          currentMarkdown={currentMarkdown}
          imagePreview={imagePreview}
          confirmDiscardOpen={confirmDiscardOpen}
          historyOpen={historyOpen}
          shareOpen={shareOpen}
          memoIdCopyNotice={memoIdCopyNotice}
          onCloseImagePreview={() => setImagePreview(null)}
          onCancelDiscard={() => setConfirmDiscardOpen(false)}
          onConfirmDiscard={onBackToList}
          onCloseHistory={() => setHistoryOpen(false)}
          onHistoryRestored={async (restoredMemo) => {
            setHistoryOpen(false);
            await onSaved(restoredMemo);
          }}
          onShareOpenChange={setShareOpen}
          t={t}
        />
        {!readOnly && !aiAssistantOpen ? (
          <IconTooltip
            side="left"
            label={`${t("aiAssistant.open")} (${formatShortcutBinding(shortcutSettings.openAiAssistant)})`}
          >
            <Button
              type="button"
              variant="outline"
              size="icon"
              data-ai-assistant-launcher=""
              className={`${AI_ASSISTANT_LAUNCHER_POSITION} absolute z-30 size-11 rounded-full border-slate-200 bg-card text-slate-950 shadow-[0_8px_24px_rgba(15,23,42,0.14)] hover:bg-card hover:text-slate-950`}
              aria-label={t("aiAssistant.open")}
              onClick={() => {
                setAiSidebarOpen(true);
                if (editorDirty) saveRef.current();
              }}
            >
              <Sparkles className="size-5" strokeWidth={1.75} />
            </Button>
          </IconTooltip>
        ) : null}
      </div>
      <AiSidebarErrorBoundary open={aiAssistantOpen} onOpenChange={setAiSidebarOpen}>
        <AiSidebar
          open={aiAssistantOpen}
          onOpenChange={setAiSidebarOpen}
          companionAvailable={companionAvailable}
          contentMarkdown={assistantMarkdown}
          memoId={memo.id}
          notebookId={memo.notebookId}
          notebookTitle={notebookOptions.find((notebook) => notebook.id === memo.notebookId)?.name}
          noteTitle={title}
          beforeCompanionApply={async () => {
            if (editorDirty && !(await save())) throw new Error("save failed");
            await beforeCompanionApply?.();
          }}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenCompanionNote}
        />
      </AiSidebarErrorBoundary>
      </div>
    </TooltipProvider>
  );
};

export default DiagramEditorPane;
