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

Speech plugins can transcribe a note attachment with `context.ai.transcribeResource(noteId, resourceId)`, or pass an audio/video `Blob` or `File` to `context.ai.transcribeMedia(media)`. EdgeEver extracts audio on the client and calls the user's configured speech provider directly. Neither method accepts a media URL or returns the provider credential.

Dashboard and workflow panels can ask EdgeEver to render system chrome (header actions, search, tabs, selects, empty states) through `mount` context `shell.set()`, while the plugin keeps owning the body DOM.

Plugins declaring `ui:workbench` can register Home Workbench widgets via `context.ui.workbench.registerWidget()` and navigate to the workbench with `context.ui.workbench.open()`. Prefer declarative `render()` views so EdgeEver renders consistent host-styled cards (`summary`, `stats`, `progress`, `items`, `actions`, `empty`); use `mount(container, ctx)` (optionally with `defaultSize: "full"` and `chrome: "frameless"`) for custom interactive visualizations or portal canvases:

```ts
context.ui.workbench.registerWidget({
  id: "today-focus",
  title: "Today Focus",
  icon: "list-todo",
  defaultSize: "compact", // "compact" | "wide" | "full"
  chrome: "card", // "card" | "frameless"
  refreshEvents: ["note.created", "note.updated"],
  async render() {
    const { notes } = await context.notes.query({ limit: 5, sort: "updated-desc" });
    return {
      stats: [{ label: "Recent", value: String(notes.length) }],
      items: notes.map((note) => ({ id: note.id, title: note.title || "Untitled", noteId: note.id })),
    };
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
