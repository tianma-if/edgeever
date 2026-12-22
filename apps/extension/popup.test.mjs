import { expect, test } from "bun:test";
import { captureCurrentPage } from "./src/popup";
import { testConnection } from "./src/extension";

const settings = { instanceUrl: "https://example.com", token: "token", notebookId: "" };

test("area selection requests permission in the click and starts the picker without capturing the page", async () => {
  const { startRegionClip } = await import("./src/popup");
  let insideClick = true;
  const messages = [];
  await withChrome({
    permissions: { request: async () => { expect(insideClick).toBe(true); return true; } },
    runtime: { sendMessage: async message => { messages.push(message); return { ok: true }; } },
  }, async () => {
    const starting = startRegionClip(settings);
    insideClick = false;
    await starting;
    expect(messages).toEqual([{ type: "startRegionClip" }]);
  });
});
async function withChrome(overrides, run) {
  const previous = globalThis.chrome;
  globalThis.chrome = { i18n: { getMessage: key => key }, ...overrides };
  try { await run(); } finally { globalThis.chrome = previous; }
}

test("popup requests instance permission synchronously within the click before capturing", async () => {
  let insideClick = false;
  let resolvePermission;
  let captures = 0;
  await withChrome({
    permissions: { request: ({ origins }) => {
      expect(insideClick).toBe(true);
      expect(origins).toEqual(["https://example.com/*"]);
      return new Promise(resolve => { resolvePermission = resolve; });
    } },
    runtime: { sendMessage: async message => {
      expect(message).toEqual({ type: "captureCurrentPage" }); captures++;
      return { ok: true, message: "saved" };
    } },
  }, async () => {
    insideClick = true;
    const saving = captureCurrentPage(settings, "clip");
    insideClick = false;
    expect(captures).toBe(0);
    resolvePermission(true);
    expect((await saving).message).toBe("saved");
    expect(captures).toBe(1);
  });
});

test("denied permission prevents popup capture", async () => {
  let captures = 0;
  await withChrome({ permissions: { request: async () => false }, runtime: { sendMessage: async () => { captures++; } } }, async () => {
    await expect(captureCurrentPage(settings, "clip")).rejects.toThrow("instancePermissionRequired");
    expect(captures).toBe(0);
  });
});

