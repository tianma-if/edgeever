import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { liveQuery } from "dexie";
import { useTranslation } from "react-i18next";
import {
  buildTableDocumentMarkdown,
  defaultTableHistoryTracking,
  getTablePageField,
  listTableAttachmentResourceIds,
  markdownToDoc,
  MemoCreateSchema,
  parseTableDocument,
  TABLE_ENGINE_SCHEMA_VERSION,
  updateTableCell,
  type MemoDetail,
  type TableDocument,
  type TableField,
} from "@edgeever/shared";
import type { AttachmentUploadState } from "@/components/TableAttachmentCell";
import { createLocalEditSession } from "@/components/editor/editor-pane-helpers";
import { api, ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { EDITOR_LOCAL_SAVE_DELAY_MS } from "@/lib/app-helpers";
import { localDb } from "@/lib/local-db";
import { usePageNotebookSave } from "./TablePageNotebook";
import { isLocalMemoId } from "@/lib/local-mirror";
import type { EdgeEverRepository } from "@/lib/repository";
import { advanceStructuredMemoSyncBase, retainNewerStructuredMemoSyncBase } from "@/lib/structured-memo-sync";
import { MEMO_SYNC_ACKNOWLEDGED_EVENT, SYNC_QUEUE_CHANGED_EVENT } from "@/lib/sync-events";
import { GHOST_ROW_RECORD_ID } from "@/lib/table-ghost-row";
import { fetchPagedSharedTableMemo, tableSyncBase } from "@/lib/table-sync";
import { EMPTY_TABLE_UNDO_STATE, pushTableUndo, stepTableRedo, stepTableUndo, type TableUndoState } from "@/lib/table-undo";
import { acknowledgeTableUploads } from "@/lib/table-upload-lifecycle";
import { displayTableCell } from "./TableFieldEditor";
import type { EditingCell } from "./TableRecordCell";

export type TableDraft = { title: string; document: TableDocument };

export const attachmentUploadKey = (recordId: string, fieldId: string) => JSON.stringify([recordId, fieldId]);

const markdownCache = new WeakMap<TableDocument, ReturnType<typeof buildTableDocumentMarkdown>>();
export const markdownForTable = (document: TableDocument) => {
  const cached = markdownCache.get(document);
  if (cached) return cached;
  const rendered = buildTableDocumentMarkdown(document);
  markdownCache.set(document, rendered);
  return rendered;
};

export const isSameTableDraft = (left: TableDraft | null, right: TableDraft) =>
  left?.title === right.title && (left.document === right.document
    || markdownForTable(left.document).markdown === markdownForTable(right.document).markdown);

type UseTablePersistenceOptions = {
  memo: MemoDetail;
  repository: EdgeEverRepository;
  locked: boolean;
  onOpenPage?: (tableId: string, recordId: string) => Promise<void>;
  onSaved: (memo: MemoDetail, syncPages?: boolean) => Promise<void>;
};

export function useTablePersistence({
  memo,
  repository,
  locked,
  onOpenPage,
  onSaved,
}: UseTablePersistenceOptions) {
  const { t } = useTranslation();
  const [webConflict, setWebConflict] = useState<TableDocument | null>(null);
  const desktop = !!window.edgeeverDesktop?.isAvailable;
  const desktopConflict = useQuery({
    queryKey: ["desktop-table-conflict", memo.id],
    enabled: desktop && !locked,
    queryFn: async () => {
      const { getDesktopSyncIssues } = await import("@/lib/desktop-sync");
      const { items } = await getDesktopSyncIssues();
      const item = items.find(entry => entry.entityId === memo.id && entry.kind === "memo.update" && entry.status === "conflict");
      if (!item) return null;
      const { contentMarkdown } = item.payload;
      const draft = typeof contentMarkdown === "string" ? parseTableDocument(contentMarkdown) : null;
      if (!draft) throw new Error(t("structuredTable.unreadable"));
      return draft;
    },
  });
  const conflict = desktop ? desktopConflict.data : webConflict;
  const refreshConflict = desktopConflict.refetch;
  const [adopting, setAdopting] = useState(false);

  useEffect(() => {
    if (locked) return;
    if (desktop) {
      const refresh = () => { void refreshConflict(); };
      window.addEventListener("edgeever:sync-completed", refresh);
      window.addEventListener(SYNC_QUEUE_CHANGED_EVENT, refresh);
      return () => {
        window.removeEventListener("edgeever:sync-completed", refresh);
        window.removeEventListener(SYNC_QUEUE_CHANGED_EVENT, refresh);
      };
    }
    const subscription = liveQuery(() => localDb.syncQueue.get(`memo.update:${memo.id}`)).subscribe(item => {
      setWebConflict(item?.status === "conflict" && item.kind === "memo.update" && "contentMarkdown" in item.payload
        && typeof item.payload.contentMarkdown === "string" ? parseTableDocument(item.payload.contentMarkdown) : null);
    });
    return () => subscription.unsubscribe();
  }, [desktop, locked, memo.id, refreshConflict]);

  const readOnly = locked || !!conflict || adopting || (desktop && (desktopConflict.isPending || desktopConflict.isError));
  const parsed = useMemo(() => conflict ?? parseTableDocument(memo.contentMarkdown), [conflict, memo.contentMarkdown]);
  const [title, setTitle] = useState(memo.title ?? "");
  const [document, setDocument] = useState<TableDocument | null>(parsed);
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const draftRef = useRef("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [undoState, setUndoState] = useState<TableUndoState>(EMPTY_TABLE_UNDO_STATE);
  const [saveFailed, setSaveFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const [opening, setOpening] = useState<string | null>(null);
  const openingRef = useRef(false);
  const [loadingMoreRecords, setLoadingMoreRecords] = useState(false);
  const initialServerTotal =
    memo.sharedTableRevision != null ? Math.max(memo.tableRecordCount ?? 0, parsed?.records.length ?? 0) : null;
  const [totalServerCount, setTotalServerCount] = useState<number | null>(initialServerTotal);
  const [hasMoreRemoteRecords, setHasMoreRemoteRecords] = useState<boolean>(
    Boolean(
      memo.sharedTableRevision != null &&
        (memo.tableTruncated || (memo.tableRecordCount ?? 0) > (parsed?.records.length ?? 0)),
    ),
  );
  const remotePagingRef = useRef<{
    key: string;
    cursor: string | null;
    tableRevision?: number;
    loading: boolean;
    exhausted: boolean;
  }>({
    key: `${memo.id}:${memo.revision}:${memo.sharedTableRevision ?? ""}`,
    cursor: null,
    tableRevision: memo.sharedTableRevision ?? undefined,
    loading: false,
    exhausted: !(
      memo.sharedTableRevision != null &&
      (memo.tableTruncated || (memo.tableRecordCount ?? 0) > (parsed?.records.length ?? 0))
    ),
  });

  const desktopRemote = desktop && Boolean(getConfiguredDesktopApiBaseUrl());
  const capability = useQuery({
    queryKey: ["table-activity-version", memo.id, desktopRemote ? "remote" : "web"],
    queryFn: async () => (await api.getInstanceHealth()).tableSchemaVersion ?? 0,
    enabled: !readOnly && !!document && document.schemaVersion < TABLE_ENGINE_SCHEMA_VERSION && (!desktop || desktopRemote),
    staleTime: 300000,
    retry: false,
  });
  const activityVersion = desktop && !desktopRemote ? TABLE_ENGINE_SCHEMA_VERSION : (capability.data ?? 0);
  const withActivity = (table: TableDocument, enable = false): TableDocument => {
    if (table.schemaVersion !== TABLE_ENGINE_SCHEMA_VERSION && (!enable || activityVersion < TABLE_ENGINE_SCHEMA_VERSION)) return table;
    if (table.historyRef !== undefined && !table.history) throw new Error(t("calculations.activityMissing"));
    return defaultTableHistoryTracking(table);
  };

  const memoRef = useRef(memo);
  const supersededMemoRef = useRef<MemoDetail | null>(null);
  const acknowledgedMemoRef = useRef<MemoDetail | null>(null);
  const titleRef = useRef(title);
  const documentRef = useRef(document);
  const editingRef = useRef(editing);
  const commitGhostTextRef = useRef<(field: TableField, value: string) => void>(() => undefined);
  const onRefreshResetRef = useRef<() => void>(() => undefined);
  const pendingUploadIdsRef = useRef(new Set<string>());
  const [attachmentUploads, setAttachmentUploads] = useState<Map<string, AttachmentUploadState>>(() => new Map());
  const savingRef = useRef(false);
  const pageNotebook = usePageNotebookSave(memo.id);
  const pendingSave = useRef<Promise<boolean> | null>(null);
  const savedDraftRef = useRef<TableDraft | null>(parsed ? { title: memo.title ?? "", document: parsed } : null);
  const saveRef = useRef<() => void>(() => undefined);

  titleRef.current = title;
  documentRef.current = document;
  editingRef.current = editing;

  useEffect(() => {
    const acknowledge = (event: Event) => {
      const receipt = (event as CustomEvent<MemoDetail>).detail;
      const advanced = advanceStructuredMemoSyncBase(memoRef.current, receipt);
      if (advanced === memoRef.current) return;
      acknowledgedMemoRef.current = receipt;
      memoRef.current = advanced;
    };
    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, acknowledge);
    return () => window.removeEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, acknowledge);
  }, []);

  useEffect(() => {
    // Keep the displayed table and its save base in sync after AI/server edits.
    // An active local edit must retain its original revision for conflict checks.
    if (
      !parsed
      || dirty
      || saving
      || editing
      || memo.revision < memoRef.current.revision
      || (!conflict && memo.revision === memoRef.current.revision
        && (memo === supersededMemoRef.current || memo.updatedAt < memoRef.current.updatedAt))
    ) return;
    const next = { title: memo.title ?? "", document: parsed };
    memoRef.current = memo;
    if (isSameTableDraft(savedDraftRef.current, next)) return;
    setTitle(next.title);
    titleRef.current = next.title;
    setDocument(parsed);
    setUndoState(EMPTY_TABLE_UNDO_STATE);
    setEditError(null);
    documentRef.current = parsed;
    savedDraftRef.current = next;
    setSaveError(null);
    setSaveFailed(false);
    const nextTotal = memo.sharedTableRevision != null ? Math.max(memo.tableRecordCount ?? 0, parsed.records.length) : null;
    const more = Boolean(
      memo.sharedTableRevision != null &&
        (memo.tableTruncated || (memo.tableRecordCount ?? 0) > parsed.records.length),
    );
    setTotalServerCount(nextTotal);
    setHasMoreRemoteRecords(more);
    remotePagingRef.current = {
      key: `${memo.id}:${memo.revision}:${memo.sharedTableRevision ?? ""}`,
      cursor: null,
      tableRevision: memo.sharedTableRevision ?? undefined,
      loading: false,
      exhausted: !more,
    };
  }, [conflict, dirty, editing, memo, parsed, saving]);

  const loadMoreRemoteRecords = useCallback(async () => {
    const state = remotePagingRef.current;
    if (state.loading || state.exhausted || memo.sharedTableRevision == null || isLocalMemoId(memo.id)) return;
    state.loading = true;
    setLoadingMoreRecords(true);
    try {
      const page = await api.queryTableRecords(memo.id, {
        view: { match: "all", filters: [], sorts: [] },
        ...(state.tableRevision !== undefined ? { revision: state.tableRevision } : {}),
        ...(state.cursor ? { cursor: state.cursor } : {}),
        includeTotal: false,
      });
      if (state.key !== `${memoRef.current.id}:${memoRef.current.revision}:${memoRef.current.sharedTableRevision ?? ""}`) {
        return;
      }
      state.tableRevision = page.revision;
      state.cursor = page.next;
      state.exhausted = page.next === null;
      setTotalServerCount(page.sourceRowCount);
      setHasMoreRemoteRecords(page.next !== null);
      const currentDoc = documentRef.current;
      if (currentDoc && page.records.length > 0) {
        const seen = new Set(currentDoc.records.map((r) => r.id));
        const additions = page.records.filter((r) => !seen.has(r.id));
        if (additions.length > 0) {
          const mergedDoc = { ...page.header, ...currentDoc, records: [...currentDoc.records, ...additions] };
          setDocument(mergedDoc);
          documentRef.current = mergedDoc;
          if (!dirty && savedDraftRef.current) {
            savedDraftRef.current = { ...savedDraftRef.current, document: mergedDoc };
          }
        }
      }
    } catch {
      state.exhausted = true;
      setHasMoreRemoteRecords(false);
    } finally {
      state.loading = false;
      setLoadingMoreRecords(false);
    }
  }, [dirty, memo.id, memo.sharedTableRevision]);

  useEffect(() => {
    if (hasMoreRemoteRecords && (document?.records.length ?? 0) === 0 && (totalServerCount ?? 0) > 0) {
      void loadMoreRemoteRecords();
    }
  }, [document?.records.length, hasMoreRemoteRecords, loadMoreRemoteRecords, totalServerCount]);

  const changeTitle = (value: string) => {
    setTitle(value);
    titleRef.current = value;
    if (documentRef.current) {
      setDirty(value !== savedDraftRef.current?.title || documentRef.current !== savedDraftRef.current?.document);
    }
  };

  const changeDocument = (next: TableDocument, preserveUndo = false) => {
    if (!preserveUndo) setUndoState(EMPTY_TABLE_UNDO_STATE);
    setEditError(null);
    setDocument(next);
    documentRef.current = next;
    setDirty(next !== savedDraftRef.current?.document || titleRef.current !== savedDraftRef.current?.title);
    setSaveFailed(false);
  };

  const editRecord = (apply: (current: TableDocument) => TableDocument) => {
    const current = documentRef.current;
    if (!current) return false;
    try {
      const prepared = withActivity(current);
      const next = apply(prepared);
      if (next === prepared || next === current) return false;
      const snapshot = next.schemaVersion !== current.schemaVersion ? prepared : current;
      setUndoState((state) => pushTableUndo(state, snapshot));
      changeDocument(next, true);
      return true;
    } catch (error) {
      setEditError(String(error));
      return false;
    }
  };

  const handleUndo = useCallback(() => {
    const current = documentRef.current;
    if (!current || readOnly || editingRef.current) return;
    const stepped = stepTableUndo(undoState, current);
    if (!stepped) return;
    setUndoState(stepped.nextState);
    changeDocument(stepped.nextDocument, true);
  }, [readOnly, undoState]);

  const handleRedo = useCallback(() => {
    const current = documentRef.current;
    if (!current || readOnly || editingRef.current) return;
    const stepped = stepTableRedo(undoState, current);
    if (!stepped) return;
    setUndoState(stepped.nextState);
    changeDocument(stepped.nextDocument, true);
  }, [readOnly, undoState]);

  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        if (undoState.past.length === 0) return;
        event.preventDefault();
        handleUndo();
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        if (undoState.future.length === 0) return;
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleRedo, handleUndo, readOnly, undoState.future.length, undoState.past.length]);

  const commitEditing = (value: string) => {
    const current = documentRef.current;
    const cell = editingRef.current;
    if (!current || !cell) return;
    if (cell.recordId === GHOST_ROW_RECORD_ID) {
      const target = current.fields.find((item) => item.id === cell.fieldId);
      if (target) {
        commitGhostTextRef.current(target, value);
      } else {
        editingRef.current = null;
        draftRef.current = "";
        setEditing(null);
      }
      return;
    }
    const pageField = getTablePageField(current);
    if (pageField && pageField.id === cell.fieldId && !MemoCreateSchema.shape.title.safeParse(value).success) {
      setSaveError(t("structuredTable.pageTitleLimit"));
      return;
    }
    const targetField = current.fields.find((item) => item.id === cell.fieldId);
    const targetRecord = current.records.find((item) => item.id === cell.recordId);
    const currentText = targetField && targetRecord ? displayTableCell(targetField, targetRecord.cells[cell.fieldId] ?? null) : null;
    setSaveError(null);
    if (currentText !== null && value === currentText) {
      setEditing(null);
      editingRef.current = null;
      return;
    }
    editRecord(table => updateTableCell(table, cell.recordId, cell.fieldId, value));
    setEditing(null);
    editingRef.current = null;
  };

  const acknowledgeUploads = (saved: TableDocument) => {
    const pending = pendingUploadIdsRef.current;
    if (!pending.size) return;
    const savedIds = listTableAttachmentResourceIds(saved);
    const current = documentRef.current;
    const currentIds = current && current !== saved ? listTableAttachmentResourceIds(current) : savedIds;
    for (const id of acknowledgeTableUploads(pending, savedIds, currentIds)) {
      void repository.deleteResource(id).catch(() => undefined);
    }
  };

  const saveDraft = async () => {
    const currentMemo = memoRef.current;
    const currentDocument = documentRef.current;
    if (!currentDocument || readOnly || savingRef.current) return false;
    if (editingRef.current) commitEditing(draftRef.current);
    if (editingRef.current) return false;
    const nextDocument = documentRef.current;
    if (!nextDocument) return false;
    const next = { title: titleRef.current, document: nextDocument };
    if (isSameTableDraft(savedDraftRef.current, next)) {
      acknowledgeUploads(nextDocument);
      setDirty(false);
      return true;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaveFailed(false);
    try {
      const { fallback, markdown } = markdownForTable(nextDocument);
      const acknowledged = acknowledgedMemoRef.current;
      const base = acknowledged?.id === currentMemo.id && acknowledged.revision === currentMemo.revision
        && acknowledged.contentHash === currentMemo.contentHash ? acknowledged : currentMemo;
      const result = await repository.updateMemo(currentMemo, {
        expectedRevision: currentMemo.revision,
        expectedContentHash: currentMemo.contentHash,
        editSessionId: createLocalEditSession(currentMemo).id,
        title: next.title,
        contentJson: markdownToDoc(fallback),
        contentMarkdown: markdown,
        tags: currentMemo.tags,
        tableBase: tableSyncBase(base),
      });
      if (result.memo !== currentMemo) supersededMemoRef.current = currentMemo;
      memoRef.current = retainNewerStructuredMemoSyncBase(result.memo, memoRef.current);
      savedDraftRef.current = next;
      acknowledgeUploads(nextDocument);
      const hasNewChanges = titleRef.current !== next.title || documentRef.current !== next.document;
      setDirty(hasNewChanges);
      if (!hasNewChanges) await onSaved(result.memo, Boolean(getTablePageField(nextDocument) || getTablePageField(parsed)));
      return true;
    } catch (error) {
      setSaveFailed(true);
      setSaveError(error instanceof Error ? error.message : t("structuredTable.saveError"));
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const save = () => {
    if (savingRef.current && pendingSave.current) return pendingSave.current;
    const request = saveDraft();
    pendingSave.current = request;
    return request;
  };
  saveRef.current = () => { void save(); };

  const openPage = async (recordId: string) => {
    if (readOnly || !onOpenPage || openingRef.current) return;
    openingRef.current = true;
    setOpening(recordId);
    setSaveError(null);
    try {
      const destination = pageNotebook.wait();
      if (destination && !await destination) return;
      if (savingRef.current) await pendingSave.current;
      if (await save()) await onOpenPage(memo.id, recordId);
    } catch (error) {
      const code = error instanceof ApiRequestError ? error.code : null;
      if (code === "row_page_notebook_unavailable") return pageNotebook.reportUnavailable();
      setSaveError(code === "row_page_trashed" ? t("structuredTable.pageTrashed")
        : code === "row_page_offline" ? t("structuredTable.pageOffline")
        : code === "row_page_pending" ? t("structuredTable.unsaved")
        : error instanceof ApiRequestError && (error.status === 401 || error.status === 403) ? t("noteLinkPicker.cardForbidden")
        : error instanceof ApiRequestError && error.status >= 500 ? t("login.instanceServerError")
        : code === "row_page_title_invalid" ? t("structuredTable.pageTitleLimit") : t("workspaceDialogs.openMemoFailed"));
    } finally {
      setOpening(null);
      openingRef.current = false;
    }
  };

  useEffect(() => {
    if (readOnly || !dirty || saving || saveFailed || editing) return;
    const timer = window.setTimeout(() => saveRef.current(), EDITOR_LOCAL_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, editing, readOnly, saveFailed, saving]);

  const refreshBlocked = refreshing || saving || dirty || Boolean(editing) || isLocalMemoId(memo.id);
  const refreshTable = async () => {
    if (refreshBlocked || refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    setSaveError(null);
    try {
      let latest: MemoDetail;
      try {
        latest = (await api.getMemo(memo.id)).memo;
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === "table_upgrade_required") {
          latest = await fetchPagedSharedTableMemo(memo.id);
        } else {
          throw error;
        }
      }
      if (latest.revision < memoRef.current.revision) return;
      const next = parseTableDocument(latest.contentMarkdown);
      if (!next) {
        setSaveError(t("structuredTable.unreadable"));
        return;
      }
      const nextTitle = latest.title ?? "";
      setTitle(nextTitle);
      titleRef.current = nextTitle;
      setDocument(next);
      setUndoState(EMPTY_TABLE_UNDO_STATE);
      onRefreshResetRef.current();
      setEditError(null);
      documentRef.current = next;
      savedDraftRef.current = { title: nextTitle, document: next };
      setDirty(false);
      setSaveFailed(false);
      setEditing(null);
      editingRef.current = null;
      memoRef.current = latest;
      await onSaved(latest).catch(() => undefined);
    } catch (error) {
      setSaveError(error instanceof Error && error.message ? error.message : t("structuredTable.refreshError"));
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  };

  return {
    conflict,
    desktopConflict,
    adopting,
    setAdopting,
    readOnly,
    title,
    changeTitle,
    document,
    documentRef,
    editing,
    setEditing,
    editingRef,
    draftRef,
    dirty,
    saving,
    pageNotebook,
    savingRef,
    saveError,
    setSaveError,
    editError,
    setEditError,
    undoState,
    handleUndo,
    handleRedo,
    withActivity,
    changeDocument,
    editRecord,
    commitEditing,
    save,
    saveRef,
    opening,
    openPage,
    refreshing,
    refreshBlocked,
    refreshTable,
    commitGhostTextRef,
    onRefreshResetRef,
    pendingUploadIdsRef,
    attachmentUploads,
    setAttachmentUploads,
    totalServerCount,
    hasMoreRemoteRecords,
    loadingMoreRecords,
    loadMoreRemoteRecords,
  };
}
