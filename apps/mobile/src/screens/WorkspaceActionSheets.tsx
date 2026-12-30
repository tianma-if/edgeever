import type { ReactNode } from "react";
import type { MemoSortMode } from "@edgeever/client/mobile";
import { Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, CheckSquare, Clipboard, FileText, Folder, Image, List, Merge, MoreVertical, Share2, Star, Tag, Trash2, X } from "../components/icons";
import { Pressable, Text } from "../components/LocalizedText";
import type { MobileMemoListDensity } from "../lib/preferences";
import { styles } from "./workspace-styles";

const ActionSheetItem = ({
  compact = false,
  danger = false,
  disabled = false,
  icon,
  label,
  onPress,
}: {
  compact?: boolean;
  danger?: boolean;
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    disabled={disabled}
    onPress={onPress}
    style={[
      styles.actionSheetItem,
      compact && styles.actionSheetItemCompact,
      disabled && styles.buttonDisabled,
    ]}
  >
    {icon}
    <Text
      style={[
        styles.actionSheetItemText,
        compact && styles.actionSheetItemTextCompact,
        danger && styles.actionSheetItemTextDanger,
      ]}
    >
      {label}
    </Text>
  </Pressable>
);

const SheetOptionRow = ({
  active,
  toggle = false,
  icon,
  label,
  onPress,
}: {
  active: boolean;
  toggle?: boolean;
  icon?: ReactNode;
  label: string;
  onPress: () => void;
}) => (
  <Pressable
    accessibilityRole={toggle ? "checkbox" : "radio"}
    accessibilityState={{ checked: active }}
    onPress={onPress}
    style={[styles.sheetOptionRow, active && styles.sheetOptionRowActive]}
  >
    {icon ? <View style={styles.sheetOptionIcon}>{icon}</View> : null}
    <Text style={[styles.sheetOptionLabel, active && styles.sheetOptionLabelActive]}>{label}</Text>
    <View style={[styles.sheetOptionCheck, !active && styles.sheetOptionCheckHidden]}>
      <Check color="#ffffff" size={13} />
    </View>
  </Pressable>
);

export const NotesActionsModal = ({
  bottomOffset: _bottomOffset,
  canClipFromClipboard = false,
  canEnterSelection,
  listDescription,
  listTitle,
  memoListDensity,
  memoSortMode,
  onClipFromClipboard,
  onClose,
  onEnterSelection,
  onMemoListDensityChange,
  onOpenTagFilter,
  pinnedFirst,
  onPinnedFirstChange,
  onSortModeChange,
  selectionMode,
  visible,
}: {
  bottomOffset?: number;
  canClipFromClipboard?: boolean;
  canEnterSelection: boolean;
  listDescription: string;
  listTitle: string;
  memoListDensity: MobileMemoListDensity;
  memoSortMode: MemoSortMode;
  onClipFromClipboard?: () => void;
  onClose: () => void;
  onEnterSelection: () => void;
  onMemoListDensityChange: (density: MobileMemoListDensity) => void;
  onOpenTagFilter: () => void;
  pinnedFirst?: boolean;
  onPinnedFirstChange: (enabled: boolean) => void;
  onSortModeChange: (sortMode: MemoSortMode) => void;
  selectionMode: boolean;
  visible: boolean;
}) => {
  const safeAreaInsets = useSafeAreaInsets();
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.actionSheetBackdrop}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[styles.listActionSheet, { paddingBottom: Math.max(12, safeAreaInsets.bottom) }]}
        >
          <View style={styles.actionSheetHandle} />
          <View style={styles.listActionSheetHeader}>
            <View style={styles.listActionSheetHeaderText}>
              <Text numberOfLines={1} style={styles.actionSheetTitle}>列表选项</Text>
              <Text numberOfLines={1} style={styles.actionSheetSubtitle}>{listTitle} · {listDescription}</Text>
            </View>
            <Pressable accessibilityLabel="关闭" accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.sheetCloseButton}>
              <X color="#2a3037" size={18} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={styles.listActionSheetContent}
            showsVerticalScrollIndicator={false}
            style={styles.listActionSheetScroll}
          >
            {!selectionMode ? (
              <>
                {onClipFromClipboard ? (
                  <ActionSheetItem
                    compact
                    disabled={!canClipFromClipboard}
                    icon={<Clipboard color={canClipFromClipboard ? "#2a3037" : "#cbd5e1"} size={18} />}
                    label="从剪贴板剪藏"
                    onPress={onClipFromClipboard}
                  />
                ) : null}
                <ActionSheetItem
                  compact
                  disabled={!canEnterSelection}
                  icon={<CheckSquare color="#2a3037" size={18} />}
                  label="选择笔记"
                  onPress={onEnterSelection}
                />
                <ActionSheetItem
                  compact
                  icon={<Tag color="#2a3037" size={18} />}
                  label="按标签筛选"
                  onPress={onOpenTagFilter}
                />
                <View style={styles.listActionDivider} />
              </>
            ) : null}
            <Text style={styles.actionSheetSectionTitle}>显示方式</Text>
            <SheetOptionRow
              active={memoListDensity === "preview"}
              icon={<FileText color={memoListDensity === "preview" ? "#2a3037" : "#64748b"} size={18} />}
              label="摘要卡片"
              onPress={() => onMemoListDensityChange("preview")}
            />
            <SheetOptionRow
              active={memoListDensity === "compact"}
              icon={<List color={memoListDensity === "compact" ? "#2a3037" : "#64748b"} size={18} />}
              label="紧凑列表"
              onPress={() => onMemoListDensityChange("compact")}
            />
            <View style={styles.listActionDivider} />
            <Text style={styles.actionSheetSectionTitle}>排序方式</Text>
            {pinnedFirst !== undefined && (
              <SheetOptionRow toggle active={pinnedFirst} label="置顶始终靠前" onPress={() => onPinnedFirstChange(!pinnedFirst)} />
            )}
            <SheetOptionRow active={memoSortMode === "updated-desc"} label="最近更新" onPress={() => onSortModeChange("updated-desc")} />
            <SheetOptionRow active={memoSortMode === "updated-asc"} label="最早更新" onPress={() => onSortModeChange("updated-asc")} />
            <SheetOptionRow active={memoSortMode === "created-desc"} label="创建时间" onPress={() => onSortModeChange("created-desc")} />
            <SheetOptionRow active={memoSortMode === "created-asc"} label="最早创建" onPress={() => onSortModeChange("created-asc")} />
            <SheetOptionRow active={memoSortMode === "title-asc"} label="标题 A-Z" onPress={() => onSortModeChange("title-asc")} />
            <SheetOptionRow active={memoSortMode === "title-desc"} label="标题 Z-A" onPress={() => onSortModeChange("title-desc")} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const SelectionAction = ({
  danger = false,
  disabled = false,
  icon,
  label,
  onPress,
}: {
  danger?: boolean;
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  onPress: () => void;
}) => (
  <Pressable disabled={disabled} onPress={onPress} style={[styles.selectionAction, disabled && styles.buttonDisabled]}>
    {icon}
    <Text style={[styles.selectionActionText, danger && styles.selectionActionTextDanger]}>{label}</Text>
  </Pressable>
);

