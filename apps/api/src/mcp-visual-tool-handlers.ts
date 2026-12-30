import {
  compileInfographicNote,
  DIAGRAM_DEFAULT_THEME,
  docToText,
  INFOGRAPHIC_SCHEMA_VERSION,
  infographicFallbackMarkdown,
  markdownToDoc,
  parseDiagramDocument,
  parsePosterDocument,
  serializeDiagramDocument,
  serializeInfographicDocument,
  serializePosterDocument,
  stripInfographicDocumentMarker,
  type MemoDetail,
} from "@edgeever/shared";
import type { AppContext, AuthContext } from "./api-context";
import { AppError } from "./app-error";
import {
  applyDiagramOperations,
  diagramSemanticGraph,
  memoWithoutDiagramPayload,
  parseDiagramMemoIr,
} from "./mcp-diagram-tools";
import { encodeBase64Data, getOptionalString, getOptionalStringArray, getRequiredString } from "./mcp-json-rpc";
import { applyPosterEdits, compilePosterMemo, posterCapabilities } from "./mcp-poster-tools";
import type { McpToolDependencies } from "./mcp-tool-service";
import { resolveObjectStorage } from "./object-storage";
import { posterRenderJob, readPosterRenderJob, requestPosterRender } from "./poster-render-service";
import { assertScope, getActorLabel, getAuditActor } from "./request-auth";
import { getResourceRow, listResourcesForMemo, mapResource } from "./resource-service";
import { assertNotebookAccess, type NotebookAccess } from "./token-notebook-access";

export const VISUAL_MCP_TOOL_NAMES = new Set([
  "create_infographic_memo",
  "create_diagram_memo",
  "create_poster_memo",
  "request_poster_render",
  "get_poster_render_job",
  "get_poster_capabilities",
  "get_poster_preview",
  "export_poster",
  "get_poster",
  "update_poster",
  "get_diagram",
  "update_diagram",
]);

export const memoWithoutInfographicPayload = (memo: MemoDetail) => {
  const contentMarkdown = stripInfographicDocumentMarker(memo.contentMarkdown);
  const contentJson = markdownToDoc(contentMarkdown);
  return { ...memo, contentMarkdown, contentJson, contentText: docToText(contentJson) };
};

type VisualMcpHelpers = {
  notebookAccess: NotebookAccess;
  assertMemoAccess: (memo: { notebookId: string }, kind: "read" | "write", action: string) => void;
  dependencies: Pick<
    McpToolDependencies,
    "createMemoRecord" | "getMemoDetail" | "updateMemoRecord"
  >;
};

