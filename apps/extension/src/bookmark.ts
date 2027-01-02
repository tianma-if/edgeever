import { clipMemoTitle } from "./clip-title";

export const BOOKMARK_CARD_MARKER = "edgeever-bookmark-card" as const;

export const BOOKMARK_CATEGORY_KEYS = [
  "dev",
  "ai",
  "design",
  "product",
  "tools",
  "reading",
  "media",
  "docs",
  "life",
  "other",
] as const;

export type BookmarkCategoryKey = (typeof BOOKMARK_CATEGORY_KEYS)[number];

export const BOOKMARK_KIND_KEYS = [
  "webpage",
  "repo",
  "video",
  "docs",
  "social",
  "tool",
] as const;

export type BookmarkKindKey = (typeof BOOKMARK_KIND_KEYS)[number];

export function bookmarkMemo(tab: { url?: string; title?: string }) {
  const url = tab.url;
  if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) return null;
  return {
    title: clipMemoTitle(tab.title ?? "", url),
    contentMarkdown: `<${url}>`,
    tags: ["web-clip", "bookmark"],
  };
}

const escapeCardLabel = (label: string) =>
  label.replace(/([\\[\]])/g, "\\$1").replace(/[\r\n]+/g, " ").trim();

const encodeCardHref = (rawUrl: string): string => {
  const parsed = new URL(rawUrl);
  return parsed.href.replace(/\(/g, "%28").replace(/\)/g, "%29");
};

export function linkCardMemo(tab: { url?: string; title?: string }) {
  const rawUrl = tab.url?.trim() ?? "";
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || !URL.canParse(rawUrl)) return null;
  const parsed = new URL(rawUrl);
  if (parsed.username || parsed.password) return null;
  const title = clipMemoTitle(tab.title ?? "", rawUrl);
  const safeHref = encodeCardHref(rawUrl);
  const safeLabel = escapeCardLabel(title) || safeHref;
  return {
    title,
    contentMarkdown: `[${safeLabel}](${safeHref} "${BOOKMARK_CARD_MARKER}")`,
    tags: ["web-clip", "bookmark"],
  };
}

const TRACKING_QUERY_KEYS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "spm",
  "fbclid",
  "gclid",
  "msclkid",
  "ref",
]);

export function normalizeBookmarkUrl(rawUrl: string | undefined | null): string | null {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed || trimmed.length > 2000 || !/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) {
      return null;
    }
    parsed.hostname = parsed.hostname.toLowerCase();
    if (!parsed.hostname) return null;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.searchParams.sort();
    // Preserve SPA hash routes (`#/...` or `#!...`), strip plain anchor hashes
    if (parsed.hash && !/^#[/!]/.test(parsed.hash)) {
      parsed.hash = "";
    }
    if (parsed.pathname !== "/") {
      parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function bookmarkRecordId(normalizedUrl: string): Promise<string> {
  const encoded = new TextEncoder().encode(normalizedUrl);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  const b64 = bytesToBase64Url(new Uint8Array(digest));
  return `bm_${b64.slice(0, 28)}`;
}

export function extractBookmarkDomain(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase().replace(/^www\./, "") || parsed.hostname.toLowerCase();
  } catch {
    return "";
  }
}

const FOLDER_CATEGORY_RULES: ReadonlyArray<readonly [RegExp, BookmarkCategoryKey]> = [
  [/(?:\bai\b|llm|gpt|claude|prompt|大模型|人工智能|机器学习|深度学习|数据科学)/i, "ai"],
  [/(?:dev|code|coding|program|github|frontend|backend|fullstack|infra|cloud|rust|golang|python|typescript|react|vue|开发|编程|技术|代码|前端|后端|架构|运维|开源)/i, "dev"],
  [/(?:design|ui|ux|figma|font|color|illustration|3d|设计|视觉|排版|灵感|素材|字体)/i, "design"],
  [/(?:doc|docs|tutorial|course|manual|wiki|guide|learn|study|文档|教程|课程|学习|手册|知识)/i, "docs"],
  [/(?:product|saas|startup|business|marketing|seo|finance|invest|产品|商业|创业|运营|营销|理财|投资|财报)/i, "product"],
  [/(?:tool|utility|app|productivity|efficiency|converter|工具|效率|软件|插件|在线)/i, "tools"],
  [/(?:blog|read|article|news|rss|newsletter|weekly|博客|阅读|文章|资讯|周刊|专栏)/i, "reading"],
  [/(?:video|youtube|bilibili|podcast|music|social|community|forum|视频|影音|播客|社区|论坛|娱乐)/i, "media"],
  [/(?:shop|buy|travel|food|health|game|life|购物|生活|旅行|美食|健康|游戏)/i, "life"],
];

