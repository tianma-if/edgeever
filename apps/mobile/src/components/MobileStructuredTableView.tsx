import { useMemo, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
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
  resolveTableSelectOptionColor,
  TABLE_RECORD_LIMIT,
  tableDisplayRecord,
  updateTableCell,
  updateTableCells,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
  type TableSelectColor,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import { CheckSquare, Plus, Search, Square, X } from "./icons";
import { MobileTableRecordModal, type MobileTableLabels } from "./MobileTableRecordModal";

const BADGE_COLORS: Record<TableSelectColor, { bg: string; fg: string; darkBg: string; darkFg: string }> = {
  blue: { bg: "#dbeafe", fg: "#1d4ed8", darkBg: "#1e3a5f", darkFg: "#93c5fd" },
  rose: { bg: "#ffe4e6", fg: "#be123c", darkBg: "#4c1d24", darkFg: "#fda4af" },
  purple: { bg: "#f3e8ff", fg: "#7e22ce", darkBg: "#3b1f5e", darkFg: "#d8b4fe" },
  amber: { bg: "#fef3c7", fg: "#b45309", darkBg: "#4d3514", darkFg: "#fcd34d" },
  orange: { bg: "#ffedd5", fg: "#c2410c", darkBg: "#522b14", darkFg: "#fdba74" },
  green: { bg: "#dcfce7", fg: "#15803d", darkBg: "#14452f", darkFg: "#86efac" },
  teal: { bg: "#ccfbf1", fg: "#0f766e", darkBg: "#134340", darkFg: "#5eead4" },
  pink: { bg: "#fce7f3", fg: "#be185d", darkBg: "#4d1d35", darkFg: "#f9a8d4" },
  gray: { bg: "#f1f5f9", fg: "#475569", darkBg: "#334155", darkFg: "#cbd5e1" },
};

const resolveMobileTableCopy = (locale: string) => {
  const isZh = locale.toLowerCase().startsWith("zh");
  return {
    defaultView: isZh ? "默认视图" : "Default",
    searchPlaceholder: isZh ? "搜索记录…" : "Search records…",
    addRecord: isZh ? "新增记录" : "Add record",
    empty: isZh ? "暂无记录" : "No records yet",
    noMatches: isZh ? "没有匹配的记录" : "No matching records",
    historyLocked: isZh ? "此表格包含未同步的完整属性历史，移动端暂为只读。" : "Full property history is not loaded; read-only on mobile.",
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
      today: isZh ? "今天" : "Today",
      now: isZh ? "此刻" : "Now",
      clear: isZh ? "清空" : "Clear",
      formulaReadOnly: isZh ? "公式" : "Formula",
      attachmentReadOnly: isZh ? "请在 Web 或桌面端管理附件" : "Manage attachments on Web or Desktop",
      untitled: isZh ? "未命名记录" : "Untitled",
    } satisfies MobileTableLabels,
  };
};

const formatCellInline = (field: TableField, value: TableCellValue | undefined): string => {
  if (value === null || value === undefined || value === "") return "";
  if (field.type === "attachment" && Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : item.filename)).filter(Boolean).join(", ");
  }
  if (field.type === "multiSelect" && Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string").join(", ");
  }
  if (field.type === "checkbox") return value === true ? "✓" : "";
  return String(value);
};

