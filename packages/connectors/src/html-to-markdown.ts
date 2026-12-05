const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  copy: "©",
};

export const decodeHtmlEntities = (value: string): string =>
  value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    if (entity.startsWith("#")) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });

/**
 * Lightweight, zero-dependency HTML-to-Markdown converter safe for both
 * Cloudflare Workers and Node/Electron runtimes.
 */
export const htmlToCleanMarkdown = (html: string): string => {
  if (!html || !html.trim()) return "";

  let text = html
    // Remove non-content elements completely
    .replace(/<(script|style|head|noscript|iframe|object|embed|svg)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  // Convert code blocks before inline tags
  text = text.replace(/<pre[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi, (_m, code: string) => {
    const cleaned = decodeHtmlEntities(code.replace(/<[^>]+>/g, "")).trim();
    return `\n\n\`\`\`\n${cleaned}\n\`\`\`\n\n`;
  });
  text = text.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_m, code: string) => {
    const cleaned = decodeHtmlEntities(code.replace(/<[^>]+>/g, "")).trim();
    return `\n\n\`\`\`\n${cleaned}\n\`\`\`\n\n`;
  });

  // Headings
  for (let level = 1; level <= 6; level += 1) {
    const pattern = new RegExp(`<h${level}[^>]*>([\\s\\S]*?)<\\/h${level}>`, "gi");
    text = text.replace(pattern, (_m, inner: string) => {
      const heading = decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      return heading ? `\n\n${"#".repeat(level)} ${heading}\n\n` : "\n\n";
    });
  }

  // Images
  text = text.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim();
    const alt = decodeHtmlEntities((altMatch?.[1] ?? altMatch?.[2] ?? altMatch?.[3] ?? "").trim());
    if (!src || src.startsWith("cid:") || src.startsWith("data:")) return alt ? ` ${alt} ` : "";
    return `![${alt}](${src})`;
  });

  // Links
  text = text.replace(/<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi, (_m, h1: string, h2: string, h3: string, inner: string) => {
    const href = (h1 ?? h2 ?? h3 ?? "").trim();
    const label = decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (!href || href.startsWith("javascript:")) return label;
    if (!label || label === href) return href;
    return `[${label}](${href})`;
  });

  // Inline formatting
  text = text
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => {
      const content = inner.trim();
      return content ? `**${content}**` : "";
    })
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => {
      const content = inner.trim();
      return content ? `*${content}*` : "";
    })
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
      const content = decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).trim();
      return content ? `\`${content}\`` : "";
    });

  // Blockquotes
  text = text.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const plain = decodeHtmlEntities(inner.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).trim();
    if (!plain) return "\n\n";
    return `\n\n${plain.split("\n").map((line) => `> ${line.trim()}`).join("\n")}\n\n`;
  });

  // Lists & structural blocks
  text = text
    .replace(/<hr\b[^>]*\/?>/gi, "\n\n---\n\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/li>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|header|footer|tr|table|ul|ol)>/gi, "\n\n")
    .replace(/<(td|th)\b[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, "");

  text = decodeHtmlEntities(text)
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return text;
};
