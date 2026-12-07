import {
  ConnectorError,
  type ConnectorBrowseItem,
  type ConnectorBrowseParams,
  type ConnectorBrowseResult,
  type ConnectorDocument,
  type ConnectorExecutionContext,
  type ConnectorManifest,
  type ConnectorProvider,
  type ConnectorPullParams,
  type ConnectorPullResult,
  type ConnectorPushParams,
  type ConnectorPushResult,
  type ConnectorTestResult,
} from "../../contract";

const DEFAULT_FEISHU_BASE_URL = "https://open.feishu.cn";

export const feishuDocsManifest: ConnectorManifest = {
  id: "feishu-docs",
  category: "docs",
  name: "Feishu / Lark Docs",
  nameZh: "飞书文档",
  description: "Read and push Feishu / Lark Docx documents and Wiki nodes via an enterprise self-built app.",
  descriptionZh: "通过飞书自建应用凭证（App ID / App Secret）拉取或推送飞书云文档与知识库页面。",
  docsUrl: "https://open.feishu.cn/document/server-docs/docs/docs/docx-v1/document/get",
  runtimes: ["cloudflare", "docker", "desktop"],
  capabilities: ["browse", "pull", "push"],
  credentialFields: [
    {
      key: "appId",
      type: "text",
      label: "App ID",
      labelZh: "App ID",
      placeholder: "cli_xxxxxxxxxxxxxxxx",
      placeholderZh: "cli_xxxxxxxxxxxxxxxx",
      required: true,
    },
    {
      key: "appSecret",
      type: "secret",
      label: "App Secret",
      labelZh: "App Secret",
      placeholder: "Your Feishu app secret",
      placeholderZh: "飞书自建应用的 App Secret",
      description: "Grant docx:document, docs:document.content:read, docx:document.block:convert, and add the app to target docs/spaces.",
      descriptionZh: "需开通 docx:document、docs:document.content:read、docx:document.block:convert 权限，并将应用添加到目标文档或知识库协作者。",
      required: true,
    },
    {
      key: "baseUrl",
      type: "select",
      label: "Region Endpoint",
      labelZh: "服务区域",
      defaultValue: DEFAULT_FEISHU_BASE_URL,
      options: [
        { value: "https://open.feishu.cn", label: "Feishu China (open.feishu.cn)", labelZh: "飞书中国版 (open.feishu.cn)" },
        { value: "https://open.larksuite.com", label: "Lark Global (open.larksuite.com)", labelZh: "Lark 国际版 (open.larksuite.com)" },
      ],
      required: false,
    },
  ],
  bindingFields: [
    {
      key: "folderToken",
      type: "text",
      label: "Drive Folder Token (optional)",
      labelZh: "云空间文件夹 Token（可选）",
      placeholder: "fldcn...",
      placeholderZh: "fldcn...（留空则按文档列表或知识库空间拉取）",
      required: false,
    },
    {
      key: "wikiSpaceId",
      type: "text",
      label: "Wiki Space ID (optional)",
      labelZh: "知识库 Space ID（可选）",
      placeholder: "7123456789012345678",
      placeholderZh: "知识库空间 ID（需将应用加入空间成员）",
      required: false,
    },
    {
      key: "documentIds",
      type: "textarea",
      label: "Document URLs / Tokens (optional)",
      labelZh: "指定文档链接或 Token（可选，每行一个）",
      placeholder: "https://xxx.feishu.cn/docx/doxcn...\ndoxcn...",
      placeholderZh: "支持粘贴飞书文档链接或 document_id，每行一个",
      required: false,
    },
    {
      key: "maxItems",
      type: "number",
      label: "Max Docs Per Sync",
      labelZh: "单次最多拉取文档数",
      defaultValue: 20,
      required: false,
    },
  ],
  pushTargetFields: [
    {
      key: "folderToken",
      type: "text",
      label: "Drive Folder Token (optional, for new doc)",
      labelZh: "目标文件夹 Token（新建文档时可选）",
      placeholder: "fldcn...",
      placeholderZh: "fldcn...（留空则创建在应用根目录）",
      required: false,
    },
  ],
};

