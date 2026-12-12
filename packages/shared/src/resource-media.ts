/** Formats rendered through an image element, never injected as document markup. */
export const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml",
]);

const TEXT_UPLOAD_SAMPLE_BYTES = 32 * 1024;
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

const hasBinaryControlCharacters = (text: string) => {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if ((code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) {
      return true;
    }
  }
  return false;
};

const isLikelyUtf8Text = (bytes?: Uint8Array | null) => {
  if (!bytes?.byteLength) return false;
  const sample = bytes.subarray(0, Math.min(bytes.byteLength, TEXT_UPLOAD_SAMPLE_BYTES));
  for (let trim = 0; trim <= Math.min(3, sample.byteLength - 1); trim += 1) {
    try {
      const text = utf8Decoder.decode(sample.subarray(0, sample.byteLength - trim));
      if (!text) return false;
      return !hasBinaryControlCharacters(text);
    } catch {
      // A sampled multi-byte code point may be split at the sample boundary.
    }
  }
  return false;
};

/** Some file pickers omit SVG MIME metadata. Do not override an explicit type. */
export const resolveResourceUploadMimeType = (
  filename: string,
  mimeType?: string | null,
  bytes?: Uint8Array | null,
): string => {
  const type = mimeType?.split(";")[0]?.trim().toLowerCase();
  if ((!type || type === "application/octet-stream") && /\.svg$/i.test(filename.trim())) {
    return "image/svg+xml";
  }
  if ((!type || type === "application/octet-stream") && isLikelyUtf8Text(bytes)) {
    return "text/plain";
  }
  return type || "application/octet-stream";
};

// SVG must also be inert when its URL is opened as a document. Keep inline styles
// and embedded images for exported diagrams, but prohibit scripts and network access.
export const SVG_RESOURCE_CONTENT_SECURITY_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox";

export const setSvgResourceSecurityHeaders = (headers: Headers): void => {
  if (headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() === "image/svg+xml") {
    headers.set("Content-Security-Policy", SVG_RESOURCE_CONTENT_SECURITY_POLICY);
  }
};
