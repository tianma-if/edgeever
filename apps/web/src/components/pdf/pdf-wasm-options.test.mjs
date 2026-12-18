import { describe, expect, test } from "bun:test";
import {
  collectPageImageObjectIds,
  createPdfBinaryDataFactory,
  createPdfDocumentOptions,
  hasFailedPdfPageImages,
  resolvePdfWasmUrl,
} from "./pdf-wasm-options.ts";

describe("pdfjs wasm options and image decode helpers", () => {
  test("resolves wasmUrl with trailing slash for web subpaths and packaged desktop protocols", () => {
    expect(resolvePdfWasmUrl("/", "https://notes.example.com/share/abc")).toBe(
      "https://notes.example.com/pdfjs-wasm/",
    );
    expect(resolvePdfWasmUrl("./", "edgeever-app://app/index.html")).toBe(
      "edgeever-app://app/pdfjs-wasm/",
    );
    expect(resolvePdfWasmUrl("./", "file:///Applications/EdgeEver.app/Contents/Resources/web/index.html")).toBe(
      "file:///Applications/EdgeEver.app/Contents/Resources/web/pdfjs-wasm/",
    );
  });

  test("omits wasm options outside the browser even when another suite installed a window", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    try {
      Object.defineProperty(globalThis, "window", { value: undefined, configurable: true });
      expect(resolvePdfWasmUrl("/")).toBeUndefined();
      const plain = createPdfDocumentOptions({ data: new Uint8Array([1, 2]) });
      expect(plain).toEqual({ data: new Uint8Array([1, 2]) });
    } finally {
      if (previous) Object.defineProperty(globalThis, "window", previous);
      else delete globalThis.window;
    }
  });

  test("adds wasmUrl, useWorkerFetch: false, and BinaryDataFactory when wasmUrl is available", () => {
    const options = createPdfDocumentOptions({ url: "/api/v1/resources/res_1/blob" }, "https://notes.example.com/pdfjs-wasm/");
    expect(options.wasmUrl).toBe("https://notes.example.com/pdfjs-wasm/");
    expect(options.useWorkerFetch).toBe(false);
    expect(typeof options.BinaryDataFactory).toBe("function");
  });

  test("BinaryDataFactory fetches jbig2.wasm through fetchImpl on custom desktop schemes", async () => {
    const requested = [];
    const Factory = createPdfBinaryDataFactory(async (url) => {
      requested.push(url);
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([0, 97, 115, 109]).buffer,
      };
    });
    const factory = new Factory({ wasmUrl: "edgeever-app://app/pdfjs-wasm/" });
    const bytes = await factory.fetch({ kind: "wasmUrl", filename: "jbig2.wasm" });
    expect(requested).toEqual(["edgeever-app://app/pdfjs-wasm/jbig2.wasm"]);
    expect(bytes).toEqual(new Uint8Array([0, 97, 115, 109]));

    await expect(factory.fetch({ kind: "cMapUrl", filename: "test" })).rejects.toThrow("Unsupported");
  });

  test("detects failed image XObjects without blocking when images decode normally", async () => {
    const opList = {
      fnArray: [1, 85, 10, 85, 85],
      argsArray: [[], ["img_p0_1", 100, 100], [], ["g_d0_im1", 50, 50], ["img_p0_1", 100, 100]],
    };
    const ids = collectPageImageObjectIds(opList, 85);
    expect(ids).toEqual(["img_p0_1", "g_d0_im1"]);

    const okStore = new Map([["img_p0_1", { width: 100, height: 100 }]]);
    const okCommon = new Map([["g_d0_im1", { width: 50, height: 50 }]]);
    await expect(hasFailedPdfPageImages({ objs: okStore, commonObjs: okCommon }, ids)).resolves.toBe(false);

    const failedStore = new Map([["img_p0_1", null]]);
    await expect(hasFailedPdfPageImages({ objs: failedStore, commonObjs: okCommon }, ids)).resolves.toBe(true);

    const asyncFailedStore = {
      has: () => false,
      get: (_id, cb) => {
        cb?.(null);
        return null;
      },
    };
    await expect(hasFailedPdfPageImages({ objs: asyncFailedStore, commonObjs: okCommon }, ["img_async"])).resolves.toBe(true);
  });
});
