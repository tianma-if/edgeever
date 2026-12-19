import {
  createHtmlDocument,
  htmlFallbackMarkdown,
  markdownToDoc,
  parseHtmlDocument,
  serializeHtmlDocument,
  HTML_DOCUMENT_MAX_HEIGHT,
  HTML_DOCUMENT_MAX_SOURCE_LENGTH,
  HTML_DOCUMENT_MIN_HEIGHT,
  type MemoDetail,
} from "@edgeever/shared";
import type { AppContext, AuthContext } from "./api-context";
import { AppError } from "./app-error";
import { getOptionalStringArray, getRequiredString } from "./mcp-json-rpc";
import type { McpToolDependencies } from "./mcp-tool-service";
import { assertScope, getActorLabel, getAuditActor } from "./request-auth";
import { assertNotebookAccess, type NotebookAccess } from "./token-notebook-access";

export const HTML_MCP_TOOL_NAMES = new Set([
  "get_html_note",
  "create_html_note",
  "update_html_note",
]);

type HtmlMcpHelpers = {
  notebookAccess: NotebookAccess;
  assertMemoAccess: (memo: { notebookId: string }, kind: "read" | "write", action: string) => void;
  dependencies: Pick<McpToolDependencies, "createMemoRecord" | "getMemoDetail" | "updateMemoRecord">;
};

const htmlNoteMeta = (memo: Pick<MemoDetail, "id" | "title" | "notebookId" | "revision" | "updatedAt">) => ({
  id: memo.id,
  title: memo.title,
  notebookId: memo.notebookId,
  revision: memo.revision,
  updatedAt: memo.updatedAt,
});

const requiredHtmlSource = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) {
    throw new AppError("invalid_params", "html is required", 400);
  }
  if (value.length > HTML_DOCUMENT_MAX_SOURCE_LENGTH) {
    throw new AppError("invalid_params", `html must have at most ${HTML_DOCUMENT_MAX_SOURCE_LENGTH} characters`, 400);
  }
  return value;
};

const optionalHtmlHeight = (value: unknown) => {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < HTML_DOCUMENT_MIN_HEIGHT || value > HTML_DOCUMENT_MAX_HEIGHT) {
    throw new AppError("invalid_params", `height must be an integer from ${HTML_DOCUMENT_MIN_HEIGHT} to ${HTML_DOCUMENT_MAX_HEIGHT}`, 400);
  }
  return value;
};

export const callHtmlMcpTool = async (
  c: AppContext,
  auth: AuthContext,
  name: string,
  args: Record<string, unknown>,
  helpers: HtmlMcpHelpers,
) => {
  const { notebookAccess, assertMemoAccess, dependencies } = helpers;
  const { createMemoRecord, getMemoDetail, updateMemoRecord } = dependencies;

  switch (name) {
    case "get_html_note": {
      assertScope(auth, "read:memos");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, getRequiredString(args.memoId, "memoId"));
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this HTML note");
      const document = parseHtmlDocument(memo.contentMarkdown);
      if (!document) throw new AppError("not_html", "Memo is not an HTML note", 400);
      return { memo: htmlNoteMeta(memo), html: document.html, height: document.height };
    }
    case "create_html_note": {
      assertScope(auth, "write:memos");
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      assertNotebookAccess(notebookAccess, "write", notebookId, "create an HTML note");
      const title = getRequiredString(args.title, "title");
      if (title.length > 160) throw new AppError("invalid_params", "title must have at most 160 characters", 400);
      const html = requiredHtmlSource(args.html);
      const height = optionalHtmlHeight(args.height);
      let document;
      try {
        document = createHtmlDocument(html, height);
      } catch {
        throw new AppError("invalid_params", "HTML source or height is invalid", 400);
      }
      const contentMarkdown = serializeHtmlDocument(document);
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId,
        title,
        contentMarkdown,
        contentJson: markdownToDoc(htmlFallbackMarkdown(document)),
        tags: getOptionalStringArray(args.tags),
      }, getAuditActor(c), getActorLabel(c));
      return { memo: htmlNoteMeta(memo), html: document.html, height: document.height };
    }
    case "update_html_note": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "edit this HTML note");
      const current = parseHtmlDocument(memo.contentMarkdown);
      if (!current) throw new AppError("not_html", "Memo is not an HTML note", 400);
      const expectedRevision = args.expectedRevision === undefined ? undefined : args.expectedRevision;
      if (expectedRevision !== undefined && (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 0)) {
        throw new AppError("invalid_params", "expectedRevision must be a non-negative integer", 400);
      }
      if (expectedRevision !== undefined && expectedRevision !== memo.revision) {
        throw new AppError("revision_conflict", "HTML note changed. Read it again before editing.", 409);
      }
      if (args.html === undefined && args.title === undefined && args.height === undefined) {
        throw new AppError("invalid_params", "Provide html, title, or height to update", 400);
      }
      const html = args.html === undefined ? current.html : requiredHtmlSource(args.html);
      const height = optionalHtmlHeight(args.height) ?? current.height;
      const title = args.title === undefined ? memo.title ?? "" : getRequiredString(args.title, "title");
      if (title.length > 160) throw new AppError("invalid_params", "title must have at most 160 characters", 400);
      let document;
      try {
        document = createHtmlDocument(html, height);
      } catch {
        throw new AppError("invalid_params", "HTML source or height is invalid", 400);
      }
      const contentMarkdown = serializeHtmlDocument(document);
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        // Even a title-only request carries the source from the read above.
        expectedRevision: expectedRevision ?? memo.revision,
        title,
        contentMarkdown,
        contentJson: markdownToDoc(htmlFallbackMarkdown(document)),
        allowDestructiveOverwrite: true,
      }, getAuditActor(c), getActorLabel(c));
      if (!("memo" in result)) throw new AppError(result.error, result.message, result.status ?? 409);
      return { memo: htmlNoteMeta(result.memo), html: document.html, height: document.height };
    }
    default:
      throw new AppError("unknown_tool", `Unknown HTML tool: ${name}`, 400);
  }
};
