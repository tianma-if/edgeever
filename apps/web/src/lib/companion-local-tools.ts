import {
  resolveAudioMimeType,
  resolveResourceUploadMimeType,
  type AiProvider,
  type Resource,
} from "@edgeever/shared";
import { ApiRequestError } from "@edgeever/client";

export const MAX_COMPANION_INLINE_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_COMPANION_LOCAL_PDF_BYTES = 16 * 1024 * 1024;
export const MAX_COMPANION_LOCAL_PDF_PAGES = 40;
export const MAX_COMPANION_LOCAL_TEXT_CHARS = 24_000;

const INLINE_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/ogg",
  "audio/opus",
  "audio/webm",
  "audio/aac",
  "audio/flac",
  "audio/x-flac",
]);

const isPdfResource = (resource: Resource) => {
  const mime = resolveResourceUploadMimeType(resource.filename ?? "", resource.mimeType);
  return mime === "application/pdf" || /\.pdf$/i.test((resource.filename ?? "").trim());
};

const resolveInlineAudioMime = (resource: Resource): string | null => {
  const mime = resolveResourceUploadMimeType(resource.filename ?? "", resource.mimeType);
  const candidate = INLINE_AUDIO_MIME_TYPES.has(mime)
    ? mime
    : mime === "application/octet-stream"
      ? resolveAudioMimeType(mime, resource.filename)
      : null;
  return candidate && INLINE_AUDIO_MIME_TYPES.has(candidate) ? candidate : null;
};

export const bytesToBase64 = (bytes: Uint8Array): string => {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
};

const readBoundedResponseBytes = async (
  response: Response,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; overflowed: boolean }> => {
  const headerLength = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(headerLength) && headerLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return { bytes: new Uint8Array(0), overflowed: true };
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength > maxBytes
      ? { bytes: new Uint8Array(0), overflowed: true }
      : { bytes, overflowed: false };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { bytes: new Uint8Array(0), overflowed: true };
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore already-released reader locks.
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes: merged, overflowed: false };
};

export const extractPdfTextLocally = async (
  bytes: Uint8Array,
  signal?: AbortSignal,
  getPdfJs?: () => Promise<typeof import("pdfjs-dist")>,
): Promise<{ text: string; totalPages: number; pagesRead: number; truncated: boolean }> => {
  signal?.throwIfAborted();
  const [{ createPdfDocumentOptions }, pdfjs] = await Promise.all([
    import("@/components/pdf/pdf-wasm-options"),
    getPdfJs ? getPdfJs() : import("@/components/pdf/pdfjs-loader").then((mod) => mod.loadPdfJs()),
  ]);
  signal?.throwIfAborted();
  const loadingTask = pdfjs.getDocument(createPdfDocumentOptions({ data: bytes }));
  let pdf: Awaited<typeof loadingTask.promise> | null = null;
  const abortHandler = () => {
    void loadingTask.destroy().catch(() => undefined);
  };
  signal?.addEventListener("abort", abortHandler, { once: true });
  try {
    pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;
    const maxPages = Math.min(totalPages, MAX_COMPANION_LOCAL_PDF_PAGES);
    const sections: string[] = [];
    let chars = 0;
    let pagesRead = 0;
    let truncated = totalPages > maxPages;

    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(pageNumber);
      try {
        const textContent = await page.getTextContent();
        const pageText = textContent.items
          .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        pagesRead = pageNumber;
        if (!pageText) continue;
        const block = `[Page ${pageNumber}]\n${pageText}`;
        const remaining = MAX_COMPANION_LOCAL_TEXT_CHARS - chars;
        if (remaining <= 0) {
          truncated = true;
          break;
        }
        if (block.length > remaining) {
          sections.push(block.slice(0, remaining));
          chars += remaining;
          truncated = true;
          break;
        }
        sections.push(block);
        chars += block.length + 2;
      } finally {
        page.cleanup?.();
      }
    }

    return {
      text: sections.join("\n\n").trim(),
      totalPages,
      pagesRead,
      truncated,
    };
  } finally {
    signal?.removeEventListener("abort", abortHandler);
    await pdf?.cleanup().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
  }
};

