import { mergeAttributes, Node } from "@tiptap/core";
import { decodeString } from "micromark-util-decode-string";
import { openBlockSource } from "./markdown-block-start";

export const VIDEO_EMBED_NODE_TYPE = "edgeeverVideoEmbed" as const;
export const VIDEO_EMBED_MARKDOWN_MARKER = "edgeever-video-embed" as const;
export const VIDEO_EMBED_PROVIDERS = ["bilibili", "youtube", "direct"] as const;
export type VideoEmbedProvider = (typeof VIDEO_EMBED_PROVIDERS)[number];

export const VIDEO_EMBED_ALLOWED_IFRAME_HOSTS = new Set<string>([
  "player.bilibili.com",
  "www.youtube-nocookie.com",
]);

export type ParsedExternalVideo = {
  provider: VideoEmbedProvider;
  sourceUrl: string;
  embedUrl: string | null;
  videoId: string;
  isShortLink: boolean;
};

export type VideoEmbedAttributes = {
  url: string;
  resolvedUrl: string;
  provider: VideoEmbedProvider;
  embedUrl: string;
  title: string;
  collapsed: boolean;
};

const YOUTUBE_HOSTS = new Set<string>([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtube-nocookie.com",
]);

const BILIBILI_HOSTS = new Set<string>([
  "bilibili.com",
  "www.bilibili.com",
  "m.bilibili.com",
  "player.bilibili.com",
  "b23.tv",
]);

const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{6,32}$/;
const BILIBILI_BVID_PATTERN = /^BV[0-9A-Za-z]{6,20}$/;
const B23_SHORT_PATH_PATTERN = /^\/([A-Za-z0-9_-]{1,32})\/?$/;
const DIRECT_VIDEO_EXTENSION_PATTERN = /\.(?:mp4|webm)$/i;
const VIDEO_EMBED_MARKDOWN_PATTERN =
  /^[ \t]*\[((?:\\.|[^[\]\\])+)\]\(([^\s)]+)\s+"edgeever-video-embed"\)[ \t]*(?:\n+|$)/;

const normalizeString = (value: unknown, limit = 2048) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";

const parseStartSeconds = (raw: string | null): number => {
  if (!raw) return 0;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Number.isFinite(seconds) && seconds > 0 && seconds <= 86_400 ? seconds : 0;
  }
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(trimmed);
  if (!match || (!match[1] && !match[2] && !match[3])) return 0;
  const hours = Number.parseInt(match[1] ?? "0", 10);
  const minutes = Number.parseInt(match[2] ?? "0", 10);
  const seconds = Number.parseInt(match[3] ?? "0", 10);
  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total > 0 && total <= 86_400 ? total : 0;
};

const parseYouTubeUrl = (parsed: URL): ParsedExternalVideo | null => {
  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  const segments = parsed.pathname.split("/").filter(Boolean);
  let videoId = "";
  if (host === "youtu.be") {
    videoId = segments[0] ?? "";
  } else if (host === "www.youtube-nocookie.com") {
    if (segments[0] === "embed") videoId = segments[1] ?? "";
  } else if (segments[0] === "watch" || parsed.pathname === "/") {
    videoId = parsed.searchParams.get("v") ?? "";
  } else if (segments[0] === "shorts" || segments[0] === "live" || segments[0] === "embed") {
    videoId = segments[1] ?? "";
  }

  if (!YOUTUBE_ID_PATTERN.test(videoId)) return null;
  const start = parseStartSeconds(parsed.searchParams.get("t") ?? parsed.searchParams.get("start"));
  const embed = new URL(`https://www.youtube-nocookie.com/embed/${videoId}`);
  if (start > 0) embed.searchParams.set("start", String(start));

  return {
    provider: "youtube",
    sourceUrl: parsed.toString(),
    embedUrl: embed.toString(),
    videoId,
    isShortLink: false,
  };
};

const buildBilibiliEmbedUrl = (bvid: string, page: number, start: number) => {
  const embed = new URL("https://player.bilibili.com/player.html");
  embed.searchParams.set("bvid", bvid);
  if (page > 1) embed.searchParams.set("page", String(page));
  if (start > 0) embed.searchParams.set("t", String(start));
  embed.searchParams.set("autoplay", "0");
  return embed.toString();
};

