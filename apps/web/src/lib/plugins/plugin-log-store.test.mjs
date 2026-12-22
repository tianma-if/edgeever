import { describe, expect, test } from "bun:test";
import {
  MAX_PLUGIN_LOG_ENTRIES,
  MemoryPluginLogStore,
  PluginLogManager,
  formatPluginLogsAsText,
  normalizePluginLogDetail,
  redactPluginLogText,
} from "./plugin-log-store.ts";

describe("plugin log store", () => {
  test("redacts common tokens, keys, and private key blocks", () => {
    const raw = [
      "Authorization: Bearer abcdef1234567890SECRETTOKEN",
      "OPENAI_API_KEY=sk-proj-1234567890abcdef123456",
      "token=ghp_1234567890abcdefghijklmno",
      "-----BEGIN PRIVATE KEY-----\nMIIEvAIBADANBg\n-----END PRIVATE KEY-----",
    ].join("\n");
    const redacted = redactPluginLogText(raw);
    expect(redacted).not.toContain("abcdef1234567890SECRETTOKEN");
    expect(redacted).not.toContain("sk-proj-1234567890abcdef123456");
    expect(redacted).not.toContain("ghp_1234567890abcdefghijklmno");
    expect(redacted).not.toContain("MIIEvAIBADANBg");
    expect(redacted).toContain("Bearer [REDACTED]");
    expect(redacted).toContain("[REDACTED_PRIVATE_KEY]");
  });

  test("extracts structured error details including code, stack, cause, and extra fields", () => {
    const rootCause = new Error("Upstream timed out with Bearer secret_token_1234567890");
    const apiError = Object.assign(new Error("AI request failed", { cause: rootCause }), {
      code: "AI_RATE_LIMITED",
      status: 429,
      retryAfter: 30,
    });

    const normalized = normalizePluginLogDetail({
      sessionId: "sess-1",
      error: apiError,
    });

    expect(normalized.error).toBeDefined();
    expect(normalized.error?.name).toBe("Error");
    expect(normalized.error?.code).toBe("AI_RATE_LIMITED");
    expect(normalized.error?.message).toBe("AI request failed");
    expect(normalized.error?.stack).toContain("AI request failed");
    expect(typeof normalized.error?.cause).toBe("object");
    expect(normalized.error?.cause?.message).toContain("Bearer [REDACTED]");
    expect(normalized.data).toContain('"sessionId": "sess-1"');
    expect(normalized.data).toContain('"status": 429');
    expect(normalized.data).toContain('"retryAfter": 30');
  });

  test("handles circular objects cleanly without throwing", () => {
    const circular = { ok: true };
    circular.self = circular;
    const normalized = normalizePluginLogDetail(circular);
    expect(normalized.data).toContain('"[Circular]"');
  });

  test("caps entries per plugin, persists to storage, hydrates, clears, and formats text export", async () => {
    const storage = new MemoryPluginLogStore();
    const manager = new PluginLogManager("scope-a", storage);

    for (let index = 0; index < MAX_PLUGIN_LOG_ENTRIES + 25; index += 1) {
      manager.record("org.test.plugin", {
        level: index % 2 === 0 ? "info" : "debug",
        source: "plugin",
        message: `entry-${index}`,
      });
    }

    const entries = manager.getEntries("org.test.plugin");
    expect(entries.length).toBe(MAX_PLUGIN_LOG_ENTRIES);
    expect(entries[0].message).toBe("entry-25");
    expect(entries.at(-1)?.message).toBe(`entry-${MAX_PLUGIN_LOG_ENTRIES + 24}`);

    const boom = Object.assign(new Error("Write conflict"), { code: "NOTE_CONFLICT" });
    manager.record("org.test.plugin", {
      level: "error",
      source: "host",
      message: "Command failed: Sync — Write conflict",
      detail: boom,
    });
    await manager.flush();

    const restored = new PluginLogManager("scope-a", storage);
    await restored.hydrate();
    const restoredEntries = restored.getEntries("org.test.plugin");
    expect(restoredEntries.length).toBe(MAX_PLUGIN_LOG_ENTRIES);
    const last = restoredEntries.at(-1);
    expect(last).toBeDefined();
    expect(last.level).toBe("error");
    expect(last.error?.code).toBe("NOTE_CONFLICT");
    expect(last.error?.stack).toContain("Write conflict");

    const exported = formatPluginLogsAsText([last], "Test Plugin (org.test.plugin)");
    expect(exported).toContain("# EdgeEver Plugin Logs — Test Plugin (org.test.plugin)");
    expect(exported).toContain("[ERROR] [host] Command failed: Sync — Write conflict");
    expect(exported).toContain("Error [NOTE_CONFLICT]: Write conflict");

    await restored.clear("org.test.plugin");
    expect(restored.getEntries("org.test.plugin")).toEqual([]);
    const afterClear = new PluginLogManager("scope-a", storage);
    await afterClear.hydrate();
    expect(afterClear.getEntries("org.test.plugin")).toEqual([]);

    manager.dispose();
    restored.dispose();
    afterClear.dispose();
  });
});
