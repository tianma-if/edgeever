import { summarizeResources } from "@/lib/resource-summary-cache";
import {
  classifyAssetCategory,
  getNotebookDescendantIds,
  hasWhiteboardDocumentMarker,
  isEditableTextResource,
  isEmbeddedCanvasInternalResourceFilename,
  isWhiteboardInternalResourceFilename,
  listEmbeddedCanvasResourceIds,
  markdownToDoc,
  type MemoRevision,
  type MemoTemplate,
  type Notebook,
  type NotebookUpdateInput,
  type ResourceListItem,
} from "@edgeever/shared";
import { localDb, type LocalNotebook, type LocalResource, type LocalRevision } from "@/lib/local-db";
import { cacheLocalResourceBytes, localResourceUrl, removeCachedLocalResourceBytes } from "@/lib/local-resource-cache";
import { NotebookNotEmptyError, notebooksBlockedByPendingDeletes } from "@/lib/notebook-delete";
import { createClientUuid } from "@/lib/client-id";
import { getLocalActionQueueId } from "@/lib/sync-queue";

export const listLocalNotebooks = async (scope: string): Promise<{ notebooks: Notebook[] }> => {
  const createKeyPrefix = getLocalActionQueueId(scope, "notebook.create", "");
  const [notebooks, pendingCreateKeys, memos] = await localDb.transaction(
    "r", [localDb.notebooks, localDb.syncQueue, localDb.memos], () => Promise.all([
      localDb.notebooks.where("scope").equals(scope).toArray(),
      localDb.syncQueue.where(":id").startsWith(createKeyPrefix).primaryKeys(),
      localDb.memos.where("scope").equals(scope).toArray(),
    ]),
  );
  const pendingCreateIds = new Set(pendingCreateKeys.map((key) => key.slice(createKeyPrefix.length)));
  const activeMemos = memos.filter((memo) => !memo.isDeleted);
  const counts = new Map<string, { count: number; last: string | null }>();

  for (const memo of activeMemos) {
    const current = counts.get(memo.notebookId) ?? { count: 0, last: null };
    current.count += 1;
    if (!current.last || memo.updatedAt > current.last) current.last = memo.updatedAt;
    counts.set(memo.notebookId, current);
  }

  return {
    notebooks: notebooks
      .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name))
      .map(({ scope: _scope, ...notebook }) => ({
        ...notebook,
        pendingCreation: pendingCreateIds.has(notebook.id),
        memoCount: counts.get(notebook.id)?.count ?? 0,
        lastMemoUpdatedAt: counts.get(notebook.id)?.last ?? null,
      })),
  };
};

export const putLocalNotebook = async (scope: string, notebook: Notebook) => {
  await localDb.notebooks.put({ ...notebook, scope });
};

export const getLocalNotebook = async (scope: string, notebookId: string) => {
  const notebook = await localDb.notebooks.get([scope, notebookId]);
  if (!notebook) return null;
  const { scope: _scope, ...result } = notebook;
  return result;
};

export const updateLocalNotebook = async (scope: string, notebookId: string, input: NotebookUpdateInput) => {
  const notebook = await getLocalNotebook(scope, notebookId);
  if (!notebook) return null;
  const updated = { ...notebook, ...input };
  if (Object.keys(input).some((key) => key !== "hiddenFromAllNotes")) updated.updatedAt = new Date().toISOString();
  await putLocalNotebook(scope, updated);
  return updated;
};

export const deleteLocalNotebook = async (scope: string, notebookId: string) => {
  const notebook = await getLocalNotebook(scope, notebookId);
  if (!notebook) return false;
  await localDb.notebooks.delete([scope, notebookId]);
  return true;
};

export const isProtectedInboxNotebook = (notebook: Pick<Notebook, "id" | "slug">) =>
  notebook.slug === "inbox" || notebook.id === "nb_inbox" || notebook.id.endsWith("_inbox");

