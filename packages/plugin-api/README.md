# @edgeever/plugin-api

Public TypeScript contracts and runtime manifest helpers for EdgeEver client plugins and code-free themes.

```ts
import { definePlugin } from "@edgeever/plugin-api";

export default definePlugin({
  activate(context) {
    return context.commands.register({
      id: "hello",
      title: "Hello",
      run: () => context.ui.showNotice("Hello from EdgeEver"),
    });
  },
});
```

The package ships ESM JavaScript and TypeScript declarations. Plugin bundles must produce a single `main.js` file without relative imports before distribution. See the EdgeEver plugin development guide for the Manifest format, permissions, settings Schema, release assets, and marketplace verification rules.

Desktop plugins can declare the `schedules` permission and idempotently schedule one of their own registered commands:

```ts
context.commands.register({ id: "refresh", title: "Refresh", run: refresh });
await context.schedules.upsert({
  key: "hourly-refresh",
  name: "Hourly refresh",
  commandId: "refresh",
  cronExpression: "0 * * * *",
});
```

Conflict-safe Markdown edits use the note baseline returned by `context.notes.get()`:

```ts
const note = await context.notes.get(noteId);
await context.notes.editMarkdown(noteId, {
  expectedRevision: note.revision,
  expectedContentHash: note.contentHash,
  edits: [{ from: 0, to: 0, insert: "- [ ] New task\n" }],
});
await context.ui.openNote(noteId, { search: "New task" }); // requires ui:navigation
await context.ui.openNotebook(notebookId); // requires ui:navigation
await context.ui.openTag("inbox"); // requires ui:navigation
```

Bulk-indexing plugins can page through `context.notes.queryContent()`. The API also exposes workspace templates, full live-editor reads and range edits, template mutation events, and programmatic opening of a plugin's own registered panels.

AI plugins can call `context.ai.status()` and `context.ai.generate({ system, prompt, maxOutputTokens, signal })` without handling credentials. On Web and in built-in Agent mode, EdgeEver calls the workspace's default AI model directly. On Desktop when Local Agent (ACP) mode is selected, `status()` and `generate()` follow the selected local ACP agent using serialized, one-shot, text-only prompts (with note MCP disabled and ACP tool permission prompts rejected); local agent errors surface directly without silently falling back to the built-in model.

Desktop plugins that declare `agent-sessions:read` can inspect local AI agent histories (`claude-code`, `codex`, `antigravity`, `hermes-agent`, `workbuddy`, `deepseek-harness`) read-only via `context.agentSessions.listSources()` and `context.agentSessions.scan({ sources, since, maxSessions, maxMessagesPerSession, maxCharsPerMessage, maxTotalChars })`. The desktop host enforces fixed roots, symlink escape checks, size bounds, and built-in secret redaction before returning messages to the plugin:

```ts
const sources = await context.agentSessions.listSources();
const { scannedAt, sessions } = await context.agentSessions.scan({
  sources: sources.filter((item) => item.available).map((item) => item.source),
  since: lastSyncedAt,
  maxSessions: 40,
});
```

Speech plugins can transcribe a note attachment with `context.ai.transcribeResource(noteId, resourceId)`, or pass an audio/video `Blob` or `File` to `context.ai.transcribeMedia(media)`. EdgeEver extracts audio on the client and calls the user's configured speech provider directly. Neither method accepts a media URL or returns the provider credential.

Dashboard and workflow panels can ask EdgeEver to render system chrome (header actions, search, tabs, selects, empty states) through `mount` context `shell.set()`, while the plugin keeps owning the body DOM.

### Custom Workbenches, Dashboards & Sidebar Views

Combine `context.ui.sidebar.registerItem()` (lightweight entry in the built-in sidebar) or `context.ui.sidebar.registerView()` (a full custom sidebar view, up to 1 per plugin, with an automatic host activity bar on desktop and drawer switcher on mobile) with `purpose: "dashboard"`, `presentation: "workspace"` panels and `openNote` / `openNotebook` / `openTag`—with zero default UI footprint when uninstalled.

While a custom sidebar view is active, `openNote(noteId)` opens native EdgeEver Markdown, table, diagram, or whiteboard editors on the right without leaving the custom sidebar (`layout` defaults to `"two-column"` to hide the middle note list, or accepts `"three-column"`; pass `{ exitSidebarView: true }` to return to notebooks). Scoped CSS hooks `data-plugin-sidebar-view="<pluginId>:<viewId>"` and `data-edgeever-plugin-sidebar-view="<pluginId>:<viewId>"` let `styles.css` theme only the active sidebar view:

