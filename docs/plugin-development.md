# EdgeEver Plugin Development Guide

[简体中文](plugin-development.zh-CN.md)

EdgeEver supports **client plugins (JavaScript)** and **code-free themes (declarative JSON)**, installable from the official/community marketplace, public GitHub repositories, or Manifest URLs, and synced across your workspace on Web and Desktop (Android / iOS native apps do not run plugins yet).

> [!NOTE]
> **Security Model**: Client plugins use a trusted-code model (like Obsidian) and execute directly in the client JS environment once enabled. `permissions` and `networkHosts` are install/update disclosures rather than a hard sandbox; desktop plugins can also access local data, schedules, window materials, and local agents through the host bridge. Theme packages are pure declarative JSON and execute no JS.

---

## Table of Contents

- [Plugin Contract & API Reference](#plugin-contract--api-reference)
  - [1. Plugin Manifest (`manifest.json`) & Entry](#1-plugin-manifest-manifestjson--entry)
  - [2. Core API Reference (Notes, Editor, Storage, Network, Schedules, AI)](#2-core-api-reference-notes-editor-storage-network-schedules-ai)
  - [3. Host-Rendered Settings (`settings` Schema)](#3-host-rendered-settings-settings-schema)
  - [4. Custom Workbenches & Dashboards (`ui.sidebar` + `ui.panels`)](#4-custom-workbenches--dashboards-uisidebar--uipanels)
  - [5. Desktop Window Materials (`ui.window`)](#5-desktop-window-materials-uiwindow)
  - [6. Structured Notes (Diagrams, Tables, Posters, Infographics)](#6-structured-notes-diagrams-tables-posters-infographics)
  - [7. Events (`PluginEventMap`)](#7-events-plugineventmap)
  - [8. Standard Error Codes (`PLUGIN_API_ERROR_CODES`)](#8-standard-error-codes-plugin_api_error_codes)
- [Code-Free Themes (Theme Manifest)](#code-free-themes-theme-manifest)
- [Packaging, Distribution & Local Testing](#packaging-distribution--local-testing)

---

## Plugin Contract & API Reference

Authoritative TypeScript types live in `@edgeever/plugin-api` ([packages/plugin-api/src/index.ts](../packages/plugin-api/src/index.ts), [structured-notes.ts](../packages/plugin-api/src/structured-notes.ts)). Only project-specific contracts and boundaries are listed below.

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

- **Required**: `type: "plugin"`, `id` (reverse-DNS), `name`, `version` (SemVer), `apiVersion: "2"`, `settingsUi: "host"`, `entry` (must be `./main.js` for GitHub distribution).
- **Optional**: `description`, `author`, `locales` (BCP 47 overrides for `name`/`description`, max 50), `platforms` (`"web" | "desktop" | "android" | "ios"`), `permissions`, `networkHosts` (bare hostnames, no scheme/port/path; `*.example.com` supported), `settings` (host-rendered form Schema, max 50 fields).
- **Permissions (disclosure only)**: `notes:read` `notes:write` `notes:delete` `metadata:read` `metadata:write` `resources:read` `resources:write` `templates:read` `templates:write` `editor:read` `editor:write` `ui:commands` `ui:navigation` `ui:notices` `ui:panels` `ui:embeds` `storage` `secrets` `network` `network:public` `schedules` `ai:generate`.
- **Entry Lifecycle**: `main.js` default-exports `{ activate(context), deactivate?() }` (or `definePlugin(...)` in TS). `activate` may return a cleanup function; all registrations return disposers and are reclaimed automatically on deactivation.

### 2. Core API Reference (Notes, Editor, Storage, Network, Schedules, AI)

| Namespace | Permissions (disclosure) | Core Methods | Project-Specific Constraints / Notes |
| :--- | :--- | :--- | :--- |
| **`context.notes`** | `notes:read/write/delete` | `query`, `queryContent`, `get`, `create`, `update`, `editMarkdown`, `delete`, `move`, `pin`, `restore`, `revisions.{list,restore}` | `query` max 200/page; `sort` supports `updated/created-desc/asc` & `title-asc/desc`; `editMarkdown` uses UTF-16 half-open `[from, to)` + `expectedRevision` + `expectedContentHash` |
| **`context.diagrams`** | `notes:read/write` | `get`, `edit` | Structured diagram editing (see Section 6) |
| **`context.tables`** | `notes:read/write` | `get`, `edit` | Structured table editing (see Section 6) |
| **`context.posters`** | `notes:read/write` | `capabilities`, `get`, `edit` | Structured poster editing (see Section 6) |
| **`context.infographics`** | `notes:read/write` | `capabilities`, `get`, `edit` | Structured infographic editing (see Section 6) |
| **`context.notebooks`** | `metadata:read/write` | `list`, `create`, `update`, `delete` | `update` accepts `name`, `parentId`, `sortOrder` |
| **`context.tags`** | `metadata:read/write` | `list`, `rename`, `delete` | Global tag listing, rename, and deletion |
| **`context.templates`** | `templates:read/write` | `list`, `create`, `update`, `delete`, `use` | `create` takes content or `noteId`; `use(templateId, notebookId)` creates a note |
| **`context.resources`** | `resources:read/write` | `list`, `read`, `upload`, `update`, `rename`, `delete` | 100 MiB file limit; `update` requires `expectedContentHash` |
| **`context.editor`** | `editor:read/write`, `ui:embeds` | `getSelection`, `replaceSelection`, `insertAtCursor`, `getDocument`, `editMarkdown`, `insertEmbed`, `embeds.register` | Live edits preserve unsaved drafts; `insertEmbed` **requires `resourceId`**, optional `previewResourceId`, `data` ≤ 64 KiB, serialized as `edgeever-plugin-embed` |
| **`context.ui`** | `ui:notices`, `ui:navigation`, `ui:panels` | `showNotice`, `openNote`, `openNotebook`, `openTag`, `sidebar.registerItem`, `notifications`, `theme.get`, `window.{getCapabilities,setMaterial}`, `panels.{register,open}` | `openNote(id, { search? })` reveals matches; `openNotebook(id)` / `openTag(tag)` (strips `#`) jump to views; combine `sidebar.registerItem` + `panels` to build opt-in custom workbenches/dashboards (see Section 4; `panels` **require `purpose`**: `"workflow" \| "dashboard" \| "preview" \| "onboarding"`, custom settings pages forbidden, `presentation`: `"dialog" \| "fullscreen" \| "workspace"`); use `shell.set()` for host header/toolbar/empty, `beforeClose()` returns `boolean` or confirm dialog spec; `theme.get()` is read-only (no permission); `window` see Section 5 |
| **`context.commands`** | `ui:commands` | `register` | `listed?: boolean` (marketplace card) and `menu?: boolean` (toolbar menu) default to `true` |
| **`context.settings`** | *(None)* | `get`, `set`, `remove` | Current plugin's host-rendered settings; `get(key)` takes **no type parameter** and returns `Promise<string \| number \| boolean \| string[] \| null>`; device-local (not synced) |
| **`context.storage`** | `storage` | `get<T>`, `set`, `remove` | Device-local KV store isolated per workspace + plugin ID |
| **`context.secrets`** | `secrets` | `get`, `set`, `remove` | Device-local encrypted secret store isolated per workspace + plugin ID |
| **`context.network`** | `network`, `network:public` | `fetch(url, init)` | `transport: "direct"` (default, CORS applies); `transport: "public"` is credential-free HTTPS port-443 `GET`/`HEAD` only |
| **`context.schedules`** | `schedules` | `upsert`, `list`, `remove` | **Desktop only**; idempotent per `key`, runs while app is open, `missedRunPolicy`: `"run-once" \| "skip"` |
| **`context.events`** | *(None)* | `on(event, handler)` | Subscribe to workspace, settings, and theme events (see Section 7) |
| **`context.ai`** | `ai:generate` | `status`, `generate`, `transcribeResource`, `transcribeMedia` | Host owns credentials; on Desktop in Local Agent (ACP) mode, routes to the selected local ACP agent (serialized, one-shot, text-only, no note MCP or tool permissions, no silent fallback to built-in models); `transcribeMedia` accepts standalone audio/video `Blob`/`File` |

### 3. Host-Rendered Settings (`settings` Schema)

- Field types: `text`, `secret` (encrypted locally, never echoed, `default` forbidden), `number` (`min`/`max`/`step`), `boolean`, `select` (1–100 options).
- Any field supports `locales` (localized copy) and read-only `list: { title?, actionLabel?, items }` (1–100 items shown in a host popover).
- Host owns layout and styling; custom HTML/CSS properties are stripped.

Search installed plugins and fields in Settings → Plugin settings. The marketplace detail page shares this form. Values are stored on this device per workspace, account and plugin ID. Writes emit `settings.changed`. The installation catalog syncs separately. Sidebar visibility, All Notes replacement, startup panels and dock placement belong to host preferences. Settings files exclude those preferences, category rules, history and secrets.

- Use `group` to label adjacent fields and translate it with `locales[language].group`. Both `visibleWhen` and `disabledWhen` accept `{ key, equals }` targeting an earlier non-secret scalar field.
- For a numeric slider declare `control: "slider"` plus a default, minimum and maximum. Text controls support `color` with a `#RRGGBB` default and `hotkey` for recording a shortcut. Recording a shortcut does not bind a command.
- A `multi` field takes the same options as `select` and returns an ordered array of unique string IDs. Set `sortable` for drag handles and arrow buttons. A required field needs at least one selection.
- List registered command IDs in `settings.commands`. Each runs on explicit user action and can open a workspace panel for complex editing. Users can select a workspace dashboard as a launch target when its sidebar item shares the panel ID. Direct note links take precedence.
- `settings.version` is an independent positive integer, default 1. On upgrade, `previousKey` copies compatible public values to unset fields. Import validates the plugin ID, version, keys and values before writing. It rejects future versions, secrets and unknown fields. Older files can use the declared previous key. Reset only removes public field overrides.

### 4. Custom Workbenches & Dashboards (`ui.sidebar` + `ui.panels`)

EdgeEver does not impose a built-in workbench. Plugins can provide opt-in custom workbenches, ops portals, or dashboards by combining **`context.ui.sidebar.registerItem()`** with **`context.ui.panels.register({ purpose: "dashboard", presentation: "workspace" })`** (zero default UI footprint when uninstalled):

- **Embedded full-width canvas (`presentation: "workspace"`)**: keeps the left notebook sidebar visible, hides the middle note list, and hands the entire right workspace pane to `mount(container, ctx)`. When `shell.set()` is omitted on desktop, EdgeEver renders a **frameless transparent canvas** that pairs cleanly with `ui.window.setMaterial` vibrancy and custom card grids/charts (mobile keeps a host back header).
- **Modal layering**: while a `workspace` panel is open, calling `panels.open()` for a `"dialog"` panel layers the dialog on top without unmounting the underlying workbench.
- **Sidebar entry & active highlight**: `sidebar.registerItem` supports icons including `"layout-grid"`, `badge`, and `active`. Set `active: true` inside `mount()` and reset `active: false` in the returned cleanup function—EdgeEver unmounts and invokes cleanup automatically when the user navigates to any notebook/note or deactivates the plugin.
- **Data & navigation**: pull workspace or live external data via `notes.query` / `notebooks.list` / `tables.get` / `network.fetch`, and jump to items with `ui.openNote()`, `ui.openNotebook()`, and `ui.openTag()`.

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
  async mount(container) {
    nav.update({ active: true });
    const { notes } = await context.notes.query({ limit: 8, sort: "updated-desc" });
    container.innerHTML = `<div class="ops-grid"></div>`;
    // Mount custom cards, charts, or live status; navigate via context.ui.openNote / openNotebook / openTag
    return () => nav.update({ active: false });
  },
});
```

#### Dockable views and layout presets

Use sidebar customization → Workspace layout to enable a registered tree. A replacement tree takes over the list only for individual notebooks. Search filters expanded notebooks. All Notes, tags and trash keep the native list.

**Notebook tree API**. Check for `ui.sidebar.registerTree` before use. It shares the two-entry limit with `registerView` and `registerItem`. Declare `ui:navigation`, `ui:panels` and `metadata:read`, plus `notes:read` for summaries and `notes:write` for mutations. The existing trusted-code model applies.

- Pass `id`, `label`, an optional `icon` and at least one of the following callbacks. The provider appears in layout settings only.
- `mapNote(note)` synchronously maps a summary to a node. The host loads and pages direct notes in the parent notebook. This callback is required for `replaceMemoList: true`. The default retains the middle column.
- `getChildren(notebook, signal)` returns an array of additional nodes or a promise for one. Collapse, refresh and disposal abort the signal and discard late results. Use the handle’s `refresh()` to reload expanded providers and `dispose()` to unregister.
- Each node needs a stable unique sibling `id`, a text `label` and an `onClick` callback. Icons include sidebar icons, note kinds and `star`. Each entry in `actions` supplies `label` and `run` for both context and hover menus. A `noteId` enables selection highlighting and, with `draggable: true`, native notebook moves. Custom targets can receive note IDs via `onDropNotes(ids)` and decide how to handle them.

Use the sidebar customization dialog to order, hide, move or resize views. Views in one dock share tabs. Named presets are local to the account and device. JSON import replaces only the current layout and cannot install plugins or replace saved presets. Hidden or disabled views retain their settings. Narrow screens and focus mode suspend docks.

- Check for optional API v2 capability `ui.sidebar.registerView`. It shares the two-entry limit with `registerItem`. Declare `ui:navigation` and `ui:panels`, plus `notes:read` for navigation state.
- Supply `id`, `label`, optional `icon` and default `placement` (`sidebar`, `right`, `bottom`, `top`, `status`, `activity`). The host calls `mount(container, signal)` for the selected tab. Switching, moving or closing the view aborts the signal and invokes the returned cleanup. Inline-only views can set `memoList: "inline"` and omit mount.
- Read initial state via `ui.getNavigation?.()` and subscribe to `workspace.navigation-changed`. The title may arrive after the note ID. Disabling the plugin releases its subscriptions.
- With a ready web mirror, `notes.localSnapshot?.()` returns up to 2,000 summaries in the All Notes scope. Otherwise it returns null or is unavailable. Request further pages via `notes.query({ scope: "all-notes", offset, limit: 200 })`.

### 5. Desktop Window Materials (`ui.window`)

Use `context.ui.window` (no extra permission required) to enable native OS backdrop materials and an optional transparent background on the desktop main window:

- **Capability detection & fallback**: `await context.ui.window.getCapabilities()` returns `{ platform, supportsMaterial, materials }`. Supported on macOS and Windows 11 22H2+ (build ≥ 22621); Web, Linux, and Windows 10 return `supportsMaterial: false` and `setMaterial()` resolves to `{ applied: false, material: "none", transparentBackground: false }`.
- **Semantic presets**: `"none"`, `"glass"` (macOS `under-window` / Windows `acrylic`), `"mica"` (macOS `window` / Windows `mica`), `"sidebar"` (macOS `sidebar` / Windows `tabbed`), `"hud"` (macOS `hud` / Windows `acrylic`); pass `null` or `"none"` to restore opaque defaults.
- **Transparent background, root hooks & CSS variables**: Non-`"none"` materials default to `transparentBackground: true` (native background `#00000000`). When applied, EdgeEver sets `data-edgeever-window-material="<material>"` and `data-edgeever-window-transparent="true"` on `<html>` (switching `html, body` to `transparent`) and syncs Electron's `nativeTheme.themeSource` with light/dark mode. Plugin `styles.css` can override core workspace CSS variables: `--workspace-canvas`, `--workspace-sidebar`, `--workspace-memo-list`, `--workspace-editor`, `--workspace-divider`, `--workspace-memo-divider`, `--workspace-selection`, `--workspace-hover`.
- **Lifecycle & scope**: Host tracks per-plugin ownership in a stack and automatically falls back or resets to opaque on deactivation, failed activation, uninstall, or renderer reload/crash. Applies to the desktop main window only (system title bar is unchanged; pop-out note windows do not run JS plugins and remain opaque).

```ts
if ((await context.ui.window.getCapabilities()).supportsMaterial) {
  await context.ui.window.setMaterial({ material: "glass", transparentBackground: true });
}
```

### 6. Structured Notes (Diagrams, Tables, Posters, Infographics)

`notes.query()` / `queryContent()` / `get()` expose `kind` (`text`, `mind-map`, `flowchart`, `architecture`, `table`, `poster`, `infographic`, `video`). Full notes include a detached `contentJson` copy while retaining the persisted payload in `contentMarkdown`.

- **Read-before-edit baseline**: Read via dedicated `get()`, then edit with `note.revision`, `note.contentHash`, and `editToken`. Batches validate atomically before one write; `dryRun: true` previews without saving or emitting events.
- **Diagrams (`diagrams`)**: `add/update/remove_node`, `add/update/remove_edge` (1–100 ops/batch); deleting nodes with children requires `cascade: true`; default preserves layout, `reflow: "all"` recomputes layout while keeping theme/structure.
- **Tables (`tables`)**: `add/update/remove_field`, `add/update/remove_record` (1–100 ops/batch); cells key by field ID, attachments take note-owned resource ID arrays. Schema changes affecting populated cells must preview `changedCellCount` / `removedAttachmentCount` via `dryRun` and pass `allowDataChanges: true`.
- **Posters (`posters`)**: `edits: [{ id, patch }]` + `operations` (`add`, `remove`, `duplicate`, `reorder`, `group`, `ungroup`, `align`, `lock`, `apply_template`), applied as patches → operations → canvas/platform resize. Locked elements must be unlocked first; `apply_template` replaces all elements; images must belong to the note; edits clear the old preview reference without re-rendering. Query `posters.capabilities()` for limits and fonts.
- **Infographics (`infographics`)**: `set_data`, `remove_data`, `insert_data` (1–100 ops/batch, nested key/index paths) plus `set_template` / `set_theme` (see `infographics.capabilities()`). Ordinary data edits preserve templates, theme overrides, canvas config, and chat history; validated by the AntV parser, and non-round-trippable values throw `INVALID_STRUCTURED_EDIT`.
- **Transactional & sync safety**: Writes recheck snapshots inside the local repository transaction; unresolved sync conflicts block further writes. Desktop hosts require the guarded native save bridge or throw `HOST_UPGRADE_REQUIRED` (no unguarded fallback). Cloud history retains the 5-minute snapshot policy.

### 7. Events (`PluginEventMap`)

| Event | Payload | Description |
| :--- | :--- | :--- |
| `settings.changed` | `{ key: string }` | Current plugin setting changed |
| `note.created` | `{ note, origin?: { kind: "template", templateId: string } }` | Note created on this client; includes `origin` when created from a template (including `templates.use`), omitted for normal/copy/merge or synced notes (including MCP/API) |
| `note.updated` / `note.deleted` | `{ note }` / `{ noteId }` | Note updated or deleted |
| `tag.changed` | `{ previousName?, name?, deleted? }` | Tag renamed or deleted |
| `template.created` / `template.updated` / `template.deleted` | `{ template }` / `{ templateId }` | Template created, updated, or deleted |
| `resource.created` / `resource.updated` / `resource.deleted` | `{ resource }` / `{ resourceId }` | Resource created, updated, or deleted |
| `workspace.sync-queue-changed` / `workspace.synced` | `{}` / `{ bootstrapped, changed }` | Sync queue change / sync completed |
| `theme.changed` | `{ appearance, activeThemeId, applied, tokens }` | Appearance or active theme changed |

### 8. Standard Error Codes (`PLUGIN_API_ERROR_CODES`)

Attached to `error.code`:

- `NOTE_CONFLICT`: Stale snapshot or unsaved editor changes
- `RESOURCE_CONFLICT`: Resource content hash mismatch
- `INVALID_MARKDOWN_EDIT`: Invalid or overlapping `editMarkdown` ranges
- `STRUCTURED_NOTE_REQUIRED`: Generic Markdown/Embed write on a structured note (title/tag-only `notes.update()` is allowed)
- `NOTE_TYPE_MISMATCH`: Structured note kind does not match the called API
- `INVALID_STRUCTURED_EDIT`: Invalid structured batch or lossy infographic round-trip
- `TABLE_DATA_CHANGES_REQUIRED`: Table schema edit affects populated data without `allowDataChanges: true`
- `HOST_UPGRADE_REQUIRED`: Older desktop host lacks the transactional save bridge

---

## Code-Free Themes (Theme Manifest)

Pure declarative `manifest.json` driving host semantic CSS variables across the main window, multiple tabs, and pop-out desktop note windows. When a non-default editor typography theme is also active, editor body styling follows it while explicit extension code-block tokens take precedence.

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

- **Manifest rules & mode matching**: Required `type: "theme"`, `id`, `name`, `version`, `themeApiVersion: "1"`, `modes` (`["light"]` / `["dark"]` / `["light", "dark"]`); `light` required when `"light"` is in `modes`, `dark` required when `"dark"` is in `modes` (unsupported mode falls back to default appearance); optional `common` (overridden by mode tokens), `platforms`, `locales`, `description`, `author`. Runtime `parseExtensionManifest` ignores unknown optional tokens by default; pass `{ strictThemeTokens: true }` for submission/CI checks. `@edgeever/plugin-api` exports `defineTheme`, `resolveThemeTokens(theme, appearance)`, and `getThemeContrastWarnings(tokens)`; standard `ThemeManifest` files can also be exported from **Settings → Custom Editor Themes**.
- **Base & semantic colors** (`#RRGGBB` / `#RRGGBBAA`): `color.background`, `color.surface`, `color.surfaceMuted`, `color.text`, `color.textMuted`, `color.border`, `color.accent`, `color.accentForeground`, `color.createMemoButton`, `color.createMemoButtonForeground`, `color.success`, `color.warning`, `color.danger` (`color.createMemoButton*` defaults to `color.accent` / `color.accentForeground` when omitted, and overrides only the top-left New Note circular `+` button background & icon color)
- **Granular workspace surfaces** (optional, fall back to `surface`/`surfaceMuted`): `color.sidebar`, `color.memoList`, `color.editorBackground`, `color.selection`, `color.hover`
- **Reading & code blocks**: `color.link`, `color.codeBlockBackground`, `color.codeBlockText`, `color.codeBlockBorder`, `editor.codeBlockHighlight` (`"light" | "dark"`), `color.inlineCodeBackground`, `color.inlineCodeText`, `color.blockquoteBackground`, `color.blockquoteText`
- **Typography & layout (safe bounds enforced)**:
  - `font.body`, `font.mono`: Unicode/CJK font names supported, ≤ 200 chars, no CSS syntax characters
  - `font.size`: `11–24px` / `0.75–1.5rem|em` / `75–150%`
  - `lineHeight.body`: `1.1–2.4` (unitless or `rem`/`em`) / `14–48px` / `110–240%`
  - `radius.medium`: `0–24px` / `0–1.5rem|em`
  - `editor.contentWidth`: `480–1600px` / `30–100rem|em` / `50–100%`
  - `density.scale`: `0.75–1.35`

---

## Packaging, Distribution & Local Testing

- **Packaging**: Single-file bundle with no relative imports, inlining `@edgeever/plugin-api` into `main.js`:
  - `manifest.json`: extension manifest
  - `main.js`: bundled entry script (≤ 5 MB)
  - `styles.css`: optional stylesheet (≤ 1 MB, injected into `<head>` when active and removed on deactivation)
- **GitHub distribution**: Place `manifest.json` at the public repo root → publish a Release Tag matching `version` (e.g. `1.0.0` or `v1.0.0`) with the assets above → install via `https://github.com/owner/repo` in the Plugin Marketplace. Official marketplace rules: [Official Plugin Marketplace Policy](plugin-marketplace-policy.md).
- **Local testing**: Load bundled examples via Manifest URL in the marketplace: `/extensions/recent-notes/manifest.json` (plugin) and `/extensions/nord-emerald/manifest.json` (theme).
