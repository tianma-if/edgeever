export type MobileSharedPayload = {
  contentMimeType?: string | null;
  contentType?: string | null;
  contentUri?: string | null;
  mimeType?: string;
  originalName?: string | null;
  shareType?: string;
  value?: string;
};

export type MobileSharedImage = {
  mimeType: string;
  name: string;
  uri: string;
};

export type MobileWebClipDraft = {
  contentMarkdown: string;
  remoteImageUrls?: string[];
  sourceUrl: string;
  tagsText: string;
  title: string;
};

export type MobileRenderedWebPage = {
  contentHtml: string;
  finalUrl?: string;
  title?: string;
  wechatPictures?: string[];
};

export type MobileWebClipLocale = "zh-CN" | "zh-TW" | "en-US" | "es" | "de" | "fr" | "ja" | "pl" | "ru";

const webClipCopy: Record<MobileWebClipLocale, {
  capturedAtLabel: string;
  fallbackTitle: string;
  imageAlt: string;
  separator: string;
  sourceLabel: string;
  unavailableBody: string;
}> = {
  "zh-CN": {
    sourceLabel: "来源",
    capturedAtLabel: "剪藏时间",
    unavailableBody: "正文暂时无法抓取，来源链接已保留，可稍后重试。",
    fallbackTitle: "网页剪藏",
    imageAlt: "图片",
    separator: "：",
  },
  "zh-TW": {
    sourceLabel: "來源",
    capturedAtLabel: "擷取時間",
    unavailableBody: "正文暫時無法擷取，來源連結已保留，可稍後重試。",
    fallbackTitle: "網頁擷取",
    imageAlt: "圖片",
    separator: "：",
  },
  "en-US": {
    sourceLabel: "Source",
    capturedAtLabel: "Captured at",
    unavailableBody: "Could not extract the page text. The source link is kept so you can retry later.",
    fallbackTitle: "Web clip",
    imageAlt: "Image",
    separator: ": ",
  },
  es: {
    sourceLabel: "Fuente",
    capturedAtLabel: "Capturado el",
    unavailableBody: "No se pudo extraer el texto de la página. El enlace de origen se ha guardado para volver a intentarlo más tarde.",
    fallbackTitle: "Recorte web",
    imageAlt: "Imagen",
    separator: ": ",
  },
  de: {
    sourceLabel: "Quelle",
    capturedAtLabel: "Erfasst am",
    unavailableBody: "Der Text der Seite konnte nicht extrahiert werden. Der Quelllink wurde gespeichert, sodass Sie es später erneut versuchen können.",
    fallbackTitle: "Web-Clip",
    imageAlt: "Bild",
    separator: ": ",
  },
  fr: {
    sourceLabel: "Source",
    capturedAtLabel: "Date de capture",
    unavailableBody: "Impossible d'extraire le texte de la page. Le lien source est conservé pour vous permettre de réessayer ultérieurement.",
    fallbackTitle: "Capture web",
    imageAlt: "Image",
    separator: " : ",
  },
  ja: {
    sourceLabel: "出典",
    capturedAtLabel: "取り込み日時",
    unavailableBody: "本文を取り込めませんでした。出典リンクは残してあるので、あとからやり直せます。",
    fallbackTitle: "ウェブクリップ",
    imageAlt: "画像",
    separator: ": ",
  },
  pl: {
    sourceLabel: "Źródło",
    capturedAtLabel: "Zapisano",
    unavailableBody: "Nie udało się wyodrębnić treści strony. Link do źródła został zachowany, więc możesz spróbować ponownie później.",
    fallbackTitle: "Wycinek strony",
    imageAlt: "Obraz",
    separator: ": ",
  },
  ru: {
    sourceLabel: "Источник",
    capturedAtLabel: "Сохранено",
    unavailableBody: "Не удалось извлечь текст страницы. Ссылка на источник сохранена, позже можно повторить.",
    fallbackTitle: "Вырезка страницы",
    imageAlt: "Изображение",
    separator: ": ",
  },
};

const URL_PATTERN = /https?:\/\/[^\s<>"'）)]+/i;
const WECHAT_ARTICLE_HOSTS = new Set(["mp.weixin.qq.com"]);
const WECHAT_CDN_IMAGE_HOST_SUFFIXES = [".qpic.cn", ".qlogo.cn"];
const MARKDOWN_IMAGE_PATTERN = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi;
const BLOCK_TAGS = new Set([
  "article",
  "aside",
  "blockquote",
  "div",
  "figure",
  "figcaption",
  "footer",
  "header",
  "main",
  "p",
  "section",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
]);

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  middot: "·",
  nbsp: " ",
  ndash: "–",
  quot: "\"",
  rdquo: "”",
  rsquo: "’",
};

