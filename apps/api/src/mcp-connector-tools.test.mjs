import { describe, expect, spyOn, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Duplex } from "node:stream";
import { Database } from "bun:sqlite";
import { createUniversalConnectorRegistry } from "@edgeever/connectors";
import { createEmailImapProvider } from "@edgeever/connectors/node";
import { callMcpTool } from "./index.ts";
import { validateCompanionTool } from "./companion-tool-catalog.ts";

class SqlitePreparedStatement {
  constructor(db, sql, bindings = []) {
    this.db = db;
    this.sql = sql;
    this.bindings = bindings;
  }
  bind(...bindings) { return new SqlitePreparedStatement(this.db, this.sql, bindings); }
  async all() { return { results: this.db.query(this.sql).all(...this.bindings), success: true, meta: {} }; }
  async first() { return this.db.query(this.sql).get(...this.bindings) ?? null; }
  async run() {
    this.db.query(this.sql).run(...this.bindings);
    return { results: [], success: true, meta: {} };
  }
}

class SqliteDatabase {
  constructor(db) { this.db = db; }
  prepare(sql) { return new SqlitePreparedStatement(this.db, sql); }
  async batch(statements) {
    return this.db.transaction(() => statements.map((s) => this.db.query(s.sql).run(...s.bindings)))();
  }
}

const jsonResponse = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });

const createFixture = ({
  scopes = ["read:memos", "write:memos"],
  notebookAccess = null,
  demoMode = false,
} = {}) => {
  const sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(migration, "utf8"));
  }
  const now = new Date().toISOString();
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)")
    .run("ws_mcp_conn", "MCP Connector Workspace");
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)")
    .run("nb_mcp_conn", "ws_mcp_conn", "Connectors", now, now);

  const auth = {
    kind: "agent",
    actorType: "agent",
    actorId: "tok_mcp_conn",
    username: "mcp-agent",
    displayName: null,
    scopes,
    workspaceId: "ws_mcp_conn",
    role: "member",
    notebookAccess,
    notebookAccessLevel: notebookAccess ? "write" : undefined,
  };
  const context = {
    env: {
      storage: { db: new SqliteDatabase(sqlite), resources: {} },
      EDGE_EVER_AUTH_PASSWORD: "mcp-connector-secret-password-123456",
      EDGE_EVER_RUNTIME: "cloudflare",
      ...(demoMode ? { EDGE_EVER_DEMO_MODE: "true" } : {}),
    },
    get: (key) => (key === "auth" ? auth : undefined),
  };
  return { sqlite, auth, context, call: (tool, args = {}) => callMcpTool(context, auth, tool, args) };
};

