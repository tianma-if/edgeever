# EdgeEver Plugin Development Guide

[简体中文](plugin-development.zh-CN.md)

EdgeEver supports **client plugins (JavaScript)** and **no-code themes (declarative JSON)**. Extensions can be installed from the official marketplace, public GitHub repositories, or manifest URLs, and sync with the workspace across Web and desktop (Android and iOS native apps do not execute plugins).

> [!NOTE]
> **Security Model**: Client plugins follow a trusted-code model (similar to Obsidian). Enabling a plugin grants trust to execute in the client JS environment. `permissions` and `networkHosts` disclose intended scope during install/update rather than enforcing a hard sandbox; desktop plugins can also reach local data and Agent capabilities through the client bridge. Themes are purely declarative JSON and run no JavaScript.

---

## Table of Contents

- [Core Capabilities at a Glance](#core-capabilities-at-a-glance)
- [Plugin Contract & API Reference](#plugin-contract--api-reference)
  - [1. Plugin Manifest (`manifest.json`) & Entry](#1-plugin-manifest-manifestjson--entry)
  - [2. API Namespace Quick Reference](#2-api-namespace-quick-reference)
  - [3. Host-Rendered Settings (`settings` Schema) Rules](#3-host-rendered-settings-settings-schema-rules)
  - [4. Home Workbench Widgets (`ui.workbench`)](#4-home-workbench-widgets-uiworkbench)
  - [5. Desktop Window Materials (`ui.window`)](#5-desktop-window-materials-uiwindow)
  - [6. Reading and Editing Structured Notes](#6-reading-and-editing-structured-notes)
  - [7. Events (`PluginEventMap`)](#7-events-plugineventmap)
  - [8. Standard Error Codes (`PLUGIN_API_ERROR_CODES`)](#8-standard-error-codes-plugin_api_error_codes)
- [Themes (Theme Manifest)](#themes-theme-manifest)
  - [Manifest Rules & Mode Matching](#manifest-rules--mode-matching)
  - [Supported Tokens](#supported-tokens)
- [Packaging, Distribution & Local Testing](#packaging-distribution--local-testing)
  - [Packaging Rules](#packaging-rules)
  - [GitHub Distribution](#github-distribution)
  - [Local Testing](#local-testing)

---

## Core Capabilities at a Glance

What EdgeEver extensions can do:

- **Notes & Structured Content**: Query and edit Markdown notes, notebook trees, tags, templates, revision history, and file/image resources; perform optimistic, batch-validated edits on **diagrams (mind-map / flowchart / architecture), tables, posters, and infographics**.
- **Editor Interaction & Custom Embeds**: Read/replace active editor selections and live documents without discarding unsaved drafts, and register custom block-level `edgeever-plugin-embed` renderers.
- **Host UI Extensions**: Register global/toolbar commands, notices, search-targeted note navigation, dialog/fullscreen panels powered by host-rendered shell chrome, and customizable Home Workbench widgets (declarative views or custom DOM mounts).
- **Built-in AI & Network**: Call the workspace's configured AI models for text generation and audio/video transcription without touching user API keys; run direct browser requests or credential-free public cross-origin GET/HEAD fetches.
- **Local Persistence & Desktop Schedules**: Store workspace- and plugin-scoped KV data and encrypted secrets locally, declare host-rendered settings forms, and run persistent desktop cron schedules while EdgeEver is open.
- **No-Code Themes & Theme Awareness**: Customize light/dark workspace semantics, granular surfaces, code blocks, reading styles, and layout density via a single `manifest.json`; plugins can also inspect live host appearance/theme tokens and request native desktop window backdrop materials.

---

## Plugin Contract & API Reference

Authoritative TypeScript types live in `@edgeever/plugin-api` ([packages/plugin-api/src/index.ts](../packages/plugin-api/src/index.ts), [structured-notes.ts](../packages/plugin-api/src/structured-notes.ts), and [workbench.ts](../packages/plugin-api/src/workbench.ts)). Below are the project-specific contracts, limits, and non-obvious behaviors.

### 1. Plugin Manifest (`manifest.json`) & Entry

```json
{
  "type": "plugin",
  "id": "com.example.recent-notes",
  "name": "Recent Notes",
  "version": "1.0.0",
  "apiVersion": "2",
  "settingsUi": "host",
  "entry": "./main.js",
  "platforms": ["web", "desktop"],
  "permissions": ["notes:read", "ui:commands", "ui:panels"],
  "locales": { "zh-CN": { "name": "最近笔记", "description": "查看最近更新的笔记。" } }
}
```

- **Required**: `type: "plugin"`, `id` (reverse-domain), `name`, `version` (SemVer), `apiVersion: "2"`, `settingsUi: "host"`, `entry` (`./main.js` for GitHub releases).
- **Optional**: `description`, `author`, `locales` (BCP 47 keys overriding `name`/`description`, max 50), `platforms` (`"web" | "desktop" | "android" | "ios"`), `permissions`, `networkHosts` (bare hostnames without scheme/port/path; supports `*.example.com`), `settings` (host-rendered schema, max 50 fields).
- **Available permissions (disclosure)**: `notes:read` `notes:write` `notes:delete` `metadata:read` `metadata:write` `resources:read` `resources:write` `templates:read` `templates:write` `editor:read` `editor:write` `ui:commands` `ui:navigation` `ui:notices` `ui:panels` `ui:embeds` `ui:workbench` `storage` `secrets` `network` `network:public` `schedules` `ai:generate`.
- **Lifecycle**: `main.js` default-exports `{ activate(context), deactivate?() }` (TypeScript helper: `definePlugin(...)`). `activate` may return a cleanup function; all registrations (commands, panels, workbench widgets, embeds, events) return disposers and are also auto-cleaned on deactivation.

### 2. API Namespace Quick Reference

| Namespace | Permission (Disclosure) | Core Methods | Key Contracts & Limits |
| :--- | :--- | :--- | :--- |
| **`context.notes`** | `notes:read/write/delete` | `query`, `queryContent`, `get`, `create`, `update`, `editMarkdown`, `delete`, `move`, `pin`, `restore`, `revisions.{list,restore}` | `query` max 200/page; `sort` supports `updated/created-desc/asc` & `title-asc/desc`; `editMarkdown` uses UTF-16 half-open `[from, to)` + `expectedRevision` + `expectedContentHash` |
| **`context.diagrams`** | `notes:read/write` | `get`, `edit` | Structured diagram editing (see below) |
| **`context.tables`** | `notes:read/write` | `get`, `edit` | Structured table editing (see below) |
| **`context.posters`** | `notes:read/write` | `capabilities`, `get`, `edit` | Structured poster editing (see below) |
| **`context.infographics`** | `notes:read/write` | `capabilities`, `get`, `edit` | Structured infographic editing (see below) |
| **`context.notebooks`** | `metadata:read/write` | `list`, `create`, `update`, `delete` | `update` accepts `name`, `parentId`, `sortOrder` |
| **`context.tags`** | `metadata:read/write` | `list`, `rename`, `delete` | Global tag listing, rename, and deletion |
| **`context.templates`** | `templates:read/write` | `list`, `create`, `update`, `delete`, `use` | `create` takes content or `noteId`; `use(templateId, notebookId)` creates a note |
| **`context.resources`** | `resources:read/write` | `list`, `read`, `upload`, `update`, `rename`, `delete` | 100 MiB file limit; `update` requires `expectedContentHash` |
| **`context.editor`** | `editor:read/write`, `ui:embeds` | `getSelection`, `replaceSelection`, `insertAtCursor`, `getDocument`, `editMarkdown`, `insertEmbed`, `embeds.register` | Live edits preserve unsaved drafts; `insertEmbed` **requires `resourceId`**, optional `previewResourceId`, `data` max 64 KiB, serialized as `edgeever-plugin-embed` |
| **`context.ui`** | `ui:notices`, `ui:navigation`, `ui:panels`, `ui:workbench` | `showNotice`, `openNote`, `openNotebook`, `openTag`, `theme.get`, `window.{getCapabilities,setMaterial}`, `panels.{register,open}`, `workbench.{registerWidget,open}` | `openNote(id, { search? })` reveals match and `openNotebook(id)` / `openTag(tag)` jump directly to a notebook or tag view; `theme.get()` is read-only (no permission); `window.{getCapabilities,setMaterial}` requires no extra permission and applies on Desktop only (macOS `vibrancy` and Windows 11 22H2+ `backgroundMaterial`), supporting `"none" \| "glass" \| "mica" \| "sidebar" \| "hud"` and optional `transparentBackground` (defaults to `true` when non-`"none"`), setting `data-edgeever-window-material` / `data-edgeever-window-transparent="true"` on `<html>`, syncing light/dark appearance, automatically resetting to opaque on plugin deactivation/reload, and returning `supportsMaterial: false` on Web, Linux, and Windows 10; `panels` require `purpose` (custom settings pages unsupported), use `shell.set()` for host header/toolbar/empty, `beforeClose()` returns `boolean` or confirm dialog spec; `workbench.registerWidget()` registers Home Workbench cards (prefer declarative `render` returning `summary`/`stats`/`progress`/`items`/`actions`/`empty`, optional custom `mount(el, ctx)`, `defaultSize`/`allowedSizes` of `compact \| wide \| full`, `chrome: "card" \| "frameless"` for frameless portal canvases, and visibility-scoped `refreshEvents`) |
| **`context.commands`** | `ui:commands` | `register` | `listed?: boolean` (marketplace card), `menu?: boolean` (toolbar menu); both default `true` |
| **`context.settings`** | *(None)* | `get`, `set`, `remove` | Current plugin's host-rendered settings; `get(key)` takes **no type parameter** and returns `Promise<string \| number \| boolean \| null>`; device-local (not synced) |
| **`context.storage`** | `storage` | `get<T>`, `set`, `remove` | Device-local KV store isolated per workspace + plugin ID |
| **`context.secrets`** | `secrets` | `get`, `set`, `remove` | Device-local encrypted secret store isolated per workspace + plugin ID |
| **`context.network`** | `network`, `network:public` | `fetch(url, init)` | `transport: "direct"` (default, CORS applies); `transport: "public"` is credential-free HTTPS port-443 `GET`/`HEAD` only |
| **`context.schedules`** | `schedules` | `upsert`, `list`, `remove` | **Desktop only**; idempotent per `key`, runs while app is open, `missedRunPolicy`: `"run-once" \| "skip"` |
| **`context.events`** | *(None)* | `on(event, handler)` | Subscribe to workspace, settings, and theme events (see table below) |
| **`context.ai`** | `ai:generate` | `status`, `generate`, `transcribeResource`, `transcribeMedia` | Host owns credentials; `status`/`generate` use the workspace default AI model, or the selected local ACP agent on Desktop when Local Agent (ACP) mode is active (serialized, one-shot, text-only, no note MCP or tool permissions, no silent fallback to built-in models on failure); `transcribeMedia` accepts standalone audio/video `Blob`/`File` |

### 3. Host-Rendered Settings (`settings` Schema) Rules

- Field types: `text`, `secret` (encrypted locally, never echoed, `default` forbidden), `number` (`min`/`max`/`step`), `boolean`, `select` (1–100 options).
- Any field may specify `locales` (overriding `label`, `description`, `placeholder`, and `select` option labels) and a read-only `list: { title?, actionLabel?, items }` (1–100 items shown in a host popover beside the field).
- Host owns all layout and styling; custom HTML/CSS properties are stripped.

### 4. Home Workbench Widgets (`ui.workbench`)

Plugins declaring `ui:workbench` can register Home Workbench cards via `context.ui.workbench.registerWidget(widget)` and navigate to `/workbench` with `context.ui.workbench.open()`. EdgeEver owns grid ordering, visibility toggles, card widths, per-card error boundaries, and automatic cleanup on deactivation.

- **Metadata**: `id` (`^[a-zA-Z][a-zA-Z0-9_-]{0,63}$`, unique per plugin), `title` (≤ 80 chars), optional `description` (≤ 200 chars), `icon` (host allowlist, defaults to `"layout-grid"`), `defaultSize` / `allowedSizes` (`"compact" | "wide" | "full"`, mapping to 4 / 8 / 12 columns), `chrome` (`"card"` default host card frame; `"frameless"` renders directly on the canvas with host controls revealed in the top-right on hover/focus), and `defaultEnabled` (defaults to `true`).
- **Declarative rendering (preferred, `render`)**: `render({ size, signal })` returns a `PluginWorkbenchWidgetView` normalized and rendered by the host under the active light/dark theme: `summary` (≤ 320 chars), `stats` (max 6), `progress` (max 4, clamped to `[0, max]`), `items` (max 20; clicking `noteId` opens that note directly, or `actionId` invokes `onAction(actionId, itemId)`), `actions` (max 4), and `empty`.
- **Custom DOM mount (`mount`)**: For charts or full-canvas portals (commonly paired with `defaultSize: "full"` and `chrome: "frameless"`). `mount(container, { size, signal, setHeaderActions, requestRefresh })` may return a disposer; EdgeEver aborts `signal` and runs cleanup on unmount, resize, refresh, or plugin deactivation.
- **Visibility-scoped refresh**: Declaring `refreshEvents` (e.g., `["note.created", "note.updated"]`) triggers a debounced refresh only while the workbench is open and the widget is visible.
- **Navigation helpers**: Combine with `ui:navigation` methods `context.ui.openNote(noteId, { search? })`, `context.ui.openNotebook(notebookId)`, and `context.ui.openTag(tag)` (strips leading `#`) to jump straight from a card into a note, notebook list, or tag view.

```ts
context.ui.workbench.registerWidget({
  id: "ops-overview",
  title: "Ops Overview",
  icon: "activity",
  defaultSize: "wide",
  chrome: "card",
  refreshEvents: ["note.updated"],
  async render() {
    const { notes } = await context.notes.query({ limit: 5, sort: "updated-desc" });
    return {
      stats: [{ label: "Recent", value: String(notes.length) }],
      items: notes.map((n) => ({ id: n.id, title: n.title || "Untitled", noteId: n.id })),
    };
  },
});
```

### 5. Desktop Window Materials (`ui.window`)

Client plugins can use `context.ui.window` (no extra permission required) to enable native OS backdrop materials and an optional transparent window background on the desktop main window, pairing it with their own `styles.css` for translucent or liquid-glass themes:

- **Capability detection & fallback**: Call `await context.ui.window.getCapabilities()` to inspect `{ platform, supportsMaterial, materials }`. Native materials are supported on macOS and Windows 11 22H2+ (build ≥ 22621); Web, Linux, and Windows 10 return `supportsMaterial: false` and `setMaterial()` resolves to `{ applied: false, material: "none", transparentBackground: false }`, allowing plugins to fall back to in-app CSS gradients/blur.
- **Semantic presets**: Supports `"none"`, `"glass"` (macOS `under-window` / Windows `acrylic`), `"mica"` (macOS `window` / Windows `mica`), `"sidebar"` (macOS `sidebar` / Windows `tabbed`), and `"hud"` (macOS `hud` / Windows `acrylic`). Pass `null` or `"none"` to restore the default opaque window.
- **Transparent background & CSS hooks**: Non-`"none"` materials default to `transparentBackground: true` (setting the native window background to `#00000000`). When applied, EdgeEver sets `data-edgeever-window-material="<material>"` and `data-edgeever-window-transparent="true"` on `<html>` (switching `html` and `body` backgrounds to `transparent`) and keeps Electron's `nativeTheme.themeSource` synced with the active light/dark mode.
- **Lifecycle & scope**: The host tracks ownership per plugin in a stack and automatically falls back or resets to an opaque window on plugin deactivation, failed activation, uninstall, or renderer reload/crash. Applies to the desktop main window only (system title bar style is unchanged; pop-out note windows do not run JS plugins and stay opaque).

```ts
const caps = await context.ui.window.getCapabilities();
if (caps.supportsMaterial) {
  await context.ui.window.setMaterial({ material: "glass", transparentBackground: true });
}
```

```css
/* styles.css: switch workspace surfaces to translucent layers when native material is active */
html[data-edgeever-window-transparent="true"] {
  --workspace-sidebar: rgb(255 255 255 / 0.45);
  --workspace-memo-list: rgb(255 255 255 / 0.58);
  --workspace-editor: rgb(255 255 255 / 0.72);
}
```

### 6. Reading and Editing Structured Notes

`notes.query()` / `queryContent()` / `get()` expose `kind` (`text`, `mind-map`, `flowchart`, `architecture`, `table`, `poster`, `infographic`, `video`). Full notes include a detached `contentJson` copy while retaining the persisted payload in `contentMarkdown`.

- **Read-before-edit baseline**: Diagrams, tables, posters, and infographics must be read via their dedicated `get()`, then edited with `note.revision`, `note.contentHash`, and `editToken` (which also catches unsynced local mutations). Batches validate atomically before one write; `dryRun: true` previews without saving or emitting events.
- **Diagrams (`diagrams`)**: `add/update/remove_node`, `add/update/remove_edge` (1–100 ops/batch). Deleting nodes with children requires `cascade: true`. Default preserves layout; `reflow: "all"` recomputes layout while keeping theme/structure.
- **Tables (`tables`)**: `add/update/remove_field`, `add/update/remove_record` (1–100 ops/batch). Cells key by field ID; attachments take note-owned resource ID arrays. Schema changes affecting populated cells must preview `changedCellCount` / `removedAttachmentCount` via `dryRun` and explicitly pass `allowDataChanges: true`.
- **Posters (`posters`)**: `edits: [{ id, patch }]` and `operations` (`add`, `remove`, `duplicate`, `reorder`, `group`, `ungroup`, `align`, `lock`, `apply_template`), applied as patches → operations → canvas/platform resize. Locked elements must be unlocked first; `apply_template` replaces all elements; images must belong to the note; edits clear the old preview reference without re-rendering. Query `posters.capabilities()` for limits and fonts.
- **Infographics (`infographics`)**: `set_data`, `remove_data`, `insert_data` (1–100 ops/batch, nested key/index paths) plus `set_template` / `set_theme` (see `infographics.capabilities()`). Ordinary data edits preserve templates, theme overrides, canvas config, and chat history; validated by the AntV parser, and non-round-trippable values throw `INVALID_STRUCTURED_EDIT`.
- **Transactional & sync safety**: Plugin writes recheck snapshots inside the local repository transaction; unresolved sync conflicts block further writes. Desktop hosts must provide the guarded native save bridge or throw `HOST_UPGRADE_REQUIRED` (no unguarded fallback). Cloud history retains the 5-minute snapshot policy. Maintainers can run `bun run test:plugin-sync` (included in `test:desktop:sidecar`, with optional `EDGE_EVER_LEGACY_SIDECAR_PATH` / `EDGE_EVER_LEGACY_MIGRATIONS_PATH` for upgrade verification).

### 7. Events (`PluginEventMap`)

| Event | Payload | Description |
| :--- | :--- | :--- |
| `settings.changed` | `{ key: string }` | Current plugin setting changed |
| `note.created` | `{ note, origin?: { kind: "template", templateId: string } }` | Note created in the current client |
| `note.updated` / `note.deleted` | `{ note }` / `{ noteId }` | Note updated or deleted |
| `tag.changed` | `{ previousName?, name?, deleted? }` | Tag renamed or deleted |
| `template.created` / `template.updated` / `template.deleted` | `{ template }` / `{ templateId }` | Template created, updated, or deleted |
| `resource.created` / `resource.updated` / `resource.deleted` | `{ resource }` / `{ resourceId }` | Resource uploaded, updated, renamed, or deleted |
| `workspace.sync-queue-changed` / `workspace.synced` | `{}` / `{ bootstrapped, changed }` | Sync queue state or completed sync cycle |
| `theme.changed` | `{ appearance, activeThemeId, applied, tokens }` | Host light/dark mode or active extension theme changed |

`note.created` includes `origin` when the current client creates a note from a template, including through `context.templates.use`. Existing handlers can continue to read `{ note }`. Plain creation, duplication, and merging leave `origin` absent. Notes that arrive through sync, including those created by external MCP or API calls, do not receive a local `note.created` event with template origin.

### 8. Standard Error Codes (`PLUGIN_API_ERROR_CODES`)

Structured API errors carry `error.code`:

- `NOTE_CONFLICT`: Stale snapshot or unsaved editor changes
- `RESOURCE_CONFLICT`: Mismatched resource content hash
- `INVALID_MARKDOWN_EDIT`: Invalid or overlapping UTF-16 ranges in `editMarkdown`
- `STRUCTURED_NOTE_REQUIRED`: Generic Markdown/embed write against a special note (title/tag-only `notes.update()` is allowed)
- `NOTE_TYPE_MISMATCH`: Wrong structured namespace for note `kind`
- `INVALID_STRUCTURED_EDIT`: Invalid batch operation or non-round-trippable payload
- `TABLE_DATA_CHANGES_REQUIRED`: Table schema change affects populated cells without `allowDataChanges: true`
- `HOST_UPGRADE_REQUIRED`: Older desktop host lacks the guarded native save bridge

---

## Themes (Theme Manifest)

Purely declarative `manifest.json` packages styling the **workspace chrome and default reading baseline**. Themes drive host semantic CSS variables directly and sync across the main window, multiple browser tabs, and pop-out desktop note windows. When a non-default editor typography theme is also active, prose layout stays with the editor theme while explicit extension code-block tokens take precedence.

```json
{
  "type": "theme",
  "id": "com.example.theme",
  "name": "Nord Emerald",
  "version": "1.0.0",
  "themeApiVersion": "1",
  "platforms": ["web", "desktop"],
  "modes": ["light", "dark"],
  "common": { "font.body": "Inter, \"PingFang SC\", sans-serif", "radius.medium": "0.625rem", "editor.contentWidth": "840px" },
  "light": { "color.background": "#eceff4", "color.surface": "#ffffff", "color.text": "#2e3440", "color.accent": "#168f6a" },
  "dark": { "color.background": "#242933", "color.surface": "#2e3440", "color.text": "#eceff4", "color.accent": "#5ec49a" }
}
```

### Manifest Rules & Mode Matching

- **Required**: `type: "theme"`, `id`, `name`, `version`, `themeApiVersion: "1"`, `modes` (`["light"]`, `["dark"]`, or `["light", "dark"]`).
- **Conditional**: `light` is required if `modes` includes `"light"`; `dark` is required if `modes` includes `"dark"` (dark-only themes may omit `light`). When switched to an undeclared mode, the host falls back to its built-in appearance instead of applying the wrong palette.
- **Optional**: `common` (shared across modes; overridden by `light`/`dark`), `platforms`, `locales`, `description`, `author`. Omitted tokens inherit the host's current light or dark defaults.
- **Compatibility & Helpers**: Runtime `parseExtensionManifest` ignores unknown optional tokens by default for forward compatibility; community submission and CI checks pass `{ strictThemeTokens: true }` to catch typos. `@edgeever/plugin-api` exports `defineTheme`, `resolveThemeTokens(theme, appearance)`, and `getThemeContrastWarnings(tokens)` (WCAG AA checks). Custom editor themes can also be exported as a standard `ThemeManifest` from **Settings → Custom editor theme**.

### Supported Tokens

- **Base & Semantic Colors** (`#RRGGBB` / `#RRGGBBAA`): `color.background`, `color.surface`, `color.surfaceMuted`, `color.text`, `color.textMuted`, `color.border`, `color.accent`, `color.accentForeground`, `color.success`, `color.warning`, `color.danger`
- **Granular Workspace Surfaces** (optional; fallback to `surface`/`surfaceMuted`): `color.sidebar`, `color.memoList`, `color.editorBackground`, `color.selection`, `color.hover`
- **Reading & Code Blocks** (rich-text editor + read-only Markdown): `color.link`, `color.codeBlockBackground`, `color.codeBlockText`, `color.codeBlockBorder`, `editor.codeBlockHighlight` (`"light" | "dark"`; also adapts copy button styling), `color.inlineCodeBackground`, `color.inlineCodeText`, `color.blockquoteBackground`, `color.blockquoteText`
- **Typography & Layout (bounded)**:
  - `font.body`, `font.mono`: Unicode/CJK font names supported, ≤ 200 chars, CSS syntax characters blocked
  - `font.size`: `11–24px` / `0.75–1.5rem|em` / `75–150%`
  - `lineHeight.body`: `1.1–2.4` (unitless or `rem`/`em`) / `14–48px` / `110–240%`
  - `radius.medium`: `0–24px` / `0–1.5rem|em`
  - `editor.contentWidth`: `480–1600px` / `30–100rem|em` / `50–100%`
  - `density.scale`: `0.75–1.35`

---

## Packaging, Distribution & Local Testing

### Packaging Rules

Produce a self-contained single-file bundle with `@edgeever/plugin-api` inlined into `main.js`:
- `manifest.json`: Extension manifest
- `main.js`: Single-file entry bundle (≤ 5 MB)
- `styles.css`: Optional stylesheet (≤ 1 MB)

### GitHub Distribution

1. Host `manifest.json` at the root of a public repository.
2. Publish a GitHub Release tagged to match the manifest version (`1.0.0` or `v1.0.0`) and attach the bundle assets.
3. Users install via `https://github.com/owner/repo` in the Plugin Marketplace. For verified marketplace admission, see the [Plugin Marketplace Submission Policy](plugin-marketplace-policy.md).

### Local Testing

Install bundled examples directly via local manifest URLs in the Plugin Marketplace:
- `/extensions/recent-notes/manifest.json` (example plugin)
- `/extensions/nord-emerald/manifest.json` (example theme)
