import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";

export const PDFJS_WASM_SUBDIR = "pdfjs-wasm";

export const PDFJS_WASM_MINIMAL_FILES = [
  "jbig2.wasm",
  "jbig2_nowasm_fallback.js",
  "LICENSE_JBIG2",
  "LICENSE_PDFJS_JBIG2",
] as const;

const PDFJS_WASM_ALLOWED_FILES = new Set<string>(PDFJS_WASM_MINIMAL_FILES);

const contentTypeForFile = (filename: string) => {
  if (filename.endsWith(".wasm")) return "application/wasm";
  if (filename.endsWith(".js")) return "text/javascript; charset=utf-8";
  return "text/plain; charset=utf-8";
};

export const resolvePdfjsWasmSourceDir = (
  requireImpl: { resolve: (id: string) => string } = createRequire(import.meta.url),
) => {
  const pkgJsonPath = requireImpl.resolve("pdfjs-dist/package.json");
  const wasmDir = path.join(path.dirname(pkgJsonPath), "wasm");
  if (!existsSync(wasmDir)) {
    throw new Error(`Missing pdfjs-dist wasm directory at ${wasmDir}`);
  }
  return wasmDir;
};

/**
 * Emits only the minimal CCITT/JBIG2 decoder subset (~258 KiB raw) instead of
 * bundling OpenJPEG/QCMS/QuickJS (~1.47 MiB), keeping installer overhead < 0.1 MiB.
 */
export function pdfjsWasmAssets(options: { sourceDir?: string } = {}): Plugin {
  const resolveDir = () => options.sourceDir ?? resolvePdfjsWasmSourceDir();
  return {
    name: "edgeever-pdfjs-wasm-assets",
    generateBundle() {
      const wasmDir = resolveDir();
      for (const filename of PDFJS_WASM_MINIMAL_FILES) {
        this.emitFile({
          type: "asset",
          fileName: `${PDFJS_WASM_SUBDIR}/${filename}`,
          source: readFileSync(path.join(wasmDir, filename)),
        });
      }
    },
    configureServer(server) {
      const prefix = `/${PDFJS_WASM_SUBDIR}/`;
      server.middlewares.use((request, response, next) => {
        if (request.method !== "GET" && request.method !== "HEAD") {
          next();
          return;
        }
        const pathname = request.url?.split("?")[0] ?? "";
        if (!pathname.startsWith(prefix)) {
          next();
          return;
        }
        const filename = pathname.slice(prefix.length);
        if (!PDFJS_WASM_ALLOWED_FILES.has(filename)) {
          next();
          return;
        }
        try {
          const content = readFileSync(path.join(resolveDir(), filename));
          response.statusCode = 200;
          response.setHeader("Content-Type", contentTypeForFile(filename));
          response.setHeader("Content-Length", String(content.byteLength));
          response.setHeader("Cache-Control", "no-store");
          if (request.method === "HEAD") {
            response.end();
            return;
          }
          response.end(content);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
