import { Database } from "bun:sqlite";
import { memoListOrder } from "./memo-list-order";
import { expect, test } from "bun:test";
import {
  buildClientSearchPlan,
  buildSqliteClientSearchClauses,
  hasSyncCursorRewound,
  hasSyncIdentityChanged,
  isSyncMetadataInitialized,
  splitSyncBootstrapWriteBatches,
} from "@edgeever/shared/mobile-native";

test("applies pin priority before mobile SQLite pagination and preserves trash order", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE notes(id, title, updated_at, created_at, is_pinned); INSERT INTO notes VALUES(1,'B',2,2,1),(2,'A',1,1,0),(3,'C',3,3,0)");
    for (const sort of ["created-asc", "created-desc", "updated-asc", "updated-desc", "title-asc", "title-desc"] as const) {
      const ids = (pinnedFirst?: boolean) => [0, 1, 2].map(offset =>
        db.query<{ id: number }, [number]>(`SELECT id FROM notes ORDER BY ${memoListOrder({ sort, pinnedFirst })} LIMIT 1 OFFSET ?`).get(offset)?.id,
      );
      expect(ids()[0]).toBe(1);
      expect(ids(false)).toEqual(sort.endsWith("asc") ? [2, 1, 3] : [3, 1, 2]);
    }
    expect(memoListOrder({ trash: true })).toBe("deleted_at DESC, id DESC");
  } finally { db.close(); }
});

test("rebuilds the mobile mirror when the server change cursor rewinds", () => {
  expect(hasSyncCursorRewound(42, 7)).toBe(true);
  expect(hasSyncCursorRewound(42, 42)).toBe(false);
  expect(hasSyncCursorRewound(42, 64)).toBe(false);
});

test("keeps compatibility with servers that do not report their current cursor", () => {
  expect(hasSyncCursorRewound(42)).toBe(false);
});

test("rebuilds the mobile mirror when the server data identity changes", () => {
  expect(hasSyncIdentityChanged("workspace-created-at-a", "workspace-created-at-b")).toBe(true);
  expect(hasSyncIdentityChanged("workspace-created-at-a", "workspace-created-at-a")).toBe(false);
});

test("keeps compatibility with servers that do not report a data identity", () => {
  expect(hasSyncIdentityChanged("legacy")).toBe(false);
});

test("waits for a complete local mirror before rendering an empty notebook", () => {
  expect(isSyncMetadataInitialized("42", "workspace-a")).toBe(true);
  expect(isSyncMetadataInitialized(null, "workspace-a")).toBe(false);
  expect(isSyncMetadataInitialized("42", null)).toBe(false);
  expect(isSyncMetadataInitialized("not-a-number", "workspace-a")).toBe(false);
});

test("splits the initial mirror into progressive write batches", () => {
  const items = Array.from({ length: 123 }, (_, index) => index);
  expect(splitSyncBootstrapWriteBatches(items, 50).map((batch) => batch.length)).toEqual([50, 50, 23]);
  expect(splitSyncBootstrapWriteBatches([], 50)).toEqual([[]]);
});

test("executes mobile SQLite Chinese segmented strict and coverage-ranked relaxed queries", () => {
  const sqlite = new Database(":memory:");
  try {
    sqlite.exec(`
      CREATE TABLE mobile_memos (
        scope TEXT NOT NULL,
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        content_text TEXT NOT NULL,
        tags_text TEXT NOT NULL,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (scope, id)
      );
    `);
    const insert = sqlite.query(
      `INSERT INTO mobile_memos (scope, id, title, content_text, tags_text, updated_at)
       VALUES ('s1', ?, ?, ?, ?, ?)`,
    );
    insert.run("m_google_pwd", "账号备份", "我的谷歌账号密码和恢复码", "安全", "2026-01-05");
    insert.run("m_deploy", "深度学习与部署", "使用腾讯云服务器部署模型，第二季度验收", "算法", "2026-01-04");
    insert.run("m_ops", "运维演练", "服务器 deployment 演练并泡了绿茶", "运维", "2026-01-03");
    insert.run("m_song", "周末听一首歌", "放松一下", "生活", "2026-01-02");

    const haystack = "lower(COALESCE(NULLIF(title, ''), '无标题笔记') || ' ' || content_text || ' ' || tags_text)";
    const run = (q: string) => {
      const { strict, relaxed } = buildSqliteClientSearchClauses(
        buildClientSearchPlan(q),
        haystack,
        { rawQuery: q, titleColumnExpr: "title" },
      );
      const exec = (clause: NonNullable<typeof strict>) => {
        const orderParts: string[] = [];
        const orderBinds: string[] = [];
        if (clause.coverageSql) {
          orderParts.push(`${clause.coverageSql} DESC`);
          orderBinds.push(...clause.coverageBinds);
        }
        if (clause.titleTierSql) {
          orderParts.push(`${clause.titleTierSql} DESC`);
          orderBinds.push(...(clause.titleTierBinds ?? []));
        }
        orderParts.push("is_pinned DESC, updated_at DESC, id DESC");
        const rows = sqlite
          .query(`SELECT id FROM mobile_memos WHERE scope = 's1' AND is_deleted = 0 AND ${clause.whereSql} ORDER BY ${orderParts.join(", ")}`)
          .all(...clause.binds, ...orderBinds) as Array<{ id: string }>;
        return rows.map((row) => row.id);
      };
      const strictIds = strict ? exec(strict) : [];
      if (strictIds.length > 0 || !relaxed) return strictIds;
      return exec(relaxed);
    };

    expect(run("谷歌密码")).toEqual(["m_google_pwd"]);
    expect(run("腾讯云部署")).toEqual(["m_deploy"]);
    expect(run("算法 第二季度")).toEqual(["m_deploy"]);
    expect(run("深度学习 deployment")).toEqual(["m_deploy", "m_ops"]);
    expect(run("茶")).toEqual(["m_ops"]);

    insert.run("m_rank_body_pin", "其他随笔", "谷歌账号密码正文", "", "2026-06-05");
    sqlite.query("UPDATE mobile_memos SET is_pinned = 1 WHERE id = 'm_rank_body_pin'").run();
    insert.run("m_rank_tok", "谷歌与密码记录", "内容", "", "2026-06-01");
    insert.run("m_rank_sub", "新谷歌密码", "内容", "", "2026-06-02");
    insert.run("m_rank_pre", "谷歌密码本", "内容", "", "2026-06-03");
    insert.run("m_rank_exact", "谷歌密码", "内容", "", "2026-06-01");
    expect(run("谷歌密码")).toEqual([
      "m_rank_exact",
      "m_rank_pre",
      "m_rank_sub",
      "m_rank_tok",
      "m_rank_body_pin",
      "m_google_pwd",
    ]);
  } finally {
    sqlite.close();
  }
});
