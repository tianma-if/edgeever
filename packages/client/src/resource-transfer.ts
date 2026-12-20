import type { JsonBackupMemo, Resource } from "@edgeever/shared";
import { ApiRequestError, isAbsoluteHttpUrl, type createRequestTransport } from "./request-transport";

export const MAX_SINGLE_REQUEST_UPLOAD_BYTES = 5 * 1024 * 1024;

export type MultipartResourceUploadSource = {
  filename: string;
  mimeType: string;
  byteSize: number;
  readPart: (start: number, end: number) => Promise<Blob | Uint8Array<ArrayBuffer>>;
  /** Optional existing upload session id to resume without re-uploading completed parts. */
  uploadId?: string | null;
  /** Optional known resource id associated with an existing upload session for completion recovery. */
  resourceId?: string | null;
  /** When true, verify and recover an already-committed resource if the upload response is lost. */
  recoverCompleted?: boolean;
  onUploadCreated?: (upload: ResourceUploadResponse["upload"]) => void | Promise<void>;
  /** Importers use this to distinguish an uncertain commit from a failed part. */
  onBeforeComplete?: () => void | Promise<void>;
  onPartUploaded?: (uploadedBytes: number, totalBytes?: number) => void;
  onCompleting?: () => void;
};

export type ResourceUploadProgressOptions = {
  recoverCompleted?: MultipartResourceUploadSource["recoverCompleted"];
  onUploadCreated?: MultipartResourceUploadSource["onUploadCreated"];
  onPartUploaded?: MultipartResourceUploadSource["onPartUploaded"];
  onCompleting?: MultipartResourceUploadSource["onCompleting"];
  uploadId?: string | null;
  resourceId?: string | null;
};

export type ResourceResponse = {
  resource: Resource;
};

export type ResourceMetadataResponse = {
  byteSize: number;
  updatedAt: string | null;
};

