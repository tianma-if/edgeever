import { describe, expect, test } from "bun:test";
import { EdgeEverPluginHost } from "./plugin-host.ts";
import { MemoryPluginLogStore } from "./plugin-log-store.ts";

const createTestHost = (options = {}) => new EdgeEverPluginHost({
  scope: "test-progress-logs",
  repository: {},
  logStorage: new MemoryPluginLogStore(),
  progressImplicitDelayMs: 20,
  ...options,
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("plugin progress, command running state, and structured logging", () => {
  test("tracks running commands in snapshot, reports explicit progress, and captures logger entries", async () => {
    const host = createTestHost();
    const disposers = [];
    const context = host.createContext(
      { id: "org.edgeever.memory", name: "EdgeEver AI Memory", version: "0.2.0", permissions: ["ui:commands"] },
      disposers,
    );

    let releaseTask;
    const taskGate = new Promise((resolve) => { releaseTask = resolve; });
    let observedSnapshotDuringRun = null;

    context.commands.register({
      id: "scan-now",
      title: "立即扫描并整合",
      run: async () => {
        context.logger.info("Scanning local agent sessions", { sources: ["claude-code", "codex"] });
        await context.ui.withProgress(
          { title: "AI 记忆扫描", message: "正在扫描会话…", percent: 10 },
          async (progress) => {
            progress.report({ message: "正在整合记忆…", percent: 60 });
            observedSnapshotDuringRun = host.getSnapshot();
            await taskGate;
            progress.report({ message: "写入笔记完成", percent: 100 });
          },
        );
      },
    });

    const runPromise = host.runCommand("org.edgeever.memory", "scan-now");
    await wait(5);

    expect(observedSnapshotDuringRun.runningCommands).toHaveLength(1);
    expect(observedSnapshotDuringRun.runningCommands[0]).toMatchObject({
      pluginId: "org.edgeever.memory",
      commandId: "scan-now",
      title: "立即扫描并整合",
    });
    expect(observedSnapshotDuringRun.activeProgress).toHaveLength(1);
    expect(observedSnapshotDuringRun.activeProgress[0]).toMatchObject({
      pluginId: "org.edgeever.memory",
      title: "AI 记忆扫描",
      message: "正在整合记忆…",
      percent: 60,
      status: "running",
    });

    releaseTask();
    await runPromise;

    const after = host.getSnapshot();
    expect(after.runningCommands).toEqual([]);
    expect(after.activeProgress[0]).toMatchObject({
      status: "succeeded",
      percent: 100,
    });

    const logs = host.getPluginLogs("org.edgeever.memory");
    expect(logs.some((entry) => entry.source === "host" && entry.message.includes("Command started: 立即扫描并整合"))).toBe(true);
    expect(logs.some((entry) => entry.source === "plugin" && entry.message === "Scanning local agent sessions" && entry.data?.includes("claude-code"))).toBe(true);
    expect(logs.some((entry) => entry.source === "plugin" && entry.message.includes("正在整合记忆… (60%)"))).toBe(true);
    expect(logs.some((entry) => entry.source === "host" && entry.message.includes("Command completed: 立即扫描并整合"))).toBe(true);

    for (const dispose of disposers.reverse()) dispose();
    await host.dispose();
  });

  test("records full error stack and code once when a command or progress task fails", async () => {
    const host = createTestHost();
    const disposers = [];
    const context = host.createContext(
      { id: "org.edgeever.failing", name: "Failing Plugin", version: "1.0.0", permissions: ["ui:commands"] },
      disposers,
    );

    context.commands.register({
      id: "boom",
      title: "Trigger Failure",
      run: async () => {
        await context.ui.withProgress({ title: "Running job" }, async () => {
          const failure = Object.assign(new Error("Model quota exceeded"), { code: "QUOTA_EXCEEDED" });
          throw failure;
        });
      },
    });

    await expect(host.runCommand("org.edgeever.failing", "boom")).rejects.toThrow("Model quota exceeded");

    const errorLogs = host.getPluginLogs("org.edgeever.failing").filter((entry) => entry.level === "error");
    expect(errorLogs).toHaveLength(1);
    expect(errorLogs[0].error?.code).toBe("QUOTA_EXCEEDED");
    expect(errorLogs[0].error?.message).toBe("Model quota exceeded");
    expect(errorLogs[0].error?.stack).toContain("Model quota exceeded");

    const progress = host.getSnapshot().activeProgress[0];
    expect(progress).toMatchObject({
      pluginId: "org.edgeever.failing",
      status: "failed",
      errorMessage: "Model quota exceeded",
    });

    host.dismissProgress(progress.id);
    expect(host.getSnapshot().activeProgress).toEqual([]);

    for (const dispose of disposers.reverse()) dispose();
    await host.dispose();
  });

  test("supports cancellable progress via AbortSignal and implicit slow-command fallback", async () => {
    const host = createTestHost({ progressImplicitDelayMs: 15 });
    const disposers = [];
    const context = host.createContext(
      { id: "org.edgeever.slow", name: "Slow Plugin", version: "1.0.0", permissions: ["ui:commands"] },
      disposers,
    );

    let abortedByUser = false;
    context.commands.register({
      id: "cancellable",
      title: "Cancellable Job",
      run: async () => {
        await context.ui.withProgress(
          { title: "Long AI Task", cancellable: true },
          async (_progress, signal) => {
            await new Promise((resolve) => {
              signal.addEventListener("abort", () => {
                abortedByUser = true;
                resolve(undefined);
              }, { once: true });
            });
          },
        );
      },
    });

    const cancelRun = host.runCommand("org.edgeever.slow", "cancellable");
    await wait(5);
    const active = host.getSnapshot().activeProgress[0];
    expect(active?.cancellable).toBe(true);
    expect(host.cancelProgress(active.id)).toBe(true);
    await cancelRun;
    expect(abortedByUser).toBe(true);
    expect(host.getSnapshot().activeProgress[0]?.status).toBe("cancelled");
    host.dismissProgress(active.id);

    // Implicit fallback for legacy commands that do not call withProgress.
    let finishLegacy;
    const legacyGate = new Promise((resolve) => { finishLegacy = resolve; });
    context.commands.register({
      id: "legacy-slow",
      title: "Legacy Slow Command",
      run: async () => { await legacyGate; },
    });

    const legacyRun = host.runCommand("org.edgeever.slow", "legacy-slow");
    await wait(35);
    expect(host.getSnapshot().activeProgress).toHaveLength(1);
    expect(host.getSnapshot().activeProgress[0]).toMatchObject({
      pluginId: "org.edgeever.slow",
      title: "Legacy Slow Command",
      implicit: true,
      status: "running",
    });

    finishLegacy();
    await legacyRun;
    expect(host.getSnapshot().activeProgress).toEqual([]);

    for (const dispose of disposers.reverse()) dispose();
    await host.dispose();
  });
});
