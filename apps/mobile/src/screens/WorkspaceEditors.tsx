import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { File as ExpoFile } from "expo-file-system";
import { ActivityIndicator, ChevronDown, ChevronLeft, RotateCcw } from "../components/icons";
import { AppState, BackHandler, KeyboardAvoidingView, Platform, View, type AppStateStatus } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Alert, Pressable, Text, TextInput } from "../components/LocalizedText";
import {
  createExcerpt,
  DEFAULT_MEMO_TITLE,
  docToMarkdown,
  docToText,
  markdownToDoc,
  resolveMemoContentDoc,
  type MemoDetail,
  type Notebook,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import {
  clearMobileMemoDraft,
  clearMobileNewMemoDraft,
  writeMobileMemoDraft,
  type MobileMemoDraft,
} from "../lib/mobile-drafts";
import { localizeMissingNotebookName, useMobileLocale, getMobileCatalog, formatMobileCopy, type MobileLocale } from "../lib/mobile-locale";
import { useSession } from "../lib/session";
import { cancelMobileMemoQueueItems, queueMobileMemoCreate, queueMobileMemoUpdate } from "../lib/sync-queue";
import { createMobileDataScope, replaceLocalMemoId, resolveLocalMemo, upsertLocalMemo } from "../lib/local-mirror";
import { recordEditorStartup } from "../lib/startup-performance";
import { prepareUploadAsset, type MobileImageUploadAsset } from "../lib/mobile-image-upload";
import { uploadMobileResource } from "../lib/mobile-resource-upload";
import LocalTiptapEditor, { type LocalTiptapEditorRef } from "../components/LocalTiptapEditor";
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
  getMobileCreateEditorStatusLabel,
  getMobileEditorSaveChrome,
  MOBILE_EDITOR_AUTOSAVE_DELAY_MS,
  shouldScheduleMobileEditorAutosave,
} from "../hooks/mobile-editor-save-chrome";
import { hasPersistableMobileNewMemoContent, shouldDiscardBlankMobileNewMemo } from "../hooks/mobile-editor-close";
import { showEdgeEverKeyboard } from "../../modules/edgeever-keyboard";
import { MobileResourceActions } from "../components/MobileResourceActions";
import { MobileTemplatePickerModal } from "../components/MobileTemplatePicker";
import { MobileVideoPlayerModal } from "../components/MobileVideoPlayerModal";
import { useMobileTheme } from "../lib/mobile-theme";
import { createMemoSeedHasContent, type MobileCreateMemoSeed } from "../lib/mobile-templates";
import { createMobileDraftWriteBarrier } from "../lib/mobile-draft-write-barrier";
import {
  type MobileSharedImage,
  type MobileWebClipDraft,
} from "../lib/mobile-web-clip";
import {
  collectClipRehostImageUrls,
  rehostWeChatClipImages,
  replaceClipImageUrlsInDoc,
  replaceClipImageUrlsInMarkdown,
} from "../lib/mobile-wechat-clip-images";
import { useMobileEditorResourceActions } from "../hooks/useMobileEditorResourceActions";
import { useMobileEditorUploadAsset } from "../hooks/useMobileEditorUploadAsset";
import { useMobileSelectionAi } from "../hooks/useMobileSelectionAi";
import { parseTags } from "./workspace-utils";
import { createOptimisticMemo, type MobileMemoUpdatePayload } from "./workspace-memo-cache";
import { styles } from "./workspace-styles";
import { NotebookPickerModal, SmartTagButton, TagPickerModal } from "./WorkspacePickers";
import {
  type MobileResourceTarget,
} from "../lib/mobile-attachments";
import {
  createOnceProtectedResourceFailureNotifier,
  type ProtectedResourceLoadFailure,
} from "../lib/mobile-protected-resources";

type MobileMemoUpdateMutation = UseMutationResult<
  MemoDetail,
  Error,
  { localOnly?: boolean; memo: MemoDetail; payload: MobileMemoUpdatePayload }
>;

