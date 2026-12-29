import { getNotebookDescendantIds } from "@edgeever/shared";
import { isNativeDesktopRuntime } from "./runtime";
import { api, getConfiguredDesktopApiBaseUrl, type MarkdownExportPage } from "./api";
import type { MarkdownExportProgress } from "./markdown-export";

type SaveHandle = { createWritable: () => Promise<WritableStream<Uint8Array>> };

type SaveWindow = Window & {
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<SaveHandle>;
};

export const exportNotebookMarkdown = async (
  notebookId: string,
  signal: AbortSignal,
  onProgress: (progress: MarkdownExportProgress) => void,
  onSaving: () => void,
) => {
  signal.throwIfAborted();
  const picker = isNativeDesktopRuntime() ? undefined : (window as SaveWindow).showSaveFilePicker;
  const handle = await picker?.call(window, {
    suggestedName: `edgeever-markdown-${new Date().toISOString().slice(0, 10)}.zip`,
  }).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  });
  if (handle === null) return "cancelled";
  signal.throwIfAborted();
  const { downloadMarkdownExport, EXPORT_PAGE_SIZE } = await import("./markdown-export");
  const first = await api.getMarkdownExportPage(0, EXPORT_PAGE_SIZE, undefined, undefined, { notebookId, signal });
  const result = await exportNotebookMarkdownArchive({
    client: api, notebookId, first, signal, onProgress, onSaving, handle,
    resourceOrigin: getConfiguredDesktopApiBaseUrl() || window.location.origin,
  });
  if (!(result instanceof Blob)) return result;
  signal.throwIfAborted();
  downloadMarkdownExport(result);
  return "saved";
};

export const exportNotebookMarkdownArchive = async ({
  client, notebookId, first, signal, resourceOrigin, onProgress, onSaving, handle,
}: {
  client: Pick<typeof api, "listNotebooks" | "getMarkdownExportPage" | "getResourceResponse" | "getJsonBackupData">;
  notebookId: string;
  first: MarkdownExportPage;
  signal: AbortSignal;
  resourceOrigin: string;
  onProgress?: (progress: MarkdownExportProgress) => void;
  onSaving?: () => void;
  handle?: SaveHandle;
}) => {
  signal.throwIfAborted();
  if (first.notebookId !== notebookId || !first.version || first.totalCount === undefined) {
    return "unsupported";
  }
  if (first.totalCount === 0 && !first.memos.length) return "empty";
  const { writeMarkdownExport } = await import("./markdown-export");
  const { notebooks } = await client.listNotebooks(signal);
  signal.throwIfAborted();
  if (!notebooks.some((item) => item.id === notebookId)) throw new Error("Notebook unavailable");
  const scope = new Set(getNotebookDescendantIds(notebooks, notebookId));
  const seen = new Set<string>();
  const writer = (await handle?.createWritable())?.getWriter();
  try {
    const blob = await writeMarkdownExport({
      listNotebooks: async () => ({ notebooks: notebooks.filter((item) => scope.has(item.id)) }),
      resourceOrigin,
      getResourceResponse: (url) => client.getResourceResponse(url, { signal }),
      getPage: async (offset, limit, cursor) => {
        const page = offset ? await client.getMarkdownExportPage(offset, limit, undefined, cursor, { notebookId, signal }) : first;
        if (page.notebookId !== notebookId) throw new Error("Unsupported notebook export");
        for (const memo of page.memos) {
          if (!scope.has(memo.notebookId) || seen.has(memo.id)) throw new Error("Notebook contents changed");
          seen.add(memo.id);
        }
        if (page.nextOffset !== null && (!page.nextCursor || page.nextOffset <= offset)) throw new Error("Invalid continuation");
        return page;
      },
    }, onProgress, signal, writer);
    signal.throwIfAborted();
    await client.getJsonBackupData(first.version, { kind: "check" }, signal);
    signal.throwIfAborted();
    if (seen.size !== first.totalCount) throw new Error("Incomplete notebook export");
    if (!writer) return blob;
    onSaving?.();
    await writer.close();
    return "saved";
  } catch (error) {
    await writer?.abort().catch(() => {});
    throw error;
  } finally {
    writer?.releaseLock();
  }
};
