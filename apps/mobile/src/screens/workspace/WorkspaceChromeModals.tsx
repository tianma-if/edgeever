import type { ReactNode } from "react";
import type { MemoSortMode } from "@edgeever/client/mobile";
import type { useSession } from "../../lib/session";
import type { MemoDetail, MemoSummary, Notebook } from "@edgeever/shared/mobile-native";
import { MOBILE_UI_METRICS } from "@edgeever/shared/mobile-ui";
import { Modal, StyleSheet, Vibration, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Stop } from "react-native-svg";
import { ActivityIndicator, Home, Plus, UserRound } from "../../components/icons";
import { Pressable, Text } from "../../components/LocalizedText";
import { MobileCreateChoiceModal, MobileTemplatePickerModal } from "../../components/MobileTemplatePicker";
import MobileWebClipCapture from "../../components/MobileWebClipCapture";
import type { MobileCreateMemoSeed } from "../../lib/mobile-templates";
import type { MobileRenderedWebPage } from "../../lib/mobile-web-clip";
import type { MobileMemoListDensity } from "../../lib/preferences";
import { NotesActionsModal, SelectionActionBar, SelectionMoreModal } from "../WorkspaceActionSheets";
import { MoveSelectionModal, TagPickerModal } from "../WorkspacePickers";
import { RevisionHistoryModal } from "../WorkspaceRevisionHistory";
import { styles } from "../workspace-styles";
import { resolveCommonSelectionNotebookId } from "./selection-move-utils";

const BottomNavItem = ({
  active = false,
  badge = false,
  icon,
  label,
  onPress,
}: {
  active?: boolean;
  badge?: boolean;
  icon: ReactNode;
  label: string;
  onPress: () => void;
}) => (
  <Pressable
    accessibilityLabel={badge ? `${label}，发现新版本` : label}
    accessibilityRole="button"
    accessibilityState={{ selected: active }}
    onPress={onPress}
    style={styles.bottomNavItem}
  >
    {active ? (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.bottomNavActiveIndicator, { backgroundColor: styles.bottomNavIconActive.color }]}
      />
    ) : null}
    <View style={styles.bottomNavIcon}>
      {icon}
      {badge ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.bottomNavBadge} /> : null}
    </View>
    <Text style={[styles.bottomNavText, active && styles.bottomNavTextActive]}>{label}</Text>
  </Pressable>
);

export const WorkspaceBottomNav = ({
  activeView,
  canCreateMemo,
  hasUpdate,
  onOpenCreateChoice,
  onOpenCreateMemo,
  onOpenSettings,
  onShowAllNotes,
  safeAreaBottom,
}: {
  activeView: "notes" | "settings";
  canCreateMemo: boolean;
  hasUpdate: boolean;
  onOpenCreateChoice: () => void;
  onOpenCreateMemo: () => void;
  onOpenSettings: () => void;
  onShowAllNotes: () => void;
  safeAreaBottom: number;
}) => (
  <View
    style={[styles.bottomNav, { height: MOBILE_UI_METRICS.bottomNavigationHeight + safeAreaBottom, paddingBottom: safeAreaBottom }]}
  >
    <BottomNavItem
      active={activeView === "notes"}
      icon={<Home color={activeView === "notes" ? styles.bottomNavIconActive.color : styles.bottomNavText.color} size={20} />}
      label="首页"
      onPress={onShowAllNotes}
    />
    <Pressable
      accessibilityLabel="新建笔记"
      accessibilityRole="button"
      disabled={!canCreateMemo}
      onLongPress={() => {
        if (!canCreateMemo) {
          return;
        }
        Vibration.vibrate(8);
        onOpenCreateChoice();
      }}
      onPress={onOpenCreateMemo}
      style={[styles.bottomCreateButton, !canCreateMemo && styles.bottomCreateButtonDisabled]}
    >
      {canCreateMemo ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: MOBILE_UI_METRICS.floatingCreateButtonSize / 2, overflow: "hidden" }]}>
          <Svg height="100%" viewBox="0 0 44 44" width="100%">
            <Defs>
              <LinearGradient id="createMemoFabGrad" x1="0%" x2="100%" y1="0%" y2="100%">
                <Stop offset="0%" stopColor="#36d98e" />
                <Stop offset="100%" stopColor="#12c578" />
              </LinearGradient>
            </Defs>
            <Circle cx="22" cy="22" fill="url(#createMemoFabGrad)" r="22" />
          </Svg>
        </View>
      ) : null}
      <Plus color={canCreateMemo ? "#ffffff" : "#e2e8f0"} size={28} />
    </Pressable>
    <BottomNavItem
      active={activeView === "settings"}
      badge={hasUpdate}
      icon={<UserRound color={activeView === "settings" ? styles.bottomNavIconActive.color : styles.bottomNavText.color} size={20} />}
      label="我的"
      onPress={onOpenSettings}
    />
  </View>
);

