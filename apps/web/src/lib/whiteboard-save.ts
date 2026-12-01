import {
  markdownToDoc,
  normalizeWhiteboardTexts,
  parseWhiteboardDocument,
  serializeWhiteboardDocument,
  whiteboardFallbackMarkdown,
  type MemoDetail,
  type WhiteboardDocument,
} from "@edgeever/shared";
import type { EdgeEverRepository } from "./repository";

export type SaveWhiteboardOptions = {
  sceneJson?: string;
  previewPng?: Blob | null;
  elementCount?: number;
  texts?: string[];
  tags?: string[];
  offlineMessage?: string;
};

// Immutable scene and preview attachments keep revision restores, concurrent
// drafts, and CacheFirst resource blobs completely independent.
export const saveWhiteboardMemo = async (
  repository: EdgeEverRepository,
  memo: MemoDetail,
  document: WhiteboardDocument,
  title: string,
  editSessionId: string,
  options: SaveWhiteboardOptions = {},
) => {
  const tags = options.tags ?? memo.tags;
  const hasSceneUpload = options.sceneJson !== undefined;
  const hasPreviewUpload = options.previewPng instanceof Blob;
  let uploadedSceneId: string | undefined;
  let uploadedPreviewId: string | undefined;
  let committed = false;

  try {
    if (hasSceneUpload || hasPreviewUpload) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error(
          options.offlineMessage ??
            "Reconnect to save whiteboard files. Your current canvas is preserved.",
        );
      }
      if (options.sceneJson !== undefined) {
        const sceneFile = new File([options.sceneJson], "whiteboard.excalidraw", {
          type: "application/vnd.excalidraw+json",
        });
        const { resource } = await repository.uploadMemoResource(memo.id, sceneFile);
        uploadedSceneId = resource.id;
      }
      if (options.previewPng instanceof Blob) {
        const previewFile = new File([options.previewPng], "whiteboard-preview.png", {
          type: "image/png",
        });
        const { resource } = await repository.uploadMemoResource(memo.id, previewFile);
        uploadedPreviewId = resource.id;
      }
    }

    const next: WhiteboardDocument = {
      ...document,
      ...(uploadedSceneId ? { sceneResourceId: uploadedSceneId } : {}),
      ...(options.previewPng === null
        ? { previewResourceId: undefined }
        : uploadedPreviewId
          ? { previewResourceId: uploadedPreviewId }
          : {}),
      ...(options.elementCount !== undefined ? { elementCount: options.elementCount } : {}),
      ...(options.texts !== undefined ? { texts: normalizeWhiteboardTexts(options.texts) } : {}),
    };

    const result = await repository.updateMemo(memo, {
      expectedRevision: memo.revision,
      expectedContentHash: memo.contentHash,
      editSessionId,
      title,
      contentMarkdown: serializeWhiteboardDocument(next),
      contentJson: markdownToDoc(whiteboardFallbackMarkdown(next)),
      tags,
    });
    committed = true;
    return { memo: result.memo, document: next };
  } finally {
    if (!committed && (uploadedSceneId || uploadedPreviewId)) {
      const latest = await repository.getMemo(memo.id).catch(() => null);
      const latestDoc = latest ? parseWhiteboardDocument(latest.memo.contentMarkdown) : null;
      if (uploadedSceneId && (!latest || latestDoc?.sceneResourceId !== uploadedSceneId)) {
        await repository.deleteResource(uploadedSceneId).catch(() => undefined);
      }
      if (uploadedPreviewId && (!latest || latestDoc?.previewResourceId !== uploadedPreviewId)) {
        await repository.deleteResource(uploadedPreviewId).catch(() => undefined);
      }
    }
  }
};

export const whiteboardMemoContent = (memo: MemoDetail) => {
  const document = parseWhiteboardDocument(memo.contentMarkdown);
  if (!document) return null;
  return JSON.stringify([
    memo.title ?? "",
    [...memo.tags].sort(),
    document.sceneResourceId ?? "",
    document.elementCount ?? 0,
    document.texts ?? [],
  ]);
};

export const classifyWhiteboardUpdate = (
  incoming: MemoDetail,
  base: MemoDetail,
  dirty: boolean,
  saving: boolean,
  previousSaveBase?: MemoDetail | null,
) => {
  if (saving) return "defer";
  if (incoming.contentHash === base.contentHash && incoming.revision === base.revision) {
    return "ignore";
  }
  if (
    previousSaveBase &&
    incoming.contentHash === previousSaveBase.contentHash &&
    incoming.revision === previousSaveBase.revision
  ) {
    return "ignore";
  }
  const content = whiteboardMemoContent(incoming);
  if (content !== null && content === whiteboardMemoContent(base)) return "rebase";
  return dirty ? "conflict" : "replace";
};
