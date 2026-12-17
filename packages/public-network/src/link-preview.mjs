import { validatePublicUrl } from "./policy.mjs";

export const LINK_PREVIEW_MAX_BYTES = 512 * 1024;
export const LINK_PREVIEW_TIMEOUT_MS = 5_000;
const LINK_PREVIEW_MAX_REDIRECTS = 3;

const NAMED_HTML_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["#39", "'"],
  ["nbsp", " "],
  ["mdash", "—"],
  ["ndash", "–"],
  ["hellip", "…"],
  ["copy", "©"],
  ["reg", "®"],
  ["trade", "™"],
  ["middot", "·"],
]);

export function decodeHtmlEntities(input) {
  if (typeof input !== "string" || !input) return "";
  return input.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (full, entity) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    return NAMED_HTML_ENTITIES.get(lower) ?? full;
  });
}

const cleanText = (value, limit) => {
  const decoded = decodeHtmlEntities(value).replace(/\s+/g, " ").trim();
  return decoded.slice(0, limit);
};

const parseTagAttributes = (tagSource) => {
  const attrs = {};
  const attrPattern = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match;
  while ((match = attrPattern.exec(tagSource)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[key] = decodeHtmlEntities(val).trim();
  }
  return attrs;
};

const resolveHttpAssetUrl = (raw, baseUrl) => {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2000) return "";
  try {
    const parsed = new URL(trimmed, baseUrl);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) {
      return "";
    }
    return parsed.href.slice(0, 2000);
  } catch {
    return "";
  }
};

export function extractLinkPreviewMetadata(html, finalUrl) {
  const parsedUrl = new URL(finalUrl);
  const hostname = parsedUrl.hostname.replace(/^www\./i, "") || parsedUrl.hostname;
  const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html);
  const headHtml = headMatch ? headMatch[1] : html.slice(0, 64 * 1024);

  const metaByKey = new Map();
  const metaPattern = /<meta\b[^>]*>/gi;
  let metaMatch;
  while ((metaMatch = metaPattern.exec(headHtml)) !== null) {
    const attrs = parseTagAttributes(metaMatch[0]);
    const key = (attrs.property || attrs.name || "").toLowerCase();
    const content = attrs.content || "";
    if (key && content && !metaByKey.has(key)) {
      metaByKey.set(key, content);
    }
  }

  let rawTitle = metaByKey.get("og:title") || metaByKey.get("twitter:title") || "";
  if (!rawTitle) {
    const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(headHtml);
    if (titleMatch) rawTitle = titleMatch[1];
  }

  const rawDescription =
    metaByKey.get("og:description")
    || metaByKey.get("twitter:description")
    || metaByKey.get("description")
    || "";

  const rawImage = metaByKey.get("og:image") || metaByKey.get("og:image:secure_url") || metaByKey.get("twitter:image") || "";

  let rawIcon = "";
  let appleIcon = "";
  const linkPattern = /<link\b[^>]*>/gi;
  let linkMatch;
  while ((linkMatch = linkPattern.exec(headHtml)) !== null) {
    const attrs = parseTagAttributes(linkMatch[0]);
    const rel = (attrs.rel || "").toLowerCase().split(/\s+/);
    const href = attrs.href || "";
    if (!href) continue;
    if (!rawIcon && rel.includes("icon")) {
      rawIcon = href;
    } else if (!appleIcon && rel.includes("apple-touch-icon")) {
      appleIcon = href;
    }
  }

  const title = cleanText(rawTitle, 300) || hostname;
  const description = cleanText(rawDescription, 600);
  const imageUrl = resolveHttpAssetUrl(rawImage, parsedUrl.href);
  const faviconUrl = resolveHttpAssetUrl(rawIcon || appleIcon || "/favicon.ico", parsedUrl.href);

  return {
    url: parsedUrl.href,
    title,
    description,
    faviconUrl,
    imageUrl,
  };
}

const readBoundedHtml = async (response, signal) => {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const remaining = LINK_PREVIEW_MAX_BYTES - total;
      if (remaining <= 0) break;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (total >= LINK_PREVIEW_MAX_BYTES || new TextDecoder().decode(slice).toLowerCase().includes("</head>")) {
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
};

export async function fetchPublicLinkPreview(rawUrl, fetchImpl, options = {}) {
  const timeoutMs = options.timeoutMs ?? LINK_PREVIEW_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? LINK_PREVIEW_MAX_REDIRECTS;

  let initialUrl;
  try {
    initialUrl = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL.");
  }
  if ((initialUrl.protocol !== "https:" && initialUrl.protocol !== "http:") || initialUrl.username || initialUrl.password) {
    throw new Error("Only HTTP(S) URLs without credentials are supported.");
  }

  const fallbackResult = (target = initialUrl) => ({
    url: target.href,
    title: target.hostname.replace(/^www\./i, "") || target.hostname,
    description: "",
    faviconUrl: "",
    imageUrl: "",
    fallback: true,
  });

  let currentUrl;
  try {
    currentUrl = validatePublicUrl(initialUrl.href);
  } catch {
    return fallbackResult(initialUrl);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response = null;
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      response = await fetchImpl(currentUrl.href, {
        method: "GET",
        headers: {
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
          "user-agent": "EdgeEver-LinkPreview/1.0",
        },
        redirect: "manual",
        credentials: "omit",
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel?.().catch(() => undefined);
        if (!location || hop === maxRedirects) {
          return fallbackResult(currentUrl);
        }
        const nextCandidate = new URL(location, currentUrl.href);
        currentUrl = validatePublicUrl(nextCandidate.href);
        continue;
      }
      break;
    }

    if (!response || !response.ok) {
      await response?.body?.cancel?.().catch(() => undefined);
      return fallbackResult(currentUrl);
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      await response.body?.cancel?.().catch(() => undefined);
      return fallbackResult(currentUrl);
    }

    const html = await readBoundedHtml(response, controller.signal);
    if (!html) return fallbackResult(currentUrl);
    return {
      ...extractLinkPreviewMetadata(html, currentUrl.href),
      fallback: false,
    };
  } catch {
    return fallbackResult(currentUrl);
  } finally {
    clearTimeout(timer);
  }
}
