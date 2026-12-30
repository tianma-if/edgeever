import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { docToMarkdown, getTableViews, parseDiagramDocument, parseTableDocument, type TiptapDoc } from "@edgeever/shared/mobile-native";
import * as Clipboard from "expo-clipboard";
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Stop } from "react-native-svg";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { ActivityIndicator, MoreHorizontal, Pencil, X } from "../components/icons";
import { Alert, Pressable, Text } from "../components/LocalizedText";
import LocalTiptapEditor from "../components/LocalTiptapEditor";
import type { LocalTiptapEditorRef } from "../components/local-tiptap/types";
import { MobileAiAssistantModal } from "../components/MobileAiAssistantModal";
import { MobileResourceActions } from "../components/MobileResourceActions";
import { MobileStructuredTableView } from "../components/MobileStructuredTableView";
import { MobileVideoPlayerModal } from "../components/MobileVideoPlayerModal";
import { ZoomableImagePreview } from "../components/ZoomableImagePreview";
import { extractImagesFromTiptapDoc, type PreviewImageItem } from "../lib/mobile-image-zoom";
import { SAFE_DOM_WEBVIEW_PROPS } from "../lib/mobile-dom";
import {
  hasMobileInfographic,
  hasMobilePoster,
  hasMobileStructuredTable,
  hasMobileVisualDiagram,
  resolveMobileMemoViewerContent,
} from "../lib/mobile-diagram";
import {
  getMobileImageTarget,
  openMobileResource,
  openMobileResourceWithApp,
  parseMobileResourceTargetJson,
  saveMobileResourceAs,
  type MobileResourceTarget,
  type MobileResourceTransferHooks,
} from "../lib/mobile-attachments";
import { formatMobileCopy, getMobileCatalog, localizeUntitledMemoTitle, useMobileLocale } from "../lib/mobile-locale";
import { loadMobileVideoThumbnailDataUrl } from "../lib/mobile-video-thumbnail";
import {
  createOnceProtectedResourceFailureNotifier,
  loadProtectedResourceDataUrl,
} from "../lib/mobile-protected-resources";
import { useMobileRichEditor } from "../hooks/useMobileRichEditor";
import { createMobileDataScope } from "../lib/local-mirror";
import { resolveMobileThemeStyles, useMobileTheme } from "../lib/mobile-theme";
import { useSession } from "../lib/session";
import { beginEditorStartup } from "../lib/startup-performance";
import { styles } from "./workspace-styles";
import {
  AuthenticatedResourceImage,
  RESOURCE_DATA_URL_CACHE_LIMIT,
  alertProtectedImageLoadFailure,
  resourceImageStyles,
} from "./workspace/AuthenticatedResourceImage";
import {
  MemoDetailActionsModal,
  MemoDetailMetaSection,
  MemoDetailOutlineModal,
  MemoDetailSyncBanners,
} from "./workspace/MemoDetailChrome";
import { MemoDetailEditingMetaForm, MemoDetailHeaderBar, type MemoDetailModalProps } from "./workspace/MemoDetailHeader";
import { MemoDetailImageShareModal } from "./workspace/MemoDetailImageShareModal";
import { MemoDetailMetadataPickers } from "./workspace/MemoDetailMetadataPickers";
import { useMemoDetailOutlineAndSearch } from "./workspace/useMemoDetailViewerState";
import { useMemoImageExport } from "./workspace/useMemoImageExport";

const ANDROID_SYSTEM_NAVIGATION_FALLBACK = 48;

