import { sanitizeExportPathSegment } from "@edgeever/shared/backup-markdown";
import type { TableAttachment } from "@edgeever/shared";
import { Zip, ZipPassThrough } from "fflate";
import { resolveAttachmentTimestamp, type ResolvedAttachmentTimestamp } from "./table-attachment-time";

export const resolveZipAttachmentMtime = (
  item: TableAttachment,
  resolveTimestamp: (item: TableAttachment) => ResolvedAttachmentTimestamp | null = resolveAttachmentTimestamp,
): Date | undefined => {
  const resolved = resolveTimestamp(item);
  if (!resolved) return undefined;
  const epochMs = Date.parse(resolved.iso);
  if (!Number.isFinite(epochMs)) return undefined;
  const date = new Date(epochMs);
  const year = date.getFullYear();
  // ZIP DOS timestamps only encode years 1980..2099; out-of-range dates throw in fflate.
  if (year < 1980 || year > 2099) return undefined;
  return date;
};

export const uniqueZipAttachmentName = (filename: string, usedNames: Set<string>): string => {
  const safe = sanitizeExportPathSegment(filename || "attachment", "attachment");
  if (!usedNames.has(safe.toLocaleLowerCase())) {
    usedNames.add(safe.toLocaleLowerCase());
    return safe;
  }
  const match = safe.match(/^(.*?)(\.[a-z0-9]{1,12})$/i);
  const stem = match && match[1] ? match[1] : safe;
  const ext = match && match[1] ? match[2] : "";
  let suffix = 2;
  while (usedNames.has(`${stem} (${suffix})${ext}`.toLocaleLowerCase())) {
    suffix += 1;
  }
  const unique = `${stem} (${suffix})${ext}`;
  usedNames.add(unique.toLocaleLowerCase());
  return unique;
};

export const buildTableAttachmentsZipBlob = async ({
  items,
  readBlob,
  resolveTimestamp = resolveAttachmentTimestamp,
}: {
  items: readonly TableAttachment[];
  readBlob: (item: TableAttachment) => Promise<Blob>;
  resolveTimestamp?: (item: TableAttachment) => ResolvedAttachmentTimestamp | null;
}): Promise<Blob> => {
  const chunks: ArrayBuffer[] = [];
  let zipError: unknown = null;
  const zip = new Zip((error, data) => {
    if (error) {
      zipError = error;
      return;
    }
    chunks.push(new Uint8Array(data).buffer);
  });

  try {
    const usedNames = new Set<string>();
    for (const item of items) {
      const blob = await readBlob(item);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const entryName = uniqueZipAttachmentName(item.filename, usedNames);
      const entry = new ZipPassThrough(entryName);
      const mtime = resolveZipAttachmentMtime(item, resolveTimestamp);
      if (mtime) entry.mtime = mtime;
      zip.add(entry);
      if (zipError) throw zipError;
      entry.push(bytes, true);
      if (zipError) throw zipError;
    }
    zip.end();
    if (zipError) throw zipError;
    return new Blob(chunks, { type: "application/zip" });
  } finally {
    zip.terminate();
  }
};

export const downloadTableAttachmentsZip = (blob: Blob, fieldName: string) => {
  const safeBase = sanitizeExportPathSegment(fieldName.trim() || "attachments", "attachments");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${safeBase}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
};
