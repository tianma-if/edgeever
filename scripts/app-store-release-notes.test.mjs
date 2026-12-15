import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  APP_STORE_WHATS_NEW_MAX_LENGTH,
  resolveAppStoreReleaseNotes,
  validateAppStoreReleaseNotes,
} from "./app-store-release-notes.mjs";

const cleanSummary = {
  version: "2.57.0",
  changes: {
    "en-US": ["Added tap-to-edit in read view. Improved multiple windows and web links on iOS."],
    "zh-CN": ["阅读视图新增点击正文进入编辑，优化多窗口与网页链接体验。"],
    ja: ["閲覧画面にタップ編集を追加し、マルチウィンドウと Web リンクを改善しました。"],
  },
};

describe("App Store release notes guardrail (Guideline 2.3.10)", () => {
  test("accepts clean iOS notes and allows benign words like multiple windows", () => {
    expect(resolveAppStoreReleaseNotes(cleanSummary)).toMatchObject({
      "en-US": cleanSummary.changes["en-US"][0],
      "zh-Hans": cleanSummary.changes["zh-CN"][0],
      ja: cleanSummary.changes.ja[0],
      source: "changes",
    });
  });

  test("rejects Android and other third-party platform/store references", () => {
    expect(() =>
      resolveAppStoreReleaseNotes({
        version: "2.56.0",
        changes: {
          "en-US": ["Added tap-to-edit on Android, Windows, Linux, and Google Play."],
          "zh-CN": ["安卓、鸿蒙与 Play 商店同步支持 APK 更新。"],
          ja: ["Android と アンドロイド向けに改善しました。"],
        },
      }),
    ).toThrow(/Guideline 2\.3\.10[\s\S]*en-US[\s\S]*zh-Hans[\s\S]*ja/);
  });

  test("prefers dedicated appStoreChanges when cross-platform changes mention Android", () => {
    const resolved = resolveAppStoreReleaseNotes({
      version: "2.57.0",
      changes: {
        "en-US": ["Added tap-to-edit on Android and iOS."],
        "zh-CN": ["Android 与 iOS 新增点击正文编辑。"],
        ja: ["Android と iOS にタップ編集を追加しました。"],
      },
      appStoreChanges: cleanSummary.changes,
    });
    expect(resolved.source).toBe("appStoreChanges");
    expect(resolved["en-US"]).toBe(cleanSummary.changes["en-US"][0]);
  });

  test("rejects missing Japanese notes and notes exceeding 4000 chars", () => {
    expect(() =>
      resolveAppStoreReleaseNotes({
        version: "2.57.0",
        changes: { "en-US": ["Fix bug."], "zh-CN": ["修复问题。"] },
      }),
    ).toThrow("missing Japanese What's New");

    expect(() =>
      validateAppStoreReleaseNotes({
        "en-US": "a".repeat(APP_STORE_WHATS_NEW_MAX_LENGTH + 1),
        "zh-Hans": "修复问题。",
        ja: "不具合を修正しました。",
      }),
    ).toThrow("exceeds 4000 chars");
  });

  test("writes validated notes to GITHUB_OUTPUT via CLI", () => {
    const dir = mkdtempSync(join(tmpdir(), "edgeever-asc-notes-"));
    try {
      const summaryFile = join(dir, "release-summary.json");
      const outputFile = join(dir, "github-output.txt");
      writeFileSync(summaryFile, JSON.stringify(cleanSummary));
      writeFileSync(outputFile, "");
      execFileSync(
        process.execPath,
        ["scripts/app-store-release-notes.mjs", summaryFile, "--github-output", outputFile],
      );
      const output = readFileSync(outputFile, "utf8");
      expect(output).toContain("notes_en<<EOF_");
      expect(output).toContain("notes_zh<<EOF_");
      expect(output).toContain("notes_ja<<EOF_");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
