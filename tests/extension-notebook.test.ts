import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import type { AppEnv, AuthContext } from "../apps/api/src/api-context";
import { registerNotebookRoutes } from "../apps/api/src/notebook-routes";
import { createSelfHostedStorageAdapter } from "../apps/api/src/self-hosted-storage-adapter";
import { createNotebook, DEFAULT_SETTINGS, listNotebooks } from "../apps/extension/src/extension";

test("the clipper creates a top-level notebook and respects notebook access restrictions", async () => {
  const settings = { ...DEFAULT_SETTINGS, instanceUrl: "https://example.com", token: "token", notebookId: "nb_inbox" };
  const auth: AuthContext = {
    kind: "agent", actorType: "agent", actorId: "tok_agent", username: "agent", displayName: null,
    scopes: ["read:notebooks", "write:notebooks"], workspaceId: "ws_default", role: "member",
  };
  const app = new Hono<AppEnv>();
  app.use("/api/v1/*", async (context, next) => {
    expect(context.req.header("Authorization")).toBe("Bearer token");
    context.set("auth", auth);
    await next();
  });
  registerNotebookRoutes(app, async () => {});

  const db = new Database(":memory:");
  const originalFetch = globalThis.fetch;
  const originalChrome = globalThis.chrome;
  try {
    globalThis.chrome = { i18n: { getMessage: (key: string) => key } };
    const migrations = new URL("../migrations/", import.meta.url);
    for (const file of readdirSync(migrations).filter(file => file.endsWith(".sql")).sort()) {
      db.exec(readFileSync(new URL(file, migrations), "utf8"));
    }
    const storage = createSelfHostedStorageAdapter(db, tmpdir());
    globalThis.fetch = async (url, init) => app.request(url, init, { storage });

    const { notebook } = await createNotebook(settings, "Research");
    expect(notebook).toMatchObject({ name: "Research", parentId: null });
    const { notebooks } = await listNotebooks(settings);
    expect(notebooks.map(book => book.id)).toContain(notebook.id);

    auth.notebookAccess = [{ notebookId: notebook.id, read: true, write: true }];
    auth.notebookAccessLevel = "write";
    await expect(createNotebook(settings, "Restricted")).rejects.toThrow("create a top-level notebook");
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.chrome = originalChrome;
    db.close();
  }
});
