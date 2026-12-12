import { describe, expect, test } from "bun:test";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import {
  PDFJS_WASM_MINIMAL_FILES,
  PDFJS_WASM_SUBDIR,
  pdfjsWasmAssets,
  resolvePdfjsWasmSourceDir,
} from "./pdfjs-wasm.ts";

describe("pdfjs minimal wasm subset plugin", () => {
  test("resolves the minimal CCITT/JBIG2 decoder subset without openjpeg or qcms", () => {
    const wasmDir = resolvePdfjsWasmSourceDir();
    let totalBytes = 0;
    for (const filename of PDFJS_WASM_MINIMAL_FILES) {
      const fullPath = path.join(wasmDir, filename);
      expect(existsSync(fullPath)).toBe(true);
      totalBytes += statSync(fullPath).size;
    }
    expect(totalBytes).toBeLessThan(300 * 1024);
    expect(PDFJS_WASM_MINIMAL_FILES).not.toContain("openjpeg.wasm");
    expect(PDFJS_WASM_MINIMAL_FILES).not.toContain("qcms_bg.wasm");
  });

  test("emits only the minimal subset under pdfjs-wasm/ during bundle generation", () => {
    const plugin = pdfjsWasmAssets();
    const emitted = [];
    plugin.generateBundle.call({
      emitFile(item) {
        emitted.push(item);
      },
    });
    expect(emitted.map((item) => item.fileName)).toEqual(
      PDFJS_WASM_MINIMAL_FILES.map((file) => `${PDFJS_WASM_SUBDIR}/${file}`),
    );
    expect(emitted.every((item) => item.type === "asset" && item.source.byteLength > 0)).toBe(true);
  });

  test("serves allowlisted wasm files and passes through non-allowlisted paths in dev server", () => {
    const plugin = pdfjsWasmAssets();
    let handler;
    plugin.configureServer({
      middlewares: {
        use(fn) {
          handler = fn;
        },
      },
    });
    expect(handler).toBeDefined();

    let nextCalled = false;
    const headers = {};
    let body;
    const res = {
      statusCode: 0,
      setHeader(name, value) {
        headers[name] = value;
      },
      end(chunk) {
        body = chunk;
      },
    };
    handler({ method: "GET", url: "/pdfjs-wasm/jbig2.wasm?v=1" }, res, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(200);
    expect(headers["Content-Type"]).toBe("application/wasm");
    expect(body && body.byteLength).toBeGreaterThan(50_000);

    let skipped = false;
    handler({ method: "GET", url: "/pdfjs-wasm/openjpeg.wasm" }, res, () => {
      skipped = true;
    });
    expect(skipped).toBe(true);
  });
});
