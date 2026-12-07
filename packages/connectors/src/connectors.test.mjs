import { describe, expect, test } from "bun:test";
import { Duplex } from "node:stream";
import {
  ConnectorError,
  createUniversalConnectorRegistry,
  decodeRfc2047Header,
  extractFeishuDocToken,
  feishuDocsProvider,
  htmlToCleanMarkdown,
  normalizeFeishuMarkdown,
  normalizeNotionId,
  normalizeNotionMarkdown,
  notionProvider,
  parseRawMimeEmail,
  splitAndValidateCredentialInput,
  validateBindingConfig,
} from "./index.ts";
import { createEmailImapProvider, createNodeConnectorRegistry } from "./node.ts";
import { assertConnectorProviderContract } from "./testing/contract-suite.ts";

const jsonResponse = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });

const createMockImapSocket = (messages) => async () => {
  const socket = new Duplex({
    read() {},
    write(chunk, _encoding, callback) {
      const text = chunk.toString("latin1");
      for (const line of text.split("\r\n").filter(Boolean)) {
        const space = line.indexOf(" ");
        const tag = line.slice(0, space);
        const cmd = line.slice(space + 1);
        if (cmd.startsWith("LOGIN ")) {
          socket.push(`${tag} OK LOGIN completed\r\n`);
        } else if (cmd.startsWith("LIST ")) {
          socket.push('* LIST (\\HasNoChildren) "/" "INBOX"\r\n');
          socket.push('* LIST (\\HasNoChildren) "/" "EdgeEver"\r\n');
          socket.push(`${tag} OK LIST completed\r\n`);
        } else if (cmd.startsWith("EXAMINE ")) {
          socket.push("* 2 EXISTS\r\n");
          socket.push(`${tag} OK [READ-ONLY] EXAMINE completed\r\n`);
        } else if (cmd.startsWith("UID SEARCH UID ")) {
          const start = Number.parseInt(cmd.slice("UID SEARCH UID ".length).split(":")[0], 10);
          const matching = messages.filter((item) => item.uid >= start).map((item) => item.uid);
          socket.push(`* SEARCH${matching.length ? ` ${matching.join(" ")}` : ""}\r\n`);
          socket.push(`${tag} OK UID SEARCH completed\r\n`);
        } else if (cmd.startsWith("UID FETCH ")) {
          const uidList = cmd.slice("UID FETCH ".length).split(" ")[0].split(",").map((v) => Number.parseInt(v, 10));
          for (const uid of uidList) {
            const found = messages.find((item) => item.uid === uid);
            if (!found) continue;
            const rawBytes = Buffer.from(found.raw, "latin1");
            socket.push(`* 1 FETCH (UID ${found.uid} INTERNALDATE "${found.internalDate}" BODY[] {${rawBytes.length}}\r\n`);
            socket.push(rawBytes);
            socket.push(")\r\n");
          }
          socket.push(`${tag} OK UID FETCH completed\r\n`);
        } else if (cmd === "LOGOUT") {
          socket.push("* BYE IMAP server logging out\r\n");
          socket.push(`${tag} OK LOGOUT completed\r\n`);
        } else {
          socket.push(`${tag} BAD Unsupported command\r\n`);
        }
      }
      callback();
    },
  });
  queueMicrotask(() => socket.push("* OK Mock IMAP Ready\r\n"));
  return socket;
};

