import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import {
  createAgentSessionScanner,
  normalizeAgentSessionScanInput,
  parseAntigravityJsonl,
  parseClaudeCodeJsonl,
  parseCodexJsonl,
  redactSecrets,
} from "./agent-sessions.mjs";

const withTempHome = async (run) => {
  const homeDir = await mkdtemp(path.join(os.tmpdir(), "edgeever-agent-sessions-"));
  try {
    return await run(homeDir);
  } finally {
    await rm(homeDir, { recursive: true, force: true });
  }
};

describe("agent-sessions redaction and input normalization", () => {
  test("redacts common API keys, tokens, JWTs, and private keys", () => {
    const sample = [
      "OPENAI_API_KEY=sk-proj-1234567890abcdefghijklmnop",
      "Authorization: Bearer super_secret_bearer_token_123456",
      "ghp_abcdefghijklmnopqrstuvwxyz123456",
      "-----BEGIN PRIVATE KEY-----\nabc123\n-----END PRIVATE KEY-----",
    ].join("\n");
    const redacted = redactSecrets(sample);
    expect(redacted).not.toContain("1234567890abcdefghijklmnop");
    expect(redacted).not.toContain("super_secret_bearer_token_123456");
    expect(redacted).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz123456");
    expect(redacted).not.toContain("abc123");
    expect(redacted).toContain("[REDACTED]");
    expect(redacted).toContain("[REDACTED_PRIVATE_KEY]");
  });

  test("normalizes bounds and rejects invalid since timestamps", () => {
    expect(normalizeAgentSessionScanInput({ maxSessions: 999, maxCharsPerMessage: 50 })).toMatchObject({
      sources: ["claude-code", "codex", "antigravity"],
      maxSessions: 200,
      maxCharsPerMessage: 100,
    });
    expect(() => normalizeAgentSessionScanInput({ since: "not-a-date" })).toThrow("Invalid `since` timestamp");
  });
});

