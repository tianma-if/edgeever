import { memo, useMemo, useRef, useState, type ReactNode } from "react";
import type { MemoFilterMode, MemoSortMode } from "@edgeever/client/mobile";
import { DEFAULT_MEMO_TITLE, getMemoListTimestamp, getNotebookDescendantMemoCount, type MemoSummary, type Notebook } from "@edgeever/shared/mobile-native";
import { toggleMobileMemoFilterMode } from "@edgeever/shared/mobile-ui";
import { FlatList, Keyboard, Platform, RefreshControl, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector, MouseButton, PointerType } from "react-native-gesture-handler";
import {
  ActivityIndicator,
  Check,
  ChevronDown,
  ChevronLeft,
  GitBranch,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  MoreHorizontal,
  PenTool,
  PieChart,
  Plus,
  RotateCcw,
  Search,
  Star,
  Table2,
  Tag,
  Workflow,
  X,
} from "../components/icons";
import { NotebookAppearanceBadge } from "../components/NotebookAppearanceBadge";
import { Pressable, Text, TextInput } from "../components/LocalizedText";
import { resolveMobileNotebookPresentation } from "../lib/mobile-notebook-appearance";
import { resolveMobileMemoTypePresentation, type MobileMemoTypeKind } from "../lib/mobile-memo-type";
import { resolveMobileMemoListTags } from "../lib/mobile-tags";
import type { MobileBootstrapProgress } from "../lib/local-mirror";
import { useMobileLocale, getMobileCatalog } from "../lib/mobile-locale";
import { useMobileTheme } from "../lib/mobile-theme";
import type { MobileMemoListDensity } from "../lib/preferences";
import { formatMemoListTimestampText } from "./workspace-utils";
import { styles } from "./workspace-styles";

type MemoView = "notebook" | "trash";

