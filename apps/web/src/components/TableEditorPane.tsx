import "../styles/table-row-height.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Redo2, RefreshCw, Sparkles, Undo2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  addTableRecord,
  createTableId,
  duplicateTableRecord,
  importCsvRowsIntoTable,
  insertTableRecordAt,
  isSelectLikeFieldType,
  listTableAttachmentResourceIds,
  removeTableRecord,
  reorderTableRecord,
  saveTableViews,
  TABLE_ATTACHMENT_LIMIT,
  TABLE_FIELD_LIMIT,
  TABLE_RECORD_LIMIT,
  tableFormFields,
  updateTableCell,
  type MemoDetail,
  type Notebook,
  type TableDocument,
  type TableField,
  type TableRecord,
  type TableViewLayout,
} from "@edgeever/shared";
import { AiSidebar, readAiSidebarOpen, writeAiSidebarOpen } from "@/components/ai-sidebar/AiSidebar";
import { AiSidebarErrorBoundary } from "@/components/ai-sidebar/AiSidebarErrorBoundary";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { MEMO_EDITOR_TOP_ROW_CLASS_NAME } from "@/components/MemoEditorChromeDensity";
import { MemoEditorTopRowLeading } from "@/components/MemoEditorTopRowLeading";
import { MemoTitleInput } from "@/components/MemoTitleInput";
import { TableFormDialog } from "@/components/dialogs/TableFormDialog";
import { TableColumnOrder } from "./TableColumnOrder";
import { TableSearchPattern } from "./TableMatch";
import { TableViewControls } from "@/components/TableViewControls";
import { TableLayout } from "@/components/TableLayout";
import { TableGalleryView } from "@/components/TableGalleryView";
import { TableListView } from "@/components/TableListView";
import { TableChartView } from "@/components/TableChartView";
import { TableGridView } from "@/components/TableGridView";
import { TableGhostRow } from "@/components/TableGhostRow";
import { useTableGhostRow } from "@/components/useTableGhostRow";
import { useTableSelectionMode } from "@/components/useTableSelectionMode";
import { TableBatchBar } from "@/components/TableBatchBar";
import { TableAutomationButton } from "@/components/TableAutomationButton";
import { TableHeaderMoreMenu } from "@/components/TableHeaderMoreMenu";
import { TableImportCsvDialog } from "@/components/TableImportCsvDialog";
import { TableRecordDetailDialog } from "@/components/TableRecordDetailDialog";
import { attachmentItems, ColumnResizeHandle } from "@/components/TableAttachmentCell";
import { TableHistoryDialog } from "./TableHistoryDialog";
import { TableCalculations } from "@/components/TableCalculations";
import { displayTableCell, TableFieldEditor, TableFieldHeader } from "./TableFieldEditor";
import { handleTableCellTab, TablePageTitleCell, TableRecordCell, type EditingCell } from "./TableRecordCell";
import { attachmentUploadKey, markdownForTable, useTablePersistence } from "./useTablePersistence";
import { useTableColumnActions } from "./useTableColumnActions";
import { useTableViewState } from "./useTableViewState";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AI_ASSISTANT_LAUNCHER_POSITION } from "@/lib/ai-assistant-launcher";
import { api } from "@/lib/api";
import { formatShortcutBinding, getNotebookMoveOptions, type ShortcutSettings } from "@/lib/app-helpers";
import { isLocalMemoId } from "@/lib/local-mirror";
import { buildViewFilterSeedCells, GHOST_ROW_RECORD_ID } from "@/lib/table-ghost-row";
import type { EdgeEverRepository } from "@/lib/repository";

type TableEditorPaneProps = {
  memo: MemoDetail;
  notebooks: Notebook[];
  repository: EdgeEverRepository;
  searchFocusToken: number;
  readOnly: boolean;
  onBackToList: () => void;
  onOpenPage?: (tableId: string, recordId: string) => Promise<void>;
  onSaved: (memo: MemoDetail, syncPages?: boolean) => Promise<void>;
  requestedViewId?: string | null;
  onSelectViewId?: (viewId: string | null, options?: { userInitiated?: boolean }) => void;
  aiAssistantOpenToken: number;
  shortcutSettings: ShortcutSettings;
  companionAvailable: boolean;
  beforeCompanionApply?: () => Promise<void>;
  onCompanionNotesChanged?: () => Promise<void>;
  onOpenCompanionNote?: (id: string, notebookId: string) => void;
};