describe("@edgeever/connectors contract and registries", () => {
  test("all built-in providers satisfy the standard connector contract", () => {
    const nodeRegistry = createNodeConnectorRegistry();
    expect(nodeRegistry.listManifests().map((item) => item.id)).toEqual(["notion", "feishu-docs", "email-imap"]);
    for (const manifest of nodeRegistry.listManifests()) {
      const provider = nodeRegistry.requireProvider(manifest.id, "desktop");
      assertConnectorProviderContract(provider);
    }
  });

  test("universal registry exposes email-imap manifest as desktop-only and blocks server runtimes", () => {
    const universal = createUniversalConnectorRegistry();
    expect(universal.getManifest("email-imap")?.runtimes).toEqual(["desktop"]);
    expect(() => universal.requireProvider("email-imap", "cloudflare")).toThrow(ConnectorError);
    expect(() => universal.requireProvider("email-imap", "docker")).toThrow(ConnectorError);

    const nodeRegistry = createNodeConnectorRegistry();
    expect(() => nodeRegistry.requireProvider("email-imap", "docker")).toThrow(ConnectorError);
    expect(nodeRegistry.requireProvider("email-imap", "desktop").manifest.id).toBe("email-imap");
  });

  test("credential and binding schema validation splits secrets and preserves existing values", () => {
    const initial = splitAndValidateCredentialInput(feishuDocsProvider.manifest, {
      config: { appId: "cli_123", baseUrl: "https://open.feishu.cn" },
      secrets: { appSecret: "sec_abc" },
      requireAll: true,
    });
    expect(initial.config).toEqual({ appId: "cli_123", baseUrl: "https://open.feishu.cn" });
    expect(initial.secretsToUpdate).toEqual({ appSecret: "sec_abc" });
    expect(initial.configuredSecretKeys).toEqual(["appSecret"]);

    const updated = splitAndValidateCredentialInput(feishuDocsProvider.manifest, {
      config: { appId: "cli_456" },
      secrets: {},
      existingConfig: initial.config,
      existingSecretKeys: new Set(initial.configuredSecretKeys),
      requireAll: false,
    });
    expect(updated.config).toEqual({ appId: "cli_456", baseUrl: "https://open.feishu.cn" });
    expect(updated.secretsToUpdate).toEqual({});
    expect(updated.configuredSecretKeys).toEqual(["appSecret"]);

    const binding = validateBindingConfig(notionProvider.manifest, { maxItems: "15" });
    expect(binding).toEqual({ maxItems: 15 });

    const biBinding = validateBindingConfig(
      notionProvider.manifest,
      { maxItems: "10", pushNewLocalMemos: false },
      { direction: "bidirectional" },
    );
    expect(biBinding).toEqual({ maxItems: 10, pushNewLocalMemos: false });

    expect(() => validateBindingConfig(
      notionProvider.manifest,
      { maxItems: "10", pushNewLocalMemos: true },
      { direction: "bidirectional" },
    )).toThrow(ConnectorError);

    const biWithParent = validateBindingConfig(
      notionProvider.manifest,
      { maxItems: "10", pushNewLocalMemos: true, parentPageId: "0123456789abcdef0123456789abcdef" },
      { direction: "bidirectional" },
    );
    expect(biWithParent).toEqual({
      maxItems: 10,
      pushNewLocalMemos: true,
      parentPageId: "0123456789abcdef0123456789abcdef",
    });
  });
});

