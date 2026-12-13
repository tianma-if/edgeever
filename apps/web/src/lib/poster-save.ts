import {
  markdownToDoc,
  posterFallbackMarkdown,
  parsePosterDocument,
  PosterDocumentSchema,
  serializePosterDocument,
  type MemoDetail,
  type PosterDocument,
} from "@edgeever/shared";
import type { EdgeEverRepository } from "./repository";

export const POSTER_PREVIEW_MAX_BYTES = 4 * 1024 * 1024;
export const POSTER_PREVIEW_MAX_DIMENSIONS = [1920, 1600, 1280, 960, 640] as const;

export type PosterDraft = {
  title: string;
  document: PosterDocument;
  baseHash: string;
  baseContent?: string | null;
  tagsText?: string;
};

export type PosterDraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const posterDraftStorageKey = (memoId: string) => `edgeever:poster-draft:${memoId}`;

export const posterArtworkSnapshot = (document: PosterDocument) =>
  JSON.stringify({ ...document, previewResourceId: undefined });

export const posterDraftSnapshot = (title: string, document: PosterDocument) =>
  JSON.stringify([title, posterArtworkSnapshot(document)]);

export const posterDraftDiffersFromMemo = (
  draft: Pick<PosterDraft, "title" | "document" | "tagsText">,
  memo: Pick<MemoDetail, "title" | "tags">,
  initial: PosterDocument,
) =>
  posterDraftSnapshot(draft.title, draft.document) !== posterDraftSnapshot(memo.title ?? "", initial) ||
  (typeof draft.tagsText === "string" && draft.tagsText !== memo.tags.join(", "));

export const readPosterDraft = (storage: PosterDraftStorage | null | undefined, memoId: string): PosterDraft | null => {
  if (!storage) return null;
  const raw = storage.getItem(posterDraftStorageKey(memoId));
  if (!raw) return null;
  const stored = JSON.parse(raw) as Partial<PosterDraft>;
  const document = PosterDocumentSchema.parse(stored.document);
  if (typeof stored.title !== "string" || typeof stored.baseHash !== "string") return null;
  return {
    title: stored.title,
    document,
    baseHash: stored.baseHash,
    ...(stored.baseContent !== undefined ? { baseContent: stored.baseContent } : {}),
    ...(typeof stored.tagsText === "string" ? { tagsText: stored.tagsText } : {}),
  };
};

export const writePosterDraft = (storage: PosterDraftStorage | null | undefined, memoId: string, draft: PosterDraft) => {
  if (!storage) return;
  storage.setItem(posterDraftStorageKey(memoId), JSON.stringify(draft));
};

export const clearPosterDraft = (storage: PosterDraftStorage | null | undefined, memoId: string) => {
  if (!storage) return;
  try {
    storage.removeItem(posterDraftStorageKey(memoId));
  } catch {
    /* Ignore storage access failures. */
  }
};

export const migratePosterDraft = (
  storage: PosterDraftStorage | null | undefined,
  fromMemoId: string,
  toMemoId: string,
) => {
  if (!storage || !fromMemoId || !toMemoId || fromMemoId === toMemoId) return;
  try {
    const fromKey = posterDraftStorageKey(fromMemoId);
    const toKey = posterDraftStorageKey(toMemoId);
    const raw = storage.getItem(fromKey);
    if (!raw) return;
    if (!storage.getItem(toKey)) {
      storage.setItem(toKey, raw);
    }
    storage.removeItem(fromKey);
  } catch {
    /* Ignore storage migration failures. */
  }
};

export const posterPreviewScale = (document: Pick<PosterDocument, "width" | "height">, maxDimension: number) =>
  Math.min(1, maxDimension / Math.max(1, document.width, document.height));

