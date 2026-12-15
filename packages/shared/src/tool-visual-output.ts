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
