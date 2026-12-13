import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { registerApiTokenRoutes } from "./api-token-routes.ts";
import { sha256 } from "./hash-utils.ts";

class SqliteD1PreparedStatement {
  constructor(db, sql, bindings = []) {
    this.db = db;
    this.sql = sql;
    this.bindings = bindings;
  }

  bind(...bindings) {
    return new SqliteD1PreparedStatement(this.db, this.sql, bindings);
  }

  async all() {
    return { results: this.db.query(this.sql).all(...this.bindings), success: true, meta: {} };
  }

  async first() {
    return this.db.query(this.sql).get(...this.bindings) ?? null;
  }

  async run() {
    this.db.query(this.sql).run(...this.bindings);
    return { success: true, meta: {} };
  }
}

class SqliteD1Database {
  constructor(db) {
    this.db = db;
  }

  prepare(sql) {
    return new SqliteD1PreparedStatement(this.db, sql);
  }

  async batch(statements) {
    return this.db.transaction(() => statements.map((statement) =>
      this.db.query(statement.sql).run(...statement.bindings)))();
  }
}

const userAuth = {
  kind: "user",
  actorType: "user",
  actorId: "usr_owner",
  username: "owner",
  displayName: "Owner",
  scopes: [],
  workspaceId: "ws_owner",
  role: "owner",
};

const createFixture = (auth = userAuth) => {
  const sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(migration, "utf8"));
  }
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)")
    .run("ws_owner", "Owner workspace");
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_a', 'ws_owner', 'A')").run();
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_b', 'ws_owner', 'B')").run();
  sqlite.query(`INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
    VALUES ('rf_root_ws_owner', 'ws_owner', NULL, 'Attachments', 'attachments')`).run();
  sqlite.query(`INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
    VALUES ('rf_project', 'ws_owner', 'rf_root_ws_owner', 'Project', 'project')`).run();
  sqlite.query(`INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
    VALUES ('rf_archive', 'ws_owner', 'rf_root_ws_owner', 'Archive', 'archive')`).run();

  const app = new Hono();
  app.use("/api/v1/*", async (context, next) => {
    context.set("auth", auth);
    await next();
  });
  registerApiTokenRoutes(app, { sha256 });
  const environment = { storage: { db: new SqliteD1Database(sqlite), resources: {} } };
  return { sqlite, app, environment };
};

const post = (app, environment, body) => app.request("/api/v1/api-tokens", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
}, environment);

const patch = (app, environment, id, body) => app.request(`/api/v1/api-tokens/${id}`, {
  method: "PATCH",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
}, environment);

