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

const DEFAULT_NOTION_BASE_URL = "https://api.notion.com";
const DEFAULT_NOTION_VERSION = "2022-06-28";
const NOTION_MARKDOWN_VERSION = "2026-03-11";

export const notionManifest: ConnectorManifest = {
  id: "notion",
  category: "docs",
  name: "Notion",
  nameZh: "Notion",
  description: "Read and push pages with Notion using an Internal Integration Token.",
  descriptionZh: "通过 Notion Internal Integration Token 拉取或推送页面内容。",
  docsUrl: "https://developers.notion.com/",
  runtimes: ["cloudflare", "docker", "desktop"],
  capabilities: ["browse", "pull", "push"],
  credentialFields: [
    {
      key: "integrationToken",
      type: "secret",
      label: "Integration Token",
      labelZh: "Integration Token",
      placeholder: "ntn_... or secret_...",
      placeholderZh: "ntn_... 或 secret_...",
      description: "Create an internal integration in Notion settings and share target pages with it.",
      descriptionZh: "在 Notion 后台创建 Internal Integration，并将目标页面/数据库共享给该集成。",
      required: true,
    },
    {
      key: "apiBaseUrl",
      type: "url",
      label: "API Base URL (optional)",
      labelZh: "API 地址（可选）",
      placeholder: DEFAULT_NOTION_BASE_URL,
      placeholderZh: DEFAULT_NOTION_BASE_URL,
      defaultValue: DEFAULT_NOTION_BASE_URL,
      required: false,
    },
  ],
  bindingFields: [
    {
      key: "query",
      type: "text",
      label: "Search Keyword (optional)",
      labelZh: "页面关键词过滤（可选）",
      placeholder: "Leave blank to pull all shared pages",
      placeholderZh: "留空则拉取所有已授权页面",
      required: false,
    },
    {
      key: "parentPageId",
      type: "text",
      label: "Parent Page / Database ID (optional)",
      labelZh: "父页面 / 数据库 ID（可选）",
      placeholder: "Used to filter pulled pages or as default push parent",
      placeholderZh: "用于筛选子页面或作为默认推送父级",
      required: false,
    },
    {
      key: "maxItems",
      type: "number",
      label: "Max Pages Per Sync",
      labelZh: "单次最多拉取页数",
      defaultValue: 20,
      required: false,
    },
  ],
  pushTargetFields: [
    {
      key: "parentPageId",
      type: "text",
      label: "Parent Page ID (for new page)",
      labelZh: "父页面 ID（新建页面时必填）",
      placeholder: "32-character Notion page ID or URL",
      placeholderZh: "32 位 Notion 页面 ID 或页面链接",
      required: false,
      requiredForCreate: true,
    },
  ],
};

