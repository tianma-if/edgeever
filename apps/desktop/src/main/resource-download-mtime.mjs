import { readFile, utimes } from "node:fs/promises";
import { join } from "node:path";
import { isSafeResourceId, resourceIdFromRequest } from "./resource-url.mjs";
import { readStagedResourceMetadata } from "./staged-resource-alias.mjs";

const API_RESOURCE_PATH_PATTERN = /^\/api\/v1\/resources\/([^/]+)\/blob$/;

const parseSourceModifiedAtDate = (value) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const epochMs = Date.parse(value.trim());
  if (!Number.isFinite(epochMs)) return null;
  return new Date(epochMs);
};

export const extractDownloadResourceRef = (urls) => {
  for (const rawUrl of urls) {
    if (typeof rawUrl !== "string" || !rawUrl) continue;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "edgeever-resource:" && parsed.hostname === "resource") {
        const resourceId = resourceIdFromRequest(rawUrl);
        if (resourceId) return { kind: "resource", id: resourceId };
      }
      if (parsed.protocol === "edgeever-staged:" && parsed.hostname) {
        const stagedId = resourceIdFromRequest(rawUrl);
        if (stagedId) return { kind: "staged", id: stagedId };
      }
      const match = API_RESOURCE_PATH_PATTERN.exec(parsed.pathname);
      if (match) {
        const resourceId = decodeURIComponent(match[1]);
        if (isSafeResourceId(resourceId)) return { kind: "resource", id: resourceId };
      }
    } catch {
      // Ignore malformed URLs in download chains.
    }
  }
  return null;
};

export const resolveResourceSourceModifiedAt = async (ref, options) => {
  if (!ref) return null;
  let resourceId = ref.kind === "resource" ? ref.id : null;

  if (ref.kind === "staged") {
    try {
      const staged = await readStagedResourceMetadata(options.getStagedResourceDirectory(), ref.id);
      const stagedDate = parseSourceModifiedAtDate(staged?.sourceModifiedAt);
      if (stagedDate) return stagedDate;
      if (isSafeResourceId(staged?.resourceId)) resourceId = staged.resourceId;
    } catch {
      // Staged metadata may have been removed once synced.
    }
  }

  if (!resourceId) return null;

  try {
    const cacheMetaPath = join(options.getResourceCacheDirectory(), `${resourceId}.json`);
    const cached = JSON.parse(await readFile(cacheMetaPath, "utf8"));
    const cachedDate = parseSourceModifiedAtDate(cached?.sourceModifiedAt);
    if (cachedDate) return cachedDate;
  } catch {
    // Cache metadata is optional.
  }

  try {
    const integrity = await options.getIntegrity?.(resourceId);
    const integrityDate = parseSourceModifiedAtDate(integrity?.sourceModifiedAt);
    if (integrityDate) return integrityDate;
  } catch {
    // Sidecar lookup is best-effort.
  }

  const baseUrl = options.getApiBaseUrl?.();
  if (!baseUrl || !options.fetch || !options.getRequestHeaders) return null;
  try {
    const url = `${baseUrl}/api/v1/resources/${encodeURIComponent(resourceId)}/metadata`;
    const headers = await options.getRequestHeaders(url);
    const response = await options.fetch(url, {
      method: "GET",
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const payload = await response.json();
    return parseSourceModifiedAtDate(payload?.sourceModifiedAt);
  } catch {
    return null;
  }
};

export const registerResourceDownloadMtime = (targetSession, options) => {
  const utimesImpl = options.utimes ?? utimes;
  const handler = (_event, item) => {
    const urls = [
      ...(typeof item.getURL === "function" ? [item.getURL()] : []),
      ...(typeof item.getURLChain === "function" ? item.getURLChain() : []),
    ];
    const ref = extractDownloadResourceRef(urls);
    if (!ref) return;

    const lookup = resolveResourceSourceModifiedAt(ref, options).catch(() => null);
    item.once("done", (_doneEvent, state) => {
      if (state !== "completed") return;
      const savePath = typeof item.getSavePath === "function" ? item.getSavePath() : "";
      if (!savePath) return;
      void lookup.then((mtime) => {
        if (!mtime) return;
        return utimesImpl(savePath, mtime, mtime);
      }).catch(() => {});
    });
  };
  targetSession.on("will-download", handler);
  return () => targetSession.removeListener("will-download", handler);
};
