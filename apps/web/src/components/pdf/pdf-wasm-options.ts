import type { PDFPageProxy } from "pdfjs-dist";
import type { DocumentInitParameters } from "pdfjs-dist/types/src/display/api";
import type { PdfDocumentSource } from "./pdf-document-source";

export const PDFJS_WASM_DIR = "pdfjs-wasm/";

export const resolvePdfWasmUrl = (
  baseUrl: string = import.meta.env?.BASE_URL || "/",
  locationHref: string | undefined = typeof window === "undefined" ? undefined : window.location?.href,
): string | undefined => {
  if (!locationHref) return undefined;
  try {
    const resolvedBase = new URL(baseUrl || "/", locationHref);
    return new URL(PDFJS_WASM_DIR, resolvedBase).href;
  } catch {
    return undefined;
  }
};

const readBinaryWithXhr = (url: string) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("GET", url, true);
    request.responseType = "arraybuffer";
    request.onload = () => {
      if ((request.status === 200 || request.status === 0) && request.response instanceof ArrayBuffer) {
        resolve(new Uint8Array(request.response));
        return;
      }
      reject(new Error(`Unable to load wasm data at: ${url} (${request.status})`));
    };
    request.onerror = () => reject(new Error(`Unable to load wasm data at: ${url}`));
    request.send();
  });

export type PdfBinaryFetch = (input: string) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}>;

/**
 * Fetches PDF.js auxiliary WASM decoders via Fetch API even on Electron's
 * `edgeever-app://` scheme, avoiding PDF.js's HTTP(S)-only `isValidFetchUrl`
 * fallback to XHR.
 */
export const createPdfBinaryDataFactory = (
  fetchImpl: PdfBinaryFetch | undefined = typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : undefined,
) =>
  class PdfBinaryDataFactory {
    readonly wasmUrl: string | null;

    constructor(options: { wasmUrl?: string | null } = {}) {
      this.wasmUrl = options.wasmUrl ?? null;
    }

    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
      if (kind !== "wasmUrl") {
        throw new Error(`Unsupported PDF binary data kind: ${kind}`);
      }
      if (!this.wasmUrl) {
        throw new Error("Ensure that the `wasmUrl` API parameter is provided.");
      }
      const url = `${this.wasmUrl}${filename}`;
      if (!url.startsWith("file:") && fetchImpl) {
        const response = await fetchImpl(url);
        if (!response.ok) {
          throw new Error(`Unable to load wasm data at: ${url} (${response.status})`);
        }
        return new Uint8Array(await response.arrayBuffer());
      }
      return readBinaryWithXhr(url);
    }
  };

const DefaultPdfBinaryDataFactory = createPdfBinaryDataFactory();

export const createPdfDocumentOptions = (
  source: PdfDocumentSource,
  wasmUrl: string | undefined = resolvePdfWasmUrl(),
): DocumentInitParameters =>
  wasmUrl
    ? {
        ...source,
        wasmUrl,
        useWorkerFetch: false,
        BinaryDataFactory: DefaultPdfBinaryDataFactory,
      }
    : source;

export type PdfOperatorListLike = {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
};

export const collectPageImageObjectIds = (
  operatorList: PdfOperatorListLike,
  paintImageXObjectOp: number,
): string[] => {
  const seen = new Set<string>();
  for (let index = 0; index < operatorList.fnArray.length; index += 1) {
    if (operatorList.fnArray[index] !== paintImageXObjectOp) continue;
    const args = operatorList.argsArray[index];
    const objId = Array.isArray(args) ? args[0] : undefined;
    if (typeof objId === "string" && objId) seen.add(objId);
  }
  return [...seen];
};

export type PdfObjectStoreLike = {
  has: (objId: string) => boolean;
  get: (objId: string, callback?: (data: unknown) => void) => unknown;
};

export type PdfPageObjectsLike = Pick<PDFPageProxy, "objs" | "commonObjs"> | {
  objs: PdfObjectStoreLike;
  commonObjs: PdfObjectStoreLike;
};

export const hasFailedPdfPageImages = async (
  page: PdfPageObjectsLike,
  imageObjectIds: string[],
): Promise<boolean> => {
  for (const objId of imageObjectIds) {
    const store = objId.startsWith("g_") ? page.commonObjs : page.objs;
    if (store.has(objId)) {
      if (store.get(objId) == null) return true;
      continue;
    }
    const resolved = await new Promise<unknown>((resolve) => {
      store.get(objId, resolve);
    });
    if (resolved == null) return true;
  }
  return false;
};
