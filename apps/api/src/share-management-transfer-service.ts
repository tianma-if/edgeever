import {
  nextAvailableAssetName,
  type ShareManagementAssetSelection,
  type ShareManagementRecord,
  type ShareManagementTransferInput,
  type ShareManagementTransferResponse,
} from "@edgeever/shared";
import type { AppContext, AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { createResourceFolder } from "./asset-library-service";
import { createId, isoNow } from "./entity-utils";
import {
  duplicateMemoRecord,
  MAX_DUPLICATE_RESOURCE_BYTES,
  MAX_DUPLICATE_RESOURCE_COUNT,
} from "./memo-duplicate-service";
import {
  createAttachmentResource,
  createImageResource,
  getWorkspaceRootFolderId,
  listUsedAssetNameKeys,
  type ResourceRow,
} from "./resource-service";
import { resolveObjectStorage } from "./object-storage";
import { findIncomingShareRecord } from "./share-management-service";

export const MAX_SHARE_TRANSFER_NOTES = 100;
export const MAX_SHARE_TRANSFER_RESOURCES = 100;
export const MAX_SHARE_TRANSFER_BYTES = MAX_DUPLICATE_RESOURCE_BYTES;

/** Folder scans fetch one row past the cap so an over-limit batch is detected without a full count. */
const FOLDER_RESOURCE_SCAN_LIMIT = MAX_SHARE_TRANSFER_RESOURCES + 1;
const SOURCE_OBJECT_CHECK_CONCURRENCY = 8;

type SourceNotebookRow = {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string | null;
  icon: string | null;
  color: string | null;
  sort_order: number;
};

type SourceFolderRow = {
  id: string;
  parent_id: string | null;
  name: string;
};

type SelectedFolderRow = SourceFolderRow & {
  state: 1 | -1;
  depth: number;
};

type AssetFolderSelectionPlan = {
  sourceWorkspaceId: string;
  rootFolderId: string;
  folders: SelectedFolderRow[];
  resources: ResourceRow[];
};

type TransferSourceObject = Pick<ResourceRow, "id" | "object_key" | "storage_config_id">;

type PreparedTransferRecord = {
  record: ShareManagementRecord;
  assetPlan: AssetFolderSelectionPlan | null;
};

const recordForTransfer = async (
  context: AppContext,
  userId: string,
  workspaceId: string,
  record: ShareManagementTransferInput["records"][number],
) => {
  const found = await findIncomingShareRecord(context, {
    kind: record.kind,
    contentId: record.contentId,
    shareId: record.shareId,
    userId,
    workspaceId,
  });
  if (!found) throw new AppError("not_found", "Received share not found", 404);
  if (found.status === "expired") throw new AppError("share_expired", "This share has expired", 410);
  if (!found.canTransfer) {
    throw new AppError("forbidden", "This share does not allow transfer", 403);
  }
  return found;
};

const assertSourceObjectsAvailable = async (
  context: AppContext,
  resources: TransferSourceObject[],
) => {
  const unique: TransferSourceObject[] = [];
  const checked = new Set<string>();
  for (const resource of resources) {
    const key = JSON.stringify([resource.storage_config_id ?? "", resource.object_key]);
    if (checked.has(key)) continue;
    checked.add(key);
    unique.push(resource);
  }
  for (let index = 0; index < unique.length; index += SOURCE_OBJECT_CHECK_CONCURRENCY) {
    const chunk = unique.slice(index, index + SOURCE_OBJECT_CHECK_CONCURRENCY);
    const missing = await Promise.all(chunk.map(async (resource) => {
      const source = await resolveObjectStorage(context.env, resource.storage_config_id);
      const object = await source.store.get(resource.object_key);
      if (!object) return true;
      await object.body.cancel().catch(() => undefined);
      return false;
    }));
    if (missing.some(Boolean)) {
      throw new AppError("shared_resource_missing", "A shared file is missing from storage.", 409);
    }
  }
};

const validateTransferBatch = async (
  context: AppContext,
  records: PreparedTransferRecord[],
) => {
  const db = context.env.storage.db;
  const sourceObjects: TransferSourceObject[] = [];
  const noteContentIds: string[] = [];
  const notebookContentIds: string[] = [];
  let notes = 0;
  let resources = 0;
  let bytes = 0;
  for (const { record, assetPlan } of records) {
    if (record.kind === "note") {
      const summary = await db.prepare(
        `SELECT COUNT(DISTINCT r.id) AS resource_count,
                COALESCE((SELECT SUM(byte_size) FROM resources WHERE id IN (
                  SELECT r2.id FROM memo_resource_references ref
                  INNER JOIN resources r2 ON r2.id = ref.resource_id
                  WHERE ref.memo_id = ? AND r2.is_deleted = 0
                )), 0) AS total_bytes
         FROM memo_resource_references ref
         INNER JOIN resources r ON r.id = ref.resource_id
         WHERE ref.memo_id = ? AND r.is_deleted = 0`,
      ).bind(record.contentId, record.contentId).first<{ resource_count: number; total_bytes: number }>();
      notes += 1;
      resources += summary?.resource_count ?? 0;
      bytes += summary?.total_bytes ?? 0;
      noteContentIds.push(record.contentId);
    } else if (record.kind === "notebook") {
      const summary = await db.prepare(
        `WITH RECURSIVE tree(id, workspace_id, depth) AS (
           SELECT id, workspace_id, 0 FROM notebooks WHERE id = ? AND is_deleted = 0
           UNION ALL
           SELECT n.id, n.workspace_id, tree.depth + 1
           FROM notebooks n
           INNER JOIN tree ON n.parent_id = tree.id AND n.workspace_id = tree.workspace_id
           WHERE n.is_deleted = 0 AND tree.depth < 64
         ), memo_set AS (
           SELECT DISTINCT m.id
           FROM tree
           INNER JOIN memos m ON m.notebook_id = tree.id AND m.workspace_id = tree.workspace_id AND m.is_deleted = 0
         ), resource_set AS (
           SELECT DISTINCT r.id, r.byte_size
           FROM memo_set
           INNER JOIN memo_resource_references ref ON ref.memo_id = memo_set.id
           INNER JOIN resources r ON r.id = ref.resource_id AND r.is_deleted = 0
         )
         SELECT (SELECT COUNT(*) FROM memo_set) AS note_count,
                (SELECT COUNT(*) FROM resource_set) AS resource_count,
                COALESCE((SELECT SUM(byte_size) FROM resource_set), 0) AS total_bytes`,
      ).bind(record.contentId).first<{ note_count: number; resource_count: number; total_bytes: number }>();
      notes += summary?.note_count ?? 0;
      resources += summary?.resource_count ?? 0;
      bytes += summary?.total_bytes ?? 0;
      notebookContentIds.push(record.contentId);
    } else if (assetPlan) {
      resources += assetPlan.resources.length;
      bytes += assetPlan.resources.reduce((sum, resource) => sum + resource.byte_size, 0);
      sourceObjects.push(...assetPlan.resources);
    } else if (record.folderId) {
      const folderResources = await db.prepare(
        `WITH RECURSIVE tree(id, workspace_id, depth) AS (
           SELECT id, workspace_id, 0 FROM resource_folders WHERE id = ? AND deleted_at IS NULL
           UNION ALL
           SELECT child.id, child.workspace_id, tree.depth + 1
           FROM resource_folders child
           INNER JOIN tree ON child.parent_id = tree.id AND child.workspace_id = tree.workspace_id
           WHERE child.deleted_at IS NULL AND tree.depth < 64
         )
         SELECT DISTINCT r.id, r.object_key, r.storage_config_id, r.byte_size
         FROM tree
         INNER JOIN resources r ON r.folder_id = tree.id AND r.workspace_id = tree.workspace_id AND r.is_deleted = 0
         ORDER BY r.id ASC
         LIMIT ${FOLDER_RESOURCE_SCAN_LIMIT}`,
      ).bind(record.folderId).all<TransferSourceObject & { byte_size: number }>();
      resources += folderResources.results.length;
      bytes += folderResources.results.reduce((sum, resource) => sum + resource.byte_size, 0);
      sourceObjects.push(...folderResources.results);
    } else {
      const resource = record.resourceId
        ? await db.prepare(
          `SELECT id, object_key, storage_config_id, byte_size
           FROM resources
           WHERE id = ? AND is_deleted = 0`,
        ).bind(record.resourceId).first<TransferSourceObject & { byte_size: number }>()
        : null;
      resources += 1;
      if (resource) {
        bytes += resource.byte_size;
        sourceObjects.push(resource);
      } else if (record.resourceId) {
        throw new AppError("shared_resource_missing", "A shared file is missing from storage.", 409);
      } else {
        bytes += record.byteSize ?? 0;
      }
    }
  }
  if (
    notes > MAX_SHARE_TRANSFER_NOTES
    || resources > MAX_SHARE_TRANSFER_RESOURCES
    || bytes > MAX_SHARE_TRANSFER_BYTES
  ) {
    throw new AppError(
      "transfer_too_large",
      `A transfer can include at most ${MAX_SHARE_TRANSFER_NOTES} notes, ${MAX_SHARE_TRANSFER_RESOURCES} files and ${Math.round(MAX_SHARE_TRANSFER_BYTES / 1024 / 1024)} MiB.`,
      413,
    );
  }
  for (const memoId of noteContentIds) {
    const rows = await db.prepare(
      `SELECT DISTINCT r.id, r.object_key, r.storage_config_id
       FROM memo_resource_references ref
       INNER JOIN resources r ON r.id = ref.resource_id
       WHERE ref.memo_id = ? AND r.is_deleted = 0`,
    ).bind(memoId).all<TransferSourceObject>();
    sourceObjects.push(...rows.results);
  }
  for (const notebookId of notebookContentIds) {
    const rows = await db.prepare(
      `WITH RECURSIVE tree(id, workspace_id, depth) AS (
         SELECT id, workspace_id, 0 FROM notebooks WHERE id = ? AND is_deleted = 0
         UNION ALL
         SELECT n.id, n.workspace_id, tree.depth + 1
         FROM notebooks n
         INNER JOIN tree ON n.parent_id = tree.id AND n.workspace_id = tree.workspace_id
         WHERE n.is_deleted = 0 AND tree.depth < 64
       )
       SELECT DISTINCT r.id, r.object_key, r.storage_config_id
       FROM tree
       INNER JOIN memos m ON m.notebook_id = tree.id AND m.workspace_id = tree.workspace_id AND m.is_deleted = 0
       INNER JOIN memo_resource_references ref ON ref.memo_id = m.id
       INNER JOIN resources r ON r.id = ref.resource_id AND r.is_deleted = 0`,
    ).bind(notebookId).all<TransferSourceObject>();
    sourceObjects.push(...rows.results);
  }
  await assertSourceObjectsAvailable(context, sourceObjects);
};

const requireTargetNotebook = async (
  context: AppContext,
  workspaceId: string,
  notebookId: string | null | undefined,
) => {
  if (!notebookId) {
    throw new AppError("notebook_required", "Choose a target notebook before transferring notes.", 400);
  }
  const notebook = await context.env.storage.db.prepare(
    `SELECT id FROM notebooks
     WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
  ).bind(notebookId, workspaceId).first<{ id: string }>();
  if (!notebook) throw new AppError("notebook_not_found", "Target notebook not found.", 404);
};

const resolveTargetFolderId = async (
  context: AppContext,
  workspaceId: string,
  folderId: string | null | undefined,
) => {
  const resolved = folderId?.trim() || await getWorkspaceRootFolderId(context.env.storage.db, workspaceId);
  const folder = await context.env.storage.db.prepare(
    `SELECT id FROM resource_folders
     WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`,
  ).bind(resolved, workspaceId).first<{ id: string }>();
  if (!folder) throw new AppError("resource_folder_not_found", "Target attachment folder not found.", 404);
  return folder.id;
};

const sourceMemoWorkspace = async (context: AppContext, memoId: string) => {
  const row = await context.env.storage.db.prepare(
    `SELECT workspace_id FROM memos WHERE id = ? AND is_deleted = 0`,
  ).bind(memoId).first<{ workspace_id: string }>();
  if (!row) throw new AppError("not_found", "Shared note not found", 404);
  return row.workspace_id;
};

const transferNote = async (
  context: AppContext,
  input: {
    userId: string;
    workspaceId: string;
    contentId: string;
    targetNotebookId: string | null | undefined;
    targetFolderId: string;
    actor: AuditActor;
  },
) => {
  await requireTargetNotebook(context, input.workspaceId, input.targetNotebookId);
  const targetNotebookId = input.targetNotebookId;
  if (!targetNotebookId) throw new AppError("notebook_required", "Choose a target notebook before transferring notes.", 400);
  const sourceWorkspaceId = await sourceMemoWorkspace(context, input.contentId);
  await duplicateMemoRecord(
    context,
    input.contentId,
    { notebookId: targetNotebookId },
    input.actor,
    input.userId,
    {
      sourceWorkspaceId,
      targetWorkspaceId: input.workspaceId,
      targetResourceFolderId: input.targetFolderId,
    },
  );
  return { notes: 1, notebooks: 0, assets: 0 };
};

const notebookTree = async (context: AppContext, notebookId: string) => context.env.storage.db.prepare(
  `WITH RECURSIVE tree(
     id, parent_id, workspace_id, name, slug, icon, color, sort_order, depth
   ) AS (
     SELECT id, parent_id, workspace_id, name, slug, icon, color, sort_order, 0
     FROM notebooks WHERE id = ? AND is_deleted = 0
     UNION ALL
     SELECT n.id, n.parent_id, n.workspace_id, n.name, n.slug, n.icon, n.color, n.sort_order, tree.depth + 1
     FROM notebooks n
     INNER JOIN tree ON n.parent_id = tree.id AND n.workspace_id = tree.workspace_id
     WHERE n.is_deleted = 0 AND tree.depth < 64
   )
   SELECT id, parent_id, name, slug, icon, color, sort_order
   FROM tree
   ORDER BY depth ASC, sort_order ASC, name ASC`,
).bind(notebookId).all<SourceNotebookRow>();

const assertNotebookTransferBudget = async (
  context: AppContext,
  notebookId: string,
) => {
  const summary = await context.env.storage.db.prepare(
    `WITH RECURSIVE tree(id, workspace_id, depth) AS (
       SELECT id, workspace_id, 0 FROM notebooks WHERE id = ? AND is_deleted = 0
       UNION ALL
       SELECT n.id, n.workspace_id, tree.depth + 1
       FROM notebooks n
       INNER JOIN tree ON n.parent_id = tree.id AND n.workspace_id = tree.workspace_id
       WHERE n.is_deleted = 0 AND tree.depth < 64
     )
     SELECT COUNT(DISTINCT m.id) AS note_count,
            COUNT(DISTINCT r.id) AS resource_count,
            COALESCE((
              SELECT SUM(byte_size)
              FROM (
                SELECT DISTINCT r2.id, r2.byte_size
                FROM tree tree2
                INNER JOIN memos m2
                  ON m2.notebook_id = tree2.id AND m2.workspace_id = tree2.workspace_id AND m2.is_deleted = 0
                INNER JOIN memo_resource_references ref2 ON ref2.memo_id = m2.id
                INNER JOIN resources r2 ON r2.id = ref2.resource_id AND r2.is_deleted = 0
              )
            ), 0) AS total_bytes
     FROM tree
     LEFT JOIN memos m ON m.notebook_id = tree.id AND m.workspace_id = tree.workspace_id AND m.is_deleted = 0
     LEFT JOIN memo_resource_references ref ON ref.memo_id = m.id
     LEFT JOIN resources r ON r.id = ref.resource_id AND r.is_deleted = 0`,
  ).bind(notebookId).first<{ note_count: number; resource_count: number; total_bytes: number }>();
  if (!summary) throw new AppError("not_found", "Shared notebook not found", 404);
  if (
    summary.note_count > MAX_SHARE_TRANSFER_NOTES
    || summary.resource_count > MAX_SHARE_TRANSFER_RESOURCES
    || summary.total_bytes > MAX_SHARE_TRANSFER_BYTES
  ) {
    throw new AppError(
      "transfer_too_large",
      `A transfer can include at most ${MAX_SHARE_TRANSFER_NOTES} notes, ${MAX_SHARE_TRANSFER_RESOURCES} files and ${Math.round(MAX_SHARE_TRANSFER_BYTES / 1024 / 1024)} MiB.`,
      413,
    );
  }
};

const transferNotebook = async (
  context: AppContext,
  input: {
    userId: string;
    workspaceId: string;
    contentId: string;
    targetNotebookId: string | null | undefined;
    targetFolderId: string;
    actor: AuditActor;
  },
) => {
  if (input.targetNotebookId) {
    await requireTargetNotebook(context, input.workspaceId, input.targetNotebookId);
  }
  await assertNotebookTransferBudget(context, input.contentId);
  const tree = await notebookTree(context, input.contentId);
  if (tree.results.length === 0) throw new AppError("not_found", "Shared notebook not found", 404);
  const sourceWorkspaceId = await context.env.storage.db.prepare(
    `SELECT workspace_id FROM notebooks WHERE id = ? AND is_deleted = 0`,
  ).bind(input.contentId).first<{ workspace_id: string }>();
  if (!sourceWorkspaceId) throw new AppError("not_found", "Shared notebook not found", 404);
  const sourceWorkspaceIdValue = sourceWorkspaceId.workspace_id;

  const now = isoNow();
  const targetNotebooks = new Map<string, string>();
  for (const notebook of tree.results) {
    const id = createId("nb");
    const parentId = notebook.id === input.contentId
      ? input.targetNotebookId ?? null
      : targetNotebooks.get(notebook.parent_id ?? "") ?? null;
    await context.env.storage.db.prepare(
      `INSERT INTO notebooks (
         id, workspace_id, parent_id, name, slug, icon, color, sort_order,
         is_deleted, created_at, updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)`,
    ).bind(
      id,
      input.workspaceId,
      parentId,
      notebook.name,
      notebook.slug,
      notebook.icon,
      notebook.color,
      notebook.sort_order,
      now,
      now,
    ).run();
    targetNotebooks.set(notebook.id, id);
  }

  let notes = 0;
  for (const notebook of tree.results) {
    const memos = await context.env.storage.db.prepare(
      `SELECT id FROM memos
       WHERE notebook_id = ? AND workspace_id = ? AND is_deleted = 0
       ORDER BY created_at ASC, id ASC`,
    ).bind(notebook.id, sourceWorkspaceIdValue).all<{ id: string }>();
    const targetNotebook = targetNotebooks.get(notebook.id);
    if (!targetNotebook) continue;
    for (const memo of memos.results) {
      await duplicateMemoRecord(
        context,
        memo.id,
        { notebookId: targetNotebook },
        input.actor,
        input.userId,
        {
          sourceWorkspaceId: sourceWorkspaceIdValue,
          targetWorkspaceId: input.workspaceId,
          targetResourceFolderId: input.targetFolderId,
        },
      );
      notes += 1;
    }
  }
  return { notes, notebooks: tree.results.length, assets: 0 };
};

const readSourceResourceBytes = async (context: AppContext, resource: ResourceRow) => {
  const source = await resolveObjectStorage(context.env, resource.storage_config_id);
  const object = await source.store.get(resource.object_key);
  if (!object) throw new AppError("shared_resource_missing", "A shared file is missing from storage.", 409);
  return new Uint8Array(await new Response(object.body).arrayBuffer());
};

const copyResource = async (
  context: AppContext,
  input: {
    resource: ResourceRow;
    targetFolderId: string;
    actor: AuditActor;
  },
) => {
  const bytes = await readSourceResourceBytes(context, input.resource);
  const common = {
    folderId: input.targetFolderId,
    filename: input.resource.filename || input.resource.id,
    mimeType: input.resource.mime_type || "application/octet-stream",
    bytes,
    actor: input.actor,
    metadata: {},
  };
  if (input.resource.kind === "image") await createImageResource(context, { ...common, source: "upload" });
  else await createAttachmentResource(context, common);
};

const sourceResource = async (context: AppContext, resourceId: string, sourceWorkspaceId: string) => {
  const row = await context.env.storage.db.prepare(
    `SELECT id, public_code, workspace_id, folder_id, memo_id, original_memo_id, bucket_name,
            object_key, storage_config_id, kind, asset_category, mime_type, filename, name_key,
            byte_size, sha256, width, height, revision, metadata_json, created_at, updated_at, is_deleted
     FROM resources WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
  ).bind(resourceId, sourceWorkspaceId).first<ResourceRow>();
  if (!row) throw new AppError("not_found", "Shared attachment not found", 404);
  return row;
};

const selectedResourceColumns = `r.id, r.public_code, r.workspace_id, r.folder_id, r.memo_id,
  r.original_memo_id, r.bucket_name, r.object_key, r.storage_config_id, r.kind,
  r.asset_category, r.mime_type, r.filename, r.name_key, r.byte_size, r.sha256,
  r.width, r.height, r.revision, r.metadata_json, r.created_at, r.updated_at,
  r.is_deleted`;

const buildAssetSelectionPlan = async (
  context: AppContext,
  input: {
    userId: string;
    record: ShareManagementRecord;
    selection: ShareManagementAssetSelection;
  },
) => {
  if (!input.record.folderId) {
    throw new AppError("invalid_selection", "Partial selection is only available for shared folders.", 400);
  }
  const includeNodeIds = [...new Set(input.selection.includeNodeIds)];
  const excludeNodeIds = [...new Set(input.selection.excludeNodeIds)];
  const overlap = includeNodeIds.find((id) => excludeNodeIds.includes(id));
  if (overlap) throw new AppError("invalid_selection", "A selected item cannot be both included and excluded.", 400);

  const share = await context.env.storage.db.prepare(
    `SELECT workspace_id FROM internal_asset_shares
     WHERE id = ? AND target_user_id = ? AND folder_id = ?`,
  ).bind(input.record.shareId, input.userId, input.record.folderId)
    .first<{ workspace_id: string }>();
  if (!share) throw new AppError("not_found", "Shared attachment folder not found", 404);

  const includeJson = JSON.stringify(includeNodeIds);
  const excludeJson = JSON.stringify(excludeNodeIds);
  const commonCte = `
    WITH RECURSIVE
      include_nodes(id) AS (SELECT value FROM json_each(?)),
      exclude_nodes(id) AS (SELECT value FROM json_each(?)),
      folder_tree(id, parent_id, name, state, depth) AS (
        SELECT f.id, f.parent_id, f.name,
               CASE WHEN included.id IS NOT NULL THEN 1 WHEN excluded.id IS NOT NULL THEN -1 ELSE 1 END,
               0
        FROM resource_folders f
        LEFT JOIN include_nodes included ON included.id = f.id
        LEFT JOIN exclude_nodes excluded ON excluded.id = f.id
        WHERE f.id = ? AND f.workspace_id = ? AND f.deleted_at IS NULL
        UNION ALL
        SELECT child.id, child.parent_id, child.name,
               CASE WHEN included.id IS NOT NULL THEN 1 WHEN excluded.id IS NOT NULL THEN -1 ELSE folder_tree.state END,
               folder_tree.depth + 1
        FROM resource_folders child
        INNER JOIN folder_tree ON child.parent_id = folder_tree.id
        LEFT JOIN include_nodes included ON included.id = child.id
        LEFT JOIN exclude_nodes excluded ON excluded.id = child.id
        WHERE child.workspace_id = ? AND child.deleted_at IS NULL AND folder_tree.depth < 64
      )`;

  const [folders, resources, invalidNodes] = await Promise.all([
    context.env.storage.db.prepare(
      `${commonCte}
       SELECT id, parent_id, name, state, depth
       FROM folder_tree
       ORDER BY depth ASC, name ASC, id ASC`,
    ).bind(includeJson, excludeJson, input.record.folderId, share.workspace_id, share.workspace_id)
      .all<SelectedFolderRow>(),
    context.env.storage.db.prepare(
      `${commonCte},
       selected_resources AS (
         SELECT ${selectedResourceColumns},
                CASE WHEN included.id IS NOT NULL THEN 1 WHEN excluded.id IS NOT NULL THEN -1 ELSE folder_tree.state END AS selected
         FROM folder_tree
         INNER JOIN resources r
           ON r.folder_id = folder_tree.id AND r.workspace_id = ? AND r.is_deleted = 0
         LEFT JOIN include_nodes included ON included.id = r.id
         LEFT JOIN exclude_nodes excluded ON excluded.id = r.id
       )
       SELECT *
       FROM selected_resources
       WHERE selected = 1
       ORDER BY folder_id ASC, name_key ASC, id ASC
       LIMIT 102`,
    ).bind(includeJson, excludeJson, input.record.folderId, share.workspace_id, share.workspace_id, share.workspace_id)
      .all<ResourceRow>(),
    context.env.storage.db.prepare(
      `${commonCte},
       requested_nodes(id) AS (
         SELECT value FROM json_each(?)
         UNION
         SELECT value FROM json_each(?)
       )
       SELECT requested_nodes.id
       FROM requested_nodes
       WHERE requested_nodes.id NOT IN (SELECT id FROM folder_tree)
         AND NOT EXISTS (
           SELECT 1
           FROM folder_tree
           INNER JOIN resources r
             ON r.folder_id = folder_tree.id AND r.workspace_id = ? AND r.is_deleted = 0
           WHERE r.id = requested_nodes.id
         )
       LIMIT 1`,
    ).bind(
      includeJson,
      excludeJson,
      input.record.folderId,
      share.workspace_id,
      share.workspace_id,
      includeJson,
      excludeJson,
      share.workspace_id,
    ).first<{ id: string }>(),
  ]);
  if (invalidNodes) throw new AppError("invalid_selection", "The folder selection is outside this share.", 400);
  if (resources.results.length > MAX_SHARE_TRANSFER_RESOURCES) {
    throw new AppError(
      "transfer_too_large",
      `A transfer can include at most ${MAX_SHARE_TRANSFER_RESOURCES} files.`,
      413,
    );
  }
  const totalBytes = resources.results.reduce((sum, resource) => sum + resource.byte_size, 0);
  if (totalBytes > MAX_SHARE_TRANSFER_BYTES) {
    throw new AppError(
      "transfer_too_large",
      `A transfer can include at most ${Math.round(MAX_SHARE_TRANSFER_BYTES / 1024 / 1024)} MiB.`,
      413,
    );
  }

  const foldersById = new Map(folders.results.map((folder) => [folder.id, folder]));
  const selectedFolderIds = new Set(folders.results.filter((folder) => folder.state === 1).map((folder) => folder.id));
  const addAncestors = (folderId: string | null) => {
    let cursor = folderId;
    while (cursor) {
      selectedFolderIds.add(cursor);
      cursor = foldersById.get(cursor)?.parent_id ?? null;
    }
  };
  for (const folder of folders.results.filter((item) => item.state === 1)) addAncestors(folder.id);
  for (const resource of resources.results) addAncestors(resource.folder_id);

  return {
    sourceWorkspaceId: share.workspace_id,
    rootFolderId: input.record.folderId,
    folders: folders.results.filter((folder) => selectedFolderIds.has(folder.id)),
    resources: resources.results,
  } satisfies AssetFolderSelectionPlan;
};

const uniqueFolderName = async (
  context: AppContext,
  workspaceId: string,
  parentId: string,
  requested: string,
) => {
  const used = await listUsedAssetNameKeys(context.env.storage.db, workspaceId, parentId);
  return nextAvailableAssetName(requested, used);
};

const copySourceFolder = async (
  context: AppContext,
  input: {
    sourceFolderId: string;
    sourceWorkspaceId: string;
    targetParentId: string;
    workspaceId: string;
    actor: AuditActor;
    counters: { assets: number; bytes: number };
  },
) => {
  const folder = await context.env.storage.db.prepare(
    `SELECT id, parent_id, name FROM resource_folders
     WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`,
  ).bind(input.sourceFolderId, input.sourceWorkspaceId).first<SourceFolderRow>();
  if (!folder) throw new AppError("not_found", "Shared attachment folder not found", 404);
  const created = await createResourceFolder(context, {
    name: await uniqueFolderName(context, input.workspaceId, input.targetParentId, folder.name),
    parentId: input.targetParentId,
  });
  const [folders, resources] = await Promise.all([
    context.env.storage.db.prepare(
      `SELECT id, parent_id, name FROM resource_folders
       WHERE parent_id = ? AND workspace_id = ? AND deleted_at IS NULL
       ORDER BY name_key ASC, id ASC`,
    ).bind(folder.id, input.sourceWorkspaceId).all<SourceFolderRow>(),
    context.env.storage.db.prepare(
      `SELECT id, public_code, workspace_id, folder_id, memo_id, original_memo_id, bucket_name,
              object_key, storage_config_id, kind, asset_category, mime_type, filename, name_key,
              byte_size, sha256, width, height, revision, metadata_json, created_at, updated_at, is_deleted
       FROM resources WHERE folder_id = ? AND workspace_id = ? AND is_deleted = 0
       ORDER BY name_key ASC, id ASC`,
    ).bind(folder.id, input.sourceWorkspaceId).all<ResourceRow>(),
  ]);
  for (const child of folders.results) {
    await copySourceFolder(context, {
      ...input,
      sourceFolderId: child.id,
      sourceWorkspaceId: input.sourceWorkspaceId,
      targetParentId: created.id,
    });
  }
  for (const resource of resources.results) {
    input.counters.bytes += resource.byte_size;
    if (input.counters.assets >= MAX_SHARE_TRANSFER_RESOURCES || input.counters.bytes > MAX_SHARE_TRANSFER_BYTES) {
      throw new AppError(
        "transfer_too_large",
        `A transfer can include at most ${MAX_SHARE_TRANSFER_RESOURCES} files and ${Math.round(MAX_SHARE_TRANSFER_BYTES / 1024 / 1024)} MiB.`,
        413,
      );
    }
    await copyResource(context, { resource, targetFolderId: created.id, actor: input.actor });
    input.counters.assets += 1;
  }
};

const copySelectedAssetFolder = async (
  context: AppContext,
  input: {
    plan: AssetFolderSelectionPlan;
    targetParentId: string;
    workspaceId: string;
    actor: AuditActor;
  },
) => {
  const targetFolders = new Map<string, string>();
  const folders = [...input.plan.folders].sort((left, right) => left.depth - right.depth || left.id.localeCompare(right.id));
  for (const folder of folders) {
    const targetParentId = folder.id === input.plan.rootFolderId
      ? input.targetParentId
      : targetFolders.get(folder.parent_id ?? "");
    if (!targetParentId) continue;
    const created = await createResourceFolder(context, {
      name: await uniqueFolderName(context, input.workspaceId, targetParentId, folder.name),
      parentId: targetParentId,
    });
    targetFolders.set(folder.id, created.id);
  }
  let assets = 0;
  for (const resource of input.plan.resources) {
    const targetFolderId = targetFolders.get(resource.folder_id);
    if (!targetFolderId) throw new AppError("not_found", "Shared attachment folder not found", 404);
    await copyResource(context, { resource, targetFolderId, actor: input.actor });
    assets += 1;
  }
  return { notes: 0, notebooks: 0, assets };
};

const transferAsset = async (
  context: AppContext,
  input: {
    workspaceId: string;
    userId: string;
    record: Awaited<ReturnType<typeof recordForTransfer>>;
    assetPlan: AssetFolderSelectionPlan | null;
    targetFolderId: string;
    actor: AuditActor;
  },
) => {
  if (input.assetPlan) {
    return copySelectedAssetFolder(context, {
      plan: input.assetPlan,
      targetParentId: input.targetFolderId,
      workspaceId: input.workspaceId,
      actor: input.actor,
    });
  }
  const share = await context.env.storage.db.prepare(
    `SELECT workspace_id, resource_id, folder_id
     FROM internal_asset_shares
     WHERE id = ? AND target_user_id = ?`,
  ).bind(input.record.shareId, input.userId).first<{
    workspace_id: string;
    resource_id: string | null;
    folder_id: string | null;
  }>();
  if (!share) throw new AppError("not_found", "Shared attachment not found", 404);
  if (share.folder_id && share.folder_id !== input.record.folderId) {
    throw new AppError("not_found", "Shared attachment folder not found", 404);
  }
  if (share.resource_id && share.resource_id !== input.record.resourceId) {
    throw new AppError("not_found", "Shared attachment not found", 404);
  }
  if (input.record.folderId) {
    const counters = { assets: 0, bytes: 0 };
    await copySourceFolder(context, {
      sourceFolderId: input.record.folderId,
      sourceWorkspaceId: share.workspace_id,
      targetParentId: input.targetFolderId,
      workspaceId: input.workspaceId,
      actor: input.actor,
      counters,
    });
    return { notes: 0, notebooks: 0, assets: counters.assets };
  }
  if (!input.record.resourceId) throw new AppError("not_found", "Shared attachment not found", 404);
  const resource = await sourceResource(context, input.record.resourceId, share.workspace_id);
  if (resource.byte_size > MAX_SHARE_TRANSFER_BYTES) {
    throw new AppError("transfer_too_large", "The shared file is too large to transfer.", 413);
  }
  await copyResource(context, { resource, targetFolderId: input.targetFolderId, actor: input.actor });
  return { notes: 0, notebooks: 0, assets: 1 };
};

export const transferShareManagementRecords = async (
  context: AppContext,
  input: ShareManagementTransferInput & {
    userId: string;
    workspaceId: string;
    actor: AuditActor;
  },
): Promise<ShareManagementTransferResponse> => {
  const targetFolderId = await resolveTargetFolderId(context, input.workspaceId, input.targetFolderId);
  const preparedRecords: PreparedTransferRecord[] = [];
  for (const item of input.records) {
    const record = await recordForTransfer(context, input.userId, input.workspaceId, item);
    if (item.assetSelection && record.kind !== "asset") {
      throw new AppError("invalid_selection", "Partial selection is only available for shared folders.", 400);
    }
    const assetPlan = item.assetSelection
      ? await buildAssetSelectionPlan(context, {
        userId: input.userId,
        record,
        selection: item.assetSelection,
      })
      : null;
    if (assetPlan && assetPlan.folders.length === 0 && assetPlan.resources.length === 0) {
      throw new AppError("empty_selection", "Select at least one file or folder.", 400);
    }
    preparedRecords.push({ record, assetPlan });
  }
  await validateTransferBatch(context, preparedRecords);
  const result: ShareManagementTransferResponse = { transferred: 0, notes: 0, notebooks: 0, assets: 0 };
  for (const { record, assetPlan } of preparedRecords) {
    if (record.kind === "note") {
      const transferred = await transferNote(context, {
        userId: input.userId,
        workspaceId: input.workspaceId,
        contentId: record.contentId,
        targetNotebookId: input.targetNotebookId,
        targetFolderId,
        actor: input.actor,
      });
      result.notes += transferred.notes;
    } else if (record.kind === "notebook") {
      const transferred = await transferNotebook(context, {
        userId: input.userId,
        workspaceId: input.workspaceId,
        contentId: record.contentId,
        targetNotebookId: input.targetNotebookId,
        targetFolderId,
        actor: input.actor,
      });
      result.notes += transferred.notes;
      result.notebooks += transferred.notebooks;
    } else {
      const transferred = await transferAsset(context, {
        workspaceId: input.workspaceId,
        userId: input.userId,
        record,
        assetPlan,
        targetFolderId,
        actor: input.actor,
      });
      result.assets += transferred.assets;
    }
    result.transferred += 1;
  }
  return result;
};
