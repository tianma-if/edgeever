import type { ImportFile } from "@edgeever/shared/note-import/types";

/**
 * Stable resume identity for a Tolaria vault selection. The selected folder or
 * archive name is used instead of the per-task UUID so selecting the same vault
 * again reuses its import source and server-side idempotency mappings.
 */
export const tolariaResumeIdentity = (files: readonly ImportFile[], folderName?: string) => {
  const folder = folderName?.trim();
  // The display name alone can collide (two vaults named "Tolaria"). Bind the
  // identity to the selected paths and file metadata so different archives or
  // folders get different import sources.
  const fileIdentity = files
    .map(file => `${file.path}\0${file.file.size}`)
    .sort()
    .join("\0");
  if (folder) return `tolaria:v1:folder:${folder}\0${fileIdentity}`;
  if (files.length === 1) return `tolaria:v1:archive:${files[0]!.path.replace(/\.zip$/i, "")}\0${fileIdentity}`;
  return "";
};

/** Format a SHA-256 digest as a UUID accepted by the import API. */
export const stableImportId = async (identity: string) => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity)));
  digest[6] = (digest[6]! & 0x0f) | 0x50;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = Array.from(digest.subarray(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