export function classifyBookmarkByRule(input: {
  title: string;
  url: string;
  folderPath?: string;
}): {
  domain: string;
  kindKey: BookmarkKindKey;
  categoryKey: BookmarkCategoryKey;
} {
  const domain = extractBookmarkDomain(input.url);
  let pathname = "";
  try {
    pathname = new URL(input.url).pathname.toLowerCase();
  } catch {
    pathname = "";
  }

  let kindKey: BookmarkKindKey = "webpage";
  if (
    (domain === "github.com" || domain === "gitlab.com" || domain === "codeberg.org" || domain === "gitee.com") &&
    /^\/[^/]+\/[^/]+/.test(pathname) &&
    !/^\/(?:orgs|topics|trending|settings|notifications|explore)(?:\/|$)/.test(pathname)
  ) {
    kindKey = "repo";
  } else if (
    domain === "youtube.com" ||
    domain === "youtu.be" ||
    domain === "m.youtube.com" ||
    domain === "bilibili.com" ||
    domain === "b23.tv" ||
    domain === "vimeo.com" ||
    domain === "xiaoyuzhoufm.com"
  ) {
    kindKey = "video";
  } else if (
    domain.startsWith("docs.") ||
    domain.startsWith("developer.") ||
    domain === "developer.mozilla.org" ||
    domain === "devdocs.io" ||
    domain.endsWith(".readthedocs.io") ||
    /\/(?:docs|documentation|reference|manual|guide|api)(?:\/|$)/.test(pathname)
  ) {
    kindKey = "docs";
  } else if (
    domain === "x.com" ||
    domain === "twitter.com" ||
    domain === "reddit.com" ||
    domain.endsWith(".reddit.com") ||
    domain === "xiaohongshu.com" ||
    domain === "zhihu.com" ||
    domain.endsWith(".zhihu.com") ||
    domain === "news.ycombinator.com" ||
    domain === "v2ex.com" ||
    domain === "bsky.app" ||
    domain === "threads.net" ||
    domain === "threads.com" ||
    domain === "linux.do"
  ) {
    kindKey = "social";
  } else if (
    domain === "figma.com" ||
    domain === "excalidraw.com" ||
    domain === "notion.so" ||
    domain === "linear.app" ||
    domain === "ray.so" ||
    domain === "canva.com" ||
    domain === "chatgpt.com" ||
    domain === "claude.ai"
  ) {
    kindKey = "tool";
  }

  const folderText = (input.folderPath ?? "").trim();
  for (const [pattern, category] of FOLDER_CATEGORY_RULES) {
    if (folderText && pattern.test(folderText)) {
      return { domain, kindKey, categoryKey: category };
    }
  }

  // Secondary inference from domain & title when folder name is generic (e.g. "Bookmarks Bar")
  if (
    domain === "huggingface.co" ||
    domain === "openai.com" ||
    domain === "chatgpt.com" ||
    domain === "claude.ai" ||
    domain === "anthropic.com" ||
    domain === "deepseek.com" ||
    domain === "openrouter.ai" ||
    domain === "replicate.com"
  ) {
    return { domain, kindKey, categoryKey: "ai" };
  }
  if (
    kindKey === "repo" ||
    domain === "github.com" ||
    domain === "gitlab.com" ||
    domain === "stackoverflow.com" ||
    domain === "npmjs.com" ||
    domain === "crates.io" ||
    domain === "pypi.org" ||
    domain === "cloudflare.com" ||
    domain === "vercel.com"
  ) {
    return { domain, kindKey, categoryKey: "dev" };
  }
  if (
    domain === "figma.com" ||
    domain === "dribbble.com" ||
    domain === "behance.net" ||
    domain === "pinterest.com" ||
    domain === "canva.com"
  ) {
    return { domain, kindKey, categoryKey: "design" };
  }
  if (kindKey === "docs") {
    return { domain, kindKey, categoryKey: "docs" };
  }
  if (kindKey === "video" || kindKey === "social") {
    return { domain, kindKey, categoryKey: "media" };
  }
  if (kindKey === "tool") {
    return { domain, kindKey, categoryKey: "tools" };
  }
  if (
    domain === "medium.com" ||
    domain.endsWith(".substack.com") ||
    domain === "sspai.com" ||
    domain === "36kr.com"
  ) {
    return { domain, kindKey, categoryKey: "reading" };
  }

  const titleText = input.title.trim();
  for (const [pattern, category] of FOLDER_CATEGORY_RULES) {
    if (titleText && pattern.test(titleText)) {
      return { domain, kindKey, categoryKey: category };
    }
  }

  return { domain, kindKey, categoryKey: "other" };
}
