import { useCallback, useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Graph } from "@antv/x6";
import {
  diagramFallbackMarkdown,
  markdownToDoc,
  parseDiagramDocument,
  resolveDiagramStructure,
  resolveDiagramTheme,
  resolveFlowchartTheme,
  serializeDiagramDocument,
  type DiagramDocument,
  type DiagramStructure,
  type DiagramTheme,
  type MemoDetail,
  type MemoEditSession,
} from "@edgeever/shared";
import {
  remapEditorInstanceMemoIdentity,
  type EditorInstanceMemoIdentity,
} from "@/components/editor/editor-instance-identity";
import { api } from "@/lib/api";
import { EDITOR_LOCAL_SAVE_DELAY_MS } from "@/lib/app-helpers";
import { copyTextToClipboard } from "@/lib/clipboard";
import { diagramEditorSnapshot } from "@/lib/diagram-editor-snapshot";
import { isLocalMemoId } from "@/lib/local-mirror";
import { shouldAcceptRemoteMemoDetail } from "@/lib/memo-detail-freshness";
import {
  formatMindMapOutline,
  type MindMapOutlineDraft,
  type MindMapOutlineError,
  type projectMindMapOutline,
} from "@/lib/mind-map-outline";
import { isBrowserOffline } from "@/lib/network-status";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  advanceStructuredMemoSyncBase,
  classifyStructuredMemoSnapshot,
  matchesStructuredMemoReceipt,
  retainNewerStructuredMemoSyncBase,
} from "@/lib/structured-memo-sync";
import { MEMO_ID_REMAPPED_EVENT, MEMO_SYNC_ACKNOWLEDGED_EVENT } from "@/lib/sync-events";
import { parseTagsText } from "@/lib/utils";
import { graphToDocument } from "./diagram-graph-cells";
import type { FlowQuickCreateState, NodeEditorState } from "./diagram-types";
import { createLocalEditSession } from "./diagram-viewport";

type OutlinePendingBulk = (Extract<ReturnType<typeof projectMindMapOutline>, { ok: true }> & { removedCount: number }) | null;