export const normalizeNotionId = (raw: string): string => {
  const trimmed = raw.trim();
  const compactMatch = trimmed.match(/([0-9a-fA-F]{32})(?:[?#].*)?$/);
  if (compactMatch) {
    const hex = compactMatch[1].toLowerCase();
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  const uuidMatch = trimmed.match(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/);
  return uuidMatch ? uuidMatch[1].toLowerCase() : trimmed;
};

type NotionRichText = {
  plain_text?: string;
  href?: string | null;
  annotations?: {
    bold?: boolean;
    italic?: boolean;
    code?: boolean;
    strikethrough?: boolean;
  };
};

type NotionPageObject = {
  id: string;
  object: string;
  url?: string;
  created_time?: string;
  last_edited_time?: string;
  archived?: boolean;
  parent?: {
    type?: string;
    page_id?: string;
    database_id?: string;
  };
  properties?: Record<string, {
    type?: string;
    title?: NotionRichText[];
  }>;
};

type NotionBlockObject = {
  id: string;
  type: string;
  has_children?: boolean;
  [key: string]: unknown;
};

const extractNotionTitle = (page: NotionPageObject): string => {
  if (page.properties) {
    for (const property of Object.values(page.properties)) {
      if (property?.type === "title" && Array.isArray(property.title)) {
        const text = property.title.map((part) => part.plain_text ?? "").join("").trim();
        if (text) return text;
      }
    }
  }
  return "Untitled Notion Page";
};

const renderRichText = (items: NotionRichText[] | undefined): string => {
  if (!Array.isArray(items)) return "";
  return items.map((item) => {
    let text = item.plain_text ?? "";
    if (!text) return "";
    if (item.annotations?.code) text = `\`${text}\``;
    if (item.annotations?.bold) text = `**${text}**`;
    if (item.annotations?.italic) text = `*${text}*`;
    if (item.annotations?.strikethrough) text = `~~${text}~~`;
    if (item.href) text = `[${text}](${item.href})`;
    return text;
  }).join("");
};

const blocksToMarkdown = (blocks: NotionBlockObject[]): string => {
  const lines: string[] = [];
  for (const block of blocks) {
    const payload = (block[block.type] ?? {}) as Record<string, unknown>;
    const richText = renderRichText(payload.rich_text as NotionRichText[] | undefined);
    switch (block.type) {
      case "heading_1":
        lines.push(`# ${richText}`);
        break;
      case "heading_2":
        lines.push(`## ${richText}`);
        break;
      case "heading_3":
        lines.push(`### ${richText}`);
        break;
      case "bulleted_list_item":
        lines.push(`- ${richText}`);
        break;
      case "numbered_list_item":
        lines.push(`1. ${richText}`);
        break;
      case "to_do":
        lines.push(`- [${payload.checked ? "x" : " "}] ${richText}`);
        break;
      case "quote":
      case "callout":
        lines.push(`> ${richText}`);
        break;
      case "code": {
        const language = typeof payload.language === "string" && payload.language !== "plain text"
          ? payload.language
          : "";
        lines.push(`\`\`\`${language}\n${richText}\n\`\`\``);
        break;
      }
      case "divider":
        lines.push("---");
        break;
      case "image": {
        const imageObj = payload as { external?: { url?: string }; file?: { url?: string }; caption?: NotionRichText[] };
        const url = imageObj.external?.url ?? imageObj.file?.url;
        const caption = renderRichText(imageObj.caption);
        if (url) lines.push(`![${caption}](${url})`);
        break;
      }
      default:
        if (richText) lines.push(richText);
        break;
    }
  }
  return lines.join("\n\n").trim();
};

const markdownToParagraphBlocks = (markdown: string) => {
  const chunks = markdown
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  return chunks.slice(0, 100).map((chunk) => {
    if (chunk.startsWith("### ")) {
      return {
        object: "block",
        type: "heading_3",
        heading_3: { rich_text: [{ type: "text", text: { content: chunk.slice(4, 2004) } }] },
      };
    }
    if (chunk.startsWith("## ")) {
      return {
        object: "block",
        type: "heading_2",
        heading_2: { rich_text: [{ type: "text", text: { content: chunk.slice(3, 2003) } }] },
      };
    }
    if (chunk.startsWith("# ")) {
      return {
        object: "block",
        type: "heading_1",
        heading_1: { rich_text: [{ type: "text", text: { content: chunk.slice(2, 2002) } }] },
      };
    }
    return {
      object: "block",
      type: "paragraph",
      paragraph: { rich_text: [{ type: "text", text: { content: chunk.slice(0, 2000) } }] },
    };
  });
};

const notionFetch = async <T>(
  context: ConnectorExecutionContext,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    notionVersion?: string;
  } = {},
): Promise<T> => {
  const token = context.secrets.integrationToken?.trim();
  if (!token) {
    throw new ConnectorError("missing_connector_secret", "Notion integration token is missing.", 400);
  }
  const baseUrl = String(context.config.apiBaseUrl ?? DEFAULT_NOTION_BASE_URL).replace(/\/+$/, "");
  const fetcher = context.fetch ?? globalThis.fetch;
  const response = await fetcher(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": options.notionVersion ?? DEFAULT_NOTION_VERSION,
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: context.signal,
  });

  if (!response.ok) {
    let message = `Notion API returned HTTP ${response.status}.`;
    try {
      const parsed = await response.json() as { message?: string; code?: string };
      if (parsed?.message) message = parsed.message;
    } catch {
      // ignore parse failure
    }
    throw new ConnectorError(
      response.status === 401 ? "connector_auth_failed" : "connector_upstream_error",
      message,
      response.status === 401 ? 401 : 502,
    );
  }
  return await response.json() as T;
};

const NOTION_EMPTY_BLOCK_TAG_RE = /^<(empty-block|p)(?:\s*\/|\s*>\s*<\/\1)>$/i;
const FENCE_OPEN_RE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

const countQuoteDepth = (prefix: string): number => {
  let depth = 0;
  for (let i = 0; i < prefix.length; i += 1) {
    if (prefix[i] === ">") depth += 1;
  }
  return depth;
};

/**
 * Cleans Notion-flavored Markdown empty-block placeholders (`<empty-block/>` in v1,
 * `<p />` in v2) into standard Markdown blank lines while preserving fenced code blocks
 * and inline code mentions untouched.
 */
export const normalizeNotionMarkdown = (raw: string): string => {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const normalized: string[] = [];
  let fence: { char: string; length: number; quoteDepth: number } | null = null;
  let prevWasBlankOutsideFence = false;
  let prevEmptyQuoteDepth: number | null = null;

  for (const line of lines) {
    const quoteMatch = line.match(/^((?:[ \t]*>[ \t]?)*)(.*)$/);
    const quotePrefix = quoteMatch?.[1] ?? "";
    const rest = quoteMatch?.[2] ?? line;
    const quoteDepth = countQuoteDepth(quotePrefix);

    if (fence && quoteDepth < fence.quoteDepth) {
      fence = null;
    }

    if (fence) {
      normalized.push(line);
      prevWasBlankOutsideFence = false;
      prevEmptyQuoteDepth = null;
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
        prevWasBlankOutsideFence = false;
        prevEmptyQuoteDepth = null;
        continue;
      }
    }

    if (NOTION_EMPTY_BLOCK_TAG_RE.test(rest.trim())) {
      if (quoteDepth > 0) {
        if (prevEmptyQuoteDepth !== quoteDepth) {
          normalized.push(quotePrefix.trimEnd());
          prevEmptyQuoteDepth = quoteDepth;
        }
        prevWasBlankOutsideFence = false;
      } else if (!prevWasBlankOutsideFence) {
        normalized.push("");
        prevWasBlankOutsideFence = true;
        prevEmptyQuoteDepth = null;
      }
      continue;
    }

    if (quoteDepth === 0 && rest.trim() === "") {
      if (!prevWasBlankOutsideFence) {
        normalized.push("");
        prevWasBlankOutsideFence = true;
        prevEmptyQuoteDepth = null;
      }
      continue;
    }

    normalized.push(line);
    prevWasBlankOutsideFence = false;
    prevEmptyQuoteDepth = quoteDepth > 0 && rest.trim() === "" ? quoteDepth : null;
  }

  return normalized.join("\n").trim();
};

const fetchNotionPageMarkdown = async (
  context: ConnectorExecutionContext,
  pageId: string,
): Promise<string> => {
  try {
    const markdownResponse = await notionFetch<{ markdown?: string }>(
      context,
      `/v1/pages/${encodeURIComponent(pageId)}/markdown`,
      { notionVersion: NOTION_MARKDOWN_VERSION },
    );
    if (typeof markdownResponse.markdown === "string") {
      return normalizeNotionMarkdown(markdownResponse.markdown);
    }
  } catch (error) {
    if (error instanceof ConnectorError && error.code === "connector_auth_failed") {
      throw error;
    }
    // Fallback to classic block traversal if Markdown endpoint is unavailable on this workspace/version.
  }

  const allBlocks: NotionBlockObject[] = [];
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < 5; pageIndex += 1) {
    const query = cursor ? `?page_size=100&start_cursor=${encodeURIComponent(cursor)}` : "?page_size=100";
    const result = await notionFetch<{
      results?: NotionBlockObject[];
      has_more?: boolean;
      next_cursor?: string | null;
    }>(context, `/v1/blocks/${encodeURIComponent(pageId)}/children${query}`);
    if (Array.isArray(result.results)) allBlocks.push(...result.results);
    if (!result.has_more || !result.next_cursor) break;
    cursor = result.next_cursor;
  }
  return blocksToMarkdown(allBlocks);
};

