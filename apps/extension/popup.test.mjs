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
  window.document.oninput = null;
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

async function withClipEditor(onRequest, run) {
  const clip = { memoId: "memo_1", notebookId: "inbox", tags: ["web-clip"], instanceUrl: settings.instanceUrl };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!init.method) return Response.json({ notebooks: [{ id: "inbox", name: "Inbox" }, { id: "work", name: "Work" }] });
    return onRequest(url, init);
  };
  try {
    await withPopup({ kind: "page" }, async ({ document, click }) => {
      const { act } = await import("react");
      const { Event } = document.defaultView;
      const dispatch = async (element, type) => {
        await act(async () => { element.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })); });
      };
      await click();
      await run({
        document,
        selectNotebook: id => {
          const select = document.getElementById("clip-notebook");
          select.querySelector(`option[value="${id}"]`).selected = true;
          return dispatch(select, "change");
        },
        press: label => dispatch(document.querySelector(`[aria-label="${label}"]`), "click"),
        fill: (id, value) => {
          const input = document.getElementById(id);
          input.type = "text";
          input.setAttribute("value", value);
          return dispatch(input, "input");
        },
        submit: () => dispatch(document.querySelector("form"), "submit"),
      });
    }, { saveResponse: { ok: true, clip } });
  } finally { globalThis.fetch = original; }
}

test("the popup creates and selects a notebook but waits for Apply to move the clip", async () => {
  const calls = [];
  const notebook = { id: "nb_7", name: "Research" };
  await withClipEditor((url, init) => {
    const body = JSON.parse(init.body);
    calls.push([url, init.method, init.headers.Authorization, body]);
    return init.method === "POST" ? Response.json({ notebook }, { status: 201 }) : Response.json({ memo: body });
  }, async ({ document, press, fill, submit }) => {
    expect(document.getElementById("clip-notebook").value).toBe("inbox");
    expect(document.querySelector('[aria-label="newClipNotebook"]')).not.toBeNull();
    const apply = document.querySelector('button[type="submit"]');
    await fill("clip-tag", "pending");
    await press("newClipNotebook");
    expect(apply.disabled).toBe(true);
    await fill("clip-notebook-name", "  Research  ");
    await submit();
    expect(calls).toEqual([["https://example.com/api/v1/notebooks", "POST", "Bearer token", { name: "Research" }]]);
    const select = document.getElementById("clip-notebook");
    expect([...select.options].map(option => option.textContent)).toEqual(["Inbox", "Work", "Research"]);
    expect(select.value).toBe(notebook.id);
    expect(document.getElementById("clip-edit-status").textContent).toBe("clipNotebookCreated");
    expect(apply.disabled).toBe(false);
    await submit();
    expect(apply.disabled).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(["https://example.com/api/v1/memos/memo_1", "PATCH", "Bearer token", {
      notebookId: notebook.id, tags: ["web-clip", "pending"],
    }]);
  });
});

test("blank, oversized and cancelled notebook names never create a notebook or apply edits", async () => {
  let requests = 0;
  await withClipEditor(() => { requests++; }, async ({ document, press, fill, submit }) => {
    await press("newClipNotebook");
    const create = document.querySelector('button[type="submit"]');
    expect(create.textContent).toBe("createClipNotebook");
    for (const name of ["   ", "a".repeat(81)]) {
      await fill("clip-notebook-name", name);
      expect(create.disabled).toBe(true);
      await submit();
    }
    expect(document.getElementById("clip-edit-status").textContent).toBe("clipNotebookNameTooLong");
    await fill("clip-notebook-name", "a".repeat(80));
    expect(create.disabled).toBe(false);
    await press("cancelClipNotebook");
    expect(document.getElementById("clip-notebook").value).toBe("inbox");
    expect(requests).toBe(0);
  });
});

test("Escape cancels notebook creation without closing the popup or losing pending edits", async () => {
  const { act } = await import("react");
  let requests = 0;
  await withClipEditor(() => { requests++; }, async ({ document, selectNotebook, press, fill }) => {
    await selectNotebook("work");
    await fill("clip-tag", "draft");
    await press("newClipNotebook");
    await fill("clip-notebook-name", "Research");
    const escape = new document.defaultView.Event("keydown", { bubbles: true, cancelable: true });
    escape.key = "Escape";
    await act(async () => { document.getElementById("clip-notebook-name").dispatchEvent(escape); });
    expect(escape.defaultPrevented).toBe(true);
    expect(document.getElementById("clip-notebook-name")).toBeNull();
    expect(document.getElementById("clip-notebook").value).toBe("work");
    expect(document.getElementById("clip-tag").value).toBe("draft");
    expect(requests).toBe(0);
  });
});

test("a failed request leaves the notebook name ready to retry", async () => {
  let attempts = 0;
  await withClipEditor(() => {
    if (++attempts === 1) throw new TypeError("Failed to fetch");
    return Response.json({ notebook: { id: "nb_7", name: "Research" } }, { status: 201 });
  }, async ({ document, press, fill, submit }) => {
    await press("newClipNotebook");
    await fill("clip-notebook-name", "Research");
    await submit();
    expect(document.getElementById("clip-edit-status").textContent).toBe("Failed to fetch");
    expect(document.getElementById("clip-notebook-name").value).toBe("Research");
    await submit();
    expect(document.getElementById("clip-notebook").value).toBe("nb_7");
    expect(document.querySelector('button[type="submit"]').disabled).toBe(false);
    expect(attempts).toBe(2);
  });
});