type UseDiagramPersistenceOptions = {
  memo: MemoDetail;
  document: DiagramDocument | null;
  repository: EdgeEverRepository;
  readOnly: boolean;
  editorInstanceMemoKey: string | null;
  memoReconcileVersion: number;
  dirty: boolean;
  tagsDirty: boolean;
  dirtyVersion: number;
  editorDirty: boolean;
  saving: boolean;
  saveFailed: boolean;
  editSessionReady: boolean;
  notebookUpdatePending: boolean;
  outlineMode: boolean;
  outlineError: MindMapOutlineError | null;
  outlinePendingBulk: OutlinePendingBulk;
  flowQuickCreate: FlowQuickCreateState | null;
  nodeEditor: NodeEditorState | null;
  graphRef: MutableRefObject<Graph | null>;
  memoRef: MutableRefObject<MemoDetail>;
  acknowledgedMemoRef: MutableRefObject<MemoDetail | null>;
  memoIdentityRef: MutableRefObject<EditorInstanceMemoIdentity>;
  editSessionRef: MutableRefObject<MemoEditSession | null>;
  saveRef: MutableRefObject<() => void>;
  savingRef: MutableRefObject<boolean>;
  titleRef: MutableRefObject<string>;
  tagsRef: MutableRefObject<string>;
  themeRef: MutableRefObject<DiagramTheme>;
  structureRef: MutableRefObject<DiagramStructure>;
  savedSnapshotRef: MutableRefObject<string>;
  deferredMemoBaselineRef: MutableRefObject<{ snapshot: string; tags: string } | null>;
  memoIdCopyTimerRef: MutableRefObject<number | null>;
  resizeUndoGraphRef: MutableRefObject<Graph | null>;
  flowQuickCreateRef: MutableRefObject<FlowQuickCreateState | null>;
  nodeEditorRef: MutableRefObject<NodeEditorState | null>;
  pendingOutlineRef: MutableRefObject<boolean>;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onSaveAsTemplate: (memo: MemoDetail, name: string) => Promise<void>;
  setTitle: Dispatch<SetStateAction<string>>;
  setTagsText: Dispatch<SetStateAction<string>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setTagsDirty: Dispatch<SetStateAction<boolean>>;
  setMobileNotebookSheetOpen: Dispatch<SetStateAction<boolean>>;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setSaveFailed: Dispatch<SetStateAction<boolean>>;
  setSaving: Dispatch<SetStateAction<boolean>>;
  setEditSessionReady: Dispatch<SetStateAction<boolean>>;
  setNotebookUpdatePending: Dispatch<SetStateAction<boolean>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeLabel: Dispatch<SetStateAction<string>>;
  setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
  setSelectedEdgeLabel: Dispatch<SetStateAction<string>>;
  setHasSelection: Dispatch<SetStateAction<boolean>>;
  setFlowQuickCreate: Dispatch<SetStateAction<FlowQuickCreateState | null>>;
  setNodeEditor: Dispatch<SetStateAction<NodeEditorState | null>>;
  setTheme: Dispatch<SetStateAction<DiagramTheme>>;
  setStructure: Dispatch<SetStateAction<DiagramStructure>>;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
  setShareOpen: Dispatch<SetStateAction<boolean>>;
  setMemoIdCopyNotice: Dispatch<SetStateAction<"copied" | "error" | null>>;
  setOutlineDraft: Dispatch<SetStateAction<MindMapOutlineDraft | null>>;
  setGraphReloadVersion: Dispatch<SetStateAction<number>>;
  setMemoReconcileVersion: Dispatch<SetStateAction<number>>;
  setHistoryState: Dispatch<SetStateAction<{ undo: boolean; redo: boolean }>>;
  t: (key: string) => string;
};