export const extractFeishuDocToken = (raw: string): string => {
  const trimmed = raw.trim();
  const docxMatch = trimmed.match(/\/(?:docx|docs)\/([A-Za-z0-9_-]+)/);
  if (docxMatch) return docxMatch[1];
  const wikiMatch = trimmed.match(/\/wiki\/([A-Za-z0-9_-]+)/);
  if (wikiMatch) return `wiki:${wikiMatch[1]}`;
  return trimmed;
};

type FeishuEnvelope<T> = {
  code: number;
  msg?: string;
  data?: T;
  tenant_access_token?: string;
  expire?: number;
};

const resolveFeishuBaseUrl = (context: ConnectorExecutionContext) =>
  String(context.config.baseUrl ?? DEFAULT_FEISHU_BASE_URL).replace(/\/+$/, "");

const getTenantAccessToken = async (context: ConnectorExecutionContext): Promise<string> => {
  const appId = String(context.config.appId ?? "").trim();
  const appSecret = String(context.secrets.appSecret ?? "").trim();
  if (!appId || !appSecret) {
    throw new ConnectorError("missing_connector_secret", "Feishu App ID and App Secret are required.", 400);
  }
  const fetcher = context.fetch ?? globalThis.fetch;
  const response = await fetcher(`${resolveFeishuBaseUrl(context)}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    signal: context.signal,
  });
  const payload = await response.json().catch(() => null) as FeishuEnvelope<never> | null;
  if (!response.ok || !payload || payload.code !== 0 || !payload.tenant_access_token) {
    throw new ConnectorError(
      "connector_auth_failed",
      payload?.msg || `Feishu authentication failed (HTTP ${response.status}).`,
      401,
    );
  }
  return payload.tenant_access_token;
};

const feishuApi = async <T>(
  context: ConnectorExecutionContext,
  token: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> => {
  const fetcher = context.fetch ?? globalThis.fetch;
  const response = await fetcher(`${resolveFeishuBaseUrl(context)}${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: context.signal,
  });
  const payload = await response.json().catch(() => null) as FeishuEnvelope<T> | null;
  if (!response.ok || !payload || payload.code !== 0) {
    throw new ConnectorError(
      response.status === 401 ? "connector_auth_failed" : "connector_upstream_error",
      payload?.msg || `Feishu API returned HTTP ${response.status} (code ${payload?.code ?? "unknown"}).`,
      response.status === 401 ? 401 : 502,
    );
  }
  return (payload.data ?? {}) as T;
};

const stripReadOnlyTableMergeInfo = (blocks: unknown[]): Record<string, unknown>[] =>
  blocks.map((raw) => {
    if (!raw || typeof raw !== "object") return {};
    const copy = { ...(raw as Record<string, unknown>) };
    if (copy.table && typeof copy.table === "object") {
      const table = { ...(copy.table as Record<string, unknown>) };
      if (table.property && typeof table.property === "object") {
        const property = { ...(table.property as Record<string, unknown>) };
        delete property.merge_info;
        table.property = property;
      }
      copy.table = table;
    }
    return copy;
  });

const resolveDocumentId = async (
  context: ConnectorExecutionContext,
  token: string,
  rawToken: string,
): Promise<{ documentId: string; url?: string }> => {
  const normalized = extractFeishuDocToken(rawToken);
  if (normalized.startsWith("wiki:")) {
    const wikiToken = normalized.slice("wiki:".length);
    const data = await feishuApi<{
      node?: { obj_token?: string; obj_type?: string };
    }>(context, token, `/open-apis/wiki/v2/spaces/get_node?token=${encodeURIComponent(wikiToken)}`);
    const objToken = data.node?.obj_token;
    if (!objToken || data.node?.obj_type !== "docx") {
      throw new ConnectorError(
        "unsupported_feishu_node",
        `Wiki node "${wikiToken}" is not a Docx document.`,
        400,
      );
    }
    return { documentId: objToken };
  }
  return { documentId: normalized };
};

