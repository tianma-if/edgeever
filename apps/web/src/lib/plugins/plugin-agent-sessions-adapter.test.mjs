import { describe, expect, test } from "bun:test";
import { createDesktopAgentSessionsAdapter } from "./plugin-agent-sessions-adapter";

describe("createDesktopAgentSessionsAdapter", () => {
  test("returns undefined when desktop bridge is unavailable", () => {
    expect(createDesktopAgentSessionsAdapter(undefined)).toBeUndefined();
    expect(createDesktopAgentSessionsAdapter({ isAvailable: false })).toBeUndefined();
  });

  test("throws HOST_UPGRADE_REQUIRED when desktop host predates agent session IPC", async () => {
    const adapter = createDesktopAgentSessionsAdapter({ isAvailable: true });
    expect(adapter).toBeDefined();
    await expect(adapter.listSources()).rejects.toMatchObject({ code: "HOST_UPGRADE_REQUIRED" });
    await expect(adapter.scan()).rejects.toMatchObject({ code: "HOST_UPGRADE_REQUIRED" });
  });

  test("validates scan options and forwards normalized input to desktop bridge", async () => {
    const calls = [];
    const adapter = createDesktopAgentSessionsAdapter({
      isAvailable: true,
      listAgentSessionSources: async () => [
        { source: "codex", available: true, rootPath: "/Users/dev/.codex/sessions", sessionCount: 3, latestUpdatedAt: "2026-12-21T10:00:00.000Z" },
      ],
      scanAgentSessions: async (input) => {
        calls.push(input);
        return {
          scannedAt: "2026-12-21T11:00:00.000Z",
          sessions: [],
          skippedCount: 0,
          truncated: false,
          warnings: [],
        };
      },
    });

    expect(await adapter.listSources()).toHaveLength(1);
    await adapter.scan({
      sources: ["codex", "codex", "antigravity", "hermes-agent", "workbuddy", "deepseek-harness"],
      since: "2026-12-21T00:00:00Z",
      maxSessions: 12.9,
    });

    expect(calls).toEqual([
      {
        sources: ["codex", "antigravity", "hermes-agent", "workbuddy", "deepseek-harness"],
        since: "2026-12-21T00:00:00.000Z",
        maxSessions: 12,
      },
    ]);

    await expect(adapter.scan({ sources: ["unknown-agent"] })).rejects.toThrow("Unsupported agent session source");
    await expect(adapter.scan({ since: "invalid" })).rejects.toThrow("valid ISO-8601");
  });
});
