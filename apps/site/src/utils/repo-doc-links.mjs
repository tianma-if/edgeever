import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const GITHUB_REPO_BLOB_BASE = "https://github.com/tianma-if/edgeever/blob/main";
export const SITE_ORIGIN = "https://edgeever.org";

export const DOC_ROUTE_BY_FILENAME = {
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
  "manual-deploy.zh-CN.md": {
    sitePath: "/manual-deploy/",
  },
  "manual-deploy.md": {
    sitePath: "/en/manual-deploy/",
  },
  "deploy-docker.zh-CN.md": {
    sitePath: "/docker-deploy/",
  },
  "deploy-docker.md": {
    sitePath: "/en/docker-deploy/",
  },
};

export function findRepoRoot() {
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

export const REPO_ROOT = findRepoRoot();

export function resolveRepoDocLink(href, options) {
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
      if (options.mode === "site") {
        return `${mapped.sitePath}${hash}`;
      }
      if (mapped.rawPath) {
        return `${siteOrigin}${mapped.rawPath}${hash}`;
      }
    }
  }

  const normalizedRepoPath = resolvedRepoPath.replace(/^(\.\.\/)+/, "").replace(/^\/+/, "");
  return `${githubBlobBase}/${normalizedRepoPath}${hash}`;
}

function rewriteLinksOutsideInlineCode(line, rewriter) {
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

export function rewriteMarkdownLinks(markdown, options) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let activeFence = null;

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

export function getRepoDocsRelativePath(filePathOrUrl, repoRoot = REPO_ROOT) {
  if (!filePathOrUrl) {
    return null;
  }

  let filePath;
  if (filePathOrUrl instanceof URL) {
    if (filePathOrUrl.protocol !== "file:") return null;
    filePath = fileURLToPath(filePathOrUrl);
  } else if (typeof filePathOrUrl === "string") {
    filePath = filePathOrUrl.startsWith("file:") ? fileURLToPath(filePathOrUrl) : filePathOrUrl;
  } else {
    return null;
  }

  const relativePath = path.relative(repoRoot, path.resolve(filePath)).split(path.sep).join("/");
  if (!relativePath.startsWith("docs/") || relativePath.startsWith("../")) {
    return null;
  }

  return relativePath;
}

export function wrapMarkdownProcessorForRepoDocs(processor, options = {}) {
  if (!processor || typeof processor.createRenderer !== "function") {
    return processor;
  }

  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const originalCreateRenderer = processor.createRenderer.bind(processor);

  return {
    ...processor,
    async createRenderer(rendererOptions) {
      const renderer = await originalCreateRenderer(rendererOptions);
      const originalRender = renderer.render.bind(renderer);

      return {
        ...renderer,
        render(content, renderOptions) {
          const repoFile = getRepoDocsRelativePath(renderOptions?.fileURL, repoRoot);
          const nextContent = repoFile
            ? rewriteMarkdownLinks(content, {
                repoFile,
                mode: "site",
                siteOrigin: options.siteOrigin,
                githubBlobBase: options.githubBlobBase,
              })
            : content;
          return originalRender(nextContent, renderOptions);
        },
      };
    },
  };
}

export function repoDocLinksIntegration(options = {}) {
  return {
    name: "edgeever-repo-doc-links",
    hooks: {
      "astro:config:setup"({ config, updateConfig }) {
        if (!config.markdown?.processor) {
          return;
        }
        updateConfig({
          markdown: {
            processor: wrapMarkdownProcessorForRepoDocs(config.markdown.processor, options),
          },
        });
      },
    },
  };
}
