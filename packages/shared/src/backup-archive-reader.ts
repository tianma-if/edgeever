import { Reader, ZipReader, type CreateReadableOptions } from "@zip.js/zip.js/index-native.js";
import { BACKUP_TABLE_ROW_BATCH, type BackupTableRow, type JsonBackupNotebook } from "./backup";

const ZIP_ENTRY_CHUNK_BYTES = 1024 * 1024;
const strFromU8 = (value: Uint8Array) => new TextDecoder().decode(value);

export type EdgeEverZipImportErrorCode =
  | "invalidZip"
  | "missingManifest"
  | "unsupportedFormat"
  | "unsupportedVersion"
  | "invalidManifest"
  | "missingData"
  | "invalidData"
  | "incompleteData"
  | "incompleteResources";

export class EdgeEverZipImportError extends Error {
  code: EdgeEverZipImportErrorCode;

  constructor(code: EdgeEverZipImportErrorCode, cause?: unknown) {
    super(code, { cause });
    this.name = "EdgeEverZipImportError";
    this.code = code;
  }
}

export type ZipEntryConsumer = {
  write?: (chunk: Uint8Array) => void | Promise<void>;
  close?: () => void | Promise<void>;
};

const rejectInvalidZip = (error?: unknown): never => {
  if (error instanceof EdgeEverZipImportError) throw error;
  throw new EdgeEverZipImportError("invalidZip", error);
};

export class ArchiveRangeReader extends Reader<Blob> {
  constructor(private archive: Blob) { super(archive); this.size = archive.size; }
  override createReadable(options: CreateReadableOptions = {}) {
    return super.createReadable({ ...options, chunkSize: ZIP_ENTRY_CHUNK_BYTES });
  }
  override async readUint8Array(offset: number, length: number) {
    if (offset < 0 || length < 0 || !Number.isSafeInteger(offset + length)) return rejectInvalidZip();
    const chunks: Uint8Array[] = [];
    const end = Math.min(this.size, offset + length);
    for (let start = offset; start < end; start += ZIP_ENTRY_CHUNK_BYTES) {
      chunks.push(new Uint8Array(await this.archive.slice(start, Math.min(end, start + ZIP_ENTRY_CHUNK_BYTES)).arrayBuffer()));
    }
    return concatZipChunks(chunks, end - offset);
  }
}

export const streamZipEntries = async (
  blob: Blob,
  onEntry: (file: { name: string }) => ZipEntryConsumer | undefined,
  onInputProgress?: (completedBytes: number) => void,
) => {
  const reader = new ZipReader(new ArchiveRangeReader(blob), { useWebWorkers: false, checkCrc32: true, filenameValidation: "strict" });
  try {
    const entries = await reader.getEntries().catch(rejectInvalidZip);
    const seen = new Set<string>();
    const total = entries.reduce((count, entry) => count + entry.uncompressedSize, 0);
    let completed = 0;
    for (const entry of entries) {
      if (seen.has(entry.filename) || entry.encrypted) rejectInvalidZip();
      seen.add(entry.filename);
      const consumer = onEntry({ name: entry.filename });
      if (!consumer) continue;
      if (!entry.directory) {
        let consumerFailed = false;
        let consumerError: unknown;
        try {
          await entry.getData(new WritableStream<Uint8Array>({
            async write(chunk) {
              try {
                await consumer.write?.(chunk);
                completed += chunk.byteLength;
                onInputProgress?.(total ? Math.min(blob.size, completed / total * blob.size) : blob.size);
              } catch (error) {
                consumerFailed = true; consumerError = error; throw error;
              }
            },
          }), { checkCrc32: true });
        } catch (error) {
          if (consumerFailed) throw consumerError;
          rejectInvalidZip(error);
        }
      }
      await consumer.close?.();
    }
    onInputProgress?.(blob.size);
  } finally { await reader.close(); }
};

export const MAX_ZIP_METADATA_ENTRY_BYTES = 32 * 1024 * 1024;
export const MAX_ZIP_ENTRY_BYTES = 1024 * 1024 * 1024;
export const MAX_RESTORED_IMAGE_BYTES = 100 * 1024 * 1024;
// The server builds search projections only for current rows. Smaller requests
// keep that work proportional to payload size for wide long-text tables.
export const CURRENT_RESTORE_BATCH_BYTES = 256 * 1024;

export const memoEntry = /^memos\/[^/]+\.json$/;
export const revisionEntry = /^revisions\/[^/]+\/[^/]+\.json$/;
export const tableSnapshotEntry = /^tables\/[^/]+\/[^/]+\/snapshot\.json$/;
export const propertyHistoryEntry = /^tables\/[^/]+\/[^/]+\/history-\d{6}\.json$/;
const tableRowsEntry = /^(tables\/[^/]+\/[^/]+\/)\d{6}\.json$/;

export const isStructuredZipEntry = (path: string) => path === "manifest.json"
  || path === "notebooks.json"
  || path === "prompts.json"
  || path === "resource-folders.json"
  || path === "resource-library.json"
  || memoEntry.test(path) || revisionEntry.test(path) || tableSnapshotEntry.test(path) || tableRowsEntry.test(path) || propertyHistoryEntry.test(path);

