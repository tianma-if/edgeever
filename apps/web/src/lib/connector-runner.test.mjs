import { afterEach, describe, expect, test } from "bun:test";
import { emailImapManifest, feishuDocsManifest, notionManifest } from "@edgeever/connectors";
import {
  canExecuteConnectorHere,
  isDesktopOnlyConnector,
  isServerExecutableConnector,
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
});