export const MemoDetailModal = ({
  editingSession,
  imageCompressionEnabled,
  imageShareFromList,
  initialSearchQuery,
  isDeleting,
  isLoading,
  isRestoring,
  isSaving,
  isSharing,
  memo,
  notebookName,
  notebooks,
  onAdoptCloudVersion,
  onApplyAiDraft,
  onClose,
  onCloseEditor,
  onCopyLocalDraft,
  onDelete,
  onDeleteResource,
  onRichEdit,
  onOpenRevisions,
  onRenameResource,
  onResolveSyncConflict,
  onRetrySync,
  onRestore,
  onShare,
  syncError,
  syncStatus,
  tapBodyToEditEnabled = false,
  updateMutation,
  visible,
}: MemoDetailModalProps) => {
  const { client, session } = useSession();
  const { resolvedTheme } = useMobileTheme();
  const detailLayoutStyles = useMemo(() => resolveMobileThemeStyles(baseDetailLayoutStyles, resolvedTheme), [resolvedTheme]);
  const { resolvedLocale } = useMobileLocale();
  const safeAreaInsets = useSafeAreaInsets();
  const [actionsOpen, setActionsOpen] = useState(false);
  const [aiAssistantOpen, setAiAssistantOpen] = useState(false);
  const [imagePreview, setImagePreview] = useState<{
    alt: string;
    source: string;
    images: PreviewImageItem[];
    index: number;
    diagramImage: boolean;
  } | null>(null);
  const [resourceTarget, setResourceTarget] = useState<(MobileResourceTarget & { diagramImage?: boolean }) | null>(null);
  const [videoTarget, setVideoTarget] = useState<MobileResourceTarget | null>(null);
  const [viewerReady, setViewerReady] = useState(false);
  const [titleCollapsed, setTitleCollapsed] = useState(false);
  const [viewerNotebookPickerOpen, setViewerNotebookPickerOpen] = useState(false);
  const [viewerTagsOpen, setViewerTagsOpen] = useState(false);
  const [viewerTags, setViewerTags] = useState<string[]>([]);
  const [viewerNotebookId, setViewerNotebookId] = useState("");
  const [metadataSaving, setMetadataSaving] = useState(false);
  const [viewerGeneration, setViewerGeneration] = useState(0);
  const viewerRef = useRef<LocalTiptapEditorRef>(null);
  // Expo assigns its native DOM proxy only when ref.current is null and does
  // not clear it on unmount. Give each WebView lifetime its own ref, then
  // publish the ready handle through the stable ref used by editor actions.
  const domViewerRef = useMemo(() => ({ current: null as LocalTiptapEditorRef | null }), [memo?.id, viewerGeneration, visible]);
  useEffect(() => {
    viewerRef.current = null;
    setViewerReady(false);
  }, [domViewerRef]);

  const isEditing = Boolean(editingSession);
  const memoTitle = localizeUntitledMemoTitle(memo?.title, resolvedLocale);
  const memoTagsText = memo?.tags.join(", ") ?? "";

  const outlineAndSearch = useMemoDetailOutlineAndSearch({
    initialSearchQuery,
    isEditing,
    memoId: memo?.id,
    memoTagsText,
    memoTitle,
    viewerReady,
    viewerRef,
    visible,
  });

  const imageExport = useMemoImageExport({
    imageShareFromList,
    memo,
    notebookName,
    onClose,
    resolvedLocale,
    setViewerGeneration,
    setViewerReady,
    viewerReady,
    viewerRef,
    visible,
  });

  const resourceDataUrlCacheRef = useRef(new Map<string, Promise<string | null>>());
  // One user-visible notice per opened memo (multi-image notes should not spam alerts).
  const imageLoadFailureNotifier = useMemo(
    () =>
      createOnceProtectedResourceFailureNotifier((failure) => {
        alertProtectedImageLoadFailure(resolvedLocale, failure);
      }),
    [memo?.id, resolvedLocale],
  );

  const baseUrl = session?.baseUrl.replace(/\/+$/, "") ?? "";
  const viewerContent = useMemo<TiptapDoc>(
    () => (memo ? resolveMobileMemoViewerContent(memo.contentJson, memo.contentMarkdown) : { type: "doc", content: [{ type: "paragraph" }] }),
    [memo],
  );
  const isVisualDiagram = useMemo(
    () => (memo ? hasMobileVisualDiagram(memo.contentMarkdown) : false),
    [memo],
  );
  const isStructuredTable = useMemo(
    () => (memo ? hasMobileStructuredTable(memo.contentMarkdown) : false),
    [memo],
  );
  const tableRowHeight = useMemo(() => {
    if (!isStructuredTable || !memo) return undefined;
    const table = parseTableDocument(memo.contentMarkdown);
    return table ? getTableViews(table)[0]?.rowHeight ?? "low" : undefined;
  }, [isStructuredTable, memo?.contentMarkdown]);
  const locksRichTextEdit = isVisualDiagram || isStructuredTable || Boolean(memo && (hasMobileInfographic(memo.contentMarkdown) || hasMobilePoster(memo.contentMarkdown)));
  const visualDiagramJson = useMemo(() => {
    const diagram = memo ? parseDiagramDocument(memo.contentMarkdown) : null;
    return diagram ? JSON.stringify(diagram) : undefined;
  }, [memo]);
  // Keep read-only provenance on the target across modal transitions. Mutating a
  // diagram attachment as a TipTap node could overwrite its serialized graph.
  const readOnlyDiagramImage = !isEditing && resourceTarget?.diagramImage;
  const noteBodyDom = useMemo(() => ({
    ...SAFE_DOM_WEBVIEW_PROPS,
    bounces: true,
    contentInsetAdjustmentBehavior: "never" as const,
    overScrollMode: "never" as const,
    scrollEnabled: false,
    style: [
      detailLayoutStyles.viewer,
      resolvedTheme === "dark" ? detailLayoutStyles.viewerDark : null,
    ],
  }), [detailLayoutStyles.viewer, detailLayoutStyles.viewerDark, resolvedTheme]);
  const editor = useMobileRichEditor({
    active: isEditing,
    alreadyReady: viewerReady,
    baseUrl,
    editorRef: viewerRef,
    handleHardwareBack: false,
    imageCompressionEnabled,
    initialDraft: editingSession?.draft ?? null,
    initialFocus: editingSession?.initialFocus ?? "body",
    memo: editingSession?.memo ?? memo,
    notebooks,
    onClose: onCloseEditor,
    updateMutation,
  });

  const downloadResource = useCallback(async (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => {
    if (!client) throw new Error(getMobileCatalog(resolvedLocale).mobile.common.resourceUnavailable);
    await openMobileResource(client, target, { baseUrl, token: session?.token }, hooks);
  }, [baseUrl, client, resolvedLocale, session?.token]);

  const openResourceWithApp = useCallback(async (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => {
    if (!client) throw new Error(getMobileCatalog(resolvedLocale).mobile.common.resourceUnavailable);
    await openMobileResourceWithApp(client, target, { baseUrl, token: session?.token }, hooks);
  }, [baseUrl, client, resolvedLocale, session?.token]);

  const handleViewerNotebookSelect = useCallback((nextNotebookId: string) => {
    setViewerNotebookPickerOpen(false);
    if (nextNotebookId && nextNotebookId !== "all") setViewerNotebookId(nextNotebookId);
    setViewerTagsOpen(true);
  }, []);

  const openViewerTags = () => {
    if (!memo || memo.isDeleted || isSaving) return;
    setViewerTags([...memo.tags]);
    setViewerNotebookId(memo.notebookId);
    setViewerTagsOpen(true);
  };

  const saveViewerMetadata = async () => {
    if (!memo || memo.isDeleted || metadataSaving || isSaving) return;
    if (viewerNotebookId === memo.notebookId && viewerTags.join("\n") === memo.tags.join("\n")) {
      setViewerTagsOpen(false);
      return;
    }
    setMetadataSaving(true);
    try {
      await updateMutation.mutateAsync({ memo, payload: { notebookId: viewerNotebookId, tags: viewerTags } });
      setViewerTagsOpen(false);
    } catch (error) {
      Alert.alert("保存失败", error instanceof Error ? error.message : "请重试");
    } finally {
      setMetadataSaving(false);
    }
  };

  const saveResourceAs = useCallback(async (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => {
    if (!client) throw new Error(getMobileCatalog(resolvedLocale).mobile.common.resourceUnavailable);
    const result = await saveMobileResourceAs(client, target, { baseUrl, token: session?.token }, hooks);
    if (result.kind === "downloads" || result.kind === "saf") {
      Alert.alert(
        getMobileCatalog(resolvedLocale).mobile.common.downloaded,
        formatMobileCopy(getMobileCatalog(resolvedLocale).mobile.common.savedFile, {
          filename: result.displayPath ?? result.filename,
        }),
      );
    }
  }, [baseUrl, client, resolvedLocale, session?.token]);

  const loadViewerResource = useCallback((source: string) => {
    if (!client) {
      return Promise.resolve(null);
    }
    return loadProtectedResourceDataUrl(source, {
      baseUrl: session?.baseUrl ?? "",
      cache: resourceDataUrlCacheRef.current,
      cacheLimit: RESOURCE_DATA_URL_CACHE_LIMIT,
      getResourceBlob: client.getResourceBlob,
      onFailure: imageLoadFailureNotifier,
      token: session?.token,
    });
  }, [client, imageLoadFailureNotifier, session?.baseUrl, session?.token]);

  const loadViewerVideoThumbnail = useCallback((targetJson: string) => {
    return loadMobileVideoThumbnailDataUrl(client, targetJson, {
      baseUrl: session?.baseUrl ?? baseUrl,
      token: session?.token,
    });
  }, [baseUrl, client, session?.baseUrl, session?.token]);

  const onResourcePress = useCallback(async (targetJson: string) => {
    const target = parseMobileResourceTargetJson(targetJson);
    if (target) {
      setResourceTarget(target);
    }
  }, []);

  const onVideoPreview = useCallback(async (targetJson: string) => {
    const target = parseMobileResourceTargetJson(targetJson);
    if (target) {
      setVideoTarget(target);
    }
  }, []);

  const onImagePreview = useCallback(async (payloadJson: string) => {
    try {
      const parsed = JSON.parse(payloadJson) as {
        alt?: unknown;
        source?: unknown;
        images?: unknown;
        index?: unknown;
        diagramImage?: unknown;
      };
      if (typeof parsed.source === "string" && parsed.source) {
        const source = parsed.source;
        const alt = typeof parsed.alt === "string" ? parsed.alt : "";

        let images: PreviewImageItem[] = [];
        if (Array.isArray(parsed.images) && parsed.images.length > 0) {
          images = parsed.images
            .filter((item): item is { source: string; alt?: unknown } =>
              Boolean(item && typeof item === "object" && typeof (item as { source?: unknown }).source === "string" && (item as { source?: string }).source),
            )
            .map((item) => ({
              alt: typeof item.alt === "string" ? item.alt : "",
              source: item.source,
            }));
        }

        if (images.length === 0 && memo?.contentJson) {
          images = extractImagesFromTiptapDoc(memo.contentJson);
        }

        if (images.length === 0) {
          images = [{ alt, source }];
        }

        let activeIndex =
          typeof parsed.index === "number" && parsed.index >= 0 && parsed.index < images.length
            ? parsed.index
            : images.findIndex((img) => img.source === source);
        if (activeIndex < 0) {
          images = [{ alt, source }, ...images];
          activeIndex = 0;
        }

        setImagePreview({
          alt: images[activeIndex].alt || alt,
          source: images[activeIndex].source || source,
          images,
          index: activeIndex,
          diagramImage: parsed.diagramImage === true,
        });
      }
    } catch {
      // Ignore malformed bridge payloads.
    }
  }, [memo?.contentJson]);

  const syncStatusLabel = isSaving || syncStatus === "syncing"
    ? "保存中"
    : syncStatus === "conflict"
      ? "同步冲突"
      : syncStatus === "error"
        ? "同步失败"
        : syncStatus === "pending"
          ? "待同步"
          : "已同步";
  const syncStatusInteractive = syncStatus === "conflict" || syncStatus === "error" || syncStatus === "pending";
  const handleSyncStatusPress = () => {
    if (!memo) {
      return;
    }
    if (syncStatus === "conflict") {
      onResolveSyncConflict(memo);
      return;
    }
    if (syncStatus === "error" || syncStatus === "pending") {
      const detail = syncError?.trim()
        || (syncStatus === "pending"
          ? "本地改动还在等待上传到云端。可立即重试同步。"
          : "本地改动未能上传到云端。可立即重试同步。");
      Alert.alert(syncStatusLabel, detail, [
        { text: "取消", style: "cancel" },
        { text: "立即同步", onPress: onRetrySync },
      ]);
    }
  };
  const editFabBottom = Math.max(
    safeAreaInsets.bottom,
    Platform.OS === "android" ? ANDROID_SYSTEM_NAVIGATION_FALLBACK : 0,
  ) + 16;

  const handleReaderScroll = useCallback(async (collapsed: boolean) => {
    setTitleCollapsed(collapsed);
  }, []);

  useEffect(() => {
    if (!visible) {
      setTitleCollapsed(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!isEditing) {
      return;
    }
    setTitleCollapsed(false);
    setActionsOpen(false);
    setImagePreview(null);
    setVideoTarget(null);
    setAiAssistantOpen(false);
    setViewerNotebookPickerOpen(false);
    setViewerTagsOpen(false);
  }, [isEditing]);

  useEffect(() => {
    setViewerReady(false);
    setTitleCollapsed(false);
    setImagePreview(null);
    setResourceTarget(null);
    setVideoTarget(null);
    setViewerNotebookPickerOpen(false);
    setViewerTagsOpen(false);
    resourceDataUrlCacheRef.current.clear();
  }, [initialSearchQuery, memo?.id]);

  const closeActionsAndRun = (action: () => void) => {
    setActionsOpen(false);
    action();
  };

  const canCopyMemoId = Boolean(memo && !memo.id.startsWith("local:") && !memo.id.startsWith("local_"));
  const copyMemoId = async () => {
    if (!memo || !canCopyMemoId) return;
    try {
      await Clipboard.setStringAsync(memo.id);
      Alert.alert(getMobileCatalog(resolvedLocale).mobile.memoDetail.noteIdCopied, memo.id);
    } catch {
      Alert.alert(
        getMobileCatalog(resolvedLocale).mobile.memoDetail.noteIdCopyFailed,
        getMobileCatalog(resolvedLocale).mobile.common.tryAgainLater,
      );
    }
  };

  const copyMemoMarkdown = async () => {
    if (!memo) return;
    const markdown = memo.contentMarkdown.trim() ? memo.contentMarkdown : docToMarkdown(memo.contentJson);
    try {
      await Clipboard.setStringAsync(markdown);
      Alert.alert(getMobileCatalog(resolvedLocale).mobile.memoDetail.markdownCopied);
    } catch {
      Alert.alert(
        getMobileCatalog(resolvedLocale).mobile.memoDetail.markdownCopyFailed,
        getMobileCatalog(resolvedLocale).mobile.common.tryAgainLater,
      );
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={isEditing ? () => void editor.requestClose() : onClose} presentationStyle="fullScreen" visible={visible}>
      {/* Unmount the DomWebView with the modal. Updating its props after RN hides
          the native view rejects injectJavaScript as an uncaught promise. */}
      {visible ? (
        <SafeAreaView style={isEditing ? styles.richEditorSafeArea : styles.modalSafeArea}>
          <KeyboardAvoidingView
            behavior="height"
            enabled={Platform.OS === "android" && isEditing}
            style={styles.richEditorKeyboardAvoiding}
          >
            <MemoDetailHeaderBar
              editorError={editor.error}
              editorReady={editor.ready}
              editorRequestClose={editor.requestClose}
              editorSaveEmphasized={editor.saveEmphasized}
              editorSaveLabel={editor.saveLabel}
              editorUploading={editor.uploading}
              handleSyncStatusPress={handleSyncStatusPress}
              headerTitleSlotStyle={detailLayoutStyles.headerTitleSlot}
              headerTitleStyle={detailLayoutStyles.headerTitle}
              isEditing={isEditing}
              isSaving={isSaving}
              isStructuredTable={isStructuredTable}
              isVisualDiagram={isVisualDiagram}
              locksRichTextEdit={locksRichTextEdit}
              memo={memo}
              memoTitle={memoTitle}
              onClose={onClose}
              onOpenActions={() => setActionsOpen(true)}
              onOpenOutline={() => outlineAndSearch.setOutlineOpen(true)}
              onOpenSearch={() => outlineAndSearch.setSearchOpen(true)}
              onRichEdit={onRichEdit}
              openViewerTags={openViewerTags}
              outlineCount={outlineAndSearch.outlineItems.length}
              resolvedLocale={resolvedLocale}
              searchOpen={outlineAndSearch.searchOpen}
              syncStatus={syncStatus}
              syncStatusInteractive={syncStatusInteractive}
              syncStatusLabel={syncStatusLabel}
              titleCollapsed={titleCollapsed}
            />

            {!isEditing && memo ? (
              <MemoDetailSyncBanners
                memo={memo}
                onAdoptCloudVersion={onAdoptCloudVersion}
                onCopyLocalDraft={onCopyLocalDraft}
                onResolveSyncConflict={onResolveSyncConflict}
                onRetrySync={onRetrySync}
                syncError={syncError}
                syncStatus={syncStatus}
              />
            ) : null}

            {isLoading ? (
              <View style={styles.centerState}>
                <ActivityIndicator color="#525b66" />
              </View>
            ) : memo ? (
              <View style={detailLayoutStyles.body}>
                {isEditing ? (
                  <MemoDetailEditingMetaForm
                    autoFocusTitle={editingSession?.initialFocus === "title"}
                    client={client}
                    contentMarkdown={editor.contentMarkdown}
                    draftRestored={editor.draftRestored}
                    error={editor.error}
                    markDirty={editor.markDirty}
                    notebookLabel={editor.notebookLabel}
                    saving={editor.saving}
                    setNotebookPickerOpen={editor.setNotebookPickerOpen}
                    setTagPickerOpen={editor.setTagPickerOpen}
                    setTagsText={editor.setTagsText}
                    setTitle={editor.setTitle}
                    tagsText={editor.tagsText}
                    title={editor.title}
                    uploading={editor.uploading}
                  />
                ) : titleCollapsed && !outlineAndSearch.searchOpen ? null : (
                  <MemoDetailMetaSection
                    activeMatchIndex={outlineAndSearch.activeMatchIndex}
                    closeNoteSearch={outlineAndSearch.closeNoteSearch}
                    isSaving={isSaving}
                    locksRichTextEdit={locksRichTextEdit}
                    memo={memo}
                    memoTagsText={memoTagsText}
                    memoTitle={memoTitle}
                    metaStyle={detailLayoutStyles.meta}
                    metadataSearchMatches={outlineAndSearch.metadataSearchMatches}
                    moveSearchMatch={outlineAndSearch.moveSearchMatch}
                    notebookName={notebookName}
                    onChangeSearchQuery={(value) => {
                      outlineAndSearch.setSearchQuery(value);
                      outlineAndSearch.setBodySearchMatchCount(0);
                      outlineAndSearch.setActiveMatchIndex(0);
                    }}
                    onRichEdit={onRichEdit}
                    openViewerTags={openViewerTags}
                    searchMatchCount={outlineAndSearch.searchMatchCount}
                    searchMatchLabel={outlineAndSearch.searchMatchLabel}
                    searchOpen={outlineAndSearch.searchOpen}
                    searchQuery={outlineAndSearch.searchQuery}
                  />
                )}
                {isStructuredTable && !isEditing && parseTableDocument(memo.contentMarkdown) ? (
                  <MobileStructuredTableView
                    memoId={memo.id}
                    contentMarkdown={memo.contentMarkdown}
                    totalRecordCount={memo.tableRecordCount ?? memo.tablePreview?.recordCount}
                    sharedTableRevision={memo.sharedTableRevision}
                    readOnly={memo.isDeleted}
                    resolvedTheme={resolvedTheme}
                    resolvedLocale={resolvedLocale}
                    onQueryTablePage={client ? (payload) => client.queryTableRecords(memo.id, payload) : undefined}
                    onPersistOperations={client
                      ? async (operations) => {
                          await client.applyTableOperations(
                            memo.id,
                            { expectedRevision: memo.revision, operations },
                            { compactTable: (memo.tableRecordCount ?? memo.tablePreview?.recordCount ?? 0) > 2000 },
                          );
                        }
                      : undefined}
                    onPersist={async ({ contentMarkdown, contentJson }) => {
                      await updateMutation.mutateAsync({
                        memo,
                        payload: { contentMarkdown, contentJson },
                      });
                    }}
                  />
                ) : baseUrl ? (
                  <LocalTiptapEditor
                    key={`${memo.id}:${viewerGeneration}`}
                    aiPromptsJson={isEditing ? editor.aiPromptsJson : undefined}
                    autoFocus={isEditing && editingSession?.initialFocus === "body"}
                    baseUrl={baseUrl}
                    content={viewerContent}
                    tableRowHeight={tableRowHeight}
                    dom={noteBodyDom}
                    initialBodyTargetJson={isEditing ? (editingSession?.initialBodyTargetJson ?? undefined) : undefined}
                    locale={resolvedLocale}
                    mode={isEditing ? "editor" : "viewer"}
                    onAiCancel={isEditing ? editor.cancelSelectionAi : undefined}
                    onAiRequest={isEditing ? editor.requestSelectionAi : undefined}
                    onChange={isEditing ? editor.persistDraft : undefined}
                    onImagePreview={isEditing ? undefined : onImagePreview}
                    onVideoPreview={onVideoPreview}
                    previewImageLabel={getMobileCatalog(resolvedLocale).editor.previewImage}
                    onDoublePress={isEditing || locksRichTextEdit || memo.isDeleted ? undefined : async (targetJson) => {
                      beginEditorStartup();
                      onRichEdit(memo, "body", targetJson ?? null);
                    }}
                    onTapPress={isEditing || locksRichTextEdit || memo.isDeleted || !tapBodyToEditEnabled ? undefined : async (targetJson) => {
                      beginEditorStartup();
                      onRichEdit(memo, "body", targetJson ?? null);
                    }}
                    tapToEdit={Boolean(tapBodyToEditEnabled) && !isEditing && !locksRichTextEdit && !memo.isDeleted}
                    onImageExportEvent={imageExport.handleImageExportEvent}
                    onLoadResource={isEditing ? editor.loadEditorResource : loadViewerResource}
                    onLoadVideoThumbnail={isEditing ? editor.loadVideoThumbnail : loadViewerVideoThumbnail}
                    onPickImage={isEditing ? editor.pickAndUploadImage : undefined}
                    onRecordAudio={isEditing ? editor.recordAndUploadAudio : undefined}
                    onReady={async () => {
                      viewerRef.current = domViewerRef.current;
                      setViewerReady(Boolean(viewerRef.current));
                    }}
                    onOutlineChange={isEditing || isVisualDiagram ? undefined : outlineAndSearch.handleOutlineChange}
                    onReaderScroll={isEditing ? undefined : handleReaderScroll}
                    onResourcePress={isEditing ? editor.selectResource : onResourcePress}
                    onSearchResult={async (count, _index, resultQuery) => {
                      if (resultQuery === outlineAndSearch.searchQuery) {
                        outlineAndSearch.setBodySearchMatchCount(count);
                      }
                    }}
                    ref={domViewerRef}
                    theme={resolvedTheme}
                    visualDiagramJson={isEditing ? undefined : visualDiagramJson}
                    visualDiagramNote={!isEditing && isVisualDiagram}
                  />
                ) : (
                  <View style={styles.centerState}>
                    <Text style={styles.errorText}>{getMobileCatalog(resolvedLocale).mobile.memoDetail.notSignedIn}</Text>
                  </View>
                )}
                {!viewerReady && !(isStructuredTable && !isEditing && parseTableDocument(memo.contentMarkdown)) ? (
                  <View
                    pointerEvents="none"
                    style={[
                      detailLayoutStyles.viewerLoading,
                      resolvedTheme === "dark" && detailLayoutStyles.viewerLoadingDark,
                    ]}
                  >
                    <ActivityIndicator color="#525b66" />
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.centerState}>
                <Text style={styles.errorText}>笔记加载失败</Text>
              </View>
            )}
            {memo && !memo.isDeleted && !locksRichTextEdit && !isEditing ? (
              <Pressable
                accessibilityLabel="编辑笔记"
                accessibilityRole="button"
                onPress={() => {
                  beginEditorStartup();
                  onRichEdit(memo, "body");
                }}
                style={[styles.detailEditFab, { bottom: editFabBottom }]}
              >
                <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 24, overflow: "hidden" }]}>
                  <Svg height="100%" viewBox="0 0 48 48" width="100%">
                    <Defs>
                      <LinearGradient id="detailEditFabGrad" x1="0%" x2="100%" y1="0%" y2="100%">
                        <Stop offset="0%" stopColor="#36d98e" />
                        <Stop offset="100%" stopColor="#12c578" />
                      </LinearGradient>
                    </Defs>
                    <Circle cx="24" cy="24" fill="url(#detailEditFabGrad)" r="24" />
                  </Svg>
                </View>
                <Pencil color="#ffffff" size={20} />
              </Pressable>
            ) : null}
          </KeyboardAvoidingView>
          {memo ? (
            <MemoDetailActionsModal
              canCopyMemoId={canCopyMemoId}
              closeActionsAndRun={closeActionsAndRun}
              copyMemoId={copyMemoId}
              copyMemoMarkdown={copyMemoMarkdown}
              exportMemoImage={imageExport.exportMemoImage}
              imageSharePreferencesReady={imageExport.imageSharePreferencesReady}
              isDeleting={isDeleting}
              isExportingImage={imageExport.isExportingImage}
              isRestoring={isRestoring}
              isSharing={isSharing}
              locksRichTextEdit={locksRichTextEdit}
              memo={memo}
              onClose={() => setActionsOpen(false)}
              onDelete={onDelete}
              onOpenAiAssistant={() => setAiAssistantOpen(true)}
              onOpenImageShareOptions={() => imageExport.setImageShareOptionsOpen(true)}
              onOpenRevisions={onOpenRevisions}
              onOpenSearch={() => outlineAndSearch.setSearchOpen(true)}
              onRestore={onRestore}
              onShare={onShare}
              resolvedLocale={resolvedLocale}
              viewerReady={viewerReady}
              visible={actionsOpen}
            />
          ) : null}
          {memo && !isEditing && !isVisualDiagram && outlineAndSearch.outlineItems.length > 0 ? (
            <MemoDetailOutlineModal
              activeOutlinePos={outlineAndSearch.activeOutlinePos}
              collapsedOutlinePositions={outlineAndSearch.collapsedOutlinePositions}
              jumpToOutlineHeading={outlineAndSearch.jumpToOutlineHeading}
              onClose={() => outlineAndSearch.setOutlineOpen(false)}
              onCollapseAll={() => outlineAndSearch.setCollapsedOutlinePositions(new Set(outlineAndSearch.outlineParentPositions))}
              onExpandAll={() => outlineAndSearch.setCollapsedOutlinePositions(new Set())}
              outlineParentPositions={outlineAndSearch.outlineParentPositions}
              resolvedLocale={resolvedLocale}
              toggleOutlineItem={outlineAndSearch.toggleOutlineItem}
              visible={outlineAndSearch.outlineOpen}
              visibleOutlineRows={outlineAndSearch.visibleOutlineRows}
            />
          ) : null}
          <MemoDetailImageShareModal
            closeImagePreview={imageExport.closeImagePreview}
            closeImageShareOptions={imageExport.closeImageShareOptions}
            exportMemoImage={imageExport.exportMemoImage}
            imageExportStage={imageExport.imageExportStage}
            imageFontStatus={imageExport.imageFontStatus}
            imageSavePickerOpen={imageExport.imageSavePickerOpen}
            imageShareFontPickerOpen={imageExport.imageShareFontPickerOpen}
            imageShareOptionsOpen={imageExport.imageShareOptionsOpen}
            imageSharePreferences={imageExport.imageSharePreferences}
            imageSharePreferencesReady={imageExport.imageSharePreferencesReady}
            isExportingImage={imageExport.isExportingImage}
            preparedNoteImage={imageExport.preparedNoteImage}
            resolvedLocale={resolvedLocale}
            resolvedTheme={resolvedTheme}
            retryFontExport={imageExport.retryFontExport}
            safeAreaBottom={safeAreaInsets.bottom}
            savePreparedNoteImage={imageExport.savePreparedNoteImage}
            savedImagePath={imageExport.savedImagePath}
            setImageShareFontPickerOpen={imageExport.setImageShareFontPickerOpen}
            setImageSharePreference={imageExport.setImageSharePreference}
            sharePreparedNoteImage={imageExport.sharePreparedNoteImage}
            viewerReady={viewerReady}
          />
          {memo && !memo.isDeleted ? (
            <MobileAiAssistantModal
              memo={memo}
              onApply={(draft, mode) => onApplyAiDraft(memo, draft, mode)}
              onClose={() => setAiAssistantOpen(false)}
              visible={aiAssistantOpen}
            />
          ) : null}
          <Modal animationType="fade" onRequestClose={() => setImagePreview(null)} transparent visible={Boolean(imagePreview)}>
            <View style={resourceImageStyles.previewBackdrop}>
              {imagePreview ? (
                <ZoomableImagePreview
                  key="workspace-note-image-preview"
                  accessibilityHint={getMobileCatalog(resolvedLocale).mobile.memoDetail.imageActionsHint}
                  accessibilityLabel={
                    (imagePreview.images[imagePreview.index]?.alt || imagePreview.alt) ||
                    getMobileCatalog(resolvedLocale).mobile.imageShare.preview
                  }
                  currentIndex={imagePreview.index}
                  images={imagePreview.images}
                  nextImageLabel={getMobileCatalog(resolvedLocale).mobile.memoDetail.nextImage}
                  previousImageLabel={getMobileCatalog(resolvedLocale).mobile.memoDetail.previousImage}
                  onIndexChange={(nextIndex) => {
                    setImagePreview((previous) => {
                      if (!previous || !previous.images[nextIndex]) return previous;
                      const nextItem = previous.images[nextIndex];
                      return {
                        ...previous,
                        alt: nextItem.alt || "",
                        source: nextItem.source,
                        index: nextIndex,
                      };
                    });
                  }}
                  onLongPress={() => {
                    // Long-press fullscreen preview → same resource sheet as ⋯ in the note.
                    const activeItem = imagePreview.images[imagePreview.index] ?? imagePreview;
                    const target = getMobileImageTarget(activeItem.source, activeItem.alt);
                    if (target) {
                      setResourceTarget(imagePreview.diagramImage ? { ...target, diagramImage: true } : target);
                    }
                  }}
                  renderImage={(onDimensions, resizeMultiplier) => {
                    const activeItem = imagePreview.images[imagePreview.index] ?? imagePreview;
                    return (
                      <AuthenticatedResourceImage
                        alt={activeItem.alt}
                        href={activeItem.source}
                        loadResourceBlob={client?.getResourceBlob}
                        onLoadFailure={imageLoadFailureNotifier}
                        onDimensions={onDimensions}
                        resizeMultiplier={resizeMultiplier}
                        resizeMode="contain"
                        session={session}
                        style={resourceImageStyles.previewImage}
                      />
                    );
                  }}
                />
              ) : null}
              <View style={[resourceImageStyles.previewTopActions, { top: Math.max(safeAreaInsets.top + 12, 24) }]}>
                {imagePreview && getMobileImageTarget(
                  (imagePreview.images[imagePreview.index] ?? imagePreview).source,
                  (imagePreview.images[imagePreview.index] ?? imagePreview).alt,
                ) ? (
                  <Pressable
                    accessibilityLabel={getMobileCatalog(resolvedLocale).mobile.memoDetail.imageActionsHint}
                    accessibilityRole="button"
                    onPress={() => {
                      const activeItem = imagePreview.images[imagePreview.index] ?? imagePreview;
                      const target = getMobileImageTarget(activeItem.source, activeItem.alt);
                      if (target) {
                        setResourceTarget(imagePreview.diagramImage ? { ...target, diagramImage: true } : target);
                      }
                    }}
                    style={resourceImageStyles.previewActionButton}
                  >
                    <MoreHorizontal color="#ffffff" size={22} />
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityLabel={getMobileCatalog(resolvedLocale).mobile.memoDetail.closeImagePreview}
                  accessibilityRole="button"
                  onPress={() => setImagePreview(null)}
                  style={resourceImageStyles.previewClose}
                >
                  <X color="#ffffff" size={24} />
                </Pressable>
              </View>
            </View>
          </Modal>
          <MobileVideoPlayerModal
            baseUrl={baseUrl}
            client={client}
            onClose={() => setVideoTarget(null)}
            onOpenActions={(target) => (isEditing ? editor.setResourceTarget(target) : setResourceTarget(target))}
            paused={Boolean(isEditing ? editor.resourceTarget : resourceTarget)}
            target={videoTarget}
            token={session?.token}
          />
          <MobileResourceActions
            canMutate={Boolean(memo && !memo.isDeleted && !memo.id.startsWith("local:"))}
            onClose={() => (isEditing ? editor.setResourceTarget(null) : setResourceTarget(null))}
            onDelete={readOnlyDiagramImage ? undefined : async (target) => {
              if (isEditing) {
                await editor.deleteResource(target);
              } else if (memo) {
                await onDeleteResource(memo, target);
              }
              setVideoTarget((current) => (current?.resourceId === target.resourceId ? null : current));
            }}
            onDownload={isEditing ? editor.downloadResource : downloadResource}
            onOpenWith={isEditing ? editor.openResourceWithApp : openResourceWithApp}
            onPlay={(target) => setVideoTarget(target)}
            onRename={readOnlyDiagramImage ? undefined : async (target, filename) => {
              if (isEditing) {
                await editor.renameResource(target, filename);
              } else if (memo) {
                await onRenameResource(memo, target, filename);
              }
              setVideoTarget((current) => (current?.resourceId === target.resourceId ? { ...current, filename } : current));
            }}
            onSaveAs={isEditing ? editor.saveResourceAs : saveResourceAs}
            target={isEditing ? editor.resourceTarget : resourceTarget}
          />
          <MemoDetailMetadataPickers
            dataScope={createMobileDataScope(session?.baseUrl ?? baseUrl, session?.user?.id)}
            editorNotebookId={editor.notebookId}
            editorNotebookPickerOpen={editor.notebookPickerOpen}
            editorTagPickerOpen={editor.tagPickerOpen}
            editorTagsText={editor.tagsText}
            editorUploadSourcePicker={
              <>
                {editor.uploadSourcePicker}
                {editor.audioRecorderModal}
              </>
            }
            handleViewerNotebookSelect={handleViewerNotebookSelect}
            isEditing={isEditing}
            isSaving={isSaving}
            markEditorDirty={editor.markDirty}
            metadataActionsStyle={detailLayoutStyles.metadataActions}
            metadataCancelStyle={detailLayoutStyles.metadataCancel}
            metadataCancelTextStyle={detailLayoutStyles.metadataCancelText}
            metadataSaving={metadataSaving}
            notebookName={notebookName}
            notebooks={notebooks}
            saveViewerMetadata={saveViewerMetadata}
            setEditorNotebookId={editor.setNotebookId}
            setEditorNotebookPickerOpen={editor.setNotebookPickerOpen}
            setEditorTagPickerOpen={editor.setTagPickerOpen}
            setEditorTagsText={editor.setTagsText}
            setViewerNotebookPickerOpen={setViewerNotebookPickerOpen}
            setViewerTags={setViewerTags}
            setViewerTagsOpen={setViewerTagsOpen}
            viewerNotebookId={viewerNotebookId}
            viewerNotebookPickerOpen={viewerNotebookPickerOpen}
            viewerTags={viewerTags}
            viewerTagsOpen={viewerTagsOpen}
          />
        </SafeAreaView>
      ) : null}
    </Modal>
  );
};

const baseDetailLayoutStyles = StyleSheet.create({
  metadataCancel: {
    backgroundColor: "#f1f5f9",
  },
  metadataCancelText: {
    color: "#475569",
  },
  metadataActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  body: {
    flex: 1,
    minHeight: 0,
  },
  meta: {
    paddingBottom: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  headerTitleSlot: {
    flex: 1,
    justifyContent: "center",
    marginHorizontal: 8,
    minWidth: 0,
  },
  headerTitle: {
    color: "#2a3037",
    fontSize: 14,
    fontWeight: "600",
  },
  viewer: {
    backgroundColor: "#ffffff",
    flex: 1,
    minHeight: 0,
  },
  viewerDark: {
    backgroundColor: "#121315",
  },
  viewerLoading: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    backgroundColor: "rgba(248,250,252,0.72)",
    justifyContent: "center",
    top: 120,
  },
  viewerLoadingDark: {
    backgroundColor: "rgba(18,19,21,0.72)",
  },
});
