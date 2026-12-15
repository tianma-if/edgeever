import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { registerAiRoutes } from "./ai-routes.ts";

class Stmt {
  constructor(db, sql, bindings = []) { this.db = db; this.sql = sql; this.bindings = bindings; }
  bind(...bindings) { return new Stmt(this.db, this.sql, bindings); }
  async all() { return { results: this.db.query(this.sql).all(...this.bindings), success: true, meta: {} }; }
  async first() { return this.db.query(this.sql).get(...this.bindings) ?? null; }
  async run() {
    const result = this.db.query(this.sql).run(...this.bindings);
    return { success: true, meta: { changes: result.changes } };
  }
}
class Db {
  constructor(db) { this.db = db; }
  prepare(sql) { return new Stmt(this.db, sql); }
  async batch(statements) {
    return this.db.transaction(() => statements.map((statement) => this.db.query(statement.sql).run(...statement.bindings)))();
  }
}
const createEnvironment = () => {
  const sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) sqlite.exec(readFileSync(migration, "utf8"));
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)").run("ws_member", "Member workspace");
  return { sqlite, environment: { storage: { db: new Db(sqlite), resources: {} }, EDGE_EVER_AUTH_PASSWORD: "x".repeat(32) } };
};
const createApp = ({ demoMode = false } = {}) => {
  const app = new Hono();
  app.use("/api/v1/*", async (context, next) => {
    context.set("auth", {
      kind: "user", actorType: "user", actorId: "usr_member", username: "member", displayName: "Member",
      scopes: [], workspaceId: "ws_member", role: "member",
    });
    await next();
  });
  registerAiRoutes(app, { isDemoMode: () => demoMode });
  return app;
};
const jsonRequest = (method, body) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("JEV model settings routes", () => {
  test("saves an encrypted JEV config, prepares direct credentials and enforces enablement", async () => {
    const { sqlite, environment } = createEnvironment();
    const app = createApp();
    const defaults = await app.request("/api/v1/ai/jev-settings", undefined, environment);
    expect(defaults.status).toBe(200);
    expect(await defaults.json()).toMatchObject({
      configured: false, hasApiKey: false, modelId: "jev-latest",
      baseUrl: "https://api.typesafe.ai/v1", isEnabled: true, readOnly: false,
    });

    const missingKey = await app.request("/api/v1/ai/jev-settings", jsonRequest("PUT", {
      modelId: "jev-latest", baseUrl: "https://api.typesafe.ai/v1", isEnabled: true,
    }), environment);
    expect(missingKey.status).toBe(400);
    expect(await missingKey.json()).toMatchObject({ error: { code: "jev_api_key_required" } });

    const saved = await app.request("/api/v1/ai/jev-settings", jsonRequest("PUT", {
      modelId: "jev-1.14.0", baseUrl: "https://api.typesafe.ai/v1/", apiKey: "ts-secret", isEnabled: true,
    }), environment);
    expect(saved.status).toBe(200);
    const savedBody = await saved.json();
    expect(savedBody).toMatchObject({
      configured: true, hasApiKey: true, modelId: "jev-1.14.0", baseUrl: "https://api.typesafe.ai/v1",
    });
    expect(JSON.stringify(savedBody)).not.toContain("ts-secret");
    const row = sqlite.query("SELECT api_key_encrypted, model_id FROM ai_jev_configs WHERE workspace_id='ws_member'").get();
    expect(row.model_id).toBe("jev-1.14.0");
    expect(row.api_key_encrypted).not.toContain("ts-secret");

    const prepared = await app.request("/api/v1/ai/jev/prepare", { method: "POST", body: "{}" }, environment);
    expect(prepared.status).toBe(200);
    expect(prepared.headers.get("Cache-Control")).toBe("no-store");
    expect(await prepared.json()).toEqual({
      provider: "typesafe", baseUrl: "https://api.typesafe.ai/v1", apiKey: "ts-secret", modelId: "jev-1.14.0",
    });

    const updated = await app.request("/api/v1/ai/jev-settings", jsonRequest("PUT", {
      modelId: "jev-latest", baseUrl: "https://api.typesafe.ai/v1", isEnabled: false,
    }), environment);
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ configured: false, hasApiKey: true, isEnabled: false });
    const disabled = await app.request("/api/v1/ai/jev/prepare", { method: "POST", body: "{}" }, environment);
    expect(disabled.status).toBe(409);
    expect(await disabled.json()).toMatchObject({ error: { code: "jev_not_configured" } });
    sqlite.close();
  });

  test("reports unavailable saved credentials instead of leaking decryption failures", async () => {
    const { sqlite, environment } = createEnvironment();
    const app = createApp();
    sqlite.query(`INSERT INTO ai_jev_configs (workspace_id, model_id, base_url, api_key_encrypted, is_enabled)
      VALUES ('ws_member', 'jev-latest', 'https://api.typesafe.ai/v1', 'v1.invalid.invalid', 1)`).run();
    const settings = await app.request("/api/v1/ai/jev-settings", undefined, environment);
    expect(await settings.json()).toMatchObject({ configured: false, hasApiKey: true, credentialsUnavailable: true });
    const prepared = await app.request("/api/v1/ai/jev/prepare", { method: "POST", body: "{}" }, environment);
    expect(prepared.status).toBe(503);
    expect(await prepared.json()).toMatchObject({ error: { code: "jev_credentials_unavailable" } });
    sqlite.close();
  });
});
