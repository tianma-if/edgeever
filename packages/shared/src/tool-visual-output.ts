export type VisualToolImageMimeType = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

export type VisualToolOutput = {
  image: {
    data: string;
    mimeType: VisualToolImageMimeType;
  };
  metadata: Record<string, unknown>;
  label: string;
  filename?: string;
};

const POSTER_IMAGE_MIME_TYPES = new Set<string>(["image/png", "image/jpeg", "image/webp"]);
const RESOURCE_IMAGE_MIME_TYPES = new Set<string>(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export const VISUAL_OUTPUT_TOOL_NAMES = new Set([
  "get_poster_preview",
  "export_poster",
  "read_resource",
]);

/**
 * Extracts binary image content from dedicated visual tool outputs so MCP
 * routes and multimodal Companion clients can emit native image parts without
 * duplicating base64 payloads inside JSON metadata.
 */
export function extractVisualToolOutput(name: string, output: unknown): VisualToolOutput | null {
  if (!VISUAL_OUTPUT_TOOL_NAMES.has(name)) return null;
  if (!output || typeof output !== "object" || Array.isArray(output)) return null;

  const result = output as Record<string, unknown>;
  if (result.available !== true) return null;
  if (name === "read_resource" && result.mode !== "image") return null;

  const image = result.image as { data?: unknown; mimeType?: unknown } | undefined;
  const allowedMimeTypes = name === "read_resource" ? RESOURCE_IMAGE_MIME_TYPES : POSTER_IMAGE_MIME_TYPES;
  if (
    !image
    || typeof image.data !== "string"
    || !image.data
    || typeof image.mimeType !== "string"
    || !allowedMimeTypes.has(image.mimeType)
  ) {
    return null;
  }

  const { image: _image, ...metadata } = result;
  const resource = result.resource && typeof result.resource === "object" && !Array.isArray(result.resource)
    ? result.resource as Record<string, unknown>
    : null;
  const filename = typeof resource?.filename === "string" && resource.filename.trim()
    ? resource.filename.trim()
    : undefined;
  const resourceId = typeof resource?.id === "string" && resource.id.trim()
    ? resource.id.trim()
    : undefined;

  return {
    image: {
      data: image.data,
      mimeType: image.mimeType as VisualToolImageMimeType,
    },
    metadata,
    label: filename ?? resourceId ?? name,
    ...(filename ? { filename } : {}),
  };
}

export type FileToolOutput = {
  file: {
    data: string;
    mediaType: string;
    filename?: string;
  };
  metadata: Record<string, unknown>;
  label: string;
};

/**
 * Extracts inline binary file parts (such as <= 4 MiB PDFs or audio passed
 * natively to Anthropic/Google models) without leaving base64 in tool JSON.
 */
export function extractFileToolOutput(name: string, output: unknown): FileToolOutput | null {
  if (name !== "read_resource") return null;
  if (!output || typeof output !== "object" || Array.isArray(output)) return null;

  const result = output as Record<string, unknown>;
  if (result.available !== true || result.mode !== "file") return null;

  const file = result.file as { data?: unknown; mediaType?: unknown; filename?: unknown } | undefined;
  if (!file || typeof file.data !== "string" || !file.data || typeof file.mediaType !== "string" || !file.mediaType) {
    return null;
  }

  const { file: _file, ...metadata } = result;
  const resource = result.resource && typeof result.resource === "object" && !Array.isArray(result.resource)
    ? result.resource as Record<string, unknown>
    : null;
  const filename = typeof file.filename === "string" && file.filename.trim()
    ? file.filename.trim()
    : typeof resource?.filename === "string" && resource.filename.trim()
      ? resource.filename.trim()
      : undefined;
  const resourceId = typeof resource?.id === "string" && resource.id.trim()
    ? resource.id.trim()
    : undefined;

  return {
    file: {
      data: file.data,
      mediaType: file.mediaType,
      ...(filename ? { filename } : {}),
    },
    metadata,
    label: filename ?? resourceId ?? name,
  };
}

export type McpAudioToolOutput = {
  audio: {
    data: string;
    mimeType: string;
  };
  metadata: Record<string, unknown>;
};

/**
 * Extracts base64 audio payloads from MCP `read_resource` results so MCP
 * responses emit native `audio` content blocks without duplicating base64.
 */
export function extractMcpAudioToolOutput(name: string, output: unknown): McpAudioToolOutput | null {
  if (name !== "read_resource") return null;
  if (!output || typeof output !== "object" || Array.isArray(output)) return null;

  const result = output as Record<string, unknown>;
  if (result.available !== true || result.mode !== "audio") return null;

  const audio = result.audio as { data?: unknown; mimeType?: unknown } | undefined;
  if (!audio || typeof audio.data !== "string" || !audio.data || typeof audio.mimeType !== "string" || !audio.mimeType) {
    return null;
  }

  const { audio: _audio, ...metadata } = result;
  return {
    audio: {
      data: audio.data,
      mimeType: audio.mimeType,
    },
    metadata,
  };
}
