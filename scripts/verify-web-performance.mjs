import { readWebStartupGraph } from "./web-startup-graph.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const distDirectory = join(process.cwd(), "apps", "web", "dist");
const indexHtml = readFileSync(join(distDirectory, "index.html"), "utf8");
const serviceWorker = readFileSync(join(distDirectory, "sw.js"), "utf8");
const staticHeaders = readFileSync(join(distDirectory, "_headers"), "utf8");
assert.match(serviceWorker, /edgeever-resource-blobs/, "PWA must provide a runtime cache for resource bytes");
assert.match(serviceWorker, /CacheFirst/, "PWA resource bytes must use a cache-first runtime strategy");
assert.match(serviceWorker, /edgeever-optional-pdf/, "PWA must cache the optional PDF runtime after first use");
assert.match(serviceWorker, /edgeever-optional-locales/, "PWA must cache the Japanese catalog after first use");
assert.match(staticHeaders, /\/sw\.js\s+Cache-Control: no-cache, no-store, must-revalidate/, "Service worker updates must not use stale browser cache");
assert.match(staticHeaders, /\/assets\/\*\s+Cache-Control: public, max-age=31536000, immutable/, "Fingerprinted assets must use immutable browser caching");
const precacheStart = serviceWorker.indexOf("precacheAndRoute(");
assert.ok(precacheStart >= 0, "Web service worker must still register a precache route so outdated caches can be cleaned up");
const precacheCall = serviceWorker.slice(precacheStart, serviceWorker.indexOf(");", precacheStart) + 2);
const precacheURLs = [...precacheCall.matchAll(/\{url:"([^"]+)"/g)].map((match) => match[1]);
assert.match(serviceWorker, /NetworkFirst/, "Navigation must prefer the current deployment");
assert.match(serviceWorker, /edgeever-app-shell/, "Keep the navigation cache separate");
assert.doesNotMatch(serviceWorker, /NavigationRoute|PrecacheFallbackPlugin/, "Never force a cached HTML shell");
assert.ok(!precacheURLs.some(url => url.endsWith(".html")), "HTML entrypoints must not be precached");
const modulePreloads = indexHtml.match(/<link rel="modulepreload"[^>]+>/g)?.join("\n") ?? "";
const initialOptionalPattern = /vendor-code-highlight|vendor-D3|beautiful-mermaid|vendor-(?:mermaid|tiptap|prosemirror|floating|codemirror|x6|infographic|excalidraw|streamdown)|vendor~(?:wasm|emacs-lisp)-|ui-primitives|mermaid\.core|[^"']*Diagram(?:EditorPane)?-/;
assert.doesNotMatch(modulePreloads, initialOptionalPattern, "Optional editor and diagram chunks must remain out of the initial HTML modulepreload list");
assert.doesNotMatch(modulePreloads, /mathlive-loader|i18n-(?:en-US|ja|pl|ru|zh-TW|es|de|fr)-/, "MathLive and optional locale catalogs must remain deferred");
assert.doesNotMatch(modulePreloads, /ui-button-tooltip/, "Button tooltips must load only when a titled button is rendered");
assert.doesNotMatch(modulePreloads, /vendor-radix(?!-slot)/, "Radix overlays must remain out of the initial HTML modulepreload list");
const initialModulePreloadBytes = [...indexHtml.matchAll(/<link rel="modulepreload"[^>]+href="([^"]+)"[^>]*>/g)]
  .map((match) => statSync(join(distDirectory, match[1].replace(/^\//, ""))).size)
  .reduce((total, size) => total + size, 0);
// The current Web entry preloads ~784 KiB across all supported locales;
// retain a bounded budget with a small growth allowance. Desktop builds do not
// emit modulepreload links.
const INITIAL_MODULE_PRELOAD_BUDGET = 800 * 1024;
assert.ok(initialModulePreloadBytes <= INITIAL_MODULE_PRELOAD_BUDGET, `Initial modulepreload budget exceeded: ${initialModulePreloadBytes} > ${INITIAL_MODULE_PRELOAD_BUDGET}`);

const startupGraph = readWebStartupGraph(distDirectory);
assert.ok(startupGraph.initialJavaScriptBytes <= 1024 * 1024, `Eager JavaScript exceeds 1 MiB: ${startupGraph.initialJavaScriptBytes}`);
const eagerOptionalPattern = /(?:^|\/)(?:vendor-(?:code-highlight|beautiful-mermaid|mermaid|tiptap|prosemirror|codemirror|x6|infographic|excalidraw|streamdown)|i18n-(?:en-US|ja|pl|ru|zh-TW|es|de|fr)-|(?:WorkspaceApp|EditorPane|DiagramEditorPane|PosterEditorPane|WhiteboardEditorPane|TableEditorPane|InfographicEditorPane)-)/;
assert.ok(!startupGraph.initialJavaScriptFiles.some(file => eagerOptionalPattern.test(file)), "Optional editors and locales must remain outside the actual startup module graph");

// Opening personal center must not download every settings tool before showing
// general preferences. Measure extra modules beyond the mounted workspace shell.
const assets = readdirSync(join(distDirectory, "assets"));
const settingsEntry = assets.find(name => /^SettingsPane-.*\.js$/.test(name));
const workspaceEntry = assets.find(name => /^WorkspaceApp-.*\.js$/.test(name));
assert.ok(settingsEntry && workspaceEntry, "Settings and workspace entries must exist");
const shellFiles = [
  "manifest.webmanifest", 'assets/' + workspaceEntry,
  ...startupGraph.initialJavaScriptFiles,
  ...Array.from(indexHtml.matchAll(/href="(?:\.\/|\/)(assets\/[^"]+\.css)"/g), match => match[1]),
];
assert.deepEqual(new Set(precacheURLs), new Set(shellFiles),
  "Precache the static app graph and workspace entry only, excluding optional tools and locales");
const settingsGraph = readWebStartupGraph(distDirectory, [`assets/${settingsEntry}`]);
const workspaceGraph = readWebStartupGraph(distDirectory, [`assets/${workspaceEntry}`]);
const workspaceFiles = new Set(workspaceGraph.initialJavaScriptFiles);
const settingsExtraFiles = settingsGraph.initialJavaScriptFiles.filter(file => !workspaceFiles.has(file));
const settingsExtraBytes = settingsExtraFiles.reduce((total, file) => total + statSync(join(distDirectory, file)).size, 0);
assert.ok(settingsExtraBytes <= 300 * 1024, `Personal center adds too much eager JavaScript: ${settingsExtraBytes}`);
assert.ok(!settingsGraph.initialJavaScriptFiles.some(file => /vendor-codemirror|NoteProseCssEditor-/.test(file)), "The CSS editor must load only when its dialog opens");

// Audit the actual module graph of each main screen, including shared chunks.
const screenGraphs = { workspace: workspaceGraph, editor: readWebStartupGraph(distDirectory, [`assets/${assets.find(name => /^EditorPane-.*\.js$/.test(name))}`]), assets: readWebStartupGraph(distDirectory, [`assets/${assets.find(name => /^AssetsPane-.*\.js$/.test(name))}`]) };
const deferredTools = /(?:^|\/)(?:wechat-copy|selected-markdown-export|QuickMemoSwitcher|NotebookAppearanceDialog|PluginPanelDialog|EditorPhonePreview|ShareMemoDialog|ShareNoteImageDialog|RevisionHistoryDialog|AssetLightbox|TodoSchedulePopover|ExternalLinkDialog|MathFormulaDialog|EditorNoteLinkPicker|EditorNoteSearchBar|EditorResourceDialogs|WeChatCopyProgress|ImageViewer|PdfViewer)-/;
for (const [name, graph] of Object.entries(screenGraphs)) {
  assert.ok(!graph.initialJavaScriptFiles.some(file => deferredTools.test(file)), `${name} eagerly loads an optional tool`);
}
assert.ok(workspaceGraph.initialJavaScriptFiles.length <= 220, "Workspace module request budget exceeded");
assert.ok(screenGraphs.editor.initialJavaScriptFiles.length <= 235, "Editor module request budget exceeded");
assert.ok(workspaceGraph.initialJavaScriptBytes <= 5.5 * 1024 * 1024, "Workspace JavaScript budget exceeded");
assert.ok(screenGraphs.editor.initialJavaScriptBytes <= 5.8 * 1024 * 1024, "Editor JavaScript budget exceeded");

// Optional fonts must remain downloads, even when the desktop installer packages all Web files.
const bundledFontBytes = readdirSync(join(distDirectory, "assets"))
  .filter(name => /\.(?:woff2?|ttf|otf)$/.test(name))
  .reduce((total, name) => total + statSync(join(distDirectory, "assets", name)).size, 0);
// Includes shared defaults plus math/rendering dependencies (currently about 6.7 MiB).
assert.ok(bundledFontBytes <= 8 * 1024 * 1024, `Bundled fonts exceed 8 MiB: ${bundledFontBytes}`);
assert.ok(!readdirSync(distDirectory).includes("poster-fonts"), "Optional poster fonts must not be copied into clients");

const DEFAULT_CHUNK_WARNING_BYTES = 500 * 1024;
// Shiki, loaded with the infographic conversation, keeps the Oniguruma wasm
// engine and the Emacs Lisp grammar above 500 KiB. AntV Infographic stays one
// atomic deferred chunk so its registries initialize in order. Streamdown
// keeps the unified/micromark parser graph atomic for the same reason; it
// loads with the note editor. All of these stay off the initial modulepreload list.
const allowedLargeChunkPattern = /^(?:vendor-(?:code-highlight|beautiful-mermaid|mermaid-(?:layout|render)|codemirror|x6|infographic|excalidraw|streamdown)|vendor~(?:wasm|emacs-lisp)-|.*Diagram-).*\.js$/;
// MathLive is loaded only when opening the formula dialog; Japanese is an
// optional locale catalog. Give these atomic chunks explicit size ceilings
// while retaining the initial preload budget and the checks below.
const boundedDeferredChunks = [
  { pattern: /^vendor~mathlive-loader-.*\.js$/, maxBytes: 850 * 1024 },
  // Notebook publishing, sharing and font feedback bring the deferred catalog
  // to ~563 KiB. Keep a bounded allowance without changing the preload budget.
  { pattern: /^i18n-(?:ja|zh-TW|es|de|fr|ru|pl)-.*\.js$/, maxBytes: 650 * 1024 },
];
const allowedLargeChunk = ({ name, size }) =>
  allowedLargeChunkPattern.test(name) ||
  boundedDeferredChunks.some(({ pattern, maxBytes }) => pattern.test(name) && size <= maxBytes);
const largeChunks = readdirSync(join(distDirectory, "assets"))
  .filter((name) => name.endsWith(".js"))
  .map((name) => ({ name, size: statSync(join(distDirectory, "assets", name)).size }))
  .filter(({ size }) => size > DEFAULT_CHUNK_WARNING_BYTES);
assert.ok(
  largeChunks.every(allowedLargeChunk),
  `Unexpected JavaScript chunks exceed 500 KiB: ${largeChunks
    .filter((chunk) => !allowedLargeChunk(chunk))
    .map(({ name, size }) => `${name} (${size})`)
    .join(", ")}`,
);
assert.ok(
  largeChunks.every(({ name }) => !modulePreloads.includes(name)),
  "Large optional chunks must not be module-preloaded by the app entry",
);

console.log(JSON.stringify({
  ok: true,
  screens: Object.fromEntries(Object.entries(screenGraphs).map(([name, graph]) => [name, { bytes: graph.initialJavaScriptBytes, modules: graph.initialJavaScriptFiles.length }])),
  settingsExtraBytes,
  settingsExtraFiles: settingsExtraFiles.length,
  bundledFontBytes,
  initialJavaScriptBytes: startupGraph.initialJavaScriptBytes,
  initialJavaScriptFiles: startupGraph.initialJavaScriptFiles,
  precacheEntries: precacheURLs.length,
  initialModulePreloadBytes,
  initialModulePreloadBudget: INITIAL_MODULE_PRELOAD_BUDGET,
  largeDeferredChunks: largeChunks,
  resourceBytesCache: "cache-first",
  optionalDiagramChunksDeferred: true,
  optionalInitialChunksDeferred: true,
}));
