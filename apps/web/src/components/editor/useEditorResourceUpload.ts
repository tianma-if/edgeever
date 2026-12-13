import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import type { TFunction } from "i18next";
import {
  getResourceIdFromUrl,
  isPdfAttachment,
  resolveResourceUploadMimeType,
  type MemoDetail,
  type ResourceListItem,
} from "@edgeever/shared";
import { NEW_IMAGE_WIDTH_PERCENT } from "@edgeever/shared/image-display";
import { MAX_SINGLE_REQUEST_UPLOAD_BYTES, type ResourceUploadProgressOptions } from "@/lib/api";
import { formatTransferBytes, isDesktopResourceRuntime, stageDesktopResource, toDesktopResourceUrl } from "@/lib/desktop-resources";
import { createFileBatchQueue, processFileUploadBatch } from "@/lib/file-batch";
import type { BrowserImgBedFailureChoice } from "@/lib/picgo";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  clampResourceInsertionTarget,
  clearNodeSelectionAtDocumentEnd,
  getResourceInsertionTarget,
  mapResourceInsertionTarget,
  shouldSelectInsertedResources,
  type ResourceInsertionTarget,
} from "@/lib/resource-insertion-target";
import { findMatchingMemoResource } from "@/lib/staged-resource-repair";
import { getWritableEditorMemoFields, type EditorMemoFields } from "./editor-draft-state";
import { resolveEditorInsertionMemoId, type EditorInstanceMemoIdentity } from "./editor-instance-identity";
import { isEditorReady, SUPPORTED_PASTE_IMAGE_TYPES } from "./editor-pane-helpers";
import {
  addImageUploadPlaceholder,
  createResourceUploadPlaceholder,
  getImageUploadPlaceholderPosition,
  removeImageUploadPlaceholder,
  updateImageUploadPlaceholder,
} from "./image-upload-placeholder";
import { pruneImageUploadPreviews, registerImageUploadPreview } from "./image-upload-preview";

export type EditorImageUploadState = "idle" | "compressing" | "uploading" | "error";

export type InsertedEditorResource = {
  memoId: string;
  url: string;
  resourceId: string | null;
  filename: string;
  mimeType: string;
  kind: string;
  file: File;
};

export type InsertResourceFilesOptions = {
  onInserted?: (inserted: InsertedEditorResource[]) => void;
  onSettled?: (insertedCount: number) => void;
};

type UseEditorResourceUploadOptions = {
  repository: EdgeEverRepository;
  queryClient: QueryClient;
  t: TFunction;
  effectiveReadOnly: boolean;
  useMobilePlainTextEditor: boolean;
  editorInstanceMemoKey: string | null;
  chooseImgBedFailure: () => Promise<BrowserImgBedFailureChoice>;
  markDirtyStatus: () => void;
  memoRef: MutableRefObject<MemoDetail | null>;
  editorRef: MutableRefObject<Editor | null>;
  editorInstanceMemoIdentityRef: MutableRefObject<EditorInstanceMemoIdentity>;
  editorCanvasInteractionVersionRef: MutableRefObject<number>;
  imageCompressionEnabledRef: MutableRefObject<boolean>;
  memoFieldsRef: MutableRefObject<EditorMemoFields>;
  hydratedMemoIdRef: MutableRefObject<string | null>;
  hydratingRef: MutableRefObject<boolean>;
  hasUnsavedChangesRef: MutableRefObject<boolean>;
  persistResourceInsertionDraftRef: MutableRefObject<() => Promise<unknown>>;
};

