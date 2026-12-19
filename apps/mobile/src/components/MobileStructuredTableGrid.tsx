import { useMemo, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  resolveTableSelectOptionColor,
  type NamedTableView,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
} from "@edgeever/shared/mobile-native";
import { CheckSquare, ChevronDown, ChevronRight, Square } from "./icons";
import {
  formatCompactCellValue,
  resolveMobileGridColumns,
  TABLE_BADGE_COLORS,
  type MobileRecordSection,
  type MobileTableTheme,
} from "../lib/mobile-structured-table";

const HEADER_HEIGHT = 34;
const ROW_HEIGHT = 42;
const GROUP_HEIGHT = 32;
const INITIAL_ROW_LIMIT = 100;

export type MobileGridCopy = {
  untitled: string;
  uncategorized: string;
  loadMore: (remaining: number) => string;
};

type GridRowEntry =
  | { kind: "group"; section: MobileRecordSection; collapsed: boolean }
  | { kind: "record"; record: TableRecord; rowIndex: number };

export function MobileStructuredTableGrid({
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
  copy: MobileGridCopy;
  onSelectRecord: (recordId: string) => void;
  onToggleCheckbox: (record: TableRecord, field: TableField) => Promise<void>;
}) {
  const scrollX = useRef(new Animated.Value(0)).current;
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [rowLimit, setRowLimit] = useState(INITIAL_ROW_LIMIT);

  const columnSpec = useMemo(() => resolveMobileGridColumns(document, view), [document, view]);

  const { entries, remainingCount } = useMemo(() => {
    const out: GridRowEntry[] = [];
    let renderedRecords = 0;
    let totalVisibleRecords = 0;

    if (sections && sections.length > 0) {
      for (const section of sections) {
        const collapsed = Boolean(collapsedGroups[section.key]);
        out.push({ kind: "group", section, collapsed });
        if (collapsed) continue;
        totalVisibleRecords += section.records.length;
        for (const record of section.records) {
          if (renderedRecords >= rowLimit) break;
          out.push({ kind: "record", record, rowIndex: renderedRecords });
          renderedRecords += 1;
        }
      }
    } else {
      totalVisibleRecords = records.length;
      const limit = Math.min(records.length, rowLimit);
      for (let i = 0; i < limit; i += 1) {
        out.push({ kind: "record", record: records[i]!, rowIndex: i });
      }
      renderedRecords = limit;
    }

    return {
      entries: out,
      remainingCount: Math.max(0, totalVisibleRecords - renderedRecords),
    };
  }, [collapsedGroups, records, rowLimit, sections]);

  if (!columnSpec) return null;

  const { frozenField, frozenWidth, scrollFields, widths, totalScrollWidth } = columnSpec;
  const hasScrollColumns = scrollFields.length > 0;
  const computedMap = document.computed ?? {};

  const headerTranslateX = scrollX.interpolate({
    inputRange: [0, 100000],
    outputRange: [0, -100000],
  });

  const dividerOpacity = scrollX.interpolate({
    inputRange: [0, 10],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const handleScroll = Animated.event(
    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
    { useNativeDriver: true },
  );

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderCellContent = (
    record: TableRecord,
    field: TableField,
    isFrozen: boolean,
  ) => {
    const value: TableCellValue | undefined = record.cells[field.id];
    const isFormula = Object.hasOwn(computedMap, field.id);

    if (field.type === "checkbox") {
      const checked = value === true;
      return (
        <Pressable
          disabled={readOnly || isFormula}
          hitSlop={8}
          onPress={(event) => {
            event.stopPropagation?.();
            void onToggleCheckbox(record, field);
          }}
          style={styles.checkboxCellHit}
        >
          {checked ? (
            <CheckSquare color={theme.textColor} size={16} />
          ) : (
            <Square color={theme.subtleColor} size={16} />
          )}
        </Pressable>
      );
    }

    if (field.type === "select" && typeof value === "string" && value.trim()) {
      const color = resolveTableSelectOptionColor(field, value);
      const palette = TABLE_BADGE_COLORS[color];
      return (
        <View
          style={[
            styles.cellBadge,
            { backgroundColor: theme.isDark ? palette.darkBg : palette.bg },
          ]}
        >
          <Text
            style={[
              styles.cellBadgeText,
              { color: theme.isDark ? palette.darkFg : palette.fg },
            ]}
            numberOfLines={1}
          >
            {value}
          </Text>
        </View>
      );
    }

    if (field.type === "multiSelect" && Array.isArray(value) && value.length > 0) {
      const tags = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
      const shown = tags.slice(0, 2);
      const extra = tags.length - shown.length;
      return (
        <View style={styles.multiBadgeWrap}>
          {shown.map((tag) => {
            const color = resolveTableSelectOptionColor(field, tag);
            const palette = TABLE_BADGE_COLORS[color];
            return (
              <View
                key={tag}
                style={[
                  styles.cellBadge,
                  { backgroundColor: theme.isDark ? palette.darkBg : palette.bg },
                ]}
              >
                <Text
                  style={[
                    styles.cellBadgeText,
                    { color: theme.isDark ? palette.darkFg : palette.fg },
                  ]}
                  numberOfLines={1}
                >
                  {tag}
                </Text>
              </View>
            );
          })}
          {extra > 0 ? (
            <Text style={[styles.extraCount, { color: theme.mutedColor }]}>+{extra}</Text>
          ) : null}
        </View>
      );
    }

    const formatted = formatCompactCellValue(field, value);
    if (!formatted) {
      if (isFrozen) {
        return (
          <Text style={[styles.emptyPrimaryText, { color: theme.subtleColor }]} numberOfLines={1}>
            {copy.untitled}
          </Text>
        );
      }
      return <Text style={[styles.emptyCellDash, { color: theme.subtleColor }]}>—</Text>;
    }

    return (
      <Text
        style={[
          styles.cellText,
          isFrozen && styles.primaryCellText,
          field.type === "number" && styles.numberCellText,
          field.type === "date" || field.type === "datetime" ? styles.tabularText : null,
          {
            color: field.type === "url"
              ? theme.linkColor
              : isFrozen
                ? theme.textColor
                : theme.bodyColor,
          },
        ]}
        numberOfLines={1}
      >
        {formatted}
      </Text>
    );
  };

  const renderGroupLabel = (section: MobileRecordSection) => {
    const label = section.empty ? copy.uncategorized : section.label;
    if (section.field?.type === "select" && !section.empty) {
      const color = resolveTableSelectOptionColor(section.field, section.label);
      const palette = TABLE_BADGE_COLORS[color];
      return (
        <View
          style={[
            styles.groupBadge,
            { backgroundColor: theme.isDark ? palette.darkBg : palette.bg },
          ]}
        >
          <Text
            style={[
              styles.groupBadgeText,
              { color: theme.isDark ? palette.darkFg : palette.fg },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </View>
      );
    }
    return (
      <Text
        style={[styles.groupLabelText, { color: section.empty ? theme.mutedColor : theme.textColor }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.surfaceBg }]}>
      {/* Sticky column header */}
      <View
        style={[
          styles.headerRow,
          {
            backgroundColor: theme.headerBg,
            borderBottomColor: theme.borderColor,
          },
        ]}
      >
        <View
          style={[
            styles.headerCell,
            hasScrollColumns
              ? { width: frozenWidth, borderRightColor: theme.borderColor, borderRightWidth: StyleSheet.hairlineWidth }
              : styles.flexFill,
          ]}
        >
          <Text style={[styles.headerText, { color: theme.mutedColor }]} numberOfLines={1}>
            {frozenField.name}
          </Text>
          {hasScrollColumns ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.frozenEdgeShadow,
                { backgroundColor: theme.borderColor, opacity: dividerOpacity },
              ]}
            />
          ) : null}
        </View>

        {hasScrollColumns ? (
          <View style={styles.headerScrollClip}>
            <Animated.View
              style={[
                styles.headerScrollTrack,
                { width: totalScrollWidth, transform: [{ translateX: headerTranslateX }] },
              ]}
            >
              {scrollFields.map((field) => (
                <View
                  key={field.id}
                  style={[
                    styles.headerCell,
                    {
                      width: widths[field.id],
                      borderRightColor: theme.hairlineColor,
                      borderRightWidth: StyleSheet.hairlineWidth,
                    },
                    field.type === "number" && styles.alignRight,
                    field.type === "checkbox" && styles.alignCenter,
                  ]}
                >
                  <Text style={[styles.headerText, { color: theme.mutedColor }]} numberOfLines={1}>
                    {field.name}
                  </Text>
                </View>
              ))}
            </Animated.View>
          </View>
        ) : null}
      </View>

      {/* Single vertical ScrollView locks frozen column & horizontal scroll pane together */}
      <ScrollView
        style={styles.verticalScroll}
        contentContainerStyle={styles.verticalScrollContent}
        showsVerticalScrollIndicator
        nestedScrollEnabled
      >
        <View style={styles.bodySplit}>
          {/* Left frozen column */}
          <View
            style={[
              hasScrollColumns
                ? {
                    width: frozenWidth,
                    borderRightColor: theme.borderColor,
                    borderRightWidth: StyleSheet.hairlineWidth,
                  }
                : styles.flexFill,
              { backgroundColor: theme.surfaceBg },
            ]}
          >
            {entries.map((entry) => {
              if (entry.kind === "group") {
                return (
                  <Pressable
                    key={`g-left:${entry.section.key}`}
                    onPress={() => toggleGroup(entry.section.key)}
                    style={[
                      styles.groupCellLeft,
                      { backgroundColor: theme.groupBg, borderBottomColor: theme.borderColor },
                    ]}
                  >
                    {entry.collapsed ? (
                      <ChevronRight color={theme.mutedColor} size={13} />
                    ) : (
                      <ChevronDown color={theme.mutedColor} size={13} />
                    )}
                    <View style={styles.groupLabelSlot}>{renderGroupLabel(entry.section)}</View>
                    <Text style={[styles.groupCountText, { color: theme.mutedColor }]}>
                      {entry.section.records.length}
                    </Text>
                  </Pressable>
                );
              }
              const { record, rowIndex } = entry;
              return (
                <Pressable
                  key={`r-left:${record.id}`}
                  onPress={() => onSelectRecord(record.id)}
                  style={({ pressed }) => [
                    styles.bodyCell,
                    {
                      backgroundColor: pressed
                        ? theme.controlBg
                        : rowIndex % 2 === 1
                          ? theme.rowAltBg
                          : theme.surfaceBg,
                      borderBottomColor: theme.hairlineColor,
                    },
                  ]}
                >
                  {renderCellContent(record, frozenField, true)}
                </Pressable>
              );
            })}
            {hasScrollColumns ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.frozenEdgeShadow,
                  { backgroundColor: theme.borderColor, opacity: dividerOpacity },
                ]}
              />
            ) : null}
          </View>

          {/* Right horizontally scrollable columns */}
          {hasScrollColumns ? (
            <Animated.ScrollView
              horizontal
              nestedScrollEnabled
              directionalLockEnabled
              showsHorizontalScrollIndicator
              scrollEventThrottle={16}
              onScroll={handleScroll}
              style={styles.horizontalScroll}
              contentContainerStyle={{ width: totalScrollWidth }}
            >
              <View style={{ width: totalScrollWidth }}>
                {entries.map((entry) => {
                  if (entry.kind === "group") {
                    return (
                      <Pressable
                        key={`g-right:${entry.section.key}`}
                        onPress={() => toggleGroup(entry.section.key)}
                        style={[
                          styles.groupRowRight,
                          {
                            backgroundColor: theme.groupBg,
                            borderBottomColor: theme.borderColor,
                          },
                        ]}
                      />
                    );
                  }
                  const { record, rowIndex } = entry;
                  return (
                    <Pressable
                      key={`r-right:${record.id}`}
                      onPress={() => onSelectRecord(record.id)}
                      style={({ pressed }) => [
                        styles.bodyScrollRow,
                        {
                          backgroundColor: pressed
                            ? theme.controlBg
                            : rowIndex % 2 === 1
                              ? theme.rowAltBg
                              : theme.surfaceBg,
                          borderBottomColor: theme.hairlineColor,
                        },
                      ]}
                    >
                      {scrollFields.map((field) => (
                        <View
                          key={field.id}
                          style={[
                            styles.bodyScrollCell,
                            {
                              width: widths[field.id],
                              borderRightColor: theme.hairlineColor,
                              borderRightWidth: StyleSheet.hairlineWidth,
                            },
                            field.type === "number" && styles.alignRight,
                            field.type === "checkbox" && styles.alignCenter,
                          ]}
                        >
                          {renderCellContent(record, field, false)}
                        </View>
                      ))}
                    </Pressable>
                  );
                })}
              </View>
            </Animated.ScrollView>
          ) : null}
        </View>

        {remainingCount > 0 ? (
          <Pressable
            onPress={() => setRowLimit((prev) => prev + INITIAL_ROW_LIMIT)}
            style={[
              styles.loadMoreBtn,
              { backgroundColor: theme.controlBg, borderColor: theme.borderColor },
            ]}
          >
            <Text style={[styles.loadMoreText, { color: theme.textColor }]}>
              {copy.loadMore(remainingCount)}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flexFill: { flex: 1 },
  headerRow: {
    height: HEADER_HEIGHT,
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerCell: {
    height: HEADER_HEIGHT,
    paddingHorizontal: 10,
    justifyContent: "center",
    position: "relative",
  },
  headerText: {
    fontSize: 12,
    fontWeight: "600",
  },
  headerScrollClip: {
    flex: 1,
    overflow: "hidden",
  },
  headerScrollTrack: {
    flexDirection: "row",
    height: HEADER_HEIGHT,
  },
  frozenEdgeShadow: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: -2,
    width: 2,
  },
  verticalScroll: { flex: 1 },
  verticalScrollContent: { paddingBottom: 84 },
  bodySplit: { flexDirection: "row", alignItems: "flex-start" },
  horizontalScroll: { flex: 1 },
  bodyCell: {
    height: ROW_HEIGHT,
    paddingHorizontal: 10,
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bodyScrollRow: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bodyScrollCell: {
    height: ROW_HEIGHT,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  groupCellLeft: {
    height: GROUP_HEIGHT,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  groupLabelSlot: {
    flex: 1,
    minWidth: 0,
    alignItems: "flex-start",
  },
  groupRowRight: {
    height: GROUP_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  groupBadge: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: "100%",
  },
  groupBadgeText: {
    fontSize: 11,
    fontWeight: "600",
  },
  groupLabelText: {
    fontSize: 12,
    fontWeight: "600",
  },
  groupCountText: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  cellText: {
    fontSize: 13,
  },
  primaryCellText: {
    fontWeight: "500",
  },
  numberCellText: {
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
  tabularText: {
    fontVariant: ["tabular-nums"],
  },
  emptyPrimaryText: {
    fontSize: 13,
    fontStyle: "italic",
  },
  emptyCellDash: {
    fontSize: 12,
  },
  cellBadge: {
    alignSelf: "flex-start",
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: "100%",
  },
  cellBadgeText: {
    fontSize: 12,
    fontWeight: "500",
  },
  multiBadgeWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    overflow: "hidden",
  },
  extraCount: {
    fontSize: 11,
    fontWeight: "500",
  },
  checkboxCellHit: {
    alignItems: "center",
    justifyContent: "center",
    padding: 6,
  },
  alignRight: {
    alignItems: "flex-end",
  },
  alignCenter: {
    alignItems: "center",
  },
  loadMoreBtn: {
    marginHorizontal: 14,
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  loadMoreText: {
    fontSize: 13,
    fontWeight: "600",
  },
});