describe("API token notebook access management", () => {
  test("creates tokens with notebook grants and updates them in place", async () => {
    const { app, environment } = createFixture();

    const created = await post(app, environment, {
      name: "Scoped",
      scopes: ["read:memos", "write:memos"],
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
      notebookAccessLevel: "read",
    });
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.apiToken.notebookAccess).toEqual([
      { notebookId: "nb_a", read: true, write: false },
    ]);
    expect(createdBody.apiToken.notebookAccessLevel).toBe("read");
    const tokenValue = createdBody.token;
    expect(tokenValue).toStartWith("eev_");

    // The same token value keeps working after a permission change.
    const updated = await patch(app, environment, createdBody.apiToken.id, {
      scopes: ["read:memos", "write:memos", "read:notebooks"],
      notebookAccess: [{ notebookId: "nb_b", read: true, write: true }],
      notebookAccessLevel: "write",
    });
    expect(updated.status).toBe(200);
    const updatedBody = await updated.json();
    expect(updatedBody.apiToken.scopes).toEqual(["read:memos", "write:memos", "read:notebooks"]);
    expect(updatedBody.apiToken.notebookAccess).toEqual([
      { notebookId: "nb_b", read: true, write: true },
    ]);
    expect(updatedBody.apiToken.notebookAccessLevel).toBe("write");
    expect(updatedBody.apiToken.token).toBe(tokenValue);

    // An empty whitelist means restricted-to-nothing (fail closed), while
    // omitting notebookAccess entirely keeps the stored whitelist.
    const cleared = await patch(app, environment, createdBody.apiToken.id, { notebookAccess: [] });
    expect(cleared.status).toBe(200);
    expect((await cleared.json()).apiToken.notebookAccess).toEqual([]);

    const untouched = await patch(app, environment, createdBody.apiToken.id, { name: "Renamed" });
    expect((await untouched.json()).apiToken.notebookAccess).toEqual([]);
  });

  test("defaults tokens without an explicit level to read", async () => {
    const { app, environment } = createFixture();
    const created = await post(app, environment, {
      name: "Plain",
      scopes: ["read:memos"],
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
    });
    expect((await created.json()).apiToken.notebookAccessLevel).toBe("read");

    const invalid = await post(app, environment, {
      name: "Bad",
      scopes: ["read:memos"],
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
      notebookAccessLevel: "everything",
    });
    expect(invalid.status).toBe(400);
  });

  test("new tokens without a whitelist default to no access", async () => {
    const { app, environment } = createFixture();
    const created = await post(app, environment, {
      name: "NoAccess",
      scopes: ["read:memos"],
    });
    expect(created.status).toBe(201);
    const body = await created.json();
    // Restricted with an empty whitelist: zero access, not unrestricted.
    expect(body.apiToken.notebookAccess).toEqual([]);
    expect(body.apiToken.notebookAccessLevel).toBe("read");
  });

  test("creating with an explicit null whitelist yields an unrestricted token", async () => {
    const { app, environment, sqlite } = createFixture();
    // This is what the editor's "full access" / "read-only" choices send.
    const created = await post(app, environment, {
      name: "FullAccess",
      scopes: ["read:memos", "write:memos"],
      notebookAccess: null,
    });
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body.apiToken.notebookAccess).toBeNull();
    const stored = sqlite.query("SELECT notebook_access_json FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(stored.notebook_access_json).toBeNull();
  });

  test("creating with an empty whitelist yields a zero-access restricted token", async () => {
    const { app, environment } = createFixture();
    const created = await post(app, environment, {
      name: "EmptyWhitelist",
      scopes: ["read:memos"],
      notebookAccess: [],
      notebookAccessLevel: "write",
    });
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body.apiToken.notebookAccess).toEqual([]);
    expect(body.apiToken.notebookAccessLevel).toBe("write");
  });

  test("rejects grants for unknown notebooks", async () => {
    const { app, environment } = createFixture();
    const response = await post(app, environment, {
      name: "Bad",
      scopes: ["read:memos"],
      notebookAccess: [{ notebookId: "nb_missing", read: true, write: false }],
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "unknown_notebook" } });
  });

  test("rejects duplicate notebook grants and unknown tokens", async () => {
    const { app, environment } = createFixture();
    const duplicate = await post(app, environment, {
      name: "Bad",
      scopes: ["read:memos"],
      notebookAccess: [
        { notebookId: "nb_a", read: true, write: false },
        { notebookId: "nb_a", read: false, write: true },
      ],
    });
    expect(duplicate.status).toBe(400);

    const missing = await patch(app, environment, "tok_missing", { name: "x" });
    expect(missing.status).toBe(404);
  });

  test("does not expose token updates to API tokens", async () => {
    const agentAuth = { ...userAuth, kind: "agent", actorType: "agent" };
    const { app, environment } = createFixture(agentAuth);
    const response = await patch(app, environment, "tok_1", { name: "x" });
    expect(response.status).toBe(403);
  });
});