describe("format parsers", () => {
  test("parses Claude Code JSONL while filtering meta, sidechain, and tool blocks", () => {
    const raw = [
      JSON.stringify({
        type: "user",
        sessionId: "claude-sess-1",
        cwd: "/Users/dev/project",
        timestamp: "2026-12-20T10:00:00.000Z",
        message: {
          role: "user",
          content: "<system-reminder>internal</system-reminder>Prefer SQLite WAL mode for local cache.",
        },
      }),
      JSON.stringify({
        type: "user",
        isMeta: true,
        timestamp: "2026-12-20T10:00:05.000Z",
        message: { role: "user", content: "meta command" },
      }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2026-12-20T10:01:00.000Z",
        message: {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "secret chain of thought" },
            { type: "tool_use", name: "Bash", input: { cmd: "ls" } },
            { type: "text", text: "Enabled SQLite WAL mode and added busy_timeout." },
          ],
        },
      }),
      JSON.stringify({
        type: "assistant",
        isSidechain: true,
        timestamp: "2026-12-20T10:01:30.000Z",
        message: { role: "assistant", content: [{ type: "text", text: "sidechain noise" }] },
      }),
    ].join("\n");

    const parsed = parseClaudeCodeJsonl(raw, { path: "/tmp/claude-sess-1.jsonl", mtimeMs: Date.parse("2026-12-20T10:02:00.000Z") });
    expect(parsed.sessionId).toBe("claude-sess-1");
    expect(parsed.workspacePath).toBe("/Users/dev/project");
    expect(parsed.messages).toEqual([
      { role: "user", text: "Prefer SQLite WAL mode for local cache.", timestamp: "2026-12-20T10:00:00.000Z" },
      { role: "assistant", text: "Enabled SQLite WAL mode and added busy_timeout.", timestamp: "2026-12-20T10:01:00.000Z" },
    ]);
  });

  test("parses modern Codex JSONL, skipping developer prompts and keeping final_answer", () => {
    const raw = [
      JSON.stringify({
        timestamp: "2026-12-21T08:00:00.000Z",
        type: "session_meta",
        payload: { session_id: "codex-1", cwd: "/Users/dev/edgeever", timestamp: "2026-12-21T08:00:00.000Z" },
      }),
      JSON.stringify({
        timestamp: "2026-12-21T08:00:01.000Z",
        type: "response_item",
        payload: { type: "message", role: "developer", content: [{ type: "input_text", text: "system policy" }] },
      }),
      JSON.stringify({
        timestamp: "2026-12-21T08:00:02.000Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "<environment_context>mac</environment_context>\nUse neutral charcoal palette." }],
        },
      }),
      JSON.stringify({
        timestamp: "2026-12-21T08:00:10.000Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "assistant",
          phase: "commentary",
          content: [{ type: "output_text", text: "Checking CSS variables..." }],
        },
      }),
      JSON.stringify({
        timestamp: "2026-12-21T08:00:20.000Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "assistant",
          phase: "final_answer",
          content: [{ type: "output_text", text: "Updated palette tokens and verified ui-palette.test.mjs." }],
        },
      }),
    ].join("\n");

    const parsed = parseCodexJsonl(raw, { path: "/tmp/rollout.jsonl", mtimeMs: Date.parse("2026-12-21T08:00:30.000Z") });
    expect(parsed.sessionId).toBe("codex-1");
    expect(parsed.workspacePath).toBe("/Users/dev/edgeever");
    expect(parsed.messages).toEqual([
      { role: "user", text: "Use neutral charcoal palette.", timestamp: "2026-12-21T08:00:02.000Z" },
      { role: "assistant", text: "Updated palette tokens and verified ui-palette.test.mjs.", timestamp: "2026-12-21T08:00:20.000Z" },
    ]);
  });

  test("parses Antigravity transcript.jsonl while stripping metadata and tool steps", () => {
    const raw = [
      JSON.stringify({
        type: "USER_INPUT",
        created_at: "2026-12-21T09:00:00.000Z",
        content: "<USER_REQUEST>\nBuild a daily memory plugin.\n</USER_REQUEST>\n<ADDITIONAL_METADATA>time</ADDITIONAL_METADATA>",
      }),
      JSON.stringify({
        type: "GENERIC",
        created_at: "2026-12-21T09:00:05.000Z",
        content: "tool output noise",
      }),
      JSON.stringify({
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-21T09:00:10.000Z",
        thinking: "internal reasoning",
        tool_calls: [{ name: "read_file" }],
      }),
      JSON.stringify({
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-21T09:00:20.000Z",
        content: "Designed read-only agent session scanner for desktop.",
      }),
    ].join("\n");

    const parsed = parseAntigravityJsonl(raw, {
      path: "/tmp/brain/conv-42/.system_generated/logs/transcript.jsonl",
      conversationId: "conv-42",
      mtimeMs: Date.parse("2026-12-21T09:00:30.000Z"),
    });
    expect(parsed.sessionId).toBe("conv-42");
    expect(parsed.messages).toEqual([
      { role: "user", text: "Build a daily memory plugin.", timestamp: "2026-12-21T09:00:00.000Z" },
      { role: "assistant", text: "Designed read-only agent session scanner for desktop.", timestamp: "2026-12-21T09:00:20.000Z" },
    ]);
  });
});

