import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { MemoDetail, Notebook, Resource } from "@edgeever/shared";
import { sanitizeExportPathSegment, uniqueExportName, buildNotebookExportPaths, buildNoteMarkdown, getExportResourceExtension, replaceExportResourceUrl } from "@edgeever/shared/backup-markdown";
export { sanitizeExportPathSegment, uniqueExportName, buildNotebookExportPaths, buildNoteMarkdown, buildMarkdownFrontMatter, getExportResourceExtension, replaceExportResourceUrl } from "@edgeever/shared/backup-markdown";
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";

export type MarkdownExportProgress = {
  completed: number;
  total: number;
};

export type MarkdownExportPage = {
  memos: MemoDetail[];
  resources: Resource[];
  totalCount?: number;
  nextOffset: number | null;
  nextCursor?: string | null;
};

export type MarkdownExportSource = {
  listNotebooks: () => Promise<{ notebooks: Notebook[] }>;
  getPage: (offset: number, limit: number, cursor?: string) => Promise<MarkdownExportPage>;
  getResourceBlob: (resourceUrl: string) => Promise<Blob>;
};

export const EXPORT_PAGE_SIZE = 50;
const ZIP_MIME_TYPE = "application/zip";
const MAX_BUFFERED_ZIP_BYTES = 128 * 1024 * 1024;

export { MarkdownExportMemoryLimitError } from "./markdown-export-error";
import { MarkdownExportMemoryLimitError } from "./markdown-export-error";

type ExportSource = MarkdownExportSource | (Omit<MarkdownExportSource, "getResourceBlob"> & {
  resourceOrigin: string;
  getResourceResponse: (url: string) => Promise<Response>;
});

export const writeMarkdownExport = async (
  source: ExportSource,
  onProgress: ((progress: MarkdownExportProgress) => void) | undefined,
  signal: AbortSignal | undefined,
  writer: WritableStreamDefaultWriter<Uint8Array> | undefined,
) => {
  const { notebooks } = await source.listNotebooks();
  signal?.throwIfAborted();
  const notebookPaths = buildNotebookExportPaths(notebooks);
  const memoNamesByNotebook = new Map<string, Set<string>>();
  if ("getResourceResponse" in source) {
    for (const path of notebookPaths.values()) {
      const slash = path.lastIndexOf("/");
      const segment = path.slice(slash + 1);
      if (slash < 0 || !/\.(md|assets)$/i.test(segment)) continue;
      const parent = path.slice(0, slash);
      const used = memoNamesByNotebook.get(parent) ?? new Set<string>();
      used.add(segment.slice(0, segment.lastIndexOf(".")).toLocaleLowerCase());
      memoNamesByNotebook.set(parent, used);
    }
  }
  const chunks: ArrayBuffer[] = [];
  let totalBytes = 0;
  let entries = 0;
  const zip = new Zip((error, data) => {
    if (error) throw error;
    totalBytes += data.byteLength;
    if (!writer && totalBytes > MAX_BUFFERED_ZIP_BYTES) throw new MarkdownExportMemoryLimitError();
    if (totalBytes >= 0xffffffff) throw new RangeError("ZIP32 size exceeded");
    chunks.push(new Uint8Array(data).buffer);
  });
  const add = (file: ZipPassThrough | ZipDeflate) => {
    if (++entries >= 0xffff) throw new RangeError("ZIP32 entry count exceeded");
    zip.add(file);
  };
  const flush = async () => {
    signal?.throwIfAborted();
    if (!writer) return;
    for (const chunk of chunks) {
      await writer.write(new Uint8Array(chunk));
      signal?.throwIfAborted();
    }
    chunks.length = 0;
  };
  try {
    let offset = 0;
    let cursor: string | undefined;
    let completed = 0;
    let total = 0;

    while (true) {
      signal?.throwIfAborted();
      const page = await source.getPage(offset, EXPORT_PAGE_SIZE, cursor);
      signal?.throwIfAborted();
      total = page.totalCount ?? Math.max(total, completed + page.memos.length);
      onProgress?.({ completed, total });
      const resourcesByMemo = new Map<string, Resource[]>();

      for (const resource of page.resources) {
        const resources = resourcesByMemo.get(resource.memoId) ?? [];
        resources.push(resource);
        resourcesByMemo.set(resource.memoId, resources);
      }

      for (const memo of page.memos) {
        const notebookPath = notebookPaths.get(memo.notebookId) ?? "Unfiled";
        const usedMemoNames = memoNamesByNotebook.get(notebookPath) ?? new Set<string>();
        memoNamesByNotebook.set(notebookPath, usedMemoNames);
        const memoStem = uniqueExportName(
          sanitizeExportPathSegment(memo.title?.trim() || "Untitled note", "Untitled note"),
          usedMemoNames
        );
        const assetDirectory = `${memoStem}.assets`;
        const usedResourceNames = new Set<string>();
        let markdown = memo.contentMarkdown;

        for (const resource of resourcesByMemo.get(memo.id) ?? []) {
          const fallbackName = `${resource.kind}-${resource.id}.${getExportResourceExtension(resource)}`;
          const resourceName = uniqueExportName(
            sanitizeExportPathSegment(resource.filename || fallbackName, fallbackName),
            usedResourceNames,
            true
          );
          const relativePath = `${assetDirectory}/${resourceName}`;
          const file = new ZipPassThrough(`${notebookPath}/${relativePath}`);
          add(file);
          if ("getResourceResponse" in source) {
            markdown = markdown.replaceAll(new URL(resource.url, source.resourceOrigin).href, resource.url);
            const response = await source.getResourceResponse(resource.url);
            if (!response.body) throw new Error("Missing resource body");
            const reader = response.body.getReader();
            const digest = resource.sha256 ? sha256.create() : undefined;
            let size = 0;
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                size += value.byteLength;
                digest?.update(value);
                file.push(value);
                await flush();
              }
              if (size !== resource.byteSize) throw new Error("Incomplete resource");
              if (digest && bytesToHex(digest.digest()) !== resource.sha256?.toLowerCase()) throw new Error("Resource checksum mismatch");
              file.push(new Uint8Array(), true);
            } finally {
              await reader.cancel().catch(() => {});
            }
          } else {
            const blob = await source.getResourceBlob(resource.url);
            file.push(new Uint8Array(await blob.arrayBuffer()), true);
          }
          markdown = replaceExportResourceUrl(markdown, resource.url, relativePath, "resourceOrigin" in source ? source.resourceOrigin : undefined);
        }

        const markdownFile = new ZipDeflate(`${notebookPath}/${memoStem}.md`, { level: 6 });
        add(markdownFile);
        markdownFile.push(strToU8(buildNoteMarkdown(markdown, memo, notebookPath)), true);
        await flush();
        completed += 1;
        onProgress?.({ completed, total });
      }

      if (page.nextOffset === null) {
        break;
      }
      offset = page.nextOffset;
      cursor = page.nextCursor ?? undefined;
    }

    zip.end();
    await flush();
    return new Blob(chunks, { type: ZIP_MIME_TYPE });
  } finally {
    zip.terminate();
  }
};

export const createMarkdownExport = (
  source: MarkdownExportSource,
  onProgress?: (progress: MarkdownExportProgress) => void,
) => writeMarkdownExport(source, onProgress, undefined, undefined);

export const downloadMarkdownExport = (blob: Blob) => {
  const date = new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `edgeever-markdown-${date}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
};
