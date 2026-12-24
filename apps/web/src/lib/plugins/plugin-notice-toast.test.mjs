import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PluginNoticeManager } from "./plugin-notice-toast.ts";

describe("PluginNoticeManager", () => {
  test("ignores empty notices and caps visible toasts in FIFO order", () => {
    const manager = new PluginNoticeManager({ autoDismissMs: 0, maxVisible: 2 });

    expect(manager.push("   ")).toBeNull();
    expect(manager.getSnapshot()).toEqual([]);

    const firstId = manager.push("First notice");
    const secondId = manager.push("Second notice");
    const thirdId = manager.push("Third notice");

    expect(firstId).toBeTruthy();
    expect(secondId).toBeTruthy();
    expect(thirdId).toBeTruthy();
    expect(manager.getSnapshot().map((item) => item.message)).toEqual([
      "Second notice",
      "Third notice",
    ]);

    manager.dispose();
  });

  test("deduplicates identical active notices instead of stacking repeats", () => {
    const manager = new PluginNoticeManager({ autoDismissMs: 0, maxVisible: 3 });

    const firstId = manager.push("Note not created yet");
    manager.push("Another notice");
    const dedupedId = manager.push("  Note not created yet  ");

    expect(dedupedId).toBe(firstId);
    expect(manager.getSnapshot().map((item) => item.message)).toEqual([
      "Another notice",
      "Note not created yet",
    ]);

    manager.dismiss(firstId);
    expect(manager.getSnapshot().map((item) => item.message)).toEqual(["Another notice"]);
    manager.dispose();
  });

  test("auto-dismisses notices after the configured duration", async () => {
    const manager = new PluginNoticeManager({ autoDismissMs: 25, maxVisible: 3 });
    let updates = 0;
    const unsubscribe = manager.subscribe(() => { updates += 1; });

    manager.push("Saved cleanly");
    expect(manager.getSnapshot()).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(manager.getSnapshot()).toEqual([]);
    expect(updates).toBeGreaterThanOrEqual(2);
    unsubscribe();
    manager.dispose();
  });

  test("routes host plugin showNotice to non-blocking toasts instead of AppNoticeDialog", () => {
    const hookSource = readFileSync(new URL("../../hooks/useWorkspacePluginHost.ts", import.meta.url), "utf8");
    const overlaySource = readFileSync(
      new URL("../../components/workspace/WorkspaceStatusOverlays.tsx", import.meta.url),
      "utf8",
    );

    expect(hookSource).not.toContain("setAppNoticeDialog");
    expect(hookSource).toContain("pluginNoticeManager.push(message)");
    expect(overlaySource).toContain("pluginNotices");
    expect(overlaySource).not.toContain("border-emerald-200 bg-card p-3.5 shadow-xl\" role=\"status\" aria-live=\"polite\" data-plugin-notice");
  });
});
