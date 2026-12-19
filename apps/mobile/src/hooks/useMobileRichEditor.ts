import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { UseMutationResult } from "@tanstack/react-query";
import { File as ExpoFile } from "expo-file-system";
import { AppState, BackHandler, Platform, type AppStateStatus } from "react-native";
import {
  DEFAULT_MEMO_TITLE,
  docToMarkdown,
  markdownToDoc,
  resolveMemoContentDoc,
  type MemoDetail,
  type Notebook,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import { Alert } from "../components/LocalizedText";
import type { LocalTiptapEditorRef } from "../components/local-tiptap/types";
import {
  applyMobileEditorUpload,
  cancelMobileEditorUpload,
  ensureUploadedResourcesInEditorContent,
  flushMobileEditor,
  type UploadedEditorResource,
} from "../lib/mobile-editor-controller";
import { clearMobileMemoDraft, writeMobileMemoDraft, type MobileMemoDraft } from "../lib/mobile-drafts";
import { prepareUploadAsset } from "../lib/mobile-image-upload";
import { localizeMissingNotebookName, useMobileLocale, getMobileCatalog, formatMobileCopy, type MobileLocale } from "../lib/mobile-locale";
import { useSession } from "../lib/session";
import { recordEditorStartup } from "../lib/startup-performance";
import { safeDomCall } from "../lib/safe-dom-call";
import { showEdgeEverKeyboard } from "../../modules/edgeever-keyboard";
import { parseTags } from "../screens/workspace-utils";
import type { MobileMemoUpdatePayload } from "../screens/workspace-memo-cache";
import { resolveEditorCloseAction } from "./mobile-editor-close";
import {
  getMobileEditorSaveChrome,
  MOBILE_EDITOR_AUTOSAVE_DELAY_MS,
  shouldScheduleMobileEditorAutosave,
} from "./mobile-editor-save-chrome";
import { useMobileEditorResourceActions } from "./useMobileEditorResourceActions";
import { useMobileEditorUploadAsset } from "./useMobileEditorUploadAsset";
import { useMobileSelectionAi } from "./useMobileSelectionAi";
import {
  createOnceProtectedResourceFailureNotifier,
  type ProtectedResourceLoadFailure,
} from "../lib/mobile-protected-resources";
import type { MobileResourceTarget } from "../lib/mobile-attachments";
import { uploadMobileResource } from "../lib/mobile-resource-upload";

export type MobileMemoUpdateMutation = UseMutationResult<
  MemoDetail,
  Error,
  { localOnly?: boolean; memo: MemoDetail; payload: MobileMemoUpdatePayload }
>;

export const resolveEditableMemoTitle = (title?: string | null) => {
  const trimmedTitle = title?.trim() ?? "";
  return trimmedTitle === DEFAULT_MEMO_TITLE ? "" : trimmedTitle;
};

const createMobileImageUploadId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const createLocalImagePreviewDataUrl = async (asset: { mimeType?: string | null; uri: string }) => {
  const file = new ExpoFile(asset.uri);
  const mimeType = asset.mimeType || file.type || "application/octet-stream";
  return `data:${mimeType};base64,${await file.base64()}`;
};

const alertProtectedImageLoadFailure = (
  locale: MobileLocale,
  failure: ProtectedResourceLoadFailure
) => {
  const statusLabel = failure.status != null
    ? String(failure.status)
    : getMobileCatalog(locale).mobile.common.networkError;
  Alert.alert(
    getMobileCatalog(locale).mobile.common.imageLoadFailed,
    formatMobileCopy(getMobileCatalog(locale).mobile.common.noteImageLoadFailed, { status: statusLabel })
  );
};

const restoreDraft = (memo: MemoDetail | null, initialDraft: MobileMemoDraft | null) =>
  initialDraft?.expectedRevision === memo?.revision ? initialDraft : null;

export const useMobileRichEditor = ({
  active,
  alreadyReady = false,
  baseUrl,
  editorRef,
  handleHardwareBack = true,
  imageCompressionEnabled,
  initialDraft,
  initialFocus = "body",
  memo,
  notebooks,
  onClose,
  updateMutation,
}: {
  active: boolean;
  alreadyReady?: boolean;
  baseUrl: string;
  editorRef: RefObject<LocalTiptapEditorRef | null>;
  handleHardwareBack?: boolean;
  imageCompressionEnabled: boolean;
  initialDraft: MobileMemoDraft | null;
  initialFocus?: "body" | "title";
  memo: MemoDetail | null;
  notebooks: Notebook[];
  onClose: () => void;
  updateMutation: MobileMemoUpdateMutation;
}) => {
  const { client, session } = useSession();
  const { resolvedLocale } = useMobileLocale();
  const restoredDraft = restoreDraft(memo, initialDraft);
  const initialContentJson = restoredDraft
    ? markdownToDoc(restoredDraft.contentMarkdown)
    : resolveMemoContentDoc(memo?.contentJson, memo?.contentMarkdown);
  const resourceDataUrlCacheRef = useRef(new Map<string, Promise<string | null>>());
  const imageLoadFailureNotifier = useMemo(
    () =>
      createOnceProtectedResourceFailureNotifier((failure) => {
        alertProtectedImageLoadFailure(resolvedLocale, failure);
      }),
    [memo?.id, resolvedLocale]
  );
  const initialFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionKeyRef = useRef<string | null>(null);
  const contentJsonRef = useRef<TiptapDoc>(initialContentJson);
  const contentMarkdownRef = useRef(restoredDraft?.contentMarkdown ?? memo?.contentMarkdown ?? "");
  const contentSnapshotRef = useRef(JSON.stringify(contentJsonRef.current));
  const dirtyRef = useRef(Boolean(restoredDraft));
  const flushResolverRef = useRef<(() => void) | null>(null);
  const savingRef = useRef(false);
  const uploadingRef = useRef(false);
  const closingRef = useRef(false);
  const closeInFlightRef = useRef(false);
  const requestCloseRef = useRef<() => Promise<void>>(async () => undefined);
  const memoBaseRef = useRef(memo);
  const [title, setTitle] = useState(resolveEditableMemoTitle(restoredDraft?.title ?? memo?.title));
  const [tagsText, setTagsText] = useState(restoredDraft?.tagsText ?? memo?.tags.join(", ") ?? "");
  const [notebookId, setNotebookId] = useState(restoredDraft?.notebookId ?? memo?.notebookId ?? "");
  const [notebookPickerOpen, setNotebookPickerOpen] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [draftRestored, setDraftRestored] = useState(Boolean(restoredDraft));
  const [ready, setReady] = useState(alreadyReady);
  const [dirty, setDirty] = useState(Boolean(restoredDraft));
  const [autosaveGeneration, setAutosaveGeneration] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resourceTarget, setResourceTarget] = useState<MobileResourceTarget | null>(null);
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
  const scheduleAutosave = () => {
    setAutosaveGeneration((current) => current + 1);
  };
  const titleRef = useRef(title);
  const tagsTextRef = useRef(tagsText);
  const notebookIdRef = useRef(notebookId);
  titleRef.current = title;
  tagsTextRef.current = tagsText;
  notebookIdRef.current = notebookId;
  memoBaseRef.current = memoBaseRef.current ?? memo;

  useEffect(() => () => {
    if (initialFocusTimerRef.current !== null) {
      clearTimeout(initialFocusTimerRef.current);
      initialFocusTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!active || !memo) {
      sessionKeyRef.current = null;
      return;
    }
    const sessionKey = `${memo.id}:${initialFocus}`;
    if (sessionKeyRef.current === sessionKey) {
      if (alreadyReady) {
        setReady(true);
      }
      return;
    }
    sessionKeyRef.current = sessionKey;
    memoBaseRef.current = memo;
    const nextDraft = restoreDraft(memo, initialDraft);
    const nextContentJson = nextDraft
      ? markdownToDoc(nextDraft.contentMarkdown)
      : resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown);
    contentJsonRef.current = nextContentJson;
    contentMarkdownRef.current = nextDraft?.contentMarkdown ?? memo.contentMarkdown ?? "";
    contentSnapshotRef.current = JSON.stringify(nextContentJson);
    dirtyRef.current = Boolean(nextDraft);
    setTitle(resolveEditableMemoTitle(nextDraft?.title ?? memo.title));
    setTagsText(nextDraft?.tagsText ?? memo.tags.join(", ") ?? "");
    setNotebookId(nextDraft?.notebookId ?? memo.notebookId ?? "");
    setNotebookPickerOpen(false);
    setTagPickerOpen(false);
    setDraftRestored(Boolean(nextDraft));
    setDirty(Boolean(nextDraft));
    setSaving(false);
    setUploading(false);
    closingRef.current = false;
    closeInFlightRef.current = false;
    setError(null);
    setResourceTarget(null);
    if (alreadyReady) {
      setReady(true);
      recordEditorStartup(0);
      if (nextDraft) {
        safeDomCall(() => editorRef.current?.setContent(JSON.stringify(nextContentJson)));
      }
      if (Platform.OS === "android" && initialFocus === "body") {
        if (initialFocusTimerRef.current !== null) {
          clearTimeout(initialFocusTimerRef.current);
        }
        initialFocusTimerRef.current = setTimeout(() => {
          initialFocusTimerRef.current = null;
          showEdgeEverKeyboard();
        }, 180);
      }
    } else {
      setReady(false);
    }
  }, [active, alreadyReady, editorRef, initialDraft, initialFocus, memo]);

  const persistDraft = async (contentJson: TiptapDoc) => {
    const currentMemo = memoBaseRef.current;
    if (!active || !currentMemo) {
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
    dirtyRef.current = true;
    setDirty(true);
    scheduleAutosave();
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
        // Edits landed while this save was in flight. Bump the generation so
        // the next autosave waits out another quiet period instead of firing
        // on the stale timer that already elapsed.
        dirtyRef.current = true;
        setDirty(true);
        scheduleAutosave();
      }
      setDraftRestored(false);
      return savedMemo;
    } catch (saveError) {
      if (!isBackgroundLocalOnly) {
        closingRef.current = false;
        setError(saveError instanceof Error ? saveError.message : "保存失败");
      }
      return null;
    } finally {
      if (!isBackgroundLocalOnly) {
        savingRef.current = false;
        setSaving(false);
        // A back/done tap during autosave is remembered and finished here.
        if (closingRef.current && !closeInFlightRef.current) {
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

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const requestClose = async () => {
    const action = resolveEditorCloseAction({
      closeInFlight: closeInFlightRef.current,
      saving: savingRef.current,
      uploading: uploadingRef.current,
    });
    if (action === "block") {
      return;
    }
    closingRef.current = true;
    if (action === "defer") {
      return;
    }
    closeInFlightRef.current = true;
    if (initialFocusTimerRef.current !== null) {
      clearTimeout(initialFocusTimerRef.current);
      initialFocusTimerRef.current = null;
    }
    try {
      await flushEditor();
      if (!closingRef.current) {
        return;
      }
      const savedMemo = await save();
      if (savedMemo && closingRef.current) {
        onCloseRef.current();
        return;
      }
      // Keep the close queued when another save is still in flight.
      if (!savedMemo && !savingRef.current) {
        closingRef.current = false;
      }
    } finally {
      closeInFlightRef.current = false;
    }
  };
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (!active || !handleHardwareBack) {
      return;
    }
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      void requestCloseRef.current();
      return true;
    });
    return () => subscription.remove();
  }, [active, handleHardwareBack]);

  const pickAndUploadImage = async () => {
    const currentMemo = memoBaseRef.current;
    if (!client || !currentMemo || uploadingRef.current) {
      return;
    }
    if (currentMemo.id.startsWith("local:")) {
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
        const { resource } = await uploadMobileResource(client, currentMemo.id, uploadAsset);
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
        dirtyRef.current = true;
        setDirty(true);
        scheduleAutosave();
      }
      uploadingRef.current = false;
      setUploading(false);
      if (uploadedEntries.length > 0) {
        await save();
      }
    }
  };

  const canMutateEditorResource = useCallback(
    () => Boolean(memoBaseRef.current && !memoBaseRef.current.id.startsWith("local:")),
    []
  );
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

  useEffect(() => {
    const currentMemo = memoBaseRef.current;
    if (!active || !currentMemo || !dirty) {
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
  }, [active, dirty, memo, notebookId, tagsText, title]);

  useEffect(() => {
    if (!memoBaseRef.current || !shouldScheduleMobileEditorAutosave({
      active,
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
  }, [active, autosaveGeneration, dirty, memo, notebookId, ready, tagsText, title]);

  const saveForBackgroundRef = useRef<() => void>(() => undefined);
  saveForBackgroundRef.current = () => {
    const currentMemo = memoBaseRef.current;
    if (!currentMemo || uploadingRef.current || closingRef.current) {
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
    // Stage 1: persist already-known native/WebView state to SQLite + outbox immediately.
    persistLocalNow();
    // Stage 2: short-timeout WebView flush catches keystrokes still inside the 500ms debounce window.
    void flushMobileEditor(editorRef, flushResolverRef, 300).then(() => {
      if (uploadingRef.current || closingRef.current) {
        return;
      }
      persistLocalNow();
    });
  };

  useEffect(() => {
    if (!active) {
      return;
    }
    const subscription = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      if (nextState === "active") {
        return;
      }
      saveForBackgroundRef.current();
    });
    return () => subscription.remove();
  }, [active]);

  const markDirty = () => {
    dirtyRef.current = true;
    setDirty(true);
    scheduleAutosave();
  };

  return {
    aiPromptsJson,
    cancelSelectionAi,
    contentMarkdown: contentMarkdownRef.current,
    deleteResource,
    dirty,
    downloadResource,
    draftRestored,
    error,
    loadEditorResource,
    markDirty,
    notebookId,
    notebookLabel,
    notebookPickerOpen,
    openResourceWithApp,
    persistDraft,
    pickAndUploadImage,
    ready,
    renameResource,
    requestClose,
    requestSelectionAi,
    resourceTarget,
    saveEmphasized: saveChrome.emphasized,
    saveLabel: saveChrome.label,
    saveResourceAs,
    saving,
    selectResource,
    setNotebookId,
    setNotebookPickerOpen,
    setResourceTarget,
    setTagPickerOpen,
    setTagsText,
    setTitle,
    tagPickerOpen,
    tagsText,
    title,
    uploadSourcePicker,
    uploading,
  };
};

export type UseMobileRichEditorResult = ReturnType<typeof useMobileRichEditor>;
