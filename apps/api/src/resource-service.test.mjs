import { describe, expect, test } from "bun:test";
import {
  MAX_ATTACHMENT_UPLOAD_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
  contentDispositionAttachment,
  getRequestedResourceFilename,
  inferImageExtension,
  mapResourceListItem,
  matchesResourceUploadIdentity,
  normalizeFilename,
  normalizeRequestedResourceId,
  replaceResourceContent,
  validateAttachmentUpload,
  validateImageUpload,
} from "./resource-service.ts";

const resourceRow = {
  id: "res_1",
  workspace_id: "ws_1",
  folder_id: "rf_root_ws_1",
  memo_id: "memo_1",
  original_memo_id: null,
  bucket_name: "resources",
  object_key: "workspaces/ws/memos/memo_1/res_1",
  storage_config_id: "builtin",
  kind: "image",
  asset_category: "image",
  mime_type: "image/png",
  filename: "diagram.png",
  name_key: "diagram.png",
  byte_size: 128,
  sha256: "checksum",
  width: 640,
  height: 480,
  revision: 1,
  created_at: "2026-08-08T00:00:00.000Z",
  updated_at: "2026-08-08T01:00:00.000Z",
  memo_title: "Architecture",
  memo_excerpt: "System overview",
  memo_is_deleted: 0,
};