const FENCE_OPEN_RE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const FEISHU_ENCODED_LINK_RE = /(\]\()(<)?((?:https?%3A%2F%2F|mailto%3A)[^\s)<>]+)(>)?(?=[ \t]*(?:["']|\)))/gi;
const DECODED_SAFE_SCHEME_RE = /^(?:https?:\/\/|mailto:)/i;
const SIMPLE_MARKDOWN_ESCAPE_RE = /\\([\\`*_{}[\]()#+\-.!|])/g;

const countQuoteDepth = (prefix: string): number => {
  let depth = 0;
  for (let i = 0; i < prefix.length; i += 1) {
    if (prefix[i] === ">") depth += 1;
  }
  return depth;
};

const sanitizeMarkdownLinkDestination = (url: string): string =>
  url
    .replace(/[\r\n]/g, "")
    .replace(/ /g, "%20")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E");

const decodeFeishuEncodedLinksInText = (text: string): string =>
  text.replace(
    FEISHU_ENCODED_LINK_RE,
    (match, openParen: string, openAngle: string | undefined, rawUrl: string, closeAngle: string | undefined, offset: number) => {
      if (offset > 0 && text[offset - 1] === "\\") return match;
      try {
        const decoded = decodeURIComponent(rawUrl);
        if (!DECODED_SAFE_SCHEME_RE.test(decoded)) return match;
        const safeUrl = sanitizeMarkdownLinkDestination(decoded);
        return `${openParen}${openAngle ?? ""}${safeUrl}${closeAngle ?? ""}`;
      } catch {
        return match;
      }
    },
  );

const decodeFeishuEncodedLinksInLine = (line: string): string => {
  let result = "";
  let i = 0;
  let segmentStart = 0;

  while (i < line.length) {
    if (line[i] === "\\" && i + 1 < line.length) {
      i += 2;
      continue;
    }
    if (line[i] === "`") {
      let tickEnd = i;
      while (tickEnd < line.length && line[tickEnd] === "`") tickEnd += 1;
      const ticks = line.slice(i, tickEnd);
      const closeIndex = line.indexOf(ticks, tickEnd);
      if (closeIndex !== -1) {
        result += decodeFeishuEncodedLinksInText(line.slice(segmentStart, i));
        result += line.slice(i, closeIndex + ticks.length);
        i = closeIndex + ticks.length;
        segmentStart = i;
        continue;
      }
      i = tickEnd;
      continue;
    }
    i += 1;
  }

  result += decodeFeishuEncodedLinksInText(line.slice(segmentStart));
  return result;
};

const stripDuplicateLeadingTitle = (lines: string[], title?: string): string[] => {
  const normalizedTitle = title?.trim();
  if (!normalizedTitle) return lines;

  let firstNonEmptyIndex = 0;
  while (firstNonEmptyIndex < lines.length && lines[firstNonEmptyIndex].trim() === "") {
    firstNonEmptyIndex += 1;
  }
  if (firstNonEmptyIndex >= lines.length) return lines;

  const headingMatch = lines[firstNonEmptyIndex].match(/^#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
  if (!headingMatch) return lines;

  const headingText = headingMatch[1].trim();
  const unescapedHeadingText = headingText.replace(SIMPLE_MARKDOWN_ESCAPE_RE, "$1").trim();
  if (headingText !== normalizedTitle && unescapedHeadingText !== normalizedTitle) {
    return lines;
  }

  return lines.slice(firstNonEmptyIndex + 1);
};

/**
 * Normalizes Feishu `docs/v1/content` Markdown exports:
 * - Decodes percent-encoded hyperlink destinations (`https%3A%2F%2F...`, `mailto%3A...`)
 *   outside fenced and inline code spans.
 * - Strips the redundant leading `# <document title>` heading that Feishu prepends when it
 *   matches the document title stored separately in EdgeEver.
 */
export const normalizeFeishuMarkdown = (raw: string, title?: string): string => {
  const initialLines = stripDuplicateLeadingTitle(raw.replace(/\r\n?/g, "\n").split("\n"), title);
  const normalized: string[] = [];
  let fence: { char: string; length: number; quoteDepth: number } | null = null;

  for (const line of initialLines) {
    const quoteMatch = line.match(/^((?:[ \t]*>[ \t]?)*)(.*)$/);
    const quotePrefix = quoteMatch?.[1] ?? "";
    const rest = quoteMatch?.[2] ?? line;
    const quoteDepth = countQuoteDepth(quotePrefix);

    if (fence && quoteDepth < fence.quoteDepth) {
      fence = null;
    }

    if (fence) {
      normalized.push(line);
      if (quoteDepth === fence.quoteDepth) {
        const trimmedRest = rest.trim();
        if (
          trimmedRest.length >= fence.length
          && [...trimmedRest].every((ch) => ch === fence!.char)
        ) {
          fence = null;
        }
      }
      continue;
    }

    const fenceOpenMatch = rest.match(FENCE_OPEN_RE);
    if (fenceOpenMatch) {
      const marker = fenceOpenMatch[1];
      const infoString = fenceOpenMatch[2] ?? "";
      if (!(marker[0] === "`" && infoString.includes("`"))) {
        fence = { char: marker[0], length: marker.length, quoteDepth };
        normalized.push(line);
        continue;
      }
    }

    normalized.push(decodeFeishuEncodedLinksInLine(line));
  }

  return normalized.join("\n").trim();
};

const fetchFeishuDoc = async (
  context: ConnectorExecutionContext,
  token: string,
  documentId: string,
  knownUrl?: string,
): Promise<ConnectorDocument> => {
  const meta = await feishuApi<{
    document?: { document_id?: string; title?: string; revision_id?: number };
  }>(context, token, `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}`);
  const title = meta.document?.title?.trim() || "Untitled Feishu Doc";
  const revision = meta.document?.revision_id !== undefined ? String(meta.document.revision_id) : undefined;

  let markdown = "";
  try {
    const contentData = await feishuApi<{ content?: string }>(
      context,
      token,
      `/open-apis/docs/v1/content?doc_token=${encodeURIComponent(documentId)}&doc_type=docx&content_type=markdown`,
    );
    markdown = normalizeFeishuMarkdown(contentData.content ?? "", title);
  } catch {
    const rawData = await feishuApi<{ content?: string }>(
      context,
      token,
      `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/raw_content`,
    );
    markdown = rawData.content?.trim() ?? "";
  }

  return {
    externalId: documentId,
    title,
    markdown: markdown || `# ${title}`,
    sourceUrl: knownUrl,
    revision,
  };
};

export const feishuDocsProvider: ConnectorProvider = {
  manifest: feishuDocsManifest,

  async testConnection(context: ConnectorExecutionContext): Promise<ConnectorTestResult> {
    await getTenantAccessToken(context);
    return {
      ok: true,
      accountLabel: String(context.config.appId ?? "Feishu App"),
    };
  },

  async browse(
    context: ConnectorExecutionContext,
    params: ConnectorBrowseParams,
  ): Promise<ConnectorBrowseResult> {
    const token = await getTenantAccessToken(context);
    const limit = Math.max(1, Math.min(params.limit ?? 30, 50));
    const parentId = params.parentId?.trim();

    if (parentId?.startsWith("wiki:")) {
      const spaceId = parentId.slice("wiki:".length);
      const query = new URLSearchParams({ page_size: String(limit) });
      if (params.cursor) query.set("page_token", params.cursor);
      const data = await feishuApi<{
        items?: Array<{
          node_token?: string;
          obj_token?: string;
          obj_type?: string;
          title?: string;
          obj_edit_time?: string;
        }>;
        has_more?: boolean;
        page_token?: string;
      }>(context, token, `/open-apis/wiki/v2/spaces/${encodeURIComponent(spaceId)}/nodes?${query.toString()}`);

      const items: ConnectorBrowseItem[] = (data.items ?? [])
        .filter((node) => node.obj_type === "docx" && node.obj_token)
        .map((node) => ({
          id: node.obj_token!,
          title: node.title?.trim() || node.obj_token!,
          kind: "document" as const,
          updatedAt: node.obj_edit_time
            ? new Date(Number(node.obj_edit_time) * 1000).toISOString()
            : undefined,
          selectable: true,
          parentId,
        }));
      return { items, nextCursor: data.has_more ? (data.page_token ?? null) : null };
    }

    const query = new URLSearchParams({ page_size: String(limit) });
    if (parentId) query.set("folder_token", parentId);
    if (params.cursor) query.set("page_token", params.cursor);
    const data = await feishuApi<{
      files?: Array<{
        token: string;
        name: string;
        type: string;
        url?: string;
        modified_time?: string;
      }>;
      has_more?: boolean;
      next_page_token?: string;
    }>(context, token, `/open-apis/drive/v1/files?${query.toString()}`);

    const needle = params.query?.trim().toLowerCase() ?? "";
    const items: ConnectorBrowseItem[] = (data.files ?? [])
      .filter((file) => file.type === "docx" || file.type === "folder")
      .filter((file) => !needle || file.name.toLowerCase().includes(needle))
      .map((file) => ({
        id: file.token,
        title: file.name,
        kind: file.type === "folder" ? "folder" : "document",
        url: file.url,
        updatedAt: file.modified_time
          ? new Date(Number(file.modified_time) * 1000).toISOString()
          : undefined,
        selectable: file.type === "docx",
        parentId: parentId || undefined,
      }));

    return {
      items,
      nextCursor: data.has_more ? (data.next_page_token ?? null) : null,
    };
  },

  async pull(
    context: ConnectorExecutionContext,
    params: ConnectorPullParams,
  ): Promise<ConnectorPullResult> {
    const token = await getTenantAccessToken(context);
    const maxItems = Math.max(1, Math.min(Number(params.limit ?? params.bindingConfig.maxItems ?? 20), 50));

    const targetList: Array<{ rawToken: string; url?: string }> = [];
    if (Array.isArray(params.selectedExternalIds) && params.selectedExternalIds.length > 0) {
      for (const id of params.selectedExternalIds.slice(0, maxItems)) {
        targetList.push({ rawToken: id });
      }
    } else {
      const explicitRaw = typeof params.bindingConfig.documentIds === "string"
        ? params.bindingConfig.documentIds
        : "";
      for (const line of explicitRaw.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean)) {
        targetList.push({ rawToken: line });
      }

      const folderToken = typeof params.bindingConfig.folderToken === "string"
        ? params.bindingConfig.folderToken.trim()
        : "";
      if (folderToken && targetList.length < maxItems) {
        const browseResult = await this.browse!(context, {
          parentId: folderToken,
          limit: maxItems - targetList.length,
        });
        for (const item of browseResult.items) {
          if (item.selectable) targetList.push({ rawToken: item.id, url: item.url });
        }
      }

      const wikiSpaceId = typeof params.bindingConfig.wikiSpaceId === "string"
        ? params.bindingConfig.wikiSpaceId.trim()
        : "";
      if (wikiSpaceId && targetList.length < maxItems) {
        const browseResult = await this.browse!(context, {
          parentId: `wiki:${wikiSpaceId}`,
          limit: maxItems - targetList.length,
        });
        for (const item of browseResult.items) {
          if (item.selectable) targetList.push({ rawToken: item.id, url: item.url });
        }
      }
    }

    const seen = new Set<string>();
    const documents: ConnectorDocument[] = [];
    for (const target of targetList.slice(0, maxItems)) {
      const resolved = await resolveDocumentId(context, token, target.rawToken);
      if (seen.has(resolved.documentId)) continue;
      seen.add(resolved.documentId);
      const doc = await fetchFeishuDoc(context, token, resolved.documentId, target.url ?? resolved.url);
      documents.push(doc);
    }

    return {
      documents,
      nextCursor: new Date().toISOString(),
      hasMore: false,
    };
  },

  async push(
    context: ConnectorExecutionContext,
    params: ConnectorPushParams,
  ): Promise<ConnectorPushResult> {
    const token = await getTenantAccessToken(context);
    let documentId: string;
    let created = false;

    if (params.targetExternalId?.trim()) {
      const resolved = await resolveDocumentId(context, token, params.targetExternalId);
      documentId = resolved.documentId;
      const existing = await feishuApi<{
        document?: { revision_id?: number };
      }>(context, token, `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}`);
      const remoteRevision = existing.document?.revision_id !== undefined
        ? String(existing.document.revision_id)
        : null;
      if (!params.force && params.expectedRevision && remoteRevision && remoteRevision !== params.expectedRevision) {
        throw new ConnectorError(
          "connector_push_conflict",
          "The Feishu document was modified remotely since the last sync. Re-run with force to overwrite.",
          409,
          { remoteRevision, expectedRevision: params.expectedRevision },
        );
      }

      // Remove existing top-level children before inserting converted blocks when overwriting
      const rootBlock = await feishuApi<{ block?: { children?: string[] } }>(
        context,
        token,
        `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/blocks/${encodeURIComponent(documentId)}`,
      );
      const existingChildCount = rootBlock.block?.children?.length ?? 0;
      if (existingChildCount > 0) {
        await feishuApi(
          context,
          token,
          `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/blocks/${encodeURIComponent(documentId)}/children/batch_delete`,
          {
            method: "DELETE",
            body: { start_index: 0, end_index: existingChildCount },
          },
        );
      }
    } else {
      const folderToken = typeof params.targetConfig?.folderToken === "string"
        ? params.targetConfig.folderToken.trim()
        : "";
      const createdData = await feishuApi<{
        document?: { document_id: string; revision_id?: number };
      }>(context, token, "/open-apis/docx/v1/documents", {
        method: "POST",
        body: {
          title: params.title.slice(0, 200) || "Untitled",
          ...(folderToken ? { folder_token: folderToken } : {}),
        },
      });
      if (!createdData.document?.document_id) {
        throw new ConnectorError("connector_upstream_error", "Feishu did not return a document_id.", 502);
      }
      documentId = createdData.document.document_id;
      created = true;
    }

    const converted = await feishuApi<{
      first_level_block_ids?: string[];
      blocks?: unknown[];
    }>(context, token, "/open-apis/docx/v1/documents/blocks/convert", {
      method: "POST",
      body: {
        content_type: "markdown",
        content: params.markdown,
      },
    });

    const sanitizedBlocks = stripReadOnlyTableMergeInfo(converted.blocks ?? []);
    const firstLevelIds = (converted.first_level_block_ids ?? []).filter((id): id is string => typeof id === "string" && id.length > 0);
    const blockById = new Map<string, Record<string, unknown>>();
    for (const block of sanitizedBlocks) {
      if (typeof block.block_id === "string") {
        blockById.set(block.block_id, block);
      }
    }

    const collectSubtree = (rootIds: string[]): Record<string, unknown>[] => {
      const collected: Record<string, unknown>[] = [];
      const visited = new Set<string>();
      const visit = (id: string) => {
        if (visited.has(id)) return;
        const node = blockById.get(id);
        if (!node) return;
        visited.add(id);
        const clone = { ...node };
        delete clone.parent_id;
        collected.push(clone);
        if (Array.isArray(node.children)) {
          for (const childId of node.children) {
            if (typeof childId === "string") visit(childId);
          }
        }
      };
      for (const rootId of rootIds) visit(rootId);
      return collected;
    };

    if (firstLevelIds.length > 0 && blockById.size > 0) {
      // Use Feishu's descendant API to preserve exact first_level_block_ids order and nested blocks (e.g. table cells).
      // Partition into batches whose total descendant block count stays safely under Feishu's 1000-block limit.
      let batchRootIds: string[] = [];
      let batchDescendants: Record<string, unknown>[] = [];
      const flushBatch = async () => {
        if (batchRootIds.length === 0 || batchDescendants.length === 0) return;
        await feishuApi(
          context,
          token,
          `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/blocks/${encodeURIComponent(documentId)}/descendant`,
          {
            method: "POST",
            body: {
              children_id: batchRootIds,
              descendants: batchDescendants,
              index: -1,
            },
          },
        );
        batchRootIds = [];
        batchDescendants = [];
      };

      for (const rootId of firstLevelIds) {
        const subtree = collectSubtree([rootId]);
        if (subtree.length === 0) continue;
        if (batchDescendants.length > 0 && batchDescendants.length + subtree.length > 800) {
          await flushBatch();
        }
        batchRootIds.push(rootId);
        batchDescendants.push(...subtree);
      }
      await flushBatch();
    } else if (sanitizedBlocks.length > 0) {
      for (let offset = 0; offset < sanitizedBlocks.length; offset += 50) {
        const slice = sanitizedBlocks.slice(offset, offset + 50).map((block) => {
          const clone = { ...block };
          delete clone.block_id;
          delete clone.parent_id;
          delete clone.children;
          return clone;
        });
        await feishuApi(
          context,
          token,
          `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/blocks/${encodeURIComponent(documentId)}/children`,
          {
            method: "POST",
            body: { children: slice, index: -1 },
          },
        );
      }
    }

    const finalMeta = await feishuApi<{
      document?: { revision_id?: number };
    }>(context, token, `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}`);
    const hostBase = resolveFeishuBaseUrl(context).includes("larksuite.com")
      ? "https://www.larksuite.com"
      : "https://feishu.cn";

    return {
      externalId: documentId,
      externalUrl: `${hostBase}/docx/${documentId}`,
      revision: finalMeta.document?.revision_id !== undefined
        ? String(finalMeta.document.revision_id)
        : null,
      updatedAt: new Date().toISOString(),
      created,
    };
  },
};