const buildLocalCreatedMemo = ({
  contentJson,
  contentMarkdown,
  notebookId,
  now,
  tags,
  title,
}: {
  contentJson: TiptapDoc;
  contentMarkdown: string;
  notebookId: string;
  now: string;
  tags: string[];
  title: string;
}): MemoDetail => {
  const temporaryId = `local:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
  const markdown = contentMarkdown.trim();
  const contentText = docToText(contentJson);
  return {
    id: temporaryId,
    notebookId,
    title: title.trim() || DEFAULT_MEMO_TITLE,
    excerpt: createExcerpt(contentText),
    tags,
    isPinned: false,
    isArchived: false,
    isDeleted: false,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    contentJson,
    contentMarkdown: markdown,
    contentText,
    contentHash: `local:${temporaryId}`,
    sourceMemoIds: [],
    mergeSourceCount: 0,
    mergedIntoMemoId: null,
  };
};

const MOBILE_EDITOR_STARTUP_TIMEOUT_MS = 10_000;

const useMobileEditorStartupGuard = ({ active, ready }: { active: boolean; ready: boolean }) => {
  const [attempt, setAttempt] = useState(0);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!active || ready) {
      setTimedOut(false);
      return;
    }
    const timeout = setTimeout(() => setTimedOut(true), MOBILE_EDITOR_STARTUP_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [active, attempt, ready]);

  const restart = useCallback(() => {
    setTimedOut(false);
    setAttempt((current) => current + 1);
  }, []);

  return { attempt, restart, timedOut };
};

const MobileEditorStartupOverlay = ({
  onRetry,
  timedOut,
}: {
  onRetry: () => void;
  timedOut: boolean;
}) => {
  const { translate } = useMobileLocale();
  return (
    <View accessibilityLiveRegion="polite" style={styles.richEditorLoading}>
      {!timedOut ? <ActivityIndicator color="#16a06e" size="large" /> : null}
      <Text style={styles.richEditorLoadingTitle}>
        {translate(timedOut ? "编辑器启动时间过长" : "正在启动编辑器")}
      </Text>
      <Text style={styles.mutedText}>
        {translate(timedOut
          ? "本地编辑器未能及时启动，可以重试或返回，当前草稿不会丢失。"
          : "正在准备本地编辑器，笔记内容是安全的。")}
      </Text>
      {timedOut ? (
        <Pressable
          accessibilityLabel={translate("重试")}
          accessibilityRole="button"
          onPress={onRetry}
          style={styles.actionButton}
        >
          <RotateCcw color="#0f172a" size={16} />
          <Text style={styles.actionButtonText}>{translate("重试")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const resolveEditableMemoTitle = (title?: string | null) => {
  const trimmedTitle = title?.trim() ?? "";
  return trimmedTitle === DEFAULT_MEMO_TITLE ? "" : trimmedTitle;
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
}: {
  baseUrl: string;
  client?: ReturnType<typeof useSession>["client"];
  dataScope: string;
  defaultNotebookId: string;
  finishForIncomingShare?: boolean;
  imageCompressionEnabled: boolean;
  initialDraft?: MobileCreateMemoSeed | MobileWebClipDraft | null;
  initialSharedImages?: MobileSharedImage[];
  notebooks: Notebook[];
  onCreated: (memo: MemoDetail) => void;
  onDismiss: () => void;
  onQueued: () => void | Promise<void>;
  syncQueueScope: string;
  updateMutation?: MobileMemoUpdateMutation;
}) => {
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
    [resolvedLocale]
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
  const targetNotebookId = notebookId || fallbackNotebookId;
  const selectedNotebookName = notebooks.find((notebook) => notebook.id === targetNotebookId)?.name ?? "选择笔记本";
  const titleRef = useRef(title);
  const tagsTextRef = useRef(tagsText);
  const targetNotebookIdRef = useRef(targetNotebookId);
  const onDismissRef = useRef(onDismiss);
  const importingSharedImagesRef = useRef(importingSharedImages);
  const userEditedSinceOpenRef = useRef(false);
  const notebooksRef = useRef(notebooks);
  notebooksRef.current = notebooks;
  titleRef.current = title;
  tagsTextRef.current = tagsText;
  targetNotebookIdRef.current = targetNotebookId;
  imageOperationRef.current = imageOperation;
  onDismissRef.current = onDismiss;
  importingSharedImagesRef.current = importingSharedImages;

  const { aiPromptsJson, cancelSelectionAi, requestSelectionAi } = useMobileSelectionAi({
    client,
    editorRef,
    resolvedLocale,
    titleRef,
  });

  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyboardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushBodyToEditor = useCallback((doc: TiptapDoc) => {
    safeDomCall(() => editorRef.current?.setContent(JSON.stringify(doc)));
  }, []);

  const clearFocusTimers = useCallback(() => {
    if (focusTimerRef.current !== null) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (keyboardTimerRef.current !== null) {
      clearTimeout(keyboardTimerRef.current);
      keyboardTimerRef.current = null;
    }
  }, []);

  const scheduleBodyKeyboard = useCallback((delayMs = 160, focusEditor = true) => {
    clearFocusTimers();
    // Full-tree create only mounts the editor DomWebView, so native IME show is safe again.
    focusTimerRef.current = setTimeout(() => {
      focusTimerRef.current = null;
      if (focusEditor) {
        safeDomCall(() => editorRef.current?.focusEnd());
      }
      if (Platform.OS === "android") {
        keyboardTimerRef.current = setTimeout(() => {
          keyboardTimerRef.current = null;
          showEdgeEverKeyboard();
        }, focusEditor ? 120 : 0);
      }
    }, delayMs);
  }, [clearFocusTimers]);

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
    initialDraft && "sourceUrl" in initialDraft && typeof initialDraft.sourceUrl === "string" && initialDraft.sourceUrl.length > 0
  );

  const persistCurrentDraft = useCallback(() => {
    const materializedMemo = materializedMemoRef.current;
    const currentTitle = titleRef.current;
    const currentContentMarkdown = contentMarkdownRef.current;
    const currentNotebookId = targetNotebookIdRef.current;
    const currentTagsText = tagsTextRef.current;
    const updatedAt = new Date().toISOString();

    return draftWriteBarrier.enqueue(() => materializedMemo
      ? writeMobileMemoDraft({
        memoId: materializedMemo.id,
        expectedRevision: materializedMemo.revision,
        title: currentTitle,
        contentMarkdown: currentContentMarkdown,
        notebookId: currentNotebookId,
        tagsText: currentTagsText,
        updatedAt,
      })
      : Promise.resolve());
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

  const saveMaterializedMemo = useCallback(async (options?: {
    allowCreateLocal?: boolean;
    force?: boolean;
    localOnly?: boolean;
  }): Promise<MemoDetail | null> => {
    if (options?.localOnly && materializedMemoRef.current && materializedSavePromiseRef.current) {
      // Do not wait on a slow foreground HTTP save before checkpointing the
      // latest edits to SQLite + outbox when the app is backgrounding.
      const nextNotebookId = targetNotebookIdRef.current;
      if (!nextNotebookId) {
        return null;
      }
      const existing = await resolveLocalMemo(dataScope, materializedMemoRef.current.id) ?? materializedMemoRef.current;
      const payload: MobileMemoUpdatePayload = {
        title: titleRef.current.trim() || DEFAULT_MEMO_TITLE,
        contentJson: contentJsonRef.current,
        contentMarkdown: contentMarkdownRef.current.trim(),
        notebookId: nextNotebookId,
        tags: parseTags(tagsTextRef.current),
      };
      const optimisticMemo = createOptimisticMemo(existing, payload);
      await upsertLocalMemo(dataScope, optimisticMemo);
      await queueMobileMemoUpdate(syncQueueScope, {
        memoId: existing.id,
        expectedRevision: existing.revision,
        expectedContentHash: existing.contentHash,
        title: optimisticMemo.title ?? DEFAULT_MEMO_TITLE,
        contentMarkdown: optimisticMemo.contentMarkdown,
        notebookId: optimisticMemo.notebookId,
        tags: optimisticMemo.tags,
      });
      materializedMemoRef.current = optimisticMemo;
      void onQueued();
      return optimisticMemo;
    }

    while (materializedSavePromiseRef.current) {
      const previous = await materializedSavePromiseRef.current.catch(() => null);
      if (
        !dirtyRef.current
        && !options?.force
        && !(options?.allowCreateLocal && !materializedMemoRef.current)
      ) {
        return materializedMemoRef.current ?? previous;
      }
    }

    if (!targetNotebookIdRef.current) {
      return null;
    }

    const canCreateLocal = Boolean(options?.allowCreateLocal || options?.force);
    if (!materializedMemoRef.current) {
      if (!canCreateLocal) {
        return null;
      }
      if (!options?.force && !hasPersistableMobileNewMemoContent({
        title: titleRef.current,
        defaultTitle: DEFAULT_MEMO_TITLE,
        contentMarkdown: contentMarkdownRef.current,
        contentJson: contentJsonRef.current,
        tags: parseTags(tagsTextRef.current),
      })) {
        return null;
      }
    }

    const versionAtStart = draftVersionRef.current;
    savingMaterializedRef.current = true;
    setSavingMaterialized(true);
    setMaterializedSaveError(null);

    const runPromise = (async () => {
      try {
        const nextTitle = titleRef.current.trim() || DEFAULT_MEMO_TITLE;
        const nextMarkdown = contentMarkdownRef.current.trim();
        const nextTags = parseTags(tagsTextRef.current);
        const nextNotebookId = targetNotebookIdRef.current;
        if (!nextNotebookId) {
          return null;
        }

        const existingRef = materializedMemoRef.current;
        const currentMemo = existingRef
          ? (await resolveLocalMemo(dataScope, existingRef.id) ?? existingRef)
          : null;

        if (!currentMemo) {
          if (!options?.force && !hasPersistableMobileNewMemoContent({
            title: titleRef.current,
            defaultTitle: DEFAULT_MEMO_TITLE,
            contentMarkdown: contentMarkdownRef.current,
            contentJson: contentJsonRef.current,
            tags: nextTags,
          })) {
            return null;
          }
          const now = new Date().toISOString();
          const memo = buildLocalCreatedMemo({
            contentJson: contentJsonRef.current,
            contentMarkdown: nextMarkdown,
            notebookId: nextNotebookId,
            now,
            tags: nextTags,
            title: titleRef.current,
          });
          await upsertLocalMemo(dataScope, memo);
          await queueMobileMemoCreate(syncQueueScope, {
            memoId: memo.id,
            notebookId: memo.notebookId,
            title: memo.title ?? DEFAULT_MEMO_TITLE,
            contentMarkdown: memo.contentMarkdown,
            tags: memo.tags,
            createdAt: now,
          });
          materializedMemoRef.current = memo;
          setHasMaterializedMemo(true);
          setHasServerMemo(false);
          if (!isWebClipDraft) {
            void clearMobileNewMemoDraft(dataScope).catch(() => undefined);
          }
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
            queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
          ]);
          void onQueued();
          if (draftVersionRef.current === versionAtStart) {
            dirtyRef.current = false;
            setDirty(false);
          } else {
            dirtyRef.current = true;
            setDirty(true);
            setAutosaveGeneration((current) => current + 1);
          }
          return memo;
        }

        materializedMemoRef.current = currentMemo;
        setHasMaterializedMemo(true);
        setHasServerMemo(!currentMemo.id.startsWith("local:"));

        const matchesCurrent =
          (currentMemo.title?.trim() || DEFAULT_MEMO_TITLE) === nextTitle
          && currentMemo.contentMarkdown.trim() === nextMarkdown
          && currentMemo.notebookId === nextNotebookId
          && JSON.stringify(currentMemo.tags) === JSON.stringify(nextTags);
        if (matchesCurrent && !dirtyRef.current) {
          return currentMemo;
        }
        if (matchesCurrent && !options?.force) {
          dirtyRef.current = false;
          setDirty(false);
          setMaterializedSaveError(null);
          return currentMemo;
        }

        const payload: MobileMemoUpdatePayload = {
          title: nextTitle,
          contentJson: contentJsonRef.current,
          contentMarkdown: nextMarkdown,
          notebookId: nextNotebookId,
          tags: nextTags,
        };
        let savedMemo: MemoDetail;
        if (updateMutation) {
          savedMemo = await updateMutation.mutateAsync({
            localOnly: Boolean(options?.localOnly),
            memo: currentMemo,
            payload,
          });
        } else {
          const optimisticMemo = createOptimisticMemo(currentMemo, payload);
          await upsertLocalMemo(dataScope, optimisticMemo);
          await queueMobileMemoUpdate(syncQueueScope, {
            memoId: currentMemo.id,
            expectedRevision: currentMemo.revision,
            expectedContentHash: currentMemo.contentHash,
            title: optimisticMemo.title ?? DEFAULT_MEMO_TITLE,
            contentMarkdown: optimisticMemo.contentMarkdown,
            notebookId: optimisticMemo.notebookId,
            tags: optimisticMemo.tags,
          });
          void onQueued();
          savedMemo = optimisticMemo;
        }
        materializedMemoRef.current = savedMemo;
        setHasMaterializedMemo(true);
        setHasServerMemo(!savedMemo.id.startsWith("local:"));
        if (options?.force) {
          await clearMobileMemoDraft(savedMemo.id);
        } else {
          await draftWriteBarrier.enqueue(() => clearMobileMemoDraft(savedMemo.id));
        }
        if (draftVersionRef.current === versionAtStart) {
          dirtyRef.current = false;
          setDirty(false);
        } else {
          dirtyRef.current = true;
          setDirty(true);
          setAutosaveGeneration((current) => current + 1);
        }
        return savedMemo;
      } catch (saveError) {
        setMaterializedSaveError(saveError instanceof Error ? saveError.message : "保存失败");
        if (options?.force) {
          throw saveError;
        }
        return null;
      } finally {
        savingMaterializedRef.current = false;
        setSavingMaterialized(false);
        materializedSavePromiseRef.current = null;
      }
    })();

    materializedSavePromiseRef.current = runPromise;
    return runPromise;
  }, [dataScope, draftWriteBarrier, isWebClipDraft, onQueued, queryClient, syncQueueScope, updateMutation]);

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
      const now = new Date().toISOString();
      const memo = buildLocalCreatedMemo({
        contentJson: contentJsonRef.current,
        contentMarkdown: contentMarkdownRef.current,
        notebookId: targetNotebookId,
        now,
        tags: parseTags(tagsText),
        title,
      });
      await upsertLocalMemo(dataScope, memo);
      await queueMobileMemoCreate(syncQueueScope, {
        memoId: memo.id,
        notebookId: memo.notebookId,
        title: memo.title ?? DEFAULT_MEMO_TITLE,
        contentMarkdown: memo.contentMarkdown,
        tags: memo.tags,
        createdAt: now,
      });
      return memo;
    },
    onSuccess: async (memo) => {
      const materializedMemoId = materializedMemoRef.current?.id ?? null;
      // Wait for any already-running AsyncStorage write before removing the
      // draft. Nothing queued after submit began is allowed to recreate it.
      await draftWriteBarrier.blockAndDrain();
      if (!isWebClipDraft) {
        await clearMobileNewMemoDraft(dataScope);
      }
      if (materializedMemoId) {
        await clearMobileMemoDraft(materializedMemoId);
      }
      if (memo.id !== materializedMemoId) {
        await clearMobileMemoDraft(memo.id);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
        queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
      ]);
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
      void onQueued();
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

  const materializeMemoForImage = async () => {
    while (materializedSavePromiseRef.current) {
      await materializedSavePromiseRef.current.catch(() => null);
    }
    let existing = materializedMemoRef.current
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
      await onQueued();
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
  };

  const persistUploadedResources = async (
    entries: Array<{ fallbackFilename: string; resource: UploadedEditorResource }>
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

  useEffect(() => {
    if (!editorReady || clipImagesHandledRef.current || initialRehostUrls.length === 0) {
      return;
    }
    clipImagesHandledRef.current = true;
    if (!client) {
      setImportingSharedImages(false);
      return;
    }
    let mounted = true;
    void (async () => {
      try {
        const memo = await materializeMemoForImage();
        if (!mounted) return;
        setImageOperation("uploading");
        const result = await rehostWeChatClipImages({
          urls: initialRehostUrls,
          memoId: memo.id,
          imageCompressionEnabled,
          deps: {
            uploadResource: (id, asset) => uploadMobileResource(client, id, asset),
          },
        });
        if (!mounted) return;
        if (result.replacements.size > 0) {
          await flushEditor();
          if (!mounted) return;
          const replacedDoc = replaceClipImageUrlsInDoc(contentJsonRef.current, result.replacements);
          if (replacedDoc.changed) {
            contentJsonRef.current = replacedDoc.contentJson;
            const nextMarkdown = docToMarkdown(replacedDoc.contentJson);
            contentMarkdownRef.current = nextMarkdown;
            contentSnapshotRef.current = JSON.stringify(replacedDoc.contentJson);
            setContentMarkdown(nextMarkdown);
            pushBodyToEditor(replacedDoc.contentJson);
          } else {
            const nextMarkdown = replaceClipImageUrlsInMarkdown(contentMarkdownRef.current, result.replacements);
            if (nextMarkdown !== contentMarkdownRef.current) {
              const nextDoc = markdownToDoc(nextMarkdown);
              contentJsonRef.current = nextDoc;
              contentMarkdownRef.current = nextMarkdown;
              contentSnapshotRef.current = JSON.stringify(nextDoc);
              setContentMarkdown(nextMarkdown);
              pushBodyToEditor(nextDoc);
            }
          }
          dirtyRef.current = true;
          draftVersionRef.current += 1;
          setDirty(true);
          await saveMaterializedMemo();
        }
        if (result.failedUrls.length > 0 && mounted) {
          Alert.alert(
            result.replacements.size === 0 ? translate("图片转存失败") : translate("部分图片转存失败"),
            result.replacements.size === 0
              ? translate("微信图片未能转存为笔记附件，已保留原图片链接，不影响保存当前剪藏。")
              : formatMobileCopy(
                translate("有 {count} 张微信图片未能转存为笔记附件，已保留原图片链接，其余图片已保存。"),
                { count: result.failedUrls.length },
              ),
          );
        }
      } catch {
        if (mounted) {
          Alert.alert(
            translate("图片转存失败"),
            translate("微信图片未能转存为笔记附件，已保留原图片链接，不影响保存当前剪藏。"),
          );
        }
      } finally {
        if (mounted) {
          setImageOperation("idle");
          setImportingSharedImages(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [client, editorReady, imageCompressionEnabled, initialRehostUrls, translate]);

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

  const editorElement = useMemo(() => draftLoaded && baseUrl ? (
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
      onLoadResource={loadEditorResource}
      onPickImage={pickAndUploadImage}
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
  ) : null, [aiPromptsJson, baseUrl, cancelSelectionAi, draftLoaded, editorStartup.attempt, loadEditorResource, pushBodyToEditor, requestSelectionAi, resolvedLocale, resolvedTheme, scheduleBodyKeyboard, selectResource]);

  return (
    <SafeAreaView edges={["top", "left", "right", "bottom"]} style={styles.createMemoSafeArea}>
      <View style={styles.createMemoHeader}>
        <Pressable accessibilityLabel="返回" accessibilityRole="button" disabled={submitStarted || createMutation.isPending || imageOperation !== "idle"} onPress={() => void requestCloseRef.current()} style={styles.createMemoBackButton}>
          <ChevronLeft color={submitStarted || createMutation.isPending || imageOperation !== "idle" ? "#cbd5e1" : "#0f172a"} size={30} />
        </Pressable>
        <View style={styles.createMemoHeaderActions}>
          <Text style={[styles.createMemoStatus, (submitStarted || createMutation.isPending || savingMaterialized) && styles.createMemoStatusActive]}>
            {getMobileCreateEditorStatusLabel({
              createPending: createMutation.isPending,
              dirty,
              editorReady,
              imageOperation,
              importingSharedImages,
              materialized: hasMaterializedMemo,
              saveError: Boolean(materializedSaveError),
              saving: savingMaterialized,
              sharedImageImportFailed,
              submitStarted,
            })}
          </Text>
          <Pressable
            accessibilityLabel={translate("模板")}
            accessibilityRole="button"
            disabled={!canUseTemplate}
            onPress={() => setTemplatePickerOpen(true)}
            style={[styles.createMemoTemplateButton, !canUseTemplate && styles.createMemoDoneButtonDisabled]}
          >
            <Text style={[styles.createMemoTemplateButtonText, !canUseTemplate && styles.createMemoDoneTextDisabled]}>{translate("模板")}</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="完成新建笔记"
            disabled={!canSubmitCreateMemo}
            onPress={() => void submitCreateMemo()}
            style={[styles.createMemoDoneButton, !canSubmitCreateMemo && styles.createMemoDoneButtonDisabled]}
          >
            {submitStarted || createMutation.isPending ? <ActivityIndicator color="#64748b" size="small" /> : <Text style={[styles.createMemoDoneText, !canSubmitCreateMemo && styles.createMemoDoneTextDisabled]}>完成</Text>}
          </Pressable>
        </View>
      </View>

      <View style={styles.createMemoMain}>
        <TextInput
          autoCorrect
          accessibilityLabel="笔记标题"
          onChangeText={(value) => {
            setTitle(value);
            markDirty();
          }}
          placeholder={DEFAULT_MEMO_TITLE}
          placeholderTextColor="#94a3b8"
          style={styles.createMemoTitleInput}
          value={title}
        />

        <View style={styles.createMemoMetaRow}>
          <Pressable accessibilityLabel="所在笔记本" accessibilityRole="button" onPress={() => setNotebookPickerOpen(true)} style={styles.createMemoNotebookButton}>
            <Text numberOfLines={1} style={styles.createMemoNotebookText}>{selectedNotebookName}</Text>
            <ChevronDown color="#64748b" size={14} />
          </Pressable>
          <Pressable accessibilityLabel="选择笔记标签" accessibilityRole="button" onPress={() => setTagPickerOpen(true)} style={styles.createMemoTagsButton}>
            <Text numberOfLines={1} style={[styles.createMemoTagsInput, !tagsText && styles.createMemoTagsPlaceholder]}>
              {tagsText || "添加标签"}
            </Text>
            <ChevronDown color="#94a3b8" size={14} />
          </Pressable>
          <SmartTagButton
            client={client}
            contentMarkdown={contentMarkdown}
            onChange={(nextTags) => {
              setTagsText(nextTags.join(", "));
              markDirty();
            }}
            selectedTags={parseTags(tagsText)}
            title={title}
          />
        </View>

        <View style={styles.createMemoEditorFrame}>
          {editorElement}
          {!editorReady ? <MobileEditorStartupOverlay onRetry={retryEditorStartup} timedOut={editorStartup.timedOut} /> : null}
        </View>

        {createMutation.error || materializedSaveError ? (
          <Text style={styles.errorText}>{createMutation.error instanceof Error ? createMutation.error.message : materializedSaveError ?? "创建失败"}</Text>
        ) : null}
      </View>
      <NotebookPickerModal
        activeNotebookId={targetNotebookId}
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
          markDirty();
        }}
        visible={notebookPickerOpen}
      />
      <TagPickerModal
        dataScope={dataScope}
        onChange={(nextTags) => {
          setTagsText(nextTags.join(", "));
          markDirty();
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
        canMutate={hasServerMemo}
        onClose={() => setResourceTarget(null)}
        onDelete={async (target) => {
          await deleteResource(target);
          setVideoTarget((current) => current?.resourceId === target.resourceId ? null : current);
        }}
        onDownload={downloadResource}
        onOpenWith={openResourceWithApp}
        onPlay={(target) => setVideoTarget(target)}
        onRename={async (target, filename) => {
          await renameResource(target, filename);
          setVideoTarget((current) => current?.resourceId === target.resourceId ? { ...current, filename } : current);
        }}
        onSaveAs={saveResourceAs}
        target={resourceTarget}
      />
      <MobileTemplatePickerModal
        client={client}
        onClose={() => {
          setTemplatePickerOpen(false);
          scheduleBodyKeyboard(80);
        }}
        onSelect={requestApplyTemplateSeed}
        presentation="overlay"
        visible={templatePickerOpen}
      />
      {uploadSourcePicker}
    </SafeAreaView>
  );
};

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
    [memo?.id, resolvedLocale]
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
    () => memo && baseUrl ? (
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
    ) : null,
    [aiPromptsJson, baseUrl, cancelSelectionAi, editorStartup.attempt, initialFocus, loadEditorResource, memo?.id, requestSelectionAi, resolvedLocale, resolvedTheme, selectResource]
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
            setVideoTarget((current) => current?.resourceId === target.resourceId ? null : current);
          }}
          onDownload={downloadResource}
          onOpenWith={openResourceWithApp}
          onPlay={(target) => setVideoTarget(target)}
          onRename={async (target, filename) => {
            await renameResource(target, filename);
            setVideoTarget((current) => current?.resourceId === target.resourceId ? { ...current, filename } : current);
          }}
          onSaveAs={saveResourceAs}
          target={resourceTarget}
        />
        {uploadSourcePicker}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const createMobileImageUploadId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const createLocalImagePreviewDataUrl = async (asset: { mimeType?: string | null; uri: string }) => {
  const file = new ExpoFile(asset.uri);
  const mimeType = asset.mimeType || file.type || "application/octet-stream";
  return `data:${mimeType};base64,${await file.base64()}`;
};
