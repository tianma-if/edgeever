import { spawnSync } from "node:child_process";
import { describe, expect, test } from "bun:test";
import { parseStoreListingsArgs } from "./publish-store-listings.mjs";

describe("publish-store-listings CLI", () => {
  test("parses options and validates formats", () => {
    expect(
      parseStoreListingsArgs(["--platform", "ios", "--ios-version", "2.47.0", "--inspect"]),
    ).toEqual({
      dryRun: false,
      help: false,
      inspect: true,
      iosVersion: "2.47.0",
      local: false,
      platform: "ios",
      ref: "main",
      repository: "tianma-if/edgeever",
    });

    expect(() => parseStoreListingsArgs(["--ios-version", "v2.47.0"])).toThrow(
      "--ios-version must use X.Y.Z format",
    );
    expect(() => parseStoreListingsArgs(["--platform", "web"])).toThrow(
      "--platform must be android, ios, or both.",
    );
  });

  test("validates local App Store screenshots via Python dry-run", () => {
    const result = spawnSync(
      "python3",
      ["scripts/publish-app-store-screenshots.py", "--dry-run"],
      { encoding: "utf8" },
    );
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.dryRunLocalOnly).toBe(true);
    expect(parsed.zhScreenshots.length).toBeGreaterThanOrEqual(4);
  });
});
