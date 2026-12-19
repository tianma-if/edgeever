import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft } from "../../components/icons";
import { AppState, BackHandler, KeyboardAvoidingView, Platform, View, type AppStateStatus } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Alert, Pressable, Text, TextInput } from "../../components/LocalizedText";
import {
  DEFAULT_MEMO_TITLE,
  docToMarkdown,
  markdownToDoc,
  resolveMemoContentDoc,
  type MemoDetail,
  type Notebook,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import {
  clearMobileMemoDraft,
  writeMobileMemoDraft,
  type MobileMemoDraft,
} from "../../lib/mobile-drafts";
import { getMobileCatalog, localizeMissingNotebookName, useMobileLocale } from "../../lib/mobile-locale";
import { useSession } from "../../lib/session";
import { createMobileDataScope } from "../../lib/local-mirror";
import { recordEditorStartup } from "../../lib/startup-performance";
import { prepareUploadAsset } from "../../lib/mobile-image-upload";
import { uploadMobileResource } from "../../lib/mobile-resource-upload";
import LocalTiptapEditor from "../../components/LocalTiptapEditor";
import type { LocalTiptapEditorRef } from "../../components/local-tiptap/types";
import { SAFE_DOM_WEBVIEW_PROPS } from "../../lib/mobile-dom";
import { safeDomCall } from "../../lib/safe-dom-call";
import {
  applyMobileEditorUpload,
  cancelMobileEditorUpload,
  ensureUploadedResourcesInEditorContent,
  flushMobileEditor,
  type UploadedEditorResource,
} from "../../lib/mobile-editor-controller";
import {
  MOBILE_EDITOR_AUTOSAVE_DELAY_MS,
  getMobileEditorSaveChrome,
  shouldScheduleMobileEditorAutosave,
} from "../../hooks/mobile-editor-save-chrome";
import { showEdgeEverKeyboard } from "../../../modules/edgeever-keyboard";
import { MobileResourceActions } from "../../components/MobileResourceActions";
import { MobileVideoPlayerModal } from "../../components/MobileVideoPlayerModal";
import { useMobileTheme } from "../../lib/mobile-theme";
import { useMobileEditorResourceActions } from "../../hooks/useMobileEditorResourceActions";
import { useMobileEditorUploadAsset } from "../../hooks/useMobileEditorUploadAsset";
import { useMobileSelectionAi } from "../../hooks/useMobileSelectionAi";
import type { MobileResourceTarget } from "../../lib/mobile-attachments";
import { createOnceProtectedResourceFailureNotifier } from "../../lib/mobile-protected-resources";
import { parseTags } from "../workspace-utils";
import { styles } from "../workspace-styles";
import { NotebookPickerModal, SmartTagButton, TagPickerModal } from "../WorkspacePickers";
import {
  MobileEditorStartupOverlay,
  alertProtectedImageLoadFailure,
  createLocalImagePreviewDataUrl,
  createMobileImageUploadId,
  resolveEditableMemoTitle,
  useMobileEditorStartupGuard,
  type MobileMemoUpdateMutation,
} from "./editor-shared";

/** Full-tree editor for paths that do not already have a mounted viewer WebView. Existing notes edit in place on the detail viewer. */
export const RichEditorModal = ({
  baseUrl,
  initialDraft,
  initialFocus = "body",
  imageCompressionEnabled,
  memo,
  notebooks,
  onClose,
  updateMutation,
}: {
  baseUrl: string;
  initialDraft: MobileMemoDraft | null;
  initialFocus?: "body" | "title";
  imageCompressionEnabled: boolean;
  memo: MemoDetail | null;
  notebooks: Notebook[];
  onClose: () => void;
  updateMutation: MobileMemoUpdateMutation;
}) => {
  const { client, session } = useSession();
  const { resolvedLocale } = useMobileLocale();
  const { resolvedTheme } = useMobileTheme();
  const restoredDraft = initialDraft?.expectedRevision === memo?.revision ? initialDraft : null;
  const initialContentJson = restoredDraft
    ? markdownToDoc(restoredDraft.contentMarkdown)
    : resolveMemoContentDoc(memo?.contentJson, memo?.contentMarkdown);
  const editorRef = useRef<LocalTiptapEditorRef>(null);
  const resourceDataUrlCacheRef = useRef(new Map<string, Promise<string | null>>());
  const imageLoadFailureNotifier = useMemo(
    () =>
      createOnceProtectedResourceFailureNotifier((failure) => {
        alertProtectedImageLoadFailure(resolvedLocale, failure);
      }),
    [memo?.id, resolvedLocale],
  );
  const initialFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentJsonRef = useRef<TiptapDoc>(initialContentJson);
  const contentMarkdownRef = useRef(restoredDraft?.contentMarkdown ?? memo?.contentMarkdown ?? "");
  const contentSnapshotRef = useRef(JSON.stringify(contentJsonRef.current));
  const dirtyRef = useRef(Boolean(restoredDraft));
  const flushResolverRef = useRef<(() => void) | null>(null);
  const savingRef = useRef(false);
  const uploadingRef = useRef(false);
  const memoBaseRef = useRef(memo);
  const [title, setTitle] = useState(resolveEditableMemoTitle(restoredDraft?.title ?? memo?.title));
  const [tagsText, setTagsText] = useState(restoredDraft?.tagsText ?? memo?.tags.join(", ") ?? "");
  const [notebookId, setNotebookId] = useState(restoredDraft?.notebookId ?? memo?.notebookId ?? "");
  const [notebookPickerOpen, setNotebookPickerOpen] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [draftRestored, setDraftRestored] = useState(Boolean(restoredDraft));
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(Boolean(restoredDraft));
  const [autosaveGeneration, setAutosaveGeneration] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startupMs, setStartupMs] = useState<number | null>(null);
  const [resourceTarget, setResourceTarget] = useState<MobileResourceTarget | null>(null);
  const [videoTarget, setVideoTarget] = useState<MobileResourceTarget | null>(null);
  const editorStartup = useMobileEditorStartupGuard({ active: Boolean(memo && baseUrl), ready });
  const { pickUploadAssets, uploadSourcePicker } = useMobileEditorUploadAsset();
  const notebookLabel = notebooks.find((notebook) => notebook.id === notebookId)?.name ?? localizeMissingNotebookName(resolvedLocale);
  const saveChrome = getMobileEditorSaveChrome({
    dirty,
    draftRestored,
    error: Boolean(error),
    ready,
    saving,
    uploading,
  });
  const closingRef = useRef(false);
  const requestCloseRef = useRef<() => Promise<void>>(async () => undefined);
  const markAutosaveDirty = () => {
    dirtyRef.current = true;
    setDirty(true);
    setAutosaveGeneration((current) => current + 1);
  };
  const titleRef = useRef(title);
  const tagsTextRef = useRef(tagsText);
  const notebookIdRef = useRef(notebookId);
  titleRef.current = title;
  tagsTextRef.current = tagsText;
  notebookIdRef.current = notebookId;

  useEffect(() => () => {
    if (initialFocusTimerRef.current !== null) {
      clearTimeout(initialFocusTimerRef.current);
      initialFocusTimerRef.current = null;
    }
  }, []);

  const retryEditorStartup = useCallback(() => {
    if (initialFocusTimerRef.current !== null) {
      clearTimeout(initialFocusTimerRef.current);
      initialFocusTimerRef.current = null;
    }
    setReady(false);
    setStartupMs(null);
    setError(null);
    editorStartup.restart();
  }, [editorStartup.restart]);

  const persistDraft = async (contentJson: TiptapDoc) => {
    const currentMemo = memoBaseRef.current;
    if (!currentMemo) {
      return;
    }
    const contentSnapshot = JSON.stringify(contentJson);
    if (contentSnapshot === contentSnapshotRef.current) {
      flushResolverRef.current?.();
      flushResolverRef.current = null;
      return;
    }
    contentSnapshotRef.current = contentSnapshot;
    contentJsonRef.current = contentJson;
    contentMarkdownRef.current = docToMarkdown(contentJson);
    markAutosaveDirty();
    setError(null);
    flushResolverRef.current?.();
    flushResolverRef.current = null;
    await writeMobileMemoDraft({
      memoId: currentMemo.id,
      expectedRevision: currentMemo.revision,
      title: titleRef.current.trim(),
      contentMarkdown: contentMarkdownRef.current,
      notebookId: notebookIdRef.current,
      tagsText: tagsTextRef.current,
      updatedAt: new Date().toISOString(),
    });
  };

  const save = async (options?: { localOnly?: boolean }) => {
    const currentMemo = memoBaseRef.current;
    if (!currentMemo || !notebookIdRef.current) {
      return null;
    }
    if (!options?.localOnly && savingRef.current) {
      return null;
    }
    if (!dirtyRef.current) {
      return currentMemo;
    }
    // Capture whether the user kept typing while this save is in flight so we
    // do not clear the dirty flag and drop their next autosave.
    const dirtyGenerationAtStart = contentSnapshotRef.current;
    const isBackgroundLocalOnly = Boolean(options?.localOnly);
    if (!isBackgroundLocalOnly) {
      savingRef.current = true;
      setSaving(true);
      setError(null);
    }

    try {
      const savedMemo = await updateMutation.mutateAsync({
        localOnly: isBackgroundLocalOnly,
        memo: currentMemo,
        payload: {
          title: titleRef.current.trim() || DEFAULT_MEMO_TITLE,
          contentJson: contentJsonRef.current,
          contentMarkdown: contentMarkdownRef.current,
          notebookId: notebookIdRef.current,
          tags: parseTags(tagsTextRef.current),
        },
      });
      memoBaseRef.current = savedMemo;
      await clearMobileMemoDraft(currentMemo.id);
      if (contentSnapshotRef.current === dirtyGenerationAtStart) {
        dirtyRef.current = false;
        setDirty(false);
      } else {
        // Newer local edits arrived during the save. Restart the quiet period
        // so the follow-up save does not fire on the timer that already elapsed.
        markAutosaveDirty();
      }
      setDraftRestored(false);
      return savedMemo;
    } catch (saveError) {
      if (!isBackgroundLocalOnly) {
        setError(saveError instanceof Error ? saveError.message : "保存失败");
      }
      return null;
    } finally {
      if (!isBackgroundLocalOnly) {
        savingRef.current = false;
        setSaving(false);
        if (closingRef.current) {
          closingRef.current = false;
          void requestCloseRef.current();
        }
      }
    }
  };

  const flushEditor = () => flushMobileEditor(editorRef, flushResolverRef);
  const { aiPromptsJson, cancelSelectionAi, requestSelectionAi } = useMobileSelectionAi({
    client,
    editorRef,
    resolvedLocale,
    titleRef,
  });

  const requestClose = async () => {
    if (uploadingRef.current) {
      return;
    }
    if (savingRef.current) {
      closingRef.current = true;
      return;
    }
    closingRef.current = false;
    if (initialFocusTimerRef.current !== null) {
      clearTimeout(initialFocusTimerRef.current);
      initialFocusTimerRef.current = null;
    }
    await flushEditor();
    const savedMemo = await save();
    if (savedMemo) {
      onClose();
    }
  };
  requestCloseRef.current = requestClose;

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      void requestCloseRef.current();
      return true;
    });
    return () => subscription.remove();
  }, []);

  const pickAndUploadImage = async () => {
    if (!client || !memo || uploadingRef.current) {
      return;
    }
    if (memo.id.startsWith("local:")) {
      Alert.alert("正在同步新笔记", "首次同步完成后即可上传本地图片；图片链接现在就可以直接粘贴到正文。");
      return;
    }
    const assets = await pickUploadAssets();
    if (!assets.length) {
      return;
    }

    let uploadId: string | null = null;
    const sources: string[] = [];
    const uploadedEntries: Array<{ fallbackFilename: string; resource: UploadedEditorResource }> = [];
    uploadingRef.current = true;
    setUploading(true);
    setError(null);
    try {
      for (const asset of assets) {
        const isImage = asset.mimeType?.startsWith("image/") ?? false;
        uploadId = isImage ? createMobileImageUploadId() : null;
        if (isImage && uploadId) {
          const previewDataUrl = await createLocalImagePreviewDataUrl(asset).catch(() => "");
          safeDomCall(() => editorRef.current?.beginImageUpload(uploadId, previewDataUrl));
        }
        const uploadAsset = await prepareUploadAsset(asset, imageCompressionEnabled);
        const { resource } = await uploadMobileResource(client, memo.id, uploadAsset);
        const fallbackFilename = uploadAsset.name || (resource.kind === "image" ? "图片" : "附件");
        applyMobileEditorUpload(editorRef, resource, uploadId, fallbackFilename);
        uploadedEntries.push({ fallbackFilename, resource });
        if (resource.kind === "image") sources.push(resource.url);
        uploadId = null;
      }
    } catch (uploadError) {
      cancelMobileEditorUpload(editorRef, uploadId);
      setError(uploadError instanceof Error ? uploadError.message : "附件上传失败");
    } finally {
      if (sources.length > 0) {
        safeDomCall(() => editorRef.current?.finishImageBatch(sources));
      }
      if (uploadedEntries.length > 0) {
        await flushEditor();
        const ensured = ensureUploadedResourcesInEditorContent({
          attachmentPrefix: getMobileCatalog(resolvedLocale).mobile.common.attachmentPrefix,
          contentJson: contentJsonRef.current,
          contentMarkdown: contentMarkdownRef.current,
          resources: uploadedEntries,
        });
        if (ensured.changed) {
          contentJsonRef.current = ensured.contentJson;
          contentMarkdownRef.current = ensured.contentMarkdown;
          contentSnapshotRef.current = JSON.stringify(ensured.contentJson);
          safeDomCall(() => editorRef.current?.setContent(contentSnapshotRef.current));
        }
        markAutosaveDirty();
      }
      uploadingRef.current = false;
      setUploading(false);
      if (uploadedEntries.length > 0) {
        await save();
      }
    }
  };

  const canMutateEditorResource = useCallback(() => Boolean(memo && !memo.id.startsWith("local:")), [memo]);
  const {
    deleteResource,
    downloadResource,
    loadEditorResource,
    openResourceWithApp,
    renameResource,
    saveResourceAs,
    selectResource,
  } = useMobileEditorResourceActions({
    baseUrl,
    canMutate: canMutateEditorResource,
    client,
    editorRef,
    onLoadFailure: imageLoadFailureNotifier,
    onSelect: setResourceTarget,
    resolvedLocale,
    resourceCacheRef: resourceDataUrlCacheRef,
    sessionBaseUrl: session?.baseUrl,
    token: session?.token,
  });

  const editorElement = useMemo(
    () => (memo && baseUrl ? (
      <LocalTiptapEditor
        autoFocus={initialFocus === "body"}
        aiPromptsJson={aiPromptsJson}
        baseUrl={baseUrl}
        content={contentJsonRef.current}
        dom={{
          ...SAFE_DOM_WEBVIEW_PROPS,
          bounces: false,
          contentInsetAdjustmentBehavior: "never",
          overScrollMode: "never",
          scrollEnabled: false,
          style: styles.richEditorWebView,
        }}
        onChange={persistDraft}
        onAiCancel={cancelSelectionAi}
        onAiRequest={requestSelectionAi}
        onResourcePress={selectResource}
        onLoadResource={loadEditorResource}
        onPickImage={pickAndUploadImage}
        onReady={async (elapsedMs) => {
          setStartupMs(elapsedMs);
          setReady(true);
          recordEditorStartup(elapsedMs);
          if (initialFocusTimerRef.current !== null) {
            clearTimeout(initialFocusTimerRef.current);
          }
          // The DOM editor performs its own bounded focus retry. Reveal the Android
          // keyboard only after that retry instead of issuing another competing focus.
          if (Platform.OS === "android" && initialFocus === "body") {
            initialFocusTimerRef.current = setTimeout(() => {
              initialFocusTimerRef.current = null;
              showEdgeEverKeyboard();
            }, 180);
          }
        }}
        key={editorStartup.attempt}
        ref={editorRef}
        locale={resolvedLocale}
        theme={resolvedTheme}
      />
    ) : null),
    [aiPromptsJson, baseUrl, cancelSelectionAi, editorStartup.attempt, initialFocus, loadEditorResource, memo?.id, requestSelectionAi, resolvedLocale, resolvedTheme, selectResource],
  );

  useEffect(() => {
    const currentMemo = memoBaseRef.current;
    if (!currentMemo || !dirty) {
      return;
    }
    const timeout = setTimeout(() => {
      void writeMobileMemoDraft({
        memoId: currentMemo.id,
        expectedRevision: currentMemo.revision,
        title: titleRef.current.trim(),
        contentMarkdown: contentMarkdownRef.current,
        notebookId: notebookIdRef.current,
        tagsText: tagsTextRef.current,
        updatedAt: new Date().toISOString(),
      });
    }, 350);
    return () => clearTimeout(timeout);
  }, [dirty, memo, notebookId, tagsText, title]);

  const saveForBackgroundRef = useRef<() => void>(() => undefined);
  saveForBackgroundRef.current = () => {
    if (!memoBaseRef.current || uploadingRef.current || closingRef.current) {
      return;
    }
    const persistLocalNow = () => {
      const activeMemo = memoBaseRef.current;
      if (!activeMemo || !dirtyRef.current) {
        return;
      }
      void writeMobileMemoDraft({
        memoId: activeMemo.id,
        expectedRevision: activeMemo.revision,
        title: titleRef.current.trim(),
        contentMarkdown: contentMarkdownRef.current,
        notebookId: notebookIdRef.current,
        tagsText: tagsTextRef.current,
        updatedAt: new Date().toISOString(),
      }).catch(() => undefined);
      void save({ localOnly: true });
    };
    persistLocalNow();
    void flushMobileEditor(editorRef, flushResolverRef, 300).then(() => {
      if (uploadingRef.current || closingRef.current) {
        return;
      }
      persistLocalNow();
    });
  };

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      if (nextState === "active") {
        return;
      }
      saveForBackgroundRef.current();
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!memoBaseRef.current || !shouldScheduleMobileEditorAutosave({
      active: true,
      closing: closingRef.current,
      dirty,
      ready,
      saving: savingRef.current,
      uploading: uploadingRef.current,
    })) {
      return;
    }
    const timeout = setTimeout(() => {
      void flushEditor().then(() => save());
    }, MOBILE_EDITOR_AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [autosaveGeneration, dirty, memo, notebookId, ready, tagsText, title]);

  return (
    <SafeAreaView style={styles.richEditorSafeArea}>
      <KeyboardAvoidingView
        behavior="height"
        enabled={Platform.OS === "android"}
        style={styles.richEditorKeyboardAvoiding}
      >
        <View style={styles.createMemoHeader}>
          <Pressable accessibilityLabel="返回" accessibilityRole="button" disabled={uploading} onPress={() => void requestClose()} style={styles.createMemoBackButton}>
            <ChevronLeft color={uploading ? "#cbd5e1" : "#0f172a"} size={30} />
          </Pressable>
          <View style={styles.createMemoHeaderActions}>
            <Text numberOfLines={1} style={[styles.createMemoStatus, styles.richEditorHeaderStatus, saveChrome.emphasized && styles.createMemoStatusActive, error && styles.richEditorStatusError]}>{saveChrome.label}</Text>
            <Pressable
              accessibilityLabel="完成编辑"
              accessibilityRole="button"
              disabled={uploading || !ready}
              onPress={() => void requestClose()}
              style={[styles.createMemoDoneButton, (uploading || !ready) && styles.createMemoDoneButtonDisabled]}
            >
              <Text style={[styles.createMemoDoneText, (uploading || !ready) && styles.createMemoDoneTextDisabled]}>完成</Text>
            </Pressable>
          </View>
        </View>

        {memo && baseUrl ? (
          <View style={styles.richEditorContainer}>
            <TextInput
              autoFocus={initialFocus === "title"}
              onChangeText={(value) => {
                setTitle(value);
                markAutosaveDirty();
              }}
              placeholder={DEFAULT_MEMO_TITLE}
              placeholderTextColor="#94a3b8"
              selectTextOnFocus={initialFocus === "title"}
              style={styles.createMemoTitleInput}
              value={title}
            />
            <View style={[styles.createMemoMetaRow, styles.richStandaloneMetaRow]}>
              <Pressable accessibilityLabel="所在笔记本" accessibilityRole="button" onPress={() => setNotebookPickerOpen(true)} style={styles.createMemoNotebookButton}>
                <Text numberOfLines={1} style={styles.createMemoNotebookText}>{notebookLabel}</Text>
                <ChevronDown color="#64748b" size={14} />
              </Pressable>
              <Pressable accessibilityLabel="选择笔记标签" accessibilityRole="button" onPress={() => setTagPickerOpen(true)} style={[styles.createMemoTagsButton, styles.richStandaloneTagsInput]}>
                <Text numberOfLines={1} style={[styles.createMemoTagsInput, !tagsText && styles.createMemoTagsPlaceholder]}>
                  {tagsText || "添加标签"}
                </Text>
                <ChevronDown color="#94a3b8" size={14} />
              </Pressable>
              <SmartTagButton
                client={client}
                contentMarkdown={contentMarkdownRef.current}
                disabled={saving || uploading}
                onChange={(nextTags) => {
                  setTagsText(nextTags.join(", "));
                  markAutosaveDirty();
                }}
                selectedTags={parseTags(tagsText)}
                title={title}
              />
            </View>
            {draftRestored ? <Text style={styles.richEditorDraftNotice}>已恢复上次未完成的本地草稿</Text> : null}
            <View style={styles.richEditorFrame}>
              {editorElement}
              {!ready ? <MobileEditorStartupOverlay onRetry={retryEditorStartup} timedOut={editorStartup.timedOut} /> : null}
            </View>
            {error ? <Text style={styles.richEditorInlineError}>{error}</Text> : null}
            {startupMs !== null && __DEV__ ? <Text style={styles.richEditorPerf}>本地编辑器启动：{startupMs}ms</Text> : null}
          </View>
        ) : (
          <View style={styles.centerState}>
            <Text style={styles.errorText}>缺少笔记数据，无法打开富文本编辑器</Text>
          </View>
        )}
        <NotebookPickerModal
          activeNotebookId={notebookId}
          includeAllNotes={false}
          notebooks={notebooks}
          onClose={() => setNotebookPickerOpen(false)}
          onSelect={(nextNotebookId) => {
            if (!nextNotebookId || nextNotebookId === "all") {
              setNotebookPickerOpen(false);
              return;
            }
            setNotebookId(nextNotebookId);
            setNotebookPickerOpen(false);
            markAutosaveDirty();
          }}
          visible={notebookPickerOpen}
        />
        <TagPickerModal
          dataScope={createMobileDataScope(session?.baseUrl ?? baseUrl, session?.user?.id)}
          onChange={(nextTags) => {
            setTagsText(nextTags.join(", "));
            markAutosaveDirty();
          }}
          onClose={() => setTagPickerOpen(false)}
          selectedTags={parseTags(tagsText)}
          visible={tagPickerOpen}
        />
        <MobileVideoPlayerModal
          baseUrl={baseUrl}
          client={client}
          onClose={() => setVideoTarget(null)}
          onOpenActions={(target) => setResourceTarget(target)}
          paused={Boolean(resourceTarget)}
          target={videoTarget}
          token={session?.token}
        />
        <MobileResourceActions
          canMutate={Boolean(memo && !memo.id.startsWith("local:"))}
          onClose={() => setResourceTarget(null)}
          onDelete={async (target) => {
            await deleteResource(target);
            setVideoTarget((current) => (current?.resourceId === target.resourceId ? null : current));
          }}
          onDownload={downloadResource}
          onOpenWith={openResourceWithApp}
          onPlay={(target) => setVideoTarget(target)}
          onRename={async (target, filename) => {
            await renameResource(target, filename);
            setVideoTarget((current) => (current?.resourceId === target.resourceId ? { ...current, filename } : current));
          }}
          onSaveAs={saveResourceAs}
          target={resourceTarget}
        />
        {uploadSourcePicker}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};