const parseBilibiliUrl = (parsed: URL): ParsedExternalVideo | null => {
  const host = parsed.hostname.toLowerCase();
  if (!BILIBILI_HOSTS.has(host)) return null;

  if (host === "b23.tv") {
    const shortMatch = B23_SHORT_PATH_PATTERN.exec(parsed.pathname);
    if (!shortMatch) return null;
    const code = shortMatch[1]!;
    if (BILIBILI_BVID_PATTERN.test(code)) {
      return {
        provider: "bilibili",
        sourceUrl: `https://www.bilibili.com/video/${code}`,
        embedUrl: buildBilibiliEmbedUrl(code, 1, 0),
        videoId: code,
        isShortLink: false,
      };
    }
    return {
      provider: "bilibili",
      sourceUrl: `https://b23.tv/${code}`,
      embedUrl: null,
      videoId: "",
      isShortLink: true,
    };
  }

  const rawPage = Number.parseInt(
    parsed.searchParams.get("p") ?? parsed.searchParams.get("page") ?? "1",
    10,
  );
  const page = Number.isFinite(rawPage) && rawPage >= 1 && rawPage <= 999 ? rawPage : 1;
  const start = parseStartSeconds(parsed.searchParams.get("t") ?? parsed.searchParams.get("start_progress"));

  if (host === "player.bilibili.com") {
    if (parsed.pathname !== "/player.html") return null;
    const bvid = parsed.searchParams.get("bvid") ?? "";
    if (!BILIBILI_BVID_PATTERN.test(bvid)) return null;
    return {
      provider: "bilibili",
      sourceUrl: `https://www.bilibili.com/video/${bvid}${page > 1 ? `?p=${page}` : ""}`,
      embedUrl: buildBilibiliEmbedUrl(bvid, page, start),
      videoId: bvid,
      isShortLink: false,
    };
  }

  const match = /^\/(?:mobile\/)?video\/(BV[0-9A-Za-z]{6,20})(?:\/|$)/.exec(parsed.pathname);
  if (!match) return null;
  const bvid = match[1]!;
  return {
    provider: "bilibili",
    sourceUrl: parsed.toString(),
    embedUrl: buildBilibiliEmbedUrl(bvid, page, start),
    videoId: bvid,
    isShortLink: false,
  };
};

export const parseExternalVideoUrl = (rawUrl: string): ParsedExternalVideo | null => {
  const trimmed = rawUrl.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;

  const youtube = parseYouTubeUrl(parsed);
  if (youtube) return youtube;

  const bilibili = parseBilibiliUrl(parsed);
  if (bilibili) return bilibili;

  if (DIRECT_VIDEO_EXTENSION_PATTERN.test(parsed.pathname)) {
    const canonical = parsed.toString();
    return {
      provider: "direct",
      sourceUrl: canonical,
      embedUrl: canonical,
      videoId: "",
      isShortLink: false,
    };
  }

  return null;
};

export const isBilibiliShortVideoUrl = (rawUrl: string): boolean => {
  const parsed = parseExternalVideoUrl(rawUrl);
  return Boolean(parsed && parsed.provider === "bilibili" && parsed.isShortLink);
};

export const isAllowedVideoEmbedIframeSrc = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && VIDEO_EMBED_ALLOWED_IFRAME_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
};

export const normalizeVideoEmbedAttributes = (value: unknown): VideoEmbedAttributes | null => {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const rawUrl = normalizeString(input.url);
  const parsedPrimary = parseExternalVideoUrl(rawUrl);
  if (!parsedPrimary) return null;

  const rawResolved = normalizeString(input.resolvedUrl);
  const parsedResolved = rawResolved ? parseExternalVideoUrl(rawResolved) : null;
  const effective = parsedResolved && !parsedResolved.isShortLink && parsedResolved.provider === parsedPrimary.provider
    ? parsedResolved
    : parsedPrimary;

  return {
    url: parsedPrimary.sourceUrl,
    resolvedUrl: parsedResolved && !parsedResolved.isShortLink && parsedResolved.provider === parsedPrimary.provider
      ? parsedResolved.sourceUrl
      : "",
    provider: effective.provider,
    embedUrl: effective.embedUrl ?? "",
    title: normalizeString(input.title, 300),
    collapsed: input.collapsed === true || input.collapsed === "true",
  };
};

const escapeMarkdownLinkLabel = (label: string) =>
  label.replace(/([\\[\]])/g, "\\$1").replace(/[\r\n]+/g, " ");

