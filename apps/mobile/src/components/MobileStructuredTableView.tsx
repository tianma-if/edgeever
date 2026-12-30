import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import {
  addTableRecord,
  applyTableView,
  buildTableDocumentMarkdown,
  createTableId,
  duplicateTableRecord,
  filterTableRecordsBySearch,
  getTableViews,
  markdownToDoc,
  parseTableDocument,
  removeTableRecord,
  TABLE_RECORD_LIMIT,
  tableDisplayRecord,
  updateTableCell,
  updateTableCells,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableQueryPage,
  type TableQueryRequest,
  type TableRecord,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import {
  ChevronDown,
  FileSpreadsheet,
  Grid,
  LayoutTemplate,
  List,
  Plus,
  Search,
  X,
} from "./icons";
import { MobileStructuredTableGrid } from "./MobileStructuredTableGrid";
import {
  MobileStructuredTableBoardView,
  MobileStructuredTableGalleryView,
  MobileStructuredTableListView,
  MobileTableViewPickerModal,
} from "./MobileStructuredTableViews";
import { MobileTableRecordModal, type MobileTableLabels } from "./MobileTableRecordModal";
import {
  resolveDefaultMobileDisplayMode,
  resolveGroupedSections,
  resolveMobileTableTheme,
  resolveOrderedModalFields,
  type MobileTableDisplayMode,
} from "../lib/mobile-structured-table";

const resolveMobileTableCopy = (locale: string) => {
  const isZh = locale.toLowerCase().startsWith("zh");
  return {
    defaultView: isZh ? "默认视图" : "Default",
    untitled: isZh ? "未命名记录" : "Untitled",
    searchPlaceholder: isZh ? "搜索记录…" : "Search records…",
    empty: isZh ? "暂无记录" : "No records yet",
    noMatches: isZh ? "没有匹配的记录" : "No matching records",
    historyLocked: isZh ? "此表格包含未同步的完整属性历史，移动端暂为只读。" : "Full property history is not loaded; read-only on mobile.",
    uncategorized: isZh ? "未分组" : "Uncategorized",
    switchView: isZh ? "切换视图" : "Switch view",
    layoutGrid: isZh ? "表格视图" : "Table view",
    layoutList: isZh ? "列表视图" : "List view",
    layoutBoard: isZh ? "看板视图" : "Board view",
    layoutGallery: isZh ? "画廊视图" : "Gallery view",
    layoutCalendar: isZh ? "日历视图（移动端按表格查看）" : "Calendar view (table on mobile)",
    layoutChart: isZh ? "图表视图（移动端按表格查看）" : "Chart view (table on mobile)",
    addInLane: isZh ? "新增" : "Add",
    noLaneRecords: isZh ? "暂无记录" : "No records",
    loadMore: (remaining: number) => (isZh ? `显示更多（剩余 ${remaining} 条）` : `Show more (${remaining} left)`),
    recordCount: (visible: number, total: number) => (visible === total ? `${total}` : `${visible}/${total}`),
    modal: {
      addRecord: isZh ? "新增记录" : "Add record",
      editRecord: isZh ? "记录详情" : "Record details",
      save: isZh ? "保存" : "Save",
      cancel: isZh ? "取消" : "Cancel",
      delete: isZh ? "删除" : "Delete",
      duplicate: isZh ? "复制记录" : "Duplicate",
      deleteConfirmTitle: isZh ? "删除记录" : "Delete record",
      deleteConfirmBody: isZh ? "确定删除这条记录吗？" : "Delete this record?",
      unsavedTitle: isZh ? "放弃未保存修改？" : "Discard unsaved changes?",
      unsavedBody: isZh ? "当前记录有未保存的编辑内容。" : "This record has unsaved edits.",
      discard: isZh ? "放弃" : "Discard",
      today: isZh ? "今天" : "Today",
      now: isZh ? "此刻" : "Now",
      clear: isZh ? "清空" : "Clear",
      formulaReadOnly: isZh ? "公式" : "Formula",
      attachmentReadOnly: isZh ? "请在 Web 或桌面端管理附件" : "Manage attachments on Web or Desktop",
      attachmentOriginalTime: (time: string) => (isZh ? `原件时间：${time}` : `Original: ${time}`),
      untitled: isZh ? "未命名记录" : "Untitled",
    } satisfies MobileTableLabels,
  };
};

export function MobileStructuredTableView({
  memoId,
  contentMarkdown,
  totalRecordCount,
  sharedTableRevision,
  readOnly: locked,
  resolvedTheme,
  resolvedLocale,
  onPersist,
  onQueryTablePage,
  onPersistOperations,
}: {
  memoId?: string;
  contentMarkdown: string;
  totalRecordCount?: number;
  sharedTableRevision?: number | null;
  readOnly: boolean;
  resolvedTheme: "light" | "dark";
  resolvedLocale: string;
  onPersist: (payload: { contentMarkdown: string; contentJson: TiptapDoc }) => Promise<void>;
  onQueryTablePage?: (payload: TableQueryRequest) => Promise<TableQueryPage>;
  onPersistOperations?: (operations: Array<
    | { op: "add_record"; recordId: string; cells: Record<string, unknown> }
    | { op: "update_record"; recordId: string; cells: Record<string, unknown> }
    | { op: "remove_record"; recordId: string }
  >) => Promise<void>;
}) {
  const isDark = resolvedTheme === "dark";
  const theme = useMemo(() => resolveMobileTableTheme(isDark), [isDark]);
  const copy = useMemo(() => resolveMobileTableCopy(resolvedLocale), [resolvedLocale]);
  const parsedDocument = useMemo(() => parseTableDocument(contentMarkdown), [contentMarkdown]);
  const [remoteExtraRecords, setRemoteExtraRecords] = useState<TableRecord[]>([]);
  const [remoteServerCount, setRemoteServerCount] = useState<number | null>(null);
  const [loadingMoreRemote, setLoadingMoreRemote] = useState(false);
  const remotePagingRef = useRef<{
    cursor: string | null;
    revision?: number;
    exhausted: boolean;
    loading: boolean;
  }>({ cursor: null, revision: sharedTableRevision ?? undefined, exhausted: false, loading: false });

  useEffect(() => {
    setRemoteExtraRecords([]);
    setRemoteServerCount(totalRecordCount ?? null);
    remotePagingRef.current = {
      cursor: null,
      revision: sharedTableRevision ?? undefined,
      exhausted: false,
      loading: false,
    };
  }, [memoId, contentMarkdown, sharedTableRevision, totalRecordCount]);

  const document = useMemo(() => {
    if (!parsedDocument) return null;
    if (!remoteExtraRecords.length) return parsedDocument;
    const seen = new Set(parsedDocument.records.map((r) => r.id));
    const additions = remoteExtraRecords.filter((r) => !seen.has(r.id));
    return additions.length
      ? { ...parsedDocument, records: [...parsedDocument.records, ...additions] }
      : parsedDocument;
  }, [parsedDocument, remoteExtraRecords]);

  const effectiveTotalRecords = document
    ? Math.max(document.records.length, remoteServerCount ?? totalRecordCount ?? 0)
    : 0;
  const hasMoreRemoteRecords = Boolean(
    onQueryTablePage &&
      sharedTableRevision != null &&
      !remotePagingRef.current.exhausted &&
      effectiveTotalRecords > (document?.records.length ?? 0),
  );

  const loadMoreRemoteRecords = useCallback(async () => {
    if (!onQueryTablePage || sharedTableRevision == null) return;
    const state = remotePagingRef.current;
    if (state.loading || state.exhausted) return;
    state.loading = true;
    setLoadingMoreRemote(true);
    try {
      const page = await onQueryTablePage({
        view: { match: "all", filters: [], sorts: [] },
        ...(state.revision !== undefined ? { revision: state.revision } : {}),
        ...(state.cursor ? { cursor: state.cursor } : {}),
        includeTotal: false,
      });
      state.revision = page.revision;
      state.cursor = page.next;
      state.exhausted = page.next === null;
      setRemoteServerCount(page.sourceRowCount);
      if (page.records.length > 0) {
        setRemoteExtraRecords((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...page.records.filter((r) => !seen.has(r.id))];
        });
      }
    } finally {
      state.loading = false;
      setLoadingMoreRemote(false);
    }
  }, [onQueryTablePage, sharedTableRevision]);

  useEffect(() => {
    if (
      onQueryTablePage &&
      sharedTableRevision != null &&
      (parsedDocument?.records.length ?? 0) === 0 &&
      (totalRecordCount ?? 0) > 0 &&
      remoteExtraRecords.length === 0
    ) {
      void loadMoreRemoteRecords();
    }
  }, [loadMoreRemoteRecords, onQueryTablePage, parsedDocument?.records.length, remoteExtraRecords.length, sharedTableRevision, totalRecordCount]);

  const views = useMemo(() => (document ? getTableViews(document) : []), [document]);

  const [selectedViewId, setSelectedViewId] = useState<string | null>(null);
  const [displayModeOverrides, setDisplayModeOverrides] = useState<Record<string, MobileTableDisplayMode>>({});
  const [viewPickerOpen, setViewPickerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [modalState, setModalState] = useState<{
    open: boolean;
    recordId: string | null;
    initialValues: Record<string, TableCellValue> | null;
  }>({ open: false, recordId: null, initialValues: null });
  const [error, setError] = useState<string | null>(null);

  const activeView = views.find((v) => v.id === selectedViewId) ?? views[0];
  const partialHistory = Boolean(document && document.historyRef !== undefined && !document.history);
  const readOnly = locked || partialHistory;

  const visibleRecords = useMemo(() => {
    if (!document || !activeView) return [];
    const displayRows = document.computed
      ? document.records.map((row) => tableDisplayRecord(document, row))
      : document.records;
    const viewed = applyTableView(document, displayRows, activeView);
    return searchQuery.trim() ? filterTableRecordsBySearch(document.fields, viewed, searchQuery) : viewed;
  }, [activeView, document, searchQuery]);

  const groupedSections = useMemo(() => {
    if (!document || !activeView) return null;
    return resolveGroupedSections(document, activeView, visibleRecords);
  }, [activeView, document, visibleRecords]);

  const orderedModalFields = useMemo(
    () => (document ? resolveOrderedModalFields(document.fields, activeView) : []),
    [activeView, document],
  );

  if (!document || !activeView) return null;

  const defaultMode = resolveDefaultMobileDisplayMode(activeView);
  const displayMode = displayModeOverrides[activeView.id] ?? defaultMode;
  const recordLimitReached = effectiveTotalRecords >= TABLE_RECORD_LIMIT;

  const modeCycle: MobileTableDisplayMode[] =
    defaultMode === "board" || defaultMode === "gallery"
      ? [defaultMode, "grid", "list"]
      : ["grid", "list"];

  const cycleDisplayMode = () => {
    const idx = modeCycle.indexOf(displayMode);
    const next = modeCycle[(idx + 1) % modeCycle.length] ?? "grid";
    setDisplayModeOverrides((prev) => ({ ...prev, [activeView.id]: next }));
  };

  const commitDocument = async (next: TableDocument) => {
    setError(null);
    try {
      const { fallback, markdown } = buildTableDocumentMarkdown(next);
      await onPersist({ contentMarkdown: markdown, contentJson: markdownToDoc(fallback) });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      throw reason;
    }
  };

  const useServerOps = Boolean(onPersistOperations && sharedTableRevision != null && effectiveTotalRecords > 2000);

  const handleToggleCheckbox = async (record: TableRecord, field: TableField) => {
    if (readOnly) return;
    const raw = document.records.find((row) => row.id === record.id);
    if (!raw) return;
    const nextVal = raw.cells[field.id] !== true;
    if (useServerOps && onPersistOperations) {
      setError(null);
      await onPersistOperations([{ op: "update_record", recordId: record.id, cells: { [field.id]: nextVal } }]);
      return;
    }
    await commitDocument(updateTableCell(document, record.id, field.id, nextVal));
  };

  const handleSaveRecord = async (values: Record<string, TableCellValue>, recordId: string | null) => {
    if (useServerOps && onPersistOperations) {
      setError(null);
      if (recordId) {
        await onPersistOperations([{ op: "update_record", recordId, cells: values }]);
      } else {
        await onPersistOperations([{ op: "add_record", recordId: createTableId("rec"), cells: values }]);
      }
      return;
    }
    const next = recordId
      ? updateTableCells(document, recordId, values)
      : addTableRecord(document, createTableId("rec"), values);
    await commitDocument(next);
  };

  const handleDuplicate = async (recordId: string) => {
    if (useServerOps && onPersistOperations) {
      const source = document.records.find((row) => row.id === recordId);
      if (!source) return;
      const cells: Record<string, unknown> = {};
      for (const field of document.fields) {
        if (document.computed && Object.hasOwn(document.computed, field.id)) continue;
        if (field.type === "attachment") continue;
        if (Object.hasOwn(source.cells, field.id)) cells[field.id] = source.cells[field.id];
      }
      setError(null);
      await onPersistOperations([{ op: "add_record", recordId: createTableId("rec"), cells }]);
      return;
    }
    await commitDocument(duplicateTableRecord(document, recordId));
  };

  const handleDelete = async (recordId: string) => {
    if (useServerOps && onPersistOperations) {
      setError(null);
      await onPersistOperations([{ op: "remove_record", recordId }]);
      return;
    }
    await commitDocument(removeTableRecord(document, recordId));
  };

  const editingRecord = modalState.recordId
    ? document.records.find((row) => row.id === modalState.recordId) ?? null
    : null;
  const editingVisibleIndex = modalState.recordId
    ? visibleRecords.findIndex((row) => row.id === modalState.recordId)
    : -1;

  const handleNavigateRecord = (delta: -1 | 1) => {
    if (editingVisibleIndex < 0) return;
    const nextRecord = visibleRecords[editingVisibleIndex + delta];
    if (!nextRecord) return;
    setModalState({ open: true, recordId: nextRecord.id, initialValues: null });
  };

  const ModeIcon =
    displayMode === "grid"
      ? FileSpreadsheet
      : displayMode === "list"
        ? List
        : displayMode === "board"
          ? LayoutTemplate
          : Grid;

  return (
    <View style={[styles.root, { backgroundColor: theme.canvasBg }]}>
      {/* Compact Feishu-style single-row toolbar */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: theme.surfaceBg, borderBottomColor: theme.borderColor },
        ]}
      >
        <Pressable
          disabled={views.length <= 1}
          hitSlop={8}
          onPress={() => setViewPickerOpen(true)}
          style={[
            styles.viewTrigger,
            { backgroundColor: theme.controlBg },
          ]}
        >
          <ModeIcon color={theme.textColor} size={14} />
          <Text style={[styles.viewTriggerName, { color: theme.textColor }]} numberOfLines={1}>
            {activeView.name || copy.defaultView}
          </Text>
          <Text style={[styles.viewTriggerCount, { color: theme.mutedColor }]}>
            {copy.recordCount(visibleRecords.length, effectiveTotalRecords)}
          </Text>
          {views.length > 1 ? <ChevronDown color={theme.mutedColor} size={14} /> : null}
        </Pressable>

        <View style={styles.topActions}>
          <Pressable
            onPress={cycleDisplayMode}
            hitSlop={8}
            style={[styles.iconActionBtn, { backgroundColor: theme.controlBg }]}
          >
            {displayMode === "grid" ? (
              <List color={theme.textColor} size={15} />
            ) : displayMode === "list" ? (
              defaultMode === "board" ? (
                <LayoutTemplate color={theme.textColor} size={15} />
              ) : defaultMode === "gallery" ? (
                <Grid color={theme.textColor} size={15} />
              ) : (
                <FileSpreadsheet color={theme.textColor} size={15} />
              )
            ) : (
              <FileSpreadsheet color={theme.textColor} size={15} />
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              setSearchOpen((prev) => {
                if (prev) setSearchQuery("");
                return !prev;
              });
            }}
            hitSlop={8}
            style={[
              styles.iconActionBtn,
              {
                backgroundColor: searchOpen || searchQuery ? theme.controlActiveBg : theme.controlBg,
              },
            ]}
          >
            <Search
              color={searchOpen || searchQuery ? theme.controlActiveText : theme.textColor}
              size={15}
            />
          </Pressable>
        </View>
      </View>

      {searchOpen || searchQuery ? (
        <View
          style={[
            styles.searchBarRow,
            { backgroundColor: theme.surfaceBg, borderBottomColor: theme.borderColor },
          ]}
        >
          <View style={[styles.searchBox, { backgroundColor: theme.controlBg }]}>
            <Search color={theme.mutedColor} size={14} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus={searchOpen && !searchQuery}
              placeholder={copy.searchPlaceholder}
              placeholderTextColor={theme.mutedColor}
              selectionColor={theme.textColor}
              style={[styles.searchInput, { color: theme.textColor }]}
            />
            {searchQuery ? (
              <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
                <X color={theme.mutedColor} size={14} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {partialHistory ? (
        <Text style={[styles.noticeText, { color: theme.mutedColor, backgroundColor: theme.surfaceBg }]}>
          {copy.historyLocked}
        </Text>
      ) : null}
      {error ? (
        <Text style={[styles.errorText, { color: theme.dangerColor, backgroundColor: theme.surfaceBg }]}>
          {error}
        </Text>
      ) : null}

      {/* Main data viewport */}
      {visibleRecords.length === 0 && displayMode !== "board" ? (
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyText, { color: theme.mutedColor }]}>
            {searchQuery.trim() || activeView.filters.length > 0 ? copy.noMatches : copy.empty}
          </Text>
        </View>
      ) : displayMode === "board" ? (
        <MobileStructuredTableBoardView
          document={document}
          view={activeView}
          records={visibleRecords}
          readOnly={readOnly}
          recordLimitReached={recordLimitReached}
          theme={theme}
          copy={copy}
          onSelectRecord={(recordId) => setModalState({ open: true, recordId, initialValues: null })}
          onAddInLane={(prefill) => setModalState({ open: true, recordId: null, initialValues: prefill })}
        />
      ) : displayMode === "gallery" ? (
        <MobileStructuredTableGalleryView
          document={document}
          view={activeView}
          records={visibleRecords}
          theme={theme}
          copy={copy}
          onSelectRecord={(recordId) => setModalState({ open: true, recordId, initialValues: null })}
        />
      ) : displayMode === "list" ? (
        <MobileStructuredTableListView
          document={document}
          view={activeView}
          records={visibleRecords}
          sections={groupedSections}
          readOnly={readOnly}
          theme={theme}
          copy={copy}
          onSelectRecord={(recordId) => setModalState({ open: true, recordId, initialValues: null })}
          onToggleCheckbox={handleToggleCheckbox}
        />
      ) : (
        <MobileStructuredTableGrid
          document={document}
          view={activeView}
          records={visibleRecords}
          sections={groupedSections}
          readOnly={readOnly}
          theme={theme}
          copy={{
            untitled: copy.modal.untitled,
            uncategorized: copy.uncategorized,
            loadMore: copy.loadMore,
          }}
          onSelectRecord={(recordId) => setModalState({ open: true, recordId, initialValues: null })}
          onToggleCheckbox={handleToggleCheckbox}
        />
      )}

      {hasMoreRemoteRecords ? (
        <Pressable
          disabled={loadingMoreRemote}
          onPress={() => void loadMoreRemoteRecords()}
          style={[styles.remoteLoadMoreBar, { backgroundColor: theme.surfaceBg, borderTopColor: theme.borderColor }]}
        >
          <Text style={[styles.remoteLoadMoreText, { color: theme.textColor }]}>
            {copy.loadMore(Math.max(0, effectiveTotalRecords - document.records.length))}
          </Text>
        </Pressable>
      ) : null}

      {/* Floating Add Record button in neutral charcoal (brand green reserved for New Memo only) */}
      {!readOnly && !recordLimitReached ? (
        <Pressable
          onPress={() => setModalState({ open: true, recordId: null, initialValues: null })}
          style={({ pressed }) => [
            styles.fab,
            { backgroundColor: theme.fabBg, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Plus color={theme.fabIcon} size={22} />
        </Pressable>
      ) : null}

      <MobileTableViewPickerModal
        visible={viewPickerOpen}
        views={views}
        activeViewId={activeView.id}
        theme={theme}
        copy={copy}
        onSelect={(viewId) => setSelectedViewId(viewId)}
        onClose={() => setViewPickerOpen(false)}
      />

      <MobileTableRecordModal
        visible={modalState.open}
        document={document}
        orderedFields={orderedModalFields}
        record={editingRecord}
        initialValues={modalState.initialValues}
        recordIndex={editingVisibleIndex >= 0 ? editingVisibleIndex : undefined}
        recordTotal={visibleRecords.length}
        readOnly={readOnly}
        canDuplicate={!recordLimitReached}
        isDark={isDark}
        labels={copy.modal}
        onClose={() => setModalState({ open: false, recordId: null, initialValues: null })}
        onNavigateRecord={editingVisibleIndex >= 0 ? handleNavigateRecord : undefined}
        onSave={handleSaveRecord}
        onDuplicate={handleDuplicate}
        onDelete={handleDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, position: "relative" },
  topBar: {
    height: 44,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  viewTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 8,
    maxWidth: "70%",
  },
  viewTriggerName: {
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
  },
  viewTriggerCount: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconActionBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBarRow: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 34,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  noticeText: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    fontSize: 11,
  },
  errorText: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    fontSize: 12,
  },
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 14,
  },
  fab: {
    position: "absolute",
    right: 16,
    bottom: 20,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
    shadowColor: "#000000",
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  remoteLoadMoreBar: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  remoteLoadMoreText: {
    fontSize: 12,
    fontWeight: "500",
  },
});