export const useEditorResourceUpload = ({
  repository,
  queryClient,
  t,
  effectiveReadOnly,
  useMobilePlainTextEditor,
  editorInstanceMemoKey,
  chooseImgBedFailure,
  markDirtyStatus,
  memoRef,
  editorRef,
  editorInstanceMemoIdentityRef,
  editorCanvasInteractionVersionRef,
  imageCompressionEnabledRef,
  memoFieldsRef,
  hydratedMemoIdRef,
  hydratingRef,
  hasUnsavedChangesRef,
  persistResourceInsertionDraftRef,
}: UseEditorResourceUploadOptions) => {
  const resourceInsertionLimit = useMemo(createFileBatchQueue, []);
  const [imageUploadState, setImageUploadState] = useState<EditorImageUploadState>("idle");
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [uploadConfirmedLabel, setUploadConfirmedLabel] = useState<string | null>(null);
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false);
  const assetPickerTargetRef = useRef<ResourceInsertionTarget | null>(null);
  const uploadConfirmedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setImageUploadState("idle");
    setUploadProgressText(null);
    setUploadConfirmedLabel(null);
    setAssetLibraryOpen(false);
    assetPickerTargetRef.current = null;
  }, [editorInstanceMemoKey]);

  useEffect(() => {
    if (!assetLibraryOpen) assetPickerTargetRef.current = null;
  }, [assetLibraryOpen]);

  useEffect(() => () => {
    if (uploadConfirmedTimerRef.current !== null) {
      window.clearTimeout(uploadConfirmedTimerRef.current);
      uploadConfirmedTimerRef.current = null;
    }
  }, []);

  const uploadEditorResource = useCallback(async (
    targetMemoId: string,
    uploadFile: File,
    isImage: boolean,
    uploadOptions?: ResourceUploadProgressOptions,
  ) => {
    const mimeType = resolveResourceUploadMimeType(uploadFile.name, uploadFile.type);
    if (mimeType !== uploadFile.type) {
      uploadFile = new File([uploadFile], uploadFile.name, { type: mimeType, lastModified: uploadFile.lastModified });
    }
    const picgoModule = isImage ? await import("@/lib/picgo") : null;
    const imageHost = picgoModule ? picgoModule.activeExternalImageHost() : null;
    if (imageHost && picgoModule) {
      const instanceKey = editorInstanceMemoIdentityRef.current.instanceKey;
      const failure = imageHost === "imgbed" ? "settings.picgo.imgbed" : "settings.picgo";
      const external = await picgoModule.uploadImageWithPicGo(uploadFile, {
        title: t(`${failure}.failedTitle`),
        message: t(`${failure}.failedMessage`),
        retry: t("settings.picgo.retry"),
        fallback: t("settings.picgo.fallback"),
        cancel: t("settings.picgo.cancel"),
      }, {
        memoId: targetMemoId,
        chooseFailure: chooseImgBedFailure,
        isActive: () => memoRef.current?.id === targetMemoId && editorInstanceMemoIdentityRef.current.instanceKey === instanceKey,
      });
      // PicGo or its failure dialog may outlive the original note/instance.
      if (memoRef.current?.id !== targetMemoId || editorInstanceMemoIdentityRef.current.instanceKey !== instanceKey) {
        throw new Error("The active note changed during image upload");
      }
      if (external) return external;
    }
    if (isDesktopResourceRuntime() && uploadFile.size > MAX_SINGLE_REQUEST_UPLOAD_BYTES) {
      const staged = await stageDesktopResource(targetMemoId, uploadFile);
      if (staged) {
        return {
          kind: isImage ? "image" as const : "attachment" as const,
          filename: uploadFile.name,
          mimeType: uploadFile.type || null,
          byteSize: uploadFile.size,
          url: `edgeever-staged://${staged.id}`,
        };
      }
    }
    try {
      const resource = (await repository.uploadMemoResource(targetMemoId, uploadFile, uploadOptions)).resource;
      return { ...resource, url: toDesktopResourceUrl(resource.url) };
    } catch (error) {
      if (!isDesktopResourceRuntime()) throw error;
      const listed = await repository.listResources().catch(() => ({
        resources: [] as Array<{ memoId?: string; url: string; filename?: string | null; kind?: string | null; mimeType?: string | null; byteSize?: number }>,
      }));
      const existing = findMatchingMemoResource(
        listed.resources.filter((item) => item.memoId === targetMemoId),
        uploadFile.name,
        isImage ? "image" : "attachment",
      );
      if (existing) {
        return {
          kind: isImage ? "image" as const : "attachment" as const,
          filename: existing.filename || uploadFile.name,
          mimeType: existing.mimeType || uploadFile.type || null,
          byteSize: existing.byteSize ?? uploadFile.size,
          url: toDesktopResourceUrl(existing.url),
        };
      }
      const staged = await stageDesktopResource(targetMemoId, uploadFile);
      if (!staged) throw error;
      return {
        kind: isImage ? "image" as const : "attachment" as const,
        filename: uploadFile.name,
        mimeType: uploadFile.type || null,
        byteSize: uploadFile.size,
        url: `edgeever-staged://${staged.id}`,
      };
    }
  }, [chooseImgBedFailure, editorInstanceMemoIdentityRef, memoRef, repository, t]);

  const insertResourceFiles = useCallback((
    files: File[],
    dropPosition?: number,
    options?: InsertResourceFilesOptions,
  ) => {
    const currentMemo = memoRef.current;
    const currentEditor = editorRef.current;

    if (!currentMemo || currentMemo.isDeleted || !currentEditor || !currentEditor.isEditable || files.length === 0) {
      return false;
    }

    const requestedMemoId = currentMemo.id;
    const requestedInstanceKey = editorInstanceMemoIdentityRef.current.instanceKey;
    const resolveTargetMemoId = () => resolveEditorInsertionMemoId(
      editorInstanceMemoIdentityRef.current,
      requestedInstanceKey,
      requestedMemoId,
      memoRef.current?.id,
    );
    const interactionVersionAtRequest = editorCanvasInteractionVersionRef.current;
    const placeholderPosition = dropPosition ?? currentEditor.state.selection.from;
    const placeholderByFile = new Map(files.map((file) => [file,
      createResourceUploadPlaceholder(file, {
        imagePreparing: t("editor.uploadState.imagePreparing"),
        fileWaiting: t("editor.uploadState.waitingToUpload"),
      }),
    ] as const));
    const placeholders = [...placeholderByFile.values()];
    placeholders.forEach((placeholder) => {
      addImageUploadPlaceholder(currentEditor, placeholder, placeholderPosition);
    });

    void resourceInsertionLimit(async () => {
      let resumeDesktopSync: (() => void) | null = null;
      let stopTrackingInsertion: (() => void) | undefined;
      let insertedCount = 0;
      try {
        // A new desktop note can receive its durable ID while a file is being
        // staged. Keep the note ID and staged resource together until the
        // attachment has been inserted and its draft is durable locally.
        if (isDesktopResourceRuntime()) {
          resumeDesktopSync = await (await import("@/lib/desktop-sync")).pauseDesktopSyncForImport();
        }
        const insertionEditor = editorRef.current;
        if (!resolveTargetMemoId() || !isEditorReady(insertionEditor) || !insertionEditor.isEditable) {
          throw new Error("The note changed before the attachment could be inserted");
        }

        // Read the selection only after earlier resource insertions complete.
        // Rapid consecutive pastes otherwise race with the same stale cursor.
        let insertionTarget = dropPosition ?? getResourceInsertionTarget(insertionEditor.state.selection);
        const trackInsertion: Parameters<typeof insertionEditor.on<"transaction">>[1] = ({ transaction }) => {
          insertionTarget = mapResourceInsertionTarget(insertionTarget, transaction.mapping);
        };
        insertionEditor.on("transaction", trackInsertion);
        stopTrackingInsertion = () => insertionEditor.off("transaction", trackInsertion);
        setImageUploadState("uploading");

        const results = await processFileUploadBatch(files, async (file) => {
          const isImage = SUPPORTED_PASTE_IMAGE_TYPES.has(resolveResourceUploadMimeType(file.name, file.type));
          const shouldCompress = isImage && imageCompressionEnabledRef.current;
          const placeholder = placeholderByFile.get(file);
          if (placeholder) {
            updateImageUploadPlaceholder(
              editorRef.current,
              placeholder,
              t(shouldCompress ? "editor.uploadState.imageCompressing" : "editor.uploadState.waitingToUpload"),
            );
          }
          setImageUploadState(shouldCompress ? "compressing" : "uploading");
          const preparedFile = shouldCompress
            ? (await (await import("@/lib/image-compression")).compressImageForUpload(file)).file
            : file;
          if (placeholder) {
            updateImageUploadPlaceholder(
              editorRef.current,
              placeholder,
              t("editor.uploadState.waitingToUpload"),
            );
          }
          return preparedFile;
        }, async (uploadFile, file) => {
          const targetMemoId = resolveTargetMemoId();
          if (!targetMemoId) throw new Error("The active note changed during attachment upload");
          const isImage = SUPPORTED_PASTE_IMAGE_TYPES.has(resolveResourceUploadMimeType(file.name, file.type));
          const placeholder = placeholderByFile.get(file);
          setImageUploadState("uploading");
          setUploadProgressText(null);
          if (placeholder) {
            updateImageUploadPlaceholder(
              editorRef.current,
              placeholder,
              t("editor.uploadState.uploading"),
            );
          }
          const resource = await uploadEditorResource(targetMemoId, uploadFile, isImage, {
            onPartUploaded: (uploadedBytes, totalBytes = uploadFile.size) => {
              const safeTotal = Math.max(1, totalBytes);
              const label = t("editor.uploadState.uploadingProgress", {
                percent: Math.min(100, Math.round((uploadedBytes / safeTotal) * 100)),
                uploaded: formatTransferBytes(uploadedBytes),
                total: formatTransferBytes(safeTotal),
              });
              setUploadProgressText(label);
              if (placeholder) updateImageUploadPlaceholder(editorRef.current, placeholder, label);
            },
            onCompleting: () => {
              const label = t("editor.uploadState.confirmingUpload");
              setUploadProgressText(label);
              if (placeholder) updateImageUploadPlaceholder(editorRef.current, placeholder, label);
            },
          });
          if (!isDesktopResourceRuntime() && uploadFile.size > MAX_SINGLE_REQUEST_UPLOAD_BYTES) {
            setUploadConfirmedLabel(t("editor.uploadState.uploadConfirmed"));
            if (uploadConfirmedTimerRef.current) window.clearTimeout(uploadConfirmedTimerRef.current);
            uploadConfirmedTimerRef.current = window.setTimeout(() => {
              setUploadConfirmedLabel(null);
            }, 3500);
          }
          return resource;
        });

        const successfulResults = results.filter((result) => result.status === "fulfilled");
        if (successfulResults.length > 0) {
          void queryClient.invalidateQueries({ queryKey: ["resources"] });
        }

        const activeEditor = editorRef.current;
        const activeMemoId = resolveTargetMemoId();
        if (!activeMemoId || !isEditorReady(activeEditor) || !activeEditor.isEditable) {
          throw new Error("The note changed before the attachment could be inserted");
        }

        const content = successfulResults.map(({ file, value: resource }) => {
          const filename = resource.filename || file.name;
          if (resource.kind === "image") {
            registerImageUploadPreview(activeEditor, resource.url, file);
            return {
              type: "image",
              attrs: {
                src: resource.url,
                alt: file.name,
                title: file.name,
                width: NEW_IMAGE_WIDTH_PERCENT,
              },
            };
          }
          if (isPdfAttachment(file.type, filename)) {
            return {
              type: "paragraph",
              content: [{
                type: "edgeeverPdfAttachment",
                attrs: {
                  url: resource.url,
                  label: t("editor.attachmentLabel", { filename }),
                  filename,
                  mimeType: resource.mimeType || file.type || "application/pdf",
                  byteSize: resource.byteSize,
                  displayMode: "compact",
                },
              }],
            };
          }
          return {
            type: "paragraph",
            content: [{
              type: "edgeeverFileAttachment",
              attrs: {
                url: resource.url,
                label: t("editor.attachmentLabel", { filename }),
                filename,
                mimeType: file.type,
                byteSize: resource.byteSize,
              },
            }],
          };
        });

        if (content.length > 0) {
          // Drop anchors follow every document transaction, including edits made
          // while this upload was queued. Never fall back to an unrelated caret
          // if the user deleted the drop location or reset the document.
          const mappedDropPosition = dropPosition === undefined ? undefined
            : getImageUploadPlaceholderPosition(activeEditor.state, placeholders[0]!.id);
          if (mappedDropPosition === null) {
            throw new Error("The attachment drop location no longer exists");
          }
          const safeInsertionTarget = clampResourceInsertionTarget(
            mappedDropPosition ?? insertionTarget,
            activeEditor.state.doc.content.size,
          );
          const updateSelection = shouldSelectInsertedResources(
            interactionVersionAtRequest,
            editorCanvasInteractionVersionRef.current,
          );
          const { insertUploadedResources } = await import("@/lib/resource-insertion");
          const insertion = activeEditor.chain();
          if (updateSelection) {
            insertion.focus();
          }
          const inserted = insertion
            .command(insertUploadedResources(
              safeInsertionTarget,
              content,
              updateSelection,
            ))
            .run();
          if (!inserted) throw new Error("The attachment could not be inserted into the note");
          if (!updateSelection) {
            // ProseMirror can still map a cursor at the document boundary to a
            // NodeSelection for the newly inserted block image. Honor the newer
            // canvas click deterministically instead of trusting that mapping.
            clearNodeSelectionAtDocumentEnd(activeEditor);
          }
          if (!getWritableEditorMemoFields(
            memoFieldsRef.current,
            activeMemoId,
            hydratedMemoIdRef.current,
            hydratingRef.current,
          )) {
            throw new Error("The attachment was inserted before the note finished loading");
          }
          await persistResourceInsertionDraftRef.current();
          if (!hasUnsavedChangesRef.current) markDirtyStatus();
          const insertedResources = successfulResults.map(({ file, value: resource }) => ({
            memoId: activeMemoId,
            url: resource.url,
            resourceId: getResourceIdFromUrl(resource.url),
            filename: resource.filename || file.name,
            mimeType: resource.mimeType || file.type || "",
            kind: resource.kind,
            file,
          }));
          insertedCount = insertedResources.length;
          options?.onInserted?.(insertedResources);
        }

        const failures = results.filter((result) => result.status === "rejected");
        failures.forEach((result) => console.error("[editor] Attachment upload failed", result.reason));
        setUploadProgressText(null);
        setImageUploadState(failures.length > 0 ? "error" : "idle");
      } catch (error) {
        console.error("[editor] Attachment insertion failed", error);
        setUploadProgressText(null);
        setImageUploadState("error");
      } finally {
        stopTrackingInsertion?.();
        resumeDesktopSync?.();
        const placeholderEditor = editorRef.current;
        placeholders.forEach((placeholder) => {
          removeImageUploadPlaceholder(placeholderEditor, placeholder);
        });
        if (isEditorReady(placeholderEditor)) pruneImageUploadPreviews(placeholderEditor, placeholderEditor.state.doc);
        options?.onSettled?.(insertedCount);
      }
    });
    return true;
  }, [
    editorCanvasInteractionVersionRef,
    editorInstanceMemoIdentityRef,
    editorRef,
    hasUnsavedChangesRef,
    hydratedMemoIdRef,
    hydratingRef,
    imageCompressionEnabledRef,
    markDirtyStatus,
    memoFieldsRef,
    memoRef,
    persistResourceInsertionDraftRef,
    queryClient,
    resourceInsertionLimit,
    t,
    uploadEditorResource,
  ]);

  const openAssetLibraryPicker = useCallback(() => {
    const currentEditor = editorRef.current;
    if (effectiveReadOnly || useMobilePlainTextEditor || !isEditorReady(currentEditor) || !currentEditor.isEditable) {
      return;
    }
    assetPickerTargetRef.current = getResourceInsertionTarget(currentEditor.state.selection);
    setAssetLibraryOpen(true);
  }, [effectiveReadOnly, editorRef, useMobilePlainTextEditor]);

  const insertLibraryResources = useCallback(async (resources: ResourceListItem[]) => {
    const activeEditor = editorRef.current;
    const activeMemoId = memoRef.current?.id;
    if (effectiveReadOnly || !activeMemoId || !isEditorReady(activeEditor) || !activeEditor.isEditable || resources.length === 0) {
      throw new Error("The note changed before the attachment could be inserted");
    }

    const content = resources.map((resource) => {
      const filename = resource.filename || resource.id;
      if (resource.kind === "image") {
        return {
          type: "image",
          attrs: {
            src: resource.url,
            alt: filename,
            title: filename,
            width: NEW_IMAGE_WIDTH_PERCENT,
          },
        };
      }
      if (isPdfAttachment(resource.mimeType, filename)) {
        return {
          type: "paragraph",
          content: [{
            type: "edgeeverPdfAttachment",
            attrs: {
              url: resource.url,
              label: t("editor.attachmentLabel", { filename }),
              filename,
              mimeType: resource.mimeType || "application/pdf",
              byteSize: resource.byteSize,
              displayMode: "compact",
            },
          }],
        };
      }
      return {
        type: "paragraph",
        content: [{
          type: "edgeeverFileAttachment",
          attrs: {
            url: resource.url,
            label: t("editor.attachmentLabel", { filename }),
            filename,
            mimeType: resource.mimeType || "application/octet-stream",
            byteSize: resource.byteSize,
          },
        }],
      };
    });

    const insertionTarget = clampResourceInsertionTarget(
      assetPickerTargetRef.current ?? getResourceInsertionTarget(activeEditor.state.selection),
      activeEditor.state.doc.content.size,
    );
    const { insertUploadedResources } = await import("@/lib/resource-insertion");
    const inserted = activeEditor.chain()
      .focus()
      .command(insertUploadedResources(insertionTarget, content, true))
      .run();
    if (!inserted) throw new Error("The attachment could not be inserted into the note");
    if (!getWritableEditorMemoFields(
      memoFieldsRef.current,
      activeMemoId,
      hydratedMemoIdRef.current,
      hydratingRef.current,
    )) {
      throw new Error("The attachment was inserted before the note finished loading");
    }
    await persistResourceInsertionDraftRef.current();
    if (!hasUnsavedChangesRef.current) markDirtyStatus();
  }, [
    effectiveReadOnly,
    editorRef,
    hasUnsavedChangesRef,
    hydratedMemoIdRef,
    hydratingRef,
    markDirtyStatus,
    memoFieldsRef,
    memoRef,
    persistResourceInsertionDraftRef,
    t,
  ]);

  const uploadMarkdownPasteFiles = useCallback(async (files: File[]) => {
    const targetMemoId = memoRef.current?.id;
    if (!targetMemoId || effectiveReadOnly) return "";
    setImageUploadState("uploading");
    const results = await processFileUploadBatch(files, async (file) => {
      const shouldCompress = SUPPORTED_PASTE_IMAGE_TYPES.has(resolveResourceUploadMimeType(file.name, file.type)) && imageCompressionEnabledRef.current;
      if (!shouldCompress) return file;
      setImageUploadState("compressing");
      const { compressImageForUpload } = await import("@/lib/image-compression");
      return (await compressImageForUpload(file)).file;
    }, async (uploadFile, file) => {
      if (memoRef.current?.id !== targetMemoId) throw new Error("The active note changed during upload");
      setImageUploadState("uploading");
      return uploadEditorResource(targetMemoId, uploadFile, SUPPORTED_PASTE_IMAGE_TYPES.has(resolveResourceUploadMimeType(file.name, file.type)));
    });
    if (results.some((result) => result.status === "fulfilled")) {
      void queryClient.invalidateQueries({ queryKey: ["resources"] });
    }
    const failed = results.some((result) => result.status === "rejected");
    setImageUploadState(failed ? "error" : "idle");
    if (failed) window.setTimeout(() => setImageUploadState("idle"), 2200);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    if (fulfilled.length === 0) return "";
    const { resourceToMarkdown } = await import("@/lib/markdown-resource-paste");
    return fulfilled
      .map((result) => resourceToMarkdown(result.value, result.file.name))
      .join("\n\n");
  }, [effectiveReadOnly, imageCompressionEnabledRef, memoRef, queryClient, uploadEditorResource]);

  return {
    imageUploadState,
    uploadProgressText,
    uploadConfirmedLabel,
    uploadEditorResource,
    insertResourceFiles,
    uploadMarkdownPasteFiles,
    assetLibraryOpen,
    setAssetLibraryOpen,
    openAssetLibraryPicker,
    insertLibraryResources,
  };
};