export const videoEmbedToMarkdown = (attributes: VideoEmbedAttributes): string => {
  const effectiveUrl = attributes.resolvedUrl || attributes.url;
  const label = attributes.title || effectiveUrl;
  return `[${escapeMarkdownLinkLabel(label)}](${effectiveUrl} "${VIDEO_EMBED_MARKDOWN_MARKER}")`;
};

export const VideoEmbed = Node.create({
  name: VIDEO_EMBED_NODE_TYPE,
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      url: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-video-url") || "",
        renderHTML: (attributes) => ({ "data-video-url": String(attributes.url || "") }),
      },
      resolvedUrl: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-video-resolved-url") || "",
        renderHTML: (attributes) => attributes.resolvedUrl
          ? { "data-video-resolved-url": String(attributes.resolvedUrl) }
          : {},
      },
      provider: {
        default: "youtube",
        parseHTML: (element) => element.getAttribute("data-video-provider") || "youtube",
        renderHTML: (attributes) => ({ "data-video-provider": String(attributes.provider || "youtube") }),
      },
      embedUrl: {
        default: "",
        parseHTML: (element) => {
          const rawUrl = element.getAttribute("data-video-resolved-url") || element.getAttribute("data-video-url") || "";
          return parseExternalVideoUrl(rawUrl)?.embedUrl ?? "";
        },
        renderHTML: (attributes) => {
          const normalized = normalizeVideoEmbedAttributes(attributes);
          return normalized?.embedUrl ? { "data-video-embed-url": normalized.embedUrl } : {};
        },
      },
      title: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-video-title") || "",
        renderHTML: (attributes) => attributes.title ? { "data-video-title": String(attributes.title) } : {},
      },
      collapsed: {
        default: false,
        parseHTML: (element) => element.getAttribute("data-video-collapsed") === "true",
        renderHTML: (attributes) => attributes.collapsed ? { "data-video-collapsed": "true" } : {},
      },
    };
  },

  parseHTML() {
    return [{
      tag: 'figure[data-type="edgeever-video-embed"]',
      getAttrs: (element) => {
        if (!(element instanceof HTMLElement)) return false;
        const normalized = normalizeVideoEmbedAttributes({
          url: element.getAttribute("data-video-url") ?? "",
          resolvedUrl: element.getAttribute("data-video-resolved-url") ?? "",
          title: element.getAttribute("data-video-title") ?? "",
          collapsed: element.getAttribute("data-video-collapsed") === "true",
        });
        return normalized ? normalized : false;
      },
    }];
  },

  renderHTML({ HTMLAttributes }) {
    const normalized = normalizeVideoEmbedAttributes({
      url: HTMLAttributes["data-video-url"],
      resolvedUrl: HTMLAttributes["data-video-resolved-url"],
      title: HTMLAttributes["data-video-title"],
      collapsed: HTMLAttributes["data-video-collapsed"],
    });
    const href = normalized?.resolvedUrl || normalized?.url || "";
    const label = normalized?.title || href || "Video";
    return [
      "figure",
      mergeAttributes(HTMLAttributes, {
        "data-type": "edgeever-video-embed",
        class: "edgeever-video-embed",
        contenteditable: "false",
      }),
      href
        ? ["figcaption", {}, ["a", { href, target: "_blank", rel: "noopener noreferrer" }, label]]
        : ["figcaption", {}, label],
    ];
  },

  parseMarkdown: (token) => ({
    type: VIDEO_EMBED_NODE_TYPE,
    attrs: token.attrs,
  }),

  renderMarkdown: (node) => {
    const attributes = normalizeVideoEmbedAttributes(node.attrs);
    return attributes ? videoEmbedToMarkdown(attributes) : "";
  },

  markdownTokenizer: {
    name: VIDEO_EMBED_NODE_TYPE,
    level: "block",
    start(source: string) {
      return openBlockSource(source).indexOf(`"${VIDEO_EMBED_MARKDOWN_MARKER}"`);
    },
    tokenize(source: string) {
      const match = VIDEO_EMBED_MARKDOWN_PATTERN.exec(source);
      if (!match) return undefined;
      const label = decodeString(match[1]!);
      const url = match[2]!;
      const parsed = parseExternalVideoUrl(url);
      if (!parsed) return undefined;
      const attrs = normalizeVideoEmbedAttributes({
        url: parsed.sourceUrl,
        title: label === url || label === parsed.sourceUrl ? "" : label,
      });
      if (!attrs) return undefined;
      return {
        type: VIDEO_EMBED_NODE_TYPE,
        raw: match[0],
        attrs,
      };
    },
  },
});
