import type { DesktopRpcParams, DesktopRpcResponses, TiptapDoc } from "@edgeever/shared";
import { api, ApiRequestError } from "@/lib/api";
import { isDesktopResourceRuntime, mapMarkdownResourceUrls, mapTiptapResourceUrls, toApiResourceUrl } from "@/lib/desktop-resources";
import { readEmergencyDraft } from "@/lib/emergency-draft";

export type StagedResourceRewrite = { memoId: string; placeholder: string; url: string };

export const STAGED_UPLOAD_PROGRESS_EVENT = "edgeever:staged-upload-progress";

export type StagedUploadProgress = {
  stagedId: string;
  filename: string;
  uploadedBytes: number;
  totalBytes: number;
  phase: "uploading" | "completing" | "confirmed" | "error";
};

let latestStagedUploadProgress: StagedUploadProgress | null = null;

export const getLatestStagedUploadProgress = () => latestStagedUploadProgress;

const emitStagedUploadProgress = (progress: StagedUploadProgress | null) => {
  latestStagedUploadProgress = progress;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STAGED_UPLOAD_PROGRESS_EVENT, { detail: progress }));
  }
};

const request = async <M extends keyof DesktopRpcResponses>(method: M, params: DesktopRpcParams[M]) => {
  const bridge = window.edgeeverDesktop;
  if (!bridge?.isAvailable) throw new Error("EdgeEver desktop bridge is unavailable");
  return bridge.sidecarRequest<DesktopRpcResponses[M]>(method, params);
};

const STAGED_RESOURCE_ID_CHARACTER = /[A-Za-z0-9_-]/;

const stringReferencesStagedResource = (value: string, placeholder: string) => {
  let index = value.indexOf(placeholder);
  while (index >= 0) {
    const nextCharacter = value[index + placeholder.length];
    if (!nextCharacter || !STAGED_RESOURCE_ID_CHARACTER.test(nextCharacter)) return true;
    index = value.indexOf(placeholder, index + placeholder.length);
  }
  return false;
};

const valueReferencesStagedResource = (value: unknown, placeholder: string): boolean => {
  if (typeof value === "string") return stringReferencesStagedResource(value, placeholder);
  if (Array.isArray(value)) return value.some((item) => valueReferencesStagedResource(item, placeholder));
  if (value && typeof value === "object") {
    return Object.values(value).some((item) => valueReferencesStagedResource(item, placeholder));
  }
  return false;
};

export const isStagedResourceReferenced = (payloads: unknown[], stagedId: string) => {
  const placeholder = `edgeever-staged://${stagedId}`;
  return payloads.some((payload) => valueReferencesStagedResource(payload, placeholder));
};

export const ORPHAN_STAGED_GRACE_MS = 30_000;

export const stagedResourceCreatedAtMs = (item: { id: string; createdAt?: number }): number | null => {
  if (typeof item.createdAt === "number" && Number.isFinite(item.createdAt)) {
    return item.createdAt;
  }
  const match = /^stage_(\d{10,})_/.exec(item.id);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
};

export const stagedIdsReferencedByLocalMemos = async (
  rewrites: Array<Pick<StagedResourceRewrite, "memoId" | "placeholder">>,
  options?: { treatMissingMemoAsUnreferenced?: boolean },
) => {
  const referenced = new Set<string>();
  for (const rewrite of rewrites) {
    const stagedId = rewrite.placeholder.startsWith("edgeever-staged://")
      ? rewrite.placeholder.slice("edgeever-staged://".length)
      : rewrite.placeholder;
    try {
      const local = await request("memo.get", { memoId: rewrite.memoId, includeDeleted: true });
      if (isStagedResourceReferenced([local.memo.contentJson, local.memo.contentMarkdown], stagedId)) {
        referenced.add(stagedId);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!(options?.treatMissingMemoAsUnreferenced && /not found|memo_not_found/i.test(message))) {
        referenced.add(stagedId);
      }
    }
  }
  return referenced;
};

