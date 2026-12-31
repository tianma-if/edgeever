import { describe, expect, test } from "bun:test";

const {
  openStandaloneMobileEditor,
  requiresRemoteMemoForStandaloneMobileEditor,
  shouldUseStandaloneMobileEditor,
} = await import("./mobile-editor.ts");

describe("standalone mobile editor handoff", () => {
  test("requires a server memo before opening the web mobile editor", () => {
    expect(shouldUseStandaloneMobileEditor({
      mobileViewport: true,
      desktopRuntime: false,
    })).toBe(true);
    expect(requiresRemoteMemoForStandaloneMobileEditor({
      mobileViewport: true,
      desktopRuntime: false,
    })).toBe(true);
  });

  test("keeps desktop and wide web creation on their repositories", () => {
    expect(shouldUseStandaloneMobileEditor({
      mobileViewport: false,
      desktopRuntime: false,
    })).toBe(false);
    expect(shouldUseStandaloneMobileEditor({
      mobileViewport: true,
      desktopRuntime: true,
    })).toBe(false);
    expect(requiresRemoteMemoForStandaloneMobileEditor({
      mobileViewport: false,
      desktopRuntime: false,
    })).toBe(false);
    expect(requiresRemoteMemoForStandaloneMobileEditor({
      mobileViewport: true,
      desktopRuntime: true,
    })).toBe(false);
  });

  test("never navigates the Electron desktop renderer to mobile-edit.html", () => {
    const previousWindow = globalThis.window;
    const previousSessionStorage = globalThis.sessionStorage;
    let href = "edgeever-app://app/index.html";
    let storageCalls = 0;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        edgeeverDesktop: { isAvailable: true },
        location: {
          get href() {
            return href;
          },
          set href(next) {
            href = next;
          },
        },
      },
    });
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        setItem: () => { storageCalls += 1; },
        removeItem: () => { storageCalls += 1; },
      },
    });
    try {
      openStandaloneMobileEditor("memo-123");
      expect(href).toBe("edgeever-app://app/index.html");
      expect(storageCalls).toBe(0);
    } finally {
      Object.defineProperty(globalThis, "window", { configurable: true, value: previousWindow });
      Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: previousSessionStorage });
    }
  });
});
