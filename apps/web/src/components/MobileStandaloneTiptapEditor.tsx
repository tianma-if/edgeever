import "katex/dist/katex.min.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { EditorContent, useEditor } from "@tiptap/react";
import { PdfAttachment } from "@/components/editor/PdfAttachment";
import { FileAttachment } from "@/components/editor/FileAttachment";
import Image from "@tiptap/extension-image";
import { mergeAttributes } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { ImageGallery, createExcerpt, createEdgeEverDocumentExtensions, docToMarkdown, docToText, emptyDoc, getImageReferrerPolicy, isPdfAttachment, wrapDetailsContentHtml, type MemoDetail, type MemoEditSession, type Notebook, type TagSummary, type TiptapDoc } from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { createNativeImageGalleryView, NATIVE_IMAGE_GALLERY_CSS } from "@edgeever/shared/native-image-gallery";
import { NEW_IMAGE_WIDTH_PERCENT } from "@edgeever/shared/image-display";
import { insertUploadedResources } from "@/lib/resource-insertion";
import { getResourceInsertionTarget } from "@/lib/resource-insertion-target";
import { clearMobileEditorUndoHistory, executeMobileBlockAction, getMobileEditorInputAttributes, getMobileEditorPlaceholder } from "@edgeever/shared/mobile-editor";
import { EdgeEverLink } from "@edgeever/shared/editor-link";
import { activateHeadingAnchorClick } from "@/lib/editor-heading-anchor";
import { createInlineFieldExtension } from "@/components/editor/InlineField";
import {
  MobileEditorFallback,
  MobileEditorHeader,
  MobileEditorNotebookButton,
  MobileEditorNotebookSheet,
  MobileEditorToolbar,
} from "@/components/MobileStandaloneEditorParts";
import { EDITOR_LOCAL_SAVE_DELAY_MS, getEditableMemoTitle, getNotebookMoveOptions } from "@/lib/app-helpers";
import { defaultLocale, normalizeLocale } from "@/i18n/locales";
import { compressImageForUpload } from "@/lib/image-compression";
import { localDb, type LocalDraft, type MemoUpdateSyncPayload } from "@/lib/local-db";
import {
  getStandaloneMobileEditorReturnPath,
  markStandaloneMobileEditorReturning,
  writeMobileEditorReturnPreview,
} from "@/lib/mobile-editor";
import {
  MOBILE_EDITOR_INITIAL_FOCUS_DELAY_MS,
  MOBILE_EDITOR_LEAVE_SAVE_TIMEOUT_MS,
  getMobileEditorDraftKey,
  getMobileEditorParams,
  getMobileEditorStatusClassName,
  normalizeMobileEditorDoc,
  parseMobileEditorTags,
  requestMobileEditorJson,
  uploadMobileEditorResource,
  type MobileEditorDraft,
  type MobileEditorMemoResponse,
  type MobileEditorSaveState,
} from "@/lib/mobile-editor-standalone";
import { getMemoUpdateQueueId, isMemoUpdateAlreadyApplied, queueMemoUpdate, shouldQueueMemoSaveError } from "@/lib/sync-queue";
import { createMarkdownImagePasteRule } from "@/lib/markdown-image-paste";
import { preserveEmptyListIndentOnBackspace, wrapIndentedParagraphInList } from "@/lib/editor-shortcuts";
import { ThemeBlock } from "./ThemeBlock";
import { EditorTagPicker } from "./EditorTagPicker";
import { listLocalTags } from "@/lib/local-mirror";

const ProtectedExternalImage = Image.extend({
  addPasteRules() {
    return [createMarkdownImagePasteRule(this.type)];
  },
  renderHTML({ HTMLAttributes }) {
    const referrerPolicy = getImageReferrerPolicy(HTMLAttributes.src);
    return [
      "img",
      mergeAttributes(
        this.options.HTMLAttributes,
        HTMLAttributes,
        referrerPolicy ? { referrerpolicy: referrerPolicy } : {},
      ),
    ];
  },
});

type ListNotebooksResponse = {
  notebooks: Notebook[];
};

type MobileStandaloneTiptapEditorProps = {
  memoId?: string | null;
  onLeave?: () => void;
};