export type ResourceUploadRecoveryResponse = {
  resource: Resource;
  originalFilename: string | null;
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
    memoId: string | null;
    folderId: string;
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

  const normalizeUploadFilename = (filename: string) => filename
    .trim()
    .normalize("NFKC")
    .replace(/[\\/]/g, "-")
    // oxlint-disable-next-line no-control-regex -- mirrors server upload filename normalization
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, 160);

  const tryRecoverCompletedResource = async (
    target: { memoId: string | null; folderId: string | null },
    resourceId: string | null | undefined,
    expected: { filename: string; mimeType: string; byteSize: number },
  ): Promise<ResourceResponse | null> => {
    if (!resourceId) return null;
    try {
      const recovery = await request<ResourceUploadRecoveryResponse>(
        `/api/v1/resources/${encodeURIComponent(resourceId)}/upload-recovery`,
      );
      const resource = recovery.resource;
      const expectedFilename = normalizeUploadFilename(expected.filename) || "attachment";
      const storedFilename = normalizeUploadFilename(recovery.originalFilename ?? resource.filename ?? "");
      if (
        resource.byteSize !== expected.byteSize
        || (resource.mimeType ?? "application/octet-stream") !== expected.mimeType
        || storedFilename !== expectedFilename
      ) {
        return null;
      }
      if (target.memoId) {
        if (resource.memoId !== target.memoId) return null;
      } else if (resource.folderId !== target.folderId || resource.memoId !== null) {
        return null;
      }
      return { resource };
    } catch {
      return null;
    }
  };

  const uploadResourceParts = async (
    memoId: string | null,
    folderId: string | null,
    source: MultipartResourceUploadSource,
    endpoint: string,
  ) => {
    const filename = source.filename.trim() || "attachment";
    const mimeType = source.mimeType || "application/octet-stream";

    let upload: ResourceUploadResponse["upload"] | null = null;
    const uploadedPartNumbers = new Set<number>();

    if (source.uploadId) {
      try {
        const status = await getResourceUploadStatus(source.uploadId);
        if (
          status.upload.byteSize === source.byteSize
          && (memoId ? status.upload.memoId === memoId : status.upload.folderId === folderId)
        ) {
          upload = status.upload;
          for (const partNumber of status.upload.uploadedPartNumbers) {
            if (partNumber >= 1 && partNumber <= status.upload.partCount) {
              uploadedPartNumbers.add(partNumber);
            }
          }
        }
      } catch (error) {
        if (source.recoverCompleted && error instanceof ApiRequestError && error.status === 404 && source.resourceId) {
          const recovered = await tryRecoverCompletedResource(
            { memoId, folderId },
            source.resourceId,
            { filename, mimeType, byteSize: source.byteSize },
          );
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
      let created: ResourceUploadResponse;
      try {
        created = await request<ResourceUploadResponse>(
          endpoint,
          {
            method: "POST",
            body: JSON.stringify({
              filename,
              mimeType,
              byteSize: source.byteSize,
              ...(source.resourceId ? { resourceId: source.resourceId } : {}),
            }),
          },
        );
      } catch (error) {
        if (
          source.recoverCompleted
          && source.resourceId
          && error instanceof ApiRequestError
          && error.status === 409
        ) {
          const recovered = await tryRecoverCompletedResource(
            { memoId, folderId },
            source.resourceId,
            { filename, mimeType, byteSize: source.byteSize },
          );
          if (recovered) {
            source.onPartUploaded?.(source.byteSize, source.byteSize);
            return recovered;
          }
        }
        throw error;
      }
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
        // Bun 1.3.x may serialize a File-backed Blob slice as the entire File.
        const body = chunk instanceof Blob
          ? new Uint8Array(await chunk.arrayBuffer())
          : chunk;
        let attempt = 0;
        while (true) {
          try {
            await request<{ part: { partNumber: number; byteSize: number } }>(
              `/api/v1/resource-uploads/${encodeURIComponent(upload.id)}/parts/${partNumber}`,
              {
                method: "PUT",
                headers: { "Content-Type": "application/octet-stream" },
                body,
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
        const canRecoverComplete = isRetryableTransferError(completeError)
          || (
            completeError instanceof ApiRequestError
            && (completeError.status === 404 || completeError.status === 409)
          );
        if (source.recoverCompleted && canRecoverComplete) {
          const recovered = await tryRecoverCompletedResource(
            { memoId, folderId },
            upload.resourceId,
            { filename, mimeType, byteSize: source.byteSize },
          );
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

  const uploadMemoResourceParts = (memoId: string, source: MultipartResourceUploadSource) =>
    uploadResourceParts(memoId, null, source, `/api/v1/memos/${encodeURIComponent(memoId)}/resource-uploads`);

  const uploadFolderResourceParts = (folderId: string, source: MultipartResourceUploadSource) =>
    uploadResourceParts(null, folderId, source, `/api/v1/assets/folders/${encodeURIComponent(folderId)}/uploads`);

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
      uploadId: options?.uploadId,
      resourceId: options?.resourceId,
      recoverCompleted: options?.recoverCompleted ?? Boolean(options?.resourceId),
      onUploadCreated: options?.onUploadCreated,
      onPartUploaded: options?.onPartUploaded,
      onCompleting: options?.onCompleting,
      readPart: async (start, end) => file.slice(start, end),
    });

  const uploadFolderResourceMultipart = (
    folderId: string,
    file: Blob,
    options?: ResourceUploadProgressOptions,
  ) =>
    uploadFolderResourceParts(folderId, {
      filename: "name" in file && typeof file.name === "string" && file.name.trim()
        ? file.name
        : "attachment",
      mimeType: file.type || "application/octet-stream",
      byteSize: file.size,
      uploadId: options?.uploadId,
      resourceId: options?.resourceId,
      recoverCompleted: options?.recoverCompleted ?? Boolean(options?.resourceId),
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
    uploadFolderResourceParts,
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
      if (!(file instanceof FormData)) {
        const filename = "name" in file && typeof file.name === "string" && file.name.trim()
          ? file.name
          : "attachment";
        form.append("file", file, filename);
      }
      const resourceId = options?.resourceId?.trim();
      if (resourceId && !form.has("resourceId")) form.append("resourceId", resourceId);
      return request<ResourceResponse>(`/api/v1/memos/${encodeURIComponent(memoId)}/resources`, {
        method: "POST",
        body: form,
      });
    },

    uploadFolderResource: (folderId: string, file: Blob | FormData, options?: ResourceUploadProgressOptions) => {
      if (!(file instanceof FormData) && file.size > MAX_SINGLE_REQUEST_UPLOAD_BYTES) {
        return uploadFolderResourceMultipart(folderId, file, options);
      }
      const form = file instanceof FormData ? file : new FormData();
      if (!(file instanceof FormData)) {
        const filename = "name" in file && typeof file.name === "string" && file.name.trim()
          ? file.name
          : "attachment";
        form.append("file", file, filename);
      }
      const resourceId = options?.resourceId?.trim();
      if (resourceId && !form.has("resourceId")) form.append("resourceId", resourceId);
      return request<ResourceResponse>(`/api/v1/assets/folders/${encodeURIComponent(folderId)}/files`, {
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
      return request<ResourceResponse>(`/api/v1/assets/files/${encodeURIComponent(resourceId)}/content`, {
        method: "PUT",
        body: form,
      });
    },
  };
};