// Return IDs leaves-first for queued empty-notebook deletes on older servers.
export const deleteLocalNotebookTree = async (scope: string, notebookId: string, includeNotes = false) => {
  const notebooks = await localDb.notebooks.where("scope").equals(scope).toArray();
  const ids = getNotebookDescendantIds(notebooks, notebookId);
  const idSet = new Set(ids);
  if (notebooks.some((notebook) => idSet.has(notebook.id) && isProtectedInboxNotebook(notebook))) {
    throw new Error("inbox_not_deletable");
  }
  const activeMemos = localDb.memos.where("notebookId").anyOf(ids)
    .filter((memo) => memo.scope === scope && !memo.isDeleted);
  if (includeNotes) {
    const now = new Date().toISOString();
    await activeMemos.modify((memo) => {
      memo.isDeleted = true;
      memo.deletedAt = now;
      memo.updatedAt = now;
    });
  } else if (await activeMemos.first()) {
    throw new NotebookNotEmptyError();
  }
  await localDb.notebooks.bulkDelete(ids.map((id) => [scope, id]));
  return [...ids].reverse();
};

export const readNotebookSyncGuards = async (scope: string) => {
  const items = (await localDb.syncQueue.where("status").anyOf("pending", "syncing", "error").toArray())
    .filter((item) => item.scope === scope);
  const pendingDeleteIds = new Set<string>();
  const pendingCreateIds = new Set<string>();
  const pendingUpdateIds = new Set<string>();
  for (const item of items) {
    if (item.kind === "notebook.update") pendingUpdateIds.add(item.memoId);
    if (item.kind === "notebook.create") {
      pendingCreateIds.add(item.memoId);
      const temporaryId = (item.payload as { temporaryId?: unknown }).temporaryId;
      if (typeof temporaryId === "string" && temporaryId.length > 0) pendingCreateIds.add(temporaryId);
    }
    if ((item.kind !== "notebook.delete" && item.kind !== "notebook.trash")
      || (item.status !== "pending" && item.status !== "syncing")) continue;
    const payload = item.payload as { notebookId?: unknown; notebookIds?: unknown };
    if (typeof payload.notebookId === "string") pendingDeleteIds.add(payload.notebookId);
    if (Array.isArray(payload.notebookIds)) {
      for (const id of payload.notebookIds) {
        if (typeof id === "string" && id.length > 0) pendingDeleteIds.add(id);
      }
    }
    if (item.memoId) pendingDeleteIds.add(item.memoId);
  }
  return { pendingDeleteIds, pendingCreateIds, pendingUpdateIds };
};

export const reconcileLocalNotebooks = async (
  scope: string,
  remoteNotebooks: Notebook[],
  pendingDeleteIds: ReadonlySet<string>,
  pendingCreateIds: ReadonlySet<string>,
  pendingUpdateIds: ReadonlySet<string>,
) => {
  const blocked = notebooksBlockedByPendingDeletes(remoteNotebooks, pendingDeleteIds);
  const remoteIds = new Set(remoteNotebooks.map((notebook) => notebook.id));
  const keep = (notebook: { id: string }) => {
    if (pendingDeleteIds.has(notebook.id) || blocked.has(notebook.id)) return false;
    if (remoteIds.has(notebook.id)) return true;
    return pendingCreateIds.has(notebook.id) || notebook.id.startsWith("local_");
  };

  return localDb.transaction("rw", localDb.notebooks, async () => {
    const local = await localDb.notebooks.where("scope").equals(scope).toArray();
    const localById = new Map(local.map((notebook) => [notebook.id, notebook]));
    let changed = false;
    for (const notebook of local) {
      if (keep(notebook)) continue;
      await localDb.notebooks.delete([scope, notebook.id]);
      changed = true;
    }
    for (const notebook of remoteNotebooks) {
      if (!keep(notebook)) continue;
      const current = localById.get(notebook.id);
      const incoming = { ...notebook, scope };
      if (current && (pendingUpdateIds.has(notebook.id)
        || (Object.keys({ ...current, ...incoming }) as (keyof LocalNotebook)[]).every((key) => current[key] === incoming[key]))) continue;
      await localDb.notebooks.put(incoming);
      changed = true;
    }
    return changed;
  });
};

