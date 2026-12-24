import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { ConnectorError, createUniversalConnectorRegistry } from "@edgeever/connectors";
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

const mockDesktopMailManifest = {
  id: "mock-desktop-mail",
  category: "email",
  name: "Mock Desktop Mail",
  description: "Desktop-only mailbox provider manifest.",
  runtimes: ["desktop"],
  capabilities: ["browse", "pull"],
  credentialFields: [
    { key: "host", type: "text", label: "Host", required: true },
    { key: "port", type: "number", label: "Port", defaultValue: 993 },
    { key: "tls", type: "boolean", label: "TLS", defaultValue: true },
    { key: "username", type: "text", label: "Username", required: true },
    { key: "password", type: "secret", label: "Password", requiredForCreate: true },
  ],
  bindingFields: [
    { key: "mailbox", type: "text", label: "Mailbox", defaultValue: "INBOX" },
  ],
};

const createMockDocsRegistry = (state) =>
  createUniversalConnectorRegistry({
    providers: [{
      manifest: {
        id: "mock-docs",
        category: "docs",
        name: "Mock Docs",
        description: "Universal docs provider for MCP connector tests.",
        runtimes: ["cloudflare", "docker", "desktop"],
        capabilities: ["browse", "pull", "push"],
        credentialFields: [
          { key: "apiToken", type: "secret", label: "API Token", requiredForCreate: true },
        ],
        bindingFields: [],
      },
      async testConnection() {
        return { ok: true, accountLabel: "MCP Bot (Team)" };
      },
      async browse() {
        return {
          items: [{
            id: "page_mcp_1",
            title: "Spec Doc",
            kind: "document",
            url: "https://docs.example.com/page_mcp_1",
            updatedAt: state.remoteEdited,
          }],
          nextCursor: null,
        };
      },
      async pull() {
        return {
          documents: [{
            externalId: "page_mcp_1",
            externalUrl: "https://docs.example.com/page_mcp_1",
            title: "Spec Doc",
            markdown: "# Spec Doc\n\nManaged via MCP.",
            revision: state.remoteEdited,
            updatedAt: state.remoteEdited,
          }],
          nextCursor: state.remoteEdited,
        };
      },
      async push(_ctx, params) {
        if (!params.force && params.expectedRevision && state.remoteEdited !== params.expectedRevision) {
          throw new ConnectorError("connector_push_conflict", "Remote doc changed.", 409, {
            remoteRevision: state.remoteEdited,
          });
        }
        state.remoteEdited = "2026-12-05T10:00:00.000Z";
        return {
          externalId: "page_mcp_1",
          externalUrl: "https://docs.example.com/page_mcp_1",
          revision: state.remoteEdited,
          created: false,
        };
      },
    }],
    manifests: [mockDesktopMailManifest],
  });

const createFixture = ({
  scopes = ["read:memos", "write:memos"],
  notebookAccess = null,
  demoMode = false,
  connectorRegistry,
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
      ...(connectorRegistry ? { connectorRegistry } : {}),
    },
    get: (key) => (key === "auth" ? auth : undefined),
  };
  return { sqlite, auth, context, call: (tool, args = {}) => callMcpTool(context, auth, tool, args) };
};