export const notionProvider: ConnectorProvider = {
  manifest: notionManifest,

  async testConnection(context: ConnectorExecutionContext): Promise<ConnectorTestResult> {
    const user = await notionFetch<{
      name?: string;
      bot?: { workspace_name?: string; owner?: { user?: { name?: string } } };
    }>(context, "/v1/users/me");
    const workspaceName = user.bot?.workspace_name;
    const accountLabel = workspaceName
      ? `${user.name ?? "Notion"} (${workspaceName})`
      : (user.name ?? "Notion Integration");
    return { ok: true, accountLabel };
  },

  async browse(
    context: ConnectorExecutionContext,
    params: ConnectorBrowseParams,
  ): Promise<ConnectorBrowseResult> {
    const limit = Math.max(1, Math.min(params.limit ?? 30, 50));
    const response = await notionFetch<{
      results?: NotionPageObject[];
      next_cursor?: string | null;
      has_more?: boolean;
    }>(context, "/v1/search", {
      method: "POST",
      body: {
        ...(params.query?.trim() ? { query: params.query.trim() } : {}),
        filter: { value: "page", property: "object" },
        sort: { direction: "descending", timestamp: "last_edited_time" },
        page_size: limit,
        ...(params.cursor ? { start_cursor: params.cursor } : {}),
      },
    });

    const parentFilter = params.parentId ? normalizeNotionId(params.parentId) : null;
    const items: ConnectorBrowseItem[] = (response.results ?? [])
      .filter((page) => !page.archived)
      .filter((page) => {
        if (!parentFilter) return true;
        const pid = page.parent?.page_id ?? page.parent?.database_id;
        return pid ? normalizeNotionId(pid) === parentFilter : false;
      })
      .map((page) => ({
        id: page.id,
        title: extractNotionTitle(page),
        kind: "page" as const,
        url: page.url,
        updatedAt: page.last_edited_time,
        selectable: true,
        parentId: page.parent?.page_id ?? page.parent?.database_id,
      }));

    return {
      items,
      nextCursor: response.has_more ? (response.next_cursor ?? null) : null,
    };
  },

  async pull(
    context: ConnectorExecutionContext,
    params: ConnectorPullParams,
  ): Promise<ConnectorPullResult> {
    const maxItems = Math.max(
      1,
      Math.min(
        Number(params.limit ?? params.bindingConfig.maxItems ?? 20),
        50,
      ),
    );
    const parentFilter = typeof params.bindingConfig.parentPageId === "string" && params.bindingConfig.parentPageId.trim()
      ? normalizeNotionId(params.bindingConfig.parentPageId)
      : null;

    let pages: NotionPageObject[] = [];
    if (Array.isArray(params.selectedExternalIds) && params.selectedExternalIds.length > 0) {
      const selected = params.selectedExternalIds.slice(0, maxItems);
      for (const rawId of selected) {
        const pageId = normalizeNotionId(rawId);
        const page = await notionFetch<NotionPageObject>(context, `/v1/pages/${encodeURIComponent(pageId)}`);
        if (!page.archived) pages.push(page);
      }
    } else {
      const query = typeof params.bindingConfig.query === "string" ? params.bindingConfig.query.trim() : "";
      const response = await notionFetch<{
        results?: NotionPageObject[];
        has_more?: boolean;
      }>(context, "/v1/search", {
        method: "POST",
        body: {
          ...(query ? { query } : {}),
          filter: { value: "page", property: "object" },
          sort: { direction: "descending", timestamp: "last_edited_time" },
          page_size: maxItems,
        },
      });
      const cursorTime = params.cursor ? Date.parse(params.cursor) : Number.NaN;
      pages = (response.results ?? [])
        .filter((page) => !page.archived)
        .filter((page) => {
          if (!parentFilter) return true;
          const pid = page.parent?.page_id ?? page.parent?.database_id;
          return pid ? normalizeNotionId(pid) === parentFilter : false;
        })
        .filter((page) => {
          if (!Number.isFinite(cursorTime) || !page.last_edited_time) return true;
          return Date.parse(page.last_edited_time) > cursorTime;
        })
        .slice(0, maxItems);
    }

    const documents: ConnectorDocument[] = [];
    let latestEdited = params.cursor ?? null;

    for (const page of pages) {
      const title = extractNotionTitle(page);
      const markdown = await fetchNotionPageMarkdown(context, page.id);
      if (page.last_edited_time && (!latestEdited || page.last_edited_time > latestEdited)) {
        latestEdited = page.last_edited_time;
      }
      documents.push({
        externalId: page.id,
        title,
        markdown: markdown || `# ${title}`,
        sourceUrl: page.url,
        sourceCreatedAt: page.created_time,
        sourceUpdatedAt: page.last_edited_time,
        revision: page.last_edited_time ?? page.id,
      });
    }

    return {
      documents,
      nextCursor: latestEdited,
      hasMore: false,
    };
  },

  async push(
    context: ConnectorExecutionContext,
    params: ConnectorPushParams,
  ): Promise<ConnectorPushResult> {
    if (params.targetExternalId?.trim()) {
      const pageId = normalizeNotionId(params.targetExternalId);
      const existing = await notionFetch<NotionPageObject>(context, `/v1/pages/${encodeURIComponent(pageId)}`);
      if (
        !params.force
        && params.expectedRevision
        && existing.last_edited_time
        && existing.last_edited_time !== params.expectedRevision
      ) {
        throw new ConnectorError(
          "connector_push_conflict",
          "The Notion page was modified remotely since the last sync. Re-run with force to overwrite.",
          409,
          { remoteRevision: existing.last_edited_time, expectedRevision: params.expectedRevision },
        );
      }

      try {
        const updated = await notionFetch<NotionPageObject>(
          context,
          `/v1/pages/${encodeURIComponent(pageId)}/markdown`,
          {
            method: "PATCH",
            notionVersion: NOTION_MARKDOWN_VERSION,
            body: {
              type: "replace_content",
              replace_content: { new_str: params.markdown },
            },
          },
        );
        const refreshed = updated.last_edited_time
          ? updated
          : await notionFetch<NotionPageObject>(context, `/v1/pages/${encodeURIComponent(pageId)}`);
        return {
          externalId: refreshed.id ?? pageId,
          externalUrl: refreshed.url ?? existing.url ?? null,
          revision: refreshed.last_edited_time ?? null,
          updatedAt: refreshed.last_edited_time ?? null,
          created: false,
        };
      } catch (error) {
        if (error instanceof ConnectorError && error.code === "connector_auth_failed") {
          throw error;
        }
        const detail = error instanceof Error ? error.message : "Markdown replace failed.";
        throw new ConnectorError(
          "connector_replace_unsupported",
          `Notion Markdown replace failed for page "${pageId}" (${detail}). Refused to append duplicate blocks.`,
          502,
        );
      }
    }

    const rawParent = typeof params.targetConfig?.parentPageId === "string"
      ? params.targetConfig.parentPageId.trim()
      : "";
    if (!rawParent) {
      throw new ConnectorError(
        "missing_push_target",
        "Creating a new Notion page requires a Parent Page ID.",
        400,
      );
    }
    const parentPageId = normalizeNotionId(rawParent);
    let created: NotionPageObject;
    try {
      created = await notionFetch<NotionPageObject>(context, "/v1/pages", {
        method: "POST",
        notionVersion: NOTION_MARKDOWN_VERSION,
        body: {
          parent: { page_id: parentPageId },
          properties: {
            title: {
              title: [{ type: "text", text: { content: params.title.slice(0, 200) || "Untitled" } }],
            },
          },
          markdown: params.markdown,
        },
      });
    } catch (error) {
      if (error instanceof ConnectorError && error.code === "connector_auth_failed") {
        throw error;
      }
      created = await notionFetch<NotionPageObject>(context, "/v1/pages", {
        method: "POST",
        body: {
          parent: { page_id: parentPageId },
          properties: {
            title: {
              title: [{ type: "text", text: { content: params.title.slice(0, 200) || "Untitled" } }],
            },
          },
          children: markdownToParagraphBlocks(params.markdown),
        },
      });
    }

    return {
      externalId: created.id,
      externalUrl: created.url ?? null,
      revision: created.last_edited_time ?? null,
      updatedAt: created.last_edited_time ?? null,
      created: true,
    };
  },
};
