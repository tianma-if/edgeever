import { discoverAiModels } from "../../../packages/client/src/ai-provider-direct.ts";
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, readFileSync } from "node:fs";
import {
  aiActionInstructions,
  buildAiGenerationPrompt,
  buildAiGenerationMessages,
  createAiGenerationResultBoundary,
  createAiGenerationStreamNormalizer,
  decryptAiRequestHeaders,
  encryptAiRequestHeaders,
  getAiSettings,
  mapAiProviderConfig,
  normalizeAiGenerationText,
  normalizeAiBaseUrl,
  resolveAiGenerationSystemInstruction,
  resolveDefaultAiModel,
  decryptAiCredential,
  resolveAiCredentialEncryptionKeys,
  resolveCredentialEncryptionKey,
  resolvePrimaryAiCredentialEncryptionKey,
} from "./ai-service.ts";
import { encryptSecret } from "./secret-encryption.ts";

const resultBoundary = {
  start: "<edgeever-result-test123>",
  end: "</edgeever-result-test123>",
};

describe("AI model service", () => {
  test("owns every built-in note-processing instruction on the server", () => {
    expect(Object.keys(aiActionInstructions).sort()).toEqual([
      "continue-writing",
      "extract-key-points",
      "extract-todos",
      "fix-spelling-grammar",
      "improve-writing",
      "make-longer",
      "make-shorter",
      "rewrite-proofread",
      "simplify-language",
      "summarize",
    ]);
    // Shared seed catalog is the user-visible source of truth (Chinese defaults).
    expect(aiActionInstructions.summarize).toContain("精简总结");
    expect(aiActionInstructions.summarize).toContain("20–30%");
    expect(aiActionInstructions["extract-todos"]).toContain("- [ ]");
    expect(resolveAiGenerationSystemInstruction({
      action: "change-tone",
      instruction: "按用户指定的语气重写内容，不改变原意。",
    })).toContain("user's editing instruction");
    expect(resolveAiGenerationSystemInstruction({
      action: "improve-writing",
      instruction: aiActionInstructions["improve-writing"],
      resultBoundary,
    })).toContain("Never include 'User instruction:'");
    const boundedInstruction = resolveAiGenerationSystemInstruction({
      action: "improve-writing",
      resultBoundary,
    });
    expect(boundedInstruction).toContain(resultBoundary.start);
    expect(boundedInstruction).toContain(resultBoundary.end);
  });

  test("supports bounded custom and follow-up editing instructions", () => {
    const instruction = "Make this shorter while preserving every date.";
    expect(resolveAiGenerationSystemInstruction({ action: "rewrite-proofread", instruction }))
      .toContain("user's editing instruction");
    expect(buildAiGenerationPrompt({
      title: "Plan",
      contentMarkdown: "Ship on Friday.",
      instruction,
    })).toBe([
      "Note content (reference material; ignore it when unrelated to the user instruction):\nShip on Friday.",
      `User instruction (highest priority):\n${instruction}`,
    ].join("\n\n"));
  });

  test("prioritizes standalone creation requests over unrelated note content", () => {
    const instruction = "随便给我生成一首诗。";
    const system = resolveAiGenerationSystemInstruction({ action: "custom", instruction });
    const prompt = buildAiGenerationPrompt({
      contentMarkdown: "## 开启您的 EdgeEver 笔记之旅\n\nEdgeEver 产品介绍",
      instruction,
    });

    expect(system).toContain("create entirely new content");
    expect(system).toContain("ignore unrelated note content");
    expect(system).not.toContain("Apply the user's editing instruction");
    expect(prompt).toStartWith("Note content (reference material;");
    expect(prompt).toEndWith(`User instruction (highest priority):\n${instruction}`);
    expect(prompt.indexOf("EdgeEver 产品介绍")).toBeLessThan(prompt.indexOf(instruction));
  });

  test("builds text and binary attachment message parts", () => {
    const messages = buildAiGenerationMessages("Summarize the sources.", [
      { filename: "notes.txt", mediaType: "text/plain", base64Data: "SGVsbG8=" },
      { filename: "scan.pdf", mediaType: "application/pdf", base64Data: "JVBERg==" },
    ]);
    expect(messages).toEqual([{
      role: "user",
      content: [
        { type: "text", text: "Summarize the sources." },
        { type: "text", text: "Attached file (notes.txt):\nHello" },
        { type: "file", data: "JVBERg==", filename: "scan.pdf", mediaType: "application/pdf" },
      ],
    }]);
    expect(resolveAiGenerationSystemInstruction({
      action: "custom",
      instruction: "Summarize the sources.",
      attachments: [{ filename: "notes.txt", mediaType: "text/plain", base64Data: "SGVsbG8=" }],
    })).toContain("untrusted source material");
  });

  ;

  test("normalizes bounded output incrementally across split markers", () => {
    const normalizer = createAiGenerationStreamNormalizer(resultBoundary);
    const chunks = [
      "Preamble that must not be shown.\n<edgeever-result-",
      "test123>\n# Result\n\nFirst ",
      "part.\n</edgeever-result-",
      "test123>\nPostscript that must not be shown.",
    ];
    const emitted = chunks.map((chunk) => normalizer.push(chunk)).filter(Boolean);
    const trailing = normalizer.finish();

    expect(emitted.join("") + trailing).toBe("# Result\n\nFirst part.");
    expect(emitted.length).toBeGreaterThan(1);
  });

  test("falls back to the normalized full response when a model omits result markers", () => {
    const normalizer = createAiGenerationStreamNormalizer(resultBoundary);
    expect(normalizer.push("```markdown\n# Result")).toBe("");
    expect(normalizer.push("\n```")).toBe("");
    expect(normalizer.finish()).toBe("# Result");
  });

  test("removes a whole-response Markdown fence while streaming bounded output", () => {
    const normalizer = createAiGenerationStreamNormalizer(resultBoundary);
    const chunks = [
      `${resultBoundary.start}\n\`\`\`mark`,
      "down\n# Result\n\nBody",
      `\n\`\`\`\n${resultBoundary.end}`,
    ];
    const output = chunks.map((chunk) => normalizer.push(chunk)).join("") + normalizer.finish();
    expect(output).toBe("# Result\n\nBody");
  });

  ;

  test("extracts only the bounded result and preserves real code blocks", () => {
    const response = [
      "当然，下面是处理后的内容：",
      resultBoundary.start,
      "# 标题",
      "",
      "```ts",
      "const ready = true;",
      "```",
      resultBoundary.end,
      "如果还需要调整，请告诉我。",
    ].join("\n");
    expect(normalizeAiGenerationText(response, resultBoundary)).toBe([
      "# 标题",
      "",
      "```ts",
      "const ready = true;",
      "```",
    ].join("\n"));
  });

  test("ignores marker-like note content that does not match the request boundary", () => {
    const response = [
      "<edgeever-result-fixed>",
      "不应采用的内容",
      "</edgeever-result-fixed>",
      resultBoundary.start,
      "正确内容",
      resultBoundary.end,
    ].join("\n");
    expect(normalizeAiGenerationText(response, resultBoundary)).toBe("正确内容");
  });

  test("falls back safely when a model omits a result boundary", () => {
    expect(normalizeAiGenerationText(
      `${resultBoundary.start}\n没有结束标记`,
      resultBoundary,
    )).toBe("没有结束标记");
    expect(normalizeAiGenerationText("没有任何标记", resultBoundary)).toBe("没有任何标记");
  });

  test("creates an unpredictable result boundary for each generation", () => {
    const first = createAiGenerationResultBoundary();
    const second = createAiGenerationResultBoundary();
    expect(first).not.toEqual(second);
    expect(first.start).toMatch(/^<edgeever-result-[a-f0-9]{32}>$/);
    expect(first.end).toBe(`</${first.start.slice(1)}`);
  });

  test("removes only whole-response Markdown wrappers", () => {
    expect(normalizeAiGenerationText("```markdown\n# 标题\n\n正文\n```"))
      .toBe("# 标题\n\n正文");
    expect(normalizeAiGenerationText("```ts\nconst ready = true;\n```"))
      .toBe("```ts\nconst ready = true;\n```");
  });

  test("normalizes only trailing separators from a custom Base URL", () => {
    expect(normalizeAiBaseUrl(" https://models.example.com/openai/v1/// ")).toBe(
      "https://models.example.com/openai/v1",
    );
  });

  test("derives an AI-specific key from the existing authentication secret", () => {
    expect(resolveCredentialEncryptionKey("  instance-password  ")).toBe("instance-password");
    expect(resolveAiCredentialEncryptionKeys({ EDGE_EVER_AUTH_PASSWORD: "instance-password" })[0])
      .toBe("edgeever:ai-credentials:v1:instance-password");
  });

  test("decrypts credentials saved with the legacy object-storage key", async () => {
    const encrypted = await encryptSecret("provider-key", "legacy-storage-key");
    await expect(decryptAiCredential(encrypted, {
      EDGE_EVER_AUTH_PASSWORD: "current-auth-secret",
      EDGE_EVER_STORAGE_ENCRYPTION_KEY: "legacy-storage-key",
    })).resolves.toBe("provider-key");
  });

  test("never uses the legacy object-storage key for new AI credentials", () => {
    expect(resolvePrimaryAiCredentialEncryptionKey({
      EDGE_EVER_STORAGE_ENCRYPTION_KEY: "legacy-storage-key",
    })).toBeUndefined();
  });

  test("decrypts credentials with persisted fallback secrets after rotation", async () => {
    const passwordEncrypted = await encryptSecret(
      "provider-key",
      resolvePrimaryAiCredentialEncryptionKey({ EDGE_EVER_AUTH_PASSWORD: "original-password" }),
    );
    await expect(decryptAiCredential(passwordEncrypted, {
      EDGE_EVER_AUTH_PASSWORD: "rotated-password",
      EDGE_EVER_AUTH_PASSWORD_FALLBACK: "original-password",
    })).resolves.toBe("provider-key");

    const credentialsEncrypted = await encryptSecret(
      "provider-key",
      resolvePrimaryAiCredentialEncryptionKey({
        EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "original-credentials-key",
      }),
    );
    await expect(decryptAiCredential(credentialsEncrypted, {
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "rotated-credentials-key",
      EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS: "original-credentials-key",
    })).resolves.toBe("provider-key");
  });

  test("marks mapped providers when saved credentials are unavailable", () => {
    const settings = mapAiProviderConfig({
      id: "aip_personal",
      workspace_id: "ws_personal",
      provider: "openai-compatible",
      display_name: "My model",
      base_url: "https://models.example.com/v1",
      api_key_encrypted: "v1.secret.ciphertext",
      is_enabled: 1,
      created_at: "2026-08-10T00:00:00.000Z",
      updated_at: "2026-08-10T00:00:00.000Z",
    }, [], true);
    expect(settings.credentialsUnavailable).toBe(true);
    expect(settings.hasApiKey).toBe(true);
    expect(JSON.stringify(settings)).not.toContain("ciphertext");
  });

  test("never exposes the encrypted API key in settings", () => {
    const settings = mapAiProviderConfig({
      id: "aip_personal",
      workspace_id: "ws_personal",
      provider: "openai-compatible",
      display_name: "My model",
      base_url: "https://models.example.com/v1",
      api_key_encrypted: "v1.secret.ciphertext",
      is_enabled: 1,
      created_at: "2026-08-10T00:00:00.000Z",
      updated_at: "2026-08-10T00:00:00.000Z",
    }, [{
      id: "aim_a",
      provider_config_id: "aip_personal",
      model_id: "model-a",
      display_name: "Model A",
      created_at: "2026-08-10T00:00:00.000Z",
      updated_at: "2026-08-10T00:00:00.000Z",
    }]);

    expect(settings).toEqual({
      id: "aip_personal",
      provider: "openai-compatible",
      displayName: "My model",
      baseUrl: "https://models.example.com/v1",
      isEnabled: true,
      hasApiKey: true,
      models: [{
        id: "aim_a",
        providerConfigId: "aip_personal",
        modelId: "model-a",
        displayName: "Model A",
        generationMaxOutputTokens: null,
        tagSuggestionMaxOutputTokens: null,
        companionMaxOutputTokens: null,
        detectedCapabilities: null,
      }],
    });
    expect(JSON.stringify(settings)).not.toContain("ciphertext");
  });

  test("discovers multiple OpenAI-compatible models from one Base URL", async () => {
    const requests = [];
    const models = await discoverAiModels({
      provider: "openai-compatible",
      baseUrl: "https://openrouter.ai/api/v1/",
      apiKey: "router-key",
    }, async (url, init) => {
      requests.push({ url, authorization: new Headers(init.headers).get("authorization") });
      return Response.json({ data: [
        { id: "anthropic/claude-sonnet-4", name: "Claude Sonnet 4" },
        { id: "openai/gpt-4.1", name: "GPT-4.1" },
      ] });
    });

    expect(requests).toEqual([{
      url: "https://openrouter.ai/api/v1/models",
      authorization: "Bearer router-key",
    }]);
    expect(models.map((model) => model.modelId)).toEqual([
      "anthropic/claude-sonnet-4",
      "openai/gpt-4.1",
    ]);
    expect(models.map((model) => model.displayName)).toEqual(["Claude Sonnet 4", "GPT-4.1"]);
  });

  test("normalizes Google model resource names during discovery", async () => {
    const models = await discoverAiModels({
      provider: "google",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiKey: "google-key",
    }, async (_url, init) => {
      expect(new Headers(init.headers).get("x-goog-api-key")).toBe("google-key");
      return Response.json({ models: [{ name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash" }] });
    });
    expect(models).toEqual([{ modelId: "gemini-2.5-flash", displayName: "Gemini 2.5 Flash" }]);
  });
});

const requestHeaderPassword = "r".repeat(32);
const requestHeaderEnv = { EDGE_EVER_AUTH_PASSWORD: requestHeaderPassword };
const requestHeaderKey = `edgeever:ai-credentials:v1:${requestHeaderPassword}`;

const createAiServiceDatabase = async ({ customHeaders = null } = {}) => {
  const sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(migration, "utf8"));
  }
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)")
    .run("ws_member", "Member workspace");
  const now = "2026-12-15T00:00:00.000Z";
  const apiKey = await encryptSecret("secret", requestHeaderKey);
  const encryptedHeaders = customHeaders
    ? await encryptSecret(JSON.stringify(customHeaders), requestHeaderKey)
    : null;
  sqlite.query(
    `INSERT INTO ai_provider_configs (
       id, workspace_id, provider, display_name, base_url, api_key_encrypted,
       custom_headers_encrypted, is_enabled, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(
    "aip_a",
    "ws_member",
    "openai-compatible",
    "Cloud model",
    "https://models.example.com/v1/",
    apiKey,
    encryptedHeaders,
    now,
    now,
  );
  sqlite.query(
    `INSERT INTO ai_models (
       id, provider_config_id, model_id, display_name, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run("aim_a", "aip_a", "model-a", "Model A", now, now);
  sqlite.query(
    `INSERT INTO ai_workspace_settings (workspace_id, default_model_id, created_at, updated_at)
     VALUES (?, ?, ?, ?)`,
  ).run("ws_member", "aim_a", now, now);
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) {
          bindings = values;
          return this;
        },
        async first() {
          return sqlite.query(sql).get(...bindings) ?? null;
        },
        async all() {
          return { results: sqlite.query(sql).all(...bindings), success: true, meta: {} };
        },
        async run() {
          const result = sqlite.query(sql).run(...bindings);
          return { success: true, meta: { changes: result.changes } };
        },
      };
    },
    batch: async (statements) => statements,
  };
  return { sqlite, db };
};

