import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import {
  createAppWindowOpenHandler,
  downloadExternalUrl,
  isAllowedPrintPreviewUrl,
  isExternalDownloadUrl,
  isResourceDownloadUrl,
} from "./window-open-policy.mjs";

test("resource downloads require a safe resource ID and explicit download filename", () => {
  for (const url of ["edgeever-resource://resource/note?download=note.html", "edgeever-staged://pending?download=note.txt"]) {
    expect(isResourceDownloadUrl(url)).toBe(true);
  }
  for (const url of ["edgeever-resource://resource/note", "edgeever-staged://pending", "https://example.org/note?download=note.html", "edgeever-resource://user@resource/note?download=note.html", "edgeever-resource://resource/%2e%2e?download=note.html", "edgeever-staged://pending?download=%00"]) {
    expect(isResourceDownloadUrl(url)).toBe(false);
  }
});

test("external HTTP(S) image downloads use downloadURL and report completion or failure without allowing navigation", async () => {
  expect(isExternalDownloadUrl("https://cdn.example.com/photo.png")).toBe(true);
  expect(isExternalDownloadUrl("http://example.com/photo.jpg?size=large")).toBe(true);
  for (const url of [
    "edgeever-resource://resource/note?download=note.png",
    "edgeever-staged://pending?download=note.png",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://user:pass@example.com/photo.png",
    "",
  ]) {
    expect(isExternalDownloadUrl(url)).toBe(false);
  }

  for (const state of ["completed", "cancelled", "interrupted"]) {
    const session = new EventEmitter();
    const calls = [];
    const webContents = Object.assign(new EventEmitter(), {
      session,
      downloadURL: (targetUrl) => {
        calls.push(targetUrl);
        const item = new EventEmitter();
        item.getURL = () => targetUrl;
        item.getURLChain = () => ["https://cdn.example.com/redirect.png", targetUrl];
        session.emit("will-download", {}, item, webContents);
        item.emit("done", {}, state);
      },
    });
    const result = await downloadExternalUrl(webContents, "https://cdn.example.com/photo.png");
    expect(calls).toEqual(["https://cdn.example.com/photo.png"]);
    expect(result).toEqual({ ok: state === "completed", state });
    expect(session.listenerCount("will-download")).toBe(0);
  }

  const calls = [];
  const rejected = await downloadExternalUrl(
    { session: new EventEmitter(), downloadURL: (u) => calls.push(u) },
    "file:///etc/passwd",
  );
  expect(rejected).toEqual({ ok: false, state: "invalid" });
  expect(calls).toEqual([]);
});

describe("desktop window open policy", () => {
  test("dedicated print pages get the restricted preload while blank windows stay blocked", () => {
    const external = [];
    for (const appUrl of [
      "file:///Applications/EdgeEver.app/Contents/Resources/web/index.html",
      "http://127.0.0.1:5173/index.html",
      "edgeever-app://app/index.html?noteWindow=note-id",
    ]) {
      const handler = createAppWindowOpenHandler({
        getAppUrl: () => appUrl,
        printPreloadPath: "/app/preload/print.cjs",
        openExternal: (url) => external.push(url),
      });
      expect(handler({ url: new URL("note-print.html", appUrl).href })).toEqual({
        action: "allow",
        overrideBrowserWindowOptions: { webPreferences: {
          contextIsolation: true, nodeIntegration: false, sandbox: true, preload: "/app/preload/print.cjs",
        } },
      });
      expect(handler({ url: "about:blank" })).toEqual({ action: "deny" });
      expect(handler({ url: new URL("mobile-edit.html", appUrl).href })).toEqual({ action: "deny" });
    }
    expect(external).toEqual(["http://127.0.0.1:5173/mobile-edit.html"]);
  });

  test("allows only the packaged print preview beside the app entry", () => {
    const appUrl = "file:///Applications/EdgeEver.app/Contents/Resources/web/index.html";

    expect(isAllowedPrintPreviewUrl(
      "file:///Applications/EdgeEver.app/Contents/Resources/web/note-print.html?token=abc",
      appUrl,
    )).toBe(true);
    expect(isAllowedPrintPreviewUrl("file:///note-print.html?token=abc", appUrl)).toBe(false);
    expect(isAllowedPrintPreviewUrl(
      "file:///Applications/EdgeEver.app/Contents/Resources/web/mobile-edit.html",
      appUrl,
    )).toBe(false);
  });

  test("allows the same-origin print preview in desktop development", () => {
    const appUrl = "http://127.0.0.1:5173/";

    expect(isAllowedPrintPreviewUrl("http://127.0.0.1:5173/note-print.html?token=abc", appUrl)).toBe(true);
    expect(isAllowedPrintPreviewUrl("https://example.com/note-print.html", appUrl)).toBe(false);
    expect(isAllowedPrintPreviewUrl("http://127.0.0.1:5173/settings", appUrl)).toBe(false);
  });

  test("allows only the print preview on the private desktop origin", () => {
    const appUrl = "edgeever-app://app/index.html";

    expect(isAllowedPrintPreviewUrl("edgeever-app://app/note-print.html?token=abc", appUrl)).toBe(true);
    expect(isAllowedPrintPreviewUrl("edgeever-app://other/note-print.html", appUrl)).toBe(false);
    expect(isAllowedPrintPreviewUrl("edgeever-app://app/mobile-edit.html", appUrl)).toBe(false);
  });
});