export const NotesView = ({
  activeNotebook,
  detectedClipboardUrl = null,
  error,
  initialSyncProgress,
  isError,
  isLoading,
  isLoadingMore,
  isRefreshing,
  memoFilterMode,
  memoListDensity,
  memoSortMode,
  memoView,
  memos,
  notebooks,
  onCreate,
  onCreateFromTemplate,
  onClearTag,
  onClearSelection,
  onClipDetectedClipboardUrl,
  onDismissDetectedClipboardUrl,
  onFilterModeChange,
  canSwipeOpenNotebookDrawer = false,
  onNotebookDrawerDragEnd,
  onNotebookDrawerDragStart,
  onNotebookDrawerDragUpdate,
  onOpenActions,
  onOpenTagFilter,
  onOpenNotebookPicker,
  onMemoLongPress,
  onMemoPress,
  onLoadMore,
  onRefresh,
  onRetry,
  onSearchTextChange,
  onSetMemoView,
  searchText,
  selectedTag,
  showDescendantNotes,
  totalMemoCount,
  selectedMemoIds,
  selectionMode,
}: {
  activeNotebook: Notebook | null;
  detectedClipboardUrl?: string | null;
  error: unknown;
  initialSyncProgress: MobileBootstrapProgress | null;
  isError: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  isRefreshing: boolean;
  memoFilterMode: MemoFilterMode;
  memoListDensity: MobileMemoListDensity;
  memoSortMode: MemoSortMode;
  memoView: MemoView;
  memos: MemoSummary[];
  notebooks: Notebook[];
  onCreate: () => void;
  onCreateFromTemplate?: () => void;
  onClearTag: () => void;
  onClearSelection: () => void;
  onClipDetectedClipboardUrl?: (url: string) => void;
  onDismissDetectedClipboardUrl?: (url: string) => void;
  onFilterModeChange: (filterMode: MemoFilterMode) => void;
  canSwipeOpenNotebookDrawer?: boolean;
  onNotebookDrawerDragEnd?: (translationX: number, velocityX: number) => void;
  onNotebookDrawerDragStart?: () => void;
  onNotebookDrawerDragUpdate?: (translationX: number) => void;
  onOpenActions: () => void;
  onOpenTagFilter: () => void;
  onOpenNotebookPicker: () => void;
  onMemoLongPress: (memo: MemoSummary) => void;
  onMemoPress: (memoId: string) => void;
  onLoadMore: () => void;
  onRefresh: () => void;
  onRetry: () => void;
  onSearchTextChange: (value: string) => void;
  onSetMemoView: (memoView: MemoView) => void;
  searchText: string;
  selectedTag: string | null;
  showDescendantNotes: boolean;
  totalMemoCount: number;
  selectionMode: boolean;
  selectedMemoIds: Set<string>;
}) => {
  const { resolvedTheme } = useMobileTheme();
  const { translate } = useMobileLocale();
  const [searchFocused, setSearchFocused] = useState(false);
  const searchActive = searchText.trim().length > 0;
  const filterActive = memoFilterMode !== "all" || Boolean(selectedTag);
  // With sub-notebooks hidden, an empty parent must not look like its notes are gone.
  const hiddenDescendantMemoCount = !showDescendantNotes && memoView === "notebook" && activeNotebook && !searchActive && !filterActive
    ? getNotebookDescendantMemoCount(notebooks, activeNotebook.id)
    : 0;
  const searchStatusLabel = translate("正在搜索");
  const searchResultLabel = translate(`${totalMemoCount} 条结果`);
  const exitSearchLabel = translate("退出搜索");
  const activeFilterLabel = selectedTag
    ? `#${selectedTag}`
    : memoFilterMode === "pinned"
      ? translate("置顶")
      : memoFilterMode === "tagged"
        ? translate("有标签")
        : translate("无标签");
  const filterResultLabel = translate(`筛选：${activeFilterLabel} · ${totalMemoCount} 条`);
  const resetFilterLabel = translate("重置");
  const drawerDragActiveRef = useRef(false);
  const swipeEnabled = Boolean(
    canSwipeOpenNotebookDrawer
    && onNotebookDrawerDragStart
    && onNotebookDrawerDragUpdate
    && onNotebookDrawerDragEnd,
  );
  const openDrawerSwipeGesture = useMemo(
    () => Gesture.Pan()
      .enabled(swipeEnabled)
      .activeOffsetX(20)
      .failOffsetX(-10)
      .failOffsetY([-12, 12])
      .minPointers(1)
      .maxPointers(1)
      .runOnJS(true)
      .onStart(() => {
        drawerDragActiveRef.current = true;
        onNotebookDrawerDragStart?.();
      })
      .onUpdate((event) => {
        if (drawerDragActiveRef.current) {
          onNotebookDrawerDragUpdate?.(event.translationX);
        }
      })
      .onEnd((event) => {
        if (!drawerDragActiveRef.current) {
          return;
        }
        drawerDragActiveRef.current = false;
        onNotebookDrawerDragEnd?.(event.translationX, event.velocityX);
      })
      .onFinalize(() => {
        if (!drawerDragActiveRef.current) {
          return;
        }
        drawerDragActiveRef.current = false;
        onNotebookDrawerDragEnd?.(0, 0);
      }),
    [onNotebookDrawerDragEnd, onNotebookDrawerDragStart, onNotebookDrawerDragUpdate, swipeEnabled],
  );

  return (
    <GestureDetector gesture={openDrawerSwipeGesture}>
    <View style={styles.viewBody}>
      <View style={styles.mobileListHeader}>
        {selectionMode ? (
          <View style={styles.mobileSelectionHeader}>
            <Pressable accessibilityLabel="取消选择" accessibilityRole="button" onPress={onClearSelection} style={styles.mobileSelectionClose}>
              <X color="#64748b" size={19} />
            </Pressable>
            <Text style={styles.mobileSelectionTitle}>{selectedMemoIds.size > 0 ? translate(`已选择 ${selectedMemoIds.size} 条`) : "选择笔记"}</Text>
            <View style={styles.iconButtonPlaceholder} />
          </View>
        ) : null}
        <View style={styles.mobileListTitleRow}>
          <Pressable
            accessibilityLabel={memoView === "trash" || selectedTag ? "返回笔记列表" : "切换笔记本"}
            accessibilityRole="button"
            onPress={memoView === "trash" ? () => onSetMemoView("notebook") : selectedTag ? onClearTag : onOpenNotebookPicker}
            style={styles.mobileNotebookTitleButton}
          >
            {memoView === "trash" || selectedTag ? <ChevronLeft color="#475569" size={18} /> : null}
            {memoView === "notebook" && !selectedTag && activeNotebook ? (
              <NotebookAppearanceBadge notebook={activeNotebook} size={16} />
            ) : null}
            {(() => {
              const titlePresentation = memoView === "notebook" && !selectedTag && activeNotebook
                ? resolveMobileNotebookPresentation(activeNotebook, { dark: resolvedTheme === "dark" })
                : null;
              return (
                <Text
                  numberOfLines={1}
                  style={[
                    styles.mobileNotebookTitle,
                    titlePresentation?.titleColor ? { color: titlePresentation.titleColor } : null,
                    titlePresentation?.isBold ? { fontWeight: "800" } : null,
                  ]}
                >
                  {memoView === "trash" ? "回收站" : selectedTag ? `#${selectedTag}` : activeNotebook?.name ?? "全部笔记"}
                </Text>
              );
            })()}
            {memoView === "notebook" && !selectedTag ? <ChevronDown color="#64748b" size={16} /> : null}
          </Pressable>
          <Pressable accessibilityLabel={selectionMode ? "批量操作" : "列表选项"} accessibilityRole="button" hitSlop={6} onPress={onOpenActions} style={styles.mobileMoreButton}>
            <MoreHorizontal color="#525b66" size={20} />
          </Pressable>
        </View>

        <>
          <View style={styles.mobileSearchRow}>
              <View style={[styles.mobileSearchButton, (searchActive || searchFocused) && styles.mobileSearchButtonActive]}>
                <Search color={searchActive || searchFocused ? "#2a3037" : "#525b66"} size={17} />
                <TextInput
                  accessibilityLabel="搜索笔记"
                  autoCapitalize="none"
                  autoCorrect={false}
                  onBlur={() => setSearchFocused(false)}
                  onChangeText={onSearchTextChange}
                  onFocus={() => setSearchFocused(true)}
                  placeholder="搜索笔记"
                  placeholderTextColor="#94a3b8"
                  returnKeyType="search"
                  selectionColor={resolvedTheme === "dark" ? "#b6b6b8" : "#2a3037"}
                  style={styles.mobileSearchInput}
                  value={searchText}
                />
                {searchText ? (
                  <Pressable accessibilityLabel="清空搜索" accessibilityRole="button" hitSlop={6} onPress={() => onSearchTextChange("")} style={styles.mobileSearchClearButton}>
                    <X color="#525b66" size={14} />
                  </Pressable>
                ) : null}
              </View>
              {searchFocused ? (
                <Pressable
                  accessibilityLabel="取消"
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() => {
                    if (searchText) {
                      onSearchTextChange("");
                    }
                    Keyboard.dismiss();
                    setSearchFocused(false);
                  }}
                  style={styles.mobileSearchCancelButton}
                >
                  <Text style={styles.mobileSearchCancelText}>取消</Text>
                </Pressable>
              ) : (
                <>
                  <MobileFilterButton
                    active={memoFilterMode === "pinned"}
                    icon={<Star color={memoFilterMode === "pinned" ? "#ffffff" : "#525b66"} size={18} />}
                    label="置顶"
                    onPress={() => onFilterModeChange(toggleMobileMemoFilterMode(memoFilterMode, "pinned"))}
                  />
                  <MobileFilterButton
                    active={Boolean(selectedTag)}
                    icon={<Tag color={selectedTag ? "#ffffff" : "#525b66"} size={18} />}
                    label={selectedTag ? `#${selectedTag}` : "按标签筛选"}
                    onPress={onOpenTagFilter}
                  />
                </>
              )}
          </View>
          {searchActive || filterActive ? (
            <View accessibilityLiveRegion="polite" style={[styles.mobileListConstraint, !searchActive && styles.mobileListConstraintFilter]}>
              {searchActive ? (
                <View style={styles.mobileSearchStatusPill}>
                  <Search color="#ffffff" size={12} />
                  <Text style={styles.mobileSearchStatusPillText}>{searchStatusLabel}</Text>
                </View>
              ) : null}
              <Text numberOfLines={1} style={[styles.mobileListConstraintText, !searchActive && styles.mobileListConstraintTextFilter]}>
                {searchActive ? searchResultLabel : filterResultLabel}
              </Text>
              <Pressable
                accessibilityLabel={searchActive ? exitSearchLabel : resetFilterLabel}
                accessibilityRole="button"
                onPress={searchActive ? () => onSearchTextChange("") : selectedTag ? onClearTag : () => onFilterModeChange("all")}
              >
                <Text style={[styles.mobileListConstraintAction, !searchActive && styles.mobileListConstraintActionFilter]}>
                  {searchActive ? exitSearchLabel : resetFilterLabel}
                </Text>
              </Pressable>
            </View>
          ) : null}
          {detectedClipboardUrl && memoView === "notebook" && !selectionMode && onClipDetectedClipboardUrl && onDismissDetectedClipboardUrl ? (
            <View accessibilityLiveRegion="polite" style={styles.clipboardPromptBanner}>
              <View style={styles.clipboardPromptCopy}>
                <Text style={styles.clipboardPromptTitle}>检测到剪贴板链接</Text>
                <Text numberOfLines={1} style={styles.clipboardPromptUrl}>{detectedClipboardUrl}</Text>
              </View>
              <View style={styles.clipboardPromptActions}>
                <Pressable
                  accessibilityLabel="剪藏"
                  accessibilityRole="button"
                  onPress={() => onClipDetectedClipboardUrl(detectedClipboardUrl)}
                  style={styles.clipboardPromptButton}
                >
                  <Text style={styles.clipboardPromptButtonText}>剪藏</Text>
                </Pressable>
                <Pressable
                  accessibilityLabel="忽略"
                  accessibilityRole="button"
                  onPress={() => onDismissDetectedClipboardUrl(detectedClipboardUrl)}
                  style={styles.clipboardPromptDismissButton}
                >
                  <Text style={styles.clipboardPromptDismissText}>忽略</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </>
      </View>

    <MemoList
      emptyActions={memoView === "notebook" && !searchActive && !filterActive
        ? notebooks.length === 0
          ? [{ label: "新建笔记本", onPress: onOpenNotebookPicker, variant: "primary" as const }]
          : [
            { label: "新建笔记", onPress: onCreate, variant: "primary" as const },
            ...(onCreateFromTemplate
              ? [{ label: "从模板新建", onPress: onCreateFromTemplate, variant: "secondary" as const }]
              : []),
          ]
        : undefined}
      emptyDescription={hiddenDescendantMemoCount > 0 ? `子笔记本中还有 ${hiddenDescendantMemoCount} 条笔记。可以打开子笔记本查看，或在设置中开启“父笔记本中显示子笔记本笔记”。` : searchActive ? "换个关键词再试" : filterActive ? "试试切换筛选条件，或调整搜索关键词。" : memoView === "trash" ? "删除的笔记会显示在这里。" : notebooks.length === 0 ? "先创建一个笔记本，再开始记录。" : "先创建一条笔记，之后可以在这里快速预览、搜索和批量整理。"}
      emptyTitle={hiddenDescendantMemoCount > 0 ? "本级暂无笔记" : searchActive ? "没有找到匹配笔记" : filterActive ? "没有符合筛选的笔记" : memoView === "trash" ? "回收站为空" : notebooks.length === 0 ? "暂无笔记本" : "暂无笔记"}
      error={error}
      initialSyncProgress={initialSyncProgress}
      isError={isError}
      isLoading={isLoading}
      isLoadingMore={isLoadingMore}
      isRefreshing={isRefreshing}
      listDensity={memoListDensity}
      selectedTag={selectedTag}
      sortMode={memoView === "trash" ? "updated-desc" : memoSortMode}
      memos={memos}
      onMemoLongPress={onMemoLongPress}
      onMemoPress={onMemoPress}
      onLoadMore={onLoadMore}
      onRefresh={onRefresh}
      onRetry={onRetry}
      selectionMode={selectionMode}
      selectedMemoIds={selectedMemoIds}
    />
    </View>
    </GestureDetector>
  );
};


const MemoList = ({
  emptyActions,
  emptyDescription,
  emptyTitle,
  isError,
  initialSyncProgress,
  isLoading,
  isLoadingMore = false,
  isRefreshing,
  listDensity,
  selectedTag = null,
  sortMode,
  memos,
  onMemoLongPress,
  onMemoPress,
  onLoadMore,
  onRefresh,
  onRetry,
  selectionMode = false,
  selectedMemoIds = new Set(),
}: {
  emptyActions?: Array<{ label: string; onPress: () => void; variant?: "primary" | "secondary" }>;
  emptyDescription: string;
  emptyTitle: string;
  error?: unknown;
  isError: boolean;
  initialSyncProgress: MobileBootstrapProgress | null;
  isLoading: boolean;
  isLoadingMore?: boolean;
  isRefreshing: boolean;
  listDensity: MobileMemoListDensity;
  selectedTag?: string | null;
  sortMode: MemoSortMode;
  memos: MemoSummary[];
  onMemoLongPress?: (memo: MemoSummary) => void;
  onMemoPress: (memoId: string) => void;
  onLoadMore?: () => void;
  onRefresh: () => void;
  onRetry?: () => void;
  selectionMode?: boolean;
  selectedMemoIds?: Set<string>;
}) => {
  const { resolvedTheme } = useMobileTheme();
  const { translate } = useMobileLocale();
  const { width } = useWindowDimensions();
  const columnCount = width >= 1000 ? 3 : width >= 600 ? 2 : 1;
  const hasInitialSyncProgress = initialSyncProgress !== null;
  const loadedCount = initialSyncProgress?.loadedCount ?? 0;
  const totalCount = initialSyncProgress?.totalCount ?? 0;
  const progressPercent = totalCount > 0 ? Math.min(100, Math.round((loadedCount / totalCount) * 100)) : 0;
  const progressTitle = translate("正在同步笔记");
  const progressDescription = totalCount > 0
    ? translate(`已加载 ${loadedCount} / ${totalCount} 条笔记`)
    : translate("正在准备首次同步…");
  const loadingTitle = hasInitialSyncProgress ? progressTitle : translate("正在加载笔记");
  const loadingDescription = hasInitialSyncProgress
    ? progressDescription
    : translate("正在加载笔记本和笔记…");

  if ((isLoading || hasInitialSyncProgress) && memos.length === 0) {
    return (
      <View accessibilityLabel={loadingTitle} accessibilityLiveRegion="polite" style={styles.memoListStateWrap}>
        <View style={styles.memoListLoadingCard}>
          <ActivityIndicator color="#525b66" size="large" />
          <Text style={styles.memoListLoadingTitle}>{loadingTitle}</Text>
          <Text style={styles.memoListLoadingDescription}>{loadingDescription}</Text>
          {totalCount > 0 ? (
            <View style={styles.memoSyncProgressTrack}>
              <View style={[styles.memoSyncProgressFill, { width: `${progressPercent}%` }]} />
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  if (isError && memos.length === 0) {
    return (
      <View style={styles.memoListStateWrap}>
        <View style={styles.memoListErrorCard}>
          <Text style={styles.memoListErrorTitle}>暂时没有拉到笔记</Text>
          <Text style={styles.memoListErrorDescription}>网络波动或应用从后台恢复可能短暂中断了同步。这里不会把它当作空笔记本。</Text>
        {onRetry ? (
          <Pressable accessibilityLabel="重试加载" accessibilityRole="button" onPress={onRetry} style={styles.memoListRetryButton}>
            <RotateCcw color="#92400e" size={17} />
            <Text style={styles.memoListRetryText}>重试</Text>
          </Pressable>
        ) : null}
        </View>
      </View>
    );
  }

  return (
    <FlatList
      contentContainerStyle={memos.length === 0 ? styles.emptyList : [styles.list, columnCount > 1 && styles.memoGridList]}
      data={memos}
      initialNumToRender={10}
      key={`memo-list-${columnCount}`}
      keyExtractor={(memo) => memo.id}
      maxToRenderPerBatch={8}
      numColumns={columnCount}
      onEndReached={onLoadMore}
      onEndReachedThreshold={0.35}
      removeClippedSubviews={Platform.OS === "android"}
      refreshControl={(
        <RefreshControl
          colors={[resolvedTheme === "dark" ? "#dddddf" : "#2a3037"]}
          onRefresh={onRefresh}
          progressBackgroundColor={resolvedTheme === "dark" ? "#27282a" : "#ffffff"}
          refreshing={isRefreshing}
          tintColor={resolvedTheme === "dark" ? "#b6b6b8" : "#363c44"}
        />
      )}
      showsVerticalScrollIndicator={false}
      style={styles.memoList}
      renderItem={({ item }) => (
        <View style={columnCount === 1 ? undefined : columnCount === 2 ? styles.memoGridCellHalf : styles.memoGridCellThird}>
          <MemoCard
            memo={item}
            listDensity={listDensity}
            resolvedTheme={resolvedTheme}
            selectedTag={selectedTag}
            sortMode={sortMode}
            onLongPress={!selectionMode && onMemoLongPress ? () => onMemoLongPress(item) : undefined}
            onPress={() => onMemoPress(item.id)}
            selected={selectedMemoIds.has(item.id)}
            selectionMode={selectionMode}
          />
        </View>
      )}
      ListEmptyComponent={
        <View style={styles.memoListEmptyCard}>
          <Text style={styles.emptyTitle}>{emptyTitle}</Text>
          <Text style={styles.mutedText}>{emptyDescription}</Text>
          {emptyActions && emptyActions.length > 0 ? (
            <View style={styles.emptyActionRow}>
              {emptyActions.map((action) => {
                const isSecondary = action.variant === "secondary";
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={action.label}
                    onPress={action.onPress}
                    style={isSecondary ? styles.emptyActionSecondaryButton : styles.emptyActionButton}
                  >
                    {isSecondary
                      ? <LayoutTemplate color="#2a3037" size={16} />
                      : <Plus color="#ffffff" size={18} />}
                    <Text style={isSecondary ? styles.emptyActionSecondaryButtonText : styles.emptyActionButtonText}>
                      {action.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      }
      ListHeaderComponent={hasInitialSyncProgress ? (
          <View accessibilityLiveRegion="polite" style={styles.memoSyncBanner}>
            <ActivityIndicator color="#525b66" size="small" />
            <View style={styles.memoSyncBannerContent}>
              <Text style={styles.memoSyncBannerTitle}>{progressTitle}</Text>
              <Text style={styles.memoSyncBannerDescription}>{progressDescription}</Text>
              <View style={styles.memoSyncProgressTrack}>
                <View style={[styles.memoSyncProgressFill, { width: `${progressPercent}%` }]} />
              </View>
            </View>
          </View>
        ) : isError ? (
          <View accessibilityLiveRegion="polite" style={styles.memoSyncErrorBanner}>
            <View style={styles.memoSyncBannerContent}>
              <Text style={styles.memoSyncErrorBannerTitle}>{translate("同步已暂停")}</Text>
              <Text style={styles.memoSyncErrorBannerDescription}>
                {translate("已加载的笔记仍可使用，请检查网络后重试。")}
              </Text>
            </View>
            {onRetry ? (
              <Pressable accessibilityRole="button" onPress={onRetry} style={styles.memoSyncErrorRetryButton}>
                <RotateCcw color="#92400e" size={15} />
                <Text style={styles.memoListRetryText}>{translate("重试")}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      ListFooterComponent={isLoadingMore ? <ActivityIndicator color="#525b66" style={styles.listLoadingFooter} /> : null}
      updateCellsBatchingPeriod={32}
      windowSize={7}
    />
  );
};


const MobileFilterButton = ({ active, icon, label, onPress }: { active: boolean; icon: ReactNode; label: string; onPress: () => void }) => (
  <Pressable
    accessibilityLabel={label}
    accessibilityRole="button"
    accessibilityState={{ selected: active }}
    onPress={onPress}
    style={[styles.mobileFilterButton, active && styles.mobileFilterButtonActive]}
  >
    {icon}
  </Pressable>
);

const renderMemoTypeIcon = (kind: MobileMemoTypeKind) => {
  const iconProps = { color: "#475569", size: 11 };
  switch (kind) {
    case "mind-map":
      return <GitBranch {...iconProps} />;
    case "flowchart":
      return <Workflow {...iconProps} />;
    case "architecture":
      return <Layers {...iconProps} />;
    case "table":
      return <Table2 {...iconProps} />;
    case "poster":
      return <ImageIcon {...iconProps} />;
    case "whiteboard":
      return <PenTool {...iconProps} />;
    case "infographic":
      return <PieChart {...iconProps} />;
  }
};

const MemoCard = memo(function MemoCard({
  listDensity,
  memo,
  resolvedTheme: _resolvedTheme,
  selectedTag = null,
  sortMode,
  onLongPress,
  onPress,
  selected = false,
  selectionMode = false,
}: {
  listDensity: MobileMemoListDensity;
  memo: MemoSummary;
  resolvedTheme: "light" | "dark";
  selectedTag?: string | null;
  sortMode: MemoSortMode;
  onLongPress?: () => void;
  onPress: () => void;
  selected?: boolean;
  selectionMode?: boolean;
}) {
  const { preference: localePreference, resolvedLocale } = useMobileLocale();
  const memoTitle = memo.title?.trim() || DEFAULT_MEMO_TITLE;
  const memoType = resolveMobileMemoTypePresentation(memo, resolvedLocale);
  const listTags = resolveMobileMemoListTags(memo.tags, { listDensity, selectedTag });
  const listTimestamp = getMemoListTimestamp(memo, sortMode);
  const listTimestampText = formatMemoListTimestampText(
    listTimestamp,
    localePreference,
    getMobileCatalog(resolvedLocale).mobile.notes.created,
  );
  const handledLongPressRef = useRef(false);
  const rightClickGesture = Gesture.Tap()
    .mouseButton(MouseButton.RIGHT)
    .runOnJS(true)
    .onEnd((event, success) => {
      if (success && event.pointerType === PointerType.MOUSE && !selectionMode) onLongPress?.();
    });
  return (
    <GestureDetector gesture={rightClickGesture}>
      <View
        style={[
          styles.memoCard,
          listDensity === "compact" && styles.memoCardCompact,
          selected && styles.memoCardSelected,
        ]}
      >
        {selectionMode ? (
          <Pressable
            accessibilityLabel={`${selected ? "取消选择" : "选择"} ${memoTitle}`}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={onPress}
            style={styles.memoSelectionButton}
          >
            <View style={[styles.selectionIndicator, selected && styles.selectionIndicatorActive]}>
              {selected ? <Check color="#ffffff" size={14} /> : null}
            </View>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityHint={selectionMode ? undefined : getMobileCatalog(resolvedLocale).mobile.notes.selectHint}
          accessibilityLabel={memoType ? `${memoTitle}, ${memoType.label}` : memoTitle}
          accessibilityRole="button"
          delayLongPress={520}
          onLongPress={onLongPress ? () => {
            handledLongPressRef.current = true;
            onLongPress();
          } : undefined}
          onPress={() => {
            if (handledLongPressRef.current) {
              handledLongPressRef.current = false;
              return;
            }
            onPress();
          }}
          style={[styles.memoCardContent, listDensity === "compact" && styles.memoCardContentCompact, selectionMode && styles.memoCardContentWithSelection]}
        >
          <View style={styles.memoCardTop}>
            {memo.isPinned ? (
              <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.memoPinnedStar}>★</Text>
            ) : null}
            <Text numberOfLines={1} style={styles.memoTitle}>
              {memoTitle}
            </Text>
            {memoType ? (
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.memoTypeBadge}>
                {renderMemoTypeIcon(memoType.kind)}
                <Text numberOfLines={1} style={styles.memoTypeBadgeText}>
                  {memoType.label}
                </Text>
              </View>
            ) : null}
          </View>
          {listDensity === "preview" ? (
            memoType ? (
              memoType.countsText ? (
                <View style={styles.memoStructuredPreview}>
                  <Text numberOfLines={1} style={styles.memoStructuredPreviewMeta}>
                    {memoType.countsText}
                  </Text>
                  {memoType.detailText ? (
                    <Text numberOfLines={1} style={styles.memoStructuredPreviewDetail}>
                      {memoType.detailText}
                    </Text>
                  ) : null}
                </View>
              ) : (
                <Text numberOfLines={2} style={styles.memoExcerpt}>
                  {memoType.fallbackPreviewText}
                </Text>
              )
            ) : (
              <Text numberOfLines={2} style={styles.memoExcerpt}>
                {memo.excerpt || "空笔记"}
              </Text>
            )
          ) : null}
          <View style={[styles.memoMeta, listDensity === "compact" && styles.memoMetaCompact]}>
            <Text numberOfLines={1} style={styles.memoDate}>{listTimestampText}</Text>
            {listTags.visibleTags.length > 0 ? (
              <View style={styles.memoTagRow}>
                {listTags.visibleTags.map((tag) => (
                  <Text ellipsizeMode="tail" key={tag} numberOfLines={1} style={styles.tag}>
                    #{tag}
                  </Text>
                ))}
                {listTags.overflowCount > 0 ? (
                  <Text numberOfLines={1} style={styles.memoTagOverflow}>
                    +{listTags.overflowCount}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        </Pressable>
      </View>
    </GestureDetector>
  );
}, (previous, next) =>
  previous.memo === next.memo &&
  previous.listDensity === next.listDensity &&
  previous.resolvedTheme === next.resolvedTheme &&
  previous.selectedTag === next.selectedTag &&
  previous.sortMode === next.sortMode &&
  previous.selected === next.selected &&
  previous.selectionMode === next.selectionMode
);
