import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type RepoDocLocale = "zh-CN" | "en-US";
export type RepoDocSlug = "plugins" | "plugin-marketplace-policy";
export type RepoDocId =
  | "plugins-zh"
  | "plugins-en"
  | "plugin-marketplace-policy-zh"
  | "plugin-marketplace-policy-en";

export interface RepoDocDefinition {
  id: RepoDocId;
  slug: RepoDocSlug;
  locale: RepoDocLocale;
  repoFile: string;
  sitePath: string;
  rawPath: string;
  eyebrow: string;
  description: string;
  relatedDocPath: string;
  relatedDocLabel: string;
  showAiPrompt: boolean;
}

export const GITHUB_REPO_BLOB_BASE = "https://github.com/tianma-if/edgeever/blob/main";
export const SITE_ORIGIN = "https://edgeever.org";

export const REPO_DOCS: Record<RepoDocId, RepoDocDefinition> = {
  "plugins-zh": {
    id: "plugins-zh",
    slug: "plugins",
    locale: "zh-CN",
    repoFile: "docs/plugin-development.zh-CN.md",
    sitePath: "/docs/plugins/",
    rawPath: "/docs/plugins.md",
    eyebrow: "开发者文档 · Plugin API v2",
    description:
      "EdgeEver 客户端插件（@edgeever/plugin-api）与无代码主题扩展开发指南：清单规范、API 命名空间、自定义工作台与仪表盘、桌面窗口材质、结构化笔记编辑、事件与错误码速查。",
    relatedDocPath: "/docs/plugin-marketplace-policy/",
    relatedDocLabel: "官方插件市场上架政策",
    showAiPrompt: true,
  },
  "plugins-en": {
    id: "plugins-en",
    slug: "plugins",
    locale: "en-US",
    repoFile: "docs/plugin-development.md",
    sitePath: "/en/docs/plugins/",
    rawPath: "/en/docs/plugins.md",
    eyebrow: "Developer Docs · Plugin API v2",
    description:
      "EdgeEver client plugin (@edgeever/plugin-api) and codeless theme guide: manifest contract, API namespaces, custom workbenches & dashboards, desktop window materials, structured note editing, events, and error codes.",
    relatedDocPath: "/en/docs/plugin-marketplace-policy/",
    relatedDocLabel: "Plugin Marketplace Policy",
    showAiPrompt: true,
  },
  "plugin-marketplace-policy-zh": {
    id: "plugin-marketplace-policy-zh",
    slug: "plugin-marketplace-policy",
    locale: "zh-CN",
    repoFile: "docs/plugin-marketplace-policy.zh-CN.md",
    sitePath: "/docs/plugin-marketplace-policy/",
    rawPath: "/docs/plugin-marketplace-policy.md",
    eyebrow: "插件生态 · 收录规范",
    description:
      "EdgeEver 官方插件市场与社区目录上架政策：开源源码要求、许可证合规、版本可追溯性及持续上架资格说明。",
    relatedDocPath: "/docs/plugins/",
    relatedDocLabel: "插件开发与 API 文档",
    showAiPrompt: false,
  },
  "plugin-marketplace-policy-en": {
    id: "plugin-marketplace-policy-en",
    slug: "plugin-marketplace-policy",
    locale: "en-US",
    repoFile: "docs/plugin-marketplace-policy.md",
    sitePath: "/en/docs/plugin-marketplace-policy/",
    rawPath: "/en/docs/plugin-marketplace-policy.md",
    eyebrow: "Plugin Ecosystem · Policy",
    description:
      "EdgeEver Official Plugin Marketplace and Community Directory submission policy: open-source source code requirements, OSI licenses, release traceability, and ongoing listing eligibility.",
    relatedDocPath: "/en/docs/plugins/",
    relatedDocLabel: "Plugin API & Development Guide",
    showAiPrompt: false,
  },
};

const DOC_ROUTE_BY_FILENAME: Record<string, { sitePath: string; rawPath: string }> = {
  "plugin-development.zh-CN.md": {
    sitePath: "/docs/plugins/",
    rawPath: "/docs/plugins.md",
  },
  "plugin-development.md": {
    sitePath: "/en/docs/plugins/",
    rawPath: "/en/docs/plugins.md",
  },
  "plugin-marketplace-policy.zh-CN.md": {
    sitePath: "/docs/plugin-marketplace-policy/",
    rawPath: "/docs/plugin-marketplace-policy.md",
  },
  "plugin-marketplace-policy.md": {
    sitePath: "/en/docs/plugin-marketplace-policy/",
    rawPath: "/en/docs/plugin-marketplace-policy.md",
  },
};