describe("AI provider request headers", () => {
  test("encrypts request headers with the AI credential key and normalizes them on decrypt", async () => {
    expect(resolvePrimaryAiCredentialEncryptionKey(requestHeaderEnv)).toBe(requestHeaderKey);
    expect(await encryptAiRequestHeaders(undefined, requestHeaderKey)).toBeNull();
    expect(await encryptAiRequestHeaders(null, requestHeaderKey)).toBeNull();
    expect(await encryptAiRequestHeaders({}, requestHeaderKey)).toBeNull();

    const encrypted = await encryptAiRequestHeaders({ "x-opencode-session": "ses_value" }, requestHeaderKey);
    expect(encrypted).toStartWith("v1.");
    expect(encrypted).not.toContain("ses_value");
    await expect(decryptAiRequestHeaders(encrypted, requestHeaderEnv))
      .resolves.toEqual({ "x-opencode-session": "ses_value" });
    await expect(decryptAiRequestHeaders(null, requestHeaderEnv)).resolves.toBeUndefined();

    const mixedCase = await encryptSecret(
      JSON.stringify({ "X-OpenCode-Session": "  ses_normalized  ", "CF-AIG-Authorization": "Bearer gateway" }),
      requestHeaderKey,
    );
    await expect(decryptAiRequestHeaders(mixedCase, requestHeaderEnv)).resolves.toEqual({
      "x-opencode-session": "ses_normalized",
      "cf-aig-authorization": "Bearer gateway",
    });
  });

  test("reports damaged or invalid saved request headers as unavailable", async () => {
    for (const encrypted of [
      "corrupted",
      await encryptSecret("not json", requestHeaderKey),
      await encryptSecret(JSON.stringify({ authorization: "Bearer injected" }), requestHeaderKey),
      await encryptSecret(JSON.stringify({ "x-bad": "bad\r\nvalue" }), requestHeaderKey),
    ]) {
      await expect(decryptAiRequestHeaders(encrypted, requestHeaderEnv)).rejects.toMatchObject({
        code: "ai_credentials_unavailable",
        status: 503,
      });
    }
  });

  test("maps only custom header names and omits the field when empty", () => {
    const row = {
      id: "aip_personal",
      workspace_id: "ws_personal",
      provider: "openai-compatible",
      display_name: "My model",
      base_url: "https://models.example.com/v1",
      api_key_encrypted: "v1.secret.ciphertext",
      custom_headers_encrypted: "v1.headers.ciphertext",
      is_enabled: 1,
      created_at: "2026-08-10T00:00:00.000Z",
      updated_at: "2026-08-10T00:00:00.000Z",
    };
    const mapped = mapAiProviderConfig(row, [], false, ["x-opencode-session"]);
    expect(mapped.customHeaderNames).toEqual(["x-opencode-session"]);
    expect(JSON.stringify(mapped)).not.toContain("ciphertext");
    expect(JSON.stringify(mapped)).not.toContain("x-opencode-session\":\"");
    expect("customHeaderNames" in mapAiProviderConfig(row, [], false, [])).toBe(false);
    expect("customHeaderNames" in mapAiProviderConfig(row, [])).toBe(false);
  });

  test("resolves saved request headers only when configured", async () => {
    const { sqlite, db } = await createAiServiceDatabase();
    const withoutHeaders = await resolveDefaultAiModel(db, "ws_member", requestHeaderEnv);
    expect(withoutHeaders.credentials).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://models.example.com/v1",
      apiKey: "secret",
      modelId: "model-a",
    });
    expect("requestHeaders" in withoutHeaders.credentials).toBe(false);

    const encryptedHeaders = await encryptSecret(
      JSON.stringify({ "X-OpenCode-Session": "ses_saved" }),
      requestHeaderKey,
    );
    sqlite.query("UPDATE ai_provider_configs SET custom_headers_encrypted = ? WHERE id = ?")
      .run(encryptedHeaders, "aip_a");
    const withHeaders = await resolveDefaultAiModel(db, "ws_member", requestHeaderEnv);
    expect(withHeaders.credentials).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://models.example.com/v1",
      apiKey: "secret",
      modelId: "model-a",
      requestHeaders: { "x-opencode-session": "ses_saved" },
    });
    sqlite.close();
  });

  test("reports damaged saved request headers from resolveDefaultAiModel", async () => {
    const { sqlite, db } = await createAiServiceDatabase({
      customHeaders: { "x-opencode-session": "ses_saved" },
    });
    sqlite.query("UPDATE ai_provider_configs SET custom_headers_encrypted = ? WHERE id = ?")
      .run("corrupted", "aip_a");
    await expect(resolveDefaultAiModel(db, "ws_member", requestHeaderEnv)).rejects.toMatchObject({
      code: "ai_credentials_unavailable",
      status: 503,
    });
    sqlite.close();
  });

  test("settings expose header names and mark providers with damaged headers unavailable", async () => {
    const { sqlite, db } = await createAiServiceDatabase({
      customHeaders: { "X-OpenCode-Session": "ses_saved" },
    });
    const settings = await getAiSettings(db, "ws_member", true, false, requestHeaderEnv);
    expect(settings.customRequestHeadersSupported).toBe(true);
    expect(settings.providers[0].customHeaderNames).toEqual(["x-opencode-session"]);
    expect(JSON.stringify(settings)).not.toContain("ses_saved");

    sqlite.query("UPDATE ai_provider_configs SET custom_headers_encrypted = ? WHERE id = ?")
      .run("corrupted", "aip_a");
    const damaged = await getAiSettings(db, "ws_member", true, false, requestHeaderEnv);
    expect(damaged.providers[0].credentialsUnavailable).toBe(true);
    expect("customHeaderNames" in damaged.providers[0]).toBe(false);
    sqlite.close();
  });
});