```ts
const nav = context.ui.sidebar.registerItem({
  id: "ops-dashboard",
  label: "Dashboard",
  icon: "layout-grid",
  onClick: () => context.ui.panels.open("ops-portal"),
});

context.ui.panels.register({
  id: "ops-portal",
  title: "Ops Portal",
  purpose: "dashboard",
  presentation: "workspace",
  mount(container) {
    nav.update({ active: true });
    container.innerHTML = `<div class="ops-portal">...</div>`;
    return () => nav.update({ active: false });
  },
});

context.ui.sidebar.registerView({
  id: "project-hub",
  title: "Project Hub",
  icon: "layout-grid",
  layout: "two-column",
  mount(container, { close }) {
    container.innerHTML = `<div class="project-hub-sidebar">...</div>`;
    // Call context.ui.panels.open(...) for custom views, context.ui.openNote(id) for native editors, or close() to return to notebooks
    return () => {};
  },
});
```

Canvas-style plugins can read and conflict-safely replace resource bytes, open full-screen guarded panels with JSON state, and register constrained block embed renderers:

```ts
const [resource] = await context.resources.list(noteId);
const scene = await context.resources.read(resource.id);
await context.resources.update(resource.id, {
  file: new File([scene], "drawing.excalidraw"),
  expectedContentHash: resource.contentHash!,
});

context.editor.embeds.register({ type: "drawing", mount(container, embed) {} });
await context.editor.insertEmbed({ type: "drawing", resourceId: resource.id, title: "Drawing" });
```

Structured notes expose `kind` and full read-only `contentJson` / `contentMarkdown`. Use `context.diagrams.get()` / `edit()` for graph nodes and edges, or `context.tables.get()` / `edit()` for fields, records, and cells. Both require the revision, content hash, and snapshot `editToken` returned by their dedicated read:

```ts
const snapshot = await context.tables.get(noteId);
await context.tables.edit(noteId, {
  expectedRevision: snapshot.note.revision,
  expectedContentHash: snapshot.note.contentHash,
  expectedEditToken: snapshot.editToken,
  operations: [{ op: "update_record", recordId: "row-1", cells: { "field-1": "Updated" } }],
});
```

Use `dryRun: true` to preview batches without saving. Schema changes that affect populated cells additionally require `allowDataChanges: true`. Generic Markdown writes to special notes throw `STRUCTURED_NOTE_REQUIRED`; title/tag updates preserve their original body. Use `context.posters.get()` / `edit()` for element patches, layers, groups, and canvas changes, and `context.infographics.get()` / `edit()` for nested data, template, and theme changes. Both expose `capabilities()` and require the same revision/hash/snapshot baseline. Locked poster elements are protected; infographic changes must round-trip through the existing AntV parser without losing unrequested values or styles. See the [structured note guide](../../docs/plugin-development.md#6-structured-notes-diagrams-tables-posters-infographics) for operations, limits, and migration errors.

Plugin writes use transactional local snapshot checks and refuse to reset unresolved sync conflicts. Desktop hosts must support the guarded native save method; older hosts throw `HOST_UPGRADE_REQUIRED` rather than falling back to an unguarded write. Native content, history, and outbox changes commit together. Cloud history retains the existing snapshot interval.

Code-free theme packages use `ThemeManifest` (`themeApiVersion: "1"`) with `modes`, optional `common` shared tokens, mode-specific `light`/`dark` blocks, safe typography/layout bounds, and forward-compatible parsing (pass `{ strictThemeTokens: true }` for authoring/submission checks). Use `defineTheme()`, `resolveThemeTokens(theme, appearance)`, and `getThemeContrastWarnings(tokens)` to author and audit palettes against WCAG AA contrast thresholds:

```ts
const current = context.ui.theme.get();
const unsubscribe = context.events.on("theme.changed", ({ appearance, activeThemeId, applied, tokens }) => {
  // React to light/dark switches or active extension theme changes
});
```

Desktop appearance plugins can request native window backdrop materials (macOS `vibrancy` and Windows 11 22H2+ `backgroundMaterial`) with optional transparent window backgrounds through `context.ui.window` (no extra permission required; automatically resets to opaque on deactivation and degrades to `supportsMaterial: false` on Web, Linux, and Windows 10):

```ts
const caps = await context.ui.window.getCapabilities();
if (caps.supportsMaterial) {
  await context.ui.window.setMaterial({ material: "glass" }); // "none" | "glass" | "mica" | "sidebar" | "hud"
}
```

When applied, EdgeEver sets `data-edgeever-window-material` and `data-edgeever-window-transparent="true"` on `<html>` (making `html` and `body` transparent so plugin `styles.css` can render translucent surfaces over the native backdrop).

See the full [Plugin Development Guide](../../docs/plugin-development.md) ([简体中文](../../docs/plugin-development.zh-CN.md)) for all namespaces, events, error codes, and theme tokens.
