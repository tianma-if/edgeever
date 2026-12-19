import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { copyHtmlToClipboard, copyImageBlobToClipboard, copyImageUrlToClipboard, copyResourceToClipboard, copyTextToClipboard, installDesktopClipboardBridge } from "./clipboard.ts";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const originalClipboardItem = Object.getOwnPropertyDescriptor(globalThis, "ClipboardItem");
const originalURL = Object.getOwnPropertyDescriptor(globalThis, "URL");
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");

const restoreGlobal = (name, descriptor) => {
  if (descriptor) {
    Object.defineProperty(globalThis, name, descriptor);
  } else {
    delete globalThis[name];
  }
};

afterEach(() => {
  restoreGlobal("window", originalWindow);
  restoreGlobal("navigator", originalNavigator);
  restoreGlobal("document", originalDocument);
  restoreGlobal("ClipboardItem", originalClipboardItem);
  restoreGlobal("URL", originalURL);
  restoreGlobal("fetch", originalFetch);
});

describe("copyTextToClipboard", () => {
  test("uses the verified native clipboard bridge in the desktop app", async () => {
    const calls = [];
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyText: async (value) => {
          calls.push(value);
          return true;
        },
      },
    };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { writeText: () => { throw new Error("browser clipboard should not be used"); } } },
    });

    await expect(copyTextToClipboard("https://example.com/share/token")).resolves.toBe(true);
    expect(calls).toEqual(["https://example.com/share/token"]);
  });

  test("does not report success when native clipboard verification fails", async () => {
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyText: async () => false,
      },
    };

    await expect(copyTextToClipboard("new value")).resolves.toBe(false);
  });

  test("keeps the browser clipboard path outside the desktop app", async () => {
    const calls = [];
    globalThis.window = {};
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { writeText: async (value) => calls.push(value) } },
    });

    await expect(copyTextToClipboard("browser value")).resolves.toBe(true);
    expect(calls).toEqual(["browser value"]);
  });
});

describe("installDesktopClipboardBridge", () => {
  test("routes renderer clipboard writes through the desktop bridge", async () => {
    const calls = [];
    const browserWrites = [];
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyText: async (value) => {
          calls.push(["text", value]);
          return true;
        },
        copyHtml: async (html, plainText) => {
          calls.push(["html", html, plainText]);
          return true;
        },
      },
    };
    const clipboard = {
      writeText: async (value) => browserWrites.push(["writeText", value]),
      write: async (items) => browserWrites.push(["write", items]),
    };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard } });

    expect(installDesktopClipboardBridge()).toBe(true);
    expect(installDesktopClipboardBridge()).toBe(false);
    await clipboard.writeText("graph TD\n  A-->B");
    await clipboard.write([{
      types: ["text/plain", "text/html"],
      getType: async (type) => new Blob([type === "text/html" ? "<pre>A-->B</pre>" : "A-->B"], { type }),
    }]);

    expect(calls).toEqual([
      ["text", "graph TD\n  A-->B"],
      ["html", "<pre>A-->B</pre>", "A-->B"],
    ]);
    expect(browserWrites).toEqual([]);
  });

  test("rejects when the desktop clipboard bridge cannot verify the write", async () => {
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyText: async () => false,
      },
    };
    const clipboard = { writeText: async () => { throw new Error("browser clipboard should not be used"); } };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard } });

    expect(installDesktopClipboardBridge()).toBe(true);
    await expect(clipboard.writeText("source")).rejects.toThrow("Clipboard write failed");
  });

  test("leaves the browser clipboard alone outside the desktop app", () => {
    const writeText = async () => {};
    globalThis.window = {};
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { writeText } },
    });

    expect(installDesktopClipboardBridge()).toBe(false);
    expect(navigator.clipboard.writeText).toBe(writeText);
  });

  test("the desktop shell installs the bridge before the app renders", () => {
    const source = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");
    expect(source).toContain("installDesktopClipboardBridge()");
  });
});

describe("copyHtmlToClipboard", () => {
  test("uses the native rich clipboard bridge in the desktop app", async () => {
    const calls = [];
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyHtml: async (...values) => {
          calls.push(values);
          return true;
        },
      },
    };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { write: () => { throw new Error("browser clipboard should not be used"); } } },
    });

    await expect(copyHtmlToClipboard("<strong>Hello</strong>", "Hello")).resolves.toBeUndefined();
    expect(calls).toEqual([["<strong>Hello</strong>", "Hello"]]);
  });

  test("fails when native rich clipboard verification fails", async () => {
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyHtml: async () => false,
      },
    };

    await expect(copyHtmlToClipboard("<strong>Hello</strong>", "Hello")).rejects.toThrow(
      "Native rich clipboard verification failed",
    );
  });
});

