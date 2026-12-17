import { test, expect } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEdgeEverClient } from "../../../../packages/client/src/index.ts";
import { localDecisionModel } from "./decision-model.mjs";

const storage = {
  isEncryptionAvailable: () => true,
  encryptString: text => Buffer.from(text).reverse(),
  decryptString: bytes => Buffer.from(bytes).reverse().toString(),
};

test("desktop decision settings and classification work without decision routes on the instance", async () => {
  const directory = await mkdtemp(join(tmpdir(), "edgeever-decision-"));
  const context = { directory, scope: "instance/account", storage, assertCurrent() {} };
  const invoke = (action, input) => localDecisionModel(context, action, input);
  const client = createEdgeEverClient({
    localDecisionModel: invoke,
    fetch: async () => { throw new Error("Unexpected server request"); },
    providerFetch: async (url, init) => {
      expect(url).toBe("https://api.typesafe.ai/v1/systemone");
      expect(init.headers.authorization).toBe("Bearer dedicated-secret");
      return Response.json({ answers: { notebook: { type: "choice", choice: "work" } } });
    },
  });
  try {
    const defaults = await client.getDecisionModelSettings();
    expect(defaults).toMatchObject({ provider: "typesafe", configured: false, modelId: "jev-latest" });
    await expect(client.testDecisionModelSettings()).rejects.toMatchObject({ code: "decision_model_not_configured" });
    const saved = await client.updateDecisionModelSettings({ ...defaults, apiKey: "dedicated-secret" });
    expect(saved.configured).toBe(true);
    expect(saved.apiKey).toBeUndefined();
    expect((await readFile(join(directory, "decision-model.enc"))).toString()).not.toContain("dedicated-secret");
    await expect(invoke("save", { ...saved, baseUrl: "https://other.example" })).rejects.toThrow("api_key_required");
    await expect(localDecisionModel({ ...context, scope: "different" }, "prepare")).rejects.toThrow("credentials_unavailable");
    await client.updateDecisionModelSettings({ ...saved, modelId: "jev-1.14.0" });
    expect(await client.testDecisionModelSettings()).toEqual({ ok: true });
    expect(await client.classifyNotebookWithDecisionModel({
      title: "Meeting", contentMarkdown: "Plan", notebooks: [{ id: "work", path: "Work" }, { id: "home", path: "Home" }],
    })).toMatchObject({ notebookId: "work", model: "jev-1.14.0" });
    await client.updateDecisionModelSettings({ ...saved, isEnabled: false });
    await expect(client.testDecisionModelSettings()).rejects.toMatchObject({ code: "decision_model_not_configured" });
    expect((await client.deleteDecisionModelSettings()).hasApiKey).toBe(false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("first save creates a missing account data directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "edgeever-decision-dir-"));
  const directory = join(root, "accounts", "scope");
  try {
    const saved = await localDecisionModel({
      directory, scope: "instance/account", storage, assertCurrent() {},
    }, "save", {
      provider: "typesafe", baseUrl: "https://api.typesafe.ai/v1", modelId: "jev-latest", apiKey: "secret", isEnabled: true,
    });
    expect(saved).toMatchObject({ configured: true, hasApiKey: true });
    expect((await readFile(join(directory, "decision-model.enc"))).length).toBeGreaterThan(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("unavailable secure storage is reported without breaking settings loading", async () => {
  const directory = await mkdtemp(join(tmpdir(), "edgeever-decision-storage-"));
  const context = {
    directory,
    scope: "instance/account",
    storage: { isEncryptionAvailable: () => { throw new Error("keychain unavailable"); } },
    assertCurrent() {},
  };
  try {
    const settings = await localDecisionModel(context, "get");
    expect(settings).toMatchObject({ encryptionConfigured: false, configured: false });
    await expect(localDecisionModel(context, "save", {
      provider: "typesafe", baseUrl: "https://api.typesafe.ai/v1", modelId: "jev-latest", apiKey: "secret", isEnabled: true,
    })).rejects.toThrow("credentials_unavailable");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