export const stagedIdsReferencedByUnsavedContent = (
  rewrites: Array<Pick<StagedResourceRewrite, "placeholder">>,
  values: unknown[],
) => new Set(rewrites
  .filter((rewrite) => isStagedResourceReferenced(values, rewrite.placeholder.slice("edgeever-staged://".length)))
  .map((rewrite) => rewrite.placeholder.slice("edgeever-staged://".length)));

export const stagedIdsReferencedByRenderer = async (rewrites: Array<Pick<StagedResourceRewrite, "memoId" | "placeholder">>) => {
  if (rewrites.length === 0) return new Set<string>();
  const memoIds = [...new Set(rewrites.map((rewrite) => rewrite.memoId))];
  try {
    const { localDb } = await import("@/lib/local-db");
    const [drafts, queued] = await Promise.all([
      localDb.drafts.bulkGet(memoIds),
      localDb.syncQueue.where("memoId").anyOf(memoIds).toArray(),
    ]);
    const visibleSources = typeof document === "undefined" ? [] : [
      ...Array.from(document.querySelectorAll("[src], [href]"), (element) => (
        element.getAttribute("src") ?? element.getAttribute("href")
      )),
      ...Array.from(document.querySelectorAll("textarea"), (element) => element.value),
    ];
    return stagedIdsReferencedByUnsavedContent(rewrites, [
      ...drafts,
      ...queued.map((item) => item.payload),
      ...memoIds.map((memoId) => readEmergencyDraft(memoId)),
      ...visibleSources,
    ]);
  } catch {
    // If drafts cannot be inspected, keep the bytes until a later sync can
    // prove that no editor can save the old staged URL again.
    return new Set(rewrites.map((rewrite) => rewrite.placeholder.slice("edgeever-staged://".length)));
  }
};

export const remapStagedResourceMemoIds = async (memoIdMappings: ReadonlyMap<string, string>) => {
  if (memoIdMappings.size === 0) return;
  // Keep sync compatible with a renderer hot-reload or an older native shell
  // that does not expose the new remapping IPC yet.
  await window.edgeeverDesktop?.remapStagedResourceMemoIds?.([...memoIdMappings]);
};

export const rewriteStagedResource = (value: unknown, rewrites: StagedResourceRewrite[]): unknown => {
  if (typeof value === "string") {
    return rewrites.reduce((current, rewrite) => current.split(rewrite.placeholder).join(rewrite.url), value);
  }
  if (Array.isArray(value)) return value.map((item) => rewriteStagedResource(item, rewrites));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewriteStagedResource(item, rewrites)]));
  }
  return value;
};

export const normalizeDesktopMemoPayload = (payload: Record<string, unknown>): Record<string, unknown> => ({
  ...payload,
  contentJson: payload.contentJson && typeof payload.contentJson === "object"
    ? mapTiptapResourceUrls(payload.contentJson as TiptapDoc, toApiResourceUrl)
    : payload.contentJson,
  contentMarkdown: typeof payload.contentMarkdown === "string"
    ? mapMarkdownResourceUrls(payload.contentMarkdown, toApiResourceUrl)
    : payload.contentMarkdown,
});

export const patchCreatedMemoResources = async (rewrites: StagedResourceRewrite[]) => {
  const memoIds = [...new Set(rewrites.map((rewrite) => rewrite.memoId))];
  if (memoIds.length === 0) return;

  const pending = await request("sync.outbox.list", { limit: 200 });
  const pendingUpdates = new Set(
    pending.items
      .filter((item) => item.kind === "memo.update")
      .map((item) => String(item.payload.memoId ?? item.entityId)),
  );

  for (const memoId of memoIds) {
    // A queued edit will carry the rewritten URLs through syncOutbox. Patching
    // here as well would advance the revision and turn that edit into a false
    // conflict, so only patch creates that have no later local edit.
    if (pendingUpdates.has(memoId)) continue;

    const remote = await api.getMemo(memoId, { includeDeleted: true });
    const memoRewrites = rewrites.filter((rewrite) => rewrite.memoId === memoId);
    const contentJson = rewriteStagedResource(remote.memo.contentJson, memoRewrites) as TiptapDoc;
    const contentMarkdown = rewriteStagedResource(remote.memo.contentMarkdown, memoRewrites);
    if (JSON.stringify(contentJson) === JSON.stringify(remote.memo.contentJson) && contentMarkdown === remote.memo.contentMarkdown) continue;

    const editSession = (await api.createMemoEditSession(memoId)).editSession;
    const updated = await api.updateMemo(memoId, {
      expectedRevision: editSession.baseRevision,
      expectedContentHash: editSession.baseContentHash,
      editSessionId: editSession.id,
      contentJson,
      contentMarkdown: typeof contentMarkdown === "string" ? contentMarkdown : undefined,
      title: remote.memo.title ?? "",
      tags: remote.memo.tags,
    });
    await request("sync.apply", {
      changes: [{ entityType: "memo", operation: "upsert", entityId: updated.memo.id, memo: updated.memo, notebook: null }],
    });
  }
};

