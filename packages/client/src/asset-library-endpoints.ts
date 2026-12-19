import type {
  AssetSearchHitsResponse,
  ResourceContent,
  ResourceFolder,
  ResourceFolderBreadcrumbItem,
  ResourceFolderItemsResponse,
  ResourceFolderTreeItem,
  ResourceLibraryResponse,
} from "@edgeever/shared";
import type { createRequestTransport } from "./request-transport";
import type { createResourceTransfer, ResourceResponse } from "./resource-transfer";

export const createAssetLibraryEndpoints = (
  transport: ReturnType<typeof createRequestTransport>,
  resources: ReturnType<typeof createResourceTransfer>,
) => {
  const { request, send, throwRequestError } = transport;

  return {
    listAssetLibrary: (options: {
      category?: "image" | "document" | "other" | null;
      folderId?: string | null;
      query?: string | null;
      cursor?: string | null;
      limit?: number;
    } = {}) => {
      const search = new URLSearchParams();
      if (options.category) search.set("category", options.category);
      if (options.folderId) search.set("folderId", options.folderId);
      if (options.query?.trim()) search.set("query", options.query.trim());
      if (options.cursor) search.set("cursor", options.cursor);
      if (options.limit) search.set("limit", String(options.limit));
      return request<ResourceLibraryResponse>(`/api/v1/assets${search.size ? `?${search}` : ""}`);
    },

    getResource: (resourceId: string) =>
      request<ResourceResponse>(`/api/v1/resources/${encodeURIComponent(resourceId)}/detail`),

    listResourceFolderTree: () => request<{ folders: ResourceFolderTreeItem[] }>("/api/v1/assets/tree"),

    getResourceFolderBreadcrumb: (folderId: string) =>
      request<{ breadcrumb: ResourceFolderBreadcrumbItem[] }>(
        `/api/v1/assets/folders/${encodeURIComponent(folderId)}/breadcrumb`,
      ),

    listResourceFolderItems: (folderId: string, options: {
      category?: "image" | "document" | "other" | null;
      query?: string | null;
      cursor?: string | null;
      limit?: number;
    } = {}) => {
      const search = new URLSearchParams();
      if (options.category) search.set("category", options.category);
      if (options.query?.trim()) search.set("query", options.query.trim());
      if (options.cursor) search.set("cursor", options.cursor);
      if (options.limit) search.set("limit", String(options.limit));
      return request<ResourceFolderItemsResponse>(
        `/api/v1/assets/folders/${encodeURIComponent(folderId)}/items${search.size ? `?${search}` : ""}`,
      );
    },

    listAssetFolderSearchHits: (folderId: string, options: {
      query?: string | null;
      limit?: number;
      signal?: AbortSignal;
    } = {}) => {
      const search = new URLSearchParams();
      if (options.query?.trim()) search.set("query", options.query.trim());
      if (options.limit) search.set("limit", String(options.limit));
      return request<AssetSearchHitsResponse>(
        `/api/v1/assets/folders/${encodeURIComponent(folderId)}/search-hits${search.size ? `?${search}` : ""}`,
        { signal: options.signal },
      );
    },

    createResourceFolder: (input: { name: string; parentId: string }) =>
      request<{ folder: ResourceFolder }>("/api/v1/assets/folders", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    renameResourceFolder: (folderId: string, name: string) =>
      request<{ folder: ResourceFolder }>(`/api/v1/assets/folders/${encodeURIComponent(folderId)}`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      }),

    deleteResourceFolder: (folderId: string) =>
      request<{ ok: true }>(`/api/v1/assets/folders/${encodeURIComponent(folderId)}`, {
        method: "DELETE",
      }),

    createTextResource: (input: { folderId: string; filename: string; content: string }) =>
      request<ResourceResponse>(`/api/v1/assets/folders/${encodeURIComponent(input.folderId)}/text`, {
        method: "POST",
        body: JSON.stringify(input),
      }),

    uploadFolderResource: resources.uploadFolderResource,

    moveAssetEntries: (input: { resourceIds: string[]; folderIds: string[]; targetFolderId: string }) =>
      request<{ ok: true }>("/api/v1/assets/move", {
        method: "POST",
        body: JSON.stringify(input),
      }),

    getEditableResourceContent: (resourceId: string) =>
      request<ResourceContent>(`/api/v1/assets/files/${encodeURIComponent(resourceId)}/content`),

    saveEditableResourceContent: async (resourceId: string, content: string | Uint8Array, etag: string) => {
      const normalizedEtag = etag.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
      const bytes = typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
      const { context, response } = await send(
        `/api/v1/assets/files/${encodeURIComponent(resourceId)}/content`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "If-Match": `"${normalizedEtag}"`,
          },
          body: new Blob([bytes]),
        },
        { setJsonContentType: false },
      );
      if (!response.ok) await throwRequestError(context, response, "Resource content save failed");
      return response.json() as Promise<ResourceResponse & { etag: string }>;
    },

    renameAssetFile: (resourceId: string, filename: string) =>
      request<ResourceResponse>(`/api/v1/assets/files/${encodeURIComponent(resourceId)}`, {
        method: "PATCH",
        body: JSON.stringify({ filename }),
      }),

    deleteAssetFile: (resourceId: string) =>
      request<{ ok: true }>(`/api/v1/assets/files/${encodeURIComponent(resourceId)}`, { method: "DELETE" }),
  };
};