describe("MCP connector tools", () => {
  test("default open-source registry lists zero built-in providers", async () => {
    const { call } = createFixture();
    const providers = await call("list_connector_providers");
    expect(providers.providers).toEqual([]);
  });

  test("supports full connector setup, test, browse, binding pull, memo push, and never leaks secrets", async () => {
    const state = { remoteEdited: "2026-12-05T08:00:00.000Z" };
    const { call } = createFixture({ connectorRegistry: createMockDocsRegistry(state) });
    const providers = await call("list_connector_providers");
    expect(providers.providers.map((p) => p.id)).toEqual(["mock-desktop-mail", "mock-docs"]);

    const { connector } = await call("create_connector", {
      providerId: "mock-docs",
      name: "MCP Docs",
      config: {},
      secrets: { apiToken: "tok_super_secret_mcp" },
    });
    expect(connector.configuredSecretKeys).toEqual(["apiToken"]);
    expect(JSON.stringify(connector)).not.toContain("tok_super_secret_mcp");

    const listed = await call("list_connectors");
    expect(listed.connectors).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain("tok_super_secret_mcp");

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
      defaultTags: ["docs"],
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
    state.remoteEdited = "2026-12-05T09:00:00.000Z";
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
  });

  test("enforces notebook-restricted token boundary, read-only scope boundary, demo mode, and companion schemas", async () => {
    const registry = createMockDocsRegistry({ remoteEdited: "2026-12-05T08:00:00.000Z" });

    // 1. Notebook-restricted token cannot access workspace-level connectors
    const restricted = createFixture({
      scopes: ["read:memos", "write:memos"],
      notebookAccess: [{ notebookId: "nb_mcp_conn", accessLevel: "write" }],
      connectorRegistry: registry,
    });
    await expect(restricted.call("list_connector_providers")).rejects.toMatchObject({
      code: "notebook_access_denied",
      status: 403,
    });
    await expect(restricted.call("create_connector", {
      providerId: "mock-docs",
      name: "Blocked",
      secrets: { apiToken: "tok_blocked" },
    })).rejects.toMatchObject({ code: "notebook_access_denied", status: 403 });

    // 2. Read-only token can list providers/connectors but cannot mutate
    const readOnly = createFixture({ scopes: ["read:memos"], connectorRegistry: registry });
    const providers = await readOnly.call("list_connector_providers");
    expect(providers.providers.length).toBeGreaterThanOrEqual(2);
    await expect(readOnly.call("create_connector", {
      providerId: "mock-docs",
      name: "Blocked",
      secrets: { apiToken: "tok_blocked" },
    })).rejects.toMatchObject({ status: 403 });

    // 3. Demo mode blocks connector mutations
    const demo = createFixture({ demoMode: true, connectorRegistry: registry });
    await expect(demo.call("create_connector", {
      providerId: "mock-docs",
      name: "Demo Blocked",
      secrets: { apiToken: "tok_demo" },
    })).rejects.toMatchObject({ status: 403 });

    // 4. Companion validator accepts operational tools and rejects credential-management tools
    expect(validateCompanionTool("list_connector_providers", {}).definition.name).toBe("list_connector_providers");
    expect(validateCompanionTool("push_memo_to_connector", { memoId: "m1", connectorId: "c1" }).definition.name)
      .toBe("push_memo_to_connector");
    expect(() => validateCompanionTool("create_connector", { providerId: "mock-docs", name: "X" }))
      .toThrow(/not available/);
  });

  test("keeps Docker server runtime aligned with Cloudflare: desktop-only provider can be configured via MCP but executes only on desktop", async () => {
    const registry = createMockDocsRegistry({ remoteEdited: "2026-12-05T08:00:00.000Z" });
    const fixture = createFixture({ connectorRegistry: registry });
    fixture.context.env.EDGE_EVER_RUNTIME = "self-hosted-bun";

    const providers = await fixture.call("list_connector_providers");
    expect(providers.runtime).toBe("docker");
    expect(providers.providers.find((provider) => provider.id === "mock-desktop-mail")?.runtimes).toEqual(["desktop"]);

    const { connector } = await fixture.call("create_connector", {
      providerId: "mock-desktop-mail",
      name: "Desktop Mail",
      config: { host: "mail.example.com", port: 993, tls: true, username: "me@example.com" },
      secrets: { password: "abcd efgh ijkl mnop" },
    });

    await expect(
      fixture.call("test_connector", { connectorId: connector.id }),
    ).rejects.toMatchObject({ status: 400, code: "connector_runtime_unsupported" });

    const { binding } = await fixture.call("create_connector_binding", {
      connectorId: connector.id,
      name: "Desktop Mail Label",
      notebookId: "nb_mcp_conn",
      config: { mailbox: "EdgeEver" },
    });

    await expect(
      fixture.call("run_connector_binding", { connectorId: connector.id, bindingId: binding.id }),
    ).rejects.toMatchObject({ status: 400, code: "connector_runtime_unsupported" });
  });
});
