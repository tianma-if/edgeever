import {
  classifyAssetCategory,
  createExcerpt,
  docToText,
  markdownToDoc,
  normalizeTags,
  parseTableDocument,
  resourceNameKey,
} from "@edgeever/shared";
import { compactSharedMemo, readActiveTableStorage } from "./table-memo-storage";
import { SharedTableStore } from "./shared-table-store";
import { dropSavedIndexesForMemos } from "./shared-table-index";
import {
  isDemoModeEnabled,
  resolveDemoPasswordHash,
  shouldUpsertDemoSeedRecord,
} from "./demo-mode";
import {
  decodeDemoAttachment,
  DEMO_SEED_ATTACHMENT_RESOURCES,
  DEMO_SEED_MEMO_IDS,
  DEMO_SEED_MEMOS,
  DEMO_SEED_NOTEBOOK_IDS,
  DEMO_SEED_NOTEBOOKS,
  DEMO_SEED_REVISIONS,
} from "./demo-seed-data";
import { sha256, sha256Bytes } from "./hash-utils";
import type { PreparedStatementAdapter } from "./storage-contract";
import type { Bindings } from "./api-context";
import { hashPassword } from "./auth-crypto";
import { audit } from "./audit";
import { isoNow } from "./entity-utils";
import { acquireMaintenanceLease } from "./maintenance-lease";
import { getWorkspaceRootFolderId } from "./resource-service";
import { upsertMemoSearchDocumentStatement } from "./memo-search-index";
import { deleteStoredObjects } from "./object-storage";
import { DEFAULT_WORKSPACE_ID } from "./workspace-provisioning";

const DEMO_RESET_LEASE_MS = 5 * 60 * 1000;
export const DEMO_RESET_COOLDOWN_MS = 60 * 1000;
const DEFAULT_R2_BUCKET_NAME = "edgeever-resources";
const LOCAL_DEV_CREDENTIALS_ENCRYPTION_KEY = "edgeever-local-development-credentials-key-v1";

export const isDemoMode = (env: Bindings) => isDemoModeEnabled(env.EDGE_EVER_DEMO_MODE);

export const isLocalDemoSeedEnabled = (env: Bindings) =>
  env.EDGE_EVER_LOCAL_DEMO_SEED?.trim().toLowerCase() === "true";

const isLoopbackHostname = (hostname: string) =>
  hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]" || hostname === "::1";

export const isLocalDevDemoResetAllowed = (
  env: Bindings,
  requestUrl: string,
  role: string | undefined,
) =>
  (env.EDGE_EVER_LOCAL_DEMO_SEED?.trim().toLowerCase() === "false"
    || env.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY?.trim() === LOCAL_DEV_CREDENTIALS_ENCRYPTION_KEY)
  && role === "owner"
  && isLoopbackHostname(new URL(requestUrl).hostname);

const rotateWorkspaceSyncIdentity = (db: Bindings["storage"]["db"], at: string) =>
  db.prepare(`UPDATE workspaces SET created_at = ?`).bind(at).run();

let localDemoSeedPromise: Promise<void> | null = null;

export const ensureLocalDemoSeed = (env: Bindings) => {
  localDemoSeedPromise ??= (async () => {
    const memoPlaceholders = DEMO_SEED_MEMO_IDS.map(() => "?").join(", ");
    await env.storage.db.batch([
      ...await dropSavedIndexesForMemos(env.storage.db, `m.id NOT IN (${memoPlaceholders})`, DEMO_SEED_MEMO_IDS),
      env.storage.db.prepare(`DELETE FROM mobile_sync_changes`),
      env.storage.db.prepare(`DELETE FROM memo_search_documents`),
      env.storage.db.prepare(`DELETE FROM resources`),
      env.storage.db.prepare(`DELETE FROM memo_revisions`),
      env.storage.db.prepare(`DELETE FROM memo_contents WHERE memo_id NOT IN (${memoPlaceholders})`).bind(...DEMO_SEED_MEMO_IDS),
      env.storage.db.prepare(`DELETE FROM memos WHERE id NOT IN (${memoPlaceholders})`).bind(...DEMO_SEED_MEMO_IDS),
    ]);

    await ensureDemoSeed(env, { overwriteExisting: true, refreshResources: true });
    // The wipe deletes the changelog before the memo deletes, so a browser
    // already caught up never sees those deletes. A new sync identity forces
    // that browser to rebuild from this snapshot instead of keeping the old notes.
    await rotateWorkspaceSyncIdentity(env.storage.db, isoNow());
    await audit(env.storage.db, "system", null, "demo.local_seed", "demo", "edgeever-local", {
      seedMemoCount: DEMO_SEED_MEMOS.length,
      mode: "sync-seed",
    });
  })().catch((error) => {
    localDemoSeedPromise = null;
    throw error;
  });

  return localDemoSeedPromise;
};