const installClipboardItem = () => {
  globalThis.ClipboardItem = class {
    constructor(data) {
      this.data = data;
    }
  };
};

describe("copyImageBlobToClipboard", () => {
  test("finishes a failed JPEG conversion and releases the large canvas", async () => {
    for (const failure of ["context", "draw", "encode"]) {
      const revoked = [];
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => failure === "context" ? null : {
          drawImage() { if (failure === "draw") throw new Error("Canvas allocation failed"); },
        },
        toBlob() { throw new Error("PNG encoding failed"); },
      };
      const image = {
        naturalWidth: 1600,
        naturalHeight: 42000,
        set src(_value) { queueMicrotask(() => image.onload?.()); },
      };
      globalThis.window = {};
      installClipboardItem();
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: { clipboard: { write: async items => { await items[0].data["image/png"]; } } },
      });
      globalThis.document = { createElement: tag => tag === "img" ? image : canvas };
      globalThis.URL = { createObjectURL: () => "blob:large-jpeg", revokeObjectURL: url => revoked.push(url) };
      await expect(copyImageBlobToClipboard(new Blob([Uint8Array.from([1])], { type: "image/jpeg" }))).resolves.toBe(false);
      expect(canvas.width).toBe(0);
      expect(canvas.height).toBe(0);
      expect(revoked).toEqual(["blob:large-jpeg"]);
    }
  });

  test("uses the native image clipboard bridge in the desktop app", async () => {
    const calls = [];
    const png = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyImage: async (bytes) => {
          calls.push(bytes);
          return true;
        },
      },
    };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { write: () => { throw new Error("browser clipboard should not be used"); } } },
    });

    await expect(copyImageBlobToClipboard(png)).resolves.toBe(true);
    expect(calls).toEqual([new Uint8Array(await png.arrayBuffer())]);
  });

  test("does not report success when native image verification fails", async () => {
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyImage: async () => false,
      },
    };

    await expect(copyImageBlobToClipboard(new Blob([Uint8Array.from([1])], { type: "image/png" }))).resolves.toBe(false);
  });

  test("starts the browser image write during the click and converts jpeg inside the payload promise", async () => {
    const writes = [];
    const jpeg = new Blob([Uint8Array.from([1, 2, 3])], { type: "image/jpeg" });
    const png = new Blob([Uint8Array.from([9])], { type: "image/png" });
    globalThis.window = {};
    installClipboardItem();
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { write: async (items) => writes.push(items) } },
    });
    globalThis.document = {
      createElement: (tag) => {
        if (tag === "img") {
          const image = {
            naturalWidth: 1,
            naturalHeight: 1,
            set src(_value) {
              queueMicrotask(() => image.onload?.());
            },
          };
          return image;
        }
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage() {} }),
          toBlob: (callback) => callback(png),
        };
      },
    };
    globalThis.URL = {
      createObjectURL: () => "blob:image",
      revokeObjectURL() {},
    };

    const pending = copyImageBlobToClipboard(jpeg);
    expect(writes).toHaveLength(1);
    const payload = writes[0][0].data["image/png"];
    expect(payload).toBeInstanceOf(Promise);
    await expect(payload).resolves.toBe(png);
    await expect(pending).resolves.toBe(true);
  });

  test("starts the image-url write during the click, before the image response arrives", async () => {
    const writes = [];
    const jpeg = new Blob([Uint8Array.from([1, 2, 3])], { type: "image/jpeg" });
    const png = new Blob([Uint8Array.from([9])], { type: "image/png" });
    let resolveFetch = () => {};
    globalThis.window = {};
    installClipboardItem();
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { write: async (items) => writes.push(items) } },
    });
    globalThis.fetch = () => new Promise((resolve) => {
      resolveFetch = () => resolve({ ok: true, blob: async () => jpeg });
    });
    globalThis.document = {
      createElement: (tag) => {
        if (tag === "img") {
          const image = {
            naturalWidth: 1,
            naturalHeight: 1,
            set src(_value) {
              queueMicrotask(() => image.onload?.());
            },
          };
          return image;
        }
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage() {} }),
          toBlob: (callback) => callback(png),
        };
      },
    };
    globalThis.URL = {
      createObjectURL: () => "blob:image",
      revokeObjectURL() {},
    };

    const pending = copyImageUrlToClipboard("/api/v1/resources/res_image/blob");
    expect(writes).toHaveLength(1);
    const payload = writes[0][0].data["image/png"];
    expect(payload).toBeInstanceOf(Promise);
    resolveFetch();
    await expect(payload).resolves.toBe(png);
    await expect(pending).resolves.toBe(true);
  });

  test("returns false when the browser refuses the image write", async () => {
    globalThis.window = {};
    installClipboardItem();
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { write: async () => { throw new Error("NotAllowedError"); } } },
    });

    await expect(copyImageBlobToClipboard(new Blob([Uint8Array.from([1])], { type: "image/png" }))).resolves.toBe(false);
  });

  test("share image dialog surfaces the existing copy failure message", () => {
    const source = readFileSync(new URL("../components/dialogs/ShareNoteImageDialog.tsx", import.meta.url), "utf8");
    expect(source).toContain('t("editor.imageShare.copyFailed")');
    expect(source).toContain('role="alert"');
  });
});

