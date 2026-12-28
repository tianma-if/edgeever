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
  - [9. Local AI Agent Session Scanning (`agentSessions`)](#9-local-ai-agent-session-scanning-agentsessions)
  - [10. Execution Progress & Logging (`ui.withProgress` + `logger`)](#10-execution-progress--logging-uiwithprogress--logger)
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
- **Permissions (disclosure only)**: `notes:read` `notes:write` `notes:delete` `metadata:read` `metadata:write` `resources:read` `resources:write` `templates:read` `templates:write` `editor:read` `editor:write` `ui:commands` `ui:navigation` `ui:notices` `ui:panels` `ui:embeds` `storage` `secrets` `network` `network:public` `schedules` `ai:generate` `agent-sessions:read`.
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
| **`context.ui`** | `ui:notices`, `ui:navigation`, `ui:panels` | `showNotice`, `withProgress`, `openNote`, `openNotebook`, `openTag`, `sidebar.{registerItem,registerView,openView,closeView}`, `notifications`, `theme.get`, `window.{getCapabilities,setMaterial}`, `panels.{register,open}` | `withProgress(options, task)` renders a host-managed non-blocking progress card with optional cancellation (no extra permission; see Section 10); `openNote(id, { search?, exitSidebarView? })` reveals matches (stays in any active plugin sidebar view by default; pass `exitSidebarView: true` to return to notebooks); `openNotebook(id)` / `openTag(tag)` (strips `#`) jump to views; combine `sidebar.registerItem` / `sidebar.registerView` + `panels` to build opt-in custom sidebars and workbenches/dashboards (see Section 4; `panels` **require `purpose`**: `"workflow" \| "dashboard" \| "preview" \| "onboarding"`, custom settings pages forbidden, `presentation`: `"dialog" \| "fullscreen" \| "workspace"`); use `shell.set()` for host header/toolbar/empty, `beforeClose()` returns `boolean` or confirm dialog spec; `theme.get()` is read-only (no permission); `window` see Section 5 |
| **`context.logger`** | *(None)* | `debug`, `info`, `warn`, `error` | Writes device-local plugin logs (up to 300 entries per plugin, automatic secret redaction and `Error` stack/code extraction; viewable and copyable in Plugin Details → Logs; see Section 10) |
| **`context.commands`** | `ui:commands` | `register` | `listed?: boolean` (marketplace card) and `menu?: boolean` (toolbar menu) default to `true` |
| **`context.settings`** | *(None)* | `get`, `set`, `remove` | Current plugin's host-rendered settings; `get(key)` takes **no type parameter** and returns `Promise<string \| number \| boolean \| null>`; device-local (not synced) |
| **`context.storage`** | `storage` | `get<T>`, `set`, `remove` | Device-local KV store isolated per workspace + plugin ID |
| **`context.secrets`** | `secrets` | `get`, `set`, `remove` | Device-local encrypted secret store isolated per workspace + plugin ID |
| **`context.network`** | `network`, `network:public` | `fetch(url, init)` | `transport: "direct"` (default, CORS applies); `transport: "public"` is credential-free HTTPS port-443 `GET`/`HEAD` only |
| **`context.schedules`** | `schedules` | `upsert`, `list`, `remove` | **Desktop only**; idempotent per `key`, runs while app is open, `missedRunPolicy`: `"run-once" \| "skip"` |
| **`context.events`** | *(None)* | `on(event, handler)` | Subscribe to workspace, settings, and theme events (see Section 7) |
| **`context.ai`** | `ai:generate` | `status`, `generate`, `transcribeResource`, `transcribeMedia` | Host owns credentials; on Desktop in Local Agent (ACP) mode, routes to the selected local ACP agent (serialized, one-shot, text-only, no note MCP or tool permissions, no silent fallback to built-in models); `transcribeMedia` accepts standalone audio/video `Blob`/`File` |
| **`context.agentSessions`** | `agent-sessions:read` | `listSources`, `scan` | **Desktop only**; read-only scan of supported local AI agent histories (`claude-code`, `codex`, `antigravity`, `hermes-agent`, `workbuddy`, `deepseek-harness`) with incremental `since` filtering, host-side secret redaction, symlink escape checks, and size/count bounds; throws `HOST_UPGRADE_REQUIRED` on older desktop hosts |

### 3. Host-Rendered Settings (`settings` Schema)

- Field types: `text`, `secret` (encrypted locally, never echoed, `default` forbidden), `number` (`min`/`max`/`step`), `boolean`, `select` (1–100 options).
- Optional parent setting groups: declare `settings.groups: [{ id, label, description?, locales? }]` to render related consecutive fields as sub-items under one parent setting row (bound automatically via matching dot-namespace prefix such as `sources.*`, or explicitly via `field.group`).
- Optional host-managed field icons: declare `field.icon` using an allowlisted token from `PLUGIN_SETTING_ICONS` (such as `"agent:claude-code"`, `"agent:codex"`, `"agent:antigravity"`); unknown valid tokens are ignored gracefully for cross-version compatibility.
- Any field supports `locales` (localized copy) and read-only `list: { title?, actionLabel?, items }` (1–100 items shown in a host popover).
- Host owns layout and styling; custom HTML/CSS properties are stripped.

### 4. Custom Workbenches & Dashboards (`ui.sidebar` + `ui.panels`)

EdgeEver does not impose a built-in workbench. Plugins can provide opt-in custom workbenches, project portals, or dashboards by combining **`context.ui.sidebar.registerItem()`** (a lightweight entry in the built-in sidebar) or **`context.ui.sidebar.registerView()`** (a full custom sidebar view) with **`context.ui.panels.register({ purpose: "dashboard", presentation: "workspace" })`** (zero default UI footprint when uninstalled):

- **Embedded full-width canvas (`presentation: "workspace"`)**: keeps the left notebook sidebar visible, hides the middle note list, and hands the entire right workspace pane to `mount(container, ctx)`. When `shell.set()` is omitted on desktop, EdgeEver renders a **frameless transparent canvas** that pairs cleanly with `ui.window.setMaterial` vibrancy and custom card grids/charts (mobile keeps a host back header).
- **Modal layering**: while a `workspace` panel is open, calling `panels.open()` for a `"dialog"` panel layers the dialog on top without unmounting the underlying workbench.
- **Custom sidebar views (`sidebar.registerView`)**: each plugin may register at most 1 full custom sidebar view (`mount(container, { close })`, requires `ui:navigation`) for vertical workbenches with custom headers, search, grouped menus, badges, and dedicated color schemes:
  - **Zero-footprint host switcher**: when no plugin registers a sidebar view, the UI stays unchanged; when at least one is registered, desktop shows a 48px left host activity bar (Notes, registered views, Settings, collapse toggle; mobile renders a compact top switcher inside the sidebar drawer). Users can always return to built-in notebooks in one click, and errors or plugin deactivation automatically fall back to notebooks.
  - **Mix native editors with plugin panels**: while a custom sidebar view is active, the right pane can open `"workspace"` plugin panels via `panels.open()` or open native EdgeEver Markdown / table / diagram / whiteboard editors via `openNote(noteId)` **without leaving the custom sidebar**. `layout` defaults to `"two-column"` (hides the middle note list so the custom sidebar sits directly beside the full-width editor) or accepts `"three-column"` to keep the note list; pass `openNote(id, { exitSidebarView: true })` to return to the built-in notebooks sidebar.
  - **Scoped styling hooks**: when active, the host sets `data-plugin-sidebar-view="<pluginId>:<viewId>"` on `<aside id="edgeever-notebook-sidebar">` and `data-edgeever-plugin-sidebar-view="<pluginId>:<viewId>"` on `.edgeever-workspace-shell`, letting plugin `styles.css` style its own sidebar theme cleanly without affecting the default notes sidebar.
- **Sidebar entry & active highlight**: `sidebar.registerItem` supports icons including `"layout-grid"`, `badge`, and `active`. Set `active: true` inside `mount()` and reset `active: false` in the returned cleanup function—EdgeEver unmounts and invokes cleanup automatically when the user navigates to any notebook/note or deactivates the plugin.
- **Data & navigation**: pull workspace or live external data via `notes.query` / `notebooks.list` / `tables.get` / `network.fetch`, and jump to items with `ui.openNote()`, `ui.openNotebook()`, and `ui.openTag()`.

```ts
// Option 1: lightweight entry in the built-in sidebar + full-width right workspace panel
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

// Option 2: full custom sidebar view (mixes plugin panels and native EdgeEver notes/tables on the right)
context.ui.sidebar.registerView({
  id: "project-hub",
  title: "Project Hub",
  icon: "layout-grid",
  layout: "two-column", // default; pass "three-column" to keep the middle note list
  mount(container, { close }) {
    container.innerHTML = `
      <div class="hub-nav">
        <button data-action="gantt">Gantt Chart</button>
        <button data-action="table">Change Log Table</button>
        <button data-action="exit">Back to Notes</button>
      </div>
    `;
    const onClick = (event: Event) => {
      const action = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]")?.dataset.action;
      if (action === "gantt") void context.ui.panels.open("ops-portal");
      if (action === "table") void context.ui.openNote(tableNoteId); // opens native table editor while keeping this sidebar
      if (action === "exit") close(); // or context.ui.openNote(noteId, { exitSidebarView: true })
    };
    container.addEventListener("click", onClick);
    return () => container.removeEventListener("click", onClick);
  },
});
```

```css
/* styles.css: scoped to this plugin's active sidebar view without affecting the built-in notes sidebar */
#edgeever-notebook-sidebar[data-plugin-sidebar-view="com.example.project-hub:project-hub"] {
  --workspace-sidebar: #1d1a33;
  --workspace-divider: rgba(255, 255, 255, 0.08);
  color: #f4f2ff;
}
```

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
- `HOST_UPGRADE_REQUIRED`: Older desktop host lacks a required native bridge (e.g. transactional save bridge or local AI agent session scanner bridge)

### 9. Local AI Agent Session Scanning (`agentSessions`)

Desktop only; requires the `agent-sessions:read` permission (recommended with `"platforms": ["desktop"]` in `manifest.json`):

- **Supported sources & fixed roots**:
  - `claude-code`: `~/.claude/projects/*/*.jsonl` (honors `CLAUDE_CONFIG_DIR`), skipping `subagents/`, `agent-*`, sidechain, and meta entries.
  - `codex`: `~/.codex/sessions` and `archived_sessions` (honors `CODEX_HOME`), reading both `.jsonl` and `.jsonl.zst` archives, skipping developer prompts, and preferring final answers.
  - `antigravity`: `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl`, extracting user inputs and non-empty planner responses.
  - `hermes-agent`: `~/.hermes/state.db` and `~/.hermes/profiles/*/state.db` (honors `HERMES_HOME`), opened read-only via SQLite while skipping archived sessions, inactive rewound messages, and internal background-review harness turns.
  - `workbuddy`: `~/.workbuddy-ai/projects` and `~/.workbuddy/projects` JSONL sessions (honors `WORKBUDDY_HOME`), stripping `<system-reminder>` context blocks, unwrapping `<user_query>`, and skipping ACP connectivity probes.
  - `deepseek-harness`: `~/.dsh/sessions` (honors `DSH_HOME`), selecting the highest canonical generation `session[.vN].jsonl[.zstd]` per session directory (decoding concatenated multi-frame Zstandard streams) and skipping subagent sessions and synthetic injected messages.
- **Discovery & incremental scanning**:
  - `await context.agentSessions.listSources()` returns `{ source, available, rootPath, sessionCount, latestUpdatedAt }` per source (fast metadata inspection without parsing transcripts).
  - `await context.agentSessions.scan(input?)` returns `{ scannedAt, sessions, skippedCount, truncated, warnings }`; accepts `sources`, `since` (ISO-8601 watermark returning only newer sessions/messages), and bounds `maxSessions` (default 40, max 200), `maxMessagesPerSession` (default 40, max 200), `maxCharsPerMessage` (default 2000, max 8000), and `maxTotalChars` (default 120000, max 500000). Most recently updated sessions are prioritized first.
- **Host security boundaries & fallback**: Read-only access confined to fixed roots, rejects escaping symlinks, bounds raw/compressed file sizes, and redacts common API keys, tokens, Bearer/Basic headers, JWTs, and private key blocks before crossing IPC. Calls on Web throw a desktop-only error; older desktop hosts throw `HOST_UPGRADE_REQUIRED`.

```ts
const sources = await context.agentSessions.listSources();
const { scannedAt, sessions } = await context.agentSessions.scan({
  sources: sources.filter((item) => item.available).map((item) => item.source),
  since: lastSyncedAt,
  maxSessions: 40,
});
```

### 10. Execution Progress & Logging (`ui.withProgress` + `logger`)

- **Host default fallback**: Running commands share live state across the plugin detail view and toolbar menu with spinner feedback. Any command running longer than 600ms without calling `withProgress` automatically surfaces a subtle bottom-right progress card, and failures include a direct "View logs" shortcut.
- **Structured progress & cancellation (`context.ui.withProgress`)**: Requires no extra permission (max 3 concurrent explicit progress tasks per plugin) and cleans up automatically when the returned Promise settles or the plugin deactivates. `progress.report({ message?, percent? })` supports both indeterminate messages and determinate `0–100` bars; `cancellable: true` exposes a Cancel button wired to the `AbortSignal` passed to your task (compatible directly with `context.ai.generate`, `transcribeMedia`, and `network.fetch`).
- **Structured logs & error details (`context.logger`)**: Requires no extra permission and provides `debug`, `info`, `warn`, and `error(message, detail?)`. Passing an `Error` instance (or an object containing an `error` field) automatically extracts error name, `code`, `stack`, and `cause` chains with built-in secret redaction. The host also records activation, command lifecycle, progress steps, and uncaught errors automatically. Logs stay device-local in IndexedDB (capped at 300 entries per plugin) and are inspectable/copyable under **Plugin Details → Logs**.
- **Progressive enhancement**: Guard with `context.ui.withProgress ? ... : ...` and `context.logger?.info(...)` to stay compatible with older EdgeEver hosts.

```ts
await context.ui.withProgress(
  { title: "Scan & consolidate", message: "Preparing…", cancellable: true },
  async (progress, signal) => {
    context.logger.info("Starting scan", { trigger: "manual" });
    progress.report({ message: "Scanning sessions…", percent: 25 });
    const scan = await context.agentSessions.scan({ maxSessions: 40 });
    if (signal.aborted) return;
    progress.report({ message: `Summarizing ${scan.sessions.length} sessions…`, percent: 70 });
    try {
      await context.ai.generate({ system: "...", prompt: "...", signal });
    } catch (error) {
      context.logger.error("AI consolidation failed", { sessionCount: scan.sessions.length, error });
      throw error;
    }
  },
);
```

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
- **Granular workspace surfaces** (optional, fall back to `surface`/`surfaceMuted`): `color.sidebar`, `color.sidebarText`, `color.sidebarTextMuted`, `color.activityBar`, `color.memoList`, `color.editorBackground`, `color.selection`, `color.hover` (`color.sidebarText*` and `color.activityBar` scope to the left sidebar and 48px activity bar so themes can pair a dark sidebar with a light editor; `color.activityBar` falls back to `color.sidebar`)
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