export const createLocalNotebook = async (scope: string, input: { name: string; parentId?: string | null }) => {
  const now = new Date().toISOString();
  const notebook: Notebook = {
    id: `local_${createClientUuid()}`,
    parentId: input.parentId ?? null,
    name: input.name.trim(),
    slug: null,
    icon: null,
    color: null,
    sortOrder: 0,
    memoCount: 0,
    lastMemoUpdatedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await putLocalNotebook(scope, notebook);
  return notebook;
};

export const listLocalMemoRevisions = async (scope: string, memoId: string): Promise<{ revisions: MemoRevision[] }> => {
  const revisions = await localDb.revisions.where("scope").equals(scope).toArray();
  return {
    revisions: revisions
      .filter((revision) => revision.memoId === memoId)
      .sort((left, right) => right.revision - left.revision || right.createdAt.localeCompare(left.createdAt))
      .map(({ scope: _scope, ...revision }) => revision),
  };
};

export const getLocalMemoRevision = async (scope: string, memoId: string, revisionId: string) => {
  const revision = await localDb.revisions.get([scope, revisionId]);
  if (!revision || revision.memoId !== memoId) return null;
  const { scope: _scope, ...result } = revision;
  return result;
};

export const putLocalMemoRevisions = async (scope: string, revisions: MemoRevision[]) => {
  await localDb.revisions.bulkPut(revisions.map((revision): LocalRevision => ({ ...revision, scope })));
};

export const getLocalResource = async (scope: string, resourceId: string): Promise<ResourceListItem | null> => {
  const stored = await localDb.resources.get([scope, resourceId]);
  if (!stored) return null;
  const { scope: _scope, ...resource } = stored;
  return resource;
};

export const listLocalResources = async (scope: string): Promise<{ resources: ResourceListItem[]; summary: ReturnType<typeof summarizeResources> }> => {
  const stored = await localDb.resources.where("scope").equals(scope).sortBy("updatedAt");
  const rawResources = stored.reverse().map(({ scope: _scope, ...resource }) => resource);
  const candidateMemoIds = [...new Set(
    rawResources
      .flatMap((resource) => resource.memoId && (
        isWhiteboardInternalResourceFilename(resource.filename)
        || isEmbeddedCanvasInternalResourceFilename(resource.filename)
      ) ? [resource.memoId] : []),
  )];
  const whiteboardMemoIds = new Set<string>();
  const embeddedCanvasMemoIds = new Set<string>();
  if (candidateMemoIds.length > 0) {
    const memos = await localDb.memos.bulkGet(candidateMemoIds.map((id) => [scope, id]));
    for (const memo of memos) {
      if (memo && (memo.whiteboard || hasWhiteboardDocumentMarker(memo.contentMarkdown))) {
        whiteboardMemoIds.add(memo.id);
      }
      if (memo && listEmbeddedCanvasResourceIds(memo.contentJson).length > 0) {
        embeddedCanvasMemoIds.add(memo.id);
      }
    }
  }
  const resources = whiteboardMemoIds.size > 0 || embeddedCanvasMemoIds.size > 0
    ? rawResources.filter(
      (resource) =>
        !(resource.memoId && isWhiteboardInternalResourceFilename(resource.filename) && whiteboardMemoIds.has(resource.memoId))
        && !(resource.memoId && isEmbeddedCanvasInternalResourceFilename(resource.filename) && embeddedCanvasMemoIds.has(resource.memoId)),
    )
    : rawResources;
  return { resources, summary: summarizeResources(resources) };
};

export const replaceLocalResources = async (scope: string, resources: ResourceListItem[]) => {
  await localDb.transaction("rw", localDb.resources, async () => {
    const pendingLocalResources = (await localDb.resources.where("scope").equals(scope).toArray())
      .filter((resource) => resource.id.startsWith("local_resource_"));
    await localDb.resources.where("scope").equals(scope).delete();
    await localDb.resources.bulkPut([
      ...resources.map((resource): LocalResource => ({ ...resource, scope })),
      ...pendingLocalResources,
    ]);
  });
};

export const putLocalResource = async (scope: string, resource: ResourceListItem) => {
  await localDb.resources.put({ ...resource, scope });
};

export const renameLocalResource = async (scope: string, resourceId: string, filename: string) => {
  const resource = await localDb.resources.get([scope, resourceId]);
  if (!resource) return;
  await localDb.resources.put({ ...resource, filename, updatedAt: new Date().toISOString() });
};

export const deleteLocalResource = async (scope: string, resourceId: string) => {
  const resource = await localDb.resources.get([scope, resourceId]);
  if (!resource) return;
  await localDb.resources.delete([scope, resourceId]);
  await removeCachedLocalResourceBytes(resource.url);
};

export const createLocalResource = async (scope: string, memoId: string, file: File) => {
  const now = new Date().toISOString();
  const id = `local_resource_${createClientUuid()}`;
  const url = localResourceUrl(id);
  await cacheLocalResourceBytes(url, file);
  const resource: ResourceListItem = {
    id,
    publicCode: "",
    workspaceId: scope,
    folderId: "",
    memoId,
    originalMemoId: null,
    kind: file.type.startsWith("image/") ? "image" : "attachment",
    assetCategory: classifyAssetCategory(file.type, file.name),
    mimeType: file.type || null,
    filename: file.name,
    byteSize: file.size,
    sha256: null,
    width: null,
    height: null,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    url,
    editable: isEditableTextResource(file.type, file.name),
    memoTitle: null,
    memoExcerpt: null,
    memoDeleted: false,
  };
  await putLocalResource(scope, resource);
  return resource;
};

export const replaceLocalResource = async (scope: string, localResourceId: string, resource: ResourceListItem) => {
  const current = await localDb.resources.get([scope, localResourceId]);
  if (current) await localDb.resources.delete([scope, localResourceId]);
  await putLocalResource(scope, resource);
  if (current) await removeCachedLocalResourceBytes(current.url);
};

export const putLocalTemplate = async (scope: string, template: MemoTemplate) => {
  await localDb.templates.put({ ...template, scope });
};

export const createLocalTemplate = async (scope: string, input: { name: string; description?: string | null; title?: string | null; contentMarkdown?: string; tags?: string[] }) => {
  const now = new Date().toISOString();
  const contentMarkdown = input.contentMarkdown ?? "";
  const template: MemoTemplate = {
    id: `local_${createClientUuid()}`,
    name: input.name.trim(),
    description: input.description ?? null,
    title: input.title ?? null,
    contentJson: markdownToDoc(contentMarkdown),
    contentMarkdown,
    tags: input.tags ?? [],
    createdAt: now,
    updatedAt: now,
  };
  await putLocalTemplate(scope, template);
  return template;
};

export const updateLocalTemplate = async (scope: string, templateId: string, input: Partial<Omit<MemoTemplate, "id" | "createdAt" | "updatedAt" | "contentJson">> & { contentMarkdown?: string }) => {
  const current = (await localDb.templates.get([scope, templateId]));
  if (!current) return null;
  const contentMarkdown = input.contentMarkdown ?? current.contentMarkdown;
  const { scope: _scope, ...template } = current;
  const updated: MemoTemplate = {
    ...template,
    ...input,
    contentMarkdown,
    contentJson: input.contentMarkdown === undefined ? current.contentJson : markdownToDoc(contentMarkdown),
    updatedAt: new Date().toISOString(),
  };
  await putLocalTemplate(scope, updated);
  return updated;
};

export const listLocalTemplates = async (scope: string): Promise<{ templates: MemoTemplate[] }> => {
  const templates = await localDb.templates.where("scope").equals(scope).sortBy("updatedAt");
  return { templates: templates.reverse().map(({ scope: _scope, ...template }) => template) };
};

export const deleteLocalTemplate = async (scope: string, templateId: string) => {
  await localDb.templates.delete([scope, templateId]);
};
