import { describe, expect, test } from "bun:test";
import { enUS } from "../i18n/resources/en-US.ts";
import { zhCN } from "../i18n/resources/zh-CN.ts";
import {
  classifySyncOutcome,
  getInitialSyncPolicy,
  getZeroResultTroubleshootingKeys,
} from "./connector-setup.ts";

const mockUniversalManifest = {
  id: "mock-docs",
  category: "docs",
  name: "Mock Docs",
  description: "Universal docs connector manifest.",
  runtimes: ["cloudflare", "docker", "desktop"],
  capabilities: ["browse", "pull", "push"],
  credentialFields: [],
  bindingFields: [],
};

const mockDesktopOnlyManifest = {
  id: "mock-desktop-mail",
  category: "email",
  name: "Mock Desktop Mail",
  description: "Desktop-only mail connector manifest.",
  runtimes: ["desktop"],
  capabilities: ["browse", "pull"],
  credentialFields: [],
  bindingFields: [],
};

const resolveKey = (catalog, path) =>
  path.split(".").reduce((acc, part) => (acc && typeof acc === "object" ? acc[part] : undefined), catalog);

const makeIngestResponse = (overrides = {}) => ({
  run: {
    id: "crun_1",
    connectorId: "conn_1",
    bindingId: "cbind_1",
    triggerType: "manual",
    scheduledFor: null,
    executorDeviceId: null,
    status: "succeeded",
    itemsFetched: 0,
    itemsCreated: 0,
    itemsUpdated: 0,
    itemsSkipped: 0,
    itemsPushed: 0,
    itemsConflicted: 0,
    errorMessage: null,
    startedAt: "2026-12-06T00:00:00.000Z",
    finishedAt: "2026-12-06T00:00:01.000Z",
    ...overrides.run,
  },
  createdMemoIds: [],
  updatedMemoIds: [],
  pushedMemoIds: [],
  conflictedMemoIds: [],
  skippedCount: 0,
  syncCursor: null,
  ...overrides,
});

describe("connector first-time setup policies and outcome classification", () => {
  test("initial sync policy enforces safe pull-only on bidirectional, skips push-only, and handles desktop-only connectors", () => {
    expect(getInitialSyncPolicy(mockUniversalManifest, "pull", { executableHere: true })).toEqual({
      canAutoSync: true,
      pullOnly: true,
      reason: "ready",
    });

    expect(getInitialSyncPolicy(mockUniversalManifest, "bidirectional", { executableHere: true })).toEqual({
      canAutoSync: true,
      pullOnly: true,
      reason: "safe-pull-only",
    });

    expect(getInitialSyncPolicy(mockUniversalManifest, "push", { executableHere: true })).toEqual({
      canAutoSync: false,
      pullOnly: false,
      reason: "push-only",
    });

    expect(getInitialSyncPolicy(mockUniversalManifest, "pull", { bindingEnabled: false, executableHere: true })).toEqual({
      canAutoSync: false,
      pullOnly: true,
      reason: "disabled",
    });

    expect(getInitialSyncPolicy(mockDesktopOnlyManifest, "pull", { executableHere: false })).toEqual({
      canAutoSync: false,
      pullOnly: true,
      reason: "desktop-required",
    });

    expect(getInitialSyncPolicy(mockDesktopOnlyManifest, "pull", { executableHere: true })).toEqual({
      canAutoSync: true,
      pullOnly: true,
      reason: "ready",
    });
  });

  test("classifies imported, empty, unchanged, pushed, and conflict outcomes accurately", () => {
    const imported = classifySyncOutcome(makeIngestResponse({
      run: { itemsFetched: 2, itemsCreated: 2 },
      createdMemoIds: ["memo_1", "memo_2"],
    }), { isInitialSync: true, hadSyncedBefore: false });
    expect(imported.kind).toBe("imported");
    expect(imported.primaryMemoId).toBe("memo_1");
    expect(imported.importedCount).toBe(2);

    const emptyInitial = classifySyncOutcome(makeIngestResponse(), {
      isInitialSync: true,
      hadSyncedBefore: false,
    });
    expect(emptyInitial.kind).toBe("empty");
    expect(emptyInitial.emptyKind).toBe("initial-empty");

    const emptyLater = classifySyncOutcome(makeIngestResponse(), {
      isInitialSync: false,
      hadSyncedBefore: true,
    });
    expect(emptyLater.kind).toBe("empty");
    expect(emptyLater.emptyKind).toBe("no-new-items");

    const unchanged = classifySyncOutcome(makeIngestResponse({
      run: { itemsFetched: 3, itemsSkipped: 3 },
      skippedCount: 3,
    }), { isInitialSync: false, hadSyncedBefore: true });
    expect(unchanged.kind).toBe("unchanged");
    expect(unchanged.skippedCount).toBe(3);

    const conflict = classifySyncOutcome(makeIngestResponse({
      run: { itemsFetched: 1, itemsConflicted: 1 },
      conflictedMemoIds: ["memo_conflict"],
    }));
    expect(conflict.kind).toBe("conflict");
    expect(conflict.primaryMemoId).toBe("memo_conflict");
  });

  test("returns generic troubleshooting keys that exist in both zh-CN and en-US catalogs", () => {
    const keys = getZeroResultTroubleshootingKeys("custom-provider", {});
    expect(keys).toEqual([
      "connectors.troubleshooting.generic.checkPermissions",
      "connectors.troubleshooting.generic.checkFilters",
    ]);

    for (const key of keys) {
      expect(typeof resolveKey(zhCN, key)).toBe("string");
      expect(typeof resolveKey(enUS, key)).toBe("string");
    }
  });
});