export const syncStagedResources = async (memoIdMappings: Map<string, string>) => {
  if (!isDesktopResourceRuntime() || (typeof navigator !== "undefined" && !navigator.onLine)) return { attempted: 0, synced: 0, failed: 0, rewrites: [] as StagedResourceRewrite[], cleanupRewrites: [] as StagedResourceRewrite[], stagedIds: [] as string[] };
  const bridge = window.edgeeverDesktop!;
  const [staged, aliases] = await Promise.all([
    bridge.listStagedResources(),
    bridge.listStagedResourceAliases?.() ?? Promise.resolve([]),
  ]);
  const aliasesById = new Map(aliases.map((item) => [item.id, item]));
  const [pending, allOutbox] = await Promise.all([
    request("sync.outbox.list", { limit: 200 }),
    request("sync.outbox.list", { limit: 200, includeConflicts: true }),
  ]);
  const pendingPayloads = pending.items.map((item) => item.payload);
  const allOutboxPayloads = allOutbox.items.map((item) => item.payload);
  let synced = 0;
  let failed = 0;
  const rewrites: StagedResourceRewrite[] = aliases.map((item) => ({
    memoId: item.memoId,
    placeholder: `edgeever-staged://${item.id}`,
    url: `/api/v1/resources/${encodeURIComponent(item.resourceId)}/blob`,
  }));
  const cleanupRewrites: StagedResourceRewrite[] = [];
  const stagedIds: string[] = [];
  const orphanCandidates: Array<{ id: string; memoId: string }> = [];
  const now = Date.now();
  for (const item of staged) {
    const existingAlias = aliasesById.get(item.id);
    if (existingAlias) {
      cleanupRewrites.push(rewrites.find((rewrite) => rewrite.placeholder === `edgeever-staged://${item.id}`)!);
      stagedIds.push(item.id);
      continue;
    }
    // An image can finish staging before the editor's debounced local save
    // has queued the memo update that references it. Uploading and deleting
    // the staged file in that gap leaves the memo with an unrecoverable
    // edgeever-staged:// URL. Keep it durable until an outbox payload proves
    // that the note content containing the placeholder has been saved, or
    // reclaim it once the grace period passes and no note/draft references it.
    if (!isStagedResourceReferenced(pendingPayloads, item.id)) {
      if (!isStagedResourceReferenced(allOutboxPayloads, item.id)) {
        const createdAtMs = stagedResourceCreatedAtMs(item);
        if (createdAtMs !== null && now - createdAtMs >= ORPHAN_STAGED_GRACE_MS) {
          orphanCandidates.push({ id: item.id, memoId: item.memoId });
        }
      }
      continue;
    }
    let activeSession = item.uploadSession ?? null;
    let persistSessionWrite = Promise.resolve();
    const queueSessionPersist = (
      nextSession: { uploadId: string; resourceId: string; uploadedBytes: number; byteSize: number } | null,
    ) => {
      activeSession = nextSession;
      if (!bridge.recordStagedResourceUploadSession) return;
      persistSessionWrite = persistSessionWrite
        .then(() => bridge.recordStagedResourceUploadSession!(item.id, nextSession))
        .then(() => undefined)
        .catch(() => undefined);
    };
    emitStagedUploadProgress({
      stagedId: item.id,
      filename: item.name,
      uploadedBytes: activeSession?.uploadedBytes ?? 0,
      totalBytes: item.size,
      phase: "uploading",
    });
    try {
      const memoId = memoIdMappings.get(item.memoId) ?? item.memoId;
      const uploaded = await api.uploadMemoResourceParts(memoId, {
        filename: item.name,
        mimeType: item.type,
        byteSize: item.size,
        sourceModifiedAt: item.sourceModifiedAt ?? null,
        uploadId: activeSession?.uploadId,
        resourceId: activeSession?.resourceId,
        recoverCompleted: true,
        onUploadCreated: async (upload) => {
          queueSessionPersist({
            uploadId: upload.id,
            resourceId: upload.resourceId,
            uploadedBytes: 0,
            byteSize: item.size,
          });
          await persistSessionWrite;
        },
        onPartUploaded: (uploadedBytes) => {
          emitStagedUploadProgress({
            stagedId: item.id,
            filename: item.name,
            uploadedBytes,
            totalBytes: item.size,
            phase: "uploading",
          });
          if (activeSession) {
            queueSessionPersist({
              ...activeSession,
              uploadedBytes,
            });
          }
        },
        onCompleting: () => {
          emitStagedUploadProgress({
            stagedId: item.id,
            filename: item.name,
            uploadedBytes: item.size,
            totalBytes: item.size,
            phase: "completing",
          });
        },
        readPart: async (start, end) => new Blob([
          await window.edgeeverDesktop!.readStagedResourcePart(item.id, start, end - start),
        ], { type: item.type }),
      });
      await persistSessionWrite;
      await window.edgeeverDesktop!.sidecarRequest("resource.cache", { resource: uploaded.resource });
      if (!bridge.recordStagedResourceAlias) throw new Error("Staged resource alias bridge is unavailable");
      await bridge.recordStagedResourceAlias(item.id, uploaded.resource.url);
      emitStagedUploadProgress({
        stagedId: item.id,
        filename: item.name,
        uploadedBytes: item.size,
        totalBytes: item.size,
        phase: "confirmed",
      });
      const rewrite = { memoId, placeholder: `edgeever-staged://${item.id}`, url: uploaded.resource.url };
      rewrites.push(rewrite);
      cleanupRewrites.push(rewrite);
      stagedIds.push(item.id);
      synced += 1;
    } catch (error) {
      if (
        error instanceof ApiRequestError
        && error.status >= 400
        && error.status < 500
        && error.status !== 408
        && error.status !== 429
      ) {
        queueSessionPersist(null);
      }
      await persistSessionWrite;
      emitStagedUploadProgress({
        stagedId: item.id,
        filename: item.name,
        uploadedBytes: activeSession?.uploadedBytes ?? 0,
        totalBytes: item.size,
        phase: "error",
      });
      failed += 1;
    }
  }
  try {
    await patchCreatedMemoResources(cleanupRewrites);
  } catch {
    // Keep the staged files and rewritten outbox payloads recoverable. A later
    // sync can retry the remote patch without losing the local attachment.
    failed += cleanupRewrites.length > 0 ? 1 : 0;
  }
  if (orphanCandidates.length > 0) {
    const orphanRewrites = orphanCandidates.map((candidate) => ({
      memoId: memoIdMappings.get(candidate.memoId) ?? candidate.memoId,
      placeholder: `edgeever-staged://${candidate.id}`,
    }));
    const [localRefs, rendererRefs] = await Promise.all([
      stagedIdsReferencedByLocalMemos(orphanRewrites, { treatMissingMemoAsUnreferenced: true }),
      stagedIdsReferencedByRenderer(orphanRewrites),
    ]);
    const staleIds = orphanCandidates
      .map((candidate) => candidate.id)
      .filter((id) => !localRefs.has(id) && !rendererRefs.has(id));
    if (staleIds.length > 0) {
      await removeSyncedStagedResources(staleIds);
    }
  }
  return { attempted: staged.length, synced, failed, rewrites, cleanupRewrites, stagedIds };
};

export const removeSyncedStagedResources = async (stagedIds: string[]) => {
  for (const id of stagedIds) {
    try {
      await window.edgeeverDesktop!.removeStagedResource(id);
    } catch {
      // The uploaded resource and the local memo are already durable; a later
      // pass can remove this harmless orphan from the staging directory.
    }
  }
};
