import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { createDefaultDiagramDocument, serializeDiagramDocument } from "@edgeever/shared";
import { segmentSearchText } from "./memo-search-index.ts";
import { listMemos, mapMemoSummary, toFtsQuery } from "./memo-list-service.ts";

const memoRow = (id, overrides = {}) => ({
  id,
  notebook_id: "nb_1",
  title: `Memo ${id}`,
  excerpt: `Excerpt ${id}`,
  content_text: `Body ${id}`,
  content_markdown: `Body ${id}`,
  tags_json: "[]",
  is_pinned: 0,
  is_archived: 0,
  is_deleted: 0,
  created_at: `2026-08-0${id.slice(-1)}T00:00:00.000Z`,
  updated_at: `2026-08-0${id.slice(-1)}T01:00:00.000Z`,
  deleted_at: null,
  revision: 1,
  ...overrides,
});

const createDatabase = ({ rows = [], totalCount = rows.length } = {}) => {
  const calls = [];
  return {
    calls,
    prepare: (sql) => ({
      bind: (...parameters) => {
        const call = { sql, parameters };
        calls.push(call);
        return {
          all: async () => ({ results: rows }),
          first: async () => ({ count: totalCount }),
        };
      },
    }),
  };
};

describe("memo list service", () => {
  for (const query of [undefined, "hello", "hello world", "%"]) test(`skips exact counts for opted-in ${query ?? "unfiltered"} result pages, while retaining lookahead cursors`, async () => {
    const database = createDatabase({ rows: [memoRow("memo_1"), memoRow("memo_2"), memoRow("memo_3")] });
    const result = await listMemos(database, { workspaceId: "ws_1", query, limit: 2, includeTotal: false });
    expect(result.memos.map((memo) => memo.id)).toEqual(["memo_1", "memo_2"]);
    expect(result.totalCount).toBeUndefined();
    expect(result.nextCursor).toBeString();
    expect(database.calls).toHaveLength(1);
    expect(database.calls[0].sql).not.toMatch(/SELECT COUNT\s*\(\*\) AS count/i);
    const end = await listMemos(createDatabase({ rows: [memoRow("memo_3")] }), { workspaceId: "ws_1", query, limit: 2, includeTotal: false, cursor: result.nextCursor });
    expect(end.memos.map((memo) => memo.id)).toEqual(["memo_3"]);
    expect(end.nextCursor).toBeNull();
  });

  test("identifies diagram notes without exposing their source as the note type", () => {
    const content_markdown = serializeDiagramDocument(createDefaultDiagramDocument("architecture"));

    expect(mapMemoSummary(memoRow("memo_1", { content_markdown })).diagramKind).toBe("architecture");
    expect(mapMemoSummary(memoRow("memo_2")).diagramKind).toBeNull();
  });

  test("paginates with an opaque cursor and reuses its sort position", async () => {
    const firstDatabase = createDatabase({
      rows: [memoRow("memo_1"), memoRow("memo_2"), memoRow("memo_3")],
      totalCount: 3,
    });
    const first = await listMemos(firstDatabase, {
      workspaceId: "ws_1",
      limit: 2,
    });

    expect(first.memos.map((memo) => memo.id)).toEqual(["memo_1", "memo_2"]);
    expect(first.totalCount).toBe(3);
    expect(first.nextCursor).toBeString();

    const secondDatabase = createDatabase({ rows: [memoRow("memo_3")] });
    await listMemos(secondDatabase, {
      workspaceId: "ws_1",
      limit: 2,
      cursor: first.nextCursor,
    });
    const pageQuery = secondDatabase.calls.find((call) => call.sql.includes("SELECT m.id"));
    expect(pageQuery.sql).toContain("m.updated_at < ?");
    expect(pageQuery.parameters).toContain("memo_2");
    expect(pageQuery.parameters.at(-1)).toBe(3);
  });

  test("applies descendant, trash, and tag filters to page and count queries", async () => {
    const database = createDatabase();
    await listMemos(database, {
      workspaceId: "ws_1",
      notebookId: "nb_parent",
      includeNotebookDescendants: true,
      includeTrash: true,
      filter: "tagged",
      sort: "title-asc",
    });

    expect(database.calls).toHaveLength(2);
    for (const call of database.calls) {
      expect(call.sql).toContain("WITH RECURSIVE descendants");
      expect(call.sql).toContain("m.is_deleted = 1");
      expect(call.sql).toContain("m.tags_json <> '[]'");
      expect(call.parameters.slice(0, 4)).toEqual(["ws_1", "ws_1", "nb_parent", "ws_1"]);
    }
  });

  test("paginates title Z-A by reverse title and keeps the update-time tie break", async () => {
    const titleExpression = "LOWER(COALESCE(NULLIF(m.title, ''), '无标题笔记'))";
    const firstDatabase = createDatabase({
      rows: [memoRow("memo_1", { title: "Zulu" }), memoRow("memo_2", { title: "Alpha" })],
      totalCount: 2,
    });
    const first = await listMemos(firstDatabase, {
      workspaceId: "ws_1",
      sort: "title-desc",
      limit: 1,
    });
    const orderQuery = firstDatabase.calls.find((call) => call.sql.includes("ORDER BY"));

    expect(orderQuery.sql).toContain(`m.is_pinned DESC, ${titleExpression} DESC, m.updated_at DESC, m.id DESC`);
    expect(orderQuery.sql).not.toContain(`${titleExpression} ASC`);

    const secondDatabase = createDatabase({ rows: [] });
    await listMemos(secondDatabase, {
      workspaceId: "ws_1",
      sort: "title-desc",
      limit: 1,
      cursor: first.nextCursor,
    });
    const pageQuery = secondDatabase.calls.find((call) => call.sql.includes("SELECT m.id"));

    expect(pageQuery.sql).toContain(`${titleExpression} < ?`);
    expect(pageQuery.sql).not.toContain(`${titleExpression} > ?`);
    expect(pageQuery.sql).toContain("m.updated_at < ?");
    expect(pageQuery.parameters).toContain("zulu");
    expect(pageQuery.parameters).toContain("2026-08-01T01:00:00.000Z");
  });

  test("keeps trash ordered by deletion time when the title sort is reversed", async () => {
    const database = createDatabase();
    await listMemos(database, {
      workspaceId: "ws_1",
      includeTrash: true,
      sort: "title-desc",
    });
    const pageQuery = database.calls.find((call) => call.sql.includes("ORDER BY"));

    expect(pageQuery.sql).toContain("ORDER BY m.deleted_at DESC, m.id DESC");
    expect(pageQuery.sql).not.toContain("NULLIF(m.title, '')");
  });

  test("filters by one exact tag in page and count queries", async () => {
    const database = createDatabase();
    await listMemos(database, {
      workspaceId: "ws_1",
      tag: "Demo",
    });

    expect(database.calls).toHaveLength(2);
    for (const call of database.calls) {
      expect(call.sql).toContain("FROM memo_tags mt");
      expect(call.sql).toContain("mt.normalized_name = LOWER(?)");
      expect(call.parameters.filter((value) => value === "ws_1").length).toBeGreaterThanOrEqual(2);
      expect(call.parameters).toContain("Demo");
      expect(call.sql).not.toContain("m.tags_json LIKE");
    }
  });

  test("combines FTS and bounded unsegmented LIKE fallback for normal text", async () => {
    const database = createDatabase();
    await listMemos(database, {
      workspaceId: "ws_1",
      query: "hello 100%",
    });

    expect(toFtsQuery("hello 100%")).toBe('"hello" "100"');
    expect(database.calls[0].sql).toContain("memos_fts MATCH ?");
    expect(database.calls[0].sql).toContain("WHERE s.segmented_version = 0");
    expect(database.calls[0].parameters.slice(0, 4)).toEqual([
      '"hello" "100"',
      "%hello 100\\%%",
      "%hello 100\\%%",
      "%hello 100\\%%",
    ]);
  });

  test("falls back to LIKE when a query has no FTS tokens", async () => {
    const database = createDatabase();
    await listMemos(database, {
      workspaceId: "ws_1",
      query: "---",
    });

    expect(database.calls[0].sql).not.toContain("memos_fts MATCH");
    expect(database.calls[0].sql).toContain("m.title LIKE ?");
    expect(database.calls[0].parameters).toContain("%---%");
  });

  test("supports oldest-first updated and created sorts with ascending cursor bounds", async () => {
    const database = createDatabase();
    await listMemos(database, {
      workspaceId: "ws_1",
      sort: "updated-asc",
    });
    expect(database.calls[0].sql).toContain("ORDER BY m.is_pinned DESC, m.updated_at ASC, m.id ASC");

    const updatedCursor = Buffer.from(
      JSON.stringify({ sort: "updated-asc", id: "m_1", pinned: 0, updatedAt: "2026-01-01T00:00:00.000Z" }),
    ).toString("base64url");
    await listMemos(database, {
      workspaceId: "ws_1",
      sort: "updated-asc",
      cursor: updatedCursor,
    });
    expect(database.calls[2].sql).toContain("m.updated_at > ? OR (m.updated_at = ? AND m.id > ?)");

    await listMemos(database, {
      workspaceId: "ws_1",
      sort: "created-asc",
    });
    expect(database.calls[4].sql).toContain("ORDER BY m.is_pinned DESC, m.created_at ASC, m.id ASC");

    const createdCursor = Buffer.from(
      JSON.stringify({ sort: "created-asc", id: "m_1", pinned: 0, createdAt: "2026-01-01T00:00:00.000Z" }),
    ).toString("base64url");
    await listMemos(database, {
      workspaceId: "ws_1",
      sort: "created-asc",
      cursor: createdCursor,
    });
    expect(database.calls[6].sql).toContain("m.created_at > ? OR (m.created_at = ? AND m.id > ?)");
  });

  test("maps connector_providers_json to connectorProviders only when linked", () => {
    expect(mapMemoSummary(memoRow("m_plain")).connectorProviders).toBeUndefined();
    expect(mapMemoSummary(memoRow("m_empty", { connector_providers_json: "[]" })).connectorProviders).toBeUndefined();
    expect(mapMemoSummary(memoRow("m_linked", {
      connector_providers_json: JSON.stringify(["feishu-docs", "notion"]),
    })).connectorProviders).toEqual(["feishu-docs", "notion"]);
  });

  test("ranks title matches by directness before body hits and preserves cursor pagination across tiers", async () => {
    const sqlite = new Database(":memory:");
    try {
      sqlite.exec(`
        CREATE TABLE memo_title_backfill (id TEXT PRIMARY KEY);
        CREATE TABLE memos (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          notebook_id TEXT NOT NULL,
          title TEXT,
          excerpt TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          is_pinned INTEGER NOT NULL DEFAULT 0,
          is_archived INTEGER NOT NULL DEFAULT 0,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          row_table_id TEXT,
          row_record_id TEXT
        );
        CREATE TABLE memo_contents (
          memo_id TEXT PRIMARY KEY,
          revision INTEGER NOT NULL DEFAULT 1,
          content_text TEXT NOT NULL DEFAULT '',
          content_markdown TEXT NOT NULL DEFAULT '',
          shared_table_revision INTEGER
        );
        CREATE TABLE memo_search_documents (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          memo_id TEXT UNIQUE NOT NULL,
          title TEXT,
          content_text TEXT NOT NULL DEFAULT '',
          tags TEXT NOT NULL DEFAULT '',
          segmented_version INTEGER NOT NULL DEFAULT 1,
          segmented_title TEXT NOT NULL DEFAULT '',
          segmented_content_text TEXT NOT NULL DEFAULT '',
          segmented_tags TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE ee_table_heads (workspace_id TEXT, table_id TEXT, row_count INTEGER);
        CREATE TABLE ee_table_records (id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id TEXT, table_id TEXT, search_text TEXT);
        CREATE VIRTUAL TABLE ee_table_search USING fts5(search_text);
        CREATE TABLE connectors (id TEXT, workspace_id TEXT, provider_id TEXT);
        CREATE TABLE connector_memo_links (connector_id TEXT, workspace_id TEXT, memo_id TEXT);
        CREATE VIRTUAL TABLE memos_fts USING fts5(memo_id UNINDEXED, title, content_text, tags);
      `);

      const addMemo = (id, title, body, tagsJson, updatedAt, pinned = 0) => {
        sqlite.query(
          "INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, tags_json, is_pinned, created_at, updated_at) VALUES (?, 'ws_1', 'nb_1', ?, '', ?, ?, ?, ?)",
        ).run(id, title, tagsJson, pinned, updatedAt, updatedAt);
        sqlite.query(
          "INSERT INTO memo_contents (memo_id, content_text, content_markdown) VALUES (?, ?, ?)",
        ).run(id, body, body);
        sqlite.query(
          "INSERT INTO memo_search_documents (memo_id, title, content_text, tags, segmented_version) VALUES (?, ?, ?, ?, 1)",
        ).run(id, title, body, tagsJson);
        sqlite.query(
          "INSERT INTO memos_fts (memo_id, title, content_text, tags) VALUES (?, ?, ?, ?)",
        ).run(id, segmentSearchText(title ?? ""), segmentSearchText(body), segmentSearchText(tagsJson));
      };

      addMemo("m_body_pinned", "其他备忘", "正文里有 谷歌 密码 关键词", "[]", "2026-06-05T00:00:00.000Z", 1);
      addMemo("m_untitled_body", null, "谷歌 密码 正文命中", "[]", "2026-06-04T00:00:00.000Z", 0);
      addMemo("m_token_title", "谷歌 与 密码", "补充说明", "[]", "2026-06-01T00:00:00.000Z", 0);
      addMemo("m_sub_title", "备用谷歌密码清单", "补充说明", "[]", "2026-06-02T00:00:00.000Z", 0);
      addMemo("m_pre_title", "谷歌密码本", "补充说明", "[]", "2026-06-03T00:00:00.000Z", 0);
      addMemo("m_exact_title", "谷歌密码", "补充说明", "[]", "2026-06-01T00:00:00.000Z", 0);
      addMemo("m_char_body", "下午喝饮料", "泡了绿茶", "[]", "2026-06-05T00:00:00.000Z", 1);
      addMemo("m_char_title", "绿茶清单", "记录清单", "[]", "2026-06-01T00:00:00.000Z", 0);

      const adapter = {
        prepare: (sql) => ({
          bind: (...parameters) => ({
            all: async () => ({ results: sqlite.query(sql).all(...parameters) }),
            first: async () => sqlite.query(sql).get(...parameters) ?? null,
          }),
        }),
      };

      // Strict FTS search paginated in pages of 2 preserves exact > prefix > substring > token > pinned body > untitled body
      const seen = [];
      let cursor;
      for (let page = 0; page < 4; page++) {
        const res = await listMemos(adapter, {
          workspaceId: "ws_1",
          query: "谷歌密码",
          limit: 2,
          cursor,
        });
        seen.push(...res.memos.map((memo) => memo.id));
        if (!res.nextCursor) break;
        cursor = res.nextCursor;
      }
      expect(seen).toEqual([
        "m_exact_title",
        "m_pre_title",
        "m_sub_title",
        "m_token_title",
        "m_body_pinned",
        "m_untitled_body",
      ]);

      // Single-char LIKE fallback also puts title hit ahead of pinned body hit
      const singleChar = await listMemos(adapter, {
        workspaceId: "ws_1",
        query: "茶",
      });
      expect(singleChar.memos.map((memo) => memo.id)).toEqual([
        "m_char_title",
        "m_char_body",
      ]);
    } finally {
      sqlite.close();
    }
  });
});
