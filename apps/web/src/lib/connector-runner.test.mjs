import { afterEach, describe, expect, test } from "bun:test";
import { emailImapManifest, feishuDocsManifest, notionManifest } from "@edgeever/connectors";
import {
  canExecuteConnectorHere,
  isDesktopOnlyConnector,
  isServerExecutableConnector,
  runConnectorBindingNow,
} from "./connector-runner.ts";

const originalWindow = globalThis.window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete globalThis.window;
  } else {
    globalThis.window = originalWindow;
  }
});

describe("connector runtime capability helpers", () => {
  test("treats Notion and Feishu Docs as server-executable and Email IMAP as desktop-only", () => {
    expect(isServerExecutableConnector(notionManifest)).toBe(true);
    expect(isServerExecutableConnector(feishuDocsManifest)).toBe(true);
    expect(isServerExecutableConnector(emailImapManifest)).toBe(false);

    expect(isDesktopOnlyConnector(notionManifest)).toBe(false);
    expect(isDesktopOnlyConnector(feishuDocsManifest)).toBe(false);
    expect(isDesktopOnlyConnector(emailImapManifest)).toBe(true);
  });

  test("blocks Email IMAP execution in Web browsers and allows it in the desktop app", () => {
    globalThis.window = {};
    expect(canExecuteConnectorHere(notionManifest)).toBe(true);
    expect(canExecuteConnectorHere(feishuDocsManifest)).toBe(true);
    expect(canExecuteConnectorHere(emailImapManifest)).toBe(false);

    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        pullConnectorLocally: async () => ({ documents: [] }),
      },
    };
    expect(canExecuteConnectorHere(notionManifest)).toBe(true);
    expect(canExecuteConnectorHere(feishuDocsManifest)).toBe(true);
    expect(canExecuteConnectorHere(emailImapManifest)).toBe(true);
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
      providerId: "notion",
      category: "docs",
      name: "Notion",
      config: {},
      configuredSecretKeys: ["integrationToken"],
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
      runConnectorBindingNow(connector, pushBinding, notionManifest, { pullOnly: true }),
    ).rejects.toThrow("Initial pull-only sync cannot run on a push-only binding.");
    expect(pushCalled).toBe(false);
  });
});