const ALERT_LABELS: Record<
  RepoDocLocale,
  Record<"NOTE" | "TIP" | "IMPORTANT" | "WARNING" | "CAUTION", string>
> = {
  "zh-CN": {
    NOTE: "说明",
    TIP: "提示",
    IMPORTANT: "重要",
    WARNING: "注意",
    CAUTION: "警示",
  },
  "en-US": {
    NOTE: "Note",
    TIP: "Tip",
    IMPORTANT: "Important",
    WARNING: "Warning",
    CAUTION: "Caution",
  },
};

function findRepoRoot(): string {
  const candidates = [
    process.cwd(),
    path.dirname(fileURLToPath(import.meta.url)),
  ];

  for (const startDir of candidates) {
    let current = path.resolve(startDir);
    for (let depth = 0; depth < 8; depth += 1) {
      if (
        existsSync(path.join(current, "docs", "plugin-development.md")) &&
        existsSync(path.join(current, "package.json"))
      ) {
        return current;
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }

  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
}

const REPO_ROOT = findRepoRoot();

export function getRepoFileAbsolutePath(repoFile: string): string {
  return path.resolve(REPO_ROOT, repoFile);
}

export function getRepoGithubBlobUrl(repoFile: string): string {
  return `${GITHUB_REPO_BLOB_BASE}/${repoFile.replace(/^\/+/, "")}`;
}

export function readRepoDocSource(id: RepoDocId): string {
  const def = REPO_DOCS[id];
  return readFileSync(getRepoFileAbsolutePath(def.repoFile), "utf8");
}

export function resolveRepoDocLink(
  href: string,
  options: {
    repoFile: string;
    mode: "site" | "raw";
    siteOrigin?: string;
    githubBlobBase?: string;
  },
): string {
  const trimmed = href.trim();
  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("/") ||
    /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed)
  ) {
    return href;
  }

  const hashIndex = trimmed.indexOf("#");
  const cleanTarget = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
  const hash = hashIndex >= 0 ? trimmed.slice(hashIndex) : "";
  const siteOrigin = (options.siteOrigin ?? SITE_ORIGIN).replace(/\/$/, "");
  const githubBlobBase = (options.githubBlobBase ?? GITHUB_REPO_BLOB_BASE).replace(/\/$/, "");

  const sourceDir = path.posix.dirname(options.repoFile);
  const resolvedRepoPath = path.posix.normalize(path.posix.join(sourceDir, cleanTarget));

  if (resolvedRepoPath.startsWith("docs/")) {
    const docBasename = resolvedRepoPath.slice("docs/".length);
    const mapped = DOC_ROUTE_BY_FILENAME[docBasename];
    if (mapped) {
      return options.mode === "site"
        ? `${mapped.sitePath}${hash}`
        : `${siteOrigin}${mapped.rawPath}${hash}`;
    }
  }

  const normalizedRepoPath = resolvedRepoPath.replace(/^(\.\.\/)+/, "").replace(/^\/+/, "");
  return `${githubBlobBase}/${normalizedRepoPath}${hash}`;
}

