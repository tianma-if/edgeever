export const LINK_PREVIEW_MAX_BYTES: number;
export const LINK_PREVIEW_TIMEOUT_MS: number;

export type LinkPreviewMetadata = {
  url: string;
  title: string;
  description: string;
  faviconUrl: string;
  imageUrl: string;
  fallback?: boolean;
};

export function decodeHtmlEntities(input: string): string;
export function extractLinkPreviewMetadata(html: string, finalUrl: string): LinkPreviewMetadata;
export function fetchPublicLinkPreview(
  rawUrl: string,
  fetchImpl: (input: string, init: RequestInit) => Promise<Response>,
  options?: { timeoutMs?: number; maxRedirects?: number },
): Promise<LinkPreviewMetadata>;