describe("createAgentSessionScanner", () => {
  test("discovers sources, filters incrementally with since, reads zstd Codex logs, and blocks escaping symlinks", async () => {
    await withTempHome(async (homeDir) => {
      // 1. Claude Code session (plus subagent file & escaping symlink that must be ignored)
      const claudeDir = path.join(homeDir, ".claude", "projects", "-Users-dev-app");
      await mkdir(claudeDir, { recursive: true });
      const claudeFile = path.join(claudeDir, "sess-claude.jsonl");
      await writeFile(claudeFile, [
        JSON.stringify({
          type: "user",
          sessionId: "sess-claude",
          cwd: "/Users/dev/app",
          timestamp: "2026-12-21T10:00:00.000Z",
          message: { role: "user", content: "My token is sk-proj-secretvalue1234567890, remember we deploy on Cloudflare." },
        }),
        JSON.stringify({
          type: "assistant",
          timestamp: "2026-12-21T10:01:00.000Z",
          message: { role: "assistant", content: [{ type: "text", text: "Noted: Cloudflare Workers deployment." }] },
        }),
      ].join("\n"));
      await writeFile(path.join(claudeDir, "agent-sub.jsonl"), JSON.stringify({
        type: "user",
        timestamp: "2026-12-21T10:05:00.000Z",
        message: { role: "user", content: "subagent should be skipped" },
      }));
      const outsideSecret = path.join(homeDir, "outside.jsonl");
      await writeFile(outsideSecret, JSON.stringify({
        type: "user",
        timestamp: "2026-12-21T10:06:00.000Z",
        message: { role: "user", content: "outside secret file" },
      }));
      await symlink(outsideSecret, path.join(claudeDir, "escape.jsonl"));

      // 2. Codex session (old uncompressed + recent zstd compressed)
      const codexOldDir = path.join(homeDir, ".codex", "sessions", "2026", "12", "19");
      const codexNewDir = path.join(homeDir, ".codex", "sessions", "2026", "12", "21");
      await mkdir(codexOldDir, { recursive: true });
      await mkdir(codexNewDir, { recursive: true });
      const oldCodexFile = path.join(codexOldDir, "rollout-old.jsonl");
      await writeFile(oldCodexFile, JSON.stringify({
        timestamp: "2026-12-19T08:00:00.000Z",
        type: "event_msg",
        payload: { type: "user_message", message: "old session before since" },
      }));
      const oldTime = new Date("2026-12-19T08:00:00.000Z");
      await utimes(oldCodexFile, oldTime, oldTime);

      const newCodexContent = [
        JSON.stringify({ timestamp: "2026-12-21T11:00:00.000Z", type: "session_meta", payload: { session_id: "codex-zst", cwd: "/Users/dev/edgeever" } }),
        JSON.stringify({ timestamp: "2026-12-21T11:00:01.000Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Ship plugin API v2." }] } }),
        JSON.stringify({ timestamp: "2026-12-21T11:00:05.000Z", type: "response_item", payload: { type: "message", role: "assistant", phase: "final_answer", content: [{ type: "output_text", text: "Plugin API v2 ready." }] } }),
      ].join("\n");
      const codexZstPath = path.join(codexNewDir, "rollout-new.jsonl.zst");
      if (typeof zlib.zstdCompressSync === "function") {
        await writeFile(codexZstPath, zlib.zstdCompressSync(Buffer.from(newCodexContent, "utf8")));
      } else {
        await writeFile(path.join(codexNewDir, "rollout-new.jsonl"), newCodexContent);
      }

      // 3. Antigravity session
      const agLogDir = path.join(homeDir, ".gemini", "antigravity", "brain", "ag-conv-1", ".system_generated", "logs");
      await mkdir(agLogDir, { recursive: true });
      await writeFile(path.join(agLogDir, "transcript.jsonl"), [
        JSON.stringify({ type: "USER_INPUT", created_at: "2026-12-21T12:00:00.000Z", content: "Prefer concise Chinese responses." }),
        JSON.stringify({ type: "PLANNER_RESPONSE", created_at: "2026-12-21T12:00:10.000Z", content: "Will keep replies concise in Chinese." }),
      ].join("\n"));

      const scanner = createAgentSessionScanner({
        homeDir,
        env: {},
        now: () => new Date("2026-12-21T13:00:00.000Z"),
      });

      const sources = await scanner.listSources();
      expect(sources.map((item) => ({ source: item.source, available: item.available, count: item.sessionCount }))).toEqual([
        { source: "claude-code", available: true, count: 1 },
        { source: "codex", available: true, count: 2 },
        { source: "antigravity", available: true, count: 1 },
      ]);

      const result = await scanner.scan({ since: "2026-12-20T00:00:00.000Z" });
      expect(result.scannedAt).toBe("2026-12-21T13:00:00.000Z");
      expect(result.sessions.map((s) => s.source).sort()).toEqual(["antigravity", "claude-code", "codex"]);

      const claudeSession = result.sessions.find((s) => s.source === "claude-code");
      expect(claudeSession?.messages[0].text).not.toContain("secretvalue1234567890");
      expect(claudeSession?.messages[0].text).toContain("[REDACTED]");
      expect(result.sessions.some((s) => s.messages.some((m) => m.text.includes("outside secret")))).toBe(false);
    });
  });

  test("wires IPC handlers and preload bridge in desktop main process", () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const ipcSource = readFileSync(path.join(dir, "main-ipc-handlers.mjs"), "utf8");
    const preloadSource = readFileSync(path.join(dir, "../preload/index.cjs"), "utf8");

    expect(ipcSource).toContain('ipcMain.handle("desktop:agent-sessions-sources"');
    expect(ipcSource).toContain('ipcMain.handle("desktop:agent-sessions-scan"');
    expect(preloadSource).toContain('listAgentSessionSources: () => ipcRenderer.invoke("desktop:agent-sessions-sources")');
    expect(preloadSource).toContain('scanAgentSessions: (input) => ipcRenderer.invoke("desktop:agent-sessions-scan", input)');
  });
});