export const callVisualMcpTool = async (
  c: AppContext,
  auth: AuthContext,
  name: string,
  args: Record<string, unknown>,
  helpers: VisualMcpHelpers,
) => {
  const { notebookAccess, assertMemoAccess, dependencies } = helpers;
  const { createMemoRecord, getMemoDetail, updateMemoRecord } = dependencies;

  switch (name) {
    case "create_infographic_memo": {
      assertScope(auth, "write:memos");
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      assertNotebookAccess(notebookAccess, "write", notebookId, "create an infographic memo");
      const template = getRequiredString(args.template, "template");
      const compiled = compileInfographicNote(template, args.data);
      if (!compiled.ok) throw new AppError("invalid_params", compiled.message, 400);
      const document = { schemaVersion: INFOGRAPHIC_SCHEMA_VERSION, syntax: compiled.syntax };
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId,
        title: getOptionalString(args.title) ?? compiled.title,
        contentMarkdown: serializeInfographicDocument(document),
        contentJson: markdownToDoc(infographicFallbackMarkdown(document)),
        tags: getOptionalStringArray(args.tags),
      }, getAuditActor(c), getActorLabel(c));
      return {
        memo: memoWithoutInfographicPayload(memo),
        infographic: true,
        template,
        revision: memo.revision,
      };
    }
    case "create_diagram_memo": {
      assertScope(auth, "write:memos");
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      assertNotebookAccess(notebookAccess, "write", notebookId, "create a diagram memo");
      const ir = parseDiagramMemoIr(args);
      const { compileDiagramIr } = await import("@edgeever/shared/diagram-layout");
      // Generated mind maps and flowcharts start with the editor's default
      // theme even when an agent supplies an arbitrary color scheme.
      const document = compileDiagramIr(ir.kind === "mind-map" || ir.kind === "flowchart"
        ? { ...ir, theme: DIAGRAM_DEFAULT_THEME }
        : ir);
      const contentMarkdown = serializeDiagramDocument(document);
      const parsed = parseDiagramDocument(contentMarkdown);
      if (!parsed || (parsed.summaries?.length ?? 0) !== (ir.summaries?.length ?? 0)) {
        throw new AppError("invalid_params", "The diagram graph could not be compiled", 400);
      }
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId,
        title: getOptionalString(args.title) ?? undefined,
        contentMarkdown,
        tags: getOptionalStringArray(args.tags),
      }, getAuditActor(c), getActorLabel(c));

      return {
        memo: memoWithoutDiagramPayload(memo),
        diagramKind: document.kind,
        diagram: diagramSemanticGraph(document),
      };
    }
    case "create_poster_memo": {
      assertScope(auth, "write:memos");
      assertNotebookAccess(notebookAccess, "write", getRequiredString(args.notebookId, "notebookId"), "create a poster memo");
      const { args: input, document } = compilePosterMemo(args);
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId: input.notebookId, title: input.title,
        contentMarkdown: serializePosterDocument(document), tags: input.tags,
      }, getAuditActor(c), getActorLabel(c));
      return { memo: { id: memo.id, title: memo.title, notebookId: memo.notebookId, revision: memo.revision }, poster: true, template: input.template, format: input.format };
    }
    case "request_poster_render": {
      assertScope(auth, "write:memos");
      assertScope(auth, "write:resources");
      const renderMemo = await getMemoDetail(c.env.storage.db, auth.workspaceId, getRequiredString(args.memoId, "memoId"));
      if (!renderMemo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(renderMemo, "write", "request a poster render");
      const input = {
        workspace: auth.workspaceId,
        memoId: renderMemo.id,
        revision: args.expectedRevision as number,
        templateId: getOptionalString(args.templateId) ?? undefined,
      };
      return c.env.enqueuePosterRender
        ? c.env.enqueuePosterRender(input)
        : requestPosterRender(c.env.storage.db, input);
    }
    case "get_poster_render_job": {
      assertScope(auth, "read:memos");
      const row = await readPosterRenderJob(c.env.storage.db, auth.workspaceId, getRequiredString(args.jobId, "jobId"));
      if (!row) throw new AppError("not_found", "Render task not found", 404);
      if (notebookAccess.restricted) {
        const jobMemo = await getMemoDetail(c.env.storage.db, auth.workspaceId, row.memo_id);
        if (!jobMemo) throw new AppError("not_found", "Render task not found", 404);
        assertMemoAccess(jobMemo, "read", "read this render task");
      }
      return posterRenderJob(row);
    }
    case "get_poster_capabilities": {
      assertScope(auth, "read:memos");
      return posterCapabilities();
    }
    case "get_poster_preview":
    case "export_poster": {
      assertScope(auth, "read:memos");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, getRequiredString(args.memoId, "memoId"));
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this poster");
      const poster = parsePosterDocument(memo.contentMarkdown);
      if (!poster) throw new AppError("not_poster", "Memo is not an editable poster", 400);
      if (name === "export_poster" && args.format === "source") {
        return { memoId: memo.id, revision: memo.revision, filename: `${(memo.title || "poster").replace(/[\\/:*?"<>|]/g, "_")}.json`, mimeType: "application/json", content: JSON.stringify(poster, null, 2) };
      }
      if (name === "export_poster" && args.format !== "saved_preview") throw new AppError("invalid_params", "Choose source or saved_preview", 400);
      assertScope(auth, "read:resources");
      const row = poster.previewResourceId ? await getResourceRow(c.env.storage.db, auth.workspaceId, poster.previewResourceId) : null;
      if (!row || row.memo_id !== memo.id || row.kind !== "image") {
        const unavailable = { available: false, memoId: memo.id, revision: memo.revision, reason: "browser_render_required", message: "No current rendered preview. Call request_poster_render with this revision and wait for an online desktop/Web workspace, or open and save the poster editor. Never present source or an old image as a current preview." };
        if (name === "export_poster") throw new AppError("preview_unavailable", unavailable.message, 409);
        return unavailable;
      }
      if (!["image/png", "image/jpeg", "image/webp"].includes(row.mime_type ?? "")) throw new AppError("preview_unavailable", "Preview is not a supported rendered image", 409);
      const maxPreviewBytes = 4 * 1024 * 1024;
      if (row.byte_size > maxPreviewBytes) throw new AppError("preview_too_large", "Preview exceeds 4 MiB. Export through the browser editor.", 413);
      const storage = await resolveObjectStorage(c.env, row.storage_config_id);
      const object = await storage.store.get(row.object_key);
      if (!object) throw new AppError("preview_unavailable", "The preview image file is missing", 409);
      if (object.size > maxPreviewBytes) {
        await object.body.cancel();
        throw new AppError("preview_too_large", "Preview exceeds 4 MiB. Export through the browser editor.", 413);
      }
      const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
      if (!bytes.length || bytes.length > maxPreviewBytes) throw new AppError("preview_unavailable", "Invalid preview image size", 409);
      return { available: true, memoId: memo.id, revision: memo.revision, resource: mapResource(row), renderer: "browser", image: { data: encodeBase64Data(bytes), mimeType: row.mime_type! } };
    }
    case "get_poster": {
      assertScope(auth, "read:memos");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, getRequiredString(args.memoId, "memoId"));
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this poster");
      const poster = parsePosterDocument(memo.contentMarkdown);
      if (!poster) throw new AppError("not_poster", "Memo is not an editable poster", 400);
      return { memo: { id: memo.id, title: memo.title, notebookId: memo.notebookId, revision: memo.revision }, poster };
    }
    case "update_poster": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "edit this poster");
      if (memo.revision !== args.expectedRevision) throw new AppError("revision_conflict", "Poster changed. Read it again before editing.", 409);
      const current = parsePosterDocument(memo.contentMarkdown);
      if (!current) throw new AppError("not_poster", "Memo is not an editable poster", 400);
      const mutation = applyPosterEdits(args, current);
      const images = mutation.document.elements.filter(element => element.type === "image");
      if (images.length) {
        const owned = new Set((await listResourcesForMemo(c.env.storage.db, auth.workspaceId, memo.id))
          .filter(resource => resource.kind === "image").map(resource => resource.id));
        if (images.some(image => !owned.has(image.resourceId))) {
          throw new AppError("invalid_params", "Poster images must be active image resources belonging to this memo", 400);
        }
      }
      if (args.dryRun === true || !mutation.changed) return { dryRun: args.dryRun === true, memo, poster: mutation.document, changed: mutation.changed };
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        expectedRevision: args.expectedRevision, contentMarkdown: serializePosterDocument(mutation.document),
      }, getAuditActor(c), getActorLabel(c));
      if (result.error !== undefined) throw new AppError(result.error, result.message, result.status ?? 400);
      return { memo: result.memo, poster: mutation.document, changed: true };
    }
    case "get_diagram": {
      assertScope(auth, "read:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this diagram");
      const document = parseDiagramDocument(memo.contentMarkdown);
      if (!document) throw new AppError("not_diagram", "Memo is not an editable diagram", 400);
      return {
        memo: { id: memo.id, title: memo.title, revision: memo.revision, updatedAt: memo.updatedAt },
        diagram: diagramSemanticGraph(document, args.includeLayout === true),
      };
    }
    case "update_diagram": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      if (typeof args.expectedRevision !== "number" || !Number.isInteger(args.expectedRevision) || args.expectedRevision < 0) {
        throw new AppError("invalid_params", "expectedRevision must be a non-negative integer", 400);
      }
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "edit this diagram");
      if (memo.revision !== args.expectedRevision) {
        throw new AppError("revision_conflict", "Diagram was updated elsewhere. Read it again before applying operations.", 409);
      }
      const current = parseDiagramDocument(memo.contentMarkdown);
      if (!current) throw new AppError("not_diagram", "Memo is not an editable diagram", 400);
      const mutation = await applyDiagramOperations(args, current);
      if (args.dryRun === true) {
        return {
          dryRun: true,
          memo: { id: memo.id, title: memo.title, revision: memo.revision, updatedAt: memo.updatedAt },
          changes: mutation.changes,
          diagram: diagramSemanticGraph(mutation.document),
        };
      }
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        expectedRevision: args.expectedRevision,
        contentMarkdown: mutation.contentMarkdown,
      }, getAuditActor(c), getActorLabel(c));
      if (result.error !== undefined) {
        throw new AppError(result.error, result.message, result.status ?? 400);
      }
      return {
        memo: { id: result.memo.id, title: result.memo.title, revision: result.memo.revision, updatedAt: result.memo.updatedAt },
        changes: mutation.changes,
        diagram: diagramSemanticGraph(mutation.document),
      };
    }
    default:
      throw new Error(`Unknown visual tool: ${name}`);
  }
};