export const TableEditorPane = ({
  memo,
  notebooks,
  repository,
  searchFocusToken,
  readOnly: locked,
  onBackToList,
  onOpenPage,
  onSaved,
  requestedViewId,
  onSelectViewId,
  aiAssistantOpenToken,
  shortcutSettings,
  companionAvailable,
  beforeCompanionApply,
  onCompanionNotesChanged,
  onOpenCompanionNote,
}: TableEditorPaneProps) => {
  const { t } = useTranslation();
  const persistence = useTablePersistence({
    memo,
    repository,
    locked,
    onOpenPage,
    onSaved,
  });
  const {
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
    savingRef,
    saveError: documentSaveError,
    pageNotebook,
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
  } = persistence;

  const [inspecting, setInspecting] = useState<EditingCell | null>(null);
  const [activityRow, setActivityRow] = useState<string | null>(null);
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [importCsvOpen, setImportCsvOpen] = useState(false);
  const [automationOpen, setAutomationOpen] = useState(false);
  const [addFieldOpen, setAddFieldOpen] = useState(false);
  const [aiAssistantOpen, setAiAssistantOpenState] = useState(readAiSidebarOpen);
  const setAiSidebarOpen = useCallback((open: boolean) => {
    setAiAssistantOpenState(open);
    writeAiSidebarOpen(open);
  }, []);
  const handledAiAssistantOpenTokenRef = useRef(aiAssistantOpenToken);
  const notebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const formQuery = useQuery({
    queryKey: ["table-form", memo.id],
    queryFn: () => api.getTableForm(memo.id),
    enabled: !readOnly && !isLocalMemoId(memo.id),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const formAccepting = formQuery.data?.form?.enabled === true;

  useEffect(() => {
    if (handledAiAssistantOpenTokenRef.current === aiAssistantOpenToken) return;
    handledAiAssistantOpenTokenRef.current = aiAssistantOpenToken;
    if (readOnly || formOpen || importCsvOpen || automationOpen || addFieldOpen) return;
    setAiSidebarOpen(true);
    if (dirty) saveRef.current();
  }, [addFieldOpen, aiAssistantOpenToken, automationOpen, dirty, formOpen, importCsvOpen, readOnly, saveRef, setAiSidebarOpen]);

  useEffect(() => {
    setInspecting(null);
    setDetailRecordId(null);
    setImportCsvOpen(false);
    setAutomationOpen(false);
    setAddFieldOpen(false);
  }, [memo.id, readOnly]);

  const {
    views,
    activeView,
    searchQuery,
    setSearchQuery,
    highlight,
    visibleRecords,
    selectView,
    commitDefinition,
    allColumns,
    columns,
    gridFields,
    boundFields,
  } = useTableViewState({
    memoId: memo.id,
    document,
    documentRef,
    readOnly,
    requestedViewId,
    onSelectViewId,
    changeDocument,
  });

  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (searchQuery && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [searchQuery]);
  const [filterField, setFilterField] = useState<TableField>();
  const [inserting, setInserting] = useState(false);
  const [insert, setInsert] = useState<{ id: string; after: boolean }>();

  const selection = useTableSelectionMode({
    memoId: memo.id,
    readOnly,
    document,
    activeView,
    visibleRecords,
    editingRef,
    escapeBlocked: Boolean(inspecting || detailRecordId || activityRow || formOpen || importCsvOpen || automationOpen || addFieldOpen || insert),
    editRecord,
    confirmDelete: (count) => window.confirm(t("structuredTable.batch.confirmDelete", { count })),
  });
  onRefreshResetRef.current = selection.clearSelection;

  const ghostRow = useTableGhostRow({
    memoId: memo.id,
    readOnly,
    recordLimitReached: (document?.records.length ?? 0) >= TABLE_RECORD_LIMIT,
    document,
    documentRef,
    activeView,
    gridFields,
    visibleRecords,
    searchQuery,
    editingRef,
    draftRef,
    setEditing,
    setSaveError,
    editRecord,
    attachmentUploads,
    setAttachmentUploads,
    attachmentUploadKey,
    pageTitleLimitMessage: t("structuredTable.pageTitleLimit"),
  });
  commitGhostTextRef.current = ghostRow.commitTextValue;

  const columnActions = useTableColumnActions({
    memoId: memo.id,
    repository,
    document,
    documentRef,
    activeView,
    views,
    visibleRecords,
    columns,
    readOnly,
    withActivity,
    changeDocument,
    commitDefinition,
    pendingUploadIdsRef,
    setEditError,
    setFilterField,
    setInsert,
  });

  const assistantMarkdown = aiAssistantOpen && document ? markdownForTable(document).markdown : memo.contentMarkdown;
  const assistantLauncher = !readOnly && !aiAssistantOpen ? (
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
          if (dirty) saveRef.current();
        }}
      >
        <Sparkles className="size-5" strokeWidth={1.75} />
      </Button>
    </IconTooltip>
  ) : null;
  const assistantSidebar = (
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
          if (dirty && !(await save())) throw new Error("save failed");
          await beforeCompanionApply?.();
        }}
        onCompanionNotesChanged={onCompanionNotesChanged}
        onOpenCompanionNote={onOpenCompanionNote}
      />
    </AiSidebarErrorBoundary>
  );

  if (!document || !activeView) {
    return (
      <div className="relative flex h-full min-h-0 min-w-0 bg-transparent">
        <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-[var(--workspace-divider)] px-3 py-2">
            <Button type="button" variant="ghost" size="sm" onClick={onBackToList}>
              <ChevronLeft className="h-4 w-4" />
              {t("structuredTable.back")}
            </Button>
          </div>
          <p className="p-6 text-sm text-slate-500">{t("structuredTable.unreadable")}</p>
          {assistantLauncher}
        </div>
        {assistantSidebar}
      </div>
    );
  }

  const effectiveTotalRecords = document ? Math.max(document.records.length, totalServerCount ?? 0) : 0;
  const filtered = activeView.filters.length > 0 || searchQuery.trim().length > 0;
  const countLabel = filtered
    ? t("structuredTable.recordCountFiltered", { count: visibleRecords.length, total: effectiveTotalRecords })
    : t("structuredTable.recordCount", { count: effectiveTotalRecords });
  const saveError = documentSaveError ?? pageNotebook.error;
  const saveLabel = saveError ? saveError : saving || pageNotebook.saving ? t("structuredTable.saving") : dirty ? t("structuredTable.unsaved") : !readOnly && document ? t("structuredTable.saved") : "";
  const recordLimitReached = effectiveTotalRecords >= TABLE_RECORD_LIMIT;

  const renderRecordCell = (field: TableField, record: TableRecord) => (
    <TableRecordCell
      field={field}
      record={record}
      active={editing?.recordId === record.id && editing.fieldId === field.id}
      inspecting={inspecting?.recordId === record.id && inspecting.fieldId === field.id}
      readOnly={readOnly || Object.hasOwn(document.computed ?? {}, field.id)}
      reserveTrailingDetailSlot={gridFields[0]?.id === field.id}
      memoId={memo.id}
      repository={repository}
      onCreateOption={isSelectLikeFieldType(field.type) ? (option) => columnActions.addOptionToField(field.id, option) : undefined}
      onAdd={(attachment) => {
        const current = documentRef.current;
        const rowRecord = current?.records.find((item) => item.id === record.id);
        const existing = attachmentItems(rowRecord?.cells[field.id] ?? null);
        if (!current || !rowRecord || !current.fields.some((candidate) => candidate.id === field.id && candidate.type === "attachment")
          || existing.length >= TABLE_ATTACHMENT_LIMIT || existing.some((item) => item.resourceId === attachment.resourceId)) return false;
        try {
          changeDocument(updateTableCell(withActivity(current), record.id, field.id, [...existing, attachment]));
          return true;
        } catch (error) {
          setEditError(String(error));
          return false;
        }
      }}
      onRemove={(resourceId) => {
        const current = documentRef.current;
        const rowRecord = current?.records.find((item) => item.id === record.id);
        if (!current || !rowRecord) return;
        let next: TableDocument;
        try {
          next = updateTableCell(withActivity(current), record.id, field.id,
            attachmentItems(rowRecord.cells[field.id] ?? null).filter((item) => item.resourceId !== resourceId));
          changeDocument(next);
        } catch (error) {
          setEditError(String(error));
          return;
        }
        // The active snapshot may still need this file. Its acknowledgement
        // will either transfer ownership or retire the abandoned upload.
        if (!savingRef.current && pendingUploadIdsRef.current.has(resourceId)
          && !listTableAttachmentResourceIds(next).has(resourceId)) {
          pendingUploadIdsRef.current.delete(resourceId);
          void repository.deleteResource(resourceId).catch(() => undefined);
        }
      }}
      onUploaded={(resourceId) => pendingUploadIdsRef.current.add(resourceId)}
      uploadState={field.type === "attachment" ? attachmentUploads.get(attachmentUploadKey(record.id, field.id)) : undefined}
      onUploadState={(state) => {
        const key = attachmentUploadKey(record.id, field.id);
        setAttachmentUploads((current) => {
          const next = new Map(current);
          if (state === undefined) next.delete(key);
          else next.set(key, state);
          return next;
        });
      }}
      onEdit={(cell) => {
        editingRef.current = cell;
        if (cell) draftRef.current = displayTableCell(field, record.cells[field.id] ?? null);
        setEditing(cell);
      }}
      onInspect={setInspecting}
      onCommit={commitEditing}
      onDraft={(value) => { draftRef.current = value; }}
      onChange={value => editRecord(table => updateTableCell(table, record.id, field.id, value))}
    />
  );

  const insertAdjacentRecord = (anchorId: string, after: boolean) => {
    const anchorIndex = document.records.findIndex((row) => row.id === anchorId);
    if (anchorIndex < 0) return;
    editRecord((table) => insertTableRecordAt(table, anchorIndex + (after ? 1 : 0)));
  };
  const duplicateOneRecord = (recordId: string) => {
    editRecord((table) => duplicateTableRecord(table, recordId));
  };
  const deleteOneRecord = (recordId: string) => {
    editRecord((table) => removeTableRecord(table, recordId));
    selection.removeSelectedRecord(recordId);
  };
  const addRecordAndOpenDetail = () => {
    if (readOnly || recordLimitReached) return;
    const newId = createTableId("rec");
    const seedCells = buildViewFilterSeedCells(document, activeView);
    if (editRecord((table) => addTableRecord(table, newId, seedCells))) {
      setDetailRecordId(newId);
    }
  };
  const hasInlineCreateSurface =
    ghostRow.showGhostRow
    || (!readOnly && !recordLimitReached && (activeView.layout?.type === "gallery" || activeView.layout?.type === "list"));

  return (
    <div className="relative flex h-full min-h-0 min-w-0 overflow-clip bg-transparent">
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <header data-mac-window-header="pane" className="shrink-0 bg-transparent">
          <div className={MEMO_EDITOR_TOP_ROW_CLASS_NAME}>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 px-4 sm:flex-nowrap">
              <MemoEditorTopRowLeading
                mobileBackButton={(
                  <IconTooltip label={t("structuredTable.back")}>
                    <Button type="button" variant="ghost" size="icon" className="lg:hidden" aria-label={t("structuredTable.back")} onClick={onBackToList}>
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                  </IconTooltip>
                )}
                titleInput={(
                  <MemoTitleInput
                    className="w-full min-w-0 px-2"
                    ariaLabel={t("structuredTable.title")}
                    placeholder={t("structuredTable.title")}
                    readOnly={readOnly}
                    value={title}
                    onValueChange={changeTitle}
                  />
                )}
              />
            </div>
            <div className="flex shrink-0 items-center gap-1 pr-1 sm:gap-1.5 sm:pr-2">
              <span className="hidden whitespace-nowrap text-xs text-slate-400 sm:inline">{countLabel}</span>
              {saveLabel ? <span className={saveError ? "whitespace-nowrap text-xs text-rose-600" : "whitespace-nowrap text-xs text-slate-400"}>{saveLabel}</span> : null}
              {formAccepting && !readOnly && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1.5 rounded-full border-[var(--workspace-divider)] bg-card px-2.5 text-xs font-medium text-slate-700 hover:bg-workspace-hover hover:text-slate-900"
                      onClick={() => setFormOpen(true)}
                    >
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-slate-700" />
                      {t("structuredTable.formLive")}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("structuredTable.formLiveTooltip")}</TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900"
                      disabled={refreshBlocked}
                      aria-label={t("structuredTable.refresh")}
                      onClick={() => { void refreshTable(); }}
                    >
                      <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{t(dirty || editing ? "structuredTable.unsaved" : "structuredTable.refreshTooltip")}</TooltipContent>
              </Tooltip>
              <TableHeaderMoreMenu
                document={document}
                records={visibleRecords}
                view={activeView}
                title={title}
                readOnly={readOnly}
                formAccepting={formAccepting}
                onOpenForm={() => setFormOpen(true)}
                onImportCsv={() => setImportCsvOpen(true)}
                onError={setEditError}
              />
            </div>
          </div>
        </header>
        {addFieldOpen && (
          <Dialog open onOpenChange={(open) => { if (!open) setAddFieldOpen(false); }}>
            <DialogContent className="max-w-sm" showCloseButton={false} aria-describedby={undefined}>
              <DialogTitle>{t("structuredTable.addField")}</DialogTitle>
              <TableFieldEditor document={document} close={() => setAddFieldOpen(false)} commit={columnActions.commitField} />
              <Button type="button" variant="ghost" onClick={() => setAddFieldOpen(false)}>
                {t("structuredTable.views.cancel")}
              </Button>
            </DialogContent>
          </Dialog>
        )}
        {insert && (
          <Dialog open onOpenChange={open => { if (!open && !inserting) setInsert(undefined); }}>
            <DialogContent className="max-w-sm" showCloseButton={false} aria-describedby={undefined}>
              <DialogTitle>{t(insert.after ? "structuredTable.columnMenu.insertRight" : "structuredTable.columnMenu.insertLeft")}</DialogTitle>
              <fieldset className="min-w-0 space-y-2" disabled={inserting} aria-busy={inserting}>
                <TableFieldEditor
                  document={document}
                  close={() => setInsert(undefined)}
                  commit={async (next, formula) => {
                    setInserting(true);
                    try {
                      if (!await columnActions.placeField(next, insert.id, insert.after, formula)) throw new Error(t("structuredTable.views.changed"));
                      return true;
                    } finally { setInserting(false); }
                  }}
                />
              </fieldset>
              <Button variant="ghost" disabled={inserting} onClick={() => setInsert(undefined)}>
                {t("structuredTable.views.cancel")}
              </Button>
            </DialogContent>
          </Dialog>
        )}
        <TableViewControls
          filterField={filterField}
          clearFilterField={() => setFilterField(undefined)}
          fields={document.fields.map(field => ({ ...field, computed: Object.hasOwn(document.computed ?? {}, field.id) }))}
          views={views}
          active={activeView}
          readOnly={readOnly}
          onAddRecord={addRecordAndOpenDetail}
          recordLimitReached={recordLimitReached}
          searchFocusToken={searchFocusToken}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          onGroupBy={columnActions.updateGroupBy}
          onSelect={selectView}
          onCommit={(next, selected) => commitDefinition(saveTableViews(document, next), selected)}
          onRowHeight={height => {
            const next = views.map(view => view.id === activeView.id ? { ...view, rowHeight: height } : view);
            void commitDefinition(saveTableViews(document, next), activeView.id).catch(error => setEditError(String(error)));
          }}
          columnConfig={!readOnly && activeView.layout?.type !== "chart" ? (
            <TableColumnOrder
              fields={gridFields}
              move={columnActions.moveColumn}
              hidden={document.fields.filter(field => allColumns.some(column => column.fieldId === field.id && column.hidden))}
              show={id => void columnActions.editColumns(items => {
                const index = items.findIndex(item => item.fieldId === id);
                if (index >= 0) items[index] = { ...items[index]!, hidden: false };
              })}
              hide={id => void columnActions.editColumns(items => {
                if (items.filter(item => !item.hidden).length <= 1) return;
                const index = items.findIndex(item => item.fieldId === id);
                if (index >= 0) items[index] = { ...items[index]!, hidden: true, freezeEnd: false };
              })}
              onAddField={() => setAddFieldOpen(true)}
              addFieldDisabled={document.fields.length >= TABLE_FIELD_LIMIT}
            />
          ) : undefined}
          toolbarActions={!readOnly ? (
            <TableAutomationButton
              count={document.rules?.length ?? 0}
              disabled={!document.fields.some((field) => field.type !== "attachment" && field.type !== "multiSelect")}
              onClick={() => setAutomationOpen(true)}
            />
          ) : undefined}
          rightActions={!readOnly && (undoState.past.length > 0 || undoState.future.length > 0) ? (
            <>
              {undoState.past.length > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="size-7 text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900" aria-label={t("calculations.undo")} disabled={!!editing} onClick={handleUndo}>
                      <Undo2 className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("calculations.undo")}</TooltipContent>
                </Tooltip>
              )}
              {undoState.future.length > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="size-7 text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900" aria-label={t("calculations.redo")} disabled={!!editing} onClick={handleRedo}>
                      <Redo2 className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("calculations.redo")}</TooltipContent>
                </Tooltip>
              )}
            </>
          ) : undefined}
        />
        {!readOnly && !activeView.layout && selection.hasSelection && (
          <TableBatchBar
            selectedCount={selection.activeSelectedIds.size}
            writableFields={document.fields.filter((field) => !Object.hasOwn(document.computed ?? {}, field.id))}
            canDuplicate={document.records.length + selection.activeSelectedIds.size <= TABLE_RECORD_LIMIT}
            onBatchEdit={selection.batchEditSelected}
            onCreateOption={columnActions.addOptionToField}
            onBatchDuplicate={selection.batchDuplicateSelected}
            onBatchDelete={selection.batchDeleteSelected}
            onClearSelection={selection.clearSelection}
          />
        )}
        {detailRecordId && (
          <TableRecordDetailDialog
            document={document}
            view={activeView}
            recordId={detailRecordId}
            visibleRecordIds={visibleRecords.map((row) => row.id)}
            readOnly={readOnly}
            memoId={memo.id}
            repository={repository}
            recordLimitReached={recordLimitReached}
            openingRecordId={opening}
            onNavigate={setDetailRecordId}
            onClose={() => setDetailRecordId(null)}
            onChangeCell={(recId, fieldId, value) => editRecord((table) => updateTableCell(table, recId, fieldId, value))}
            onCreateOption={columnActions.addOptionToField}
            onDuplicate={duplicateOneRecord}
            onDelete={deleteOneRecord}
            onActivity={setActivityRow}
            onOpenPage={onOpenPage ? (recId) => { void openPage(recId); } : undefined}
            onAttachmentUploaded={(resourceId) => pendingUploadIdsRef.current.add(resourceId)}
          />
        )}
        {activityRow && (
          <TableHistoryDialog
            key={activityRow}
            document={document}
            recordId={activityRow}
            close={() => setActivityRow(null)}
            readOnly={readOnly}
            commit={next => commitDefinition(next, activeView.id)}
          />
        )}
        {conflict && (
          <div role="alert" className="flex flex-wrap items-center gap-2 px-3 py-1 text-sm text-destructive">
            <span>{t("calculations.conflict")}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={adopting || dirty || saving || !!editing}
              onClick={async () => {
                if (!window.confirm(t("calculations.confirmCloud"))) return;
                setAdopting(true);
                setEditError(null);
                try {
                  const { memo: remote } = await repository.adoptCloudMemo(memo.id);
                  await onSaved(remote);
                } catch (error) {
                  setEditError(String(error));
                } finally {
                  setAdopting(false);
                }
              }}
            >
              {t("calculations.adoptCloud")}
            </Button>
          </div>
        )}
        {desktopConflict.error && <p role="alert" className="break-words px-3 py-1 text-sm text-destructive">{desktopConflict.error.message}</p>}
        {editError && <p role="alert" className="break-words px-3 py-1 text-sm text-destructive">{editError}</p>}
        {ghostRow.hiddenCreatedRecordId && document.records.some((row) => row.id === ghostRow.hiddenCreatedRecordId) && (
          <div role="status" className="flex flex-wrap items-center gap-2 border-b border-[var(--workspace-divider)] bg-[var(--workspace-memo-list)]/70 px-4 py-1.5 text-xs text-slate-600">
            <span>{t("structuredTable.ghostRow.hiddenByFilter")}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => {
                setDetailRecordId(ghostRow.hiddenCreatedRecordId);
                ghostRow.dismissHiddenNotice();
              }}
            >
              {t("structuredTable.ghostRow.openRecord")}
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="ml-auto size-6"
                  aria-label={t("common.close")}
                  onClick={ghostRow.dismissHiddenNotice}
                >
                  <X className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("common.close")}</TooltipContent>
            </Tooltip>
          </div>
        )}
        <TableFormDialog
          memoId={memo.id}
          memoTitle={title}
          fields={tableFormFields(document)}
          open={formOpen}
          onOpenChange={setFormOpen}
        />
        {!readOnly && (
          <TableImportCsvDialog
            document={document}
            open={importCsvOpen}
            onOpenChange={setImportCsvOpen}
            onImport={(prepared) => editRecord((table) => importCsvRowsIntoTable(table, prepared))}
          />
        )}
        {!readOnly && (
          <TableCalculations
            key={memo.id}
            document={document}
            open={automationOpen}
            onOpenChange={setAutomationOpen}
            hideTrigger
            commit={next => commitDefinition(withActivity(next, true), activeView.id)}
          />
        )}
        <TableSearchPattern.Provider value={highlight}>
        <div data-table-workspace="" ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
          {activeView.layout?.type === "board" || activeView.layout?.type === "calendar" ? (
            <TableLayout
              onActivity={setActivityRow}
              key={activeView.id}
              layout={activeView.layout}
              fields={document.fields}
              viewColumns={activeView.columns}
              records={visibleRecords}
              readOnly={readOnly || Object.hasOwn(document.computed ?? {}, activeView.layout.fieldId)}
              onMove={(id, value) => editRecord(table => updateTableCell(
                table,
                id,
                (activeView.layout as Extract<TableViewLayout, { type: "board" | "calendar" }>).fieldId,
                value,
              ))}
              onCreateOption={columnActions.addOptionToField}
              onAddRecordInLane={!recordLimitReached ? (value) => {
                const newId = createTableId("rec");
                const fieldId = (activeView.layout as Extract<TableViewLayout, { type: "board" | "calendar" }>).fieldId;
                if (editRecord((table) => addTableRecord(table, newId, value ? { [fieldId]: value } : {}))) {
                  setDetailRecordId(newId);
                }
              } : undefined}
              onOpenRecord={setDetailRecordId}
              onOpenPage={onOpenPage ? (recordId) => { void openPage(recordId); } : undefined}
              openingRecordId={opening}
            />
          ) : activeView.layout?.type === "gallery" ? (
            <TableGalleryView
              key={activeView.id}
              layout={activeView.layout}
              fields={document.fields}
              viewColumns={activeView.columns}
              records={visibleRecords}
              readOnly={readOnly}
              onActivity={setActivityRow}
              onUpdateLayout={(nextLayout) => {
                const next = views.map(view => view.id === activeView.id ? { ...view, layout: nextLayout } : view);
                void commitDefinition(saveTableViews(document, next), activeView.id).catch(error => setEditError(String(error)));
              }}
              onAddCoverField={document.fields.length < TABLE_FIELD_LIMIT ? columnActions.addCoverFieldForGallery : undefined}
              onUploadCover={columnActions.uploadGalleryCover}
              uploadingRecordId={columnActions.uploadingCoverRecordId}
              onOpenRecord={setDetailRecordId}
              onOpenPage={onOpenPage ? (recordId) => { void openPage(recordId); } : undefined}
              onAddRecord={!readOnly && !recordLimitReached ? addRecordAndOpenDetail : undefined}
              openingRecordId={opening}
            />
          ) : activeView.layout?.type === "list" ? (
            <TableListView
              key={activeView.id}
              fields={document.fields}
              viewColumns={activeView.columns}
              records={visibleRecords}
              readOnly={readOnly}
              onActivity={setActivityRow}
              onEnableRowPages={columnActions.enableRowPagesFromList}
              onOpenRecord={setDetailRecordId}
              onOpenPage={onOpenPage ? (recordId) => { void openPage(recordId); } : undefined}
              onAddRecord={!readOnly && !recordLimitReached ? addRecordAndOpenDetail : undefined}
              openingRecordId={opening}
            />
          ) : activeView.layout?.type === "chart" ? (
            <TableChartView
              key={activeView.id}
              layout={activeView.layout}
              fields={document.fields}
              records={visibleRecords}
              readOnly={readOnly}
              onUpdateLayout={(nextLayout) => {
                const next = views.map(view => view.id === activeView.id ? { ...view, layout: nextLayout } : view);
                void commitDefinition(saveTableViews(document, next), activeView.id).catch(error => setEditError(String(error)));
              }}
              onAddNumberField={document.fields.length < TABLE_FIELD_LIMIT ? columnActions.addNumberFieldForChart : undefined}
            />
          ) : (
            <TableGridView
              memoId={memo.id}
              document={document}
              activeView={activeView}
              rows={visibleRecords}
              columns={columns}
              gridFields={gridFields}
              boundFields={boundFields}
              readOnly={readOnly}
              recordLimitReached={recordLimitReached}
              scrollRef={scrollRef}
              editingRecordId={editing?.recordId}
              editingFieldId={editing?.fieldId}
              inspectingRecordId={inspecting?.recordId}
              selectedIds={selection.activeSelectedIds}
              onToggleSelect={selection.toggleSelectRecord}
              onToggleSelectAll={selection.toggleSelectAllVisible}
              onMoveColumn={columnActions.moveColumn}
              onResizeColumn={(fieldId, width) => {
                void columnActions.editColumns((items) => {
                  const idx = items.findIndex((item) => item.fieldId === fieldId);
                  if (idx >= 0) items[idx] = { ...items[idx]!, width };
                });
              }}
              onColumnAction={(action, field, index) => { void columnActions.runColumnAction(action, field, index).catch(error => setEditError(String(error))); }}
              onChangeSummary={columnActions.updateColumnSummary}
              onReorderRow={(sourceId, targetId, after) => editRecord((table) => reorderTableRecord(table, sourceId, targetId, after))}
              onOpenDetail={setDetailRecordId}
              onInsertAbove={(recordId) => insertAdjacentRecord(recordId, false)}
              onInsertBelow={(recordId) => insertAdjacentRecord(recordId, true)}
              onAddInGroup={(fieldId, seedValue) => {
                const newId = createTableId("rec");
                if (editRecord((table) => addTableRecord(table, newId, seedValue !== undefined ? { [fieldId]: seedValue } : {}))) {
                  setDetailRecordId(newId);
                }
              }}
              onDuplicate={duplicateOneRecord}
              onActivity={setActivityRow}
              onDelete={deleteOneRecord}
              onCellKeyDown={handleTableCellTab}
              onReachBottom={hasMoreRemoteRecords && !loadingMoreRecords ? loadMoreRemoteRecords : undefined}
              renderHeader={(field) => <TableFieldHeader pageNotebook={{ ...pageNotebook, options: notebookOptions }} document={document} field={field} readOnly={readOnly} commit={columnActions.commitField} />}
              renderAddFieldHeader={!readOnly ? () => <TableFieldHeader document={document} readOnly={readOnly} commit={columnActions.commitField} iconOnly /> : undefined}
              renderResizeHandle={(field, width, preview, commit) => (
                <ColumnResizeHandle key={memo.id} name={field.name} width={width} preview={preview} commit={commit} />
              )}
              renderCell={(field, row) =>
                field.page && onOpenPage && !readOnly && !(editing?.fieldId === field.id && editing.recordId === row.id) ? (
                  <TablePageTitleCell
                    field={field}
                    record={row}
                    isFirstColumn={gridFields[0]?.id === field.id}
                    opening={opening}
                    onOpenPage={(recordId) => { void openPage(recordId); }}
                    onStartEditTitle={(cell, initialValue) => {
                      editingRef.current = cell;
                      draftRef.current = initialValue;
                      setEditing(cell);
                    }}
                  />
                ) : renderRecordCell(field, row)
              }
              renderGhostRow={ghostRow.showGhostRow ? ({ showLeadColumn, leadSticky, sticky }) => (
                <TableGhostRow
                  memoId={memo.id}
                  document={document}
                  gridFields={gridFields}
                  showLeadColumn={showLeadColumn}
                  leadSticky={leadSticky}
                  sticky={sticky}
                  repository={repository}
                  editingFieldId={editing?.recordId === GHOST_ROW_RECORD_ID ? editing.fieldId : null}
                  generation={ghostRow.generation}
                  uploadStates={ghostRow.uploadStates}
                  onStartEdit={ghostRow.startEdit}
                  onCancelEdit={ghostRow.cancelEdit}
                  onDraft={(value) => { draftRef.current = value; }}
                  onCommitText={ghostRow.commitTextValue}
                  onPromote={(field, value) => { ghostRow.promote(field, value); }}
                  onCreateOption={columnActions.addOptionToField}
                  onAddAttachment={ghostRow.addAttachment}
                  onUploadedAttachment={(resourceId) => pendingUploadIdsRef.current.add(resourceId)}
                  onAttachmentUploadState={ghostRow.setAttachmentUploadState}
                  onCellKeyDown={ghostRow.handleCellKeyDown}
                />
              ) : undefined}
              pendingFocusCell={ghostRow.pendingFocusCell}
              onClearPendingFocus={ghostRow.clearPendingFocus}
            />
          )}
          {visibleRecords.length === 0 && activeView.layout?.type !== "chart" && (filtered || !hasInlineCreateSurface) ? (
            <p className="px-4 py-8 text-sm text-slate-500">{filtered ? t("structuredTable.noMatches") : t("structuredTable.empty")}</p>
          ) : null}
        </div>
        </TableSearchPattern.Provider>
        {assistantLauncher}
      </div>
      {assistantSidebar}
    </div>
  );
};

export default TableEditorPane;