describe("MCP connector tools", () => {
  test("supports full connector setup, test, browse, binding pull, memo push, and never leaks secrets", async () => {
    let remoteEdited = "2026-12-05T08:00:00.000Z";
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const pathname = new URL(String(url)).pathname;
      if (pathname === "/v1/users/me") {
        return jsonResponse({ name: "MCP Bot", bot: { workspace_name: "Team" } });
      }
      if (pathname === "/v1/search") {
        return jsonResponse({
          results: [{
            id: "page_mcp_1",
            object: "page",
            url: "https://notion.so/page_mcp_1",
            created_time: "2026-12-01T00:00:00.000Z",
            last_edited_time: remoteEdited,
            properties: { title: { type: "title", title: [{ plain_text: "Spec Doc" }] } },
          }],
          has_more: false,
        });
      }
      if (pathname === "/v1/pages/page_mcp_1/markdown" && (init?.method ?? "GET") === "GET") {
        return jsonResponse({ markdown: "# Spec Doc\n\nManaged via MCP." });
      }
      if (pathname === "/v1/pages/page_mcp_1" && (init?.method ?? "GET") === "GET") {
        return jsonResponse({
          id: "page_mcp_1",
          object: "page",
          url: "https://notion.so/page_mcp_1",
          last_edited_time: remoteEdited,
        });
      }
      if (pathname === "/v1/pages/page_mcp_1/markdown" && init?.method === "PATCH") {
        remoteEdited = "2026-12-05T10:00:00.000Z";
        return jsonResponse({
          id: "page_mcp_1",
          object: "page",
          url: "https://notion.so/page_mcp_1",
          last_edited_time: remoteEdited,
        });
      }
      return jsonResponse({ message: "Not found" }, 404);
    });

    try {
      const { call } = createFixture();
      const providers = await call("list_connector_providers");
      expect(providers.providers.map((p) => p.id)).toEqual(["notion", "feishu-docs", "email-imap"]);

      const { connector } = await call("create_connector", {
        providerId: "notion",
        name: "MCP Notion",
        config: {},
        secrets: { integrationToken: "ntn_super_secret_mcp" },
      });
      expect(connector.configuredSecretKeys).toEqual(["integrationToken"]);
      expect(JSON.stringify(connector)).not.toContain("ntn_super_secret_mcp");

      const listed = await call("list_connectors");
      expect(listed.connectors).toHaveLength(1);
      expect(JSON.stringify(listed)).not.toContain("ntn_super_secret_mcp");

      expect(await call("test_connector", { connectorId: connector.id })).toEqual({
        ok: true,
        accountLabel: "MCP Bot (Team)",
      });

      const browsed = await call("browse_connector", { connectorId: connector.id, limit: 10 });
      expect(browsed.items).toHaveLength(1);
      expect(browsed.items[0].id).toBe("page_mcp_1");

      const { binding } = await call("create_connector_binding", {
        connectorId: connector.id,
        name: "Sync Specs",
        notebookId: "nb_mcp_conn",
        defaultTags: ["notion"],
        scheduleCron: "0 */6 * * *",
        scheduleTimezone: "Asia/Shanghai",
      });
      expect(binding.scheduleCron).toBe("0 */6 * * *");

      const pulled = await call("run_connector_binding", {
        connectorId: connector.id,
        bindingId: binding.id,
      });
      expect(pulled.createdMemoIds).toHaveLength(1);
      const memoId = pulled.createdMemoIds[0];

      const links = await call("list_memo_connector_links", { memoId });
      expect(links.links).toHaveLength(1);
      expect(links.links[0].externalId).toBe("page_mcp_1");

      // Conflict guard on push
      remoteEdited = "2026-12-05T09:00:00.000Z";
      await expect(call("push_memo_to_connector", {
        memoId,
        connectorId: connector.id,
        force: false,
      })).rejects.toMatchObject({ code: "connector_push_conflict", status: 409 });

      const pushed = await call("push_memo_to_connector", {
        memoId,
        connectorId: connector.id,
        force: true,
      });
      expect(pushed.link.remoteRevision).toBe("2026-12-05T10:00:00.000Z");

      // Cleanup via MCP
      expect(await call("delete_connector_binding", { connectorId: connector.id, bindingId: binding.id })).toEqual({
        deleted: true,
        bindingId: binding.id,
      });
      expect(await call("delete_connector", { connectorId: connector.id })).toEqual({
        deleted: true,
        connectorId: connector.id,
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test("enforces notebook-restricted token boundary, read-only scope boundary, demo mode, and companion schemas", async () => {
    // 1. Notebook-restricted token cannot access workspace-level connectors
    const restricted = createFixture({
      scopes: ["read:memos", "write:memos"],
      notebookAccess: [{ notebookId: "nb_mcp_conn", accessLevel: "write" }],
    });
    await expect(restricted.call("list_connector_providers")).rejects.toMatchObject({
      code: "notebook_access_denied",
      status: 403,
    });
    await expect(restricted.call("create_connector", {
      providerId: "notion",
      name: "Blocked",
      secrets: { integrationToken: "ntn_blocked" },
    })).rejects.toMatchObject({ code: "notebook_access_denied", status: 403 });

    // 2. Read-only token can list providers/connectors but cannot mutate
    const readOnly = createFixture({ scopes: ["read:memos"] });
    const providers = await readOnly.call("list_connector_providers");
    expect(providers.providers.length).toBeGreaterThanOrEqual(3);
    await expect(readOnly.call("create_connector", {
      providerId: "notion",
      name: "Blocked",
      secrets: { integrationToken: "ntn_blocked" },
    })).rejects.toMatchObject({ status: 403 });

    // 3. Demo mode blocks connector mutations
    const demo = createFixture({ demoMode: true });
    await expect(demo.call("create_connector", {
      providerId: "notion",
      name: "Demo Blocked",
      secrets: { integrationToken: "ntn_demo" },
    })).rejects.toMatchObject({ status: 403 });

    // 4. Companion validator accepts operational tools and rejects credential-management tools
    expect(validateCompanionTool("list_connector_providers", {}).definition.name).toBe("list_connector_providers");
    expect(validateCompanionTool("push_memo_to_connector", { memoId: "m1", connectorId: "c1" }).definition.name)
      .toBe("push_memo_to_connector");
    expect(() => validateCompanionTool("create_connector", { providerId: "notion", name: "X" }))
      .toThrow(/not available/);
  });

  test("executes Gmail/IMAP directly via MCP when Docker runtime injects Node connector registry", async () => {
    const rawMail = [
      "Subject: Gmail Test Note",
      "From: Alice <alice@gmail.com>",
      "Date: Sat, 05 Dec 2026 10:00:00 +0800",
      "Message-ID: <gmail-1@gmail.com>",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Pulled straight from Docker runtime via MCP.",
    ].join("\r\n");

    const createMockSocket = async () => {
      const socket = new Duplex({
        read() {},
        write(chunk, _encoding, callback) {
          for (const line of chunk.toString("latin1").split("\r\n").filter(Boolean)) {
            const space = line.indexOf(" ");
            const tag = line.slice(0, space);
            const cmd = line.slice(space + 1);
            if (cmd.startsWith("LOGIN ")) socket.push(`${tag} OK LOGIN\r\n`);
            else if (cmd.startsWith("LIST ")) {
              socket.push('* LIST (\\HasNoChildren) "/" "INBOX"\r\n');
              socket.push('* LIST (\\HasNoChildren) "/" "EdgeEver"\r\n');
              socket.push(`${tag} OK LIST\r\n`);
            } else if (cmd.startsWith("EXAMINE ")) socket.push(`${tag} OK EXAMINE\r\n`);
            else if (cmd.startsWith("UID SEARCH ")) socket.push(`* SEARCH 7\r\n${tag} OK SEARCH\r\n`);
            else if (cmd.startsWith("UID FETCH ")) {
              const buf = Buffer.from(rawMail, "latin1");
              socket.push(`* 1 FETCH (UID 7 INTERNALDATE "05-Dec-2026 10:00:00 +0800" BODY[] {${buf.length}}\r\n`);
              socket.push(buf);
              socket.push(`)\r\n${tag} OK FETCH\r\n`);
            } else if (cmd === "LOGOUT") socket.push(`* BYE\r\n${tag} OK LOGOUT\r\n`);
          }
          callback();
        },
      });
      queueMicrotask(() => socket.push("* OK Gmail IMAP Ready\r\n"));
      return socket;
    };

    const dockerRegistry = createUniversalConnectorRegistry()
      .registerProvider(createEmailImapProvider({ createSocket: createMockSocket }));
    const fixture = createFixture();
    fixture.context.env.EDGE_EVER_RUNTIME = "self-hosted-bun";
    fixture.context.env.connectorRegistry = dockerRegistry;

    const providers = await fixture.call("list_connector_providers");
    expect(providers.runtime).toBe("docker");

    const { connector } = await fixture.call("create_connector", {
      providerId: "email-imap",
      name: "Gmail",
      config: { host: "imap.gmail.com", port: 993, tls: true, username: "me@gmail.com" },
      secrets: { password: "abcd efgh ijkl mnop" },
    });
    expect(await fixture.call("test_connector", { connectorId: connector.id })).toMatchObject({ ok: true });

    const { binding } = await fixture.call("create_connector_binding", {
      connectorId: connector.id,
      name: "Gmail EdgeEver Label",
      notebookId: "nb_mcp_conn",
      config: { mailbox: "EdgeEver" },
      scheduleCron: "0 * * * *",
      scheduleTimezone: "Asia/Shanghai",
    });
    expect(binding.executorDeviceId).toBeNull();

    const pulled = await fixture.call("run_connector_binding", {
      connectorId: connector.id,
      bindingId: binding.id,
    });
    expect(pulled.createdMemoIds).toHaveLength(1);
    expect(pulled.syncCursor).toBe("EdgeEver:7");
  });
});
