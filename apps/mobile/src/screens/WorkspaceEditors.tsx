import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AppState, BackHandler, type AppStateStatus } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Alert } from "../components/LocalizedText";
import {
  DEFAULT_MEMO_TITLE,
  docToMarkdown,
  markdownToDoc,
  type MemoDetail,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import {
  clearMobileNewMemoDraft,
  writeMobileMemoDraft,
} from "../lib/mobile-drafts";
import { getMobileCatalog, useMobileLocale } from "../lib/mobile-locale";
import { useSession } from "../lib/session";
import { cancelMobileMemoQueueItems } from "../lib/sync-queue";
import { replaceLocalMemoId, resolveLocalMemo, upsertLocalMemo } from "../lib/local-mirror";
import { recordEditorStartup } from "../lib/startup-performance";
import { prepareUploadAsset, type MobileImageUploadAsset } from "../lib/mobile-image-upload";
import { uploadMobileResource } from "../lib/mobile-resource-upload";
import LocalTiptapEditor from "../components/LocalTiptapEditor";
import type { LocalTiptapEditorRef } from "../components/local-tiptap/types";
import { SAFE_DOM_WEBVIEW_PROPS } from "../lib/mobile-dom";
import { safeDomCall } from "../lib/safe-dom-call";
import {
  applyMobileEditorUpload,
  cancelMobileEditorUpload,
  ensureUploadedResourcesInEditorContent,
  flushMobileEditor,
  type UploadedEditorResource,
} from "../lib/mobile-editor-controller";
import {
  MOBILE_EDITOR_AUTOSAVE_DELAY_MS,
  shouldScheduleMobileEditorAutosave,
} from "../hooks/mobile-editor-save-chrome";
import { hasPersistableMobileNewMemoContent, shouldDiscardBlankMobileNewMemo } from "../hooks/mobile-editor-close";
import { useMobileTheme } from "../lib/mobile-theme";
import { createMemoSeedHasContent, type MobileCreateMemoSeed } from "../lib/mobile-templates";
import { createMobileDraftWriteBarrier } from "../lib/mobile-draft-write-barrier";
import { collectClipRehostImageUrls } from "../lib/mobile-wechat-clip-images";
import { useMobileAudioRecorder } from "../hooks/useMobileAudioRecorder";
import { useMobileEditorResourceActions } from "../hooks/useMobileEditorResourceActions";
import { useMobileEditorUploadAsset } from "../hooks/useMobileEditorUploadAsset";
import { useMobileSelectionAi } from "../hooks/useMobileSelectionAi";
import type { MobileResourceTarget } from "../lib/mobile-attachments";
import { createOnceProtectedResourceFailureNotifier } from "../lib/mobile-protected-resources";
import { parseTags } from "./workspace-utils";
import { styles } from "./workspace-styles";
import { CreateMemoBodyAndOverlays, CreateMemoHeader } from "./workspace/CreateMemoChrome";
import {
  clearDraftsAndInvalidateAfterCreate,
  createLocalMemoAndQueue,
  runSaveMaterializedMemo,
  type SaveMaterializedMemoOptions,
} from "./workspace/create-memo-persistence";
import {
  alertProtectedImageLoadFailure,
  createLocalImagePreviewDataUrl,
  createMobileImageUploadId,
  useCreateMemoKeyboardFocus,
  useMobileEditorStartupGuard,
  type CreateMemoModalProps,
} from "./workspace/editor-shared";
import { useCreateMemoClipRehost } from "./workspace/useCreateMemoClipRehost";

export { RichEditorModal } from "./workspace/RichEditorModal";

export const CreateMemoModal = ({
  baseUrl,
  client: clientProp,
  dataScope,
  defaultNotebookId,
  finishForIncomingShare = false,
  imageCompressionEnabled,
  initialDraft,
  initialSharedImages = [],
  notebooks,
  onCreated,
  onDismiss,
  onQueued,
  syncQueueScope,
  updateMutation,
}: CreateMemoModalProps) => {
  const sessionState = useSession();
  const client = clientProp ?? sessionState.client;
  const session = sessionState.session;
  const queryClient = useQueryClient();
  const { resolvedLocale, translate } = useMobileLocale();
  const { resolvedTheme } = useMobileTheme();
  const fallbackNotebookId = defaultNotebookId;
  const editorRef = useRef<LocalTiptapEditorRef>(null);
  const resourceDataUrlCacheRef = useRef(new Map<string, Promise<string | null>>());
  const imageLoadFailureNotifier = useMemo(
    () =>
      createOnceProtectedResourceFailureNotifier((failure) => {
        alertProtectedImageLoadFailure(resolvedLocale, failure);
      }),
    [resolvedLocale],
  );
  const contentJsonRef = useRef<TiptapDoc>(markdownToDoc(""));
  const contentMarkdownRef = useRef("");
  const contentSnapshotRef = useRef(JSON.stringify(contentJsonRef.current));
  const draftVersionRef = useRef(0);
  const draftWriteBarrier = useMemo(createMobileDraftWriteBarrier, []);
  const flushResolverRef = useRef<(() => void) | null>(null);
  const materializedMemoRef = useRef<MemoDetail | null>(null);
  const [hasMaterializedMemo, setHasMaterializedMemo] = useState(false);
  const [hasServerMemo, setHasServerMemo] = useState(false);
  const savingMaterializedRef = useRef(false);
  const materializedSavePromiseRef = useRef<Promise<MemoDetail | null> | null>(null);
  const [savingMaterialized, setSavingMaterialized] = useState(false);
  const [materializedSaveError, setMaterializedSaveError] = useState<string | null>(null);
  const dirtyRef = useRef(false);
  const [autosaveGeneration, setAutosaveGeneration] = useState(0);
  const [notebookId, setNotebookId] = useState(fallbackNotebookId);
  const [title, setTitle] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [contentMarkdown, setContentMarkdown] = useState("");
  const [notebookPickerOpen, setNotebookPickerOpen] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const [imageOperation, setImageOperation] = useState<"idle" | "creating" | "uploading">("idle");
  const imageOperationRef = useRef(imageOperation);
  const sharedImagesHandledRef = useRef(false);
  const initialRehostUrls = useMemo(() => collectClipRehostImageUrls(initialDraft), []);
  const clipImagesHandledRef = useRef(false);
  const [importingSharedImages, setImportingSharedImages] = useState(
    initialSharedImages.length > 0 || (initialRehostUrls.length > 0 && Boolean(client)),
  );
  const [sharedImageImportFailed, setSharedImageImportFailed] = useState(false);
  const failedSharedImageUrisRef = useRef(new Set<string>());
  const shareHandoffStartedRef = useRef(false);
  const createPendingRef = useRef(false);
  const submitStartedRef = useRef(false);
  const [submitStarted, setSubmitStarted] = useState(false);
  const [resourceTarget, setResourceTarget] = useState<MobileResourceTarget | null>(null);
  const [videoTarget, setVideoTarget] = useState<MobileResourceTarget | null>(null);
  const editorStartup = useMobileEditorStartupGuard({ active: draftLoaded && Boolean(baseUrl), ready: editorReady });
  const { pickUploadAssets, uploadSourcePicker } = useMobileEditorUploadAsset();
  const { recordAudioAsset, audioRecorderModal } = useMobileAudioRecorder();
  const targetNotebookId = notebookId || fallbackNotebookId;
  const selectedNotebookName = notebooks.find((notebook) => notebook.id === targetNotebookId)?.name ?? "选择笔记本";
  const titleRef = useRef(title);
  const tagsTextRef = useRef(tagsText);
  const targetNotebookIdRef = useRef(targetNotebookId);
  const onQueuedRef = useRef(onQueued);
  const updateMutationRef = useRef(updateMutation);
  const onDismissRef = useRef(onDismiss);
  const importingSharedImagesRef = useRef(importingSharedImages);
  const userEditedSinceOpenRef = useRef(false);
  const notebooksRef = useRef(notebooks);
  notebooksRef.current = notebooks;
  titleRef.current = title;
  tagsTextRef.current = tagsText;
  targetNotebookIdRef.current = targetNotebookId;
  imageOperationRef.current = imageOperation;
  onQueuedRef.current = onQueued;
  updateMutationRef.current = updateMutation;
  onDismissRef.current = onDismiss;
  importingSharedImagesRef.current = importingSharedImages;
  const stableOnQueued = useCallback(() => onQueuedRef.current(), []);

  const { aiPromptsJson, cancelSelectionAi, requestSelectionAi } = useMobileSelectionAi({
    client,
    editorRef,
    resolvedLocale,
    titleRef,
  });

  const pushBodyToEditor = useCallback((doc: TiptapDoc) => {
    safeDomCall(() => editorRef.current?.setContent(JSON.stringify(doc)));
  }, []);

  const { clearFocusTimers, scheduleBodyKeyboard } = useCreateMemoKeyboardFocus(editorRef);

  const retryEditorStartup = useCallback(() => {
    clearFocusTimers();
    setEditorReady(false);
    editorStartup.restart();
  }, [clearFocusTimers, editorStartup.restart]);

  // Component is only mounted while create is open — init once on mount.
  useEffect(() => {
    let active = true;
    setDraftLoaded(false);
    setEditorReady(false);
    setTemplatePickerOpen(false);
    userEditedSinceOpenRef.current = false;
    draftVersionRef.current = 0;
    dirtyRef.current = false;
    setMaterializedSaveError(null);

    if (initialDraft) {
      const markdown = initialDraft.contentMarkdown;
      contentMarkdownRef.current = markdown;
      contentJsonRef.current = markdownToDoc(markdown);
      contentSnapshotRef.current = JSON.stringify(contentJsonRef.current);
      setTitle(initialDraft.title);
      setTagsText(initialDraft.tagsText);
      setContentMarkdown(markdown);
      setNotebookId(fallbackNotebookId);
      setDirty(false);
      setDraftLoaded(true);
      return () => {
        active = false;
      };
    }

    contentMarkdownRef.current = "";
    contentJsonRef.current = markdownToDoc("");
    contentSnapshotRef.current = JSON.stringify(contentJsonRef.current);
    setTitle("");
    setTagsText("");
    setContentMarkdown("");
    setNotebookId(fallbackNotebookId);
    setDirty(false);

    // A regular create session must always start blank. Remove any legacy
    // auto-saved create draft instead of restoring content from the last one.
    void clearMobileNewMemoDraft(dataScope).catch(() => undefined).finally(() => {
      if (active) {
        setDraftLoaded(true);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only for create screen lifetime
  }, []);

  const isWebClipDraft = Boolean(
    initialDraft && "sourceUrl" in initialDraft && typeof initialDraft.sourceUrl === "string" && initialDraft.sourceUrl.length > 0,
  );

  const persistCurrentDraft = useCallback(() => {
    const materializedMemo = materializedMemoRef.current;
    const currentTitle = titleRef.current;
    const currentContentMarkdown = contentMarkdownRef.current;
    const currentNotebookId = targetNotebookIdRef.current;
    const currentTagsText = tagsTextRef.current;
    const updatedAt = new Date().toISOString();

    return draftWriteBarrier.enqueue(() => (materializedMemo
      ? writeMobileMemoDraft({
        memoId: materializedMemo.id,
        expectedRevision: materializedMemo.revision,
        title: currentTitle,
        contentMarkdown: currentContentMarkdown,
        notebookId: currentNotebookId,
        tagsText: currentTagsText,
        updatedAt,
      })
      : Promise.resolve()));
  }, [draftWriteBarrier]);

  const applyTemplateSeed = useCallback((seed: MobileCreateMemoSeed) => {
    const markdown = seed.contentMarkdown;
    const doc = markdownToDoc(markdown);
    contentMarkdownRef.current = markdown;
    contentJsonRef.current = doc;
    contentSnapshotRef.current = JSON.stringify(doc);
    setTitle(seed.title);
    setTagsText(seed.tagsText);
    setContentMarkdown(markdown);
    draftVersionRef.current += 1;
    userEditedSinceOpenRef.current = true;
    dirtyRef.current = true;
    setDirty(true);
    setMaterializedSaveError(null);
    setAutosaveGeneration((current) => current + 1);
    // In-place body replace — never remount DomWebView (remount costs ~1s and breaks Android IME).
    pushBodyToEditor(doc);
    scheduleBodyKeyboard(80);
  }, [pushBodyToEditor, scheduleBodyKeyboard]);

  const requestApplyTemplateSeed = useCallback((seed: MobileCreateMemoSeed) => {
    const current = {
      title: titleRef.current,
      contentMarkdown: contentMarkdownRef.current,
      tagsText: tagsTextRef.current,
    };
    if (createMemoSeedHasContent(current)) {
      Alert.alert(translate("应用模板？"), translate("当前内容将被模板内容替换。"), [
        { text: translate("取消"), style: "cancel" },
        { text: translate("替换"), style: "destructive", onPress: () => applyTemplateSeed(seed) },
      ]);
      return;
    }
    applyTemplateSeed(seed);
  }, [applyTemplateSeed, translate]);

  useEffect(() => {
    if (!draftLoaded || !dirty || isWebClipDraft) {
      return;
    }
    const timeout = setTimeout(() => {
      // Persist crash-recovery draft only; `dirty` clears solely after the memo
      // itself is written to SQLite + server/outbox.
      void persistCurrentDraft().catch(() => undefined);
    }, 350);
    return () => clearTimeout(timeout);
  }, [contentMarkdown, dirty, draftLoaded, isWebClipDraft, persistCurrentDraft, tagsText, targetNotebookId, title]);

  const flushEditor = useCallback(() => flushMobileEditor(editorRef, flushResolverRef), []);

  const saveMaterializedMemo = useCallback((options?: SaveMaterializedMemoOptions) => runSaveMaterializedMemo({
    contentJsonRef,
    contentMarkdownRef,
    dataScope,
    dirtyRef,
    draftVersionRef,
    draftWriteBarrier,
    isWebClipDraft,
    materializedMemoRef,
    materializedSavePromiseRef,
    onQueued: stableOnQueued,
    queryClient,
    savingMaterializedRef,
    setAutosaveGeneration,
    setDirty,
    setHasMaterializedMemo,
    setHasServerMemo,
    setMaterializedSaveError,
    setSavingMaterialized,
    syncQueueScope,
    tagsTextRef,
    targetNotebookIdRef,
    titleRef,
    updateMutation: updateMutationRef.current,
  }, options), [dataScope, draftWriteBarrier, isWebClipDraft, queryClient, stableOnQueued, syncQueueScope]);

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!targetNotebookId) {
        throw new Error("请先创建一个笔记本");
      }
      if (materializedMemoRef.current) {
        const saved = await saveMaterializedMemo({ force: true });
        if (!saved) {
          throw new Error("保存失败");
        }
        return saved;
      }
      return createLocalMemoAndQueue({
        contentJson: contentJsonRef.current,
        contentMarkdown: contentMarkdownRef.current,
        dataScope,
        notebookId: targetNotebookId,
        syncQueueScope,
        tagsText,
        title,
      });
    },
    onSuccess: async (memo) => {
      await clearDraftsAndInvalidateAfterCreate({
        dataScope,
        draftWriteBarrier,
        isWebClipDraft,
        materializedMemoId: materializedMemoRef.current?.id ?? null,
        memoId: memo.id,
        queryClient,
      });
      setTitle("");
      setTagsText("");
      setContentMarkdown("");
      contentMarkdownRef.current = "";
      contentJsonRef.current = markdownToDoc("");
      contentSnapshotRef.current = JSON.stringify(contentJsonRef.current);
      materializedMemoRef.current = null;
      setHasMaterializedMemo(false);
      setHasServerMemo(false);
      draftVersionRef.current += 1;
      dirtyRef.current = false;
      setDirty(false);
      setMaterializedSaveError(null);
      void stableOnQueued();
      onCreated(memo);
    },
    onError: () => {
      submitStartedRef.current = false;
      draftWriteBarrier.unblock();
      setSubmitStarted(false);
      draftVersionRef.current += 1;
      dirtyRef.current = true;
      setDirty(true);
      if (!isWebClipDraft) {
        void persistCurrentDraft().catch(() => undefined);
      }
    },
  });
  createPendingRef.current = createMutation.isPending;
  const canSubmitCreateMemo = Boolean(targetNotebookId) && !submitStarted && !createMutation.isPending && imageOperation === "idle";
  const canUseTemplate = editorReady && imageOperation === "idle" && !submitStarted && !createMutation.isPending;

  const materializeMemoForImage = useCallback(async () => {
    while (materializedSavePromiseRef.current) {
      await materializedSavePromiseRef.current.catch(() => null);
    }
    const existing = materializedMemoRef.current
      ? (await resolveLocalMemo(dataScope, materializedMemoRef.current.id) ?? materializedMemoRef.current)
      : null;
    if (existing) {
      materializedMemoRef.current = existing;
      setHasMaterializedMemo(true);
      if (!existing.id.startsWith("local:")) {
        setHasServerMemo(true);
        return existing;
      }
    }
    if (!client || !targetNotebookIdRef.current) {
      throw new Error("当前无法连接实例，请稍后重试");
    }
    setImageOperation("creating");
    await flushEditor();
    if (existing && existing.id.startsWith("local:")) {
      // Flush any latest edits into the pending local memo and try syncing it
      // through the single outbox loop first so we never create a server duplicate.
      await saveMaterializedMemo({ localOnly: true });
      await stableOnQueued();
      const afterSync = await resolveLocalMemo(dataScope, existing.id);
      if (afterSync && !afterSync.id.startsWith("local:")) {
        materializedMemoRef.current = afterSync;
        setHasMaterializedMemo(true);
        setHasServerMemo(true);
        return afterSync;
      }
      const response = await client.createMemo({
        notebookId: targetNotebookIdRef.current,
        title: titleRef.current.trim() || DEFAULT_MEMO_TITLE,
        contentJson: contentJsonRef.current,
        contentMarkdown: contentMarkdownRef.current.trim(),
        tags: parseTags(tagsTextRef.current),
      });
      await cancelMobileMemoQueueItems(syncQueueScope, existing.id);
      await replaceLocalMemoId(dataScope, existing.id, response.memo);
      materializedMemoRef.current = response.memo;
      setHasMaterializedMemo(true);
      setHasServerMemo(true);
      if (!isWebClipDraft) {
        await clearMobileNewMemoDraft(dataScope);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
        queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
      ]);
      return response.memo;
    }
    const response = await client.createMemo({
      notebookId: targetNotebookIdRef.current,
      title: titleRef.current.trim() || DEFAULT_MEMO_TITLE,
      contentJson: contentJsonRef.current,
      contentMarkdown: contentMarkdownRef.current.trim(),
      tags: parseTags(tagsTextRef.current),
    });
    materializedMemoRef.current = response.memo;
    setHasMaterializedMemo(true);
    setHasServerMemo(true);
    await upsertLocalMemo(dataScope, response.memo);
    if (!isWebClipDraft) {
      await clearMobileNewMemoDraft(dataScope);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
      queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
    ]);
    return response.memo;
  }, [client, dataScope, flushEditor, isWebClipDraft, queryClient, saveMaterializedMemo, stableOnQueued, syncQueueScope]);

  const persistUploadedResources = async (
    entries: Array<{ fallbackFilename: string; resource: UploadedEditorResource }>,
  ) => {
    if (entries.length === 0 || !materializedMemoRef.current) {
      return;
    }
    await flushEditor();
    const ensured = ensureUploadedResourcesInEditorContent({
      attachmentPrefix: getMobileCatalog(resolvedLocale).mobile.common.attachmentPrefix,
      contentJson: contentJsonRef.current,
      contentMarkdown: contentMarkdownRef.current,
      resources: entries,
    });
    if (ensured.changed) {
      contentJsonRef.current = ensured.contentJson;
      contentMarkdownRef.current = ensured.contentMarkdown;
      contentSnapshotRef.current = JSON.stringify(ensured.contentJson);
      setContentMarkdown(ensured.contentMarkdown);
      pushBodyToEditor(ensured.contentJson);
    }
    dirtyRef.current = true;
    draftVersionRef.current += 1;
    setDirty(true);
    await persistCurrentDraft().catch(() => undefined);
    await saveMaterializedMemo();
  };

  const uploadImageAsset = async (
    asset: MobileImageUploadAsset | null,
    keepBusy = false,
  ): Promise<{ fallbackFilename: string; resource: UploadedEditorResource } | null | undefined> => {
    let uploadId: string | null = null;
    try {
      if (!asset) {
        return null;
      }
      const isImage = asset.mimeType?.startsWith("image/") ?? false;
      if (isImage) {
        uploadId = createMobileImageUploadId();
        const previewDataUrl = await createLocalImagePreviewDataUrl(asset).catch(() => "");
        safeDomCall(() => editorRef.current?.beginImageUpload(uploadId, previewDataUrl));
      }
      const memo = await materializeMemoForImage();
      setImageOperation("uploading");
      const uploadAsset = await prepareUploadAsset(asset, imageCompressionEnabled);
      const { resource } = await uploadMobileResource(client!, memo.id, uploadAsset);
      const fallbackFilename = uploadAsset.name || (resource.kind === "image" ? "图片" : "附件");
      applyMobileEditorUpload(editorRef, resource, uploadId, fallbackFilename);
      const entry = { fallbackFilename, resource };
      if (!keepBusy) {
        if (resource.kind === "image") {
          safeDomCall(() => editorRef.current?.finishImageBatch([resource.url]));
        }
        await persistUploadedResources([entry]);
      }
      failedSharedImageUrisRef.current.delete(asset.uri);
      setSharedImageImportFailed(failedSharedImageUrisRef.current.size > 0);
      return entry;
    } catch (error) {
      cancelMobileEditorUpload(editorRef, uploadId);
      if (asset && initialSharedImages.some((image) => image.uri === asset.uri)) {
        failedSharedImageUrisRef.current.add(asset.uri);
        setSharedImageImportFailed(true);
      }
      Alert.alert("附件上传失败", error instanceof Error ? error.message : "请检查网络连接后重试", [
        { text: "取消", style: "cancel" },
        // Keep the source asset in this editor so retrying does not require
        // sharing again or creating another remote memo.
        { text: "重试", onPress: () => { void uploadImageAsset(asset); } },
      ]);
      return undefined;
    } finally {
      if (!keepBusy) setImageOperation("idle");
    }
  };

  const pickAndUploadImage = async () => {
    const assets = await pickUploadAssets();
    if (!assets.length) return;
    const entries: Array<{ fallbackFilename: string; resource: UploadedEditorResource }> = [];
    const sources: string[] = [];
    setImageOperation("uploading");
    try {
      for (const asset of assets) {
        const uploaded = await uploadImageAsset(asset, true);
        if (uploaded === undefined) break;
        if (uploaded) {
          entries.push(uploaded);
          if (uploaded.resource.kind === "image") sources.push(uploaded.resource.url);
        }
      }
      if (sources.length > 0) {
        safeDomCall(() => editorRef.current?.finishImageBatch(sources));
      }
      if (entries.length > 0) {
        await persistUploadedResources(entries);
      }
    } finally {
      setImageOperation("idle");
    }
  };

  const recordAndUploadAudio = async () => {
    const asset = await recordAudioAsset();
    if (!asset) return;
    await uploadImageAsset(asset);
  };

  useEffect(() => {
    if (!editorReady || sharedImagesHandledRef.current || initialSharedImages.length === 0) {
      return;
    }
    sharedImagesHandledRef.current = true;
    void (async () => {
      const keepBusy = initialSharedImages.length > 1;
      const entries: Array<{ fallbackFilename: string; resource: UploadedEditorResource }> = [];
      const sources: string[] = [];
      try {
        for (const image of initialSharedImages) {
          const uploaded = await uploadImageAsset(image, keepBusy);
          if (uploaded === undefined) {
            setSharedImageImportFailed(true);
          } else if (uploaded) {
            entries.push(uploaded);
            if (uploaded.resource.kind === "image") sources.push(uploaded.resource.url);
          }
        }
        if (keepBusy) {
          if (sources.length > 0) {
            safeDomCall(() => editorRef.current?.finishImageBatch(sources));
          }
          if (entries.length > 0) {
            await persistUploadedResources(entries);
          }
        }
      } finally {
        if (keepBusy) {
          setImageOperation("idle");
        }
        setImportingSharedImages(false);
      }
    })();
  }, [editorReady, initialSharedImages]);

  useCreateMemoClipRehost({
    client,
    clipImagesHandledRef,
    contentJsonRef,
    contentMarkdownRef,
    contentSnapshotRef,
    dirtyRef,
    draftVersionRef,
    editorReady,
    flushEditor,
    imageCompressionEnabled,
    initialRehostUrls,
    materializeMemoForImage,
    pushBodyToEditor,
    saveMaterializedMemo,
    setContentMarkdown,
    setDirty,
    setImageOperation,
    setImportingSharedImages,
    translate,
  });

  const markDirty = () => {
    if (submitStartedRef.current) {
      return;
    }
    userEditedSinceOpenRef.current = true;
    draftVersionRef.current += 1;
    dirtyRef.current = true;
    setDirty(true);
    setMaterializedSaveError(null);
    setAutosaveGeneration((current) => current + 1);
  };

  useEffect(() => {
    const canPersistContent = hasMaterializedMemo || hasPersistableMobileNewMemoContent({
      title,
      defaultTitle: DEFAULT_MEMO_TITLE,
      contentMarkdown,
      contentJson: contentJsonRef.current,
      tags: parseTags(tagsText),
    });
    if (!targetNotebookId || !canPersistContent || !shouldScheduleMobileEditorAutosave({
      active: draftLoaded,
      closing: submitStarted,
      dirty,
      ready: editorReady,
      saving: savingMaterialized,
      uploading: imageOperation !== "idle" || importingSharedImages,
    })) {
      return;
    }
    const timeout = setTimeout(() => {
      void flushEditor().then(() => saveMaterializedMemo({ allowCreateLocal: true }));
    }, MOBILE_EDITOR_AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [
    autosaveGeneration,
    contentMarkdown,
    dirty,
    draftLoaded,
    editorReady,
    flushEditor,
    hasMaterializedMemo,
    imageOperation,
    importingSharedImages,
    saveMaterializedMemo,
    savingMaterialized,
    submitStarted,
    tagsText,
    targetNotebookId,
    title,
  ]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      if (
        nextState === "active"
        || submitStartedRef.current
        || createPendingRef.current
        || imageOperationRef.current !== "idle"
      ) {
        return;
      }
      const hasUnsavedContent = () =>
        materializedMemoRef.current
          ? dirtyRef.current
          : hasPersistableMobileNewMemoContent({
            title: titleRef.current,
            defaultTitle: DEFAULT_MEMO_TITLE,
            contentMarkdown: contentMarkdownRef.current,
            contentJson: contentJsonRef.current,
            tags: parseTags(tagsTextRef.current),
          });
      // Stage 1: persist already-captured state durably to SQLite + outbox immediately.
      if (hasUnsavedContent()) {
        void saveMaterializedMemo({ allowCreateLocal: true, localOnly: true });
      }
      // Stage 2: short-timeout WebView flush catches keystrokes still inside the 500ms debounce.
      void flushMobileEditor(editorRef, flushResolverRef, 300).then(() => {
        if (
          submitStartedRef.current
          || createPendingRef.current
          || imageOperationRef.current !== "idle"
        ) {
          return;
        }
        if (hasUnsavedContent()) {
          void saveMaterializedMemo({ allowCreateLocal: true, localOnly: true });
        }
      });
    });
    return () => subscription.remove();
  }, [saveMaterializedMemo]);

  const closeOrSubmitCreateMemo = async (allowDiscardBlank: boolean) => {
    if (submitStartedRef.current || createPendingRef.current || imageOperationRef.current !== "idle") {
      return;
    }
    submitStartedRef.current = true;
    setSubmitStarted(true);
    if (materializedSavePromiseRef.current) {
      await materializedSavePromiseRef.current.catch(() => null);
    }
    const draftsDrained = draftWriteBarrier.blockAndDrain();
    try {
      await flushEditor();
      await draftsDrained;
      if (allowDiscardBlank && shouldDiscardBlankMobileNewMemo({
        title: titleRef.current,
        defaultTitle: DEFAULT_MEMO_TITLE,
        contentMarkdown: contentMarkdownRef.current,
        contentJson: contentJsonRef.current,
        tags: parseTags(tagsTextRef.current),
        hasMaterializedMemo: Boolean(materializedMemoRef.current),
        importingSharedImages: importingSharedImagesRef.current,
      })) {
        if (!isWebClipDraft) {
          await clearMobileNewMemoDraft(dataScope).catch(() => undefined);
        }
        clearFocusTimers();
        dirtyRef.current = false;
        setDirty(false);
        submitStartedRef.current = false;
        draftWriteBarrier.unblock();
        setSubmitStarted(false);
        onDismissRef.current();
        return;
      }
      createMutation.mutate();
    } catch {
      submitStartedRef.current = false;
      draftWriteBarrier.unblock();
      setSubmitStarted(false);
    }
  };

  const submitCreateMemo = () => closeOrSubmitCreateMemo(false);
  const requestClose = () => closeOrSubmitCreateMemo(true);
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (!finishForIncomingShare) {
      shareHandoffStartedRef.current = false;
      return;
    }
    if (!draftLoaded || !editorReady || importingSharedImages || sharedImageImportFailed || imageOperation !== "idle" || submitStarted || shareHandoffStartedRef.current) {
      return;
    }
    // Save through the normal close path, including editor flush and queued
    // writes. On failure keep both this editor and the next share intact;
    // the user can retry saving without an automatic retry loop.
    shareHandoffStartedRef.current = true;
    void submitCreateMemo();
  }, [finishForIncomingShare, draftLoaded, editorReady, importingSharedImages, sharedImageImportFailed, imageOperation, submitStarted, submitCreateMemo]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      void requestCloseRef.current();
      return true;
    });
    return () => {
      subscription.remove();
      clearFocusTimers();
    };
  }, [clearFocusTimers]);

  const canMutateEditorResource = useCallback(
    () => Boolean(materializedMemoRef.current && !materializedMemoRef.current.id.startsWith("local:")),
    [],
  );
  const {
    deleteResource,
    downloadResource,
    loadEditorResource,
    loadVideoThumbnail,
    openResourceWithApp,
    renameResource,
    saveResourceAs,
    selectResource,
    selectVideo,
  } = useMobileEditorResourceActions({
    baseUrl,
    canMutate: canMutateEditorResource,
    client,
    editorRef,
    onLoadFailure: imageLoadFailureNotifier,
    onSelect: setResourceTarget,
    onSelectVideo: setVideoTarget,
    resolvedLocale,
    resourceCacheRef: resourceDataUrlCacheRef,
    sessionBaseUrl: session?.baseUrl,
    token: session?.token,
  });

  const editorElement = useMemo(() => (draftLoaded && baseUrl ? (
    <LocalTiptapEditor
      autoFocus
      aiPromptsJson={aiPromptsJson}
      baseUrl={baseUrl}
      content={contentJsonRef.current}
      dom={{
        ...SAFE_DOM_WEBVIEW_PROPS,
        bounces: false,
        contentInsetAdjustmentBehavior: "never",
        overScrollMode: "never",
        scrollEnabled: false,
        style: styles.createMemoEditor,
      }}
      onChange={async (contentJson) => {
        const nextSnapshot = JSON.stringify(contentJson);
        if (nextSnapshot === contentSnapshotRef.current) {
          flushResolverRef.current?.();
          flushResolverRef.current = null;
          return;
        }
        contentSnapshotRef.current = nextSnapshot;
        contentJsonRef.current = contentJson;
        const markdown = docToMarkdown(contentJson);
        contentMarkdownRef.current = markdown;
        setContentMarkdown(markdown);
        markDirty();
        flushResolverRef.current?.();
        flushResolverRef.current = null;
      }}
      onAiCancel={cancelSelectionAi}
      onAiRequest={requestSelectionAi}
      onResourcePress={selectResource}
      onVideoPreview={selectVideo}
      onLoadResource={loadEditorResource}
      onLoadVideoThumbnail={loadVideoThumbnail}
      onPickImage={pickAndUploadImage}
      onRecordAudio={recordAndUploadAudio}
      onReady={async (elapsedMs) => {
        setEditorReady(true);
        recordEditorStartup(elapsedMs);
        // LocalTiptapEditor owns caret placement; native only reveals the IME after
        // its final focus retry so the two layers cannot race each other.
        scheduleBodyKeyboard(180, false);
      }}
      key={editorStartup.attempt}
      ref={editorRef}
      locale={resolvedLocale}
      theme={resolvedTheme}
    />
  ) : null), [aiPromptsJson, baseUrl, cancelSelectionAi, draftLoaded, editorStartup.attempt, loadEditorResource, loadVideoThumbnail, pushBodyToEditor, requestSelectionAi, resolvedLocale, resolvedTheme, scheduleBodyKeyboard, selectResource, selectVideo]);

  return (
    <SafeAreaView edges={["top", "left", "right", "bottom"]} style={styles.createMemoSafeArea}>
      <CreateMemoHeader
        canSubmitCreateMemo={canSubmitCreateMemo}
        canUseTemplate={canUseTemplate}
        createPending={createMutation.isPending}
        dirty={dirty}
        editorReady={editorReady}
        hasMaterializedMemo={hasMaterializedMemo}
        imageOperation={imageOperation}
        importingSharedImages={importingSharedImages}
        materializedSaveError={materializedSaveError}
        onBack={() => void requestCloseRef.current()}
        onOpenTemplates={() => setTemplatePickerOpen(true)}
        onSubmit={() => void submitCreateMemo()}
        savingMaterialized={savingMaterialized}
        sharedImageImportFailed={sharedImageImportFailed}
        submitStarted={submitStarted}
        translate={translate}
      />
      <CreateMemoBodyAndOverlays
        baseUrl={baseUrl}
        client={client}
        contentMarkdown={contentMarkdown}
        createError={createMutation.error}
        dataScope={dataScope}
        deleteResource={deleteResource}
        downloadResource={downloadResource}
        editorElement={editorElement}
        editorReady={editorReady}
        editorStartupTimedOut={editorStartup.timedOut}
        hasServerMemo={hasServerMemo}
        markDirty={markDirty}
        materializedSaveError={materializedSaveError}
        notebookPickerOpen={notebookPickerOpen}
        notebooks={notebooks}
        onChangeTags={setTagsText}
        onChangeTitle={setTitle}
        onCloseTemplatePicker={() => {
          setTemplatePickerOpen(false);
          scheduleBodyKeyboard(80);
        }}
        onRetryEditorStartup={retryEditorStartup}
        onSelectNotebook={(nextNotebookId) => {
          if (!nextNotebookId || nextNotebookId === "all") {
            setNotebookPickerOpen(false);
            return;
          }
          setNotebookId(nextNotebookId);
          setNotebookPickerOpen(false);
          markDirty();
        }}
        onSelectTemplate={requestApplyTemplateSeed}
        openResourceWithApp={openResourceWithApp}
        renameResource={renameResource}
        resourceTarget={resourceTarget}
        saveResourceAs={saveResourceAs}
        selectedNotebookName={selectedNotebookName}
        setNotebookPickerOpen={setNotebookPickerOpen}
        setResourceTarget={setResourceTarget}
        setTagPickerOpen={setTagPickerOpen}
        setVideoTarget={setVideoTarget}
        tagPickerOpen={tagPickerOpen}
        tagsText={tagsText}
        targetNotebookId={targetNotebookId}
        templatePickerOpen={templatePickerOpen}
        title={title}
        token={session?.token}
        uploadSourcePicker={
          <>
            {uploadSourcePicker}
            {audioRecorderModal}
          </>
        }
        videoTarget={videoTarget}
      />
    </SafeAreaView>
  );
};