export const useDiagramPersistence = ({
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
}: UseDiagramPersistenceOptions) => {
  useEffect(() => {
    const remapped = (event: Event) => {
      const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      const previousIdentity = memoIdentityRef.current;
      const nextIdentity = remapEditorInstanceMemoIdentity(previousIdentity, mappings);
      if (nextIdentity === previousIdentity) return;
      memoIdentityRef.current = nextIdentity;
      if (previousIdentity.aliases.has(memoRef.current.id)) {
        memoRef.current = { ...memoRef.current, id: nextIdentity.memoId! };
      }
      const session = editSessionRef.current;
      if (session && previousIdentity.aliases.has(session.memoId)) {
        editSessionRef.current = { ...session, id: `local-edit:${nextIdentity.memoId}`, memoId: nextIdentity.memoId! };
      }
    };
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, remapped);
    return () => window.removeEventListener(MEMO_ID_REMAPPED_EVENT, remapped);
  }, [editSessionRef, memoIdentityRef, memoRef]);

  const advanceSyncBase = useCallback((syncedMemo: MemoDetail) => {
    const currentMemo = memoRef.current;
    const advanced = advanceStructuredMemoSyncBase(currentMemo, syncedMemo, (base, receipt) => receipt.revision >= base.revision);
    if (advanced === currentMemo) return false;
    memoRef.current = advanced;
    if (editSessionRef.current?.memoId === syncedMemo.id) {
      editSessionRef.current = {
        ...editSessionRef.current,
        baseRevision: syncedMemo.revision,
        baseContentHash: syncedMemo.contentHash,
      };
    }
    return true;
  }, [editSessionRef, memoRef]);

  useEffect(() => {
    const acknowledged = (event: Event) => {
      const receipt = (event as CustomEvent<MemoDetail>).detail;
      if (advanceSyncBase(receipt)) acknowledgedMemoRef.current = receipt;
    };
    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, acknowledged);
    return () => window.removeEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, acknowledged);
  }, [acknowledgedMemoRef, advanceSyncBase]);

  useEffect(() => {
    const incomingDocument = parseDiagramDocument(memo.contentMarkdown);
    const incomingSnapshot = incomingDocument ? diagramEditorSnapshot(memo.title ?? "", incomingDocument) : "";
    const currentMemo = memoRef.current;
    const graph = graphRef.current;
    const sameMemo = memoIdentityRef.current.aliases.has(currentMemo.id) && Boolean(graph);
    if (!sameMemo) deferredMemoBaselineRef.current = null;
    const canvasSnapshot = graph && document ? diagramEditorSnapshot(
      titleRef.current,
      graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
    ) : "";
    if (sameMemo && !readOnly) {
      if (!shouldAcceptRemoteMemoDetail(currentMemo, memo)) return;
      const savedTags = currentMemo.tags.join("\u0000");
      const hasDraft = canvasSnapshot !== savedSnapshotRef.current
        || parseTagsText(tagsRef.current).join("\u0000") !== savedTags
        || nodeEditorRef.current !== null || flowQuickCreateRef.current !== null
        || pendingOutlineRef.current || savingRef.current;
      const incomingTags = memo.tags.join("\u0000");
      const matchesSaved = incomingSnapshot === savedSnapshotRef.current && incomingTags === savedTags;
      const matchesAcknowledged = matchesStructuredMemoReceipt(memo, acknowledgedMemoRef.current, (receipt) => {
        const receiptDocument = parseDiagramDocument(receipt.contentMarkdown);
        return receiptDocument !== null && incomingSnapshot === diagramEditorSnapshot(receipt.title ?? "", receiptDocument)
          && incomingTags === receipt.tags.join("\u0000");
      });
      const update = classifyStructuredMemoSnapshot(matchesSaved || matchesAcknowledged, Boolean(hasDraft));
      if (update === "defer") {
        deferredMemoBaselineRef.current ??= { snapshot: savedSnapshotRef.current, tags: savedTags };
        return;
      }
      if (update === "rebase" && (hasDraft || (matchesAcknowledged && !matchesSaved))) {
        advanceSyncBase(memo);
        return;
      }
    }
    deferredMemoBaselineRef.current = null;
    memoRef.current = memo.id === memoIdentityRef.current.memoId ? memo : { ...memo, id: memoIdentityRef.current.memoId! };
    setTitle(memo.title ?? "");
    titleRef.current = memo.title ?? "";
    setTagsText(memo.tags.join(", "));
    tagsRef.current = memo.tags.join(", ");
    savedSnapshotRef.current = incomingSnapshot;
    setDirty(false);
    setTagsDirty(false);
    setMobileNotebookSheetOpen(false);
    setSaveError(null);
    setSaveFailed(false);

    if (!sameMemo || incomingSnapshot !== canvasSnapshot) {
      setSelectedNodeId(null);
      setSelectedNodeLabel("");
      setSelectedEdgeId(null);
      setSelectedEdgeLabel("");
      setHasSelection(false);
      flowQuickCreateRef.current = null;
      setFlowQuickCreate(null);
      nodeEditorRef.current = null;
      setNodeEditor(null);
      const nextTheme = incomingDocument?.kind === "architecture"
        ? resolveDiagramTheme(incomingDocument.theme ?? "brand")
        : incomingDocument?.kind === "flowchart"
          ? resolveFlowchartTheme(incomingDocument.theme)
          : resolveDiagramTheme(incomingDocument?.theme);
      const nextStructure = resolveDiagramStructure(incomingDocument?.structure);
      setTheme(nextTheme);
      themeRef.current = nextTheme;
      setStructure(nextStructure);
      structureRef.current = nextStructure;
      setHistoryOpen(false);
      setShareOpen(false);
      setMemoIdCopyNotice(null);
      if (sameMemo && outlineMode && incomingDocument?.kind === "mind-map") {
        setOutlineDraft(formatMindMapOutline(incomingDocument));
      }
      if (sameMemo) setGraphReloadVersion((current) => current + 1);
    }
  }, [advanceSyncBase, memo, memoReconcileVersion, readOnly]);

  useEffect(() => {
    const deferred = deferredMemoBaselineRef.current;
    const graph = graphRef.current;
    if (!deferred || !graph || !document || savingRef.current || pendingOutlineRef.current
      || nodeEditorRef.current || flowQuickCreateRef.current) return;
    // A canceled input or undo may release a deferred remote update. A newly
    // saved local draft must still keep its old base for conflict handling.
    if (savedSnapshotRef.current !== deferred.snapshot || memoRef.current.tags.join("\u0000") !== deferred.tags
      || parseTagsText(tagsRef.current).join("\u0000") !== deferred.tags) return;
    const currentSnapshot = diagramEditorSnapshot(
      titleRef.current,
      graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
    );
    if (currentSnapshot !== deferred.snapshot) return;
    deferredMemoBaselineRef.current = null;
    setMemoReconcileVersion((current) => current + 1);
  }, [dirty, dirtyVersion, editorInstanceMemoKey, flowQuickCreate, nodeEditor, outlineError, outlinePendingBulk, saving, tagsDirty]);

  useEffect(() => {
    const currentMemo = memoRef.current;
    if (editSessionRef.current?.memoId !== currentMemo.id) {
      editSessionRef.current = null;
      setEditSessionReady(false);
    }
    if (readOnly || isLocalMemoId(currentMemo.id) || isBrowserOffline() || window.edgeeverDesktop?.isAvailable) {
      editSessionRef.current = createLocalEditSession(currentMemo);
      setEditSessionReady(true);
      return;
    }
    let cancelled = false;
    void api.createMemoEditSession(currentMemo.id).then(({ editSession }) => {
      if (!cancelled) {
        editSessionRef.current = editSession;
        setEditSessionReady(true);
      }
    }).catch(() => {
      if (!cancelled) setSaveError(t("diagram.editSessionError"));
    });
    return () => { cancelled = true; };
  }, [editSessionRef, memo.id, memo.contentHash, memo.revision, memoRef, readOnly, setEditSessionReady, setSaveError, t]);

  const save = async () => {
    const graph = graphRef.current;
    const currentMemo = memoRef.current;
    const editSession = editSessionRef.current;
    if (!graph || !document || !editSession || readOnly || savingRef.current || outlineError || outlinePendingBulk) return false;
    if (
      savedSnapshotRef.current === diagramEditorSnapshot(titleRef.current, graphToDocument(graph, document.kind, themeRef.current, structureRef.current))
      && !tagsDirty
    ) {
      setDirty(false);
      return true;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaveFailed(false);
    try {
      const nextDocument = graphToDocument(graph, document.kind, themeRef.current, structureRef.current);
      const markdown = serializeDiagramDocument(nextDocument);
      const nextTitle = titleRef.current;
      const nextTags = parseTagsText(tagsRef.current);
      const nextSnapshot = diagramEditorSnapshot(nextTitle, nextDocument);
      const result = await repository.updateMemo(currentMemo, {
        expectedRevision: currentMemo.revision,
        expectedContentHash: currentMemo.contentHash,
        editSessionId: editSession.id,
        title: nextTitle,
        contentJson: markdownToDoc(diagramFallbackMarkdown(nextDocument)),
        contentMarkdown: markdown,
        tags: nextTags,
      });
      if (!memoIdentityRef.current.aliases.has(currentMemo.id) || graphRef.current !== graph) {
        await onSaved(result.memo);
        return true;
      }
      const savedMemo = result.memo.id === memoRef.current.id ? result.memo : { ...result.memo, id: memoRef.current.id };
      memoRef.current = retainNewerStructuredMemoSyncBase(savedMemo, memoRef.current);
      savedSnapshotRef.current = nextSnapshot;
      const currentSnapshot = diagramEditorSnapshot(
        titleRef.current,
        graphToDocument(graph, document.kind, themeRef.current, structureRef.current),
      );
      const hasNewChanges = currentSnapshot !== nextSnapshot
        || Boolean(nodeEditorRef.current && nodeEditorRef.current.value !== nodeEditorRef.current.originalValue)
        || pendingOutlineRef.current;
      const hasNewTagChanges = parseTagsText(tagsRef.current).join("\u0000") !== result.memo.tags.join("\u0000");
      setDirty(hasNewChanges);
      setTagsDirty(hasNewTagChanges);
      if (!hasNewTagChanges) {
        const savedTagsText = result.memo.tags.join(", ");
        tagsRef.current = savedTagsText;
        setTagsText(savedTagsText);
      }
      if (!hasNewChanges && !hasNewTagChanges && nodeEditorRef.current === null) {
        if (resizeUndoGraphRef.current !== graph) graph.cleanHistory();
        setHistoryState({ undo: graph.canUndo(), redo: graph.canRedo() });
        await onSaved(memoRef.current);
      }
      return true;
    } catch (error) {
      if (memoIdentityRef.current.aliases.has(currentMemo.id) && graphRef.current === graph) {
        setSaveFailed(true);
        setSaveError(error instanceof Error ? error.message : t("diagram.saveError"));
      }
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  saveRef.current = () => { void save(); };

  useEffect(() => {
    if (readOnly || !editorDirty || outlineError || outlinePendingBulk || nodeEditor !== null || saving || !editSessionReady || saveFailed) return;
    const timer = window.setTimeout(() => saveRef.current(), EDITOR_LOCAL_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [dirtyVersion, editSessionReady, editorDirty, nodeEditor, outlineError, outlinePendingBulk, readOnly, saveFailed, saving]);

  const handleCopyMemoId = async () => {
    if (isLocalMemoId(memo.id)) return;
    const copied = await copyTextToClipboard(memo.id);
    setMemoIdCopyNotice(copied ? "copied" : "error");
    if (memoIdCopyTimerRef.current !== null) window.clearTimeout(memoIdCopyTimerRef.current);
    memoIdCopyTimerRef.current = window.setTimeout(() => {
      setMemoIdCopyNotice(null);
      memoIdCopyTimerRef.current = null;
    }, copied ? 2200 : 3000);
  };

  const handleSaveAsTemplate = () => {
    if (!document || readOnly) return;
    const name = window.prompt(t("templates.templateNamePrompt"), titleRef.current);
    if (!name?.trim()) return;
    const currentDocument = graphRef.current
      ? graphToDocument(graphRef.current, document.kind, themeRef.current, structureRef.current)
      : document;
    const markdown = serializeDiagramDocument(currentDocument);
    void onSaveAsTemplate({
      ...memoRef.current,
      title: titleRef.current,
      contentJson: markdownToDoc(diagramFallbackMarkdown(currentDocument)),
      contentMarkdown: markdown,
    }, name.trim());
  };

  const handleNotebookChange = (notebookId: string) => {
    const currentMemo = memoRef.current;
    if (readOnly || notebookUpdatePending || notebookId === currentMemo.notebookId) {
      setMobileNotebookSheetOpen(false);
      return;
    }

    setNotebookUpdatePending(true);
    setSaveError(null);
    void (async () => {
      if (editorDirty && !(await save())) return;
      const sourceMemo = memoRef.current;
      await repository.moveMemos({ memoIds: [sourceMemo.id], notebookId });
      const { memo: movedMemo } = await repository.getMemo(sourceMemo.id);
      memoRef.current = movedMemo;
      await onSaved(movedMemo);
    })()
      .catch((error) => {
        setSaveError(error instanceof Error ? error.message : t("diagram.saveError"));
      })
      .finally(() => {
        setNotebookUpdatePending(false);
        setMobileNotebookSheetOpen(false);
      });
  };

  return {
    save,
    handleCopyMemoId,
    handleSaveAsTemplate,
    handleNotebookChange,
  };
};