export const MobileStandaloneTiptapEditor = ({
  memoId: memoIdProp,
  onLeave,
}: MobileStandaloneTiptapEditorProps = {}) => {
  const params = useMemo(() => getMobileEditorParams(), []);
  const { t, i18n } = useTranslation();
  const memoId = memoIdProp ?? params.get("memoId");
  const locale = normalizeLocale(i18n.resolvedLanguage ?? i18n.language) ?? defaultLocale;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const draftKey = getMobileEditorDraftKey(memoId);
  const [memo, setMemo] = useState<MemoDetail | null>(null);
  const memoRef = useRef<MemoDetail | null>(null);
  const editSessionRef = useRef<MemoEditSession | null>(null);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [notebookUpdatePending, setNotebookUpdatePending] = useState(false);
  const [notebookSheetOpen, setNotebookSheetOpen] = useState(false);
  const [title, setTitle] = useState("");
  const titleRef = useRef("");
  const [tagsText, setTagsText] = useState("");
  const tagsTextRef = useRef("");
  const contentJsonRef = useRef<TiptapDoc>(emptyDoc());
  const [saveState, setSaveState] = useState<MobileEditorSaveState>("loading");
  const saveStateRef = useRef<MobileEditorSaveState>("loading");
  const [error, setError] = useState<string | null>(null);
  const notebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const [, setToolbarVersion] = useState(0);
  const dirtyRef = useRef(false);
  const leavingRef = useRef(false);
  const savingRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const initialFocusTimerRef = useRef<number | null>(null);
  const currentSavePromiseRef = useRef<Promise<boolean> | null>(null);
  const lastSavedSnapshotRef = useRef("");
  const backgroundSavePendingRef = useRef(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const setSaveStateStable = useCallback((nextState: MobileEditorSaveState) => {
    if (saveStateRef.current === nextState) {
      return;
    }

    saveStateRef.current = nextState;
    setSaveState(nextState);
  }, []);

  const currentSnapshot = useCallback(
    () =>
      JSON.stringify({
        title: titleRef.current,
        tagsText: tagsTextRef.current,
        contentJson: contentJsonRef.current,
      }),
    []
  );

  const persistLocalDraft = useCallback(() => {
    if (!draftKey) {
      return;
    }

    const currentMemo = memoRef.current;
    const draft: MobileEditorDraft = {
      expectedRevision: currentMemo?.revision,
      title: titleRef.current,
      tagsText: tagsTextRef.current,
      contentJson: contentJsonRef.current,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(draftKey, JSON.stringify(draft));

    if (!currentMemo || currentMemo.isDeleted) {
      return;
    }

    void localDb.drafts.put({
      memoId: currentMemo.id,
      expectedRevision: currentMemo.revision,
      title: draft.title,
      tagsText: draft.tagsText,
      contentJson: draft.contentJson,
      updatedAt: draft.updatedAt,
    });
  }, [draftKey]);

  const readLocalDraft = useCallback((): MobileEditorDraft | null => {
    if (!draftKey) {
      return null;
    }

    try {
      const raw = localStorage.getItem(draftKey);
      return raw ? (JSON.parse(raw) as MobileEditorDraft) : null;
    } catch {
      return null;
    }
  }, [draftKey]);

  const readBestLocalDraft = useCallback(async (): Promise<MobileEditorDraft | null> => {
    const browserDraft = readLocalDraft();
    const persistedDraft = memoId ? await localDb.drafts.get(memoId).catch(() => null) : null;
    const drafts = [browserDraft, persistedDraft].filter(Boolean) as Array<MobileEditorDraft | LocalDraft>;

    if (drafts.length === 0) {
      return null;
    }

    const latest = drafts.reduce((current, candidate) =>
      Date.parse(candidate.updatedAt || "") > Date.parse(current.updatedAt || "") ? candidate : current
    );

    return {
      expectedRevision: latest.expectedRevision,
      title: latest.title,
      tagsText: latest.tagsText,
      contentJson: latest.contentJson,
      updatedAt: latest.updatedAt,
    };
  }, [memoId, readLocalDraft]);

  const inlineFieldExtension = useMemo(() => createInlineFieldExtension(i18n.getFixedT(locale)), [i18n, locale]);
  const editor = useEditor({
    extensions: [
      ...createEdgeEverDocumentExtensions({
        mathematics: createEdgeEverMathematics(),
        starterKit: { link: false },
        image: ProtectedExternalImage.configure({
          allowBase64: false,
          inline: false,
        }),
        gallery: ImageGallery.extend({
          addNodeView() { return createNativeImageGalleryView(() => localeRef.current); },
        }),
        pdf: PdfAttachment,
        file: FileAttachment,
        table: { table: { renderWrapper: true } },
      }),
      EdgeEverLink,
      inlineFieldExtension,
      ThemeBlock,
      Placeholder.configure({
        placeholder: getMobileEditorPlaceholder(locale),
      }),
    ],
    content: emptyDoc(),
    editorProps: {
      attributes: getMobileEditorInputAttributes("edgeever-mobile-tiptap-content"),
      transformPastedHTML: (html) => wrapDetailsContentHtml(html),
      handleKeyDown: (view, event) => {
        if (event.key !== "Backspace" || !preserveEmptyListIndentOnBackspace(view.state, view.dispatch)) {
          return false;
        }
        event.preventDefault();
        return true;
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      contentJsonRef.current = activeEditor.getJSON() as TiptapDoc;
      dirtyRef.current = true;
      persistLocalDraft();

      if (saveStateRef.current !== "dirty") {
        setSaveStateStable("dirty");
      }

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void saveNowRef.current();
      }, EDITOR_LOCAL_SAVE_DELAY_MS);
    },
  });

  const saveNowRef = useRef<({ keepalive }?: { keepalive?: boolean }) => Promise<boolean>>(async () => false);

  useEffect(() => {
    if (!editor) {
      return;
    }

    const refreshToolbar = () => setToolbarVersion((version) => version + 1);

    editor.on("selectionUpdate", refreshToolbar);
    editor.on("transaction", refreshToolbar);
    editor.on("focus", refreshToolbar);
    editor.on("blur", refreshToolbar);

    return () => {
      editor.off("selectionUpdate", refreshToolbar);
      editor.off("transaction", refreshToolbar);
      editor.off("focus", refreshToolbar);
      editor.off("blur", refreshToolbar);
    };
  }, [editor]);

  useEffect(() => {
    memoRef.current = memo;
  }, [memo]);

  useEffect(() => {
    titleRef.current = title;
  }, [title]);

  useEffect(() => {
    tagsTextRef.current = tagsText;
  }, [tagsText]);

  const clearPersistedDrafts = useCallback(async (memoId: string) => {
    if (draftKey) {
      localStorage.removeItem(draftKey);
    }

    await Promise.all([
      localDb.drafts.delete(memoId),
      localDb.syncQueue.delete(getMemoUpdateQueueId(memoId)),
    ]);
  }, [draftKey]);

  const buildSavePayload = useCallback((currentMemo: MemoDetail) => {
    const editSession = editSessionRef.current;
    if (!editSession || editSession.memoId !== currentMemo.id) {
      throw new Error(t("editor.saveState.error"));
    }

    return {
      expectedRevision: currentMemo.revision,
      expectedContentHash: currentMemo.contentHash,
      editSessionId: editSession.id,
      title: titleRef.current,
      contentJson: contentJsonRef.current,
      tags: parseMobileEditorTags(tagsTextRef.current),
    };
  }, []);

  const applySavedMemo = useCallback(async (savedMemo: MemoDetail, savedSnapshot: string) => {
    memoRef.current = savedMemo;
    if (editSessionRef.current) {
      editSessionRef.current = {
        ...editSessionRef.current,
        baseRevision: savedMemo.revision,
        baseContentHash: savedMemo.contentHash,
      };
    }
    setMemo(savedMemo);
    backgroundSavePendingRef.current = false;
    lastSavedSnapshotRef.current = savedSnapshot;

    if (currentSnapshot() === savedSnapshot) {
      dirtyRef.current = false;
      await clearPersistedDrafts(savedMemo.id);
      setSaveStateStable("saved");
      window.setTimeout(() => {
        if (!dirtyRef.current && !savingRef.current && !leavingRef.current) {
          setSaveStateStable("idle");
        }
      }, 1200);
      return;
    }

    dirtyRef.current = true;
    persistLocalDraft();
    setSaveStateStable("dirty");
  }, [clearPersistedDrafts, currentSnapshot, persistLocalDraft, setSaveStateStable]);

  const sendBackgroundSave = useCallback(() => {
    const currentMemo = memoRef.current;
    if (!currentMemo || currentMemo.isDeleted || !dirtyRef.current) {
      return false;
    }

    const path = `/api/v1/memos/${encodeURIComponent(currentMemo.id)}/save`;
    const payload = buildSavePayload(currentMemo);
    const body = JSON.stringify(payload);
    const snapshot = currentSnapshot();

    // A direct save supersedes an older retry for this memo. The local draft remains
    // durable until the server response is confirmed, so removing the retry cannot
    // lose the user's latest text even if the page is suspended immediately after.
    void localDb.syncQueue.delete(getMemoUpdateQueueId(currentMemo.id));

    if (typeof navigator.sendBeacon === "function") {
      const accepted = navigator.sendBeacon(path, new Blob([body], { type: "application/json" }));

      if (accepted) {
        backgroundSavePendingRef.current = true;
        return true;
      }
    }

    void requestMobileEditorJson<MobileEditorMemoResponse>(path, {
      method: "POST",
      keepalive: true,
      body,
    })
      .then((data) => applySavedMemo(data.memo, snapshot))
      .catch((saveError) => {
        persistLocalDraft();
        if (shouldQueueMemoSaveError(saveError)) {
          void queueMemoUpdate({ memoId: currentMemo.id, ...payload });
        }
        setSaveStateStable("local-draft");
      });

    return true;
  }, [applySavedMemo, buildSavePayload, currentSnapshot, persistLocalDraft, setSaveStateStable]);

  const reconcileBackgroundSave = useCallback(async () => {
    const currentMemo = memoRef.current;
    if (!currentMemo || !backgroundSavePendingRef.current) {
      return;
    }

    try {
      const data = await requestMobileEditorJson<MobileEditorMemoResponse>(`/api/v1/memos/${encodeURIComponent(currentMemo.id)}`);
      const remoteSnapshot = JSON.stringify({
        title: data.memo.title || "",
        tagsText: Array.isArray(data.memo.tags) ? data.memo.tags.join(", ") : "",
        contentJson: normalizeMobileEditorDoc(data.memo),
      });

      memoRef.current = data.memo;
      setMemo(data.memo);
      backgroundSavePendingRef.current = false;

      if (remoteSnapshot === currentSnapshot()) {
        lastSavedSnapshotRef.current = remoteSnapshot;
        dirtyRef.current = false;
        await clearPersistedDrafts(data.memo.id);
        setSaveStateStable("saved");
        return;
      }

      dirtyRef.current = true;
      persistLocalDraft();
      void saveNowRef.current();
    } catch {
      persistLocalDraft();
      setSaveStateStable("local-draft");
    }
  }, [clearPersistedDrafts, currentSnapshot, persistLocalDraft, setSaveStateStable]);

  const saveNow = useCallback(
    async ({ keepalive = false }: { keepalive?: boolean } = {}) => {
      const currentMemo = memoRef.current;
      if (!currentMemo) {
        return false;
      }

      if (savingRef.current) {
        return currentSavePromiseRef.current ?? false;
      }

      const snapshot = currentSnapshot();
      if (!dirtyRef.current && snapshot === lastSavedSnapshotRef.current) {
        return true;
      }

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      savingRef.current = true;
      setSaveStateStable("saving");
      setError(null);

      let payload: ReturnType<typeof buildSavePayload> | null = null;

      try {
        payload = buildSavePayload(currentMemo);
        await localDb.syncQueue.delete(getMemoUpdateQueueId(currentMemo.id)).catch(() => undefined);
        currentSavePromiseRef.current = (async () => {
          const data = await requestMobileEditorJson<MobileEditorMemoResponse>(`/api/v1/memos/${encodeURIComponent(currentMemo.id)}`, {
            method: "PATCH",
            keepalive,
            body: JSON.stringify(payload),
          });

          await applySavedMemo(data.memo, snapshot);
          return true;
        })();

        return await currentSavePromiseRef.current;
      } catch (saveError) {
        persistLocalDraft();
        if (payload && shouldQueueMemoSaveError(saveError)) {
          await queueMemoUpdate({ memoId: currentMemo.id, ...payload });
          setError(null);
          setSaveStateStable("local-draft");
          return true;
        }

        setError(saveError instanceof Error ? saveError.message : t("editor.saveState.error"));
        setSaveStateStable("error");
        return false;
      } finally {
        savingRef.current = false;
        currentSavePromiseRef.current = null;
      }
    },
    [applySavedMemo, buildSavePayload, currentSnapshot, persistLocalDraft, setSaveStateStable]
  );

  useEffect(() => {
    saveNowRef.current = saveNow;
  }, [saveNow]);

  const scheduleMetadataSave = useCallback(() => {
    dirtyRef.current = true;
    persistLocalDraft();
    setSaveStateStable("dirty");

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void saveNow();
    }, EDITOR_LOCAL_SAVE_DELAY_MS);
  }, [persistLocalDraft, saveNow, setSaveStateStable]);

  const persistReturnPreview = useCallback(() => {
    const currentMemo = memoRef.current;
    if (!currentMemo) {
      return;
    }

    writeMobileEditorReturnPreview({
      memoId: currentMemo.id,
      baseRevision: currentMemo.revision,
      title: titleRef.current || null,
      excerpt: createExcerpt(docToText(contentJsonRef.current)),
      tags: parseMobileEditorTags(tagsTextRef.current),
      updatedAt: dirtyRef.current ? new Date().toISOString() : currentMemo.updatedAt,
    });
  }, []);

  const navigateBack = useCallback(() => {
    persistReturnPreview();
    markStandaloneMobileEditorReturning(memoId);

    if (onLeave) {
      onLeave();
      return;
    }

    window.location.replace(memoId ? getStandaloneMobileEditorReturnPath(memoId) : "/");
  }, [memoId, onLeave, persistReturnPreview]);

  const leavePage = useCallback(async () => {
    if (leavingRef.current) {
      return;
    }

    leavingRef.current = true;
    persistLocalDraft();
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setSaveStateStable("leaving");

    try {
      await Promise.race([
        saveNow({ keepalive: true }),
        new Promise((resolve) => window.setTimeout(resolve, MOBILE_EDITOR_LEAVE_SAVE_TIMEOUT_MS)),
      ]);
    } finally {
      navigateBack();
    }
  }, [navigateBack, persistLocalDraft, saveNow, setSaveStateStable]);

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    titleRef.current = nextTitle;
    scheduleMetadataSave();
  };

  const handleTagsChange = (nextTagsText: string) => {
    setTagsText(nextTagsText);
    tagsTextRef.current = nextTagsText;
    scheduleMetadataSave();
  };

  const loadTags = useCallback(async () => {
    if (memoId) {
      const localMemo = await localDb.memos.filter((candidate) => candidate.id === memoId).first();
      if (localMemo) return listLocalTags(localMemo.scope);
    }
    return requestMobileEditorJson<{ tags: TagSummary[] }>("/api/v1/tags");
  }, [memoId]);

  const handleNotebookChange = async (nextNotebookId: string) => {
    const currentMemo = memoRef.current;
    if (!currentMemo || !nextNotebookId || nextNotebookId === currentMemo.notebookId || notebookUpdatePending) {
      return;
    }

    setNotebookUpdatePending(true);
    setSaveStateStable("saving");
    setError(null);

    try {
      if (dirtyRef.current) {
        const saved = await saveNow();
        if (!saved) {
          return;
        }
      }

      const sourceMemo = memoRef.current;
      if (!sourceMemo || nextNotebookId === sourceMemo.notebookId) {
        return;
      }

      const data = await requestMobileEditorJson<MobileEditorMemoResponse>(`/api/v1/memos/${encodeURIComponent(sourceMemo.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          expectedRevision: sourceMemo.revision,
          notebookId: nextNotebookId,
        }),
      });

      memoRef.current = data.memo;
      setMemo(data.memo);
      setSaveStateStable("saved");
      window.setTimeout(() => {
        if (!dirtyRef.current && !savingRef.current && !leavingRef.current) {
          setSaveStateStable("idle");
        }
      }, 1200);
    } catch (notebookError) {
      setError(notebookError instanceof Error ? notebookError.message : t("editor.saveState.error"));
      setSaveStateStable("error");
    } finally {
      setNotebookUpdatePending(false);
      setNotebookSheetOpen(false);
    }
  };

  const handleResourceUpload = async (file?: File | null) => {
    const currentMemo = memoRef.current;
    if (!currentMemo || !editor || !file) {
      return;
    }

    setError(null);
    try {
      const isImage = file.type.startsWith("image/");
      setSaveStateStable(isImage ? "compressing" : "uploading");
      const uploadFile = isImage ? (await compressImageForUpload(file)).file : file;
      setSaveStateStable("uploading");
      const { resource } = await uploadMobileEditorResource(currentMemo.id, uploadFile);
      if (resource.kind === "image") {
        const target = getResourceInsertionTarget(editor.state.selection);
        editor.chain().focus().command(insertUploadedResources(target, [{
          type: "image",
          attrs: {
            src: resource.url,
            alt: file.name,
            title: file.name,
            width: NEW_IMAGE_WIDTH_PERCENT,
          },
        }], true)).run();
      } else if (isPdfAttachment(file.type, resource.filename || file.name)) {
        editor
          .chain()
          .focus()
          .insertContent({
            type: "paragraph",
            content: [{
              type: "edgeeverPdfAttachment",
              attrs: {
                url: resource.url,
                label: `附件：${resource.filename || file.name}`,
                filename: resource.filename || file.name,
                mimeType: resource.mimeType || file.type || "application/pdf",
                byteSize: resource.byteSize,
                displayMode: "compact",
              },
            }],
          })
          .run();
      } else {
        const filename = resource.filename || file.name;
        editor
          .chain()
          .focus()
          .insertContent({
            type: "paragraph",
            content: [{
              type: "edgeeverFileAttachment",
              attrs: {
                url: resource.url,
                label: `附件：${filename}`,
                filename,
                mimeType: file.type,
                byteSize: resource.byteSize,
              },
            }],
          })
          .run();
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : t("editor.uploadState.fileFailed"));
      setSaveStateStable("error");
    }
  };

  const focusEditorAfterLoad = useCallback(() => {
    if (!editor) {
      return;
    }

    if (initialFocusTimerRef.current !== null) {
      window.clearTimeout(initialFocusTimerRef.current);
    }

    initialFocusTimerRef.current = window.setTimeout(() => {
      initialFocusTimerRef.current = null;

      if (leavingRef.current || editor.isDestroyed) {
        return;
      }

      const activeElement = document.activeElement;
      if (activeElement && activeElement !== document.body && activeElement !== document.documentElement) {
        return;
      }

      editor.commands.focus("end");
    }, MOBILE_EDITOR_INITIAL_FOCUS_DELAY_MS);
  }, [editor]);

  useEffect(() => {
    let cancelled = false;

    void requestMobileEditorJson<ListNotebooksResponse>("/api/v1/notebooks")
      .then((data) => {
        if (!cancelled) {
          setNotebooks(data.notebooks);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNotebooks([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!memoId || !editor) {
      if (!memoId) {
        setError(t("editor.saveState.error"));
        setSaveStateStable("error");
      }
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const [data, sessionData] = await Promise.all([
          requestMobileEditorJson<MobileEditorMemoResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}`),
          requestMobileEditorJson<{ editSession: MemoEditSession }>(`/api/v1/memos/${encodeURIComponent(memoId)}/edit-sessions`, {
            method: "POST",
            body: JSON.stringify({}),
          }),
        ]);
        if (cancelled) {
          return;
        }

        editSessionRef.current = sessionData.editSession;

        const nextTitle = getEditableMemoTitle(data.memo.title);
        const nextTagsText = Array.isArray(data.memo.tags) ? data.memo.tags.join(", ") : "";
        const nextContentJson = normalizeMobileEditorDoc(data.memo);
        let draft = await readBestLocalDraft();
        let queuedUpdate = await localDb.syncQueue.get(getMemoUpdateQueueId(data.memo.id));
        if (queuedUpdate && isMemoUpdateAlreadyApplied(data.memo, queuedUpdate)) {
          await Promise.all([
            localDb.syncQueue.delete(queuedUpdate.id),
            localDb.drafts.delete(data.memo.id),
          ]);
          if (draftKey) {
            localStorage.removeItem(draftKey);
          }
          draft = null;
          queuedUpdate = undefined;
        }
        const useDraft = Boolean(draft && (queuedUpdate || Date.parse(draft.updatedAt || "") >= Date.parse(data.memo.updatedAt || "")));
        const queuedPayload =
          queuedUpdate && queuedUpdate.kind === "memo.update"
            ? (queuedUpdate.payload as MemoUpdateSyncPayload)
            : null;
        const useQueuedPayload = Boolean(
          queuedPayload && !useDraft && queuedUpdate && !isMemoUpdateAlreadyApplied(data.memo, queuedUpdate),
        );

        setMemo(data.memo);

        if (useDraft && draft) {
          setTitle(draft.title || "");
          titleRef.current = draft.title || "";
          setTagsText(draft.tagsText || "");
          tagsTextRef.current = draft.tagsText || "";
          contentJsonRef.current = draft.contentJson || emptyDoc();
          editor.commands.setContent(contentJsonRef.current, { emitUpdate: false });
          clearMobileEditorUndoHistory(editor);
          dirtyRef.current = true;
          setSaveStateStable("local-draft");
          scheduleMetadataSave();
          focusEditorAfterLoad();
        } else if (useQueuedPayload && queuedPayload) {
          const queuedTitle = getEditableMemoTitle(queuedPayload.title);
          const queuedTagsText = queuedPayload.tags.join(", ");
          setTitle(queuedTitle);
          titleRef.current = queuedTitle;
          setTagsText(queuedTagsText);
          tagsTextRef.current = queuedTagsText;
          contentJsonRef.current = queuedPayload.contentJson || emptyDoc();
          editor.commands.setContent(contentJsonRef.current, { emitUpdate: false });
          clearMobileEditorUndoHistory(editor);
          lastSavedSnapshotRef.current = JSON.stringify({
            title: queuedTitle,
            tagsText: queuedTagsText,
            contentJson: contentJsonRef.current,
          });
          dirtyRef.current = false;
          setSaveStateStable("local-draft");
          focusEditorAfterLoad();
        } else {
          setTitle(nextTitle);
          titleRef.current = nextTitle;
          setTagsText(nextTagsText);
          tagsTextRef.current = nextTagsText;
          contentJsonRef.current = nextContentJson;
          editor.commands.setContent(nextContentJson, { emitUpdate: false });
          clearMobileEditorUndoHistory(editor);
          lastSavedSnapshotRef.current = JSON.stringify({
            title: nextTitle,
            tagsText: nextTagsText,
            contentJson: nextContentJson,
          });
          dirtyRef.current = false;
          setSaveStateStable("idle");
          focusEditorAfterLoad();
        }
      } catch (loadError) {
        if (cancelled) {
          return;
        }
        setError(loadError instanceof Error ? loadError.message : t("editor.loading"));
        setSaveStateStable("error");
      }
    })();

    return () => {
      cancelled = true;
      if (initialFocusTimerRef.current !== null) {
        window.clearTimeout(initialFocusTimerRef.current);
        initialFocusTimerRef.current = null;
      }
    };
  }, [editor, focusEditorAfterLoad, memoId, readBestLocalDraft, scheduleMetadataSave, setSaveStateStable, t]);

  useEffect(() => {
    const handlePageHide = () => {
      if (dirtyRef.current) {
        persistLocalDraft();
        if (!sendBackgroundSave()) {
          void saveNow({ keepalive: true });
        }
      }
      persistReturnPreview();
      markStandaloneMobileEditorReturning(memoId);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && dirtyRef.current) {
        persistLocalDraft();
        if (!sendBackgroundSave()) {
          void saveNow({ keepalive: true });
        }
        markStandaloneMobileEditorReturning(memoId);
        return;
      }

      if (document.visibilityState === "hidden") {
        markStandaloneMobileEditorReturning(memoId);
        return;
      }

      if (document.visibilityState === "visible") {
        void (async () => {
          await reconcileBackgroundSave();
          if (dirtyRef.current && !backgroundSavePendingRef.current) {
            await saveNowRef.current();
          }
        })();
      }
    };
    const handleOnline = () => {
      void (async () => {
        if (backgroundSavePendingRef.current) {
          await reconcileBackgroundSave();
        }
        if (dirtyRef.current && !backgroundSavePendingRef.current) {
          await saveNowRef.current();
        }
      })();
    };

    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (initialFocusTimerRef.current !== null) {
        window.clearTimeout(initialFocusTimerRef.current);
      }
    };
  }, [currentSnapshot, draftKey, memoId, persistLocalDraft, persistReturnPreview, reconcileBackgroundSave, saveNow, sendBackgroundSave, setSaveStateStable]);

  const saveLabel =
    saveState === "loading"
      ? t("editor.loading")
      : saveState === "saving"
        ? t("editor.saveState.saving")
        : saveState === "compressing"
          ? t("editor.uploadState.compressing")
          : saveState === "uploading"
            ? t("editor.uploadState.uploading")
            : saveState === "dirty"
              ? t("editor.saveState.unsaved")
              : saveState === "saved"
                ? t("editor.saveState.saved")
                : saveState === "local-draft"
                  ? t("editor.saveState.unsaved")
                  : saveState === "leaving"
                    ? t("editor.backToList")
                    : saveState === "error"
                      ? t("editor.saveState.error")
                      : t("editor.saveState.saved");
  const statusClassName = getMobileEditorStatusClassName(saveState);
  const editorActionDisabled =
    !memo || !editor || saveState === "loading" || saveState === "compressing" || saveState === "uploading" || saveState === "leaving";
  const currentNotebookLabel =
    notebookOptions.find((notebook) => notebook.id === memo?.notebookId)?.name ?? t("editor.notebookFallback");
  const activeListItemType = editor?.isActive("taskItem") ? "taskItem" : "listItem";
  const historyAvailable = (command: "undo" | "redo") => {
    if (!editor || editor.isDestroyed) return false;
    try {
      return editor.can().chain().focus()[command]().run();
    } catch {
      return false;
    }
  };
  const canWrapIndentedParagraph = Boolean(editor && wrapIndentedParagraphInList(editor.state, undefined));

  const fallbackMarkdown = memo ? docToMarkdown(contentJsonRef.current) : "";
  const runEditorCommand = (command: () => boolean) => {
    if (editorActionDisabled || !editor) {
      return;
    }

    command();
    editor.commands.focus();
  };

  return (
    <div className="mobile-editor-shell">
      <style>{NATIVE_IMAGE_GALLERY_CSS}</style>
      <MobileEditorHeader saveLabel={saveLabel} statusClassName={statusClassName} saveState={saveState} onLeave={() => void leavePage()} />

      <main className="mobile-editor-main">
        {error && <div className="mobile-editor-error">{error}</div>}
        <input
          className="mobile-editor-title"
          value={title}
          autoComplete="on"
          autoCorrect="on"
          inputMode="text"
          placeholder={t("common.untitledMemo")}
          onChange={(event) => handleTitleChange(event.target.value)}
        />
        <div className="mobile-editor-meta-row">
          <MobileEditorNotebookButton
            label={currentNotebookLabel}
            disabled={!memo || notebookUpdatePending || saveState === "loading" || notebookOptions.length === 0}
            onOpen={() => setNotebookSheetOpen(true)}
          />
          <EditorTagPicker
            contentMarkdown={fallbackMarkdown}
            disabled={!memo || saveState === "loading"}
            loadTags={loadTags}
            presentation="dialog"
            title={title}
            value={tagsText}
            onChange={handleTagsChange}
          />
        </div>

        <MobileEditorToolbar
          disabled={editorActionDisabled}
          undoAvailable={historyAvailable("undo")}
          redoAvailable={historyAvailable("redo")}
          boldActive={Boolean(editor?.isActive("bold"))}
          heading1Active={Boolean(editor?.isActive("heading", { level: 1 }))}
          heading2Active={Boolean(editor?.isActive("heading", { level: 2 }))}
          heading3Active={Boolean(editor?.isActive("heading", { level: 3 }))}
          bulletListActive={Boolean(editor?.isActive("bulletList"))}
          orderedListActive={Boolean(editor?.isActive("orderedList"))}
          taskListActive={Boolean(editor?.isActive("taskList"))}
          increaseListIndentAvailable={canWrapIndentedParagraph || Boolean(editor?.can().chain().focus().sinkListItem(activeListItemType).run())}
          decreaseListIndentAvailable={Boolean(editor?.can().chain().focus().liftListItem(activeListItemType).run())}
          blockquoteActive={Boolean(editor?.isActive("blockquote"))}
          codeBlockActive={Boolean(editor?.isActive("codeBlock"))}
          tableActive={Boolean(editor?.isActive("table"))}
          detailsActive={Boolean(editor?.isActive("details"))}
          locale={locale}
          onUndo={() => runEditorCommand(() => editor?.chain().focus().undo().run() ?? false)}
          onRedo={() => runEditorCommand(() => editor?.chain().focus().redo().run() ?? false)}
          onPickImage={() => imageInputRef.current?.click()}
          onToggleBold={() => runEditorCommand(() => executeMobileBlockAction(editor, "bold"))}
          onToggleHeading1={() => runEditorCommand(() => executeMobileBlockAction(editor, "heading1"))}
          onToggleHeading2={() => runEditorCommand(() => executeMobileBlockAction(editor, "heading2"))}
          onToggleHeading3={() => runEditorCommand(() => executeMobileBlockAction(editor, "heading3"))}
          onToggleBulletList={() => runEditorCommand(() => (
            editor ? wrapIndentedParagraphInList(editor.state, editor.view.dispatch, "bulletList") || editor.commands.toggleBulletList() : false
          ))}
          onToggleOrderedList={() => runEditorCommand(() => executeMobileBlockAction(editor, "orderedList"))}
          onToggleTaskList={() => runEditorCommand(() => (
            editor ? wrapIndentedParagraphInList(editor.state, editor.view.dispatch, "taskList") || editor.commands.toggleTaskList() : false
          ))}
          onIncreaseListIndent={() => runEditorCommand(() => (
            editor ? wrapIndentedParagraphInList(editor.state, editor.view.dispatch) || editor.commands.sinkListItem(activeListItemType) : false
          ))}
          onDecreaseListIndent={() => runEditorCommand(() => executeMobileBlockAction(editor, "decreaseListIndent"))}
          onToggleBlockquote={() => runEditorCommand(() => executeMobileBlockAction(editor, "blockquote"))}
          onToggleCodeBlock={() => runEditorCommand(() => executeMobileBlockAction(editor, "codeBlock"))}
          onInsertTable={() => runEditorCommand(() => executeMobileBlockAction(editor, "table"))}
          onToggleDetails={() => runEditorCommand(() => executeMobileBlockAction(editor, "details"))}
          onSetHorizontalRule={() => runEditorCommand(() => executeMobileBlockAction(editor, "horizontalRule"))}
        />
        <input
          ref={imageInputRef}
          type="file"
          accept="*/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void handleResourceUpload(file);
          }}
        />

        {notebookSheetOpen && (
          <MobileEditorNotebookSheet
            options={notebookOptions}
            selectedNotebookId={memo?.notebookId}
            updating={notebookUpdatePending}
            onClose={() => setNotebookSheetOpen(false)}
            onSelect={(notebookId) => void handleNotebookChange(notebookId)}
          />
        )}

        <div
          className="edgeever-mobile-tiptap-editor"
          onClickCapture={(event) => {
            activateHeadingAnchorClick(event, editor && !editor.isDestroyed ? editor.view : null);
          }}
        >
          <EditorContent editor={editor} />
        </div>

        {saveState === "error" && fallbackMarkdown && <MobileEditorFallback markdown={fallbackMarkdown} />}
      </main>
    </div>
  );
};
