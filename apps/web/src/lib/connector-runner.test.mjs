import { afterEach, describe, expect, test } from "bun:test";
import {
  canExecuteConnectorHere,
  isDesktopOnlyConnector,
  isServerExecutableConnector,
  runConnectorBindingNow,
} from "./connector-runner.ts";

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

const originalWindow = globalThis.window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete globalThis.window;
  } else {
    globalThis.window = originalWindow;
  }
});

describe("connector runtime capability helpers", () => {
  test("distinguishes server-executable and desktop-only connector manifests", () => {
    expect(isServerExecutableConnector(mockUniversalManifest)).toBe(true);
    expect(isServerExecutableConnector(mockDesktopOnlyManifest)).toBe(false);

    expect(isDesktopOnlyConnector(mockUniversalManifest)).toBe(false);
    expect(isDesktopOnlyConnector(mockDesktopOnlyManifest)).toBe(true);
  });

  test("blocks desktop-only connector execution in Web browsers and allows it in the desktop app", () => {
    globalThis.window = {};
    expect(canExecuteConnectorHere(mockUniversalManifest)).toBe(true);
    expect(canExecuteConnectorHere(mockDesktopOnlyManifest)).toBe(false);

    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        pullConnectorLocally: async () => ({ documents: [] }),
      },
    };
    expect(canExecuteConnectorHere(mockUniversalManifest)).toBe(true);
    expect(canExecuteConnectorHere(mockDesktopOnlyManifest)).toBe(true);
  });

  test("rejects pullOnly runs on push-only bindings without invoking desktop or server push", async () => {
    let pushCalled = false;
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        pullConnectorLocally: async () => ({ documents: [] }),
        pushConnectorLocally: async () => {
          pushCalled = true;
          return { externalId: "ext_1", created: true };
        },
      },
    };
    const connector = {
      id: "conn_1",
      providerId: "mock-docs",
      category: "docs",
      name: "Mock Docs",
      config: {},
      configuredSecretKeys: ["apiToken"],
      credentialsUnavailable: false,
      isEnabled: true,
      status: "connected",
      accountLabel: "Workspace",
      lastCheckedAt: null,
      lastError: null,
      bindings: [],
      createdAt: "2026-12-06T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z",
    };
    const pushBinding = {
      id: "cbind_push",
      connectorId: "conn_1",
      name: "Push Binding",
      direction: "push",
      notebookId: "nb_1",
      config: { pushNewLocalMemos: true },
      defaultTags: [],
      syncCursor: null,
      scheduleCron: null,
      scheduleTimezone: "UTC",
      executorDeviceId: null,
      missedRunPolicy: "run-once",
      isEnabled: true,
      lastSyncedAt: null,
      lastRun: null,
      createdAt: "2026-12-06T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z",
    };

    await expect(
      runConnectorBindingNow(connector, pushBinding, mockUniversalManifest, { pullOnly: true }),
    ).rejects.toThrow("Initial pull-only sync cannot run on a push-only binding.");
    expect(pushCalled).toBe(false);
  });
});
