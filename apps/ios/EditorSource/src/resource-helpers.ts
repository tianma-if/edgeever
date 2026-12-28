import { resolveAttachmentKind } from "@edgeever/shared";
import type { PostBridgeMessage } from "./bridge-types";

const ATTACHMENT_KIND_CLASS_PREFIX = "edgeever-attachment-kind-";

/** Match shared `getResourceIdFromUrl` — never return bare `blob`. */
export function getResourceIdFromHref(href: string): string | null {
  try {
    const parsed = new URL(href, "http://edgeever.local");
    const match = parsed.pathname.match(/^\/api\/v1\/resources\/([^/]+)(?:\/blob)?\/?$/);
    if (match?.[1]) return decodeURIComponent(match[1]);
  } catch {
    /* ignore */
  }
  const loose = href.match(/\/api\/v1\/resources\/([^/?#]+)/);
  if (loose?.[1] && loose[1] !== "blob") return decodeURIComponent(loose[1]);
  return null;
}

export function normalizeResourceHref(href: string, resourceId: string): string {
  if (/\/blob(?:$|[?#])/.test(href) || href.includes(`/resources/${resourceId}/blob`)) return href;
  if (href.startsWith("/api/v1/resources/") || href.includes("/api/v1/resources/")) {
    return `/api/v1/resources/${encodeURIComponent(resourceId)}/blob`;
  }
  return href;
}

export function buildImageTargetJson(src: string, filename: string): string | null {
  const resourceId = getResourceIdFromHref(src);
  if (!resourceId) return null;
  return JSON.stringify({
    kind: "image",
    href: normalizeResourceHref(src, resourceId),
    filename: filename.trim() || `image-${resourceId}`,
    resourceId,
  });
}

export function buildAttachmentTargetJson(href: string, label: string, mimeType?: string): string | null {
  const resourceId = getResourceIdFromHref(href);
  if (!resourceId) return null;
  const filename =
    label.replace(/^\s*(?:附件[：:]|Attachment:)\s*/i, "").trim() || resourceId;
  return JSON.stringify({
    kind: "attachment",
    href: normalizeResourceHref(href, resourceId),
    filename,
    ...(mimeType ? { mimeType } : {}),
    resourceId,
  });
}

export function normalizeAttachmentFilename(label: string): string {
  return label.replace(/^\s*(?:附件[：:]|Attachment:)\s*/i, "").trim();
}

export function decorateAttachmentLinks(root: ParentNode): void {
  root.querySelectorAll<HTMLAnchorElement>(
    'a.edgeever-attachment-link, a[href*="/api/v1/resources/"]',
  ).forEach((link) => {
    Array.from(link.classList).forEach((className) => {
      if (className.startsWith(ATTACHMENT_KIND_CLASS_PREFIX)) link.classList.remove(className);
    });
    const filename = normalizeAttachmentFilename(link.textContent || "");
    const mimeType = link.getAttribute("data-attachment-mime-type")?.trim() || null;
    link.classList.add(
      "edgeever-attachment-link",
      `${ATTACHMENT_KIND_CLASS_PREFIX}${resolveAttachmentKind(mimeType, filename)}`,
    );
  });
}

export function isProtectedResource(src: string): boolean {
  return src.startsWith("/api/") || src.includes("/api/v1/resources/");
}

/** file:// editor pages often cannot load remote/protected img srcs; native must rewrite them. */
export function needsNativeHydration(src: string): boolean {
  if (!src || src.startsWith("data:") || src.startsWith("blob:") || src.startsWith("edgeever-res:")) {
    return false;
  }
  // Protected API paths always need auth + rewrite.
  if (isProtectedResource(src)) return true;
  // Absolute remote images also need rewrite under file:// packaging.
  if (src.startsWith("http://") || src.startsWith("https://")) return true;
  // Root-relative non-api assets resolved via native base URL.
  if (src.startsWith("/")) return true;
  return false;
}

export function createResourceLoader(post: PostBridgeMessage) {
  const resourceResolvers = new Map<string, (dataUrl: string | null) => void>();
  let resourceSeq = 0;

  const requestResource = (source: string): Promise<string | null> => {
    return new Promise((resolve) => {
      const requestId = `r${++resourceSeq}`;
      resourceResolvers.set(requestId, resolve);
      post({ type: "loadResource", requestId, source });
      // Timeout so broken resources don't hang forever.
      setTimeout(() => {
        if (resourceResolvers.delete(requestId)) resolve(null);
      }, 30_000);
    });
  };

  const requestVideoThumbnail = (targetJson: string): Promise<string | null> => {
    return new Promise((resolve) => {
      const requestId = `vt${++resourceSeq}`;
      resourceResolvers.set(requestId, resolve);
      post({ type: "loadVideoThumbnail", requestId, targetJson });
      setTimeout(() => {
        if (resourceResolvers.delete(requestId)) resolve(null);
      }, 15_000);
    });
  };

  const resolveResource = (requestId: string, dataUrl: string | null) => {
    const resolver = resourceResolvers.get(requestId);
    if (resolver) {
      resourceResolvers.delete(requestId);
      resolver(dataUrl);
    }
  };

  const hydrateProtectedImages = async (root: HTMLElement) => {
    const images = Array.from(root.querySelectorAll<HTMLImageElement>("img[src]"));
    await Promise.all(
      images.map(async (img) => {
        const src = img.getAttribute("src") || "";
        if (!needsNativeHydration(src)) return;
        if (!img.dataset.originalSrc) img.dataset.originalSrc = src;
        // Avoid re-requesting while a previous hydrate is in flight for the same original.
        if (img.dataset.hydrating === "1") return;
        img.dataset.hydrating = "1";
        try {
          const dataUrl = await requestResource(src);
          if (dataUrl) img.setAttribute("src", dataUrl);
        } finally {
          delete img.dataset.hydrating;
        }
      }),
    );
  };

  return { requestResource, requestVideoThumbnail, resolveResource, hydrateProtectedImages };
}