describe("notion provider", () => {
  test("normalizes Notion IDs from URLs and supports test/browse/pull/push with conflict guard", async () => {
    expect(normalizeNotionId("https://www.notion.so/My-Page-0123456789abcdef0123456789abcdef"))
      .toBe("01234567-89ab-cdef-0123-456789abcdef");

    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : null });
      const pathname = new URL(url).pathname;
      if (pathname === "/v1/users/me") {
        return jsonResponse({ name: "EdgeEver Bot", bot: { workspace_name: "Personal" } });
      }
      if (pathname === "/v1/search") {
        return jsonResponse({
          results: [{
            id: "page-1",
            object: "page",
            url: "https://notion.so/page-1",
            created_time: "2026-12-01T00:00:00.000Z",
            last_edited_time: "2026-12-05T08:00:00.000Z",
            properties: { title: { type: "title", title: [{ plain_text: "Roadmap" }] } },
          }],
          has_more: false,
        });
      }
      if (pathname === "/v1/pages/page-1/markdown" && (init?.method ?? "GET") === "GET") {
        return jsonResponse({ markdown: "# Roadmap\n\nShip connectors." });
      }
      if (pathname === "/v1/pages/page-1" && (init?.method ?? "GET") === "GET") {
        return jsonResponse({
          id: "page-1",
          object: "page",
          url: "https://notion.so/page-1",
          last_edited_time: "2026-12-05T09:00:00.000Z",
        });
      }
      if (pathname === "/v1/pages/page-1/markdown" && init?.method === "PATCH") {
        return jsonResponse({
          id: "page-1",
          object: "page",
          url: "https://notion.so/page-1",
          last_edited_time: "2026-12-05T10:00:00.000Z",
        });
      }
      if (pathname === "/v1/pages" && init?.method === "POST") {
        return jsonResponse({
          id: "page-new",
          object: "page",
          url: "https://notion.so/page-new",
          last_edited_time: "2026-12-05T10:30:00.000Z",
        });
      }
      return jsonResponse({ message: "Not found" }, 404);
    };

    const ctx = { config: {}, secrets: { integrationToken: "ntn_test" }, fetch: mockFetch };
    expect(await notionProvider.testConnection(ctx)).toEqual({ ok: true, accountLabel: "EdgeEver Bot (Personal)" });

    const browsed = await notionProvider.browse(ctx, { limit: 10 });
    expect(browsed.items).toHaveLength(1);
    expect(browsed.items[0].title).toBe("Roadmap");

    const pulled = await notionProvider.pull(ctx, { bindingConfig: { maxItems: 10 }, cursor: null });
    expect(pulled.documents).toHaveLength(1);
    expect(pulled.documents[0].markdown).toBe("# Roadmap\n\nShip connectors.");
    expect(pulled.nextCursor).toBe("2026-12-05T08:00:00.000Z");

    // Conflict when remote changed and force is false
    await expect(notionProvider.push(ctx, {
      memoId: "memo_1",
      title: "Roadmap",
      markdown: "Updated",
      targetExternalId: "page-1",
      expectedRevision: "2026-12-05T08:00:00.000Z",
      force: false,
    })).rejects.toMatchObject({ code: "connector_push_conflict", status: 409 });

    // Refuses to silently append duplicate blocks if Notion Markdown PATCH endpoint fails
    const failingPatchCalls = [];
    const failingPatchCtx = {
      config: {},
      secrets: { integrationToken: "ntn_test" },
      fetch: async (url, init) => {
        const pathname = new URL(url).pathname;
        failingPatchCalls.push({ pathname, method: init?.method ?? "GET" });
        if (pathname === "/v1/pages/page-1" && (init?.method ?? "GET") === "GET") {
          return jsonResponse({
            id: "page-1",
            object: "page",
            url: "https://notion.so/page-1",
            last_edited_time: "2026-12-05T08:00:00.000Z",
          });
        }
        if (pathname === "/v1/pages/page-1/markdown" && init?.method === "PATCH") {
          return jsonResponse({ message: "Markdown API unavailable" }, 400);
        }
        return jsonResponse({ ok: true });
      },
    };
    await expect(notionProvider.push(failingPatchCtx, {
      memoId: "memo_1",
      title: "Roadmap",
      markdown: "Updated",
      targetExternalId: "page-1",
      expectedRevision: "2026-12-05T08:00:00.000Z",
      force: false,
    })).rejects.toMatchObject({ code: "connector_replace_unsupported", status: 502 });
    expect(failingPatchCalls.some((c) => c.pathname.includes("/blocks/"))).toBe(false);

    // Force overwrite succeeds
    const pushed = await notionProvider.push(ctx, {
      memoId: "memo_1",
      title: "Roadmap",
      markdown: "Updated",
      targetExternalId: "page-1",
      expectedRevision: "2026-12-05T08:00:00.000Z",
      force: true,
    });
    expect(pushed.created).toBe(false);
    expect(pushed.revision).toBe("2026-12-05T10:00:00.000Z");

    // Create new page
    const created = await notionProvider.push(ctx, {
      memoId: "memo_2",
      title: "New Note",
      markdown: "# Hello",
      targetConfig: { parentPageId: "0123456789abcdef0123456789abcdef" },
    });
    expect(created.created).toBe(true);
    expect(created.externalId).toBe("page-new");
  });

  test("normalizes Notion empty-block placeholders while preserving fenced and inline code", async () => {
    expect(
      normalizeNotionMarkdown("此页面专门用于 EdgeEver x Notion 连接器的功能演示与同步测试。\n<empty-block/>\n"),
    ).toBe("此页面专门用于 EdgeEver x Notion 连接器的功能演示与同步测试。");

    expect(
      normalizeNotionMarkdown([
        "第一段",
        "<empty-block/>",
        "第二段",
        "",
        "<empty-block />",
        "<p />",
        "<empty-block></empty-block>",
        "第三段",
        "  <p></p>",
      ].join("\n")),
    ).toBe("第一段\n\n第二段\n\n第三段");

    expect(
      normalizeNotionMarkdown([
        "> 第一段",
        "> <empty-block/>",
        "> <p />",
        "> 第二段",
      ].join("\n")),
    ).toBe("> 第一段\n>\n> 第二段");

    const withCode = [
      "行内示例：`<empty-block/>` 与 `<p />` 应保留。",
      "",
      "```html",
      "<empty-block/>",
      "",
      "",
      "<p />",
      "```",
      "",
      "~~~md",
      "<empty-block/>",
      "~~~",
      "<empty-block/>",
    ].join("\n");
    expect(normalizeNotionMarkdown(withCode)).toBe([
      "行内示例：`<empty-block/>` 与 `<p />` 应保留。",
      "",
      "```html",
      "<empty-block/>",
      "",
      "",
      "<p />",
      "```",
      "",
      "~~~md",
      "<empty-block/>",
      "~~~",
    ].join("\n"));

    expect(normalizeNotionMarkdown("<empty-block/>\n<p />")).toBe("");

    const mockFetch = async (url) => {
      const pathname = new URL(url).pathname;
      if (pathname === "/v1/search") {
        return jsonResponse({
          results: [
            {
              id: "page-cleaned",
              object: "page",
              url: "https://notion.so/page-cleaned",
              last_edited_time: "2026-12-06T10:00:00.000Z",
              properties: { title: { type: "title", title: [{ plain_text: "Demo" }] } },
            },
            {
              id: "page-empty-only",
              object: "page",
              url: "https://notion.so/page-empty-only",
              last_edited_time: "2026-12-06T10:01:00.000Z",
              properties: { title: { type: "title", title: [{ plain_text: "Blank Page" }] } },
            },
          ],
          has_more: false,
        });
      }
      if (pathname === "/v1/pages/page-cleaned/markdown") {
        return jsonResponse({ markdown: "第一段\n<empty-block/>\n\n第二段\n<empty-block/>\n" });
      }
      if (pathname === "/v1/pages/page-empty-only/markdown") {
        return jsonResponse({ markdown: "<empty-block/>\n<p />" });
      }
      return jsonResponse({ message: "Not found" }, 404);
    };

    const pulled = await notionProvider.pull(
      { config: {}, secrets: { integrationToken: "ntn_test" }, fetch: mockFetch },
      { bindingConfig: { maxItems: 10 }, cursor: null },
    );
    expect(pulled.documents.map((doc) => ({ id: doc.externalId, markdown: doc.markdown }))).toEqual([
      { id: "page-cleaned", markdown: "第一段\n\n第二段" },
      { id: "page-empty-only", markdown: "# Blank Page" },
    ]);
  });
});