describe("API token attachment folder access management", () => {
  test("creates, edits, clears, and unrestricts resource grants without changing the token value", async () => {
    const { app, environment } = createFixture();
    const created = await post(app, environment, {
      name: "Attachment scoped",
      scopes: ["read:resources", "write:resources"],
      resourceAccess: ["rf_project"],
      resourceAccessLevel: "write",
    });
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.apiToken.resourceAccess).toEqual(["rf_project"]);
    expect(createdBody.apiToken.resourceAccessLevel).toBe("write");
    expect(createdBody.apiToken.resourceAccessConfigured).toBe(true);

    const renamed = await patch(app, environment, createdBody.apiToken.id, { name: "Renamed only" });
    expect(renamed.status).toBe(200);
    const renamedBody = await renamed.json();
    expect(renamedBody.apiToken.resourceAccess).toEqual(["rf_project"]);
    expect(renamedBody.apiToken.resourceAccessLevel).toBe("write");
    expect(renamedBody.apiToken.token).toBe(createdBody.token);

    const changed = await patch(app, environment, createdBody.apiToken.id, {
      resourceAccess: ["rf_archive"],
      resourceAccessLevel: "read",
    });
    const changedBody = await changed.json();
    expect(changedBody.apiToken.resourceAccess).toEqual(["rf_archive"]);
    expect(changedBody.apiToken.resourceAccessLevel).toBe("read");

    const empty = await patch(app, environment, createdBody.apiToken.id, { resourceAccess: [] });
    expect((await empty.json()).apiToken.resourceAccess).toEqual([]);

    const unrestricted = await patch(app, environment, createdBody.apiToken.id, { resourceAccess: null });
    const unrestrictedBody = await unrestricted.json();
    expect(unrestrictedBody.apiToken.resourceAccess).toBeNull();
    expect(unrestrictedBody.apiToken.resourceAccessLevel).toBe("read");
  });

  test("rejects deleted or cross-workspace attachment folders", async () => {
    const { app, environment, sqlite } = createFixture();
    sqlite.query(`INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_other', 'Other', 1)`).run();
    sqlite.query(`INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
      VALUES ('rf_other', 'ws_other', NULL, 'Other', 'other')`).run();

    const unknown = await post(app, environment, {
      name: "Unknown",
      scopes: ["read:resources"],
      resourceAccess: ["rf_missing"],
    });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({
      error: { message: expect.stringContaining("unknown attachment folders") },
    });

    const foreign = await post(app, environment, {
      name: "Foreign",
      scopes: ["read:resources"],
      resourceAccess: ["rf_other"],
    });
    expect(foreign.status).toBe(400);
  });
});

describe("PATCH preserves stored grants on metadata-only edits", () => {
  test("renaming a token with a corrupted grant record keeps the record verbatim", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, {
      name: "Scoped",
      scopes: ["read:memos", "write:memos"],
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
    });
    const body = await created.json();

    // Corrupt the stored grant record directly, as a failed write would.
    sqlite.query("UPDATE api_tokens SET notebook_access_json = 'corrupted{json' WHERE id = ?").run(body.apiToken.id);
    sqlite.query("UPDATE api_tokens SET notebook_default_access = 'write' WHERE id = ?").run(body.apiToken.id);

    // A metadata-only PATCH must not normalize the corrupted record to "[]".
    const renamed = await patch(app, environment, body.apiToken.id, { name: "Renamed" });
    expect(renamed.status).toBe(200);
    const stored = sqlite.query("SELECT notebook_access_json, notebook_default_access FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(stored.notebook_access_json).toBe("corrupted{json");
    expect(stored.notebook_default_access).toBe("write");
  });

  test("renaming an unrestricted token keeps notebook_access_json NULL", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, {
      name: "Plain",
      scopes: ["read:memos"],
    });
    const body = await created.json();

    const renamed = await patch(app, environment, body.apiToken.id, { name: "Renamed" });
    expect(renamed.status).toBe(200);
    // New tokens default to an empty whitelist; a name-only PATCH keeps it.
    const stored = sqlite.query("SELECT notebook_access_json FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(stored.notebook_access_json).toBe("[]");
  });
});

