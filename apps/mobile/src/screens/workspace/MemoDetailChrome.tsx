import type { ReactNode } from "react";
import type { MemoDetail } from "@edgeever/shared/mobile-native";
import { Modal, ScrollView, Text as RNText, View, type StyleProp, type TextStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActivityIndicator,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  History,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "../../components/icons";
import { Pressable, Text, TextInput } from "../../components/LocalizedText";
import { formatMobileCopy, getMobileCatalog, type MobileLocale } from "../../lib/mobile-locale";
import {
  stripMobileOutlineLeadingEmoji,
  type MobileOutlineFlatRow,
} from "../../lib/mobile-outline";
import { beginEditorStartup } from "../../lib/startup-performance";
import type { MobileSyncQueueItem } from "../../lib/sync-queue";
import { styles } from "../workspace-styles";

export const DetailActionSheetItem = ({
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
  <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.actionSheetItem, disabled && styles.buttonDisabled]}>
    {icon}
    <Text style={[styles.actionSheetItemText, danger && styles.actionSheetItemTextDanger]}>{label}</Text>
  </Pressable>
);

export const HighlightedMetadataText = ({
  activeIndex,
  matchOffset,
  matches,
  numberOfLines,
  style,
  text,
}: {
  activeIndex: number;
  matchOffset: number;
  matches: Array<{ end: number; start: number }>;
  numberOfLines?: number;
  style: StyleProp<TextStyle>;
  text: string;
}) => {
  if (matches.length === 0) {
    return <RNText numberOfLines={numberOfLines} selectable style={style}>{text}</RNText>;
  }
  const content: ReactNode[] = [];
  let cursor = 0;
  matches.forEach((match, index) => {
    if (match.start > cursor) {
      content.push(text.slice(cursor, match.start));
    }
    content.push(
      <RNText
        key={`${match.start}-${match.end}`}
        style={activeIndex === matchOffset + index ? styles.noteSearchHighlightActive : styles.noteSearchHighlight}
      >
        {text.slice(match.start, match.end)}
      </RNText>,
    );
    cursor = match.end;
  });
  if (cursor < text.length) {
    content.push(text.slice(cursor));
  }
  return <RNText numberOfLines={numberOfLines} selectable style={style}>{content}</RNText>;
};