export const ensureDemoSeed = async (
  env: Bindings,
  options: { overwriteExisting?: boolean; refreshResources?: boolean } = {},
) => {
  const db = env.storage.db;
  const now = isoNow();
  const active = await readActiveTableStorage(db, DEFAULT_WORKSPACE_ID, "");
  const tableStore = new SharedTableStore(db);
  const statements: PreparedStatementAdapter[] = [];
  const bucketName = env.EDGE_EVER_R2_BUCKET_NAME?.trim() || DEFAULT_R2_BUCKET_NAME;
  const rootFolderId = await getWorkspaceRootFolderId(db, DEFAULT_WORKSPACE_ID);
  const overwriteExisting = options.overwriteExisting === true;
  const existingNotebookIds = overwriteExisting
    ? new Set<string>()
    : new Set(
        (
          await db
            .prepare(`SELECT id FROM notebooks WHERE id IN (${DEMO_SEED_NOTEBOOK_IDS.map(() => "?").join(", ")})`)
            .bind(...DEMO_SEED_NOTEBOOK_IDS)
            .all<{ id: string }>()
        ).results.map((notebook) => notebook.id),
      );
  const existingMemoRows = overwriteExisting
    ? []
    : (
        await db
          .prepare(
            `SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned,
                    m.is_archived, m.is_deleted, c.content_hash, c.revision, c.shared_table_revision,
                    s.title AS search_title, s.content_text AS search_content_text, s.tags AS search_tags
             FROM memos m
             LEFT JOIN memo_contents c ON c.memo_id = m.id
             LEFT JOIN memo_search_documents s ON s.memo_id = m.id
             WHERE m.id IN (${DEMO_SEED_MEMO_IDS.map(() => "?").join(", ")})`,
          )
          .bind(...DEMO_SEED_MEMO_IDS)
          .all<{
            id: string;
            notebook_id: string;
            title: string;
            excerpt: string;
            tags_json: string;
            is_pinned: number;
            is_archived: number;
            is_deleted: number;
            content_hash: string | null;
            revision: number | null;
            shared_table_revision: number | null;
            search_title: string | null;
            search_content_text: string | null;
            search_tags: string | null;
          }>()
      ).results;
  const existingMemosById = new Map(existingMemoRows.map((memo) => [memo.id, memo]));

  for (const notebook of DEMO_SEED_NOTEBOOKS) {
    if (!shouldUpsertDemoSeedRecord(existingNotebookIds, notebook.id, overwriteExisting)) {
      continue;
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO notebooks (
            id, parent_id, name, slug, icon, color, sort_order, is_deleted, created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)
          ON CONFLICT(id) DO UPDATE SET
            parent_id = excluded.parent_id,
            name = excluded.name,
            slug = excluded.slug,
            icon = excluded.icon,
            color = excluded.color,
            sort_order = excluded.sort_order,
            is_deleted = 0,
            updated_at = excluded.updated_at,
            deleted_at = NULL`,
        )
        .bind(
          notebook.id,
          notebook.parentId,
          notebook.name,
          notebook.slug,
          notebook.icon,
          notebook.color,
          notebook.sortOrder,
          now,
          now,
        ),
    );
  }

  for (const memo of DEMO_SEED_MEMOS) {
    const contentJson = markdownToDoc(memo.markdown);
    const applyDemoImageWidths = (nodes: any[]) => {
      for (const node of nodes) {
        if (node.type === "image") {
          node.attrs = { ...node.attrs, width: 35 };
        }
        if (Array.isArray(node.content)) {
          applyDemoImageWidths(node.content);
        }
      }
    };
    if (Array.isArray(contentJson.content)) {
      applyDemoImageWidths(contentJson.content);
    }
    const contentText = docToText(contentJson);
    const contentHash = await sha256(memo.markdown + JSON.stringify(contentJson));
    const table = active ? parseTableDocument(memo.markdown) : null;
    const compact = table ? compactSharedMemo(table) : null;
    const searchContent = compact?.content_text ?? contentText;
    const excerpt = createExcerpt(contentText);
    const tagsJson = JSON.stringify(normalizeTags(memo.tags));
    const searchTags = memo.tags.join(" ");
    const revision = "revision" in memo ? memo.revision : 0;
    const existing = existingMemosById.get(memo.id);
    const seedIsCurrent = existing
      && existing.notebook_id === memo.notebookId
      && existing.title === memo.title
      && existing.excerpt === excerpt
      && existing.tags_json === tagsJson
      && existing.is_pinned === (memo.isPinned ? 1 : 0)
      && existing.is_archived === 0
      && existing.is_deleted === 0
      && existing.content_hash === contentHash
      && existing.revision === revision
      && (existing.shared_table_revision != null) === Boolean(compact)
      && existing.search_title === memo.title
      && existing.search_content_text === searchContent
      && existing.search_tags === searchTags;
    if (!overwriteExisting && seedIsCurrent) continue;
    const shared = active && table
      ? await tableStore.planMemoSnapshotRestore(DEFAULT_WORKSPACE_ID, memo.id, active.run_id, [table])
      : null;

    statements.push(
      db
        .prepare(
          `INSERT INTO memos (
            id, notebook_id, title, excerpt, tags_json, is_pinned, is_archived, is_deleted,
            created_by, updated_by, created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 'system', 'system', ?, ?, NULL)
          ON CONFLICT(id) DO UPDATE SET
            notebook_id = excluded.notebook_id,
            title = excluded.title,
            excerpt = excluded.excerpt,
            tags_json = excluded.tags_json,
            is_pinned = excluded.is_pinned,
            is_archived = 0,
            is_deleted = 0,
            updated_by = 'system',
            updated_at = excluded.updated_at,
            deleted_at = NULL`,
        )
        .bind(
          memo.id,
          memo.notebookId,
          memo.title,
          excerpt,
          tagsJson,
          memo.isPinned ? 1 : 0,
          now,
          now,
        ),
      db
        .prepare(
          `INSERT INTO memo_contents (
            memo_id, content_json, content_markdown, content_text, content_hash, revision, created_at, updated_at, shared_table_revision
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(memo_id) DO UPDATE SET
            content_json = excluded.content_json,
            content_markdown = excluded.content_markdown,
            content_text = excluded.content_text,
            content_hash = excluded.content_hash,
            revision = excluded.revision,
            shared_table_revision = excluded.shared_table_revision,
            updated_at = excluded.updated_at`,
        )
        .bind(
          memo.id,
          compact?.content_json ?? JSON.stringify(contentJson),
          compact?.content_markdown ?? memo.markdown,
          searchContent,
          contentHash,
          revision,
          now,
          now,
          shared?.revisions[0] ?? null,
        ),
      upsertMemoSearchDocumentStatement(db, memo.id, memo.title, searchContent, searchTags),
      ...(shared?.statements ?? []),
    );
  }

  const existingRevisionRows = overwriteExisting
    ? []
    : (
        await db
          .prepare(
            `SELECT id, memo_id, revision, title, content_hash
             FROM memo_revisions
             WHERE id IN (${DEMO_SEED_REVISIONS.map(() => "?").join(", ")})`,
          )
          .bind(...DEMO_SEED_REVISIONS.map((revision) => revision.id))
          .all<{
            id: string;
            memo_id: string;
            revision: number;
            title: string | null;
            content_hash: string;
          }>()
      ).results;
  const existingRevisionsById = new Map(existingRevisionRows.map((revision) => [revision.id, revision]));

  for (const revision of DEMO_SEED_REVISIONS) {
    const contentJson = markdownToDoc(revision.markdown);
    const contentHash = await sha256(revision.markdown + JSON.stringify(contentJson));
    const existing = existingRevisionsById.get(revision.id);
    const seedIsCurrent = existing
      && existing.memo_id === revision.memoId
      && existing.revision === revision.revision
      && existing.title === revision.title
      && existing.content_hash === contentHash;
    if (!overwriteExisting && seedIsCurrent) continue;

    statements.push(
      db
        .prepare(
          `INSERT INTO memo_revisions (
            id, memo_id, revision, title, content_json, content_markdown, content_hash,
            created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'system', ?)
          ON CONFLICT(id) DO UPDATE SET
            memo_id = excluded.memo_id,
            revision = excluded.revision,
            title = excluded.title,
            content_json = excluded.content_json,
            content_markdown = excluded.content_markdown,
            content_hash = excluded.content_hash`,
        )
        .bind(
          revision.id,
          revision.memoId,
          revision.revision,
          revision.title,
          JSON.stringify(contentJson),
          revision.markdown,
          contentHash,
          now,
        ),
    );
  }

  const existingResourceIds = options.refreshResources || overwriteExisting
    ? new Set<string>()
    : new Set(
        (
          await db
            .prepare(`SELECT id FROM resources WHERE id IN (${DEMO_SEED_ATTACHMENT_RESOURCES.map(() => "?").join(", ")})`)
            .bind(...DEMO_SEED_ATTACHMENT_RESOURCES.map((resource) => resource.id))
            .all<{ id: string }>()
        ).results.map((resource) => resource.id),
      );

  for (const resource of DEMO_SEED_ATTACHMENT_RESOURCES) {
    if (!shouldUpsertDemoSeedRecord(existingResourceIds, resource.id, overwriteExisting)) {
      continue;
    }

    const isImageSeed = "svg" in resource;
    const bytes = isImageSeed ? new TextEncoder().encode(resource.svg) : decodeDemoAttachment(resource);
    const extension = isImageSeed ? "svg" : resource.filename.split(".").pop() || "bin";
    const objectKey = `demo/${resource.memoId}/${resource.id}.${extension}`;

    if (options.refreshResources || !existingResourceIds.has(resource.id)) {
      await env.storage.resources.put(objectKey, bytes, {
        httpMetadata: {
          contentType: resource.mimeType,
          cacheControl: "private, max-age=3600",
        },
        customMetadata: {
          memoId: resource.memoId,
          resourceId: resource.id,
          filename: resource.filename,
          demoSeed: "true",
        },
      });
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO resources (
            id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
            kind, asset_category, mime_type, filename, name_key, byte_size, sha256, width,
            height, metadata_json, is_deleted, created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'builtin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)
          ON CONFLICT(id) DO UPDATE SET
            workspace_id = excluded.workspace_id,
            folder_id = excluded.folder_id,
            memo_id = excluded.memo_id,
            bucket_name = excluded.bucket_name,
            object_key = excluded.object_key,
            storage_config_id = excluded.storage_config_id,
            kind = excluded.kind,
            asset_category = excluded.asset_category,
            mime_type = excluded.mime_type,
            filename = excluded.filename,
            name_key = excluded.name_key,
            byte_size = excluded.byte_size,
            sha256 = excluded.sha256,
            width = excluded.width,
            height = excluded.height,
            metadata_json = excluded.metadata_json,
            is_deleted = 0,
            updated_at = excluded.updated_at,
            deleted_at = NULL`,
        )
        .bind(
          resource.id,
          DEFAULT_WORKSPACE_ID,
          rootFolderId,
          resource.memoId,
          bucketName,
          objectKey,
          isImageSeed ? "image" : "attachment",
          classifyAssetCategory(resource.mimeType, resource.filename),
          resource.mimeType,
          resource.filename,
          resourceNameKey(resource.filename),
          bytes.byteLength,
          await sha256Bytes(bytes),
          isImageSeed ? resource.width : null,
          isImageSeed ? resource.height : null,
          JSON.stringify({ source: "demo-seed" }),
          now,
          now,
        ),
    );
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }
};