export const parseTableRows = (bytes: Uint8Array): BackupTableRow[] => {
  try {
    const rows = JSON.parse(strFromU8(bytes)) as BackupTableRow[];
    if (!Array.isArray(rows) || !rows.length || rows.length > BACKUP_TABLE_ROW_BATCH || rows.some((row) =>
      !row || typeof row.id !== "string" || row.id.length < 1 || row.id.length > 80 || !Number.isSafeInteger(row.position) || row.position < 1 ||
      !row.cells || typeof row.cells !== "object" || Array.isArray(row.cells))) throw new Error("Invalid table row chunk");
    return rows;
  } catch (error) {
    throw new EdgeEverZipImportError("invalidData", error);
  }
};

const concatZipChunks = (chunks: Uint8Array[], total: number) => {
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
};

export type ArchiveDigestFactory = () => { update: (chunk: Uint8Array) => void; digest: () => string };

export const scanEdgeEverZip = async (blob: Blob, onProgress?: (percentage: number) => void, createDigest?: ArchiveDigestFactory) => {
  const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  const signatureValue = signature.length === 4
    ? signature[0] | (signature[1] << 8) | (signature[2] << 16) | (signature[3] << 24)
    : 0;
  if (signatureValue !== 0x04034b50 && signatureValue !== 0x06054b50) {
    throw new EdgeEverZipImportError("invalidZip");
  }
  const entrySizes = new Map<string, number>();
  const structuredEntries = new Map<string, Uint8Array>();
  const rowGroups = new Map<string, { paths: string[]; ids: Set<string>; positions: Set<number> }>();
  const digests = new Map<string, string>();
  let lastPercentage = -1;

  await streamZipEntries(blob, (file) => {
    if (entrySizes.has(file.name)) {
      throw new EdgeEverZipImportError("invalidZip", new Error(`Duplicate ZIP entry: ${file.name}`));
    }
    entrySizes.set(file.name, -1);
    const structured = isStructuredZipEntry(file.name);
    const rowGroup = tableRowsEntry.exec(file.name)?.[1];
    const digest = !structured ? createDigest?.() : undefined;
    const chunks: Uint8Array[] = [];
    let byteSize = 0;
    return {
      write(chunk) {
        byteSize += chunk.byteLength;
        const limit = structured ? MAX_ZIP_METADATA_ENTRY_BYTES : MAX_ZIP_ENTRY_BYTES;
        if (byteSize > limit) {
          throw new EdgeEverZipImportError(structured ? "invalidData" : "incompleteResources");
        }
        digest?.update(chunk);
        if (structured) {
          const copy = new Uint8Array(chunk.byteLength);
          copy.set(chunk);
          chunks.push(copy);
        }
      },
      close() {
        entrySizes.set(file.name, byteSize);
        if (rowGroup) {
          const group = rowGroups.get(rowGroup) ?? { paths: [], ids: new Set<string>(), positions: new Set<number>() };
          for (const { id, position } of parseTableRows(concatZipChunks(chunks, byteSize))) {
            if (group.ids.has(id) || group.positions.has(position)) {
              throw new EdgeEverZipImportError("invalidData");
            }
            group.ids.add(id);
            group.positions.add(position);
          }
          group.paths.push(file.name);
          rowGroups.set(rowGroup, group);
        } else if (structured) structuredEntries.set(file.name, concatZipChunks(chunks, byteSize));
        if (digest) digests.set(file.name, digest.digest());
      },
    };
  }, (completedBytes) => {
    const percentage = blob.size > 0 ? Math.min(100, Math.round((completedBytes / blob.size) * 100)) : 100;
    if (percentage !== lastPercentage) {
      lastPercentage = percentage;
      onProgress?.(percentage);
    }
  });

  return { entrySizes, structuredEntries, digests, rowGroups };
};

export const parseJsonEntry = (
  entries: Map<string, Uint8Array>,
  path: string,
  missingCode: EdgeEverZipImportErrorCode = "missingData",
) => {
  const data = entries.get(path);
  if (!data) throw new EdgeEverZipImportError(missingCode);
  try {
    return JSON.parse(strFromU8(data)) as unknown;
  } catch (error) {
    throw new EdgeEverZipImportError(path === "manifest.json" ? "invalidManifest" : "invalidData", error);
  }
};

export const sortNotebooksForRestore = (notebooks: JsonBackupNotebook[]) => {
  const byId = new Map(notebooks.map((notebook) => [notebook.id, notebook]));
  const depth = (notebook: JsonBackupNotebook, seen = new Set<string>()): number => {
    if (!notebook.parentId || !byId.has(notebook.parentId) || seen.has(notebook.id)) {
      return 0;
    }
    seen.add(notebook.id);
    return 1 + depth(byId.get(notebook.parentId)!, seen);
  };
  return [...notebooks].sort((left, right) => depth(left) - depth(right));
};
