import "../styles/table-row-height.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Redo2, RefreshCw, Sparkles, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  addTableRecord,
  createTableId,
  duplicateTableRecord,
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
import { TableGridView } from "./TableGridView";
import { TeableCanvasTableGrid } from "./TeableCanvasTableGrid";
import { useTableSelectionMode } from "@/components/useTableSelectionMode";
import { TableBatchBar } from "@/components/TableBatchBar";
import { TableAutomationButton } from "@/components/TableAutomationButton";
import { TableHeaderMoreMenu } from "@/components/TableHeaderMoreMenu";
import { TableRecordDetailDialog } from "@/components/TableRecordDetailDialog";
import { attachmentItems, ColumnResizeHandle } from "@/components/TableAttachmentCell";
import { TableHistoryDialog } from "./TableHistoryDialog";
import { TableCalculations } from "@/components/TableCalculations";
import { displayTableCell, TableFieldHeader } from "./TableFieldEditor";
import { handleTableCellTab, TablePageTitleCell, TableRecordCell, type EditingCell } from "./TableRecordCell";
import { attachmentUploadKey, markdownForTable, useTablePersistence } from "./useTablePersistence";
import { useTableColumnActions } from "./useTableColumnActions";
import { useTableViewState } from "./useTableViewState";
import { TableFieldPopover, type FieldAnchor } from "./TableFieldPopover";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AI_ASSISTANT_LAUNCHER_POSITION } from "@/lib/ai-assistant-launcher";
import { api } from "@/lib/api";
import { formatShortcutBinding, getNotebookMoveOptions, type ShortcutSettings } from "@/lib/app-helpers";
import { isLocalMemoId } from "@/lib/local-mirror";
import { buildViewFilterSeedCells } from "@/lib/table-ghost-row";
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
    saveError,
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
    onRefreshResetRef,
    pendingUploadIdsRef,
    attachmentUploads,
    setAttachmentUploads,
  } = persistence;

  const [inspecting, setInspecting] = useState<EditingCell | null>(null);
  const [activityRow, setActivityRow] = useState<string | null>(null);
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [automationOpen, setAutomationOpen] = useState(false);
  const [creation, setCreation] = useState<{ anchor: FieldAnchor; insert?: { id: string; after: boolean } }>();
  const addFieldOpen = !!creation;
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
    if (readOnly || formOpen || automationOpen || addFieldOpen) return;
    setAiSidebarOpen(true);
    if (dirty) saveRef.current();
  }, [addFieldOpen, aiAssistantOpenToken, automationOpen, dirty, formOpen, readOnly, saveRef, setAiSidebarOpen]);

  useEffect(() => {
    setInspecting(null);
    setDetailRecordId(null);
    setAutomationOpen(false);
    setCreation(undefined);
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

  const selection = useTableSelectionMode({
    memoId: memo.id,
    readOnly,
    document,
    activeView,
    visibleRecords,
    editingRef,
    escapeBlocked: Boolean(inspecting || detailRecordId || activityRow || formOpen || automationOpen || addFieldOpen),
    editRecord,
    confirmDelete: (count) => window.confirm(t("structuredTable.batch.confirmDelete", { count })),
  });
  onRefreshResetRef.current = selection.clearSelection;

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
    setInsert: (insert, anchor) => setCreation({ anchor, insert }),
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

  const filtered = activeView.filters.length > 0 || searchQuery.trim().length > 0;
  const countLabel = filtered
    ? t("structuredTable.recordCountFiltered", { count: visibleRecords.length, total: document.records.length })
    : t("structuredTable.recordCount", { count: document.records.length });
  const saveLabel = saveError ? saveError : saving ? t("structuredTable.saving") : dirty ? t("structuredTable.unsaved") : !readOnly && document ? t("structuredTable.saved") : "";
  const recordLimitReached = document.records.length >= TABLE_RECORD_LIMIT;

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
    editRecord(table => {
      const seed = buildViewFilterSeedCells(table, activeView);
      const group = activeView.groupBy?.fieldId;
      const index = table.records.findIndex(row => row.id === anchorId);
      if (index < 0) return table;
      if (group && !Object.hasOwn(table.computed ?? {}, group)) seed[group] = table.records[index]!.cells[group] ?? null;
      return insertTableRecordAt(table, index + Number(after), createTableId("rec"), seed);
    });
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
  const hasInlineCreateSurface = !readOnly && !recordLimitReached &&
    (!activeView.layout || activeView.layout.type === "gallery" || activeView.layout.type === "list");

  return (
    <div className="relative flex h-full min-h-0 min-w-0 overflow-clip bg-transparent">
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <header className="shrink-0 bg-transparent">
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
                onError={setEditError}
              />
            </div>
          </div>
        </header>
        {creation && !readOnly && <TableFieldPopover document={document} anchor={creation.anchor}
          title={t(!creation.insert ? "structuredTable.addField" : creation.insert.after ? "structuredTable.columnMenu.insertRight" : "structuredTable.columnMenu.insertLeft")}
          close={() => setCreation(undefined)}
          commit={(next, formula) => creation.insert
            ? columnActions.placeField(next, creation.insert.id, creation.insert.after, formula)
            : columnActions.commitField(next, formula)} />}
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
              onAddField={anchor => setCreation({ anchor })}
              addFieldDisabled={document.fields.length >= TABLE_FIELD_LIMIT}
            />
          ) : undefined}
          toolbarActions={!readOnly ? (
            <TableAutomationButton
              count={document.rules?.length ?? 0}
              disabled={!document.fields.some((field) => !["attachment", "multiSelect"].includes(field.type))}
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
            writableFields={tableFormFields(document)}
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
        <TableFormDialog
          memoId={memo.id}
          memoTitle={title}
          fields={tableFormFields(document)}
          open={formOpen}
          onOpenChange={setFormOpen}
        />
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
          ) : import.meta.env.VITE_TABLE_RENDERER === "html" ? (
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
              onColumnAction={(action, field, index) => { void columnActions.runColumnAction(action, field, index, { x: window.innerWidth / 2, y: 100, width: 0, height: 0 }).catch(error => setEditError(String(error))); }}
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
              renderHeader={(field) => <TableFieldHeader document={document} field={field} readOnly={readOnly} commit={columnActions.commitField} />}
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
            />
          ) : (
            <TeableCanvasTableGrid
              onOpenPage={!readOnly && onOpenPage ? id => { void openPage(id); } : undefined}
              key={JSON.stringify([memo.id, activeView.id, activeView.groupBy, activeView.sorts, activeView.filters])}
              document={document}
              activeView={activeView}
              rows={visibleRecords}
              columns={columns}
              gridFields={gridFields}
              boundFields={boundFields}
              readOnly={readOnly}
              recordLimitReached={recordLimitReached}
              editRecord={editRecord}
              renderCell={renderRecordCell}
              selectedIds={selection.activeSelectedIds}
              selectRows={selection.setSelectedRecordIds}
              onInsertAbove={id => insertAdjacentRecord(id, false)}
              onInsertBelow={id => insertAdjacentRecord(id, true)}
              onDuplicate={duplicateOneRecord}
              onDelete={deleteOneRecord}
              onBatchDelete={selection.batchDeleteSelected}
              onActivity={setActivityRow}
              onBatchDuplicate={selection.batchDuplicateSelected}
              onFilter={filter => {
                const next = views.map(view => view.id === activeView.id
                  ? { ...view, filters: [...view.filters, filter] } : view);
                void commitDefinition(saveTableViews(document, next), activeView.id).catch(error => setEditError(String(error)));
              }}
              commit={columnActions.commitField}
              onMoveColumn={columnActions.moveColumn}
              onFreeze={count => void columnActions.editColumns(items => {
                for (const item of items) item.freezeEnd = item.fieldId === columns[count - 1]?.fieldId;
              })}
              onResizeColumn={(id, width) => void columnActions.editColumns(items => {
                const item = items.find(col => col.fieldId === id);
                if (item) item.width = width;
              })}
              onColumnAction={(action, field, index, anchor) => { void columnActions.runColumnAction(action, field, index, anchor).catch(error => setEditError(String(error))); }}
              onChangeSummary={columnActions.updateColumnSummary}
              onOpenDetail={setDetailRecordId}
              onAddField={anchor => setCreation({ anchor })}
              onGroupBy={columnActions.updateGroupBy}
              onAddRecord={addRecordAndOpenDetail}
              onAddInGroup={(fieldId, seedValue) => {
                const id = createTableId("rec");
                const seed = buildViewFilterSeedCells(document, activeView);
                if (editRecord(table => addTableRecord(table, id, { ...seed, [fieldId]: seedValue }))) setDetailRecordId(id);
              }}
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
