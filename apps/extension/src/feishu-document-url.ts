export function isFeishuDocument(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)(feishu\.cn|larksuite\.com)$/.test(url.hostname)
      && /^\/(wiki|docx|docs)\/[^/]+\/?$/.test(url.pathname);
  } catch { return false; }
}
