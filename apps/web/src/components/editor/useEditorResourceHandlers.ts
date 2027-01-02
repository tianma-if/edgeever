import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import type { TFunction } from "i18next";
import type { MemoDetail } from "@edgeever/shared";
import { api } from "@/lib/api";
import { copyResourceToClipboard } from "@/lib/clipboard";
import { toDesktopResourceDownloadUrl } from "@/lib/desktop-resources";
import type { EdgeEverRepository } from "@/lib/repository";
import { removeAttachmentAt, renameAttachmentAt } from "./attachment-editor-range";
import { isEditorReady } from "./editor-pane-helpers";
import { imageSelectionKey } from "./image-selection";
import { useEditorAttachmentTranscript } from "./useEditorAttachmentTranscript";
import type {
  AttachmentMenuTarget,
  ResourceDialogState,
  ResourceMenuTarget,
} from "./useEditorResourceActions";
import type { InsertedEditorResource } from "./useEditorResourceUpload";
import { useEditorVoiceRecorder, type VoiceRecordingNoticeCode } from "./useEditorVoiceRecorder";
import { downloadVoiceRecordingFallback } from "./voice-recorder";

const isExternalHttpUrl = (url: string) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

type InsertResourceFiles = (
  files: File[],
  insertPos?: number,
  callbacks?: {
    onInserted?: (items: InsertedEditorResource[]) => void;
    onSettled?: () => void;
  },
) => boolean;

type UseEditorResourceHandlersParams = {
  memoId: string | undefined;
  memoRef: MutableRefObject<MemoDetail | null>;
  editor: Editor | null;
  editorRef: MutableRefObject<Editor | null>;
  repository: EdgeEverRepository;
  queryClient: QueryClient;
  isMarkdownMode: boolean;
  effectiveReadOnly: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  insertResourceFiles: InsertResourceFiles;
  startVoiceRecordingRef: MutableRefObject<() => void>;
  resourceDialog: ResourceDialogState | null;
  resourceFilename: string;
  resourceActionPending: boolean;
  clearResourceActionError: () => void;
  completeResourceAction: () => void;
  failResourceAction: (message: string) => void;
  hideResourceMenu: () => void;
  openResourceActionDialog: (action: "rename" | "delete", target: ResourceMenuTarget) => void;
  startResourceAction: () => void;
  t: TFunction;
};

