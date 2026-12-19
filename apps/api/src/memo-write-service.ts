import {
  buildTableDocumentMarkdown,
  createExcerpt,
  docToMarkdown,
  docToText,
  EMBEDDED_CANVAS_PREVIEW_FILENAME,
  EMBEDDED_CANVAS_SCENE_FILENAME,
  HTML_DOCUMENT_MARKER_PREFIX,
  HTML_DOCUMENT_MAX_ROW_BYTES,
  getTablePageField,
  hasHtmlDocumentMarker,
  hasPosterDocumentMarker,
  hasWhiteboardDocumentMarker,
  isMemoEditBindingValid,
  isSuspiciousMemoOverwrite,
  listEmbeddedCanvasResourceIds,
  listTableAttachmentResourceIds,
  listWhiteboardResourceIds,
  htmlFallbackMarkdown,
  markdownToDoc,
  MemoCreateSchema,
  mergeTableHistory,
  normalizeTags,
  parseHtmlDocument,
  parsePosterDocument,
  parseTableDocument,
  parseWhiteboardDocument,
  serializeHtmlDocument,
  SUSPICIOUS_MEMO_OVERWRITE_ERROR,
  SUSPICIOUS_MEMO_OVERWRITE_MESSAGE,
  updateTableCell,
  validateTableCalculationWrite,
  WHITEBOARD_PREVIEW_FILENAME,
  WHITEBOARD_SCENE_FILENAME,
  type MemoDetail,
  type MemoEditSession,
  type MemoUpdateInput,
  type TableDocument,
  type TableRecord,
  type TableRowReceipt,
  type TiptapDoc,
  type WhiteboardDocument,
} from "@edgeever/shared";
import type { AppContext, AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import { isTableMigrationPausedError } from "./database-errors";
import { createId, isoNow, parseJsonArray } from "./entity-utils";
import { sha256 } from "./hash-utils";
import {
  getMemoDetail,
  getMemoDetailRow,
  getSharedMemoWriteState,
  mapMemoDetail,
  normalizeMemoTitle,
  parseDoc,
  readPageRow,
  type MemoMutationCommit,
  type ReleasedTableResource,
} from "./memo-query-service";
import {
  createMemoRevisionStatement as createMemoRevisionStatementService,
  shouldSnapshotMemoRevision as shouldSnapshotMemoRevisionService,
} from "./memo-revision-service";
import { upsertMemoSearchDocumentStatement } from "./memo-search-index";
import { notebookExists } from "./notebook-service";
import { getAuditActor, getWorkspaceId } from "./request-auth";
import { SharedTableStore } from "./shared-table-store";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";
import { compactSharedMemo, readActiveTableStorage } from "./table-memo-storage";
import { assertRowPageWrite, rowPageWrites } from "./table-row-pages";

type MemoEditSessionRow = {
  id: string;
  memo_id: string;
  actor_type: "user" | "agent";
  actor_id: string | null;
  base_revision: number;
  base_content_hash: string;
  expires_at: string;
};

// The activation guard aborts the entire legacy transaction. Re-plan it once
// against shared storage, retaining the original edit-session preconditions.
const retryAtTableCutover = <Args extends unknown[], T>(write: (...args: Args) => Promise<T>) =>
  async (...args: Args): Promise<T> => {
    try { return await write(...args); }
    catch (error) {
      if (!(error instanceof AppError && error.code === "table_migration_in_progress") && !isTableMigrationPausedError(error)) throw error;
      return write(...args);
    }
  };

export const applySharedMemoRecords = async (
  db: DatabaseAdapter,
  workspaceId: string,
  current: NonNullable<Awaited<ReturnType<typeof getSharedMemoWriteState>>>,
  header: TableDocument,
  changes: { puts: TableRecord[]; deletes: string[]; history?: TableDocument["history"] },
  actor: AuditActor,
  actorLabel: string,
  related?: (receipt: TableRowReceipt) => PreparedStatementAdapter[],
  fromRowPage?: boolean,
): Promise<TableRowReceipt> => {
  const now = isoNow();
  const nextRevision = current.revision + 1;
  const contentHash = await sha256(JSON.stringify([current.content_hash, nextRevision, changes]));
  const receipt = { revision: nextRevision, contentHash, updatedAt: now, tableRevision: current.shared_table_revision + 1 };
  const nextHeader = changes.history ? { ...header, historyRef: current.shared_table_revision + 1, history: undefined } : header;
  const stored = compactSharedMemo(nextHeader);
  const savedRevision = {
    ...current,
    content_json: stored.content_json, content_markdown: stored.content_markdown, content_text: stored.content_text,
  };
  const keepRevision = current.memo_shared_revision == null || await shouldSnapshotMemoRevisionService(db, savedRevision, current.title, current.tags_json, contentHash, now);
  const cas = db.prepare(
    `INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (
       SELECT 1 FROM memo_contents c JOIN memos m ON m.id = c.memo_id
       JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       WHERE m.id = ? AND m.workspace_id = ? AND m.notebook_id = ? AND m.is_deleted = 0 AND n.is_deleted = 0
         AND c.revision = ? AND c.content_hash = ?)`,
  ).bind(current.id, workspaceId, current.notebook_id, current.revision, current.content_hash);
  try {
    await new SharedTableStore(db).apply(workspaceId, current.id, {
      expectedRevision: current.shared_table_revision, ...changes, ...(changes.history ? { header: nextHeader } : {}),
    }, [
      cas,
      ...(keepRevision ? [createMemoRevisionStatementService(db, savedRevision, actorLabel, now)] : []),
      db.prepare(`UPDATE memo_contents SET content_json = ?, content_markdown = ?, content_text = ?,
        content_hash = ?, revision = ?, shared_table_revision = ?, updated_at = ? WHERE memo_id = ?`)
        .bind(stored.content_json, stored.content_markdown, stored.content_text, contentHash,
          nextRevision, current.shared_table_revision + 1, now, current.id),
      db.prepare(`UPDATE memos SET updated_by = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`)
        .bind(actorLabel, now, current.id, workspaceId),
      ...(related?.(receipt) ?? []),
      ...(!fromRowPage ? await rowPageWrites(db, workspaceId, current.id, header, changes.puts, changes.deletes, actor, actorLabel, now) : []),
      upsertMemoSearchDocumentStatement(db, current.id, current.title ?? "", stored.content_text, parseJsonArray(current.tags_json).join(" ")),
      auditStatement(db, actor.actorType, actor.actorId, "memo.update", "memo", current.id, { revision: nextRevision }),
    ]);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const latest = await getSharedMemoWriteState(db, workspaceId, current.id);
    if (!latest || latest.revision !== current.revision || latest.notebook_id !== current.notebook_id) {
      throw new AppError("revision_conflict", "The table changed before the records could be saved", 409);
    }
    throw error;
  }
  return receipt;
};

export const createMemoEditSession = async (c: AppContext, memoId: string): Promise<MemoEditSession | null> => {
  const current = await c.env.storage.db.prepare(
    `SELECT mc.revision, mc.content_hash, EXISTS (
       SELECT 1 FROM ee_table_activation a JOIN ee_table_heads h ON h.migration_run_id = a.run_id
       WHERE a.id = 1 AND h.workspace_id = m.workspace_id AND h.table_id = m.id
         AND (mc.shared_table_revision IS NOT NULL OR EXISTS (SELECT 1 FROM ee_table_marked_memos t WHERE t.memo_id = mc.memo_id))
     ) AS shared_table
     FROM memo_contents mc JOIN memos m ON m.id = mc.memo_id
     WHERE m.id = ? AND m.workspace_id = ? AND m.is_deleted = 0`,
  ).bind(memoId, getWorkspaceId(c)).first<{ revision: number; content_hash: string; shared_table: number }>();
  if (!current) return null;

  const actor = getAuditActor(c);
  const now = isoNow();
  const existing = await c.env.storage.db.prepare(
    `SELECT id, memo_id, base_revision, base_content_hash, expires_at
     FROM memo_edit_sessions
     WHERE memo_id = ? AND actor_type = ? AND actor_id IS ?
       AND base_revision = ? AND base_content_hash = ? AND expires_at > ?
     ORDER BY updated_at DESC
     LIMIT 1`,
  ).bind(
    memoId,
    actor.actorType,
    actor.actorId,
    current.revision,
    current.content_hash,
    now,
  ).first<{
    id: string;
    memo_id: string;
    base_revision: number;
    base_content_hash: string;
    expires_at: string;
  }>();

  if (existing) {
    return {
      id: existing.id,
      memoId: existing.memo_id,
      baseRevision: existing.base_revision,
      baseContentHash: existing.base_content_hash,
      expiresAt: existing.expires_at,
      ...(current.shared_table ? { sharedTable: true } : {}),
    };
  }

  const session: MemoEditSession = {
    id: createId("edit"),
    memoId,
    baseRevision: current.revision,
    baseContentHash: current.content_hash,
    ...(current.shared_table ? { sharedTable: true } : {}),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString(),
  };

  await c.env.storage.db.batch([
    c.env.storage.db.prepare(`DELETE FROM memo_edit_sessions WHERE expires_at <= ?`).bind(now),
    c.env.storage.db.prepare(
      `INSERT INTO memo_edit_sessions (
         id, memo_id, actor_type, actor_id, base_revision, base_content_hash,
         expires_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      session.id,
      memoId,
      actor.actorType,
      actor.actorId,
      session.baseRevision,
      session.baseContentHash,
      session.expiresAt,
      now,
      now,
    ),
  ]);

  return session;
};

const OTHER_SPECIAL_NOTE_MARKER = /<!--\s*edgeever-(diagram|infographic|poster|whiteboard|table)-v1:/;
const utf8Encoder = new TextEncoder();

type HtmlWriteResolution =
  | { isHtml: false }
  | { isHtml: true; contentMarkdown: string; contentJson: TiptapDoc; contentText: string }
  | { error: string; message: string; status: number };

const resolveHtmlWrite = (
  markdown: string,
  options: { allowNewHtml: boolean },
): HtmlWriteResolution => {
  if (!hasHtmlDocumentMarker(markdown)) return { isHtml: false };
  if (OTHER_SPECIAL_NOTE_MARKER.test(markdown)) {
    return {
      error: "conflicting_note_markers",
      message: "A note cannot combine HTML with other special note formats.",
      status: 400,
    };
  }
  if (markdown.split(HTML_DOCUMENT_MARKER_PREFIX).length - 1 > 1) {
    return { error: "invalid_html", message: "Invalid HTML source.", status: 400 };
  }
  const document = parseHtmlDocument(markdown);
  if (!document) {
    return { error: "invalid_html", message: "Invalid HTML source.", status: 400 };
  }
  if (!options.allowNewHtml) {
    return {
      error: "html_update_required",
      message: "Ordinary notes cannot be converted to HTML notes.",
      status: 409,
    };
  }
  let contentMarkdown: string;
  try {
    contentMarkdown = serializeHtmlDocument(document);
  } catch {
    return {
      error: "payload_too_large",
      message: "HTML note exceeds the maximum storage row size.",
      status: 413,
    };
  }
  const contentJson = markdownToDoc(htmlFallbackMarkdown(document));
  const contentJsonText = JSON.stringify(contentJson);
  const contentText = docToText(contentJson);
  const rowBytes =
    utf8Encoder.encode(contentMarkdown).byteLength
    + utf8Encoder.encode(contentJsonText).byteLength
    + utf8Encoder.encode(contentText).byteLength;
  if (rowBytes > HTML_DOCUMENT_MAX_ROW_BYTES) {
    return {
      error: "payload_too_large",
      message: "HTML note exceeds the maximum storage row size.",
      status: 413,
    };
  }
  return { isHtml: true, contentMarkdown, contentJson, contentText };
};

export const createMemoRecord = retryAtTableCutover(async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: { notebookId: string; title?: string; contentJson?: unknown; contentMarkdown?: string; tags?: string[]; createdAt?: string; updatedAt?: string },
  actor: { actorType: "user" | "agent"; actorId: string | null },
  actorLabel: string,
  /** Statements committed in the same batch as the new memo. */
  after?: (memoId: string) => PreparedStatementAdapter[],
): Promise<MemoDetail> => {
  // Reject a missing notebook before the batch. The memo insert is a SELECT
  // from notebooks, so a bad id used to write orphan content and then fail
  // the read-back as a generic 500.
  if (!(await notebookExists(db, workspaceId, input.notebookId))) {
    throw new AppError("not_found", "Notebook not found", 404);
  }
  const tags = normalizeTags(input.tags);
  const rawContentMarkdown = input.contentMarkdown ?? "";
  const htmlWrite = resolveHtmlWrite(rawContentMarkdown, { allowNewHtml: true });
  if ("error" in htmlWrite) {
    throw new AppError(htmlWrite.error, htmlWrite.message, htmlWrite.status);
  }
  const contentMarkdown = htmlWrite.isHtml ? htmlWrite.contentMarkdown : rawContentMarkdown;
  const contentJson = htmlWrite.isHtml
    ? htmlWrite.contentJson
    : input.contentJson && typeof input.contentJson === "object"
      ? input.contentJson as TiptapDoc
      : markdownToDoc(contentMarkdown);
  const contentText = htmlWrite.isHtml ? htmlWrite.contentText : docToText(contentJson);
  const title = normalizeMemoTitle(input.title);
  const excerpt = createExcerpt(contentText);
  const contentHash = await sha256(contentMarkdown + JSON.stringify(contentJson));
  const id = createId("memo");
  const table = parseTableDocument(contentMarkdown);
  if (table) {
    try {
      validateTableCalculationWrite(table);
      if (table.history) {
        const tracked = new Set(table.fields.filter(field => field.trackHistory).map(field => field.id));
        if (table.history.events.some(event => !tracked.has(event.fieldId) || event.actor !== undefined)) {
          throw new Error("Property history contains an untracked field or unverified actor");
        }
      }
    } catch (error) { throw new AppError("invalid_table_calculation", error instanceof Error ? error.message : String(error), 400); }
  }
  const activeTable = table ? await readActiveTableStorage(db, workspaceId, id) : null;
  const stored = table && activeTable ? compactSharedMemo({ ...table, ...(table.history ? { historyRef: 1 } : {}) }) : {
    content_json: JSON.stringify(contentJson), content_markdown: contentMarkdown, content_text: contentText,
  };
  const initialTable = table && activeTable
    ? new SharedTableStore(db).planMemoInitialization(workspaceId, id, table, activeTable.run_id)
    : [];
  const now = isoNow();
  const createdAt = input.createdAt ?? now;
  const updatedAt = input.updatedAt ?? now;

  await db.batch([
    db
      .prepare(
        `INSERT INTO memos (
          id, workspace_id, notebook_id, title, excerpt, tags_json, created_by, updated_by, created_at, updated_at
        ) SELECT ?, ?, id, ?, ?, ?, ?, ?, ?, ? FROM notebooks WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
      )
      .bind(id, workspaceId, title, excerpt, JSON.stringify(tags), actorLabel, actorLabel, createdAt, updatedAt, input.notebookId, workspaceId),
    db
      .prepare(
        `INSERT INTO memo_contents (
          memo_id, content_json, content_markdown, content_text, content_hash, revision, shared_table_revision, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      )
      .bind(id, stored.content_json, stored.content_markdown, stored.content_text, contentHash, activeTable ? 1 : null, createdAt, updatedAt),
    ...initialTable,
    upsertMemoSearchDocumentStatement(db, id, title, stored.content_text, tags.join(" ")),
    auditStatement(db, actor.actorType, actor.actorId, "memo.create", "memo", id, {
      notebookId: input.notebookId,
    }),
    ...(after?.(id) ?? []),
  ]);

  const memo = await getMemoDetail(db, workspaceId, id);

  if (!memo) {
    throw new Error("Memo was created but could not be read.");
  }

  return memo;
});

/**
 * Releases unreferenced internal snapshot resources (standalone whiteboard or
 * embedded canvas snapshots) while keeping active resources, retained
 * `memo_revisions` snapshots, and concurrent uploads started after the latest
 * known boundary.
 */
const collectReleasedSnapshotResources = async (
  db: DatabaseAdapter,
  memoId: string,
  currentUpdatedAt: string,
  filenames: readonly [string, string],
  currentIdsList: readonly string[],
  nextIdsList: readonly string[],
  keepsCurrentRevision: boolean,
  extractRevisionIds: (revision: { content_json: string; content_markdown: string }) => readonly string[],
): Promise<ReleasedTableResource[]> => {
  const [{ results: candidates }, { results: revisions }] = await Promise.all([
    db.prepare(
      `SELECT id, object_key, storage_config_id, created_at
       FROM resources
       WHERE memo_id = ? AND is_deleted = 0 AND filename IN (?, ?)`,
    ).bind(memoId, filenames[0], filenames[1])
      .all<ReleasedTableResource & { object_key: string; storage_config_id: string; created_at: string }>(),
    db.prepare(
      `SELECT content_json, content_markdown
       FROM memo_revisions
       WHERE memo_id = ?`,
    ).bind(memoId).all<{ content_json: string; content_markdown: string }>(),
  ]);
  if (!candidates.length) return [];

  const protectedIds = new Set<string>(nextIdsList);
  const currentIds = new Set<string>(currentIdsList);
  if (keepsCurrentRevision) {
    for (const resourceId of currentIds) protectedIds.add(resourceId);
  }
  for (const revision of revisions) {
    for (const resourceId of extractRevisionIds(revision)) {
      protectedIds.add(resourceId);
    }
  }

  let releaseCutoff = currentUpdatedAt;
  for (const row of candidates) {
    if (protectedIds.has(row.id) && row.created_at > releaseCutoff) {
      releaseCutoff = row.created_at;
    }
  }

  return candidates
    .filter((row) => !protectedIds.has(row.id) && (row.created_at <= releaseCutoff || currentIds.has(row.id)))
    .map((row) => ({ id: row.id, objectKey: row.object_key, storageConfigId: row.storage_config_id }));
};

const collectReleasedWhiteboardResources = (
  db: DatabaseAdapter,
  memoId: string,
  currentUpdatedAt: string,
  currentWhiteboard: WhiteboardDocument | null,
  nextWhiteboard: WhiteboardDocument,
  keepsCurrentRevision: boolean,
) =>
  collectReleasedSnapshotResources(
    db,
    memoId,
    currentUpdatedAt,
    [WHITEBOARD_SCENE_FILENAME, WHITEBOARD_PREVIEW_FILENAME],
    listWhiteboardResourceIds(currentWhiteboard),
    listWhiteboardResourceIds(nextWhiteboard),
    keepsCurrentRevision,
    (revision) => listWhiteboardResourceIds(parseWhiteboardDocument(revision.content_markdown)),
  );

const collectReleasedEmbeddedCanvasResources = (
  db: DatabaseAdapter,
  memoId: string,
  currentUpdatedAt: string,
  currentIds: readonly string[],
  nextIds: readonly string[],
  keepsCurrentRevision: boolean,
) =>
  collectReleasedSnapshotResources(
    db,
    memoId,
    currentUpdatedAt,
    [EMBEDDED_CANVAS_SCENE_FILENAME, EMBEDDED_CANVAS_PREVIEW_FILENAME],
    currentIds,
    nextIds,
    keepsCurrentRevision,
    (revision) => listEmbeddedCanvasResourceIds(parseDoc(revision.content_json)),
  );

export const updateMemoRecord = retryAtTableCutover(async (
  db: DatabaseAdapter,
  workspaceId: string,
  id: string,
  input: MemoUpdateInput,
  actor: { actorType: "user" | "agent"; actorId: string | null },
  actorLabel: string,
  requireEditSession = false,
  commit?: MemoMutationCommit,
): Promise<
  | { memo: MemoDetail; releasedResources?: ReleasedTableResource[]; error?: never; message?: never; status?: never; details?: never }
  | { error: string; message: string; status?: number; details?: Record<string, unknown> }
> => {
  const current = await getMemoDetailRow(db, workspaceId, id);

  if (!current) {
    return { error: "not_found", message: "Memo not found" };
  }

  if (input.expectedRevision !== undefined && input.expectedRevision !== current.revision) {
    return {
      error: "revision_conflict",
      message: "Memo was updated elsewhere. Reload before saving.",
      status: 409,
      details: {
        expectedRevision: input.expectedRevision,
        currentRevision: current.revision,
      },
    };
  }

  const hasDocumentUpdate = input.contentJson !== undefined || input.contentMarkdown !== undefined;
  let editSession: MemoEditSessionRow | null = null;

  if (requireEditSession && hasDocumentUpdate) {
    if (!input.editSessionId || !input.expectedContentHash || input.expectedRevision === undefined) {
      return {
        error: "edit_session_required",
        message: "A bound edit session is required to save note content.",
        status: 428,
      };
    }

    if (input.expectedContentHash !== current.content_hash) {
      return {
        error: "content_conflict",
        message: "Note content changed after this edit session started.",
        status: 409,
      };
    }

    editSession = await db.prepare(
      `SELECT id, memo_id, actor_type, actor_id, base_revision, base_content_hash, expires_at
       FROM memo_edit_sessions
       WHERE id = ? AND memo_id = ? AND actor_type = ? AND actor_id IS ? AND expires_at > ?`,
    )
      .bind(input.editSessionId, id, actor.actorType, actor.actorId, isoNow())
      .first<MemoEditSessionRow>();

    if (
      !editSession ||
      !isMemoEditBindingValid(
        { memoId: id, revision: current.revision, contentHash: current.content_hash },
        {
          id: editSession.id,
          memoId: editSession.memo_id,
          baseRevision: editSession.base_revision,
          baseContentHash: editSession.base_content_hash,
        },
        {
          editSessionId: input.editSessionId,
          memoId: id,
          expectedRevision: input.expectedRevision,
          expectedContentHash: input.expectedContentHash,
        },
      )
    ) {
      return {
        error: "edit_session_conflict",
        message: "The edit session is stale or belongs to another note.",
        status: 409,
      };
    }
  }

  const isPinned = input.isPinned ?? Boolean(current.is_pinned);
  const hasContentUpdate =
    input.notebookId !== undefined ||
    input.title !== undefined ||
    input.contentJson !== undefined ||
    input.contentMarkdown !== undefined ||
    input.tags !== undefined ||
    input.createdAt !== undefined ||
    input.updatedAt !== undefined;
  const now = isoNow();
  const updatedAt = input.updatedAt ?? now;

  if (!hasContentUpdate) {
    if (input.isPinned === undefined || isPinned === Boolean(current.is_pinned)) {
      if (commit) await db.batch([...commit.before, ...commit.after(id)]);
      const memo = await getMemoDetail(db, workspaceId, id);

      if (!memo) {
        return { error: "not_found", message: "Memo not found after update" };
      }

      return { memo };
    }

    await db.batch([
      ...(commit?.before ?? []),
      db
        .prepare(
          `UPDATE memos
           SET is_pinned = ?, updated_by = ?, updated_at = ?, created_at = COALESCE(?, created_at)
           WHERE id = ? AND workspace_id = ? AND is_deleted = 0`,
        )
        .bind(isPinned ? 1 : 0, actorLabel, updatedAt, input.createdAt ?? null, id, workspaceId),
      auditStatement(db, actor.actorType, actor.actorId, isPinned ? "memo.pin" : "memo.unpin", "memo", id, {}),
      ...(commit?.after(id) ?? []),
    ]);

    const memo = await getMemoDetail(db, workspaceId, id);

    if (!memo) {
      return { error: "not_found", message: "Memo not found after update" };
    }

    return { memo };
  }

  const currentContentJson = parseDoc(current.content_json);
  let contentMarkdown =
    input.contentMarkdown !== undefined
      ? input.contentMarkdown
      : input.contentJson !== undefined
        ? docToMarkdown(input.contentJson)
        : current.content_markdown;
  const currentIsHtml = hasHtmlDocumentMarker(current.content_markdown);
  let contentJson =
    input.contentJson !== undefined
      ? input.contentJson
      : input.contentMarkdown !== undefined && !hasHtmlDocumentMarker(contentMarkdown)
        ? markdownToDoc(contentMarkdown)
        : currentContentJson;
  let contentText = hasDocumentUpdate ? docToText(contentJson) : current.content_text;
  const currentTitle = normalizeMemoTitle(current.title);
  let title = input.title === undefined ? currentTitle : normalizeMemoTitle(input.title);
  const titleChanged = input.title !== undefined && title !== currentTitle;
  if (hasPosterDocumentMarker(current.content_markdown) && !parsePosterDocument(contentMarkdown)) {
    return { error: "poster_update_required", message: "Poster source must be edited on a supported client.", status: 409 };
  }
  if (hasPosterDocumentMarker(contentMarkdown) && !parsePosterDocument(contentMarkdown)) {
    return { error: "invalid_poster", message: "Invalid poster source.", status: 400 };
  }
  if (hasWhiteboardDocumentMarker(current.content_markdown) && !parseWhiteboardDocument(contentMarkdown)) {
    return { error: "whiteboard_update_required", message: "Whiteboard source must be edited on a supported client.", status: 409 };
  }
  if (hasWhiteboardDocumentMarker(contentMarkdown) && !parseWhiteboardDocument(contentMarkdown)) {
    return { error: "invalid_whiteboard", message: "Invalid whiteboard source.", status: 400 };
  }
  if (hasDocumentUpdate) {
    if (currentIsHtml && !hasHtmlDocumentMarker(contentMarkdown)) {
      return { error: "html_update_required", message: "HTML source must be edited on a supported client or with update_html_note.", status: 409 };
    }
    const htmlWrite = resolveHtmlWrite(contentMarkdown, {
      allowNewHtml: currentIsHtml || Boolean(commit?.restoreRevision),
    });
    if ("error" in htmlWrite) {
      if (currentIsHtml && htmlWrite.error === "invalid_html") {
        return { error: "html_update_required", message: "HTML source must be edited on a supported client or with update_html_note.", status: 409 };
      }
      return htmlWrite;
    }
    if (htmlWrite.isHtml) {
      contentMarkdown = htmlWrite.contentMarkdown;
      contentJson = htmlWrite.contentJson;
      contentText = htmlWrite.contentText;
    }
  } else if (currentIsHtml && !parseHtmlDocument(contentMarkdown)) {
    return { error: "html_update_required", message: "HTML source must be edited on a supported client or with update_html_note.", status: 409 };
  }
  if (
    !input.allowDestructiveOverwrite &&
    isSuspiciousMemoOverwrite(current.title, current.content_text, title, contentText)
  ) {
    return {
      error: SUSPICIOUS_MEMO_OVERWRITE_ERROR,
      message: SUSPICIOUS_MEMO_OVERWRITE_MESSAGE,
    };
  }
  const tags = input.tags === undefined ? parseJsonArray(current.tags_json) : normalizeTags(input.tags);
  const excerpt = createExcerpt(contentText);
  const notebookId = input.notebookId ?? current.notebook_id;
  const currentTable = parseTableDocument(current.content_markdown);
  const nextTable = parseTableDocument(contentMarkdown);
  if (hasDocumentUpdate && nextTable && !commit?.restoreRevision) {
    // Full-document writes must include every previous event or its explicit cleanup marker.
    // Restores use their own revision-bound path. Never let a stale client resurrect cleared history.
    if (currentTable?.history) {
      const conflict = { error: "content_conflict", message: "Table history changed. Reload the table before saving.", status: 409 } as const;
      if (!nextTable.history) return conflict;
      try {
        const merged = mergeTableHistory(currentTable.history, nextTable.history);
        const acceptedIds = new Set(merged.events.map(event => event.id));
        if (acceptedIds.size !== nextTable.history.events.length || merged.deleted.length !== nextTable.history.deleted.length
          || nextTable.history.events.some(event => !acceptedIds.has(event.id))) return conflict;
      } catch {
        return conflict;
      }
    }
    try {
      validateTableCalculationWrite(nextTable, currentTable);
      if (nextTable.history) {
        const knownIds = new Set(currentTable?.history?.events.map(event => event.id));
        const tracked = new Set(nextTable.fields.filter(field => field.trackHistory).map(field => field.id));
        if (nextTable.history.events.some(event => !knownIds.has(event.id) && (!tracked.has(event.fieldId) || event.actor !== undefined))) {
          throw new Error("Property history contains an untracked field or unverified actor");
        }
      }
    }
    catch (error) { return { error: "invalid_table_calculation", message: error instanceof Error ? error.message : String(error), status: 400 }; }
  }
  const page = current.row_table_id && current.row_record_id && titleChanged && !currentTable
    ? await readPageRow(db, workspaceId, current.row_table_id, current.row_record_id) : null;
  let pageEdit: TableDocument | null = null;
  if (page) {
    try {
      pageEdit = updateTableCell({ ...page.document, records: page.current ? [page.record] : page.document.records },
        page.record.id, page.pageField.id, input.title?.trim() ?? "");
      title = normalizeMemoTitle(String(pageEdit.records.find(row => row.id === page.record.id)!.cells[page.pageField.id] ?? ""));
      if (!MemoCreateSchema.shape.title.safeParse(title).success) throw new Error("The row title exceeds the note title limit");
    } catch (error) {
      return { error: "invalid_table_calculation", message: error instanceof Error ? error.message : String(error), status: 400 };
    }
  }
  const currentPageField = getTablePageField(currentTable);
  const preservedPageField = currentPageField ? nextTable?.fields.find((field) => field.id === currentPageField.id) : undefined;
  if (!commit?.restoreRevision && currentPageField && nextTable && !getTablePageField(nextTable)
    && preservedPageField?.type === "text" && preservedPageField.page === undefined) {
    // Older clients omit the flag. An explicit false still switches pages off.
    preservedPageField.page = true;
    contentMarkdown = buildTableDocumentMarkdown(nextTable).markdown;
  }
  if (!commit?.restoreRevision && currentTable && !nextTable) {
    return {
      error: "table_update_required",
      message: "Structured table content must stay a structured table.",
      status: 409,
    };
  }
  if (!commit?.restoreRevision && currentTable && nextTable && nextTable.schemaVersion < currentTable.schemaVersion) {
    return {
      error: "content_conflict",
      message: "This table uses named views. Update your client and reload the table before saving.",
      status: 409,
    };
  }
  const activeTable = hasDocumentUpdate && nextTable ? await readActiveTableStorage(db, workspaceId, id) : null;
  const currentWhiteboard = parseWhiteboardDocument(current.content_markdown);
  const nextWhiteboard = parseWhiteboardDocument(contentMarkdown);
  const contentHash = hasDocumentUpdate ? await sha256(contentMarkdown + JSON.stringify(contentJson)) : current.content_hash;
  const unchanged =
    notebookId === current.notebook_id
    && !titleChanged
    && JSON.stringify(tags) === current.tags_json
    && isPinned === Boolean(current.is_pinned)
    && contentHash === current.content_hash
    && input.createdAt === undefined
    && input.updatedAt === undefined;

  if (unchanged) {
    if (commit) await db.batch([...commit.before, ...commit.after(id)]);
    return { memo: mapMemoDetail(current) };
  }

  const sharedRevision = activeTable
    ? (activeTable.revision ?? 0) + 1
    : nextTable ? current.shared_table_revision ?? null : null;
  const stored = sharedRevision !== null && nextTable ? compactSharedMemo({ ...nextTable, ...(nextTable.history ? { historyRef: sharedRevision, ...(commit?.restoreRevision && activeTable?.revision != null ? { historySince: activeTable.revision } : {}) } : {}) }) : {
    content_json: JSON.stringify(contentJson), content_markdown: contentMarkdown, content_text: contentText,
  };
  const nextRevision = current.revision + 1;
  const migratedRevision = currentTable && current.stored_shared_table_revision == null ? activeTable?.revision : null;
  const historySource = migratedRevision == null ? current : { ...current, shared_table_revision: migratedRevision };
  const revisionStatements = (migratedRevision != null || commit?.restoreRevision ||
    await shouldSnapshotMemoRevisionService(db, current, title, JSON.stringify(tags), contentHash, updatedAt))
    ? [createMemoRevisionStatementService(db, historySource, actorLabel, updatedAt)]
    : [];

  // Shared revisions can still reference a removed attachment after the current row changes.
  const removedAttachmentIds = !activeTable && current.shared_table_revision == null && currentTable && nextTable
    ? [...listTableAttachmentResourceIds(currentTable)].filter((resourceId) => !listTableAttachmentResourceIds(nextTable).has(resourceId))
    : [];
  const releasedResources = removedAttachmentIds.length
    ? await db.prepare(
      `SELECT id, object_key, storage_config_id
       FROM resources
       WHERE memo_id = ? AND is_deleted = 0 AND id IN (${removedAttachmentIds.map(() => "?").join(", ")})`,
    ).bind(id, ...removedAttachmentIds).all<ReleasedTableResource & { object_key: string; storage_config_id: string }>()
    : { results: [] };
  const currentDoc = parseDoc(current.content_json);
  const nextEmbeddedCanvasIds = hasDocumentUpdate && !nextTable && !nextWhiteboard
    ? listEmbeddedCanvasResourceIds(contentJson)
    : [];
  const currentEmbeddedCanvasIds = hasDocumentUpdate && !nextTable && !nextWhiteboard
    ? listEmbeddedCanvasResourceIds(currentDoc)
    : [];
  const releasedWhiteboardRows = hasDocumentUpdate && nextWhiteboard
    ? await collectReleasedWhiteboardResources(
      db,
      id,
      current.updated_at,
      currentWhiteboard,
      nextWhiteboard,
      revisionStatements.length > 0,
    )
    : [];
  const releasedEmbeddedCanvasRows = hasDocumentUpdate && !nextTable && !nextWhiteboard
    && (nextEmbeddedCanvasIds.length > 0 || currentEmbeddedCanvasIds.length > 0)
    ? await collectReleasedEmbeddedCanvasResources(
      db,
      id,
      current.updated_at,
      currentEmbeddedCanvasIds,
      nextEmbeddedCanvasIds,
      revisionStatements.length > 0,
    )
    : [];
  const releasedResourceRows = [
    ...(releasedResources.results ?? []).map((row) => ({
      id: row.id,
      objectKey: row.object_key,
      storageConfigId: row.storage_config_id,
    })),
    ...releasedWhiteboardRows,
    ...releasedEmbeddedCanvasRows,
  ];
  const releaseResourceStatements = releasedResourceRows.map((resource) => db.prepare(
    `UPDATE resources SET is_deleted = 1, deleted_at = ?, updated_at = ? WHERE id = ? AND memo_id = ? AND is_deleted = 0`,
  ).bind(updatedAt, updatedAt, resource.id, id));
  const editSessionStatements = editSession
    ? [
        db.prepare(
          `UPDATE memo_edit_sessions
           SET base_revision = ?, base_content_hash = ?, updated_at = ?
           WHERE id = ? AND memo_id = ? AND base_revision = ? AND base_content_hash = ?`,
        ).bind(nextRevision, contentHash, updatedAt, editSession.id, id, current.revision, current.content_hash),
      ]
    : requireEditSession
      ? [
          db.prepare(
            `UPDATE memo_edit_sessions
             SET base_revision = ?, base_content_hash = ?, updated_at = ?
             WHERE memo_id = ? AND actor_type = ? AND actor_id IS ?
               AND base_revision = ? AND base_content_hash = ? AND expires_at > ?`,
          ).bind(
            nextRevision,
            contentHash,
            updatedAt,
            id,
            actor.actorType,
            actor.actorId,
            current.revision,
            current.content_hash,
            updatedAt,
          ),
        ]
      : [];

  const statements = [
    ...(commit?.before ?? []),
    ...revisionStatements,
    ...releaseResourceStatements,
    db
      .prepare(
        `UPDATE memos
         SET notebook_id = ?, title = ?, excerpt = ?, tags_json = ?, is_pinned = ?, updated_by = ?, updated_at = ?, created_at = COALESCE(?, created_at)
         WHERE id = ? AND workspace_id = ? AND is_deleted = 0
           AND EXISTS (SELECT 1 FROM notebooks n WHERE n.id = ? AND n.workspace_id = ? AND n.is_deleted = 0)`,
      )
      .bind(notebookId, title, excerpt, JSON.stringify(tags), isPinned ? 1 : 0, actorLabel, updatedAt, input.createdAt ?? null, id, workspaceId, notebookId, workspaceId),
    db
      .prepare(
        `UPDATE memo_contents
         SET content_json = ?, content_markdown = ?, content_text = ?, content_hash = ?,
             revision = ?, shared_table_revision = ?, updated_at = ?, created_at = COALESCE(?, created_at)
         WHERE memo_id = ?`,
      )
      .bind(stored.content_json, stored.content_markdown, stored.content_text, contentHash, nextRevision, sharedRevision, updatedAt, input.createdAt ?? null, id),
    upsertMemoSearchDocumentStatement(db, id, title, stored.content_text, tags.join(" ")),
    ...editSessionStatements,
    auditStatement(db, actor.actorType, actor.actorId, commit?.restoreRevision ? "memo.revision_restore" : "memo.update", "memo", id, {
      ...(commit?.restoreRevision ? { revisionId: commit.restoreRevision.id, restoredRevision: commit.restoreRevision.revision } : {}),
      revision: nextRevision,
      learning: {
        version: 1,
        workspaceId,
        fromNotebookId: current.notebook_id,
        toNotebookId: notebookId,
        beforeTags: JSON.parse(current.tags_json),
        afterTags: tags,
      },
    }),
    ...(commit?.after(id) ?? []),
  ];
  if (currentTable && !commit?.fromRowPage) {
    const remaining = new Set(nextTable?.records.map(row => row.id));
    const deleted = currentTable.records.filter(row => !remaining.has(row.id)).map(row => row.id);
    const effectiveTable = nextTable ?? currentTable;
    const effectivePageField = getTablePageField(effectiveTable);
    const switchedPageField = !commit?.restoreRevision && Boolean(effectivePageField) && currentPageField?.id !== effectivePageField?.id;
    let syncedRows = nextTable?.records ?? [];
    if (switchedPageField) {
      syncedRows = [];
    } else if (!commit?.restoreRevision && effectivePageField && nextTable) {
      const previousCells = new Map(currentTable.records.map((row) => [row.id, row.cells[effectivePageField.id]]));
      syncedRows = nextTable.records.filter((row) => previousCells.get(row.id) !== row.cells[effectivePageField.id]);
    }
    statements.push(...await rowPageWrites(db, workspaceId, id, effectiveTable,
      syncedRows, deleted, actor, actorLabel, updatedAt));
  }
  // Recheck inside the atomic batch in case another edit landed after the initial read.
  const guardRevision = currentIsHtml || !!current.row_table_id || sharedRevision !== null
    || current.shared_table_revision != null || !!currentTable || !!nextTable;
  if (guardRevision) {
    statements.unshift(db.prepare(
      `INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (
        SELECT 1 FROM memos m JOIN memo_contents c ON c.memo_id = m.id
        JOIN notebooks n ON n.id = ? AND n.workspace_id = m.workspace_id AND n.is_deleted = 0
        WHERE m.id = ? AND m.workspace_id = ? AND m.is_deleted = 0 AND c.revision = ? AND c.content_hash = ?)`,
    ).bind(notebookId, id, workspaceId, current.revision, current.content_hash));
  }
  try {
    if (page && current.row_table_id) {
      await assertRowPageWrite(db, workspaceId, actor, new Set([page.notebookId]));
      if (page.current) {
        const record = pageEdit!.records.find(row => row.id === page.record.id)!;
        const knownEvents = new Set(page.document.history?.events.map(event => event.id));
        const knownDeleted = new Set(page.document.history?.deleted);
        const historyDelta = pageEdit!.history ? {
          events: pageEdit!.history.events.filter(event => !knownEvents.has(event.id)),
          deleted: pageEdit!.history.deleted.filter(eventId => !knownDeleted.has(eventId)),
        } : undefined;
        const hasHistoryDelta = !!historyDelta && (historyDelta.events.length > 0 || historyDelta.deleted.length > 0);
        await applySharedMemoRecords(db, workspaceId, page.current, page.document, { puts: [record], deletes: [], ...(hasHistoryDelta ? { history: historyDelta } : {}) },
          actor, actorLabel, () => statements, true);
      } else {
        const next = pageEdit!;
        const { markdown, fallback } = buildTableDocumentMarkdown(next);
        const saved = await updateMemoRecord(db, workspaceId, current.row_table_id, {
          expectedRevision: page.revision, contentMarkdown: markdown, contentJson: markdownToDoc(fallback),
        }, actor, actorLabel, false, { before: statements, after: () => [], fromRowPage: true });
        if ("error" in saved) return saved;
      }
    } else if (activeTable && nextTable && activeTable.revision !== null) {
      await new SharedTableStore(db).saveMemoDocument(workspaceId, id, activeTable.revision, currentTable, nextTable, statements, Boolean(commit?.restoreRevision));
    } else {
      const initialization = activeTable && nextTable
        ? new SharedTableStore(db).planMemoInitialization(workspaceId, id, nextTable, activeTable.run_id)
        : [];
      await db.batch([...statements, ...initialization]);
    }
  } catch (error) {
    if (error instanceof AppError && error.code === "revision_conflict") {
      return { error: error.code, message: error.message, status: error.status };
    }
    if (guardRevision) {
      const latest = await db.prepare(`SELECT revision FROM memo_contents WHERE memo_id = ?`).bind(id).first<number>("revision");
      if (latest !== current.revision) return { error: "revision_conflict", message: "Memo was updated elsewhere. Reload before saving.", status: 409 };
    }
    // The backfill can publish revision 1 after this save planned to insert it.
    // Re-plan against that revision with the original memo preconditions.
    if (activeTable?.revision === null && (await readActiveTableStorage(db, workspaceId, id))?.revision != null)
      throw new AppError("table_migration_in_progress", "Shared records became active during this save", 409);
    throw error;
  }

  if (sharedRevision !== null) {
    return { memo: mapMemoDetail({
      ...current,
      title, notebook_id: notebookId, tags_json: JSON.stringify(tags), excerpt, is_pinned: Number(isPinned),
      content_text: contentText, content_json: JSON.stringify(contentJson), content_markdown: contentMarkdown,
      content_hash: contentHash, revision: nextRevision, shared_table_revision: sharedRevision,
      updated_at: updatedAt, created_at: input.createdAt ?? current.created_at,
    }), releasedResources: releasedResourceRows };
  }
  const memo = await getMemoDetail(db, workspaceId, id);

  if (!memo) {
    return { error: "not_found", message: "Memo not found after update" };
  }

  return { memo, releasedResources: releasedResourceRows };
});