export const resetDemoData = async (
  env: Bindings,
  scheduledTime: number,
  options: { resetCredentials?: boolean } = {},
) => {
  const db = env.storage.db;
  const leaseOwnerId = await acquireMaintenanceLease(db, "demo-reset", DEMO_RESET_LEASE_MS);
  if (!leaseOwnerId) return false;

  const now = isoNow();
  try {
    const demoUsername = env.EDGE_EVER_AUTH_USERNAME?.trim() || "admin";
    const demoPasswordHash = await resolveDemoPasswordHash(
      env.EDGE_EVER_AUTH_PASSWORD,
      env.EDGE_EVER_AUTH_PASSWORD_HASH,
      hashPassword,
    );
    const resourceRows = await db.prepare(`SELECT object_key, storage_config_id FROM resources`).all<{ object_key: string; storage_config_id: string }>();
    await deleteStoredObjects(env, resourceRows.results);
    const pendingRows = await db.prepare(
      `SELECT object_key, storage_config_id FROM pending_resources WHERE storage_config_id IS NOT NULL`,
    ).all<{ object_key: string; storage_config_id: string }>();
    await deleteStoredObjects(env, pendingRows.results);
    const publishImageRows = await db.prepare(
      `SELECT object_key, storage_config_id FROM publish_images`,
    ).all<{ object_key: string; storage_config_id: string }>();
    await deleteStoredObjects(env, publishImageRows.results);

    const resetStatements: PreparedStatementAdapter[] = [
      ...await dropSavedIndexesForMemos(db, "1"),
      db.prepare(`DELETE FROM publish_images`),
      db.prepare(`DELETE FROM table_forms`),
      db.prepare(`DELETE FROM memo_shares`),
      db.prepare(`DELETE FROM notebook_shares`),
      db.prepare(`DELETE FROM pending_resources`),
      db.prepare(`DELETE FROM resource_download_tokens`),
      db.prepare(`DELETE FROM mobile_sync_changes`),
      db.prepare(`DELETE FROM memo_search_documents`),
      db.prepare(`DELETE FROM resources`),
      db.prepare(`DELETE FROM memo_revisions`),
      db.prepare(`DELETE FROM memo_contents`),
      db.prepare(`DELETE FROM memos`),
      db.prepare(`UPDATE notebooks SET parent_id = NULL`),
      db.prepare(`DELETE FROM notebooks`),
      db.prepare(`DELETE FROM api_tokens`),
      db.prepare(`DELETE FROM audit_events`),
      db.prepare(
        `UPDATE users
         SET note_body_font = NULL,
             note_prose_font_size = NULL,
             note_prose_line_height = NULL,
             note_prose_palette = NULL,
             note_prose_custom_css = NULL,
             note_prose_custom_colors = NULL,
             note_prose_code_collapse_style = NULL,
             note_prose_code_collapse_min_lines = NULL,
             updated_at = ?`,
      ).bind(now),
    ];

    if (options.resetCredentials && demoPasswordHash) {
      resetStatements.push(
        db.prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE username = ? AND is_disabled = 0`)
          .bind(demoPasswordHash, now, demoUsername),
        db.prepare(
          `UPDATE sessions SET revoked_at = ?
           WHERE user_id IN (SELECT id FROM users WHERE username = ? AND is_disabled = 0)
             AND revoked_at IS NULL`,
        ).bind(now, demoUsername),
      );
    }

    await db.batch(resetStatements);

    await ensureDemoSeed(env, { overwriteExisting: true, refreshResources: true });
    await rotateWorkspaceSyncIdentity(db, isoNow());
    await audit(db, "system", null, "demo.reset", "demo", "edgeever-demo", {
      scheduledTime: new Date(scheduledTime).toISOString(),
      seedMemoCount: DEMO_SEED_MEMOS.length,
    });

    await db.prepare(
      `UPDATE maintenance_leases SET expires_at = ? WHERE name = 'demo-reset' AND owner_id = ?`,
    ).bind(new Date(Date.now() + DEMO_RESET_COOLDOWN_MS).toISOString(), leaseOwnerId).run();
    return true;
  } catch (error) {
    await db.prepare(
      `DELETE FROM maintenance_leases WHERE name = 'demo-reset' AND owner_id = ?`,
    ).bind(leaseOwnerId).run();
    throw error;
  }
};