test("instance permission omits nonstandard ports while connection keeps the configured endpoint", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const instanceUrl of ["http://127.0.0.1:8787", "https://example.com:8443", "http://[::1]:8787"]) {
      let permissionGranted = false;
      await withChrome({ permissions: { request: async ({ origins }) => {
        const url = new URL(instanceUrl);
        expect(origins).toEqual([`${url.protocol}//${url.hostname}/*`]);
        permissionGranted = true;
        return true;
      } } }, async () => {
        globalThis.fetch = async (url, options) => {
          expect(permissionGranted).toBe(true);
          expect(url).toBe(`${instanceUrl}/api/v1/notebooks`);
          expect(options.headers.Authorization).toBe("Bearer token");
          return Response.json({ notebooks: [{ id: "inbox", name: "Inbox" }] });
        };
        expect(await testConnection({ ...settings, instanceUrl })).toEqual([{ id: "inbox", name: "Inbox" }]);
      });
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("missing configuration never requests permissions or capture", async () => {
  await withChrome({}, async () => {
    await expect(captureCurrentPage({ ...settings, token: "" }, "clip")).rejects.toThrow("completePluginConfiguration");
  });
});

test("popup retains background failures and localized success fallback", async () => {
  await withChrome({ permissions: { request: async () => true }, runtime: { sendMessage: async () => ({ ok: false, message: "Unreadable page" }) } }, async () => {
    await expect(captureCurrentPage(settings, "clip")).rejects.toThrow("Unreadable page");
    chrome.runtime.sendMessage = async () => ({ ok: true });
    expect((await captureCurrentPage(settings, "clip")).message).toBe("savedToEdgeEver");
  });
});

const withPopup = async (mode, run, options = {}) => {
  const { parseHTML } = await import("linkedom");
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const globals = { window, document: window.document, Node: window.Node, Element: window.Element, HTMLElement: window.HTMLElement, MutationObserver: window.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true };
  const originals = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  const { act, createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { Popup } = await import("./src/ui/popup.tsx");
  let root;
  let messageListener;
  try {
    await withChrome({
      storage: { local: { get: async () => settings } },
      permissions: { request: async () => true },
      runtime: {
        sendMessage: async message => message.type === "getCurrentPageCaptureMode" ? mode : options.saveResponse || { ok: true, message: "Saved selected content" },
        onMessage: {
          addListener: listener => { messageListener = listener; },
          removeListener: listener => { if (messageListener === listener) messageListener = null; },
        },
      },
    }, async () => {
      await act(async () => { root = createRoot(window.document.getElementById("root")); root.render(createElement(Popup)); });
      await run({
        document: window.document,
        click: async () => { await act(async () => window.document.getElementById("save").dispatchEvent(new window.Event("click", { bubbles: true }))); },
        update: async message => { await act(async () => { messageListener?.(message); }); },
      });
    });
  } finally {
    if (root) await act(async () => root.unmount());
    for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  }
};

for (const [access, label, hint] of [["login-required", "pageCaptureLoginRequired", "pageCaptureLoginHint"], ["content-restricted", "pageCaptureRestricted", "pageCaptureRestrictedHint"]]) {
  test(`React popup shows ${access} while retaining explicit selected-text capture`, async () => {
    await withPopup({ kind: "platform", platform: "BOSS", access }, async ({ document, click }) => {
      expect(document.getElementById("capture-context").dataset.kind).toBe(access);
      expect(document.getElementById("capture-context").getAttribute("aria-label")).toBe(`BOSS · ${label}`);
      expect(document.getElementById("capture-mode").textContent).toBe(label);
      expect(document.getElementById("status").textContent).toBe(hint);
      expect(document.getElementById("save").disabled).toBe(false);
      await click();
      expect(document.getElementById("status").textContent).toBe("Saved selected content");
      expect(document.getElementById("save").disabled).toBe(false);
    });
  });
}

test("React popup updates the status when background image archival finishes", async () => {
  const clip = { memoId: "memo_1", notebookId: "inbox", tags: ["web-clip"], instanceUrl: "https://other.test" };
  await withPopup({ kind: "page" }, async ({ document, click, update }) => {
    await click();
    expect(document.getElementById("status").textContent).toBe("savedImagesInBackground");
    await update({ type: "clipImagesUpdated", memoId: "memo_1", message: "platformSavedWithImages", embedded: 2, total: 2 });
    expect(document.getElementById("status").textContent).toBe("platformSavedWithImages");
  }, { saveResponse: { ok: true, message: "savedImagesInBackground", clip } });
});

test("React popup does not label an unknown page adapted from a platform name alone", async () => {
  await withPopup({ kind: "unknown", platform: "BOSS", access: "login-required" }, async ({ document }) => {
    expect(document.getElementById("capture-context").dataset.kind).toBe("generic");
    expect(document.getElementById("capture-mode").textContent).toBe("pageCaptureUnknown");
    expect(document.getElementById("status").textContent).toBe("");
  });
});

test("organizing a clip patches only the changed metadata on that memo", async () => {
  const { updateClip } = await import("./src/extension");
  const initial = { memoId: "memo/7", notebookId: "inbox", tags: ["web-clip", "old"] };
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([url, init.method, JSON.parse(init.body)]);
    return Response.json({ memo: initial });
  };
  try {
    await updateClip(settings, initial, "research", initial.tags);
    await updateClip(settings, initial, "inbox", ["web-clip", "new"]);
    await updateClip(settings, initial, "inbox", []);
    expect(calls).toEqual([{ notebookId: "research" }, { tags: ["web-clip", "new"] }, { tags: [] }]
      .map(body => ["https://example.com/api/v1/memos/memo%2F7", "PATCH", body]));
  } finally { globalThis.fetch = original; }
});

test("old settings keep page clipping and saved bookmarks stay primary", async () => {
  const { DEFAULT_SETTINGS, readSettings } = await import("./src/extension");
  expect(DEFAULT_SETTINGS.defaultCaptureMode).toBe("clip");
  expect(readSettings(settings)).toEqual({ ...settings, defaultCaptureMode: "clip" });
  expect(readSettings({ ...settings, defaultCaptureMode: "unknown" }).defaultCaptureMode).toBe("clip");
  const saved = { ...settings, defaultCaptureMode: "bookmark" };
  expect(readSettings(saved)).toEqual(saved);
});

test("bookmarks store only tab metadata and keep URL punctuation in a Markdown autolink", async () => {
  const { bookmarkMemo } = await import("./src/bookmark");
  const url = "https://example.org/a_(b)?q=1&n=2#section";
  expect(bookmarkMemo({ title: "  A\nB ", url })).toEqual({
    title: "A B", contentMarkdown: `<${url}>`, tags: ["web-clip", "bookmark"],
  });
  expect(bookmarkMemo({ url: "http://example.org/" }).title).toBe("http://example.org/");
  for (const url of [undefined, "chrome://settings", "edge://newtab", "file:///tmp/a", "https://"]) {
    expect(bookmarkMemo({ url })).toBeNull();
  }
});