describe("copyResourceToClipboard", () => {
  test("copies an image through the desktop image bridge", async () => {
    const calls = [];
    const png = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyImage: async (bytes) => {
          calls.push(bytes);
          return true;
        },
        copyFile: async () => {
          throw new Error("file clipboard should not be used for an image");
        },
      },
    };

    await expect(copyResourceToClipboard({
      filename: "portrait.png",
      asImage: true,
      load: async () => ({ ok: true, blob: async () => png }),
    })).resolves.toBe(true);
    expect(calls).toEqual([new Uint8Array(await png.arrayBuffer())]);
  });

  test("copies an attachment through the desktop file bridge", async () => {
    const calls = [];
    const pdf = new Blob([Uint8Array.from([7, 8, 9])], { type: "application/pdf" });
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyImage: async () => {
          throw new Error("image clipboard should not be used for an attachment");
        },
        copyFile: async (bytes, filename) => {
          calls.push([bytes, filename]);
          return true;
        },
      },
    };

    await expect(copyResourceToClipboard({
      filename: "notes/报告.pdf",
      asImage: false,
      load: async () => ({ ok: true, blob: async () => pdf }),
    })).resolves.toBe(true);
    expect(calls).toEqual([[new Uint8Array(await pdf.arrayBuffer()), "notes/报告.pdf"]]);
  });

  test("reports failure when the resource cannot be loaded", async () => {
    globalThis.window = {
      edgeeverDesktop: {
        isAvailable: true,
        copyImage: async () => true,
        copyFile: async () => true,
      },
    };

    await expect(copyResourceToClipboard({
      filename: "missing.pdf",
      asImage: false,
      load: async () => {
        throw new Error("Resource download failed");
      },
    })).resolves.toBe(false);
  });

  test("starts the browser image write during the click, before the response arrives", async () => {
    const writes = [];
    const png = new Blob([Uint8Array.from([9])], { type: "image/png" });
    let resolveLoad = () => {};
    globalThis.window = {};
    installClipboardItem();
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { write: async (items) => writes.push(items) } },
    });

    const pending = copyResourceToClipboard({
      filename: "portrait.jpg",
      asImage: true,
      load: () => new Promise((resolve) => {
        resolveLoad = () => resolve({ ok: true, blob: async () => png });
      }),
    });
    expect(writes).toHaveLength(1);
    const payload = writes[0][0].data["image/png"];
    expect(payload).toBeInstanceOf(Promise);
    resolveLoad();
    await expect(payload).resolves.toBe(png);
    await expect(pending).resolves.toBe(true);
  });

  test("does not pretend a browser can copy a non-image attachment", async () => {
    const writes = [];
    globalThis.window = {};
    installClipboardItem();
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { write: async (items) => writes.push(items) } },
    });

    await expect(copyResourceToClipboard({
      filename: "报告.pdf",
      asImage: false,
      load: async () => {
        throw new Error("should not fetch when the browser cannot hold the file");
      },
    })).resolves.toBe(false);
    expect(writes).toEqual([]);
  });

  test("the image and attachment menu copies instead of exporting", () => {
    const chrome = readFileSync(new URL("../components/editor/EditorPaneChrome.tsx", import.meta.url), "utf8");
    const editor = [
      readFileSync(new URL("../components/EditorPane.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("../components/editor/useEditorResourceHandlers.ts", import.meta.url), "utf8"),
    ].join("\n");
    expect(chrome).toContain("onCopy");
    expect(chrome).not.toContain("onSaveAs");
    expect(chrome).not.toContain("labels.saveAs");
    expect(editor).toContain("copyResourceToClipboard");
    expect(editor).toContain('t("editor.resourceActions.copy")');
    expect(editor).not.toContain("handleResourceSaveAs");
    expect(editor).not.toContain('editor.resourceActions.saveAs');
  });
});
