import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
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
  parseDeepSeekHarnessJsonl,
  parseWorkBuddyJsonl,
  redactSecrets,
} from "./agent-sessions.mjs";
import { decompressZstdConcat } from "./agent-sessions-readers.mjs";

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
      sources: ["claude-code", "codex", "antigravity", "hermes-agent", "workbuddy", "deepseek-harness"],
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

  test("parses WorkBuddy JSONL, strips user-context reminders, unwraps user_query, and skips ACP probes", () => {
    const raw = [
      JSON.stringify({ type: "session-meta", sessionId: "wb-1", timestamp: 1796562409000 }),
      JSON.stringify({
        type: "message",
        role: "user",
        sessionId: "wb-1",
        cwd: "/Users/dev/WorkBuddy AI/2026-12-06",
        timestamp: 1796562409792,
        content: [{
          type: "input_text",
          text: '<system-reminder data-role="user-context">\n<user_info>macOS</user_info>\n</system-reminder>\n<user_query>推荐开源的本地优先笔记软件。</user_query>',
        }],
      }),
      JSON.stringify({
        type: "ai-title",
        aiTitle: "推荐开源笔记软件",
        sessionId: "wb-1",
        timestamp: 1796562412394,
      }),
      JSON.stringify({
        type: "reasoning",
        sessionId: "wb-1",
        timestamp: 1796562413000,
        content: [{ type: "thinking", text: "internal reasoning" }],
      }),
      JSON.stringify({
        type: "function_call",
        name: "WebSearch",
        arguments: '{"query":"open source notes"}',
        sessionId: "wb-1",
        timestamp: 1796562414009,
      }),
      JSON.stringify({
        type: "message",
        role: "assistant",
        status: "completed",
        sessionId: "wb-1",
        timestamp: 1796562418000,
        content: [{ type: "output_text", text: "推荐 EdgeEver、SiYuan 与 Logseq。" }],
      }),
    ].join("\n");

    const parsed = parseWorkBuddyJsonl(raw, { path: "/tmp/wb-1.jsonl", mtimeMs: 1796562419000 });
    expect(parsed.sessionId).toBe("wb-1");
    expect(parsed.title).toBe("推荐开源笔记软件");
    expect(parsed.workspacePath).toBe("/Users/dev/WorkBuddy AI/2026-12-06");
    expect(parsed.messages).toEqual([
      { role: "user", text: "推荐开源的本地优先笔记软件。", timestamp: new Date(1796562409792).toISOString() },
      { role: "assistant", text: "推荐 EdgeEver、SiYuan 与 Logseq。", timestamp: new Date(1796562418000).toISOString() },
    ]);

    const probeRaw = [
      JSON.stringify({
        type: "message",
        role: "user",
        sessionId: "wb-probe",
        timestamp: 1796562500000,
        content: [{ type: "input_text", text: "Connection check. Reply with OK only. Do not use tools." }],
      }),
      JSON.stringify({
        type: "message",
        role: "assistant",
        sessionId: "wb-probe",
        timestamp: 1796562501000,
        content: [{ type: "output_text", text: "OK" }],
      }),
    ].join("\n");
    expect(parseWorkBuddyJsonl(probeRaw, { path: "/tmp/wb-probe.jsonl", mtimeMs: 1796562501000 }).messages).toEqual([]);
  });

  test("parses DeepSeek Harness JSONL, filters synthetic injections and subagents", () => {
    const raw = [
      JSON.stringify({
        type: "session",
        version: 4,
        id: "dsh-sess-1",
        createdAt: 1797000000000,
        cwd: "/Users/dev/edgeever",
        isSeeded: false,
        delegationDepth: 0,
      }),
      JSON.stringify({
        seq: 0,
        time: 1797000001000,
        type: "user/message",
        data: {
          id: "msg-injected",
          role: "user",
          source: { kind: "skill" },
          content: [{ type: "text", text: "Injected skill catalog noise" }],
        },
      }),
      JSON.stringify({
        seq: 1,
        time: 1797000002000,
        type: "user/message",
        data: {
          id: "msg-1",
          role: "user",
          source: { kind: "user" },
          content: [{ type: "text", text: "Keep plugin settings grouped with icons." }],
        },
      }),
      JSON.stringify({
        seq: 2,
        time: 1797000003000,
        type: "session/title",
        data: { title: "Grouped plugin settings", messageSeqs: [1], source: { kind: "provider" } },
      }),
      JSON.stringify({
        seq: 3,
        time: 1797000005000,
        type: "assistant/message",
        data: {
          turn: 1,
          step: 1,
          message: {
            id: "msg-2",
            role: "assistant",
            source: { kind: "model", provider: "deepseek", model: "deepseek-chat" },
            content: [
              { type: "reasoning", text: "internal thoughts" },
              { type: "text", text: "Added grouped session sources with host-managed agent icons." },
            ],
          },
          stream: [],
        },
      }),
    ].join("\n");

    const parsed = parseDeepSeekHarnessJsonl(raw, { path: "/tmp/dsh-sess-1/session.v4.jsonl.zstd", mtimeMs: 1797000006000 });
    expect(parsed.sessionId).toBe("dsh-sess-1");
    expect(parsed.title).toBe("Grouped plugin settings");
    expect(parsed.workspacePath).toBe("/Users/dev/edgeever");
    expect(parsed.messages).toEqual([
      { role: "user", text: "Keep plugin settings grouped with icons.", timestamp: new Date(1797000002000).toISOString() },
      { role: "assistant", text: "Added grouped session sources with host-managed agent icons.", timestamp: new Date(1797000005000).toISOString() },
    ]);

    const subagentRaw = [
      JSON.stringify({ type: "session", version: 4, id: "dsh-sub", createdAt: 1797000000000, isSeeded: false, origin: "subagent", delegationDepth: 1 }),
      JSON.stringify({ seq: 0, time: 1797000002000, type: "user/message", data: { role: "user", source: { kind: "user" }, content: [{ type: "text", text: "subagent task" }] } }),
    ].join("\n");
    expect(parseDeepSeekHarnessJsonl(subagentRaw, { path: "/tmp/dsh-sub/session.v4.jsonl", mtimeMs: 1797000002000 }).messages).toEqual([]);
  });

  test("decompresses concatenated multi-frame Zstandard streams and tolerates a torn trailing frame", () => {
    if (typeof zlib.zstdCompressSync !== "function") return;
    const f1 = zlib.zstdCompressSync(Buffer.from('{"type":"session","version":4}\n', "utf8"));
    const f2 = zlib.zstdCompressSync(Buffer.from('{"type":"user/message"}\n', "utf8"));
    const torn = f2.subarray(0, Math.max(4, Math.floor(f2.length / 2)));
    const combined = Buffer.concat([f1, f2, torn]);
    const decoded = decompressZstdConcat(combined, 1024 * 1024).toString("utf8");
    expect(decoded).toBe('{"type":"session","version":4}\n{"type":"user/message"}\n');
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
        { source: "hermes-agent", available: false, count: 0 },
        { source: "workbuddy", available: false, count: 0 },
        { source: "deepseek-harness", available: false, count: 0 },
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

  test("discovers and scans Hermes Agent SQLite, WorkBuddy CN/Intl JSONL, and DeepSeek Harness multi-frame zstd", async () => {
    await withTempHome(async (homeDir) => {
      // 1. Hermes Agent default + named profile SQLite databases (WAL mode)
      const hermesDir = path.join(homeDir, ".hermes");
      const hermesProfileDir = path.join(hermesDir, "profiles", "work");
      await mkdir(hermesProfileDir, { recursive: true });

      const createHermesDb = (dbPath, rows) => {
        const db = new Database(dbPath);
        db.exec(`
          PRAGMA journal_mode = WAL;
          CREATE TABLE sessions (
            id TEXT PRIMARY KEY,
            source TEXT NOT NULL,
            title TEXT,
            display_name TEXT,
            cwd TEXT,
            git_repo_root TEXT,
            started_at REAL NOT NULL,
            ended_at REAL,
            archived INTEGER NOT NULL DEFAULT 0
          );
          CREATE TABLE messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT,
            timestamp REAL NOT NULL,
            active INTEGER NOT NULL DEFAULT 1
          );
        `);
        for (const sess of rows.sessions) {
          db.prepare(
            "INSERT INTO sessions (id, source, title, display_name, cwd, git_repo_root, started_at, ended_at, archived) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          ).run(sess.id, "cli", sess.title, sess.displayName, sess.cwd, null, sess.startedAt, sess.endedAt, sess.archived ?? 0);
        }
        for (const msg of rows.messages) {
          db.prepare(
            "INSERT INTO messages (session_id, role, content, timestamp, active) VALUES (?, ?, ?, ?, ?)",
          ).run(msg.sessionId, msg.role, msg.content, msg.timestamp, msg.active ?? 1);
        }
        db.close();
      };

      const tBase = Date.parse("2026-12-21T10:00:00.000Z") / 1000;
      createHermesDb(path.join(hermesDir, "state.db"), {
        sessions: [
          { id: "h-1", title: "Hermes memory check", displayName: null, cwd: "/Users/dev/edgeever", startedAt: tBase, endedAt: tBase + 60 },
          { id: "h-archived", title: "Old archived", displayName: null, cwd: "/Users/dev/old", startedAt: tBase, endedAt: tBase + 10, archived: 1 },
        ],
        messages: [
          { sessionId: "h-1", role: "user", content: "My key sk-ant-secretvalue1234567890 should never leak; prefer Bun tests.", timestamp: tBase + 5 },
          { sessionId: "h-1", role: "assistant", content: "Noted: prefer Bun tests.", timestamp: tBase + 10 },
          { sessionId: "h-1", role: "user", content: "Rewound message", timestamp: tBase + 12, active: 0 },
          { sessionId: "h-1", role: "user", content: "Review the conversation above and consider saving to memory.", timestamp: tBase + 20 },
          { sessionId: "h-1", role: "assistant", content: "Saved internal curator note.", timestamp: tBase + 25 },
          { sessionId: "h-archived", role: "user", content: "Should not appear", timestamp: tBase + 5 },
        ],
      });
      createHermesDb(path.join(hermesProfileDir, "state.db"), {
        sessions: [
          { id: "h-1", title: null, displayName: "Work profile", cwd: "/Users/dev/work", startedAt: tBase + 100, endedAt: tBase + 160 },
        ],
        messages: [
          { sessionId: "h-1", role: "user", content: JSON.stringify([{ type: "text", text: "Deploy worker with Wrangler." }]), timestamp: tBase + 110 },
          { sessionId: "h-1", role: "assistant", content: "Configured Wrangler deployment.", timestamp: tBase + 120 },
        ],
      });

      // 2. WorkBuddy (both .workbuddy-ai and .workbuddy)
      const wbIntlDir = path.join(homeDir, ".workbuddy-ai", "projects", "Users-dev-WorkBuddy-AI");
      const wbCnDir = path.join(homeDir, ".workbuddy", "projects", "Users-dev-WorkBuddy-CN");
      await mkdir(wbIntlDir, { recursive: true });
      await mkdir(wbCnDir, { recursive: true });
      await writeFile(path.join(wbIntlDir, "wb-intl.jsonl"), [
        JSON.stringify({
          type: "message",
          role: "user",
          sessionId: "wb-intl",
          cwd: "/Users/dev/WorkBuddy AI/project",
          timestamp: Date.parse("2026-12-21T11:00:00.000Z"),
          content: [{ type: "input_text", text: '<system-reminder data-role="user-context">env</system-reminder><user_query>总结多端同步方案</user_query>' }],
        }),
        JSON.stringify({
          type: "message",
          role: "assistant",
          sessionId: "wb-intl",
          timestamp: Date.parse("2026-12-21T11:01:00.000Z"),
          content: [{ type: "output_text", text: "采用离线优先队列与增量同步。" }],
        }),
      ].join("\n"));
      await writeFile(path.join(wbCnDir, "wb-cn.jsonl"), [
        JSON.stringify({
          type: "message",
          role: "user",
          sessionId: "wb-cn",
          cwd: "/Users/dev/WorkBuddy/cn-project",
          timestamp: Date.parse("2026-12-21T11:10:00.000Z"),
          content: [{ type: "input_text", text: "<user_query>保持桌面端中性炭灰配色</user_query>" }],
        }),
      ].join("\n"));

      // 3. DeepSeek Harness (multi-frame .jsonl.zstd + older v3 generation + ~deleting- residue)
      const dshSessDir = path.join(homeDir, ".dsh", "sessions", "--Users-dev-edgeever--", "sess-dsh-1");
      const dshDeletingDir = path.join(homeDir, ".dsh", "sessions", "--Users-dev-edgeever--", "sess-del~deleting-abc");
      await mkdir(dshSessDir, { recursive: true });
      await mkdir(dshDeletingDir, { recursive: true });
      await writeFile(path.join(dshDeletingDir, "session.v4.jsonl"), JSON.stringify({
        type: "session",
        version: 4,
        id: "sess-del",
        createdAt: Date.parse("2026-12-21T12:00:00.000Z"),
        isSeeded: false,
      }));
      await writeFile(path.join(dshSessDir, "session.v3.jsonl"), JSON.stringify({
        type: "session",
        version: 3,
        id: "sess-dsh-1",
        createdAt: Date.parse("2026-12-21T12:00:00.000Z"),
        isSeeded: false,
      }));

      const dshFrame1 = `${JSON.stringify({
        type: "session",
        version: 4,
        id: "sess-dsh-1",
        createdAt: Date.parse("2026-12-21T12:00:00.000Z"),
        cwd: "/Users/dev/edgeever",
        isSeeded: false,
        delegationDepth: 0,
      })}\n`;
      const dshFrame2 = `${[
        JSON.stringify({
          seq: 0,
          time: Date.parse("2026-12-21T12:01:00.000Z"),
          type: "user/message",
          data: { role: "user", source: { kind: "user" }, content: [{ type: "text", text: "DeepSeek Harness uses concatenated Zstd frames." }] },
        }),
        JSON.stringify({
          seq: 1,
          time: Date.parse("2026-12-21T12:02:00.000Z"),
          type: "assistant/message",
          data: {
            turn: 1,
            step: 1,
            message: { role: "assistant", source: { kind: "model" }, content: [{ type: "text", text: "Decoded every Zstd frame cleanly." }] },
            stream: [],
          },
        }),
      ].join("\n")}\n`;
      if (typeof zlib.zstdCompressSync === "function") {
        await writeFile(
          path.join(dshSessDir, "session.v4.jsonl.zstd"),
          Buffer.concat([
            zlib.zstdCompressSync(Buffer.from(dshFrame1, "utf8")),
            zlib.zstdCompressSync(Buffer.from(dshFrame2, "utf8")),
          ]),
        );
      } else {
        await writeFile(path.join(dshSessDir, "session.v4.jsonl"), dshFrame1 + dshFrame2);
      }

      const scanner = createAgentSessionScanner({
        homeDir,
        env: {},
        now: () => new Date("2026-12-21T13:00:00.000Z"),
      });

      const sources = await scanner.listSources();
      const bySource = Object.fromEntries(sources.map((item) => [item.source, item]));
      expect(bySource["hermes-agent"]).toMatchObject({ available: true, sessionCount: 2 });
      expect(bySource.workbuddy).toMatchObject({ available: true, sessionCount: 2 });
      expect(bySource["deepseek-harness"]).toMatchObject({ available: true, sessionCount: 1 });

      const result = await scanner.scan({
        sources: ["hermes-agent", "workbuddy", "deepseek-harness"],
        since: "2026-12-21T09:00:00.000Z",
      });

      expect(result.sessions).toHaveLength(5);
      const hermesDefault = result.sessions.find((s) => s.source === "hermes-agent" && s.sessionId === "h-1");
      const hermesWork = result.sessions.find((s) => s.source === "hermes-agent" && s.sessionId === "work:h-1");
      expect(hermesDefault?.messages).toHaveLength(2);
      expect(hermesDefault?.messages[0].text).toContain("[REDACTED]");
      expect(hermesDefault?.messages[0].text).not.toContain("secretvalue1234567890");
      expect(hermesWork?.title).toBe("Work profile");
      expect(hermesWork?.messages[0].text).toBe("Deploy worker with Wrangler.");

      const wbSessions = result.sessions.filter((s) => s.source === "workbuddy");
      expect(wbSessions.map((s) => s.sessionId).sort()).toEqual(["wb-cn", "wb-intl"]);
      expect(wbSessions.find((s) => s.sessionId === "wb-intl")?.messages[0].text).toBe("总结多端同步方案");

      const dshSession = result.sessions.find((s) => s.source === "deepseek-harness");
      expect(dshSession?.sessionId).toBe("sess-dsh-1");
      expect(dshSession?.messages.map((m) => m.text)).toEqual([
        "DeepSeek Harness uses concatenated Zstd frames.",
        "Decoded every Zstd frame cleanly.",
      ]);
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