describe("feishu-docs provider", () => {
  test("extracts tokens and handles pull/push with table merge_info stripping and revision conflict guard", async () => {
    expect(extractFeishuDocToken("https://my.feishu.cn/docx/doxcnABC123?from=from_copylink")).toBe("doxcnABC123");
    expect(extractFeishuDocToken("https://my.feishu.cn/wiki/wikcnXYZ")).toBe("wiki:wikcnXYZ");

    let insertedChildrenPayload = null;
    const mockFetch = async (url, init) => {
      const parsedUrl = new URL(url);
      if (parsedUrl.pathname === "/open-apis/auth/v3/tenant_access_token/internal") {
        return jsonResponse({ code: 0, tenant_access_token: "t-token-1", expire: 7200 });
      }
      if (parsedUrl.pathname === "/open-apis/docx/v1/documents/doxcn1" && (init?.method ?? "GET") === "GET") {
        return jsonResponse({ code: 0, data: { document: { document_id: "doxcn1", title: "周报", revision_id: 7 } } });
      }
      if (parsedUrl.pathname === "/open-apis/docs/v1/content") {
        return jsonResponse({ code: 0, data: { content: "# 周报\n\n本周完成连接器底座。" } });
      }
      if (parsedUrl.pathname === "/open-apis/docx/v1/documents" && init?.method === "POST") {
        return jsonResponse({ code: 0, data: { document: { document_id: "doxcn_new", revision_id: 1 } } });
      }
      if (parsedUrl.pathname === "/open-apis/docx/v1/documents/blocks/convert") {
        return jsonResponse({
          code: 0,
          data: {
            first_level_block_ids: ["blk_1"],
            blocks: [{
              block_id: "blk_1",
              block_type: 31,
              table: { property: { row_size: 2, column_size: 2, merge_info: [{ row_span: 1 }] } },
            }],
          },
        });
      }
      if (parsedUrl.pathname === "/open-apis/docx/v1/documents/doxcn_new/blocks/doxcn_new/descendant") {
        insertedChildrenPayload = JSON.parse(init.body);
        return jsonResponse({ code: 0, data: { children: [] } });
      }
      if (parsedUrl.pathname === "/open-apis/docx/v1/documents/doxcn_new") {
        return jsonResponse({ code: 0, data: { document: { document_id: "doxcn_new", title: "新文档", revision_id: 2 } } });
      }
      return jsonResponse({ code: 999, msg: `Unhandled ${parsedUrl.pathname}` }, 404);
    };

    const ctx = {
      config: { appId: "cli_test", baseUrl: "https://open.feishu.cn" },
      secrets: { appSecret: "sec_test" },
      fetch: mockFetch,
    };
    expect(await feishuDocsProvider.testConnection(ctx)).toEqual({ ok: true, accountLabel: "cli_test" });

    const pulled = await feishuDocsProvider.pull(ctx, {
      bindingConfig: { documentIds: "https://team.feishu.cn/docx/doxcn1" },
    });
    expect(pulled.documents).toHaveLength(1);
    expect(pulled.documents[0]).toMatchObject({
      externalId: "doxcn1",
      title: "周报",
      revision: "7",
      markdown: "本周完成连接器底座。",
    });

    await expect(feishuDocsProvider.push(ctx, {
      memoId: "memo_1",
      title: "周报",
      markdown: "updated",
      targetExternalId: "doxcn1",
      expectedRevision: "5",
      force: false,
    })).rejects.toMatchObject({ code: "connector_push_conflict", status: 409 });

    const created = await feishuDocsProvider.push(ctx, {
      memoId: "memo_2",
      title: "新文档",
      markdown: "| A | B |\n|---|---|\n| 1 | 2 |",
    });
    expect(created.created).toBe(true);
    expect(created.externalId).toBe("doxcn_new");
    expect(insertedChildrenPayload.children_id).toEqual(["blk_1"]);
    expect(insertedChildrenPayload.descendants[0].table.property.merge_info).toBeUndefined();
  });

  test("normalizes Feishu percent-encoded links and duplicate leading title while protecting code", async () => {
    const raw = [
      "# Markdown Export Example Document",
      "",
      "Hyperlink: [Lark Open Platform](https%3A%2F%2Fopen.larksuite.com)",
      "With query: [Docs](https%3A%2F%2Fopen.feishu.cn%2Fdocument%2Fabc%3Fredirect%3Dhttps%253A%252F%252Fexample.com%26q%3Dhello%20world#top \"Feishu\")",
      "With parens: [Wiki](https%3A%2F%2Fzh.wikipedia.org%2Fwiki%2FFoo_%28bar%29)",
      "Email: [Contact](mailto%3Ahello%40edgeever.org)",
      "Already normal: [Normal](https://open.feishu.cn/docs?next=https%3A%2F%2Fa.com)",
      "Broken percent: [Broken](https%3A%2F%2Fexample.com%2F%ZZ)",
      "Inline code: `[Code](https%3A%2F%2Fopen.feishu.cn)` and [Real](http%3A%2F%2Fexample.com%2Ftest)",
      "",
      "```markdown",
      "[Fenced](https%3A%2F%2Fopen.feishu.cn)",
      "```",
    ].join("\n");

    expect(normalizeFeishuMarkdown(raw, "Markdown Export Example Document")).toBe([
      "Hyperlink: [Lark Open Platform](https://open.larksuite.com)",
      "With query: [Docs](https://open.feishu.cn/document/abc?redirect=https%3A%2F%2Fexample.com&q=hello%20world#top \"Feishu\")",
      "With parens: [Wiki](https://zh.wikipedia.org/wiki/Foo_%28bar%29)",
      "Email: [Contact](mailto:hello@edgeever.org)",
      "Already normal: [Normal](https://open.feishu.cn/docs?next=https%3A%2F%2Fa.com)",
      "Broken percent: [Broken](https%3A%2F%2Fexample.com%2F%ZZ)",
      "Inline code: `[Code](https%3A%2F%2Fopen.feishu.cn)` and [Real](http://example.com/test)",
      "",
      "```markdown",
      "[Fenced](https%3A%2F%2Fopen.feishu.cn)",
      "```",
    ].join("\n"));

    // Preserves non-matching first H1 and handles escaped punctuation in matching title
    expect(normalizeFeishuMarkdown("# 第一章\n\n正文", "周报")).toBe("# 第一章\n\n正文");
    expect(normalizeFeishuMarkdown("# A\\_B \\*C\\*\n\n正文", "A_B *C*")).toBe("正文");
    expect(normalizeFeishuMarkdown("# 仅标题", "仅标题")).toBe("");

    const mockFetch = async (url) => {
      const parsedUrl = new URL(url);
      if (parsedUrl.pathname === "/open-apis/auth/v3/tenant_access_token/internal") {
        return jsonResponse({ code: 0, tenant_access_token: "t-token-2", expire: 7200 });
      }
      if (parsedUrl.pathname === "/open-apis/docx/v1/documents/doxcn_links") {
        return jsonResponse({ code: 0, data: { document: { document_id: "doxcn_links", title: "测试文档", revision_id: 3 } } });
      }
      if (parsedUrl.pathname === "/open-apis/docx/v1/documents/doxcn_empty") {
        return jsonResponse({ code: 0, data: { document: { document_id: "doxcn_empty", title: "空文档", revision_id: 1 } } });
      }
      if (parsedUrl.pathname === "/open-apis/docs/v1/content") {
        const docToken = parsedUrl.searchParams.get("doc_token");
        if (docToken === "doxcn_links") {
          return jsonResponse({
            code: 0,
            data: { content: "# 测试文档\n\n访问 [飞书开放平台](https%3A%2F%2Fopen.feishu.cn)。" },
          });
        }
        return jsonResponse({ code: 0, data: { content: "# 空文档\n" } });
      }
      return jsonResponse({ code: 999, msg: `Unhandled ${parsedUrl.pathname}` }, 404);
    };

    const pulled = await feishuDocsProvider.pull(
      {
        config: { appId: "cli_test", baseUrl: "https://open.feishu.cn" },
        secrets: { appSecret: "sec_test" },
        fetch: mockFetch,
      },
      { bindingConfig: { documentIds: "doxcn_links,doxcn_empty" } },
    );

    expect(pulled.documents.map((doc) => ({ id: doc.externalId, markdown: doc.markdown }))).toEqual([
      { id: "doxcn_links", markdown: "访问 [飞书开放平台](https://open.feishu.cn)。" },
      { id: "doxcn_empty", markdown: "# 空文档" },
    ]);
  });
});

