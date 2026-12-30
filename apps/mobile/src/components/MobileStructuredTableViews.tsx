import { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  resolveTableSelectOptionColor,
  type NamedTableView,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
} from "@edgeever/shared/mobile-native";
import {
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Grid,
  LayoutTemplate,
  List,
  Plus,
  Square,
  X,
} from "./icons";
import {
  buildMobileBoardLanes,
  formatCompactCellValue,
  resolveCompactListFields,
  resolveVisibleTableFields,
  TABLE_BADGE_COLORS,
  type MobileRecordSection,
  type MobileTableTheme,
} from "../lib/mobile-structured-table";

export type MobileViewsCopy = {
  defaultView: string;
  untitled: string;
  uncategorized: string;
  switchView: string;
  layoutGrid: string;
  layoutList: string;
  layoutBoard: string;
  layoutGallery: string;
  layoutCalendar: string;
  layoutChart: string;
  addInLane: string;
  noLaneRecords: string;
  loadMore?: (remaining: number) => string;
};

const INITIAL_LIST_ROW_LIMIT = 100;

function OptionPill({
  field,
  value,
  isDark,
  compact = false,
}: {
  field: TableField;
  value: string;
  isDark: boolean;
  compact?: boolean;
}) {
  const color = resolveTableSelectOptionColor(field, value);
  const palette = TABLE_BADGE_COLORS[color];
  return (
    <View
      style={[
        compact ? styles.compactPill : styles.pill,
        { backgroundColor: isDark ? palette.darkBg : palette.bg },
      ]}
    >
      <Text
        style={[
          compact ? styles.compactPillText : styles.pillText,
          { color: isDark ? palette.darkFg : palette.fg },
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

export function MobileStructuredTableListView({
  document,
  view,
  records,
  sections,
  readOnly,
  theme,
  copy,
  onSelectRecord,
  onToggleCheckbox,
}: {
  document: TableDocument;
  view: NamedTableView;
  records: TableRecord[];
  sections: MobileRecordSection[] | null;
  readOnly: boolean;
  theme: MobileTableTheme;
  copy: MobileViewsCopy;
  onSelectRecord: (recordId: string) => void;
  onToggleCheckbox: (record: TableRecord, field: TableField) => Promise<void>;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [rowLimit, setRowLimit] = useState(INITIAL_LIST_ROW_LIMIT);
  const layout = useMemo(() => resolveCompactListFields(document, view), [document, view]);
  if (!layout) return null;

  const { titleField, checkboxField, primaryBadgeField, secondaryFields } = layout;

  const renderRow = (record: TableRecord) => {
    const title = formatCompactCellValue(titleField, record.cells[titleField.id]) || copy.untitled;
    const isChecked = checkboxField ? record.cells[checkboxField.id] === true : false;
    const primaryBadgeVal = primaryBadgeField && typeof record.cells[primaryBadgeField.id] === "string"
      ? (record.cells[primaryBadgeField.id] as string).trim()
      : "";

    const metaParts: string[] = [];
    for (const field of secondaryFields) {
      const text = formatCompactCellValue(field, record.cells[field.id]);
      if (!text) continue;
      if (field.type === "number" || field.type === "checkbox") {
        metaParts.push(`${field.name} ${text}`);
      } else {
        metaParts.push(text);
      }
    }

    return (
      <Pressable
        key={record.id}
        onPress={() => onSelectRecord(record.id)}
        style={({ pressed }) => [
          styles.listRow,
          {
            backgroundColor: pressed ? theme.controlBg : theme.surfaceBg,
            borderBottomColor: theme.hairlineColor,
          },
        ]}
      >
        <View style={styles.listRowTop}>
          {checkboxField ? (
            <Pressable
              disabled={readOnly}
              hitSlop={8}
              onPress={(event) => {
                event.stopPropagation?.();
                void onToggleCheckbox(record, checkboxField);
              }}
              style={styles.listCheckbox}
            >
              {isChecked ? (
                <CheckSquare color={theme.textColor} size={17} />
              ) : (
                <Square color={theme.subtleColor} size={17} />
              )}
            </Pressable>
          ) : null}

          <Text
            style={[
              styles.listTitle,
              { color: theme.textColor },
              isChecked && styles.checkedTitle,
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>

          {primaryBadgeField && primaryBadgeVal ? (
            <OptionPill field={primaryBadgeField} value={primaryBadgeVal} isDark={theme.isDark} compact />
          ) : null}
          <ChevronRight color={theme.subtleColor} size={14} />
        </View>

        {metaParts.length > 0 ? (
          <Text
            style={[
              styles.listMeta,
              { color: theme.mutedColor },
              checkboxField ? styles.listMetaIndented : null,
            ]}
            numberOfLines={1}
          >
            {metaParts.join("  ·  ")}
          </Text>
        ) : null}
      </Pressable>
    );
  };

  const remainingCount = Math.max(0, records.length - rowLimit);
  let remainingBudget = rowLimit;

  return (
    <ScrollView
      style={[styles.scrollFill, { backgroundColor: theme.surfaceBg }]}
      contentContainerStyle={styles.listScrollContent}
    >
      {sections && sections.length > 0 ? (
        sections.map((section) => {
          if (remainingBudget <= 0) return null;
          const visibleSectionRecords = section.records.slice(0, remainingBudget);
          remainingBudget = Math.max(0, remainingBudget - visibleSectionRecords.length);
          const isCollapsed = Boolean(collapsed[section.key]);
          const label = section.empty ? copy.uncategorized : section.label;
          return (
            <View key={section.key}>
              <Pressable
                onPress={() => setCollapsed((prev) => ({ ...prev, [section.key]: !prev[section.key] }))}
                style={[
                  styles.listGroupHeader,
                  { backgroundColor: theme.groupBg, borderBottomColor: theme.borderColor },
                ]}
              >
                {isCollapsed ? (
                  <ChevronRight color={theme.mutedColor} size={14} />
                ) : (
                  <ChevronDown color={theme.mutedColor} size={14} />
                )}
                {section.field?.type === "select" && !section.empty ? (
                  <OptionPill field={section.field} value={section.label} isDark={theme.isDark} compact />
                ) : (
                  <Text style={[styles.listGroupLabel, { color: theme.textColor }]} numberOfLines={1}>
                    {label}
                  </Text>
                )}
                <Text style={[styles.listGroupCount, { color: theme.mutedColor }]}>
                  {section.records.length}
                </Text>
              </Pressable>
              {!isCollapsed ? visibleSectionRecords.map(renderRow) : null}
            </View>
          );
        })
      ) : (
        records.slice(0, rowLimit).map(renderRow)
      )}
      {remainingCount > 0 ? (
        <Pressable
          onPress={() => setRowLimit((prev) => prev + INITIAL_LIST_ROW_LIMIT)}
          style={[
            styles.loadMoreBtn,
            { backgroundColor: theme.groupBg, borderColor: theme.borderColor },
          ]}
        >
          <Text style={[styles.loadMoreText, { color: theme.textColor }]}>
            {copy.loadMore ? copy.loadMore(remainingCount) : `+${Math.min(INITIAL_LIST_ROW_LIMIT, remainingCount)} (${remainingCount})`}
          </Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

export function MobileStructuredTableBoardView({
  document,
  view,
  records,
  readOnly,
  recordLimitReached,
  theme,
  copy,
  onSelectRecord,
  onAddInLane,
}: {
  document: TableDocument;
  view: NamedTableView;
  records: TableRecord[];
  readOnly: boolean;
  recordLimitReached: boolean;
  theme: MobileTableTheme;
  copy: MobileViewsCopy;
  onSelectRecord: (recordId: string) => void;
  onAddInLane: (prefill: Record<string, TableCellValue>) => void;
}) {
  const board = useMemo(() => buildMobileBoardLanes(document, view, records), [document, records, view]);
  const visibleFields = useMemo(() => resolveVisibleTableFields(document.fields, view), [document.fields, view]);
  if (!board) return null;

  const titleField =
    visibleFields.find((f) => f.page)
    ?? visibleFields.find((f) => f.type === "text")
    ?? visibleFields[0]!;
  const cardFields = visibleFields
    .filter((f) => f.id !== titleField.id && f.id !== board.field.id)
    .slice(0, 3);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.scrollFill, { backgroundColor: theme.canvasBg }]}
      contentContainerStyle={styles.boardContent}
    >
      {board.lanes.map((lane) => (
        <View
          key={lane.key}
          style={[
            styles.boardLane,
            { backgroundColor: theme.groupBg, borderColor: theme.borderColor },
          ]}
        >
          <View style={styles.boardLaneHeader}>
            <View style={styles.boardLaneTitleWrap}>
              {!lane.empty ? (
                <OptionPill field={board.field} value={lane.label} isDark={theme.isDark} />
              ) : (
                <Text style={[styles.laneEmptyTitle, { color: theme.mutedColor }]}>
                  {copy.uncategorized}
                </Text>
              )}
              <Text style={[styles.laneCount, { color: theme.mutedColor }]}>{lane.records.length}</Text>
            </View>
            {!readOnly && !recordLimitReached ? (
              <Pressable
                hitSlop={10}
                onPress={() => onAddInLane({ [board.field.id]: lane.optionValue })}
                style={[styles.laneAddBtn, { backgroundColor: theme.surfaceBg, borderColor: theme.borderColor }]}
              >
                <Plus color={theme.textColor} size={14} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            style={styles.laneScroll}
            contentContainerStyle={styles.laneCards}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
          >
            {lane.records.length === 0 ? (
              <Text style={[styles.lanePlaceholder, { color: theme.subtleColor }]}>
                {copy.noLaneRecords}
              </Text>
            ) : (
              lane.records.map((record) => {
                const title = formatCompactCellValue(titleField, record.cells[titleField.id]) || copy.untitled;
                return (
                  <Pressable
                    key={record.id}
                    onPress={() => onSelectRecord(record.id)}
                    style={({ pressed }) => [
                      styles.boardCard,
                      {
                        backgroundColor: pressed ? theme.controlBg : theme.surfaceBg,
                        borderColor: theme.borderColor,
                      },
                    ]}
                  >
                    <Text style={[styles.boardCardTitle, { color: theme.textColor }]} numberOfLines={2}>
                      {title}
                    </Text>
                    {cardFields.length > 0 ? (
                      <View style={styles.boardCardMeta}>
                        {cardFields.map((field) => {
                          const raw = record.cells[field.id];
                          if (field.type === "select" && typeof raw === "string" && raw.trim()) {
                            return <OptionPill key={field.id} field={field} value={raw} isDark={theme.isDark} compact />;
                          }
                          const text = formatCompactCellValue(field, raw);
                          if (!text) return null;
                          return (
                            <Text
                              key={field.id}
                              style={[styles.boardMetaText, { color: theme.mutedColor }]}
                              numberOfLines={1}
                            >
                              {field.type === "number" ? `${field.name}: ${text}` : text}
                            </Text>
                          );
                        })}
                      </View>
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      ))}
    </ScrollView>
  );
}

export function MobileStructuredTableGalleryView({
  document,
  view,
  records,
  theme,
  copy,
  onSelectRecord,
}: {
  document: TableDocument;
  view: NamedTableView;
  records: TableRecord[];
  theme: MobileTableTheme;
  copy: MobileViewsCopy;
  onSelectRecord: (recordId: string) => void;
}) {
  const layout = useMemo(() => resolveCompactListFields(document, view), [document, view]);
  if (!layout) return null;
  const { titleField, primaryBadgeField, secondaryFields } = layout;

  return (
    <ScrollView
      style={[styles.scrollFill, { backgroundColor: theme.canvasBg }]}
      contentContainerStyle={styles.galleryContent}
    >
      <View style={styles.galleryGrid}>
        {records.map((record) => {
          const title = formatCompactCellValue(titleField, record.cells[titleField.id]) || copy.untitled;
          const badgeVal = primaryBadgeField && typeof record.cells[primaryBadgeField.id] === "string"
            ? (record.cells[primaryBadgeField.id] as string).trim()
            : "";
          return (
            <Pressable
              key={record.id}
              onPress={() => onSelectRecord(record.id)}
              style={({ pressed }) => [
                styles.galleryCard,
                {
                  backgroundColor: pressed ? theme.controlBg : theme.surfaceBg,
                  borderColor: theme.borderColor,
                },
              ]}
            >
              <Text style={[styles.galleryTitle, { color: theme.textColor }]} numberOfLines={2}>
                {title}
              </Text>
              {primaryBadgeField && badgeVal ? (
                <OptionPill field={primaryBadgeField} value={badgeVal} isDark={theme.isDark} compact />
              ) : null}
              <View style={styles.galleryMetaList}>
                {secondaryFields.slice(0, 2).map((field) => {
                  const text = formatCompactCellValue(field, record.cells[field.id]);
                  if (!text) return null;
                  return (
                    <Text
                      key={field.id}
                      style={[styles.galleryMetaLine, { color: theme.mutedColor }]}
                      numberOfLines={1}
                    >
                      {text}
                    </Text>
                  );
                })}
              </View>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

export function MobileTableViewPickerModal({
  visible,
  views,
  activeViewId,
  theme,
  copy,
  onSelect,
  onClose,
}: {
  visible: boolean;
  views: NamedTableView[];
  activeViewId: string;
  theme: MobileTableTheme;
  copy: MobileViewsCopy;
  onSelect: (viewId: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const describeLayout = (view: NamedTableView) => {
    const type = view.layout?.type;
    if (type === "board") return { label: copy.layoutBoard, icon: LayoutTemplate };
    if (type === "gallery") return { label: copy.layoutGallery, icon: Grid };
    if (type === "list") return { label: copy.layoutList, icon: List };
    if (type === "calendar") return { label: copy.layoutCalendar, icon: FileSpreadsheet };
    if (type === "chart") return { label: copy.layoutChart, icon: FileSpreadsheet };
    return { label: copy.layoutGrid, icon: FileSpreadsheet };
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose}>
        <Pressable
          style={[
            styles.sheetPanel,
            {
              backgroundColor: theme.surfaceBg,
              borderColor: theme.borderColor,
              paddingBottom: Math.max(24, insets.bottom + 12),
            },
          ]}
          onPress={(event) => event.stopPropagation?.()}
        >
          <View style={[styles.sheetHeader, { borderBottomColor: theme.hairlineColor }]}>
            <Text style={[styles.sheetTitle, { color: theme.textColor }]}>{copy.switchView}</Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <X color={theme.mutedColor} size={18} />
            </Pressable>
          </View>
          <ScrollView style={styles.sheetList}>
            {views.map((view) => {
              const active = view.id === activeViewId;
              const info = describeLayout(view);
              const Icon = info.icon;
              return (
                <Pressable
                  key={view.id}
                  onPress={() => {
                    onSelect(view.id);
                    onClose();
                  }}
                  style={[
                    styles.sheetRow,
                    { borderBottomColor: theme.hairlineColor },
                    active && { backgroundColor: theme.controlBg },
                  ]}
                >
                  <Icon color={active ? theme.textColor : theme.mutedColor} size={16} />
                  <View style={styles.sheetRowText}>
                    <Text
                      style={[
                        styles.sheetRowName,
                        { color: theme.textColor, fontWeight: active ? "600" : "500" },
                      ]}
                      numberOfLines={1}
                    >
                      {view.name || copy.defaultView}
                    </Text>
                    <Text style={[styles.sheetRowSub, { color: theme.mutedColor }]}>
                      {info.label}
                    </Text>
                  </View>
                  {active ? <Check color={theme.textColor} size={16} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrollFill: { flex: 1 },
  listScrollContent: { paddingBottom: 88 },
  listRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  listRowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  listCheckbox: {
    paddingRight: 2,
  },
  listTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: "500",
  },
  checkedTitle: {
    opacity: 0.55,
    textDecorationLine: "line-through",
  },
  loadMoreBtn: {
    margin: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
  },
  loadMoreText: {
    fontSize: 13,
    fontWeight: "600",
  },
  listMeta: {
    fontSize: 12,
    lineHeight: 16,
  },
  listMetaIndented: {
    paddingLeft: 27,
  },
  listGroupHeader: {
    height: 34,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  listGroupLabel: {
    fontSize: 12,
    fontWeight: "600",
    flexShrink: 1,
  },
  listGroupCount: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  pill: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: "flex-start",
  },
  pillText: {
    fontSize: 12,
    fontWeight: "600",
  },
  compactPill: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: 110,
  },
  compactPillText: {
    fontSize: 11,
    fontWeight: "500",
  },
  boardContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 88,
    gap: 10,
    alignItems: "stretch",
  },
  boardLane: {
    width: 272,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    maxHeight: "100%",
  },
  boardLaneHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  boardLaneTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  laneEmptyTitle: {
    fontSize: 13,
    fontWeight: "600",
  },
  laneCount: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  laneAddBtn: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  laneScroll: { flex: 1 },
  laneCards: { gap: 8, paddingBottom: 12 },
  lanePlaceholder: {
    fontSize: 12,
    textAlign: "center",
    paddingVertical: 20,
  },
  boardCard: {
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 6,
  },
  boardCardTitle: {
    fontSize: 14,
    fontWeight: "500",
    lineHeight: 19,
  },
  boardCardMeta: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  boardMetaText: {
    fontSize: 12,
  },
  galleryContent: {
    padding: 12,
    paddingBottom: 88,
  },
  galleryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  galleryCard: {
    width: "48%",
    flexGrow: 1,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 11,
    gap: 6,
  },
  galleryTitle: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 19,
  },
  galleryMetaList: {
    gap: 3,
  },
  galleryMetaLine: {
    fontSize: 12,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "flex-end",
  },
  sheetPanel: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    maxHeight: "65%",
    paddingBottom: 24,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetTitle: {
    fontSize: 15,
    fontWeight: "600",
  },
  sheetList: {
    maxHeight: 360,
  },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetRowText: {
    flex: 1,
    gap: 2,
  },
  sheetRowName: {
    fontSize: 14,
  },
  sheetRowSub: {
    fontSize: 12,
  },
});
