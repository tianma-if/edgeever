import type { Dispatch, SetStateAction } from "react";
import { DEFAULT_MEMO_TITLE, type MemoDetail, type Notebook } from "@edgeever/shared/mobile-native";
import type { useSession } from "../../lib/session";
import type { MobileMemoUpdateMutation } from "../../hooks/useMobileRichEditor";
import type { MobileResourceTarget } from "../../lib/mobile-attachments";
import type { MobileMemoDraft } from "../../lib/mobile-drafts";
import { View } from "react-native";
import { ChevronDown, ChevronLeft, ListTree, MoreHorizontal, Search, Tag } from "../../components/icons";
import { Pressable, Text, TextInput } from "../../components/LocalizedText";
import { getMobileCatalog, type MobileLocale } from "../../lib/mobile-locale";
import { beginEditorStartup } from "../../lib/startup-performance";
import type { MobileSyncQueueItem } from "../../lib/sync-queue";
import { styles } from "../workspace-styles";
import { parseTags } from "../workspace-utils";
import { SmartTagButton } from "../WorkspacePickers";

export type MemoDetailModalProps = {
  editingSession: {
    draft: MobileMemoDraft | null;
    initialFocus: "body" | "title";
    initialBodyTargetJson?: string | null;
    memo: MemoDetail;
  } | null;
  imageCompressionEnabled: boolean;
  imageShareFromList: boolean;
  initialSearchQuery: string;
  isDeleting: boolean;
  isLoading: boolean;
  isRestoring: boolean;
  isSaving: boolean;
  isSharing: boolean;
  memo: MemoDetail | null;
  notebookName: string;
  notebooks: Notebook[];
  onAdoptCloudVersion: (memo: MemoDetail) => void;
  onApplyAiDraft: (memo: MemoDetail, draft: string, mode: "append" | "replace") => Promise<void>;
  onClose: () => void;
  onCloseEditor: () => void;
  onCopyLocalDraft: (memo: MemoDetail) => void;
  onDelete: (memo: MemoDetail) => void;
  onDeleteResource: (memo: MemoDetail, target: MobileResourceTarget) => Promise<void>;
  onRichEdit: (memo: MemoDetail, initialFocus?: "body" | "title", initialBodyTargetJson?: string | null) => void;
  onOpenRevisions: (memo: MemoDetail) => void;
  onRenameResource: (memo: MemoDetail, target: MobileResourceTarget, filename: string) => Promise<void>;
  onResolveSyncConflict: (memo: MemoDetail) => void;
  onRetrySync: () => void;
  onRestore: (memo: MemoDetail) => void;
  onShare: (memo: MemoDetail) => void;
  syncError: string | null;
  syncStatus: MobileSyncQueueItem["status"] | null;
  tapBodyToEditEnabled?: boolean;
  updateMutation: MobileMemoUpdateMutation;
  visible: boolean;
};