describe("email-imap provider and MIME/HTML parser", () => {
  test("decodes RFC 2047 headers, cleans HTML, and pulls emails incrementally by UID cursor", async () => {
    const encodedSubject = `=?UTF-8?B?${Buffer.from("每周产品通讯", "utf8").toString("base64")}?=`;
    expect(decodeRfc2047Header(encodedSubject)).toBe("每周产品通讯");
    expect(htmlToCleanMarkdown("<h1>Hello</h1><p>Read <a href='https://edgeever.org'>EdgeEver</a> <b>now</b>.</p>"))
      .toContain("# Hello");

    const sampleMessages = [
      {
        uid: 101,
        internalDate: "05-Dec-2026 08:00:00 +0800",
        raw: [
          `Subject: ${encodedSubject}`,
          "From: Digest <digest@substack.com>",
          "To: me@example.com",
          "Date: Sat, 05 Dec 2026 08:00:00 +0800",
          "Message-ID: <msg-101@substack.com>",
          'Content-Type: multipart/alternative; boundary="bnd1"',
          "",
          "--bnd1",
          "Content-Type: text/html; charset=utf-8",
          "Content-Transfer-Encoding: base64",
          "",
          Buffer.from("<h2>本周要点</h2><p>EdgeEver 连接器正式上线。</p>", "utf8").toString("base64"),
          "--bnd1--",
        ].join("\r\n"),
      },
      {
        uid: 102,
        internalDate: "05-Dec-2026 09:00:00 +0800",
        raw: [
          "Subject: Random Promo",
          "From: ads@spam.test",
          "Date: Sat, 05 Dec 2026 09:00:00 +0800",
          "Content-Type: text/plain; charset=utf-8",
          "",
          "Buy now",
        ].join("\r\n"),
      },
    ];

    const parsed = parseRawMimeEmail(sampleMessages[0].raw);
    expect(parsed.subject).toBe("每周产品通讯");
    expect(parsed.markdown).toContain("## 本周要点");

    const imapProvider = createEmailImapProvider({
      createSocket: createMockImapSocket(sampleMessages),
    });
    const ctx = {
      config: { host: "imap.example.com", port: 993, tls: true, username: "me@example.com" },
      secrets: { password: "auth-code-123" },
    };

    const testResult = await imapProvider.testConnection(ctx);
    expect(testResult.ok).toBe(true);
    expect(testResult.accountLabel).toContain("me@example.com");

    const folders = await imapProvider.browse(ctx, {});
    expect(folders.items.map((item) => item.id)).toEqual(["INBOX", "EdgeEver"]);

    // First pull with senderFilter only imports msg 101, but advances UID cursor past 102!
    const firstPull = await imapProvider.pull(ctx, {
      bindingConfig: { mailbox: "INBOX", senderFilter: "@substack.com", maxItems: 10 },
      cursor: null,
    });
    expect(firstPull.documents).toHaveLength(1);
    expect(firstPull.documents[0].title).toBe("每周产品通讯");
    expect(firstPull.nextCursor).toBe("INBOX:102");

    // Second pull with cursor INBOX:102 fetches 0 messages (no full-mailbox rescan!)
    const secondPull = await imapProvider.pull(ctx, {
      bindingConfig: { mailbox: "INBOX", senderFilter: "@substack.com", maxItems: 10 },
      cursor: firstPull.nextCursor,
    });
    expect(secondPull.documents).toHaveLength(0);
    expect(secondPull.nextCursor).toBe("INBOX:102");
  });
});