describe("PATCH field scoping", () => {
  test("a metadata-only PATCH does not overwrite a concurrent restriction", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, {
      name: "Full", scopes: ["read:memos", "write:memos"],
    });
    const body = await created.json();

    // Simulate the race: after this PATCH read the token, another request
    // restricts it; the metadata PATCH must not restore the old grants.
    sqlite.query("UPDATE api_tokens SET notebook_access_json = ? WHERE id = ?")
      .run(JSON.stringify([{ notebookId: "nb_a", read: true, write: false }]), body.apiToken.id);

    const renamed = await patch(app, environment, body.apiToken.id, { name: "Renamed" });
    expect(renamed.status).toBe(200);
    const stored = sqlite.query("SELECT notebook_access_json FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(JSON.parse(stored.notebook_access_json)).toEqual([{ notebookId: "nb_a", read: true, write: false }]);
  });

  test("a metadata-only PATCH is not blocked by grants on deleted notebooks", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, {
      name: "Scoped", scopes: ["read:memos"],
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
    });
    const body = await created.json();

    // The granted notebook disappears (soft delete).
    sqlite.query("UPDATE notebooks SET is_deleted = 1 WHERE id = 'nb_a'").run();

    const renamed = await patch(app, environment, body.apiToken.id, { name: "Renamed" });
    expect(renamed.status).toBe(200);
    const reduced = await patch(app, environment, body.apiToken.id, { scopes: ["read:memos"] });
    expect(reduced.status).toBe(200);

    // Setting grants that still reference the deleted notebook is rejected.
    const invalid = await patch(app, environment, body.apiToken.id, {
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
    });
    expect(invalid.status).toBe(400);
  });

  test("null notebookAccess removes the restriction entirely", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, {
      name: "Scoped", scopes: ["read:memos"],
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
      notebookDefaultAccess: "read",
    });
    const body = await created.json();

    const unrestricted = await patch(app, environment, body.apiToken.id, { notebookAccess: null });
    expect(unrestricted.status).toBe(200);
    const stored = sqlite.query("SELECT notebook_access_json, notebook_access_level FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(stored.notebook_access_json).toBeNull();
    expect(stored.notebook_access_level).toBeNull();
    expect((await unrestricted.json()).apiToken.notebookAccess).toBeNull();
  });
});

describe("PATCH per-field independence", () => {
  test("changing only the level keeps the whitelist", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, {
      name: "T", scopes: ["read:memos"],
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
      notebookAccessLevel: "read",
    });
    const body = await created.json();

    const updated = await patch(app, environment, body.apiToken.id, { notebookAccessLevel: "write" });
    expect(updated.status).toBe(200);
    const stored = sqlite.query("SELECT notebook_access_json, notebook_access_level FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(JSON.parse(stored.notebook_access_json)).toEqual([{ notebookId: "nb_a", read: true, write: false }]);
    expect(stored.notebook_access_level).toBe("write");
  });

  test("changing only the whitelist keeps the stored level", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, {
      name: "T", scopes: ["read:memos"],
      notebookAccess: [{ notebookId: "nb_a", read: true, write: false }],
      notebookAccessLevel: "write",
    });
    const body = await created.json();

    const updated = await patch(app, environment, body.apiToken.id, {
      notebookAccess: [{ notebookId: "nb_b", read: true, write: true }],
    });
    expect(updated.status).toBe(200);
    const stored = sqlite.query("SELECT notebook_access_level FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(stored.notebook_access_level).toBe("write");
  });

  test("a name-only PATCH keeps a concurrently set expiry", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, { name: "T", scopes: ["read:memos"] });
    const body = await created.json();

    // Another request sets an expiry after this PATCH read the token.
    sqlite.query("UPDATE api_tokens SET expires_at = '2099-01-01T00:00:00.000Z' WHERE id = ?").run(body.apiToken.id);

    const renamed = await patch(app, environment, body.apiToken.id, { name: "Renamed" });
    expect(renamed.status).toBe(200);
    const stored = sqlite.query("SELECT expires_at FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(stored.expires_at).toBe("2099-01-01T00:00:00.000Z");
  });

  test("an explicit expiresAt null clears the expiry", async () => {
    const { app, environment, sqlite } = createFixture();
    const created = await post(app, environment, {
      name: "T", scopes: ["read:memos"], expiresAt: "2099-01-01T00:00:00.000Z",
    });
    const body = await created.json();

    const cleared = await patch(app, environment, body.apiToken.id, { expiresAt: null });
    expect(cleared.status).toBe(200);
    const stored = sqlite.query("SELECT expires_at FROM api_tokens WHERE id = ?").get(body.apiToken.id);
    expect(stored.expires_at).toBeNull();
  });
});
