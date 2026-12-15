const B23_SHORT_PATH_PATTERN = /^\/([A-Za-z0-9_-]{1,32})\/?$/;
const BILIBILI_VIDEO_HOSTS = new Set(["bilibili.com", "www.bilibili.com", "m.bilibili.com"]);
const BILIBILI_BVID_PATTERN = /^\/(?:mobile\/)?video\/(BV[0-9A-Za-z]{6,20})(?:\/|$)/;
const SHORT_URL_TIMEOUT_MS = 4_000;

export const normalizeB23ShortUrl = (rawUrl) => {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password || parsed.hostname.toLowerCase() !== "b23.tv") return null;
  const match = B23_SHORT_PATH_PATTERN.exec(parsed.pathname);
  if (!match) return null;
  return `https://b23.tv/${match[1]}`;
};

export const isResolvedBilibiliVideoUrl = (rawUrl) => {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (parsed.username || parsed.password) return false;
    if (!BILIBILI_VIDEO_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return BILIBILI_BVID_PATTERN.test(parsed.pathname);
  } catch {
    return false;
  }
};

export const resolveDesktopBilibiliShortUrl = async (rawUrl, fetchImpl) => {
  const targetUrl = normalizeB23ShortUrl(rawUrl);
  if (!targetUrl) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHORT_URL_TIMEOUT_MS);
  try {
    let response = await fetchImpl(targetUrl, {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status === 405) {
      response = await fetchImpl(targetUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
      });
    }
    const location = response.headers.get("location");
    if (!location) return null;
    const resolvedUrl = new URL(location, targetUrl).toString();
    if (!isResolvedBilibiliVideoUrl(resolvedUrl)) return null;
    return { resolvedUrl };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};