export const getSharedWebUrl = (payloads: MobileSharedPayload[]) => {
  for (const payload of payloads) {
    const value = payload.value?.trim() ?? "";
    const match = value.match(URL_PATTERN);
    if (!match) {
      continue;
    }
    try {
      const url = new URL(match[0]);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.toString();
      }
    } catch {
      // Ignore malformed text and continue looking through other payloads.
    }
  }
  return null;
};

export const getSharedImages = (payloads: MobileSharedPayload[]): MobileSharedImage[] =>
  payloads.flatMap((payload, index) => {
    const mimeType = payload.contentMimeType?.trim() || payload.mimeType?.trim() || "";
    const isImage = payload.contentType === "image" || payload.shareType === "image" || mimeType.startsWith("image/");
    const uri = payload.contentUri?.trim() || payload.value?.trim() || "";
    if (!isImage || !uri) {
      return [];
    }

    return [{
      mimeType: mimeType || "image/jpeg",
      name: payload.originalName?.trim() || `shared-image-${index + 1}`,
      uri,
    }];
  });

export const isWeChatArticleUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && WECHAT_ARTICLE_HOSTS.has(url.hostname.toLowerCase()) && url.pathname.startsWith("/s");
  } catch {
    return false;
  }
};

export const buildMobileWebClipDraft = async (
  sourceUrl: string,
  options: {
    fetcher?: typeof fetch;
    capturedAt?: Date;
    locale?: MobileWebClipLocale;
  } = {}
): Promise<MobileWebClipDraft> => {
  const fetcher = options.fetcher ?? fetch;
  const capturedAt = options.capturedAt ?? new Date();
  const locale = options.locale ?? "zh-CN";
  let html = "";
  let finalUrl = sourceUrl;

  try {
    const response = await fetcher(sourceUrl, {
      headers: {
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    finalUrl = response.url || sourceUrl;
    html = await response.text();
  } catch {
    return buildFallbackDraft(sourceUrl, capturedAt, locale);
  }

  const isWeChat = isWeChatArticleUrl(sourceUrl);
  const picturePage = isWeChat ? extractWeChatPicturePageFromHtml(html, finalUrl) : null;
  const title = picturePage?.title || extractPageTitle(html) || hostnameTitle(sourceUrl, locale);
  const articleHtml = isWeChat
    ? (picturePage ? picturePage.contentHtml : extractElementInnerHtmlById(html, "js_content"))
    : extractFirstElementInnerHtml(html, ["article", "main"]);
  return buildMobileWebClipDraftFromRenderedPage(
    sourceUrl,
    {
      contentHtml: articleHtml,
      finalUrl,
      title,
      ...(picturePage ? { wechatPictures: picturePage.wechatPictures } : {}),
    },
    { capturedAt, locale },
  );
};

export const buildMobileWebClipDraftFromRenderedPage = (
  sourceUrl: string,
  page: MobileRenderedWebPage,
  options: {
    capturedAt?: Date;
    locale?: MobileWebClipLocale;
  } = {},
): MobileWebClipDraft => {
  const capturedAt = options.capturedAt ?? new Date();
  const locale = options.locale ?? "zh-CN";
  const copy = webClipCopy[locale];
  const baseUrl = page.finalUrl || sourceUrl;
  const title = normalizeInlineText(page.title ?? "") || hostnameTitle(sourceUrl, locale);
  const wechatPictures = dedupeStrings(
    (page.wechatPictures ?? [])
      .map((value) => resolveWebUrl(decodeWeChatScriptString(value), baseUrl))
      .filter(Boolean),
  );
  const body = htmlToMarkdown(page.contentHtml, baseUrl, copy.imageAlt);

  if (!body && wechatPictures.length === 0) {
    return { ...buildFallbackDraft(sourceUrl, capturedAt, locale), title };
  }

  const pictureMarkdown = wechatPictures
    .map((url) => `![${escapeMarkdownText(copy.imageAlt)}](${url})`)
    .join("\n\n");
  const combinedBody = [pictureMarkdown, body].filter(Boolean).join("\n\n");
  const remoteImageUrls = isWeChatArticleUrl(sourceUrl)
    ? extractRehostableWeChatImageUrls(combinedBody, wechatPictures)
    : [];

  return {
    title,
    sourceUrl,
    tagsText: isWeChatArticleUrl(sourceUrl) ? "web-clip, wechat" : "web-clip",
    ...(remoteImageUrls.length > 0 ? { remoteImageUrls } : {}),
    contentMarkdown: [
      clipMetadataLine(copy.sourceLabel, `[${escapeMarkdownText(sourceUrl)}](${sourceUrl})`, copy.separator),
      clipMetadataLine(copy.capturedAtLabel, capturedAt.toISOString(), copy.separator),
      "---",
      combinedBody,
    ].join("\n\n"),
  };
};

export const extractPageTitle = (html: string) => {
  for (const property of ["og:title", "twitter:title"]) {
    const meta = findMetaContent(html, property);
    if (meta) {
      return normalizeInlineText(meta);
    }
  }

  const activityTitle = extractElementInnerHtmlById(html, "activity-name");
  if (activityTitle) {
    return normalizeInlineText(stripTags(activityTitle));
  }

  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  return titleMatch ? normalizeInlineText(stripTags(titleMatch[1])) : "";
};

export const htmlToMarkdown = (html: string, baseUrl?: string, imageAlt = "图片") => {
  if (!html.trim()) {
    return "";
  }

  let value = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template|iframe|svg|canvas)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");

  value = value.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = readAttribute(tag, "data-src") || readAttribute(tag, "data-original") || readAttribute(tag, "src");
    if (!src || src.startsWith("data:")) {
      return "";
    }
    const resolvedSrc = resolveWebUrl(src, baseUrl);
    if (!resolvedSrc) {
      return "";
    }
    const alt = normalizeInlineText(readAttribute(tag, "alt") || imageAlt);
    return `\n\n![${escapeMarkdownText(alt)}](${resolvedSrc})\n\n`;
  });

  value = value.replace(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi, (full, inner: string) => {
    const href = readAttribute(full, "href");
    const label = normalizeInlineText(stripTags(inner));
    if (!href || /^javascript:/i.test(href)) {
      return label;
    }
    const resolvedHref = resolveWebUrl(href, baseUrl);
    return resolvedHref
      ? `[${escapeMarkdownText(label || resolvedHref)}](${resolvedHref})`
      : label;
  });

  value = value
    .replace(/<h([1-6])\b[^>]*>/gi, (_tag, level: string) => `\n\n${"#".repeat(Number(level))} `)
    .replace(/<\/h[1-6]\s*>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<hr\b[^>]*>/gi, "\n\n---\n\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/li\s*>/gi, "\n")
    .replace(/<(strong|b)\b[^>]*>/gi, "**")
    .replace(/<\/(strong|b)\s*>/gi, "**")
    .replace(/<(em|i)\b[^>]*>/gi, "*")
    .replace(/<\/(em|i)\s*>/gi, "*")
    .replace(/<code\b[^>]*>/gi, "`")
    .replace(/<\/code\s*>/gi, "`")
    .replace(/<\/?blockquote\b[^>]*>/gi, "\n\n> ")
    .replace(/<\/?([a-z][a-z0-9-]*)\b[^>]*>/gi, (tag, name: string) =>
      BLOCK_TAGS.has(name.toLowerCase()) ? "\n\n" : tag.startsWith("</") ? "" : ""
    );

  return decodeHtmlEntities(value)
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

const clipMetadataLine = (label: string, value: string, separator: string) => `${label}${separator}${value}`;

const buildFallbackDraft = (
  sourceUrl: string,
  capturedAt: Date,
  locale: MobileWebClipLocale,
): MobileWebClipDraft => {
  const copy = webClipCopy[locale];
  return {
    title: hostnameTitle(sourceUrl, locale),
    sourceUrl,
    tagsText: isWeChatArticleUrl(sourceUrl) ? "web-clip, wechat" : "web-clip",
    contentMarkdown: [
      clipMetadataLine(copy.sourceLabel, `[${escapeMarkdownText(sourceUrl)}](${sourceUrl})`, copy.separator),
      clipMetadataLine(copy.capturedAtLabel, capturedAt.toISOString(), copy.separator),
      "",
      copy.unavailableBody,
    ].join("\n\n"),
  };
};

const hostnameTitle = (value: string, locale: MobileWebClipLocale = "zh-CN") => {
  try {
    return new URL(value).hostname;
  } catch {
    return webClipCopy[locale].fallbackTitle;
  }
};

const findMetaContent = (html: string, property: string) => {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const key = readAttribute(tag, "property") || readAttribute(tag, "name");
    if (key.toLowerCase() === property.toLowerCase()) {
      return decodeHtmlEntities(readAttribute(tag, "content"));
    }
  }
  return "";
};

const extractFirstElementInnerHtml = (html: string, tags: string[]) => {
  for (const tag of tags) {
    const match = html.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, "i"));
    if (match?.[1]) {
      return match[1];
    }
  }
  return "";
};