export function useEditorResourceHandlers({
  memoId,
  memoRef,
  editor,
  editorRef,
  repository,
  queryClient,
  isMarkdownMode,
  effectiveReadOnly,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  insertResourceFiles,
  startVoiceRecordingRef,
  resourceDialog,
  resourceFilename,
  resourceActionPending,
  clearResourceActionError,
  completeResourceAction,
  failResourceAction,
  hideResourceMenu,
  openResourceActionDialog,
  startResourceAction,
  t,
}: UseEditorResourceHandlersParams) {
  const [resourceCopyNotice, setResourceCopyNotice] = useState<"copied" | "error" | null>(null);
  const resourceCopyNoticeTimerRef = useRef<number | null>(null);
  const [resourceDownloadNotice, setResourceDownloadNotice] = useState<"downloaded" | "error" | null>(null);
  const resourceDownloadNoticeTimerRef = useRef<number | null>(null);

  const showResourceDownloadNotice = useCallback((status: "downloaded" | "error") => {
    if (resourceDownloadNoticeTimerRef.current !== null) window.clearTimeout(resourceDownloadNoticeTimerRef.current);
    setResourceDownloadNotice(status);
    resourceDownloadNoticeTimerRef.current = window.setTimeout(() => {
      resourceDownloadNoticeTimerRef.current = null;
      setResourceDownloadNotice(null);
    }, status === "downloaded" ? 2200 : 3200);
  }, []);

  const replaceAttachmentLabel = useCallback((target: AttachmentMenuTarget, filename: string) => {
    const activeEditor = editorRef.current;
    if (!isEditorReady(activeEditor)) return;
    renameAttachmentAt(activeEditor, target, filename, t("editor.attachmentLabel", { filename }));
  }, [editorRef, t]);

  const removeAttachmentLink = useCallback((target: AttachmentMenuTarget) => {
    const activeEditor = editorRef.current;
    if (!isEditorReady(activeEditor)) return;
    removeAttachmentAt(activeEditor, target);
  }, [editorRef]);

  const getResourceActionFailure = useCallback((target: ResourceMenuTarget) =>
    target.kind === "image" ? t("editor.imageActions.failed") : t("editor.attachmentActions.failed"), [t]);

  const fetchResourceResponse = useCallback(async (target: ResourceMenuTarget) => {
    const response = target.url.startsWith("edgeever-resource:") || target.url.startsWith("edgeever-staged:")
      ? await fetch(target.url)
      : await api.getResourceResponse(target.url);
    if (!response.ok) throw new Error(response.statusText || getResourceActionFailure(target));
    return response;
  }, [getResourceActionFailure]);

  const downloadResourceDirectly = useCallback((target: ResourceMenuTarget) => {
    const downloadExternalUrl = window.edgeeverDesktop?.downloadExternalUrl;
    if (downloadExternalUrl && isExternalHttpUrl(target.url)) {
      void downloadExternalUrl(target.url)
        .then((result) => {
          if (result.state === "completed") showResourceDownloadNotice("downloaded");
          else if (result.state !== "cancelled" && result.state !== "started") showResourceDownloadNotice("error");
        })
        .catch(() => {
          showResourceDownloadNotice("error");
        });
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = toDesktopResourceDownloadUrl(target.url, target.filename);
    anchor.download = target.filename;
    anchor.click();
  }, [showResourceDownloadNotice]);

  const handleResourceDownload = useCallback(async (target: ResourceMenuTarget) => {
    if (target.kind !== "image" || !target.actionsElement) hideResourceMenu();
    clearResourceActionError();
    downloadResourceDirectly(target);
  }, [clearResourceActionError, downloadResourceDirectly, hideResourceMenu]);

  const { handleResourceTranscribe, attachmentTranscriptContext } = useEditorAttachmentTranscript({
    memoId,
    isMarkdownMode,
    editor,
    editorRef,
    memoRef,
    effectiveReadOnly,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
    hideResourceMenu,
    t,
  });

  const canRecordVoice = Boolean(memoId && !effectiveReadOnly && !useMarkdownSourceEditor && !useMobilePlainTextEditor);

  const handleSaveVoiceRecording = useCallback(async (
    file: File,
    { autoTranscribe, originMemoId }: { autoTranscribe: boolean; originMemoId: string },
  ): Promise<{ notice?: VoiceRecordingNoticeCode | null }> => {
    const activeEditor = editorRef.current;
    if (
      memoRef.current?.id !== originMemoId
      || !isEditorReady(activeEditor)
      || !activeEditor.isEditable
    ) {
      downloadVoiceRecordingFallback(file);
      return { notice: "noteChangedDownloaded" };
    }

    const insertedItems = await new Promise<InsertedEditorResource[]>((resolve) => {
      let captured: InsertedEditorResource[] = [];
      const queued = insertResourceFiles([file], undefined, {
        onInserted: (items) => {
          captured = items;
        },
        onSettled: () => resolve(captured),
      });
      if (!queued) resolve([]);
    });

    const inserted = insertedItems[0];
    if (!inserted) {
      downloadVoiceRecordingFallback(file);
      throw new Error("Voice recording upload failed");
    }

    if (!autoTranscribe) return {};

    try {
      const settings = await queryClient.fetchQuery({
        queryKey: ["ai-transcription-settings"],
        queryFn: api.getAiTranscriptionSettings,
        staleTime: 30_000,
      });
      const hasConfiguredSpeechModel = Boolean(
        settings.enabled
        && settings.defaultModelId
        && settings.providers.some((provider) => (
          provider.isEnabled
          && provider.hasApiKey
          && provider.models.some((model) => model.id === settings.defaultModelId)
        )),
      );
      if (!hasConfiguredSpeechModel) {
        return { notice: "savedWithoutSpeechService" };
      }
      void handleResourceTranscribe({
        kind: "attachment",
        url: inserted.url,
        filename: inserted.filename,
        resourceId: inserted.resourceId,
        position: { left: 0, top: 0, placement: "below" },
      }, inserted.file);
      return {};
    } catch {
      return { notice: "savedWithoutSpeechService" };
    }
  }, [editorRef, handleResourceTranscribe, insertResourceFiles, memoRef, queryClient]);

  const voiceRecorder = useEditorVoiceRecorder({
    memoId,
    canRecord: canRecordVoice,
    onSaveRecording: handleSaveVoiceRecording,
  });
  startVoiceRecordingRef.current = () => {
    void voiceRecorder.startRecording();
  };
  const isVoiceRecordingActive = voiceRecorder.status === "recording" || voiceRecorder.status === "paused";
  const handleToggleVoiceRecording = useCallback(() => {
    if (isVoiceRecordingActive) {
      voiceRecorder.stopAndSaveRecording();
      return;
    }
    void voiceRecorder.startRecording();
  }, [isVoiceRecordingActive, voiceRecorder]);

  const showResourceCopyNotice = useCallback((status: "copied" | "error") => {
    if (resourceCopyNoticeTimerRef.current !== null) window.clearTimeout(resourceCopyNoticeTimerRef.current);
    setResourceCopyNotice(status);
    resourceCopyNoticeTimerRef.current = window.setTimeout(() => {
      resourceCopyNoticeTimerRef.current = null;
      setResourceCopyNotice(null);
    }, status === "copied" ? 2200 : 3200);
  }, []);

  useEffect(() => () => {
    if (resourceCopyNoticeTimerRef.current !== null) window.clearTimeout(resourceCopyNoticeTimerRef.current);
    if (resourceDownloadNoticeTimerRef.current !== null) window.clearTimeout(resourceDownloadNoticeTimerRef.current);
  }, []);

  const handleResourceCopy = useCallback((target: ResourceMenuTarget) => {
    if (target.kind !== "image" || !target.actionsElement) hideResourceMenu();
    clearResourceActionError();
    // Start the clipboard write in this turn so Safari still has the click gesture.
    void copyResourceToClipboard({
      filename: target.filename,
      asImage: target.kind === "image",
      load: () => fetchResourceResponse(target),
    }).then((copied) => {
      showResourceCopyNotice(copied ? "copied" : "error");
    });
  }, [clearResourceActionError, fetchResourceResponse, hideResourceMenu, showResourceCopyNotice]);

  const openResourceDialog = useCallback((action: NonNullable<ResourceDialogState>["action"], target: ResourceMenuTarget) => {
    openResourceActionDialog(action, target);
    if (target.kind === "image" && isEditorReady(editor)) {
      editor.view.dispatch(editor.state.tr.setMeta(imageSelectionKey, null));
    }
  }, [editor, openResourceActionDialog]);

  const handleResourceRename = useCallback(async () => {
    const target = resourceDialog?.action === "rename" ? resourceDialog.target : null;
    const filename = resourceFilename.trim();
    if (!target?.resourceId || !filename || resourceActionPending) return;

    startResourceAction();
    try {
      const result = await repository.renameResource(target.resourceId, filename);
      const nextFilename = result.resource.filename || filename;
      if (target.kind === "image") {
        target.updateAttributes({ alt: nextFilename, title: nextFilename });
      } else {
        replaceAttachmentLabel(target, nextFilename);
      }
      await queryClient.invalidateQueries({ queryKey: ["resources"] });
      completeResourceAction();
    } catch (error) {
      failResourceAction(error instanceof Error ? error.message : getResourceActionFailure(target));
    }
  }, [
    completeResourceAction,
    failResourceAction,
    getResourceActionFailure,
    queryClient,
    replaceAttachmentLabel,
    repository,
    resourceActionPending,
    resourceDialog,
    resourceFilename,
    startResourceAction,
  ]);

  const handleResourceDelete = useCallback(async () => {
    const target = resourceDialog?.action === "delete" ? resourceDialog.target : null;
    if (!target || resourceActionPending) return;

    startResourceAction();
    try {
      if (target.kind === "image" && target.url.startsWith("edgeever-staged://") && window.edgeeverDesktop) {
        const stagedUrl = new URL(target.url);
        const stagedId = decodeURIComponent(stagedUrl.hostname || stagedUrl.pathname.replace(/^\//, ""));
        if (stagedId) await window.edgeeverDesktop.removeStagedResource(stagedId);
      } else if (target.resourceId && !target.resourceId.startsWith("local_resource_")) {
        await repository.deleteResource(target.resourceId);
        await queryClient.invalidateQueries({ queryKey: ["resources"] });
      }
      if (target.kind === "image") {
        target.deleteNode();
      } else {
        removeAttachmentLink(target);
      }
      completeResourceAction();
    } catch (error) {
      failResourceAction(error instanceof Error ? error.message : getResourceActionFailure(target));
    }
  }, [
    completeResourceAction,
    failResourceAction,
    getResourceActionFailure,
    queryClient,
    removeAttachmentLink,
    repository,
    resourceActionPending,
    resourceDialog,
    startResourceAction,
  ]);

  const resourceMenuLabels = {
    download: t("editor.resourceActions.download"),
    copy: t("editor.resourceActions.copy"),
    transcribe: t("editor.resourceActions.transcribe"),
    rename: t("editor.resourceActions.rename"),
    delete: t("editor.resourceActions.delete"),
    unavailable: t("editor.resourceActions.unavailable"),
  };

  const resourceDialogLabels = resourceDialog?.target.kind === "image"
    ? {
        renameTitle: t("editor.imageActions.renameTitle"),
        renameDescription: t("editor.imageActions.renameDescription"),
        filenameLabel: t("editor.imageActions.filenameLabel"),
        deleteTitle: t("editor.imageActions.deleteTitle"),
        deleteDescription: t("editor.imageActions.deleteDescription"),
      }
    : {
        renameTitle: t("editor.attachmentActions.renameTitle"),
        renameDescription: t("editor.attachmentActions.renameDescription"),
        filenameLabel: t("editor.attachmentActions.filenameLabel"),
        deleteTitle: t("editor.attachmentActions.deleteTitle"),
        deleteDescription: t("editor.attachmentActions.deleteDescription"),
      };

  return {
    handleResourceDownload,
    handleResourceTranscribe,
    attachmentTranscriptContext,
    canRecordVoice,
    voiceRecorder,
    isVoiceRecordingActive,
    handleToggleVoiceRecording,
    resourceCopyNotice,
    resourceDownloadNotice,
    handleResourceCopy,
    openResourceDialog,
    handleResourceRename,
    handleResourceDelete,
    resourceMenuLabels,
    resourceDialogLabels,
  };
}
