import {
  markdownToDoc,
  normalizeWhiteboardTexts,
  parseWhiteboardDocument,
  serializeWhiteboardDocument,
  whiteboardFallbackMarkdown,
  WHITEBOARD_PREVIEW_FILENAME,
  WHITEBOARD_SCENE_FILENAME,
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
  getLatestMemo?: () => MemoDetail;
  getEditSessionId?: (memo: MemoDetail) => Promise<string>;
};

export type WhiteboardLocalDraft = {
  memoId: string;
  sceneJson: string;
  title: string;
  tagsText: string;
  elementCount: number;
  texts: string[];
  fingerprint: string;
  baseSceneResourceId?: string;
  updatedAt: string;
};

export type CompletedWhiteboardSave = {
  memo: MemoDetail;
  document: WhiteboardDocument;
  sceneJson?: string;
};

type PendingWhiteboardSaveEntry = {
  memoId: string;
  promise: Promise<CompletedWhiteboardSave | null>;
};

const pendingWhiteboardSaves = new Map<string, PendingWhiteboardSaveEntry>();

export const registerPendingWhiteboardSave = (
  memoId: string,
  promise: Promise<CompletedWhiteboardSave | null>,
) => {
  const entry: PendingWhiteboardSaveEntry = { memoId, promise };
  pendingWhiteboardSaves.set(memoId, entry);
  void promise.finally(() => {
    if (pendingWhiteboardSaves.get(entry.memoId) === entry) {
      pendingWhiteboardSaves.delete(entry.memoId);
    }
  });
  return entry;
};

export const getPendingWhiteboardSave = (
  memoId: string,
): Promise<CompletedWhiteboardSave | null> | null =>
  pendingWhiteboardSaves.get(memoId)?.promise ?? null;

export const remapPendingWhiteboardSave = (
  previousMemoId: string,
  nextMemoId: string,
) => {
  if (!previousMemoId || !nextMemoId || previousMemoId === nextMemoId) return;
  const entry = pendingWhiteboardSaves.get(previousMemoId);
  if (!entry) return;
  pendingWhiteboardSaves.delete(previousMemoId);
  entry.memoId = nextMemoId;
  pendingWhiteboardSaves.set(nextMemoId, entry);
};

export const getWhiteboardDraftStorage = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

const WHITEBOARD_DRAFT_PREFIX = "edgeever:whiteboard-draft:";

export const whiteboardDraftStorageKey = (memoId: string) => `${WHITEBOARD_DRAFT_PREFIX}${memoId}`;