test("a denied notebook creation keeps pending edits and ignores repeat submissions", async () => {
  const { act } = await import("react");
  const { promise, resolve } = Promise.withResolvers();
  const message = "Missing required scope: write:notebooks";
  const methods = [];
  await withClipEditor((url, init) => {
    methods.push(init.method);
    return promise;
  }, async ({ document, selectNotebook, press, fill, submit }) => {
    await selectNotebook("work");
    await fill("clip-tag", "draft");
    await press("newClipNotebook");
    await fill("clip-notebook-name", "Research");
    await submit();
    await submit();
    expect(methods).toEqual(["POST"]);
    await act(async () => { resolve(Response.json({ error: { code: "forbidden", message } }, { status: 403 })); });
    expect(document.getElementById("clip-edit-status").textContent).toBe(message);
    expect(document.getElementById("clip-notebook-name").value).toBe("Research");
    await press("cancelClipNotebook");
    expect(document.getElementById("clip-notebook").value).toBe("work");
    expect(document.getElementById("clip-tag").value).toBe("draft");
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

test("linkCardMemo formats an EdgeEver rich bookmark card and safely encodes parentheses in URLs", async () => {
  const { linkCardMemo } = await import("./src/bookmark");
  const card = linkCardMemo({
    title: "  React [Docs] \n Hook ",
    url: "https://example.org/a_(b)?q=1&n=2#section",
  });
  expect(card).toEqual({
    title: "React [Docs] Hook",
    contentMarkdown: '[React \\[Docs\\] Hook](https://example.org/a_%28b%29?q=1&n=2#section "edgeever-bookmark-card")',
    tags: ["web-clip", "bookmark"],
  });
});

test("popup switches secondary action between saveLinkOnly and saveToBookmarkTable and renders BookmarkRowEditor", async () => {
  const { parseHTML } = await import("linkedom");
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  window.document.oninput = null;
  const globals = {
    window,
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    MutationObserver: window.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });

  const { act, createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { Popup } = await import("./src/ui/popup.tsx");
  let root;
  const sentMessages = [];
  try {
    // 1. Default mode: disabled bookmark table -> shows saveLinkOnly
    await withChrome({
      storage: { local: { get: async () => settings } },
      permissions: { request: async () => true },
      runtime: {
        getManifest: () => ({ background: { service_worker: "assets/background.js" } }),
        sendMessage: async (msg) => msg.type === "getCurrentPageCaptureMode" ? { kind: "page" } : { ok: true },
        onMessage: { addListener: () => {}, removeListener: () => {} },
      },
    }, async () => {
      await act(async () => {
        root = createRoot(window.document.getElementById("root"));
        root.render(createElement(Popup));
      });
      expect(window.document.getElementById("save-bookmark").textContent).toBe("saveLinkOnly");
      await act(async () => root.unmount());
      root = null;
    });

    // 2. Enabled bookmark table mode -> shows saveToBookmarkTable and mounts BookmarkRowEditor after save
    await withChrome({
      storage: {
        local: {
          get: async (query) => query === "bookmarkTableSettings"
            ? {
                bookmarkTableSettings: {
                  enabled: true,
                  tableMemoId: "memo_bm_table",
                  notebookId: "inbox",
                  browserSyncEnabled: true,
                  cloudAiEnabled: false,
                },
              }
            : settings,
        },
      },
      permissions: { request: async () => true },
      runtime: {
        getManifest: () => ({ background: { service_worker: "assets/background.js" } }),
        sendMessage: async (msg) => {
          sentMessages.push(msg);
          if (msg.type === "getCurrentPageCaptureMode") return { kind: "page" };
          if (msg.type === "saveBookmark") {
            return {
              ok: true,
              message: "savedToBookmarkTableToast",
              bookmarkRow: {
                kind: "bookmark-table-row",
                tableMemoId: "memo_bm_table",
                notebookId: "inbox",
                recordId: "bm_row_1",
                title: "EdgeEver Docs",
                url: "https://edgeever.org/docs",
                categoryKey: "docs",
                summary: "",
                instanceUrl: settings.instanceUrl,
                isNew: true,
              },
            };
          }
          return { ok: true };
        },
        onMessage: { addListener: () => {}, removeListener: () => {} },
      },
    }, async () => {
      await act(async () => {
        root = createRoot(window.document.getElementById("root"));
        root.render(createElement(Popup));
      });
      const saveBmBtn = window.document.getElementById("save-bookmark");
      expect(saveBmBtn.textContent).toBe("saveToBookmarkTable");

      await act(async () => {
        saveBmBtn.dispatchEvent(new window.Event("click", { bubbles: true }));
      });
      expect(window.document.getElementById("bookmark-row-category").value).toBe("docs");

      // Edit category and submit row update
      const catSelect = window.document.getElementById("bookmark-row-category");
      catSelect.querySelector('option[value="ai"]').selected = true;
      await act(async () => {
        catSelect.dispatchEvent(new window.Event("change", { bubbles: true }));
      });
      await act(async () => {
        window.document.querySelector("form").dispatchEvent(
          new window.Event("submit", { bubbles: true, cancelable: true }),
        );
      });
      expect(sentMessages.at(-1)).toEqual({
        type: "updateBookmarkTableRow",
        tableMemoId: "memo_bm_table",
        recordId: "bm_row_1",
        categoryKey: "ai",
        summary: "",
      });
    });
  } finally {
    if (root) await act(async () => root.unmount());
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
