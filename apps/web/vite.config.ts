import { isWorkspaceNavigation } from "./src/lib/workspace-route.ts";
import { automaticPosterThumbnails } from "./poster-thumbnails.ts";
import { pdfjsWasmAssets } from "./pdfjs-wasm.ts";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { isPublicAssetShareApiPath } from "@edgeever/shared/asset-share-paths";
import { resolveDeploymentBuildMetadata } from "@edgeever/shared/deployment-metadata";
import { POSTER_RENDER_EVENTS_PATH } from "@edgeever/shared/poster-render-events";
import { execSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { localDevelopmentAuth } from "./local-dev-auth";
import { publicShareMarkdownDev } from "./share-markdown-dev";
import { resolveAppVersion, resolveReleaseTimestamp } from "./build-metadata";

const readPackageVersion = () => {
  try {
    const packagePath = fileURLToPath(new URL("../../package.json", import.meta.url));
    const packageJson = JSON.parse(readFileSync(packagePath, "utf8")) as {
      version?: string;
    };
    return packageJson.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
};

const readReleaseSummary = (packageVersion: string) => {
  const summaryPath = fileURLToPath(new URL("../../release-summary.json", import.meta.url));
  const summary = JSON.parse(readFileSync(summaryPath, "utf8")) as {
    version?: unknown;
    changes?: unknown;
  };
  const localizedChanges = summary.changes && typeof summary.changes === "object" && !Array.isArray(summary.changes)
    ? Object.entries(summary.changes)
    : [];
  if (
    summary.version !== packageVersion ||
    localizedChanges.length === 0 ||
    !localizedChanges.every(([locale, changes]) =>
      /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(locale) &&
      Array.isArray(changes) &&
      changes.length > 0 &&
      changes.every((item) => typeof item === "string" && item.trim())
    ) ||
    !localizedChanges.some(([locale]) => locale.toLowerCase() === "en-us")
  ) {
    throw new Error(`release-summary.json must contain valid localized changes and an en-US fallback for package version ${packageVersion}.`);
  }
  return summary as { version: string; changes: Record<string, string[]> };
};

const readGitCommit = () => {
  try {
    return execSync("git rev-parse --short=12 HEAD", { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
};

const readGitDescription = () => {
  try {
    return execSync('git describe --tags --long --match "v[0-9]*.[0-9]*.[0-9]*" HEAD', { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
};

const readLatestReleaseCommitTimestamp = () => {
  try {
    const releaseTag = execSync('git describe --tags --abbrev=0 --match "v[0-9]*.[0-9]*.[0-9]*" HEAD', { encoding: "utf8" }).trim();
    return execSync(`git log -1 --format=%cI ${releaseTag}`, { encoding: "utf8" }).trim();
  } catch {
    // Workers Builds may check out the source without fetching tags. The
    // package version is updated in the release-preparation commit, so its
    // timestamp is the best local fallback for self-hosted builds.
    try {
      return execSync("git log -1 --format=%cI -- package.json", { encoding: "utf8" }).trim();
    } catch {
      return "";
    }
  }
};

const buildId = process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 12)
  ?? process.env.CF_PAGES_COMMIT_SHA?.slice(0, 12)
  ?? process.env.GITHUB_SHA?.slice(0, 12)
  ?? readGitCommit()
  ?? "local";
const gitDescription = readGitDescription();
const packageVersion = readPackageVersion();
const appVersion = resolveAppVersion(packageVersion, gitDescription);
const releaseSummary = readReleaseSummary(packageVersion);
const OPTIONAL_CHUNK_WARNING_LIMIT_KB = 1_700;
const TARGET_VENDOR_CHUNK_BYTES = 450 * 1024;
const releaseTimestamp = resolveReleaseTimestamp(process.env.EDGE_EVER_RELEASED_AT) || readLatestReleaseCommitTimestamp();
const deploymentMetadata = resolveDeploymentBuildMetadata(process.env);
// Walk static imports, including chunks omitted from HTML modulepreload hints.
// Dynamic editors remain on demand. Only the workspace entry is warmed.
const shellAssets = new Set<string>();
const collectShellAssets: Plugin = {
  name: "edgeever-shell-assets",
  apply: "build",
  generateBundle(_, bundle) {
    shellAssets.clear();
    const visit = (file: string) => {
      const chunk = bundle[file];
      if (!chunk || chunk.type !== "chunk" || shellAssets.has(file)) return;
      shellAssets.add(file);
      for (const css of chunk.viteMetadata?.importedCss ?? []) shellAssets.add(css);
      for (const dependency of chunk.imports) visit(dependency);
    };
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== "chunk") continue;
      if (chunk.isEntry && chunk.name === "app") visit(chunk.fileName);
      if (chunk.name === "WorkspaceApp") shellAssets.add(chunk.fileName);
    }
  },
};

const isDesktopBuild = process.env.EDGE_EVER_DESKTOP_BUILD === "1";
// All supported browsers and Electron runtimes support WOFF2. Drop KaTeX's
// legacy WOFF and TTF fallbacks so Vite only emits the ~250 KiB WOFF2 set.
const stripLegacyKatexFonts: Plugin = {
  name: "edgeever-strip-legacy-katex-fonts",
  enforce: "pre",
  transform(code, id) {
    if (!/[\\/]katex[\\/]dist[\\/]katex(?:\.min)?\.css(?:$|\?)/.test(id)) return null;
    const stripped = code.replace(/,url\(fonts\/[^)]+\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)/g, "");
    return stripped === code ? null : { code: stripped, map: null };
  },
};
const developmentServiceWorkerReset: Plugin = {
  name: "edgeever-development-service-worker-reset",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (request.url?.split("?")[0] !== "/sw.js") {
        next();
        return;
      }

      response.statusCode = 200;
      response.setHeader("Content-Type", "application/javascript; charset=utf-8");
      response.setHeader("Cache-Control", "no-store");
      response.end(`
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));
    await self.clients.claim();
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: "window" });
    await Promise.all(clients.map((client) => client.navigate(client.url)));
  })());
});
`);
    });
  },
};

export default defineConfig({
  root: "apps/web",
  // Poster creation loads Fabric through a lazy module. Prepare it at startup
  // so the first poster does not trigger dependency optimization mid-session.
  optimizeDeps: {
    include: ["fabric"],
  },
  // Packaged Electron apps load index.html via file://, so root-absolute
  // asset URLs resolve to the filesystem root and leave a blank window.
  base: isDesktopBuild ? "./" : "/",
  define: {
    __EDGEEVER_APP_VERSION__: JSON.stringify(appVersion),
    __EDGEEVER_BUILD_ID__: JSON.stringify(buildId),
    __EDGEEVER_BUILD_LABEL__: JSON.stringify(buildId === "local" ? "local" : buildId.slice(0, 7)),
    __EDGEEVER_RELEASED_AT__: JSON.stringify(releaseTimestamp),
    __EDGEEVER_RELEASE_SUMMARY__: JSON.stringify(releaseSummary),
    __EDGEEVER_DEPLOYMENT_TRIGGER__: JSON.stringify(deploymentMetadata.trigger),
    __EDGEEVER_DEPLOYMENT_METHOD__: JSON.stringify(deploymentMetadata.method),
    __EDGEEVER_DEVELOPMENT_PROFILE__: JSON.stringify(process.env.EDGE_EVER_DEVELOPMENT_PROFILE ?? ""),
    __EDGEEVER_DESKTOP_BUILD__: JSON.stringify(isDesktopBuild),
  },
  plugins: [
    stripLegacyKatexFonts,
    automaticPosterThumbnails(),
    pdfjsWasmAssets(),
    tailwindcss(),
    localDevelopmentAuth(),
    publicShareMarkdownDev(),
    developmentServiceWorkerReset,
    react(),
    collectShellAssets,
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [],
      includeManifestIcons: false,
      manifest: {
        name: "EdgeEver",
        short_name: "EdgeEver",
        description: "EdgeEver：基于 Cloudflare 与 Docker 自托管的现代化开源笔记与 AI 个人知识库。",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#0f172a",
        theme_color: "#0f172a",
        lang: "zh-CN",
        categories: ["productivity", "utilities"],
        icons: [
          {
            src: "/pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "/maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Precache only fingerprinted assets plus the web manifest. Keep optional editors
        // and the large workspace dependency tree out of the install path.
        globPatterns: [],
        manifestTransforms: [async (entries) => ({
          manifest: [
            ...entries,
            ...Array.from(shellAssets).sort().map(url => ({
              url,
              revision: null, // Vite fingerprints each file.
              size: statSync(new URL("./dist/" + url, import.meta.url)).size,
            })),
          ],
          warnings: [],
        })],
        cleanupOutdatedCaches: true,
        navigateFallback: null,
        navigationPreload: true,
        runtimeCaching: [
          {
            urlPattern: isWorkspaceNavigation,
            handler: "NetworkFirst",
            options: {
              cacheName: "edgeever-app-shell",
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) => /^\/api\/v1\/resources\/[^/]+\/blob$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "edgeever-resource-blobs",
              cacheableResponse: {
                statuses: [0, 200],
              },
              expiration: {
                maxEntries: 500,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
            },
          },
          {
            urlPattern: ({ url }) => /\/assets\/i18n-(?:en-US|ja|pl|ru|zh-TW|es|de|fr)-/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "edgeever-optional-locales",
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: ({ url }) => /\/assets\/(?:.*beautiful-mermaid|vendor-mermaid|.*mermaid\.core|.*Diagram-|vendor-x6|vendor-excalidraw|vendor-codemirror)/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "edgeever-optional-diagrams",
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: ({ url }) => /\/assets\/(?:vendor~pdf-|pdf\.worker\.min-)|\/pdfjs-wasm\/(?:jbig2\.wasm|jbig2_nowasm_fallback\.js)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "edgeever-optional-pdf",
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/api/") || url.pathname.startsWith("/mcp/"),
            handler: "NetworkOnly",
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      // Its browser export requires document; the default table also works in Workers.
      "decode-named-character-reference": fileURLToPath(import.meta.resolve("decode-named-character-reference")),
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  worker: { format: "es" },
  server: {
    proxy: {
      [POSTER_RENDER_EVENTS_PATH]: {
        target: "http://127.0.0.1:8787",
        ws: true,
      },
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
      "^/share/asset/": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
        bypass(request) {
          const pathname = new URL(request.url ?? "", "http://localhost").pathname;
          if (!isPublicAssetShareApiPath(pathname)) return "/index.html";
        },
      },
      "/mcp": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // ELK is distributed as one ~1.6 MiB module by beautiful-mermaid. It is
    // loaded only when a diagram is rendered and is excluded from HTML
    // modulepreload; verify-web-performance.mjs enforces those constraints
    // for every chunk above Vite's default 500 KiB limit.
    chunkSizeWarningLimit: OPTIONAL_CHUNK_WARNING_LIMIT_KB,
    modulePreload: isDesktopBuild
      ? false
      : {
          resolveDependencies: (_filename, dependencies) => dependencies.filter((dependency) =>
            !/(?:vendor-code-highlight|vendor-(?:mermaid|D3|tiptap|prosemirror|floating|codemirror|x6|infographic|excalidraw|zod|streamdown)|vendor~(?:wasm|emacs-lisp)-|vendor-radix(?!-slot)|ui-primitives|ui-button-tooltip|i18n-(?:en-US|ja|pl|ru|zh-TW|es|de|fr)-)/.test(dependency),
          ),
        },
    rolldownOptions: {
      input: {
        app: fileURLToPath(new URL("./index.html", import.meta.url)),
        "mobile-edit": fileURLToPath(new URL("./mobile-edit.html", import.meta.url)),
        "note-print": fileURLToPath(new URL("./note-print.html", import.meta.url)),
        "tiptap-ime-test": fileURLToPath(new URL("./tiptap-ime-test.html", import.meta.url)),
        ...(isDesktopBuild
          ? {
              "desktop-renderer-test": fileURLToPath(
                new URL("./desktop-renderer-test.html", import.meta.url)
              ),
            }
          : {}),
      },
      output: {
        // Preserve initialization order when manual vendor groups form cycles.
        strictExecutionOrder: true,
        codeSplitting: {
          // Groups own only matching modules. Recursive ownership lets optional
          // editors capture shared utilities (clsx, tslib, React hooks), making
          // a basic button or locale load the whole editor at startup.
          includeDependenciesRecursively: false,
          groups: [
            {
              // Font coverage tables are static data used by image sharing.
              // Keep them out of the editor component's JavaScript chunk.
              name: "note-image-font-manifest",
              test: /[\\/]note-image-font-manifest\.ts$/,
              priority: 51,
            },
            {
              name: "vendor-code-highlight",
              test: /node_modules[\\/](?:lowlight|highlight\.js)[\\/]/,
              priority: 50,
              // lowlight registers highlight.js languages through a cyclic
              // module graph. Splitting this group by size can evaluate a
              // language before its constructor is initialized in packaged
              // file:// desktop builds, leaving the entire window blank. Keep
              // that graph atomic, but leave TipTap's lightweight adapter in
              // the regular extension group so plain mobile code blocks do not
              // inherit the highlighter as a startup dependency.
            },
            {
              name: "i18n-en-US",
              test: /[\\/]i18n[\\/](?:(?:resources|note-import|structured-table)[\\/])?en-US\.ts$/,
              priority: 41,
            },
            {
              name: "i18n-zh-TW",
              test: /[\\/]i18n[\\/](?:(?:resources|note-import|structured-table)[\\/])?zh-TW\.ts$/,
              priority: 41,
            },
            {
              name: "i18n-ja",
              test: /[\\/]i18n[\\/](?:(?:resources|note-import|structured-table)[\\/])?ja\.ts$/,
              priority: 41,
            },
            {
              name: "i18n-pl",
              test: /[\\/]i18n[\\/](?:(?:resources|note-import|structured-table)[\\/])?pl\.ts$/,
              priority: 41,
            },
            {
              name: "i18n-ru",
              test: /[\\/]i18n[\\/](?:(?:resources|note-import|structured-table)[\\/])?ru\.ts$/,
              priority: 41,
            },
            {
              name: "i18n-es",
              test: /[\\/]i18n[\\/](?:(?:resources|note-import|structured-table)[\\/])?es\.ts$/,
              priority: 41,
            },
            {
              name: "i18n-de",
              test: /[\\/]i18n[\\/](?:(?:resources|note-import|structured-table)[\\/])?de\.ts$/,
              priority: 41,
            },
            {
              name: "i18n-fr",
              test: /[\\/]i18n[\\/](?:(?:resources|note-import|structured-table)[\\/])?fr\.ts$/,
              priority: 41,
            },
            {
              name: "vendor-react",
              test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
              priority: 40,
            },
            {
              name: "vendor-x6",
              test: /node_modules[\\/]@antv[\\/]x6[\\/]/,
              priority: 39,
              // X6 initializes registries and plugins through a cyclic module
              // graph. Size-based splitting can evaluate clipboard storage
              // before Config is initialized, crashing the lazy diagram editor.
              // Keep the graph atomic and defer the resulting chunk instead.
            },
            {
              name: "vendor-infographic",
              test: /node_modules[\\/]@antv[\\/]infographic[\\/]/,
              priority: 39,
              // AntV Infographic registers its template and shape catalogs through
              // internal registries. Size-based splitting across chunks breaks
              // initialization order, causing registry map lookups (e.g. .set)
              // to fail on undefined during chunk evaluation. Keep this graph
              // atomic and leave the resulting chunk off the initial modulepreload.
            },
            {
              name: "vendor-excalidraw",
              test: /node_modules[\\/]@excalidraw[\\/](?!excalidraw[\\/]dist[\\/]prod[\\/]locales[\\/])/,
              priority: 39,
            },
            {
              name: "vendor-prosemirror",
              test: /node_modules[\\/](prosemirror-|orderedmap|rope-sequence)[\\/]/,
              priority: 38,
            },
            {
              name: "vendor-codemirror",
              // Keep the editor core shared, but leave language parsers in
              // their dynamic chunks so opening a text file loads only the
              // syntax support that file actually needs.
              test: /[\\/]node_modules[\\/](?:@codemirror[\\/](?!lang-|legacy-modes)|@lezer[\\/](?!css|html|javascript|json|markdown|php)|@uiw[\\/](?:react-)?codemirror|@uiw[\\/]codemirror-themes|codemirror)[\\/]/,
              priority: 37,
            },
            {
              name: "vendor-streamdown",
              test: /node_modules[\\/](?:streamdown|@streamdown|micromark|mdast|unist|remark|rehype|vfile|zwitch|longest-streak|character-entities|property-information|space-separated-tokens|comma-separated-tokens|html-void-elements|ccount|devlop|bail|trough|unified)[\\/]/,
              priority: 35,
              // Streamdown and the unified/micromark/mdast parser stack rely on
              // tight cross-module references and top-level initializer functions
              // (e.g. unist-util-is convert() called at import time by mdast-util-phrasing).
              // Splitting these modules across chunks via maxSize or entriesAware causes
              // circular chunk evaluation order issues where convert() is undefined.
              // Keep the entire Streamdown parsing graph atomic.
            },
            {
              name: "vendor-tiptap-pm",
              test: /node_modules[\\/]@tiptap[\\/]pm[\\/]/,
              priority: 36,
            },
            {
              name: "vendor-tiptap-core",
              test: /node_modules[\\/]@tiptap[\\/]core[\\/]/,
              priority: 34,
            },
            {
              name: "vendor-tiptap-react",
              test: /node_modules[\\/]@tiptap[\\/]react[\\/]/,
              priority: 32,
            },
            {
              name: "vendor-tiptap-extensions",
              test: /node_modules[\\/](?:@tiptap[\\/](?:extension-|extensions)|tiptap-)[\\/]/,
              priority: 30,
            },
            {
              name: "vendor-tiptap-starter",
              test: /node_modules[\\/]@tiptap[\\/]starter-kit[\\/]/,
              priority: 29,
            },
            {
              name: "vendor-linkify",
              test: /node_modules[\\/]linkifyjs[\\/]/,
              priority: 29,
            },
            {
              name: "vendor-floating",
              test: /node_modules[\\/](@floating-ui|tippy\.js)[\\/]/,
              priority: 28,
              entriesAware: true,
            },
            {
              name: "vendor-query",
              test: /node_modules[\\/]@tanstack[\\/](?:react-query|query-core)[\\/]/,
              priority: 25,
            },
            {
              name: "vendor-zod",
              test: /node_modules[\\/]zod[\\/]/,
              priority: 22,
            },
            {
              name: "vendor-i18n",
              test: /node_modules[\\/](i18next|react-i18next)[\\/]/,
              priority: 21,
            },
            {
              name: "vendor-storage",
              test: /node_modules[\\/](dexie|workbox-window)[\\/]/,
              priority: 20,
            },
            {
              // Isolate lucide-react's dynamic icon manifest (~400 KiB) from static
              // icons so entriesAwareMergeThreshold never merges it into lazy screens
              // like SettingsPane that only import static icons.
              name: "vendor-icons-dynamic",
              test: /node_modules[\\/]lucide-react[\\/]dist[\\/]esm[\\/](?:DynamicIcon|dynamicIconImports|dynamic)\./,
              priority: 19,
            },
            {
              name: "vendor-icons",
              test: /node_modules[\\/]lucide-react[\\/]/,
              priority: 18,
              entriesAware: true,
              // Avoid a request per tiny shared icon while keeping optional icons deferred.
              entriesAwareMergeThreshold: 8 * 1024,
            },
            {
              name: "vendor-radix-slot",
              test: /node_modules[\\/]@radix-ui[\\/](?:react-slot|react-compose-refs)[\\/]/,
              priority: 17,
              // Button needs Slot in the app shell. Keep this tiny primitive
              // separate from overlays that are loaded with lazy screens.
            },
            {
              name: "vendor-radix",
              test: /node_modules[\\/](@radix-ui|cmdk|vaul)[\\/]/,
              priority: 15,
              entriesAware: true,
              // Avoid a request per tiny shared Radix helper while keeping optional overlays deferred.
              entriesAwareMergeThreshold: 4 * 1024,
            },
            {
              name: "vendor-ui-utils",
              test: /node_modules[\\/](class-variance-authority|clsx|tailwind-merge)[\\/]/,
              priority: 12,
            },
            {
              name: "vendor-mermaid-d3",
              test: /[\\/](?:d3(?:-[^\\/@]+)?|internmap|delaunator|robust-predicates)(?:@|[\\/])/,
              priority: 11,
            },
            {
              name: "vendor-mermaid-layout",
              test: /[\\/](?:cytoscape(?:-[^\\/@]+)?|dagre-d3-es|graphlib|roughjs|khroma|@upsetjs[\\/]venn\.js)(?:@|[\\/])/,
              priority: 11,
              maxSize: TARGET_VENDOR_CHUNK_BYTES,
            },
            {
              name: "vendor-mermaid-render",
              test: /[\\/](?:@mermaid-js[\\/](?:parser|tiny)|katex|dompurify|stylis|dayjs|@iconify[\\/]utils)(?:@|[\\/])/,
              priority: 11,
              maxSize: TARGET_VENDOR_CHUNK_BYTES,
            },
            {
              name: "vendor-beautiful-mermaid",
              test: /[\\/](?:beautiful-mermaid|elkjs|entities)(?:@|[\\/])/,
              priority: 13,
              maxSize: TARGET_VENDOR_CHUNK_BYTES,
            },
            {
              name: "ui-button",
              test: /src[\\/]components[\\/]ui[\\/]button\.tsx$/,
              priority: 12,
            },
            {
              name: "ui-button-tooltip",
              test: /src[\\/]components[\\/]ui[\\/]button-tooltip\.tsx$/,
              priority: 12,
            },
            {
              // Shell tooltips must not pull every lazy screen's UI into startup.
              name: "ui-primitives",
              test: /src[\\/]components[\\/]ui[\\/]/,
              priority: 10,
              entriesAware: true,
            },
            {
              name: "vendor",
              // Keep Mermaid's internally lazy-loaded diagram modules out of the
              // catch-all vendor chunk so they remain on-demand. Entry-aware
              // splitting also prevents dependencies used only by lazy settings,
              // export, and template screens from leaking into the app entry.
              test: /^(?!.*(?:[\\/]mermaid@|node_modules[\\/]mermaid[\\/])).*node_modules[\\/]/,
              priority: 5,
              entriesAware: true,
              maxSize: TARGET_VENDOR_CHUNK_BYTES,
            },
          ],
        },
      },
    },
  },
});
