import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  collectFileLineCounts,
  computeRatchetBaseline,
  computeUpdatedBaseline,
  countLines,
  evaluateFileLines,
  isTargetSourceFile,
  readBaseline,
} from "./check-file-lines.mjs";

const repositoryRoot = resolve(import.meta.dir, "..");

describe("check-file-lines", () => {
  test("countLines handles LF, CRLF, empty files, and missing trailing newlines", () => {
    expect(countLines("")).toBe(0);
    expect(countLines("one")).toBe(1);
    expect(countLines("one\n")).toBe(1);
    expect(countLines("one\ntwo\n")).toBe(2);
    expect(countLines("one\r\ntwo\r\nthree")).toBe(3);
  });

  test("isTargetSourceFile exempts i18n, tests, styles, vendor, and static data without false exemptions", () => {
    expect(isTargetSourceFile("apps/web/src/components/EditorPane.tsx")).toBe(true);
    expect(isTargetSourceFile("apps/ios/EdgeEver/Data/Network/APIClient.swift")).toBe(true);
    expect(isTargetSourceFile("crates/desktop-sidecar/src/catalog.rs")).toBe(true);
    expect(isTargetSourceFile("packages/shared/src/diagram-mindmap-style.ts")).toBe(true);

    expect(isTargetSourceFile("packages/shared/src/i18n/zh-CN.ts")).toBe(false);
    expect(isTargetSourceFile("apps/site/src/i18n.ts")).toBe(false);
    expect(isTargetSourceFile("apps/mobile/src/lib/mobile-locale.tsx")).toBe(false);
    expect(isTargetSourceFile("apps/mobile/src/screens/workspace-styles.ts")).toBe(false);
    expect(isTargetSourceFile("apps/api/src/demo-seed-data.ts")).toBe(false);
    expect(isTargetSourceFile("apps/site/src/data/home-editorial.ts")).toBe(false);
    expect(isTargetSourceFile("packages/shared/src/poster-design-catalog.ts")).toBe(false);
    expect(isTargetSourceFile("apps/web/src/lib/poster-design/vendor/qiaomu/templates.ts")).toBe(false);
    expect(isTargetSourceFile("apps/api/src/ai-routes.test.mjs")).toBe(false);
    expect(isTargetSourceFile("tests/note-import.integration.test.mjs")).toBe(false);
    expect(isTargetSourceFile("apps/ios/EdgeEverTests/SyncTests.swift")).toBe(false);
    expect(isTargetSourceFile("scripts/prepare-poster-thumbnails.d.mts")).toBe(false);
    expect(isTargetSourceFile("apps/web/src/styles/globals.css")).toBe(false);
  });

  test("evaluateFileLines enforces limit on new files and grace budget on legacy files", () => {
    const baseline = {
      maxLines: 1000,
      graceLines: 50,
      files: {
        "apps/web/src/legacy-ok.ts": 1200,
        "apps/web/src/legacy-over.ts": 1200,
        "apps/web/src/legacy-shrank.ts": 1300,
        "apps/web/src/legacy-cleared.ts": 1100,
        "apps/web/src/legacy-deleted.ts": 1050,
      },
    };
    const counts = new Map([
      ["apps/web/src/new-ok.ts", 1000],
      ["apps/web/src/new-over.ts", 1001],
      ["apps/web/src/legacy-ok.ts", 1250],
      ["apps/web/src/legacy-over.ts", 1251],
      ["apps/web/src/legacy-shrank.ts", 1180],
      ["apps/web/src/legacy-cleared.ts", 980],
    ]);

    const result = evaluateFileLines({ counts, baseline });
    expect(result.ok).toBe(false);
    expect(result.violations).toEqual([
      {
        type: "baseline-exceeded",
        file: "apps/web/src/legacy-over.ts",
        lines: 1251,
        baseline: 1200,
        limit: 1250,
        excess: 1,
      },
      {
        type: "new-over-limit",
        file: "apps/web/src/new-over.ts",
        lines: 1001,
        limit: 1000,
        excess: 1,
      },
    ]);
    expect(result.ratchetable).toEqual([
      {
        file: "apps/web/src/legacy-cleared.ts",
        baseline: 1100,
        lines: 980,
        saved: 120,
        removed: true,
      },
      {
        file: "apps/web/src/legacy-shrank.ts",
        baseline: 1300,
        lines: 1180,
        saved: 120,
        removed: false,
      },
    ]);
    expect(result.stale).toEqual([
      { file: "apps/web/src/legacy-deleted.ts", baseline: 1050 },
    ]);

    const strictResult = evaluateFileLines({ counts, baseline, strict: true });
    expect(strictResult.violations.map((v) => v.file)).toContain("apps/web/src/legacy-ok.ts");
  });

  test("computeRatchetBaseline only tightens ceilings and never raises or adds entries", () => {
    const baseline = {
      maxLines: 1000,
      graceLines: 50,
      files: {
        "a.ts": 1200,
        "b.ts": 1100,
        "c.ts": 1300,
        "deleted.ts": 1400,
      },
    };
    const counts = new Map([
      ["a.ts", 1240], // grew within grace: keep 1200, do not raise
      ["b.ts", 990],  // dropped below maxLines: remove
      ["c.ts", 1150], // shrank: tighten to 1150
      ["new-over.ts", 1500], // new violation: must not be added
    ]);

    expect(computeRatchetBaseline({ counts, baseline })).toEqual({
      maxLines: 1000,
      graceLines: 50,
      files: {
        "a.ts": 1200,
        "c.ts": 1150,
      },
    });

    expect(computeUpdatedBaseline({ counts, maxLines: 1000, graceLines: 50 })).toEqual({
      maxLines: 1000,
      graceLines: 50,
      files: {
        "a.ts": 1240,
        "c.ts": 1150,
        "new-over.ts": 1500,
      },
    });
  });

  test("collectFileLineCounts scans non-git directories and ignores exempt files", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "edgeever-file-lines-"));
    try {
      const writeFixture = (relPath, lines) => {
        const absPath = join(tempDir, relPath);
        mkdirSync(dirname(absPath), { recursive: true });
        writeFileSync(absPath, `${Array.from({ length: lines }, (_, i) => `line ${i}`).join("\n")}\n`);
      };
      writeFixture("apps/web/src/foo.ts", 12);
      writeFixture("apps/web/src/foo.test.ts", 2000);
      writeFixture("packages/shared/src/i18n/zh-CN.ts", 3000);
      writeFixture("dist/bundle.js", 5000);

      const counts = collectFileLineCounts(tempDir);
      expect([...counts.entries()]).toEqual([["apps/web/src/foo.ts", 12]]);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test("repository baseline file is well-formed and sorted", () => {
    const baseline = readBaseline(resolve(repositoryRoot, "scripts/file-lines-baseline.json"));
    expect(baseline.maxLines).toBe(1000);
    expect(baseline.graceLines).toBe(50);

    const keys = Object.keys(baseline.files);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys).toEqual([...keys].sort());
    for (const file of keys) {
      expect(isTargetSourceFile(file), `${file} should not be exempt`).toBe(true);
      expect(baseline.files[file]).toBeGreaterThan(baseline.maxLines);
    }
  });
});