export const MemoDetailSyncBanners = ({
  memo,
  onAdoptCloudVersion,
  onCopyLocalDraft,
  onResolveSyncConflict,
  onRetrySync,
  syncError,
  syncStatus,
}: {
  memo: MemoDetail;
  onAdoptCloudVersion: (memo: MemoDetail) => void;
  onCopyLocalDraft: (memo: MemoDetail) => void;
  onResolveSyncConflict: (memo: MemoDetail) => void;
  onRetrySync: () => void;
  syncError: string | null;
  syncStatus: MobileSyncQueueItem["status"] | null;
}) => (
  <>
    {syncStatus === "conflict" ? (
      <View style={styles.conflictBanner}>
        <Text style={styles.conflictBannerText}>
          云端笔记已在其他标签页、设备，或离线期间被更新。可先复制本地草稿，再采用云端版本后继续编辑。
        </Text>
        {syncError ? <Text style={styles.conflictBannerText}>{syncError}</Text> : null}
        <View style={styles.conflictBannerActions}>
          <Pressable
            accessibilityLabel="采用云端并重新加载"
            accessibilityRole="button"
            onPress={() => onAdoptCloudVersion(memo)}
            style={styles.conflictBannerPrimaryButton}
          >
            <Text style={styles.conflictBannerPrimaryButtonText}>采用云端并重新加载</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="复制本地草稿"
            accessibilityRole="button"
            onPress={() => onCopyLocalDraft(memo)}
            style={styles.conflictBannerSecondaryButton}
          >
            <Text style={styles.conflictBannerSecondaryButtonText}>复制本地草稿</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="查看并处理同步冲突"
            accessibilityRole="button"
            onPress={() => onResolveSyncConflict(memo)}
            style={styles.conflictBannerSecondaryButton}
          >
            <Text style={styles.conflictBannerSecondaryButtonText}>更多</Text>
          </Pressable>
        </View>
      </View>
    ) : null}
    {(syncStatus === "error" || syncStatus === "pending") ? (
      <View style={syncStatus === "error" ? styles.syncErrorBanner : styles.syncPendingBanner}>
        <Text style={syncStatus === "error" ? styles.syncErrorBannerText : styles.syncPendingBannerText}>
          {syncStatus === "error"
            ? (syncError?.trim() || "本地改动未能上传到云端。内容仍保存在本机，可立即重试。")
            : (syncError?.trim() || "本地改动待上传。下拉刷新或点此可立即同步。")}
        </Text>
        <View style={styles.conflictBannerActions}>
          <Pressable
            accessibilityLabel="立即同步"
            accessibilityRole="button"
            onPress={onRetrySync}
            style={syncStatus === "error" ? styles.syncErrorBannerPrimaryButton : styles.syncPendingBannerPrimaryButton}
          >
            <Text style={styles.conflictBannerPrimaryButtonText}>立即同步</Text>
          </Pressable>
          {syncStatus === "error" ? (
            <Pressable
              accessibilityLabel="复制本地草稿"
              accessibilityRole="button"
              onPress={() => onCopyLocalDraft(memo)}
              style={styles.syncErrorBannerSecondaryButton}
            >
              <Text style={styles.syncErrorBannerSecondaryButtonText}>复制本地草稿</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    ) : null}
  </>
);

export const MemoDetailMetaSection = ({
  activeMatchIndex,
  closeNoteSearch,
  isSaving,
  locksRichTextEdit,
  memo,
  memoTagsText,
  memoTitle,
  metaStyle,
  metadataSearchMatches,
  moveSearchMatch,
  notebookName,
  onChangeSearchQuery,
  onRichEdit,
  openViewerTags,
  searchMatchCount,
  searchMatchLabel,
  searchOpen,
  searchQuery,
}: {
  activeMatchIndex: number;
  closeNoteSearch: () => void;
  isSaving: boolean;
  locksRichTextEdit: boolean;
  memo: MemoDetail;
  memoTagsText: string;
  memoTitle: string;
  metaStyle: object;
  metadataSearchMatches: {
    tags: Array<{ end: number; start: number }>;
    title: Array<{ end: number; start: number }>;
  };
  moveSearchMatch: (direction: 1 | -1) => void;
  notebookName: string;
  onChangeSearchQuery: (value: string) => void;
  onRichEdit: (memo: MemoDetail, initialFocus?: "body" | "title", initialBodyTargetJson?: string | null) => void;
  openViewerTags: () => void;
  searchMatchCount: number;
  searchMatchLabel: string;
  searchOpen: boolean;
  searchQuery: string;
}) => (
  <View style={metaStyle}>
    {!memo.isDeleted && !locksRichTextEdit ? (
      <Pressable
        accessibilityHint="进入编辑并聚焦标题"
        accessibilityLabel="编辑笔记标题"
        accessibilityRole="button"
        onPress={() => {
          beginEditorStartup();
          onRichEdit(memo, "title");
        }}
      >
        <HighlightedMetadataText
          activeIndex={activeMatchIndex}
          matchOffset={0}
          matches={metadataSearchMatches.title}
          style={styles.detailTitle}
          text={memoTitle}
        />
      </Pressable>
    ) : (
      <HighlightedMetadataText
        activeIndex={activeMatchIndex}
        matchOffset={0}
        matches={metadataSearchMatches.title}
        style={styles.detailTitle}
        text={memoTitle}
      />
    )}
    {searchOpen || memo.isDeleted ? (
      <View style={styles.detailMetaRow}>
        {memo.isDeleted ? (
          <View style={styles.detailNotebookButton}>
            <Text numberOfLines={1} selectable style={styles.detailNotebookName}>{notebookName}</Text>
            <ChevronDown color="#94a3b8" size={14} />
          </View>
        ) : (
          <Pressable
            accessibilityHint="更改笔记所属笔记本"
            accessibilityLabel="所在笔记本"
            accessibilityRole="button"
            disabled={isSaving}
            hitSlop={8}
            onPress={openViewerTags}
            style={styles.detailNotebookButton}
          >
            <Text numberOfLines={1} style={styles.detailNotebookName}>{notebookName}</Text>
            <ChevronDown color="#94a3b8" size={14} />
          </Pressable>
        )}
        <View style={styles.detailTagsGroup}>
          <Tag color="#64748b" size={13} />
          <HighlightedMetadataText
            activeIndex={activeMatchIndex}
            matchOffset={metadataSearchMatches.title.length}
            matches={metadataSearchMatches.tags}
            style={[styles.detailTagsInline, memo.tags.length === 0 && styles.detailTagsPlaceholder]}
            text={memoTagsText || "添加标签，用逗号分隔"}
          />
        </View>
      </View>
    ) : null}
    {searchOpen ? (
      <View style={styles.noteSearchPanel}>
        <Search color="#64748b" size={16} />
        <TextInput
          accessibilityLabel="在当前笔记内搜索"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={onChangeSearchQuery}
          onSubmitEditing={() => moveSearchMatch(1)}
          placeholder="搜索"
          placeholderTextColor="#94a3b8"
          returnKeyType="search"
          style={styles.noteSearchInput}
          value={searchQuery}
        />
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.noteSearchCount, searchQuery.trim() && searchMatchCount === 0 && styles.noteSearchCountEmpty]}
        >
          {searchMatchLabel}
        </Text>
        <Pressable
          accessibilityLabel="上一个搜索结果"
          accessibilityRole="button"
          disabled={searchMatchCount === 0}
          hitSlop={4}
          onPress={() => moveSearchMatch(-1)}
          style={[styles.noteSearchIconButton, searchMatchCount === 0 && styles.buttonDisabled]}
        >
          <ChevronUp color={searchMatchCount === 0 ? "#cbd5e1" : "#2a3037"} size={18} />
        </Pressable>
        <Pressable
          accessibilityLabel="下一个搜索结果"
          accessibilityRole="button"
          disabled={searchMatchCount === 0}
          hitSlop={4}
          onPress={() => moveSearchMatch(1)}
          style={[styles.noteSearchIconButton, searchMatchCount === 0 && styles.buttonDisabled]}
        >
          <ChevronDown color={searchMatchCount === 0 ? "#cbd5e1" : "#2a3037"} size={18} />
        </Pressable>
        <Pressable
          accessibilityLabel="关闭搜索"
          accessibilityRole="button"
          hitSlop={4}
          onPress={closeNoteSearch}
          style={styles.noteSearchIconButton}
        >
          <X color="#2a3037" size={16} />
        </Pressable>
      </View>
    ) : null}
    <View style={styles.detailDivider} />
  </View>
);