export const readWhiteboardDraft = (
  storage: Pick<Storage, "getItem"> | null | undefined,
  memoId: string,
): WhiteboardLocalDraft | null => {
  if (!storage || !memoId) return null;
  try {
    const raw = storage.getItem(whiteboardDraftStorageKey(memoId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WhiteboardLocalDraft> | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.sceneJson !== "string" ||
      !parsed.sceneJson ||
      typeof parsed.title !== "string" ||
      typeof parsed.tagsText !== "string" ||
      typeof parsed.fingerprint !== "string" ||
      !parsed.fingerprint
    ) {
      return null;
    }
    return {
      memoId: typeof parsed.memoId === "string" && parsed.memoId ? parsed.memoId : memoId,
      sceneJson: parsed.sceneJson,
      title: parsed.title,
      tagsText: parsed.tagsText,
      elementCount: typeof parsed.elementCount === "number" && Number.isFinite(parsed.elementCount) ? parsed.elementCount : 0,
      texts: Array.isArray(parsed.texts) ? parsed.texts.filter((item): item is string => typeof item === "string") : [],
      fingerprint: parsed.fingerprint,
      ...(typeof parsed.baseSceneResourceId === "string" && parsed.baseSceneResourceId
        ? { baseSceneResourceId: parsed.baseSceneResourceId }
        : {}),
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
};

export const writeWhiteboardDraft = (
  storage: Pick<Storage, "setItem"> | null | undefined,
  draft: WhiteboardLocalDraft,
): boolean => {
  if (!storage || !draft.memoId) return false;
  try {
    storage.setItem(whiteboardDraftStorageKey(draft.memoId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
};

export const clearWhiteboardDraft = (
  storage: Pick<Storage, "getItem" | "removeItem"> | null | undefined,
  memoId: string,
  expected?: { fingerprint?: string | null; title?: string; tagsText?: string },
) => {
  if (!storage || !memoId) return;
  try {
    if (expected) {
      const current = readWhiteboardDraft(storage, memoId);
      if (!current) return;
      if (expected.fingerprint && current.fingerprint !== expected.fingerprint) return;
      if (expected.title !== undefined && current.title !== expected.title) return;
      if (expected.tagsText !== undefined && current.tagsText !== expected.tagsText) return;
    }
    storage.removeItem(whiteboardDraftStorageKey(memoId));
  } catch {
    // Ignore restricted storage contexts.
  }
};

export const migrateWhiteboardDraft = (
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null | undefined,
  previousMemoId: string,
  nextMemoId: string,
) => {
  if (!storage || !previousMemoId || !nextMemoId || previousMemoId === nextMemoId) return;
  const existing = readWhiteboardDraft(storage, previousMemoId);
  if (!existing) return;
  if (writeWhiteboardDraft(storage, { ...existing, memoId: nextMemoId })) {
    clearWhiteboardDraft(storage, previousMemoId);
  }
};

export const shouldRestoreWhiteboardDraft = (
  draft: WhiteboardLocalDraft,
  document: WhiteboardDocument | null | undefined,
) => Boolean(draft.sceneJson && (draft.baseSceneResourceId ?? "") === (document?.sceneResourceId ?? ""));

export const shouldUploadWhiteboardScene = ({
  hasSceneChange,
  existingSceneResourceId,
  nonDeletedCount,
  fileCount,
  sceneJson,
  lastSavedSceneJson,
}: {
  hasSceneChange: boolean;
  existingSceneResourceId?: string | null;
  nonDeletedCount: number;
  fileCount: number;
  sceneJson?: string | null;
  lastSavedSceneJson?: string | null;
}) => {
  if (!hasSceneChange) return false;
  if (!existingSceneResourceId && nonDeletedCount === 0 && fileCount === 0) return false;
  if (sceneJson != null && lastSavedSceneJson != null && sceneJson === lastSavedSceneJson) return false;
  return true;
};

export const shouldScheduleWhiteboardAutoSave = ({
  editable,
  dirty,
  saving,
  hasConflict,
  hasError,
}: {
  editable: boolean;
  dirty: boolean;
  saving: boolean;
  hasConflict: boolean;
  hasError: boolean;
}) => editable && dirty && !saving && !hasConflict && !hasError;

/** Reject empty, HTML redirect, or non-Excalidraw blobs before Excalidraw throws a generic error. */
export const validateWhiteboardSceneBlob = async (blob: Blob, fallbackMessage: string) => {
  if (blob.size === 0) throw new Error(fallbackMessage);
  const mime = blob.type.toLowerCase();
  if (mime.startsWith("image/png") || mime.startsWith("image/svg+xml")) {
    return blob;
  }
  if (mime.includes("text/html")) {
    throw new Error(fallbackMessage);
  }
  const text = (await blob.text()).trim();
  if (!text || text.startsWith("<")) {
    throw new Error(fallbackMessage);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(fallbackMessage);
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error(fallbackMessage);
  }
  const record = parsed as { type?: unknown; error?: { message?: unknown } };
  if (record.type !== "excalidraw") {
    const apiMessage = typeof record.error?.message === "string" ? record.error.message.trim() : "";
    throw new Error(apiMessage || fallbackMessage);
  }
  return blob;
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
    const uploadTargetMemo = options.getLatestMemo?.() ?? memo;
    if (hasSceneUpload || hasPreviewUpload) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error(
          options.offlineMessage ??
            "Reconnect to save whiteboard files. Your current canvas is preserved.",
        );
      }
      if (options.sceneJson !== undefined) {
        const sceneFile = new File([options.sceneJson], WHITEBOARD_SCENE_FILENAME, {
          type: "application/vnd.excalidraw+json",
        });
        const { resource } = await repository.uploadMemoResource(uploadTargetMemo.id, sceneFile);
        uploadedSceneId = resource.id;
      }
      if (options.previewPng instanceof Blob) {
        const previewFile = new File([options.previewPng], WHITEBOARD_PREVIEW_FILENAME, {
          type: "image/png",
        });
        const { resource } = await repository.uploadMemoResource(uploadTargetMemo.id, previewFile);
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

    const commitBase = options.getLatestMemo?.() ?? uploadTargetMemo;
    const commitSessionId =
      commitBase.id !== memo.id ||
      commitBase.revision !== memo.revision ||
      commitBase.contentHash !== memo.contentHash
        ? await (options.getEditSessionId?.(commitBase) ?? Promise.resolve(editSessionId))
        : editSessionId;

    const result = await repository.updateMemo(commitBase, {
      expectedRevision: commitBase.revision,
      expectedContentHash: commitBase.contentHash,
      editSessionId: commitSessionId,
      title,
      contentMarkdown: serializeWhiteboardDocument(next),
      contentJson: markdownToDoc(whiteboardFallbackMarkdown(next)),
      tags,
    });
    committed = true;
    return { memo: result.memo, document: next };
  } finally {
    if (!committed && (uploadedSceneId || uploadedPreviewId)) {
      const targetId = (options.getLatestMemo?.() ?? memo).id;
      const latest = await repository.getMemo(targetId).catch(() => null);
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