export const createWebCompanionAttachmentTools = (deps: {
  getResourceResponse: (path: string, init?: RequestInit) => Promise<Response>;
  transcribeResource?: (memoId: string, resourceId: string, signal?: AbortSignal) => Promise<{
    text: string;
    resourceId: string;
    filename: string;
  }>;
  extractPdfText?: (bytes: Uint8Array, signal?: AbortSignal) => Promise<{
    text: string;
    totalPages: number;
    pagesRead: number;
    truncated: boolean;
  }>;
}) => {
  const fetchResourceBytes = async (resource: Resource, maxBytes: number, signal?: AbortSignal) => {
    const response = await deps.getResourceResponse(
      `/api/v1/resources/${encodeURIComponent(resource.id)}/blob`,
      { signal },
    );
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`Unable to fetch attachment (${response.status}).`);
    }
    return readBoundedResponseBytes(response, maxBytes);
  };

  return {
    readResource: async ({
      resource,
      provider,
      signal,
    }: {
      resource: Resource;
      provider: AiProvider;
      signal?: AbortSignal;
    }) => {
      if (isPdfResource(resource)) {
        if (resource.byteSize <= 0) {
          return {
            available: false,
            mode: "unavailable",
            reason: "empty_resource",
            resource,
            message: "This PDF attachment is empty.",
          };
        }
        if (provider === "anthropic" || provider === "google") {
          if (resource.byteSize > MAX_COMPANION_INLINE_FILE_BYTES) {
            return {
              available: false,
              mode: "unavailable",
              reason: "file_too_large",
              resource,
              maxBytes: MAX_COMPANION_INLINE_FILE_BYTES,
              message: `PDF exceeds the 4 MiB inline model limit (${resource.byteSize} bytes).`,
            };
          }
          const { bytes, overflowed } = await fetchResourceBytes(resource, MAX_COMPANION_INLINE_FILE_BYTES, signal);
          if (overflowed) {
            return {
              available: false,
              mode: "unavailable",
              reason: "file_too_large",
              resource,
              maxBytes: MAX_COMPANION_INLINE_FILE_BYTES,
              message: "PDF exceeds the 4 MiB inline model limit.",
            };
          }
          return {
            available: true,
            mode: "file",
            resource,
            file: {
              data: bytesToBase64(bytes),
              mediaType: "application/pdf",
              ...(resource.filename ? { filename: resource.filename } : {}),
            },
          };
        }
        if (resource.byteSize > MAX_COMPANION_LOCAL_PDF_BYTES) {
          return {
            available: false,
            mode: "unavailable",
            reason: "file_too_large",
            resource,
            maxBytes: MAX_COMPANION_LOCAL_PDF_BYTES,
            message: `PDF exceeds the 16 MiB local text extraction limit (${resource.byteSize} bytes).`,
          };
        }
        const { bytes, overflowed } = await fetchResourceBytes(resource, MAX_COMPANION_LOCAL_PDF_BYTES, signal);
        if (overflowed) {
          return {
            available: false,
            mode: "unavailable",
            reason: "file_too_large",
            resource,
            maxBytes: MAX_COMPANION_LOCAL_PDF_BYTES,
            message: "PDF exceeds the 16 MiB local text extraction limit.",
          };
        }
        const extractor = deps.extractPdfText ?? ((pdfBytes, abortSignal) => extractPdfTextLocally(pdfBytes, abortSignal));
        const extracted = await extractor(bytes, signal);
        if (!extracted.text) {
          return {
            available: false,
            mode: "unavailable",
            reason: "pdf_no_extractable_text",
            resource,
            totalPages: extracted.totalPages,
            message: "This PDF has no extractable text (it may be a scanned/image PDF) and the current OpenAI-compatible model does not accept native PDF input.",
          };
        }
        return {
          available: true,
          mode: "text",
          resource,
          mimeType: "application/pdf",
          text: extracted.text,
          totalPages: extracted.totalPages,
          pagesRead: extracted.pagesRead,
          truncated: extracted.truncated,
        };
      }

      const audioMime = resolveInlineAudioMime(resource);
      if (audioMime) {
        if (resource.byteSize <= 0) {
          return {
            available: false,
            mode: "unavailable",
            reason: "empty_resource",
            resource,
            message: "This audio attachment is empty.",
          };
        }
        if (provider !== "google") {
          return {
            available: false,
            mode: "unavailable",
            reason: "unsupported_media_type",
            resource,
            message: "This conversation model does not accept inline audio tool results; call transcribe_resource to transcribe the audio locally with the configured speech recognition model.",
          };
        }
        if (resource.byteSize > MAX_COMPANION_INLINE_FILE_BYTES) {
          return {
            available: false,
            mode: "unavailable",
            reason: "audio_too_large",
            resource,
            maxBytes: MAX_COMPANION_INLINE_FILE_BYTES,
            message: `Audio exceeds the 4 MiB inline limit (${resource.byteSize} bytes); call transcribe_resource to transcribe it locally instead.`,
          };
        }
        const { bytes, overflowed } = await fetchResourceBytes(resource, MAX_COMPANION_INLINE_FILE_BYTES, signal);
        if (overflowed) {
          return {
            available: false,
            mode: "unavailable",
            reason: "audio_too_large",
            resource,
            maxBytes: MAX_COMPANION_INLINE_FILE_BYTES,
            message: "Audio exceeds the 4 MiB inline limit; call transcribe_resource to transcribe it locally instead.",
          };
        }
        return {
          available: true,
          mode: "file",
          resource,
          file: {
            data: bytesToBase64(bytes),
            mediaType: audioMime,
            ...(resource.filename ? { filename: resource.filename } : {}),
          },
        };
      }

      return null;
    },

    transcribeResource: async ({
      resource,
      signal,
    }: {
      resource: Resource;
      signal?: AbortSignal;
    }) => {
      try {
        const runner = deps.transcribeResource ?? (async (memoId: string, resourceId: string, abortSignal?: AbortSignal) => {
          const { transcribeNoteResource } = await import("./transcribe-note-resource");
          return transcribeNoteResource(memoId, resourceId, abortSignal);
        });
        const result = await runner(resource.memoId, resource.id, signal);
        const trimmed = result.text.trim();
        const truncated = trimmed.length > MAX_COMPANION_LOCAL_TEXT_CHARS;
        return {
          available: true,
          resource,
          filename: result.filename || resource.filename,
          transcript: truncated ? trimmed.slice(0, MAX_COMPANION_LOCAL_TEXT_CHARS) : trimmed,
          truncated,
        };
      } catch (error) {
        if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
          throw error;
        }
        const code = error instanceof ApiRequestError ? error.code : undefined;
        const status = error instanceof ApiRequestError ? error.status : undefined;
        if (code === "ai_transcription_not_configured" || status === 409) {
          return {
            available: false,
            reason: "speech_model_not_configured",
            resource,
            message: "No speech recognition model is configured or enabled for transcription.",
          };
        }
        return {
          available: false,
          reason: code ?? "transcription_failed",
          resource,
          message: error instanceof Error && error.message ? error.message : "Failed to transcribe the audio/video attachment.",
        };
      }
    },
  };
};