describe("resource service contracts", () => {
  test("maps storage-only fields out of public resource responses", () => {
    expect(mapResourceListItem(resourceRow)).toEqual({
      id: "res_1",
      workspaceId: "ws_1",
      folderId: "rf_root_ws_1",
      memoId: "memo_1",
      originalMemoId: null,
      kind: "image",
      assetCategory: "image",
      mimeType: "image/png",
      filename: "diagram.png",
      byteSize: 128,
      sha256: "checksum",
      width: 640,
      height: 480,
      revision: 1,
      createdAt: "2026-08-08T00:00:00.000Z",
      updatedAt: "2026-08-08T01:00:00.000Z",
      url: "/api/v1/resources/res_1/blob",
      editable: false,
      memoTitle: "Architecture",
      memoExcerpt: "System overview",
      memoDeleted: false,
    });
  });

  test("normalizes filenames and keeps UTF-8 download names", () => {
    expect(normalizeFilename("  reports/季度\u0000.pdf  ")).toBe("reports-季度.pdf");
    const disposition = contentDispositionAttachment("季度报告 (最终版)'*.pdf");
    expect(disposition).toBe(
      "attachment; filename=\"download.pdf\"; filename*=UTF-8''%E5%AD%A3%E5%BA%A6%E6%8A%A5%E5%91%8A%20%28%E6%9C%80%E7%BB%88%E7%89%88%29%27%2A.pdf",
    );
    expect(new Headers({ "Content-Disposition": disposition }).get("Content-Disposition")).toBe(disposition);
    expect(contentDispositionAttachment("résumé.pdf")).toContain('filename="resume.pdf"');
  });

  test("infers normalized image extensions", () => {
    expect(inferImageExtension("photo.JPEG", "application/octet-stream")).toBe(".jpg");
    expect(inferImageExtension("photo", "image/avif")).toBe(".avif");
    expect(inferImageExtension("diagram.SVG", "image/svg+xml")).toBe(".svg");
  });

  test("enforces upload type and size boundaries", () => {
    expect(() => validateImageUpload("image/png", MAX_IMAGE_UPLOAD_BYTES)).not.toThrow();
    expect(() => validateAttachmentUpload(MAX_ATTACHMENT_UPLOAD_BYTES)).not.toThrow();
    expect(() => validateImageUpload("image/svg+xml", 128)).not.toThrow();
    expect(() => validateImageUpload("text/html", 128)).toThrow();
    expect(() => validateAttachmentUpload(MAX_ATTACHMENT_UPLOAD_BYTES + 1)).toThrow();
  });

  test("replaces bytes through a conditional object-pointer swap", async () => {
    let current = { ...resourceRow, kind: "attachment", mime_type: "application/octet-stream" };
    const stored = [];
    const deleted = [];
    const database = {
      prepare(sql) {
        const statement = {
          bind(...values) {
            return {
              first: async () => {
                if (sql.includes("object_storage_configs")) return {
                  id: "builtin", provider: "builtin", display_name: "Builtin", endpoint: null,
                  region: null, bucket: null, access_key_id: null, secret_access_key_encrypted: null,
                  force_path_style: 0, object_prefix: "", is_active: 1,
                };
                if (sql.startsWith("UPDATE resources") && current.sha256 === values[9]) {
                  current = {
                    ...current,
                    object_key: values[0],
                    mime_type: values[1],
                    asset_category: values[2],
                    filename: values[3] ?? current.filename,
                    name_key: values[4],
                    byte_size: values[5],
                    sha256: values[6],
                    width: null,
                    height: null,
                    revision: current.revision + 1,
                    updated_at: values[7],
                  };
                  return current;
                }
                if (sql.startsWith("UPDATE resources")) return null;
                if (sql.includes("FROM resources")) return current;
                return null;
              },
              all: async () => {
                if (sql.includes("FROM memo_resource_references")) {
                  return { success: true, results: [], meta: {} };
                }
                return { success: true, results: [], meta: {} };
              },
              run: async () => ({ success: true, results: [], meta: {} }),
            };
          },
          first: async () => null,
          run: async () => ({ success: true, results: [], meta: {} }),
        };
        return statement;
      },
    };
    const context = {
      get: () => ({ workspaceId: "ws_1" }),
      env: {
        storage: {
          db: database,
          resources: {
            put: async (key, bytes) => stored.push({ key, bytes }),
            delete: async (key) => deleted.push(key),
          },
        },
      },
    };

    const updated = await replaceResourceContent(context, {
      resourceId: "res_1",
      expectedContentHash: "checksum",
      filename: "drawing.excalidraw",
      mimeType: "application/vnd.excalidraw+json",
      bytes: new TextEncoder().encode("scene"),
      actor: { actorType: "agent", actorId: "token_1" },
    });

    expect(updated).toMatchObject({
      id: "res_1",
      filename: "drawing.excalidraw",
      mimeType: "application/vnd.excalidraw+json",
      byteSize: 5,
    });
    expect(stored).toHaveLength(1);
    expect(stored[0].key).not.toBe(resourceRow.object_key);
    expect(deleted).toEqual([resourceRow.object_key]);

    await expect(replaceResourceContent(context, {
      resourceId: "res_1",
      expectedContentHash: "stale",
      filename: "drawing.excalidraw",
      mimeType: "application/vnd.excalidraw+json",
      bytes: new TextEncoder().encode("other"),
      actor: { actorType: "agent", actorId: "token_1" },
    })).rejects.toMatchObject({ code: "resource_conflict", status: 409 });
    expect(stored).toHaveLength(1);
  });

  test("validates client upload ids and matches original upload identity", () => {
    expect(normalizeRequestedResourceId(" res_upload-1 ")).toBe("res_upload-1");
    expect(normalizeRequestedResourceId("  ")).toBeUndefined();
    expect(() => normalizeRequestedResourceId("upload_1")).toThrow();
    expect(getRequestedResourceFilename(
      JSON.stringify({ requestedFilename: "report.pdf", originalFilename: "report (2).pdf" }),
      "report (2).pdf",
    )).toBe("report.pdf");
    const existing = {
      ...resourceRow,
      metadata_json: JSON.stringify({ requestedFilename: "report.png" }),
    };
    const identity = {
      workspaceId: "ws_1",
      folderId: "rf_root_ws_1",
      memoId: "memo_1",
      kind: "image",
      mimeType: "image/png",
      byteSize: 128,
      filename: "report.png",
    };
    expect(matchesResourceUploadIdentity(existing, identity)).toBe(true);
    expect(matchesResourceUploadIdentity(existing, { ...identity, filename: "other.png" })).toBe(false);
    expect(matchesResourceUploadIdentity(existing, { ...identity, byteSize: 129 })).toBe(false);
  });
});