export const MemoDetailHeaderBar = ({
  editorError,
  editorReady,
  editorRequestClose,
  editorSaveEmphasized,
  editorSaveLabel,
  editorUploading,
  handleSyncStatusPress,
  headerTitleSlotStyle,
  headerTitleStyle,
  isEditing,
  isSaving,
  isStructuredTable = false,
  isVisualDiagram,
  locksRichTextEdit,
  memo,
  memoTitle,
  onClose,
  onOpenActions,
  onOpenOutline,
  onOpenSearch,
  onRichEdit,
  openViewerTags,
  outlineCount,
  resolvedLocale,
  searchOpen,
  syncStatus,
  syncStatusInteractive,
  syncStatusLabel,
  titleCollapsed,
}: {
  editorError: string | null;
  editorReady: boolean;
  editorRequestClose: () => Promise<void>;
  editorSaveEmphasized: boolean;
  editorSaveLabel: string;
  editorUploading: boolean;
  handleSyncStatusPress: () => void;
  headerTitleSlotStyle: object;
  headerTitleStyle: object;
  isEditing: boolean;
  isSaving: boolean;
  isStructuredTable?: boolean;
  isVisualDiagram: boolean;
  locksRichTextEdit: boolean;
  memo: MemoDetail | null;
  memoTitle: string;
  onClose: () => void;
  onOpenActions: () => void;
  onOpenOutline: () => void;
  onOpenSearch: () => void;
  onRichEdit: (memo: MemoDetail, initialFocus?: "body" | "title", initialBodyTargetJson?: string | null) => void;
  openViewerTags: () => void;
  outlineCount: number;
  resolvedLocale: MobileLocale;
  searchOpen: boolean;
  syncStatus: MobileSyncQueueItem["status"] | null;
  syncStatusInteractive: boolean;
  syncStatusLabel: string;
  titleCollapsed: boolean;
}) => {
  if (isEditing) {
    return (
      <View style={styles.createMemoHeader}>
        <Pressable accessibilityLabel="返回" accessibilityRole="button" disabled={editorUploading} hitSlop={6} onPress={() => void editorRequestClose()} style={styles.createMemoBackButton}>
          <ChevronLeft color={editorUploading ? "#cbd5e1" : "#2a3037"} size={30} />
        </Pressable>
        <View style={styles.createMemoHeaderActions}>
          <Text numberOfLines={1} style={[styles.createMemoStatus, styles.richEditorHeaderStatus, editorSaveEmphasized && styles.createMemoStatusActive, editorError && styles.richEditorStatusError]}>{editorSaveLabel}</Text>
          <Pressable
            accessibilityLabel="完成编辑"
            accessibilityRole="button"
            disabled={editorUploading || !editorReady}
            hitSlop={4}
            onPress={() => void editorRequestClose()}
            style={[styles.createMemoDoneButton, (editorUploading || !editorReady) && styles.createMemoDoneButtonDisabled]}
          >
            <Text style={[styles.createMemoDoneText, (editorUploading || !editorReady) && styles.createMemoDoneTextDisabled]}>完成</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const showSyncStatusPill = isSaving
    || syncStatus === "syncing"
    || syncStatus === "conflict"
    || syncStatus === "error"
    || syncStatus === "pending"
    || Boolean(memo && (memo.id.startsWith("local:") || memo.id.startsWith("local_")));

  return (
    <View style={styles.detailHeader}>
      <Pressable accessibilityLabel="返回列表" accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.detailHeaderButton}>
        <ChevronLeft color="#525b66" size={21} />
      </Pressable>
      <View style={headerTitleSlotStyle}>
        {titleCollapsed && !searchOpen && memo ? (
          !memo.isDeleted && !locksRichTextEdit ? (
            <Pressable
              accessibilityHint="进入编辑并聚焦标题"
              accessibilityLabel={`编辑笔记标题：${memoTitle}`}
              accessibilityRole="button"
              onPress={() => {
                beginEditorStartup();
                onRichEdit(memo, "title");
              }}
            >
              <Text numberOfLines={1} style={headerTitleStyle}>{memoTitle}</Text>
            </Pressable>
          ) : (
            <Text numberOfLines={1} style={headerTitleStyle}>{memoTitle}</Text>
          )
        ) : null}
      </View>
      <View style={styles.detailHeaderActions}>
        {showSyncStatusPill ? (
          <Pressable
            accessibilityHint={
              syncStatus === "conflict"
                ? "查看并处理同步冲突"
                : syncStatusInteractive
                  ? "查看同步状态并立即重试"
                  : undefined
            }
            accessibilityLabel={syncStatusLabel}
            accessibilityRole={syncStatusInteractive ? "button" : "text"}
            disabled={!syncStatusInteractive || !memo}
            onPress={handleSyncStatusPress}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.detailSyncStatus,
                syncStatus === "conflict" && styles.detailSyncStatusConflict,
                syncStatus === "error" && styles.detailSyncStatusError,
                syncStatus === "pending" && styles.detailSyncStatusPending,
              ]}
            >
              {syncStatusLabel}
            </Text>
          </Pressable>
        ) : null}
        {memo && !memo.isDeleted ? (
          <Pressable
            accessibilityLabel="选择笔记标签"
            accessibilityHint="点选已有标签，或输入名称创建新标签"
            accessibilityRole="button"
            disabled={isSaving}
            hitSlop={6}
            onPress={openViewerTags}
            style={styles.detailHeaderIconButton}
          >
            <Tag color={memo.tags.length > 0 ? "#2a3037" : "#525b66"} size={20} />
          </Pressable>
        ) : null}
        {memo && !memo.isDeleted && !isVisualDiagram && outlineCount > 0 ? (
          <Pressable
            accessibilityLabel={getMobileCatalog(resolvedLocale).editor.outline}
            accessibilityRole="button"
            hitSlop={6}
            onPress={onOpenOutline}
            style={styles.detailHeaderIconButton}
          >
            <ListTree color="#525b66" size={20} />
          </Pressable>
        ) : null}
        {memo && !memo.isDeleted && !isStructuredTable ? (
          <Pressable
            accessibilityLabel="搜索当前笔记"
            accessibilityRole="button"
            hitSlop={6}
            onPress={onOpenSearch}
            style={styles.detailHeaderIconButton}
          >
            <Search color="#525b66" size={20} />
          </Pressable>
        ) : null}
        {memo ? (
          <Pressable accessibilityLabel="笔记操作" accessibilityRole="button" hitSlop={6} onPress={onOpenActions} style={styles.detailHeaderIconButton}>
            <MoreHorizontal color="#525b66" size={21} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

export const MemoDetailEditingMetaForm = ({
  autoFocusTitle,
  client,
  contentMarkdown,
  draftRestored,
  error,
  markDirty,
  notebookLabel,
  saving,
  setNotebookPickerOpen,
  setTagPickerOpen,
  setTagsText,
  setTitle,
  tagsText,
  title,
  uploading,
}: {
  autoFocusTitle: boolean;
  client: ReturnType<typeof useSession>["client"];
  contentMarkdown: string;
  draftRestored: boolean;
  error: string | null;
  markDirty: () => void;
  notebookLabel: string;
  saving: boolean;
  setNotebookPickerOpen: Dispatch<SetStateAction<boolean>>;
  setTagPickerOpen: Dispatch<SetStateAction<boolean>>;
  setTagsText: Dispatch<SetStateAction<string>>;
  setTitle: Dispatch<SetStateAction<string>>;
  tagsText: string;
  title: string;
  uploading: boolean;
}) => (
  <View style={{ paddingHorizontal: 12, paddingTop: 8 }}>
    <TextInput
      autoFocus={autoFocusTitle}
      blurOnSubmit
      multiline
      onChangeText={(value) => {
        const normalized = value.replace(/[\r\n]+/g, " ");
        if (normalized === title) return;
        setTitle(normalized);
        markDirty();
      }}
      placeholder={DEFAULT_MEMO_TITLE}
      placeholderTextColor="#94a3b8"
      returnKeyType="done"
      scrollEnabled={false}
      selectTextOnFocus={autoFocusTitle}
      style={styles.createMemoTitleInput}
      value={title}
    />
    <View style={[styles.createMemoMetaRow, styles.richStandaloneMetaRow]}>
      <Pressable accessibilityLabel="所在笔记本" accessibilityRole="button" hitSlop={6} onPress={() => setNotebookPickerOpen(true)} style={styles.createMemoNotebookButton}>
        <Text numberOfLines={1} style={styles.createMemoNotebookText}>{notebookLabel}</Text>
        <ChevronDown color="#64748b" size={14} />
      </Pressable>
      <Pressable accessibilityLabel="选择笔记标签" accessibilityRole="button" hitSlop={6} onPress={() => setTagPickerOpen(true)} style={[styles.createMemoTagsButton, styles.richStandaloneTagsInput]}>
        <Text numberOfLines={1} style={[styles.createMemoTagsInput, !tagsText && styles.createMemoTagsPlaceholder]}>
          {tagsText || "添加标签"}
        </Text>
        <ChevronDown color="#94a3b8" size={14} />
      </Pressable>
      <SmartTagButton
        client={client}
        contentMarkdown={contentMarkdown}
        disabled={saving || uploading}
        onChange={(nextTags) => {
          setTagsText(nextTags.join(", "));
          markDirty();
        }}
        selectedTags={parseTags(tagsText)}
        title={title}
      />
    </View>
    {draftRestored ? <Text style={styles.richEditorDraftNotice}>已恢复上次未完成的本地草稿</Text> : null}
    {error ? <Text style={styles.richEditorInlineError}>{error}</Text> : null}
  </View>
);