const extractElementInnerHtmlById = (html: string, id: string) => {
  const openingTagPattern = /<([a-z][a-z0-9-]*)\b[^>]*>/gi;
  let openingMatch: RegExpExecArray | null;
  while ((openingMatch = openingTagPattern.exec(html))) {
    if (readAttribute(openingMatch[0], "id") !== id) {
      continue;
    }
    const tagName = openingMatch[1].toLowerCase();
    const contentStart = openingTagPattern.lastIndex;
    const boundaryPattern = new RegExp(`<\\/?${tagName}\\b[^>]*>`, "gi");
    boundaryPattern.lastIndex = contentStart;
    let depth = 1;
    let boundaryMatch: RegExpExecArray | null;
    while ((boundaryMatch = boundaryPattern.exec(html))) {
      if (boundaryMatch[0].startsWith("</")) {
        depth -= 1;
        if (depth === 0) {
          return html.slice(contentStart, boundaryMatch.index);
        }
      } else if (!boundaryMatch[0].endsWith("/>")) {
        depth += 1;
      }
    }
    return html.slice(contentStart);
  }
  return "";
};

const readAttribute = (tag: string, name: string) => {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = tag.match(new RegExp(`(?:^|\\s)${escapedName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return decodeHtmlEntities(match?.[1] ?? match?.[2] ?? match?.[3] ?? "");
};

const stripTags = (value: string) => value.replace(/<[^>]*>/g, " ");
const normalizeInlineText = (value: string) => decodeHtmlEntities(value).replace(/\s+/g, " ").trim();
const escapeMarkdownText = (value: string) => value.replace(/([\\[\]])/g, "\\$1");
const resolveWebUrl = (value: string, baseUrl?: string) => {
  try {
    const url = baseUrl ? new URL(value, baseUrl) : new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "";
    }
    return /^https?:\/\//i.test(value) ? value : url.toString();
  } catch {
    return "";
  }
};

const decodeHtmlEntities = (value: string) =>
  value.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);?/gi, (entity, key: string) => {
    if (key.startsWith("#x") || key.startsWith("#X")) {
      const codePoint = Number.parseInt(key.slice(2), 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : entity;
    }
    if (key.startsWith("#")) {
      const codePoint = Number.parseInt(key.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : entity;
    }
    return HTML_ENTITIES[key.toLowerCase()] ?? entity;
  });

export const isWeChatCdnImageUrl = (value: string) => {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return false;
    }
    const host = url.hostname.toLowerCase();
    return WECHAT_CDN_IMAGE_HOST_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
  } catch {
    return false;
  }
};

export const preferredWeChatImageUrls = (srcUrl: string) => {
  if (!srcUrl) return [];
  const candidates: string[] = [];
  const push = (value: string) => {
    if (value && !candidates.includes(value)) {
      candidates.push(value);
    }
  };
  try {
    const parsed = new URL(srcUrl);
    if (parsed.protocol === "http:") {
      const upgraded = new URL(parsed.toString());
      upgraded.protocol = "https:";
      push(upgraded.toString());
    }
  } catch {
    return [srcUrl];
  }
  push(srcUrl);
  return candidates;
};

export const extractRehostableWeChatImageUrls = (markdown: string, extraUrls: string[] = []) => {
  const candidates: string[] = [...extraUrls];
  let match: RegExpExecArray | null;
  MARKDOWN_IMAGE_PATTERN.lastIndex = 0;
  while ((match = MARKDOWN_IMAGE_PATTERN.exec(markdown))) {
    if (match[1]) {
      candidates.push(match[1]);
    }
  }
  return dedupeStrings(candidates.filter((url) => isWeChatCdnImageUrl(url)));
};

const dedupeStrings = (values: string[]) => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
};

const decodeWeChatScriptString = (value: string) =>
  decodeHtmlEntities(
    value
      .replace(/\\x([0-9a-f]{2})/gi, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
      .replace(/\\u([0-9a-f]{4})/gi, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
      .replace(/\\\//g, "/"),
  ).trim();

const extractWeChatPicturePageFromHtml = (html: string, baseUrl: string) => {
  const jsContentHtml = extractElementInnerHtmlById(html, "js_content");
  if (!jsContentHtml) {
    return null;
  }
  const pictureContentHtml = extractElementInnerHtmlById(jsContentHtml, "js_image_content");
  if (!pictureContentHtml) {
    return null;
  }

  const descHtml = extractElementInnerHtmlById(pictureContentHtml, "js_image_desc");
  const title = extractPageTitle(html) || extractFirstClassText(pictureContentHtml, "rich_media_title");
  const wechatPictures = extractWeChatPicturesFromHtml(html, baseUrl);
  return {
    contentHtml: descHtml,
    title,
    wechatPictures,
  };
};

const extractFirstClassText = (html: string, className: string) => {
  const pattern = new RegExp(`<([a-z][a-z0-9-]*)\\b[^>]*class\\s*=\\s*(?:"[^"]*\\b${className}\\b[^"]*"|'[^']*\\b${className}\\b[^']*')[^>]*>([\\s\\S]*?)<\\/\\1\\s*>`, "i");
  const match = html.match(pattern);
  return match?.[2] ? normalizeInlineText(stripTags(match[2])) : "";
};

const extractWeChatPicturesFromHtml = (html: string, baseUrl: string) => {
  const stateScriptMatch = html.match(/<script\b[^>]*id\s*=\s*(?:"wechat-picture-state"|'wechat-picture-state')[^>]*>([\s\S]*?)<\/script\s*>/i);
  if (stateScriptMatch?.[1]) {
    try {
      const parsed = JSON.parse(stateScriptMatch[1]) as { picture_page_info_list?: unknown };
      const urls = extractCdnUrlsFromList(parsed.picture_page_info_list, baseUrl);
      if (urls.length > 0) {
        return urls;
      }
    } catch {
      // Fall through to general script/DOM extraction.
    }
  }

  const scriptMatches = html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi);
  for (const scriptMatch of scriptMatches) {
    const scriptBody = scriptMatch[1] ?? "";
    if (!scriptBody.includes("picture_page_info_list")) {
      continue;
    }
    const listSegment = extractBracketArrayAfterKey(scriptBody, "picture_page_info_list");
    if (!listSegment) {
      continue;
    }
    try {
      const parsedList = JSON.parse(listSegment);
      const urls = extractCdnUrlsFromList(parsedList, baseUrl);
      if (urls.length > 0) {
        return urls;
      }
    } catch {
      const cdnUrls: string[] = [];
      const cdnPattern = /["']?cdn_url["']?\s*:\s*(?:JsDecode\(\s*)?(["'])((?:\\.|(?!\1).)+)\1/gi;
      let cdnMatch: RegExpExecArray | null;
      while ((cdnMatch = cdnPattern.exec(listSegment))) {
        const resolved = resolveWebUrl(decodeWeChatScriptString(cdnMatch[2]), baseUrl);
        if (resolved) {
          cdnUrls.push(resolved);
        }
      }
      if (cdnUrls.length > 0) {
        return dedupeStrings(cdnUrls);
      }
    }
  }

  const imgListHtml = extractElementInnerHtmlById(html, "img_list");
  if (imgListHtml) {
    const fallbackImages: string[] = [];
    const imgTags = imgListHtml.match(/<img\b[^>]*>/gi) ?? [];
    for (const tag of imgTags) {
      const src = readAttribute(tag, "data-src") || readAttribute(tag, "data-original") || readAttribute(tag, "src");
      if (!src || src.startsWith("data:")) continue;
      const resolved = resolveWebUrl(src, baseUrl);
      if (resolved) fallbackImages.push(resolved);
    }
    return dedupeStrings(fallbackImages);
  }

  return [];
};

const extractCdnUrlsFromList = (list: unknown, baseUrl: string) => {
  if (!Array.isArray(list)) {
    return [];
  }
  const urls: string[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const rawUrl = (item as { cdn_url?: unknown }).cdn_url;
    if (typeof rawUrl !== "string") continue;
    const resolved = resolveWebUrl(decodeWeChatScriptString(rawUrl), baseUrl);
    if (resolved) {
      urls.push(resolved);
    }
  }
  return dedupeStrings(urls);
};

const extractBracketArrayAfterKey = (source: string, key: string) => {
  const keyMatch = new RegExp(`["']?${key}["']?\\s*[:=]\\s*\\[`).exec(source);
  if (!keyMatch) {
    return "";
  }
  const startIndex = keyMatch.index + keyMatch[0].length - 1;
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = startIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "\"" || ch === "'") {
      quote = ch;
    } else if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(startIndex, i + 1);
      }
    }
  }
  return "";
};