export const MemoDetailActionsModal = ({
  canCopyMemoId,
  closeActionsAndRun,
  copyMemoId,
  copyMemoMarkdown,
  exportMemoImage,
  imageSharePreferencesReady,
  isDeleting,
  isExportingImage,
  isRestoring,
  isSharing,
  locksRichTextEdit,
  memo,
  onClose,
  onDelete,
  onOpenAiAssistant,
  onOpenImageShareOptions,
  onOpenRevisions,
  onOpenSearch,
  onRestore,
  onShare,
  resolvedLocale,
  viewerReady,
  visible,
}: {
  canCopyMemoId: boolean;
  closeActionsAndRun: (action: () => void) => void;
  copyMemoId: () => Promise<void>;
  copyMemoMarkdown: () => Promise<void>;
  exportMemoImage: (format: "jpeg" | "png") => void;
  imageSharePreferencesReady: boolean;
  isDeleting: boolean;
  isExportingImage: boolean;
  isRestoring: boolean;
  isSharing: boolean;
  locksRichTextEdit: boolean;
  memo: MemoDetail;
  onClose: () => void;
  onDelete: (memo: MemoDetail) => void;
  onOpenAiAssistant: () => void;
  onOpenImageShareOptions: () => void;
  onOpenRevisions: (memo: MemoDetail) => void;
  onOpenSearch: () => void;
  onRestore: (memo: MemoDetail) => void;
  onShare: (memo: MemoDetail) => void;
  resolvedLocale: MobileLocale;
  viewerReady: boolean;
  visible: boolean;
}) => {
  const safeAreaInsets = useSafeAreaInsets();
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.actionSheetBackdrop}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[styles.actionSheet, { paddingBottom: Math.max(16, safeAreaInsets.bottom) }]}
        >
          <View style={styles.actionSheetHandle} />
          <View style={styles.actionSheetHeaderRow}>
            <Text style={styles.actionSheetTitle}>{getMobileCatalog(resolvedLocale).mobile.memoDetail.noteActions}</Text>
            <Pressable accessibilityLabel="关闭" accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.sheetCloseButton}>
              <X color="#2a3037" size={18} />
            </Pressable>
          </View>
          {!memo.isDeleted ? (
            <>
              <DetailActionSheetItem
                disabled={isSharing}
                icon={isSharing ? <ActivityIndicator color="#525b66" size="small" /> : <Share2 color="#2a3037" size={18} />}
                label={getMobileCatalog(resolvedLocale).mobile.memoDetail.shareNote}
                onPress={() => closeActionsAndRun(() => onShare(memo))}
              />
              <DetailActionSheetItem
                icon={<History color="#2a3037" size={18} />}
                label={getMobileCatalog(resolvedLocale).editor.versionHistory}
                onPress={() => closeActionsAndRun(() => onOpenRevisions(memo))}
              />
            </>
          ) : null}
          {!memo.isDeleted && !locksRichTextEdit ? (
            <DetailActionSheetItem
              icon={<Sparkles color="#2a3037" size={18} />}
              label={getMobileCatalog(resolvedLocale).aiAssistant.title}
              onPress={() => closeActionsAndRun(onOpenAiAssistant)}
            />
          ) : null}
          <DetailActionSheetItem
            icon={<FileText color="#2a3037" size={18} />}
            label={getMobileCatalog(resolvedLocale).mobile.memoDetail.copyMarkdown}
            onPress={() => closeActionsAndRun(() => void copyMemoMarkdown())}
          />
          <DetailActionSheetItem
            disabled={!canCopyMemoId}
            icon={<Copy color="#2a3037" size={18} />}
            label={canCopyMemoId
              ? getMobileCatalog(resolvedLocale).editor.copyNoteId
              : getMobileCatalog(resolvedLocale).editor.copyNoteIdAfterSync}
            onPress={() => closeActionsAndRun(() => void copyMemoId())}
          />
          <View style={styles.listActionDivider} />
          <DetailActionSheetItem
            disabled={isExportingImage || !viewerReady || !imageSharePreferencesReady}
            icon={isExportingImage ? <ActivityIndicator color="#525b66" size="small" /> : <Share2 color="#2a3037" size={18} />}
            label={isExportingImage
              ? getMobileCatalog(resolvedLocale).mobile.imageShare.generating
              : getMobileCatalog(resolvedLocale).editor.imageShare.title}
            onPress={() => closeActionsAndRun(onOpenImageShareOptions)}
          />
          <DetailActionSheetItem
            disabled={isExportingImage || !viewerReady || !imageSharePreferencesReady}
            icon={<Download color="#2a3037" size={18} />}
            label={getMobileCatalog(resolvedLocale).mobile.imageShare.advancedPng}
            onPress={() => closeActionsAndRun(() => exportMemoImage("png"))}
          />
          <DetailActionSheetItem
            disabled={isExportingImage || !viewerReady || !imageSharePreferencesReady}
            icon={<Download color="#2a3037" size={18} />}
            label={getMobileCatalog(resolvedLocale).mobile.imageShare.advancedJpeg}
            onPress={() => closeActionsAndRun(() => exportMemoImage("jpeg"))}
          />
          {memo.isDeleted ? (
            <>
              <View style={styles.listActionDivider} />
              <DetailActionSheetItem icon={<Search color="#2a3037" size={18} />} label="搜索当前笔记" onPress={() => closeActionsAndRun(onOpenSearch)} />
              <DetailActionSheetItem icon={<History color="#2a3037" size={18} />} label="版本历史" onPress={() => closeActionsAndRun(() => onOpenRevisions(memo))} />
              <DetailActionSheetItem disabled={isRestoring} icon={<RotateCcw color="#2a3037" size={18} />} label={isRestoring ? "恢复中" : "恢复笔记"} onPress={() => closeActionsAndRun(() => onRestore(memo))} />
              <View style={styles.listActionDivider} />
              <DetailActionSheetItem danger disabled={isDeleting} icon={<Trash2 color="#b91c1c" size={18} />} label={isDeleting ? "删除中" : "彻底删除"} onPress={() => closeActionsAndRun(() => onDelete(memo))} />
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const MemoDetailOutlineModal = ({
  activeOutlinePos,
  collapsedOutlinePositions,
  jumpToOutlineHeading,
  onClose,
  onCollapseAll,
  onExpandAll,
  outlineParentPositions,
  resolvedLocale,
  toggleOutlineItem,
  visible,
  visibleOutlineRows,
}: {
  activeOutlinePos: number | null;
  collapsedOutlinePositions: Set<number>;
  jumpToOutlineHeading: (pos: number) => void;
  onClose: () => void;
  onCollapseAll: () => void;
  onExpandAll: () => void;
  outlineParentPositions: number[];
  resolvedLocale: MobileLocale;
  toggleOutlineItem: (pos: number) => void;
  visible: boolean;
  visibleOutlineRows: MobileOutlineFlatRow[];
}) => {
  const safeAreaInsets = useSafeAreaInsets();
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.actionSheetBackdrop}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[styles.actionSheet, { paddingBottom: Math.max(16, safeAreaInsets.bottom) }]}
        >
          <View style={styles.actionSheetHandle} />
          <View style={styles.actionSheetHeaderRow}>
            <Text style={styles.actionSheetTitle}>{getMobileCatalog(resolvedLocale).editor.outline}</Text>
            <View style={styles.outlineSheetControls}>
              {outlineParentPositions.length > 0 ? (
                <>
                  <Pressable
                    accessibilityLabel={getMobileCatalog(resolvedLocale).editor.collapseAllOutline}
                    accessibilityRole="button"
                    disabled={outlineParentPositions.every((pos) => collapsedOutlinePositions.has(pos))}
                    hitSlop={4}
                    onPress={onCollapseAll}
                    style={[
                      styles.outlineSheetControlButton,
                      outlineParentPositions.every((pos) => collapsedOutlinePositions.has(pos)) && styles.buttonDisabled,
                    ]}
                  >
                    <ChevronsDownUp color="#525b66" size={18} />
                  </Pressable>
                  <Pressable
                    accessibilityLabel={getMobileCatalog(resolvedLocale).editor.expandAllOutline}
                    accessibilityRole="button"
                    disabled={collapsedOutlinePositions.size === 0}
                    hitSlop={4}
                    onPress={onExpandAll}
                    style={[
                      styles.outlineSheetControlButton,
                      collapsedOutlinePositions.size === 0 && styles.buttonDisabled,
                    ]}
                  >
                    <ChevronsUpDown color="#525b66" size={18} />
                  </Pressable>
                </>
              ) : null}
              <Pressable accessibilityLabel="关闭" accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.sheetCloseButton}>
                <X color="#2a3037" size={18} />
              </Pressable>
            </View>
          </View>
          <ScrollView
            contentContainerStyle={styles.outlineSheetList}
            showsVerticalScrollIndicator={false}
            style={styles.outlineSheetScroll}
          >
          {visibleOutlineRows.map((row) => {
            const isActive = activeOutlinePos === row.item.pos;
            const displayText = stripMobileOutlineLeadingEmoji(row.item.text);
            const toggleLabel = formatMobileCopy(
              row.collapsed
                ? getMobileCatalog(resolvedLocale).editor.expandOutlineHeading
                : getMobileCatalog(resolvedLocale).editor.collapseOutlineHeading,
              { name: row.item.text },
            );
            return (
              <View
                key={row.item.pos}
                style={[
                  styles.outlineSheetRow,
                  isActive && styles.outlineSheetRowActive,
                  { paddingLeft: 4 + row.depth * 14 },
                ]}
              >
                {row.hasChildren ? (
                  <Pressable
                    accessibilityLabel={toggleLabel}
                    accessibilityRole="button"
                    hitSlop={4}
                    onPress={() => toggleOutlineItem(row.item.pos)}
                    style={styles.outlineSheetToggleButton}
                  >
                    {row.collapsed ? (
                      <ChevronRight color="#64748b" size={16} />
                    ) : (
                      <ChevronDown color="#64748b" size={16} />
                    )}
                  </Pressable>
                ) : (
                  <View style={styles.outlineSheetToggleSpacer} />
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                  onPress={() => jumpToOutlineHeading(row.item.pos)}
                  style={styles.outlineSheetItemButton}
                >
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.outlineSheetItemText,
                      isActive && styles.outlineSheetItemTextActive,
                    ]}
                  >
                    {displayText}
                  </Text>
                </Pressable>
              </View>
            );
          })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};