function rewriteLinksOutsideInlineCode(
  line: string,
  rewriter: (href: string) => string,
): string {
  const segments = line.split(/(`+[^`]*`+)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) {
        return segment;
      }
      return segment.replace(/(!?\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (match, prefix, href, suffix) => {
        if (prefix.startsWith("![")) {
          return match;
        }
        return `${prefix}${rewriter(href)}${suffix}`;
      });
    })
    .join("");
}

export function rewriteMarkdownLinks(
  markdown: string,
  options: {
    repoFile: string;
    mode: "site" | "raw";
    siteOrigin?: string;
    githubBlobBase?: string;
  },
): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let activeFence: string | null = null;

  const rewritten = lines.map((line) => {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!activeFence) {
        activeFence = marker[0].repeat(marker.length);
      } else if (marker[0] === activeFence[0] && marker.length >= activeFence.length) {
        activeFence = null;
      }
      return line;
    }

    if (activeFence) {
      return line;
    }

    return rewriteLinksOutsideInlineCode(line, (href) => resolveRepoDocLink(href, options));
  });

  return rewritten.join("\n");
}

function stripLeadingTitleAndLocaleLink(markdown: string): {
  title: string;
  body: string;
} {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let title = "";
  let index = 0;

  while (index < lines.length && lines[index].trim() === "") {
    index += 1;
  }

  const h1Match = lines[index]?.match(/^#\s+(.+?)\s*$/);
  if (h1Match) {
    title = h1Match[1].trim();
    index += 1;
  }

  while (index < lines.length && lines[index].trim() === "") {
    index += 1;
  }

  // Drop the standalone repo-only language switcher link line (e.g. "[English](plugin-development.md)").
  if (
    lines[index] &&
    /^\[(English|简体中文)\]\([^)]+\.md\)\s*$/i.test(lines[index].trim())
  ) {
    index += 1;
    while (index < lines.length && lines[index].trim() === "") {
      index += 1;
    }
  }

  return {
    title,
    body: lines.slice(index).join("\n"),
  };
}

function stripStaticTocSection(markdown: string): string {
  const lines = markdown.split("\n");
  const result: string[] = [];
  let skippingToc = false;
  let activeFence: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!activeFence) {
        activeFence = marker[0].repeat(marker.length);
      } else if (marker[0] === activeFence[0] && marker.length >= activeFence.length) {
        activeFence = null;
      }
    }

    if (!activeFence && /^##\s+(目录|Table of Contents)\s*$/i.test(line.trim())) {
      // Also pop a directly preceding standalone horizontal rule if present.
      while (result.length > 0 && result[result.length - 1].trim() === "") {
        result.pop();
      }
      if (result.length > 0 && /^---+$/.test(result[result.length - 1].trim())) {
        result.pop();
      }
      skippingToc = true;
      continue;
    }

    if (skippingToc) {
      if (!activeFence && /^##\s+/.test(line.trim())) {
        skippingToc = false;
        result.push("", line);
      }
      continue;
    }

    result.push(line);
  }

  return result.join("\n").replace(/^\n+/, "");
}

export function prepareRepoDocForSite(
  rawMarkdown: string,
  options: { repoFile: string; siteOrigin?: string; githubBlobBase?: string },
): { title: string; markdown: string } {
  const { title, body } = stripLeadingTitleAndLocaleLink(rawMarkdown);
  const withoutToc = stripStaticTocSection(body);
  const markdown = rewriteMarkdownLinks(withoutToc, {
    ...options,
    mode: "site",
  });
  return { title, markdown };
}

export function prepareRepoDocForRaw(
  rawMarkdown: string,
  options: { repoFile: string; siteOrigin?: string; githubBlobBase?: string },
): string {
  return rewriteMarkdownLinks(rawMarkdown, {
    ...options,
    mode: "raw",
  });
}

export function postProcessDocHtml(html: string, locale: RepoDocLocale): string {
  const alertTransformed = html.replace(
    /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:<br\s*\/?>|\s)*([\s\S]*?)<\/blockquote>/gi,
    (_match, rawType: string, innerHtml: string) => {
      const type = rawType.toUpperCase() as keyof (typeof ALERT_LABELS)["zh-CN"];
      const label = ALERT_LABELS[locale][type] ?? type;
      const tone = type.toLowerCase();
      return `<div class="doc-callout doc-callout-${tone}" role="note"><p class="doc-callout-title">${label}</p><div class="doc-callout-body"><p>${innerHtml}</div></div>`;
    },
  );

  // Wrap tables so wide API reference matrices scroll smoothly on mobile without breaking layout.
  return alertTransformed.replace(
    /<table>([\s\S]*?)<\/table>/g,
    '<div class="doc-table-wrap"><table>$1</table></div>',
  );
}

export function buildAiPluginPrompt(locale: RepoDocLocale, siteOrigin = SITE_ORIGIN): string {
  const origin = siteOrigin.replace(/\/$/, "");
  if (locale === "zh-CN") {
    return `请先阅读 EdgeEver 插件开发与 API 文档：${origin}/docs/plugins.md
然后基于 @edgeever/plugin-api（apiVersion: "2"）帮我设计并实现一个 EdgeEver 客户端插件：
1. 生成合规的 manifest.json（声明最小必需 permissions、networkHosts 和 settings Schema）与单文件打包入口 main.js（可附带 styles.css）。
2. 所有笔记、结构化笔记、工作区面板、编辑器或设置交互严格遵守文档中的并发校验、生命周期回收和平台能力边界。
3. 告诉我本地构建命令以及如何通过 GitHub Release 或本地 Manifest 地址加载调试。

我要实现的插件功能是：[在这里描述你的插件需求]`;
  }

  return `First read the EdgeEver Plugin API & Development Guide at: ${origin}/en/docs/plugins.md
Then design and build an EdgeEver client plugin using @edgeever/plugin-api (apiVersion: "2"):
1. Create a valid manifest.json (minimal permissions, networkHosts, and host-managed settings schema) plus a single-file bundle entry main.js (and optional styles.css).
2. Follow the concurrency checks, disposal lifecycle, and platform capability rules documented in the guide.
3. Provide the build command and instructions to test locally via a Manifest URL or distribute via GitHub Releases.

The plugin I want to build is: [describe your plugin idea here]`;
}