export const SelectionActionBar = ({
  bottomInset,
  canMove,
  isBusy,
  isTrashView,
  onDelete,
  onMore,
  onMove,
  selectedCount,
}: {
  bottomInset: number;
  canMove: boolean;
  isBusy: boolean;
  isTrashView: boolean;
  onDelete: () => void;
  onMore: () => void;
  onMove: () => void;
  selectedCount: number;
}) => (
  <View accessibilityLabel="批量操作" style={[styles.selectionBar, { paddingBottom: Math.max(2, bottomInset) }]}>
    <View style={styles.selectionActions}>
      <SelectionAction
        disabled={isBusy || !canMove}
        icon={<Folder color={canMove ? "#2a3037" : "#cbd5e1"} size={20} />}
        label="移动"
        onPress={onMove}
      />
      <SelectionAction
        danger
        disabled={isBusy || selectedCount === 0}
        icon={<Trash2 color={selectedCount === 0 ? "#cbd5e1" : "#b91c1c"} size={20} />}
        label={isTrashView ? "永久删除" : "删除"}
        onPress={onDelete}
      />
      <SelectionAction
        disabled={isBusy}
        icon={<MoreVertical color="#2a3037" size={20} />}
        label="更多"
        onPress={onMore}
      />
    </View>
  </View>
);

export const SelectionMoreModal = ({
  bottomOffset: _bottomOffset,
  canMerge,
  canPin,
  canShare,
  canToggleVisibleSelection,
  onClear,
  onClose,
  onMerge,
  onPin,
  onShare,
  onShareImage,
  onToggleVisibleSelection,
  pinLabel,
  selectedCount,
  selectionToggleLabel,
  visible,
}: {
  bottomOffset?: number;
  canMerge: boolean;
  canPin: boolean;
  canShare: boolean;
  canToggleVisibleSelection: boolean;
  onClear: () => void;
  onClose: () => void;
  onMerge: () => void;
  onPin: () => void;
  onShare: () => void;
  onShareImage: () => void;
  onToggleVisibleSelection: () => void;
  pinLabel: string;
  selectedCount: number;
  selectionToggleLabel: string;
  visible: boolean;
}) => {
  const safeAreaInsets = useSafeAreaInsets();
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.actionSheetBackdrop}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[styles.selectionMoreSheet, { paddingBottom: Math.max(12, safeAreaInsets.bottom) }]}
        >
          <View style={styles.actionSheetHandle} />
          <View style={styles.listActionSheetHeader}>
            <View style={styles.listActionSheetHeaderText}>
              <Text style={styles.actionSheetTitle}>批量操作</Text>
              <Text style={styles.actionSheetSubtitle}>{selectedCount > 0 ? `已选择 ${selectedCount} 条` : "选择笔记"}</Text>
            </View>
            <Pressable accessibilityLabel="关闭" accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.sheetCloseButton}>
              <X color="#2a3037" size={18} />
            </Pressable>
          </View>
          <ActionSheetItem
            disabled={!canToggleVisibleSelection}
            icon={<CheckSquare color={canToggleVisibleSelection ? "#2a3037" : "#cbd5e1"} size={18} />}
            label={selectionToggleLabel}
            onPress={onToggleVisibleSelection}
          />
          <ActionSheetItem
            disabled={!canMerge}
            icon={<Merge color={canMerge ? "#2a3037" : "#cbd5e1"} size={18} />}
            label="合并笔记"
            onPress={onMerge}
          />
          <ActionSheetItem
            disabled={!canPin}
            icon={<Star color={canPin ? "#2a3037" : "#cbd5e1"} size={18} />}
            label={pinLabel}
            onPress={onPin}
          />
          <ActionSheetItem
            disabled={!canShare}
            icon={<Share2 color={canShare ? "#2a3037" : "#cbd5e1"} size={18} />}
            label="分享笔记"
            onPress={onShare}
          />
          <ActionSheetItem
            disabled={!canShare}
            icon={<Image color={canShare ? "#2a3037" : "#cbd5e1"} size={18} />}
            label="分享为图片"
            onPress={onShareImage}
          />
          <ActionSheetItem icon={<X color="#2a3037" size={18} />} label="取消选择" onPress={onClear} />
        </Pressable>
      </Pressable>
    </Modal>
  );
};