// Keep standard poster canvases crisp (1:1 up to 1920px on the longest edge)
// while stepping down automatically if a photo-heavy PNG exceeds the 4 MiB budget.
export const renderBoundedPosterPreview = async (
  document: Pick<PosterDocument, "width" | "height">,
  renderAtScale: (scale: number) => Promise<Blob>,
  maxBytes = POSTER_PREVIEW_MAX_BYTES,
) => {
  const tried = new Set<number>();
  let latest: Blob | undefined;
  for (const maxDimension of POSTER_PREVIEW_MAX_DIMENSIONS) {
    const scale = posterPreviewScale(document, maxDimension);
    if (tried.has(scale)) continue;
    tried.add(scale);
    latest = await renderAtScale(scale);
    if (latest.size <= maxBytes) return latest;
  }
  return latest!;
};

export type SavePosterMemoOptions = {
  getLatestMemo?: () => MemoDetail;
  getEditSessionId?: (memo: MemoDetail) => Promise<string>;
};

// Immutable previews keep revision restores and concurrent drafts independent.
// Only artwork changes upload a new, bounded-size preview; metadata edits reuse it.
export const savePosterMemo = async (
  repository: EdgeEverRepository,
  memo: MemoDetail,
  document: PosterDocument,
  title: string,
  editSessionId: string,
  preview?: Blob,
  tags: string[] = memo.tags,
  options?: SavePosterMemoOptions,
) => {
  let previewId: string | undefined;
  let committed = false;
  let activeMemo = options?.getLatestMemo?.() ?? memo;
  try {
    if (preview) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("Reconnect to save the poster preview. Your local draft is preserved.");
      const { resource } = await repository.uploadMemoResource(activeMemo.id, new File([preview], "poster-preview.png", { type: "image/png" }));
      previewId = resource.id;
    }
    activeMemo = options?.getLatestMemo?.() ?? activeMemo;
    const resolvedEditSessionId = options?.getEditSessionId
      ? await options.getEditSessionId(activeMemo)
      : editSessionId;
    const next = { ...document, ...(previewId ? { previewResourceId: previewId } : {}) };
    const result = await repository.updateMemo(activeMemo, {
      expectedRevision: activeMemo.revision,
      expectedContentHash: activeMemo.contentHash,
      editSessionId: resolvedEditSessionId,
      title,
      contentMarkdown: serializePosterDocument(next),
      contentJson: markdownToDoc(posterFallbackMarkdown(next)),
      tags,
    });
    committed = true;
    return { memo: result.memo, document: next };
  } finally {
    if (previewId && !committed) {
      // A storage failure can arrive after a local commit. Keep the attachment
      // unless the current source confirms that it was never referenced.
      const latest = await repository.getMemo(activeMemo.id).catch(() => null);
      if (latest && parsePosterDocument(latest.memo.contentMarkdown)?.previewResourceId !== previewId) {
        await repository.deleteResource(previewId).catch(() => undefined);
      }
    }
  }
};

// Sync acknowledgements can change hashes/previews without changing the artwork.
export const posterMemoContent = (memo: MemoDetail) => {
  const document = parsePosterDocument(memo.contentMarkdown);
  if (!document) return null;
  return JSON.stringify([memo.title ?? "", [...memo.tags].sort(), { ...document, previewResourceId: undefined }]);
};

export const classifyPosterUpdate = (incoming: MemoDetail, base: MemoDetail, dirty: boolean, saving: boolean, previousSaveBase?: MemoDetail | null) => {
  if (saving) return "defer";
  if (incoming.contentHash === base.contentHash && incoming.revision === base.revision) return "ignore";
  // Parent props may still show a pre-remap local memo or an older revision
  // after a local save / sync acknowledgement already advanced the baseline.
  if (incoming.revision < base.revision) return "ignore";
  if (incoming.id !== base.id && incoming.revision === base.revision) return "ignore";
  // Parent props may still show the pre-save memo after the save has completed.
  if (previousSaveBase && incoming.contentHash === previousSaveBase.contentHash && incoming.revision === previousSaveBase.revision) return "ignore";
  const content = posterMemoContent(incoming);
  if (content !== null && content === posterMemoContent(base)) return "rebase";
  return dirty ? "conflict" : "replace";
};

export const canRestorePosterDraft = (draft: { baseHash: string; baseContent?: string | null }, memo: MemoDetail) =>
  draft.baseHash === memo.contentHash || (typeof draft.baseContent === "string" && draft.baseContent === posterMemoContent(memo));
