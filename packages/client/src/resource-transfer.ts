import type { JsonBackupMemo, Resource } from "@edgeever/shared";
import { normalizeSourceModifiedAt, readFileSourceModifiedAt } from "@edgeever/shared/resource-timestamps";
import { ApiRequestError, isAbsoluteHttpUrl, type createRequestTransport } from "./request-transport";

export const MAX_SINGLE_REQUEST_UPLOAD_BYTES = 5 * 1024 * 1024;

export type MultipartResourceUploadSource = {
  filename: string;
  mimeType: string;
  byteSize: number;
  sourceModifiedAt?: string | number | null;
  readPart: (start: number, end: number) => Promise<Blob | Uint8Array<ArrayBuffer>>;
  /** Optional existing upload session id to resume without re-uploading completed parts. */
  uploadId?: string | null;
  /** Optional known resource id associated with an existing upload session for completion recovery. */
  resourceId?: string | null;
  /** When true, recover an already-committed resource via metadata if /complete response is lost. */
  recoverCompleted?: boolean;
  onUploadCreated?: (upload: ResourceUploadResponse["upload"]) => void | Promise<void>;
  /** Importers use this to distinguish an uncertain commit from a failed part. */
  onBeforeComplete?: () => void | Promise<void>;
  onPartUploaded?: (uploadedBytes: number, totalBytes?: number) => void;
  onCompleting?: () => void;
};

export type ResourceUploadProgressOptions = {
  onUploadCreated?: MultipartResourceUploadSource["onUploadCreated"];
  onPartUploaded?: MultipartResourceUploadSource["onPartUploaded"];
  onCompleting?: MultipartResourceUploadSource["onCompleting"];
  uploadId?: string | null;
  resourceId?: string | null;
  sourceModifiedAt?: string | number | null;
};

export type ResourceResponse = {
  resource: Resource;
};

export type ResourceMetadataResponse = {
  byteSize: number;
  updatedAt: string | null;
  createdAt?: string | null;
  sourceModifiedAt?: string | null;
};

export type ResourceUploadResponse = {
  upload: {
    id: string;
    resourceId: string;
    partSize: number;
    partCount: number;
    byteSize: number;
    expiresAt: string;
  };
};

export type ResourceUploadStatusResponse = {
  upload: ResourceUploadResponse["upload"] & {
    memoId: string;
    uploadedPartNumbers: number[];
    uploadedBytes: number;
  };
};

