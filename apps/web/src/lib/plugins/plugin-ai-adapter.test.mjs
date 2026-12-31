import { describe, expect, test } from "bun:test";
import {
  buildPluginLocalAgentContext,
  createPluginAiAdapter,
  formatPluginLocalAgentError,
  pluginLocalAgentErrorKey,
} from "./plugin-ai-adapter.ts";

describe("plugin AI adapter", () => {
  test("delegates to the built-in model adapter when agent source is builtin", async () => {
    const builtinCalls = [];
    let acpCalled = false;
    const adapter = createPluginAiAdapter(
      {
        status: async () => ({ configured: true, modelName: "GPT-5" }),
        generate: async (input) => {
          builtinCalls.push(input);
          return { text: "builtin-digest" };
        },
      },
      {
        readSource: () => "builtin",
        prompt: async () => {
          acpCalled = true;
          return { requestId: "req-1" };
        },
      },
    );

    expect(await adapter.status()).toEqual({ configured: true, modelName: "GPT-5" });
    expect(await adapter.generate({ system: "Editor", prompt: "Hello", maxOutputTokens: 500 })).toEqual({
      text: "builtin-digest",
    });
    expect(builtinCalls).toHaveLength(1);
    expect(acpCalled).toBe(false);
  });

  test("reports local agent availability in status() without requiring a built-in model", async () => {
    let builtinStatusCalls = 0;
    let listed = [{ id: "codex", label: "Codex", state: "not_probed" }];
    let selected = { id: "codex" };
    const adapter = createPluginAiAdapter(
      {
        status: async () => {
          builtinStatusCalls += 1;
          return { configured: false };
        },
        generate: async () => ({ text: "" }),
      },
      {
        readSource: () => "local",
        readAdapter: () => selected,
        listAdapters: async () => listed,
      },
    );

    expect(await adapter.status()).toEqual({ configured: true, modelName: "Codex" });
    listed = [{ id: "codex", label: "Codex", state: "available" }];
    expect(await adapter.status()).toEqual({ configured: true, modelName: "Codex" });
    listed = [{ id: "codex", label: "Codex", state: "needs_login" }];
    expect(await adapter.status()).toEqual({ configured: true, modelName: "Codex" });
    listed = [{ id: "codex", label: "Codex", state: "not_installed" }];
    expect(await adapter.status()).toEqual({ configured: false });
    selected = null;
    expect(await adapter.status()).toEqual({ configured: false });
    expect(builtinStatusCalls).toBe(0);
  });

  test("routes generate() to an isolated, permission-denied one-shot local ACP prompt", async () => {
    const prompts = [];
    const listeners = new Set();
    let builtinGenerateCalls = 0;
    const adapter = createPluginAiAdapter(
      {
        status: async () => ({ configured: true }),
        generate: async () => {
          builtinGenerateCalls += 1;
          return { text: "builtin" };
        },
      },
      {
        readSource: () => "local",
        readAdapter: () => ({ id: "antigravity", path: "/custom/agy" }),
        subscribe: (callback) => {
          listeners.add(callback);
          return () => listeners.delete(callback);
        },
        prompt: async (input) => {
          prompts.push(input);
          const requestId = "req-local-1";
          // Emit one delta before returning to verify pending-event buffering.
          for (const listener of listeners) listener({ requestId, type: "text-delta", text: "## 01 | " });
          queueMicrotask(() => {
            for (const listener of listeners) {
              listener({ requestId: "other-req", type: "text-delta", text: "ignored" });
              listener({ requestId, type: "text-delta", text: "AI RSS Digest" });
              listener({ requestId, type: "done" });
            }
          });
          return { requestId };
        },
        cancel: async () => ({ ok: true }),
      },
    );

    const result = await adapter.generate({
      system: "Summarize RSS feeds into Markdown.",
      prompt: "{\"articles\":[]}",
      maxOutputTokens: 3000,
    });

    expect(result).toEqual({ text: "## 01 | AI RSS Digest" });
    expect(builtinGenerateCalls).toBe(0);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatchObject({
      adapterId: "antigravity",
      path: "/custom/agy",
      prompt: "{\"articles\":[]}",
      noteAccess: false,
      allowPermissions: false,
      ephemeral: true,
    });
    expect(prompts[0].sessionKey).toBeUndefined();
    expect(prompts[0].contextText).toContain("Do not call tools");
    expect(prompts[0].contextText).toContain("Summarize RSS feeds into Markdown.");
    expect(prompts[0].contextText).toContain("3000 output tokens");
  });

  test("throws clear errors without falling back to the built-in model on local agent failures", async () => {
    let builtinGenerateCalls = 0;
    const listeners = new Set();
    let mode = "error";
    const adapter = createPluginAiAdapter(
      {
        status: async () => ({ configured: true }),
        generate: async () => {
          builtinGenerateCalls += 1;
          return { text: "should-not-run" };
        },
      },
      {
        readSource: () => "local",
        readAdapter: () => ({ id: "claudeCode" }),
        subscribe: (callback) => {
          listeners.add(callback);
          return () => listeners.delete(callback);
        },
        prompt: async () => {
          const requestId = `req-${mode}`;
          queueMicrotask(() => {
            for (const listener of listeners) {
              if (mode === "error") listener({ requestId, type: "error", message: "needs_login" });
              if (mode === "empty") listener({ requestId, type: "done" });
            }
          });
          return { requestId };
        },
        cancel: async () => ({ ok: true }),
        formatError: (code, adapterId) => formatPluginLocalAgentError(code, adapterId, (key) => `i18n:${key}`),
      },
    );

    await expect(adapter.generate({ prompt: "hi" })).rejects.toThrow("i18n:aiAssistant.sidebar.localLoginRequired");
    mode = "empty";
    await expect(adapter.generate({ prompt: "hi" })).rejects.toThrow("returned an empty response");
    expect(builtinGenerateCalls).toBe(0);
  });

  test("serializes concurrent local agent requests and supports cancelling queued or running requests", async () => {
    const started = [];
    const cancelled = [];
    const listeners = new Set();
    const pendingCompleters = new Map();
    let seq = 0;
    const adapter = createPluginAiAdapter(
      {
        status: async () => ({ configured: false }),
        generate: async () => ({ text: "" }),
      },
      {
        readSource: () => "local",
        readAdapter: () => ({ id: "codex" }),
        subscribe: (callback) => {
          listeners.add(callback);
          return () => listeners.delete(callback);
        },
        prompt: async (input) => {
          const requestId = `req-${++seq}`;
          started.push({ requestId, prompt: input.prompt });
          pendingCompleters.set(requestId, (text) => {
            for (const listener of listeners) {
              listener({ requestId, type: "text-delta", text });
              listener({ requestId, type: "done" });
            }
          });
          return { requestId };
        },
        cancel: async (requestId) => {
          cancelled.push(requestId);
          return { ok: true };
        },
      },
    );

    const queuedAbort = new AbortController();
    const first = adapter.generate({ prompt: "first" });
    const second = adapter.generate({ prompt: "second-cancelled", signal: queuedAbort.signal });
    const third = adapter.generate({ prompt: "third" });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started).toEqual([{ requestId: "req-1", prompt: "first" }]);

    queuedAbort.abort();
    await expect(second).rejects.toMatchObject({ name: "AbortError" });
    expect(started).toEqual([{ requestId: "req-1", prompt: "first" }]);

    pendingCompleters.get("req-1")("one");
    expect(await first).toEqual({ text: "one" });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started).toEqual([
      { requestId: "req-1", prompt: "first" },
      { requestId: "req-2", prompt: "third" },
    ]);
    pendingCompleters.get("req-2")("three");
    expect(await third).toEqual({ text: "three" });

    const runningAbort = new AbortController();
    const fourth = adapter.generate({ prompt: "fourth", signal: runningAbort.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    runningAbort.abort();
    await expect(fourth).rejects.toMatchObject({ name: "AbortError" });
    expect(cancelled).toEqual(["req-3"]);
  });

  test("cancels and throws a timeout error if the local agent hangs", async () => {
    const cancelled = [];
    const adapter = createPluginAiAdapter(
      {
        status: async () => ({ configured: false }),
        generate: async () => ({ text: "" }),
      },
      {
        readSource: () => "local",
        readAdapter: () => ({ id: "codex" }),
        subscribe: () => () => undefined,
        prompt: async () => ({ requestId: "req-hang" }),
        cancel: async (requestId) => {
          cancelled.push(requestId);
          return { ok: true };
        },
        timeoutMs: 25,
      },
    );

    await expect(adapter.generate({ prompt: "hang" })).rejects.toThrow(/timed out/);
    expect(cancelled).toEqual(["req-hang"]);
  });

  test("retries once when a local agent hits connection_timeout before producing output", async () => {
    const listeners = new Set();
    let attempts = 0;
    const adapter = createPluginAiAdapter(
      {
        status: async () => ({ configured: false }),
        generate: async () => ({ text: "" }),
      },
      {
        readSource: () => "local",
        readAdapter: () => ({ id: "antigravity" }),
        subscribe: (callback) => {
          listeners.add(callback);
          return () => listeners.delete(callback);
        },
        prompt: async () => {
          attempts += 1;
          const requestId = `req-retry-${attempts}`;
          queueMicrotask(() => {
            for (const listener of listeners) {
              if (attempts === 1) {
                listener({ requestId, type: "error", message: "connection_timeout" });
              } else {
                listener({ requestId, type: "text-delta", text: "recovered memory summary" });
                listener({ requestId, type: "done" });
              }
            }
          });
          return { requestId };
        },
        cancel: async () => ({ ok: true }),
      },
    );

    expect(await adapter.generate({ prompt: "consolidate" })).toEqual({ text: "recovered memory summary" });
    expect(attempts).toBe(2);
  });

  test("stops after one connection_timeout retry and does not retry after partial output", async () => {
    const listeners = new Set();
    let mode = "always-timeout";
    let attempts = 0;
    const adapter = createPluginAiAdapter(
      {
        status: async () => ({ configured: false }),
        generate: async () => ({ text: "" }),
      },
      {
        readSource: () => "local",
        readAdapter: () => ({ id: "antigravity" }),
        subscribe: (callback) => {
          listeners.add(callback);
          return () => listeners.delete(callback);
        },
        prompt: async () => {
          attempts += 1;
          const requestId = `req-fail-${attempts}`;
          queueMicrotask(() => {
            for (const listener of listeners) {
              if (mode === "partial-then-timeout") {
                listener({ requestId, type: "text-delta", text: "partial" });
              }
              listener({ requestId, type: "error", message: "connection_timeout" });
            }
          });
          return { requestId };
        },
        cancel: async () => ({ ok: true }),
        formatError: (code, adapterId) => formatPluginLocalAgentError(code, adapterId, (key) => `i18n:${key}`),
      },
    );

    await expect(adapter.generate({ prompt: "first" })).rejects.toThrow("i18n:aiAssistant.sidebar.localConnectionTimeout");
    expect(attempts).toBe(2);

    attempts = 0;
    mode = "partial-then-timeout";
    await expect(adapter.generate({ prompt: "second" })).rejects.toThrow("i18n:aiAssistant.sidebar.localConnectionTimeout");
    expect(attempts).toBe(1);
  });

  test("maps known local agent error codes to i18n keys and builds concise context", () => {
    expect(pluginLocalAgentErrorKey("needs_login", "codex")).toBe("aiAssistant.sidebar.localLoginRequired");
    expect(pluginLocalAgentErrorKey("needs_login", "workbuddyCn")).toBe("aiAssistant.sidebar.workbuddyLoginRequired");
    expect(pluginLocalAgentErrorKey("node_missing", "codebuddy")).toBe("aiAssistant.agentSource.codebuddyNodeMissingHint");
    expect(pluginLocalAgentErrorKey("not_installed", "codex")).toBe("aiAssistant.sidebar.localMissing");
    expect(pluginLocalAgentErrorKey("agent_refused", "codex")).toBe("aiAssistant.sidebar.agentRefused");
    expect(pluginLocalAgentErrorKey("connection_timeout", "antigravity")).toBe("aiAssistant.sidebar.localConnectionTimeout");
    expect(pluginLocalAgentErrorKey("connection_failed", "antigravity")).toBe("aiAssistant.sidebar.localConnectionFailed");
    expect(formatPluginLocalAgentError("connection_timeout", "antigravity")).toContain("antigravity");
    expect(formatPluginLocalAgentError("connection_failed", "antigravity")).toContain("antigravity");
    expect(buildPluginLocalAgentContext({ system: "Be concise." })).toContain("System instructions:\nBe concise.");
  });
});