export function MobileStructuredTableView({
  contentMarkdown,
  readOnly: locked,
  resolvedTheme,
  resolvedLocale,
  onPersist,
}: {
  contentMarkdown: string;
  readOnly: boolean;
  resolvedTheme: "light" | "dark";
  resolvedLocale: string;
  onPersist: (payload: { contentMarkdown: string; contentJson: TiptapDoc }) => Promise<void>;
}) {
  const isDark = resolvedTheme === "dark";
  const copy = useMemo(() => resolveMobileTableCopy(resolvedLocale), [resolvedLocale]);
  const document = useMemo(() => parseTableDocument(contentMarkdown), [contentMarkdown]);
  const views = useMemo(() => (document ? getTableViews(document) : []), [document]);
  const [selectedViewId, setSelectedViewId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [modalState, setModalState] = useState<{ open: boolean; recordId: string | null }>({ open: false, recordId: null });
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

  if (!document || !activeView) return null;

  const titleField =
    document.fields.find((f) => f.page)
    ?? document.fields.find((f) => f.type === "text")
    ?? document.fields[0]!;
  const checkboxField = document.fields.find(
    (f) => f.type === "checkbox" && !Object.hasOwn(document.computed ?? {}, f.id),
  );
  const summaryFields = document.fields.filter(
    (f) => f.id !== titleField.id && f.id !== checkboxField?.id,
  );
  const recordLimitReached = document.records.length >= TABLE_RECORD_LIMIT;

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

  const handleToggleCheckbox = async (record: TableRecord) => {
    if (!checkboxField || readOnly) return;
    const raw = document.records.find((row) => row.id === record.id);
    if (!raw) return;
    const nextVal = raw.cells[checkboxField.id] !== true;
    await commitDocument(updateTableCell(document, record.id, checkboxField.id, nextVal));
  };

  const handleSaveRecord = async (values: Record<string, TableCellValue>, recordId: string | null) => {
    const next = recordId
      ? updateTableCells(document, recordId, values)
      : addTableRecord(document, createTableId("rec"), values);
    await commitDocument(next);
  };

  const handleDuplicate = async (recordId: string) => {
    await commitDocument(duplicateTableRecord(document, recordId));
  };

  const handleDelete = async (recordId: string) => {
    await commitDocument(removeTableRecord(document, recordId));
  };

  const bg = isDark ? "#0b1120" : "#f8fafc";
  const cardBg = isDark ? "#1e293b" : "#ffffff";
  const borderColor = isDark ? "#334155" : "#e2e8f0";
  const textColor = isDark ? "#f8fafc" : "#0f172a";
  const mutedColor = isDark ? "#94a3b8" : "#64748b";
  const editingRecord = modalState.recordId
    ? document.records.find((row) => row.id === modalState.recordId) ?? null
    : null;

  return (
    <View style={[styles.root, { backgroundColor: bg }]}>
      {views.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.viewTabs}>
          {views.map((view) => {
            const active = view.id === activeView.id;
            return (
              <Pressable
                key={view.id}
                onPress={() => setSelectedViewId(view.id)}
                style={[
                  styles.viewTab,
                  {
                    backgroundColor: active ? "#16a06e" : cardBg,
                    borderColor: active ? "#16a06e" : borderColor,
                  },
                ]}
              >
                <Text style={[styles.viewTabText, { color: active ? "#ffffff" : textColor }]}>
                  {view.name || copy.defaultView}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <View style={styles.toolbar}>
        <View style={[styles.searchBox, { backgroundColor: cardBg, borderColor }]}>
          <Search color={mutedColor} size={15} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={copy.searchPlaceholder}
            placeholderTextColor={mutedColor}
            style={[styles.searchInput, { color: textColor }]}
          />
          {searchQuery ? (
            <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
              <X color={mutedColor} size={14} />
            </Pressable>
          ) : null}
        </View>
        <Text style={[styles.countText, { color: mutedColor }]}>
          {copy.recordCount(visibleRecords.length, document.records.length)}
        </Text>
        {!readOnly && (
          <Pressable
            disabled={recordLimitReached}
            onPress={() => setModalState({ open: true, recordId: null })}
            style={[styles.addBtn, recordLimitReached && styles.disabledBtn]}
          >
            <Plus color="#ffffff" size={16} />
            <Text style={styles.addBtnText}>{copy.addRecord}</Text>
          </Pressable>
        )}
      </View>

      {partialHistory && (
        <Text style={[styles.noticeText, { color: mutedColor }]}>{copy.historyLocked}</Text>
      )}
      {error && <Text style={styles.errorText}>{error}</Text>}

      <FlatList
        data={visibleRecords}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={[styles.emptyText, { color: mutedColor }]}>
            {searchQuery.trim() || activeView.filters.length > 0 ? copy.noMatches : copy.empty}
          </Text>
        }
        renderItem={({ item }) => {
          const title = formatCellInline(titleField, item.cells[titleField.id]) || copy.modal.untitled;
          const isChecked = checkboxField ? item.cells[checkboxField.id] === true : false;
          return (
            <Pressable
              onPress={() => setModalState({ open: true, recordId: item.id })}
              style={[styles.card, { backgroundColor: cardBg, borderColor }]}
            >
              <View style={styles.cardHeader}>
                {checkboxField && (
                  <Pressable
                    disabled={readOnly}
                    hitSlop={8}
                    onPress={() => { void handleToggleCheckbox(item); }}
                    style={styles.checkboxHit}
                  >
                    {isChecked
                      ? <CheckSquare color="#16a06e" size={18} />
                      : <Square color={mutedColor} size={18} />}
                  </Pressable>
                )}
                <Text style={[styles.cardTitle, { color: textColor }]} numberOfLines={2}>
                  {title}
                </Text>
              </View>
              <View style={styles.cardMeta}>
                {summaryFields.slice(0, 6).map((field) => {
                  const val = item.cells[field.id];
                  if (field.type === "select" && typeof val === "string" && val.trim()) {
                    const color = resolveTableSelectOptionColor(field, val);
                    const palette = BADGE_COLORS[color];
                    return (
                      <View key={field.id} style={[styles.badge, { backgroundColor: isDark ? palette.darkBg : palette.bg }]}>
                        <Text style={[styles.badgeText, { color: isDark ? palette.darkFg : palette.fg }]}>{val}</Text>
                      </View>
                    );
                  }
                  if (field.type === "multiSelect" && Array.isArray(val) && val.length > 0) {
                    return (
                      <View key={field.id} style={styles.multiBadgeRow}>
                        {(val as string[]).slice(0, 4).map((tag) => {
                          const color = resolveTableSelectOptionColor(field, tag);
                          const palette = BADGE_COLORS[color];
                          return (
                            <View key={tag} style={[styles.badge, { backgroundColor: isDark ? palette.darkBg : palette.bg }]}>
                              <Text style={[styles.badgeText, { color: isDark ? palette.darkFg : palette.fg }]}>{tag}</Text>
                            </View>
                          );
                        })}
                      </View>
                    );
                  }
                  const text = formatCellInline(field, val);
                  if (!text) return null;
                  return (
                    <Text key={field.id} style={[styles.metaItem, { color: mutedColor }]} numberOfLines={1}>
                      {field.name}: {text}
                    </Text>
                  );
                })}
              </View>
            </Pressable>
          );
        }}
      />

      <MobileTableRecordModal
        visible={modalState.open}
        document={document}
        record={editingRecord}
        readOnly={readOnly}
        canDuplicate={!recordLimitReached}
        isDark={isDark}
        labels={copy.modal}
        onClose={() => setModalState({ open: false, recordId: null })}
        onSave={handleSaveRecord}
        onDuplicate={handleDuplicate}
        onDelete={handleDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  viewTabs: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4, gap: 8 },
  viewTab: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  viewTabText: { fontSize: 13, fontWeight: "500" },
  toolbar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10 },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 36,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  countText: { fontSize: 12, fontVariant: ["tabular-nums"] },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#16a06e",
    paddingHorizontal: 11,
    height: 36,
    borderRadius: 10,
  },
  disabledBtn: { opacity: 0.45 },
  addBtnText: { color: "#ffffff", fontSize: 13, fontWeight: "600" },
  noticeText: { paddingHorizontal: 14, paddingBottom: 6, fontSize: 12 },
  errorText: { paddingHorizontal: 14, paddingBottom: 6, fontSize: 12, color: "#ef4444" },
  listContent: { padding: 14, paddingTop: 4, gap: 10, paddingBottom: 32 },
  emptyText: { textAlign: "center", marginTop: 32, fontSize: 14 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  cardHeader: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  checkboxHit: { marginTop: 1 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: "600", lineHeight: 21 },
  cardMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  multiBadgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: "500" },
  metaItem: { fontSize: 12 },
});