export const createResourceTransfer = ({ send, request, throwRequestError }: ReturnType<typeof createRequestTransport>) => {
  const requestResourceResponse = async (path: string, init?: RequestInit) => {
    const isAbsolute = isAbsoluteHttpUrl(path);
    const { context, response } = await send(path, init, {
      attachToken: !isAbsolute,
      setJsonContentType: false,
    });
    if (!response.ok) await throwRequestError(context, response, "Resource download failed");
    return response;
  };

  const requestBlob = async (path: string) => (await requestResourceResponse(path)).blob();

  const getResourceMetadata = (resourceId: string, signal?: AbortSignal) =>
    request<ResourceMetadataResponse>(
      `/api/v1/resources/${encodeURIComponent(resourceId)}/metadata`,
      signal ? { signal } : undefined,
    );

  const getResourceUploadStatus = (uploadId: string) =>
    request<ResourceUploadStatusResponse>(`/api/v1/resource-uploads/${encodeURIComponent(uploadId)}`);

  const isRetryableTransferError = (error: unknown) =>
    !(error instanceof ApiRequestError)
    || error.status === 408
    || error.status === 429
    || error.status >= 500;

  const isNonRecoverableUploadError = (error: unknown) =>
    error instanceof ApiRequestError
    && error.status >= 400
    && error.status < 500
    && error.status !== 408
    && error.status !== 429
    && error.status !== 410;

  const computePartBytes = (partNumber: number, partSize: number, partCount: number, byteSize: number) =>
    partNumber === partCount
      ? Math.max(0, byteSize - partSize * (partCount - 1))
      : partSize;

  const tryRecoverCompletedResource = async (
    memoId: string,
    resourceId: string | null | undefined,
    expected: { filename: string; mimeType: string; byteSize: number },
  ): Promise<ResourceResponse | null> => {
    if (!resourceId) return null;
    try {
      const metadata = await getResourceMetadata(resourceId);
      if (metadata.byteSize !== expected.byteSize) return null;
      const listed = await request<{ resources: Resource[] }>("/api/v1/resources?limit=100").catch(() => null);
      const matched = listed?.resources.find((item) => item.id === resourceId);
      if (matched) {
        return { resource: matched };
      }
      const timestamp = metadata.updatedAt ?? new Date().toISOString();
      return {
        resource: {
          id: resourceId,
          memoId,
          originalMemoId: null,
          kind: expected.mimeType.startsWith("image/") ? "image" : "attachment",
          mimeType: expected.mimeType,
          filename: expected.filename,
          byteSize: metadata.byteSize,
          sha256: null,
          width: null,
          height: null,
          createdAt: timestamp,
          updatedAt: timestamp,
          url: `/api/v1/resources/${encodeURIComponent(resourceId)}/blob`,
        },
      };
    } catch {
      return null;
    }
  };

  const uploadMemoResourceParts = async (memoId: string, source: MultipartResourceUploadSource) => {
    const filename = source.filename.trim() || "attachment";
    const mimeType = source.mimeType || "application/octet-stream";

    let upload: ResourceUploadResponse["upload"] | null = null;
    const uploadedPartNumbers = new Set<number>();

    if (source.uploadId) {
      try {
        const status = await getResourceUploadStatus(source.uploadId);
        if (status.upload.memoId === memoId && status.upload.byteSize === source.byteSize) {
          upload = status.upload;
          for (const partNumber of status.upload.uploadedPartNumbers) {
            if (partNumber >= 1 && partNumber <= status.upload.partCount) {
              uploadedPartNumbers.add(partNumber);
            }
          }
        }
      } catch (error) {
        if (source.recoverCompleted && error instanceof ApiRequestError && error.status === 404 && source.resourceId) {
          const recovered = await tryRecoverCompletedResource(memoId, source.resourceId, {
            filename,
            mimeType,
            byteSize: source.byteSize,
          });
          if (recovered) {
            source.onPartUploaded?.(source.byteSize, source.byteSize);
            return recovered;
          }
        }
        const canStartFresh = error instanceof ApiRequestError && (error.status === 404 || error.status === 410);
        if (!canStartFresh) {
          throw error;
        }
      }
    }

    if (!upload) {
      const sourceModifiedAt = normalizeSourceModifiedAt(source.sourceModifiedAt);
      const created = await request<ResourceUploadResponse>(
        `/api/v1/memos/${encodeURIComponent(memoId)}/resource-uploads`,
        {
          method: "POST",
          body: JSON.stringify({
            filename,
            mimeType,
            byteSize: source.byteSize,
            ...(sourceModifiedAt ? { sourceModifiedAt } : {}),
          }),
        },
      );
      upload = created.upload;
      await source.onUploadCreated?.(upload);
    }

    let uploadedBytes = Array.from(uploadedPartNumbers).reduce(
      (sum, partNumber) => sum + computePartBytes(partNumber, upload.partSize, upload.partCount, source.byteSize),
      0,
    );
    if (uploadedPartNumbers.size > 0) {
      source.onPartUploaded?.(Math.min(uploadedBytes, source.byteSize), source.byteSize);
    }

    try {
      for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
        if (uploadedPartNumbers.has(partNumber)) {
          continue;
        }
        const start = (partNumber - 1) * upload.partSize;
        const end = Math.min(start + upload.partSize, source.byteSize);
        const chunk = await source.readPart(start, end);
        let attempt = 0;
        while (true) {
          try {
            await request<{ part: { partNumber: number; byteSize: number } }>(
              `/api/v1/resource-uploads/${encodeURIComponent(upload.id)}/parts/${partNumber}`,
              {
                method: "PUT",
                headers: { "Content-Type": "application/octet-stream" },
                body: chunk,
              },
            );
            uploadedPartNumbers.add(partNumber);
            uploadedBytes += end - start;
            source.onPartUploaded?.(Math.min(uploadedBytes, source.byteSize), source.byteSize);
            break;
          } catch (error) {
            attempt += 1;
            if (!isRetryableTransferError(error) || attempt >= 3) throw error;
            await new Promise((resolve) => setTimeout(resolve, attempt * 250));
          }
        }
      }
      await source.onBeforeComplete?.();
      source.onCompleting?.();
      try {
        return await request<ResourceResponse>(
          `/api/v1/resource-uploads/${encodeURIComponent(upload.id)}/complete`,
          { method: "POST", body: JSON.stringify({}) },
        );
      } catch (completeError) {
        if (source.recoverCompleted && isRetryableTransferError(completeError)) {
          const recovered = await tryRecoverCompletedResource(memoId, upload.resourceId, {
            filename,
            mimeType,
            byteSize: source.byteSize,
          });
          if (recovered) {
            return recovered;
          }
        }
        throw completeError;
      }
    } catch (error) {
      if (isNonRecoverableUploadError(error)) {
        await request<{ ok: true }>(`/api/v1/resource-uploads/${encodeURIComponent(upload.id)}`, {
          method: "DELETE",
        }).catch(() => undefined);
      }
      throw error;
    }
  };

  const uploadMemoResourceMultipart = (
    memoId: string,
    file: Blob,
    options?: ResourceUploadProgressOptions,
  ) =>
    uploadMemoResourceParts(memoId, {
      filename: "name" in file && typeof file.name === "string" && file.name.trim()
        ? file.name
        : "attachment",
      mimeType: file.type || "application/octet-stream",
      byteSize: file.size,
      sourceModifiedAt: normalizeSourceModifiedAt(options?.sourceModifiedAt) ?? readFileSourceModifiedAt(file),
      uploadId: options?.uploadId,
      resourceId: options?.resourceId,
      onUploadCreated: options?.onUploadCreated,
      onPartUploaded: options?.onPartUploaded,
      onCompleting: options?.onCompleting,
      readPart: async (start, end) => file.slice(start, end),
    });

  const createResourceMultipartSink = (upload: ResourceUploadResponse["upload"]) => {
    let partNumber = 1;
    let bufferedBytes = 0;
    let receivedBytes = 0;
    let chunks: ArrayBuffer[] = [];
    let closed = false;

    const abort = async () => {
      if (closed) return;
      closed = true;
      chunks = [];
      bufferedBytes = 0;
      await request<{ ok: true }>(`/api/v1/resource-uploads/${encodeURIComponent(upload.id)}`, {
        method: "DELETE",
      }).catch(() => undefined);
    };

    const sendPart = async () => {
      if (bufferedBytes === 0) return;
      const body = new Blob(chunks, { type: "application/octet-stream" });
      const currentPart = partNumber;
      chunks = [];
      bufferedBytes = 0;
      let attempt = 0;
      while (true) {
        try {
          await request<{ part: { partNumber: number; byteSize: number } }>(
            `/api/v1/resource-uploads/${encodeURIComponent(upload.id)}/parts/${currentPart}`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/octet-stream" },
              body,
            },
          );
          partNumber += 1;
          return;
        } catch (error) {
          attempt += 1;
          const retryable = !(error instanceof ApiRequestError)
            || error.status === 408
            || error.status === 429
            || error.status >= 500;
          if (!retryable || attempt >= 3) throw error;
          await new Promise((resolve) => setTimeout(resolve, attempt * 250));
        }
      }
    };

    return {
      write: async (chunk: Uint8Array) => {
        if (closed) throw new Error("Resource restore upload is closed");
        let offset = 0;
        while (offset < chunk.byteLength) {
          const available = upload.partSize - bufferedBytes;
          const length = Math.min(available, chunk.byteLength - offset);
          const copy = new Uint8Array(length);
          copy.set(chunk.subarray(offset, offset + length));
          chunks.push(copy.buffer);
          bufferedBytes += length;
          receivedBytes += length;
          offset += length;
          if (bufferedBytes === upload.partSize) await sendPart();
        }
      },
      close: async () => {
        if (closed) throw new Error("Resource restore upload is closed");
        if (receivedBytes !== upload.byteSize) {
          await abort();
          throw new Error(`Resource restore size mismatch: expected ${upload.byteSize}, received ${receivedBytes}`);
        }
        try {
          await sendPart();
          const result = await request<ResourceResponse>(
            `/api/v1/resource-uploads/${encodeURIComponent(upload.id)}/complete`,
            { method: "POST", body: JSON.stringify({}) },
          );
          closed = true;
          return result;
        } catch (error) {
          await abort();
          throw error;
        }
      },
      abort,
    };
  };

  const createJsonResourceRestoreSink = async (
    resourceId: string,
    metadata: JsonBackupMemo["resources"][number],
  ) => {
    const { upload } = await request<ResourceUploadResponse>(
      `/api/v1/restores/json/resources/${encodeURIComponent(resourceId)}/uploads`,
      { method: "POST", body: JSON.stringify(metadata) },
    );
    return createResourceMultipartSink(upload);
  };

  return {
    createJsonResourceRestoreSink,
    uploadMemoResourceParts,
    getResourceMetadata,
    getResourceUploadStatus,
    getResourceResponse: requestResourceResponse,
    getResourceBlob: requestBlob,
    restoreJsonResource: async (resourceId: string, metadata: JsonBackupMemo["resources"][number], file: Blob) => {
      const sink = await createJsonResourceRestoreSink(resourceId, metadata);
      const reader = file.stream().getReader();
      try {
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          await sink.write(next.value);
        }
        await sink.close();
        return { ok: true as const };
      } catch (error) {
        await sink.abort();
        throw error;
      } finally {
        reader.releaseLock();
      }
    },

    uploadMemoResource: (memoId: string, file: Blob | FormData, options?: ResourceUploadProgressOptions) => {
      // Small files do not benefit from an upload session's three round trips.
      // Keep large attachments on the bounded-memory, resumable path.
      if (!(file instanceof FormData) && file.size > MAX_SINGLE_REQUEST_UPLOAD_BYTES) {
        return uploadMemoResourceMultipart(memoId, file, options);
      }
      const form = file instanceof FormData ? file : new FormData();
      const sourceModifiedAt = normalizeSourceModifiedAt(options?.sourceModifiedAt)
        ?? (file instanceof FormData ? null : readFileSourceModifiedAt(file));
      if (!(file instanceof FormData)) {
        const filename = "name" in file && typeof file.name === "string" && file.name.trim()
          ? file.name
          : "attachment";
        form.append("file", file, filename);
      }
      if (sourceModifiedAt && !form.has("sourceModifiedAt")) {
        form.append("sourceModifiedAt", sourceModifiedAt);
      }
      return request<ResourceResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/resources`, {
        method: "POST",
        body: form,
      });
    },

    updateResourceContent: (resourceId: string, file: Blob, expectedContentHash: string) => {
      const form = new FormData();
      form.append("file", file);
      form.append("expectedContentHash", expectedContentHash);
      form.append("mimeType", file.type || "application/octet-stream");
      if (file instanceof File) form.append("filename", file.name);
      return request<ResourceResponse>(`/api/v1/resources/${encodeURIComponent(resourceId)}/blob`, {
        method: "PUT",
        body: form,
      });
    },
  };
};