export const WorkspaceModalsAndSheets = ({
  activeNotebook,
  activeNotebookId: _activeNotebookId,
  activeView,
  allVisibleMemosSelected,
  canCreateMemo,
  canToggleVisibleSelection,
  clearSelection,
  client,
  createChoiceOpen,
  dataScope,
  enterSelectionMode,
  handleDeleteSelection,
  handleMemoListDensityChange,
  handleRenderedClipCaptured,
  handleRenderedClipFailed,
  handleRestoreRevision,
  incomingClipCaptureUrl,
  isMergingMemos,
  isMovingMemos,
  isSelectionActionBusy,
  isSharingMemo,
  isPinningMemos,
  listDescription,
  memoListDensity,
  memoSortMode,
  memoView,
  moveSelectionError,
  nextSelectionPinValue,
  notebooks,
  notesActionsOpen,
  onCloseCreateChoice,
  onCloseNotesActions,
  onCloseRevision,
  onCloseSelectionMore,
  onCloseSelectionMove,
  onCloseTagFilter,
  onCloseTemplatePicker,
  onClipFromClipboard,
  onCreateBlank,
  onCreateFromTemplate,
  onCreateWithSeed,
  onMergeSelection,
  onMoveSelection,
  onOpenSelectionMore,
  onOpenSelectionMove,
  onOpenTagFilter,
  onPinSelection,
  onSelectTagFilter,
  onShareMemo,
  onShareMemoImage,
  pinnedFirst,
  onPinnedFirstChange,
  onSortModeChange,
  revisionMemo,
  safeAreaBottom,
  selectedMemoIds,
  selectedMemos,
  selectedTag,
  selectionMode,
  selectionMoreOpen,
  selectionMoveOpen,
  shareImportKind,
  tagFilterPickerOpen,
  templatePickerOpen,
  toggleVisibleSelection,
  visibleMemos,
}: {
  activeNotebook: Notebook | null;
  activeNotebookId: string;
  activeView: "notes" | "settings";
  allVisibleMemosSelected: boolean;
  canCreateMemo: boolean;
  canToggleVisibleSelection: boolean;
  clearSelection: () => void;
  client: ReturnType<typeof useSession>["client"];
  createChoiceOpen: boolean;
  dataScope: string;
  enterSelectionMode: () => void;
  handleDeleteSelection: () => void;
  handleMemoListDensityChange: (density: MobileMemoListDensity) => void;
  handleRenderedClipCaptured: (page: MobileRenderedWebPage) => void;
  handleRenderedClipFailed: (message: string) => void;
  handleRestoreRevision: (memo: MemoDetail) => Promise<void>;
  incomingClipCaptureUrl: string | null;
  isMergingMemos: boolean;
  isMovingMemos: boolean;
  isPinningMemos: boolean;
  isSelectionActionBusy: boolean;
  isSharingMemo: boolean;
  listDescription: string;
  memoListDensity: MobileMemoListDensity;
  memoSortMode: MemoSortMode;
  memoView: "notebook" | "trash";
  moveSelectionError?: string | null;
  nextSelectionPinValue: boolean;
  notebooks: Notebook[];
  notesActionsOpen: boolean;
  onCloseCreateChoice: () => void;
  onCloseNotesActions: () => void;
  onCloseRevision: () => void;
  onCloseSelectionMore: () => void;
  onCloseSelectionMove: () => void;
  onCloseTagFilter: () => void;
  onCloseTemplatePicker: () => void;
  onClipFromClipboard: () => void;
  onCreateBlank: () => void;
  onCreateFromTemplate: () => void;
  onCreateWithSeed: (seed: MobileCreateMemoSeed) => void;
  onMergeSelection: () => void;
  onMoveSelection: (notebookId: string) => void;
  onOpenSelectionMore: () => void;
  onOpenSelectionMove: () => void;
  onOpenTagFilter: () => void;
  onPinSelection: () => void;
  onSelectTagFilter: (tag: string | null) => void;
  onShareMemo: (memo: MemoSummary) => void;
  onShareMemoImage: (memo: MemoSummary) => void;
  pinnedFirst?: boolean;
  onPinnedFirstChange: (enabled: boolean) => void;
  onSortModeChange: (sort: MemoSortMode) => void;
  revisionMemo: MemoDetail | null;
  safeAreaBottom: number;
  selectedMemoIds: Set<string>;
  selectedMemos: MemoSummary[];
  selectedTag: string | null;
  selectionMode: boolean;
  selectionMoreOpen: boolean;
  selectionMoveOpen: boolean;
  shareImportKind: "article" | "wechat" | null;
  tagFilterPickerOpen: boolean;
  templatePickerOpen: boolean;
  toggleVisibleSelection: (ids: string[]) => void;
  visibleMemos: MemoSummary[];
}) => (
  <>
    {tagFilterPickerOpen ? (
      <TagPickerModal
        allowCreate={false}
        dataScope={dataScope}
        description="选择一个标签，只查看带有该标签的笔记"
        maxSelections={1}
        onChange={(tags) => onSelectTagFilter(tags[0] ?? null)}
        onClose={onCloseTagFilter}
        selectedTags={selectedTag ? [selectedTag] : []}
        title="按标签筛选"
        visible
      />
    ) : null}

    {revisionMemo ? (
      <RevisionHistoryModal
        memo={revisionMemo}
        onClose={onCloseRevision}
        onRestored={handleRestoreRevision}
      />
    ) : null}

    <MobileCreateChoiceModal
      bottomOffset={58 + safeAreaBottom}
      canCreate={canCreateMemo}
      onBlank={onCreateBlank}
      onClipboard={onClipFromClipboard}
      onClose={onCloseCreateChoice}
      onTemplate={onCreateFromTemplate}
      visible={createChoiceOpen}
    />

    <MobileTemplatePickerModal
      bottomOffset={58 + safeAreaBottom}
      client={client}
      onClose={onCloseTemplatePicker}
      onSelect={onCreateWithSeed}
      visible={templatePickerOpen}
    />

    <Modal animationType="fade" statusBarTranslucent transparent visible={shareImportKind !== null}>
      <View style={styles.shareImportBackdrop}>
        <View style={styles.shareImportCard}>
          <ActivityIndicator color="#525b66" size="large" />
          <Text style={styles.shareImportTitle}>
            {shareImportKind === "wechat" ? "正在导入微信聊天记录" : "正在剪藏文章"}
          </Text>
          <Text style={styles.shareImportDescription}>
            {shareImportKind === "wechat" ? "正在保存消息和附件…" : "正在提取标题、正文和图片链接…"}
          </Text>
        </View>
        {incomingClipCaptureUrl ? (
          <MobileWebClipCapture
            onCaptured={handleRenderedClipCaptured}
            onFailed={handleRenderedClipFailed}
            url={incomingClipCaptureUrl}
          />
        ) : null}
      </View>
    </Modal>

    {selectionMoveOpen ? (
      <MoveSelectionModal
        bottomOffset={58 + safeAreaBottom}
        errorMessage={moveSelectionError}
        isMoving={isMovingMemos}
        notebooks={notebooks}
        onClose={onCloseSelectionMove}
        onMove={onMoveSelection}
        selectedCount={selectedMemoIds.size}
        selectedNotebookId={resolveCommonSelectionNotebookId(selectedMemos)}
        visible
      />
    ) : null}

    {notesActionsOpen ? (
      <NotesActionsModal
        bottomOffset={52 + safeAreaBottom}
        canClipFromClipboard={canCreateMemo}
        canEnterSelection={visibleMemos.length > 0}
        memoListDensity={memoListDensity}
        memoSortMode={memoSortMode}
        listDescription={listDescription}
        listTitle={memoView === "trash" ? "回收站" : selectedTag ? `#${selectedTag}` : activeNotebook?.name ?? "全部笔记"}
        onClipFromClipboard={() => {
          onCloseNotesActions();
          onClipFromClipboard();
        }}
        onClose={onCloseNotesActions}
        onEnterSelection={() => {
          onCloseNotesActions();
          enterSelectionMode();
        }}
        onMemoListDensityChange={handleMemoListDensityChange}
        onOpenTagFilter={() => {
          onCloseNotesActions();
          onOpenTagFilter();
        }}
        pinnedFirst={pinnedFirst}
        onPinnedFirstChange={onPinnedFirstChange}
        onSortModeChange={onSortModeChange}
        selectionMode={selectionMode}
        visible
      />
    ) : null}

    {selectionMoreOpen ? (
      <SelectionMoreModal
        bottomOffset={58 + safeAreaBottom}
        canMerge={memoView !== "trash" && selectedMemoIds.size >= 2 && !isMergingMemos}
        canPin={memoView !== "trash" && selectedMemoIds.size > 0 && !isPinningMemos}
        canShare={memoView !== "trash" && selectedMemoIds.size === 1 && selectedMemos.length === 1 && !selectedMemos[0]?.isDeleted && !isSharingMemo}
        canToggleVisibleSelection={canToggleVisibleSelection}
        onClear={clearSelection}
        onClose={onCloseSelectionMore}
        onMerge={() => {
          onCloseSelectionMore();
          onMergeSelection();
        }}
        onPin={() => {
          onCloseSelectionMore();
          onPinSelection();
        }}
        onShare={() => {
          const memo = selectedMemos[0];
          if (!memo) return;
          onCloseSelectionMore();
          onShareMemo(memo);
        }}
        onShareImage={() => {
          const memo = selectedMemos[0];
          if (!memo) return;
          onCloseSelectionMore();
          onShareMemoImage(memo);
        }}
        onToggleVisibleSelection={() => {
          onCloseSelectionMore();
          toggleVisibleSelection(visibleMemos.map((memo) => memo.id));
        }}
        pinLabel={nextSelectionPinValue ? "置顶" : "取消置顶"}
        selectedCount={selectedMemoIds.size}
        selectionToggleLabel={allVisibleMemosSelected ? "全不选当前列表" : "全选当前列表"}
        visible
      />
    ) : null}

    {activeView === "notes" && selectionMode ? (
      <SelectionActionBar
        bottomInset={safeAreaBottom}
        canMove={memoView !== "trash" && selectedMemoIds.size > 0}
        isBusy={isSelectionActionBusy}
        isTrashView={memoView === "trash"}
        onDelete={handleDeleteSelection}
        onMore={onOpenSelectionMore}
        onMove={onOpenSelectionMove}
        selectedCount={selectedMemoIds.size}
      />
    ) : null}
  </>
);
