# Mobile and Narrow-Desktop Share Experience: Problems and Final Implementation

- Updated: 2026-12-19
- Scope: web (`apps/web`, `apps/api`, `packages/client`, `packages/shared`); the Android Expo client and the iOS SwiftUI client are out of scope
- Verification: `bun run typecheck` and `bun run build:web` pass; the share management and share route tests pass

## Summary

The original diagnosis holds: the problem was not a narrow-screen styling offset but a desktop information architecture compressed onto mobile, where touch entry points, action hierarchy and content containers all failed at once. On top of that, `1024/768` mixed a container breakpoint with a viewport breakpoint, and crossing `1024px` unmounted the share management tree and lost dialog state.

The final implementation covers all 11 problem areas and additionally ships work that was outside the original audit (read-only poster rendering, dark theme, revoke confirmation, record scoping for preview and attachment reads, transfer pre-checks, inline subfolder creation). It differs from the original plan in one way:

1. The notebook drawer ends up with an inline `…` menu that carries the full set of management actions, while the original audit only asked for a trailing `Share2` (section 3).

## Problems and final implementation

### 1. Memo list: cards had no reachable share entry point

Problem:

- Row actions were hidden below `lg` and relied on `group-hover` / `group-focus-within`, so touch had no stable entry point.
- The per-memo menu mixes open, select, pin, copy id, move, duplicate, share, notebook sites, WeChat copy, several exports, templates and delete; share-status lookup, local-unsynced disabling and the move submenu cannot be expressed as a static array.
- A desktop `768px` fine-pointer window was classified as mobile by viewport-only rules, so cards had no row-level actions at all.

Final implementation:

- `MemoCard.tsx`: the `…` trigger now lives in the flex row permanently (no reserved gutter for hidden actions), grows its hit area with `edgeever-touch-hit`, still reveals on hover/focus at `lg`, and keeps pin/delete shortcuts desktop-only.
- `MemoListPane.tsx`: `buildMemoActionGroups(memo)` is the single action source, carrying groups, disabled state, danger flag, submenu (move to notebook), tooltip and notebook sites; both the desktop `DropdownMenu` and the mobile sheet render from it, replacing roughly 200 lines of duplicated JSX.
- `MemoListMobileSheets.tsx`: new `MobileMemoActionsSheet` (drawer + submenu + notebook-sites sheet presentation).
- Share-status queries now use the shared `memoShareQueryKey`.

Difference from the original plan: the implementation gates `…` and the shortcut buttons on the `lg` viewport, so in a narrow desktop pane (viewport ≥1024) `…` appears on hover/focus.

### 2. Memo detail and mobile editor: no share entry point

Problem:

- The direct share button on the detail page was gated by `editorColumnWidth >= 960`, so it was invisible on mobile.
- The mobile editor page had no equivalent entry point, so the path was not closed after entering edit mode.
- At desktop `768px` the header had neither share nor more-actions.

Final implementation:

- `EditorPane.tsx`: a new `editorHeaderRef` measures the header container, `showDirectShareButton = !readOnly && !mobileEditingActive && editorHeaderWidth >= 760`; the more-actions button is always visible, and the more menu hides its share item while the direct button is shown.
- `MobileStandaloneTiptapEditor.tsx` + `MobileStandaloneEditorParts.tsx`: the mobile editor header gains a share button (`Share2` when not shared, `Globe` when shared) that reuses `ShareMemoDialog` and `memoShareQueryKey`, disabled for local unsynced memos.
- `mobile-edit.tsx`: adds `TooltipProvider` and the global stylesheet import.

### 3. Notebook picker drawer: no share entry point and broken initial scrolling

Problem:

- Opening the drawer called `scrollIntoView({ block: "center" })`, which scrolls every scrollable ancestor and pushed the fixed header and close button off screen.
- Rows only had expand and select hot zones, with no share entry point.

Final implementation:

- `WorkspaceMobileChrome.tsx`: opening the drawer now adjusts `scrollTop` inside the list container instead of calling `scrollIntoView`.
- Each row gains a `…` menu: new child notebook, Markdown import, rename, copy id, appearance, show/hide from all notes, share, delete (disabled with an explanation for the inbox); the share item reuses `ShareNotebookDialog` and computes `inherited` from ancestor shares.
- The desktop context menu, the desktop inline `…` menu and the mobile drawer all render from `buildNotebookActions` in `apps/web/src/lib/notebook-actions.ts`, so items, disabled conditions and danger flags are maintained once and the three surfaces only render them.
- Publicly shared notebooks show a Globe indicator; copy id reuses `ClipboardCopyNotice`.

Difference from the original plan: the audit only asked for a trailing `Share2` button; the implementation uses an inline `…` menu that carries the full set of management actions.

### 4. Assets: mixed toolbar, hidden action area and clipped grid actions

Problem:

- Categories, search, path and actions were mixed in one row; mobile users had to scroll horizontally to understand where they were.
- List rows reserved width for hidden actions, squeezing filenames; grid cards had no entry point by default.
- The grid action overlay laid out six 28px buttons, which overflowed on 168–175px cards and was clipped by `overflow-hidden`.
- In selection mode the thumbnail and title were two separate buttons that both toggled selection, creating nested hot zones.

Final implementation:

- New `apps/web/src/components/assets/assets-pane.css`: toolbar and grid use container queries (`@container`). In narrow containers categories, path and search move to separate rows and tool actions collapse behind a toggle inside the search row; grid columns (2/3/4/5) follow container width.
- The default layout follows the viewport (`<1024` list, `≥1024` grid); an explicit user choice is persisted in localStorage and no longer overridden across breakpoints.
- `AssetsPane.tsx` extracts `buildAssetEntryActions`, paired with `EntryActionPanel` (mobile/touch bottom panel), `EntryDesktopActions` (desktop hover) and `useEntryActionsPanel` (close on outside pointer down); list and grid share the same action data.
- Selection mode uses a single selection hot zone (one `role="checkbox"` button per row/card), with no nesting.
- A per-entry move action was added; inline subfolder creation in the move dialog and in the transfer dialog shares `apps/web/src/lib/use-create-subfolder.ts`.

Difference from the original plan: entry action panels and desktop hover actions now switch on "fine pointer + container width ≥40rem" instead of the `lg:` viewport gate; the toolbar and `assets-grid` use container queries as well.

### 5. Share creation dialogs: link-level actions mixed into the footer

Problem:

- On mobile the footer split "revoke sharing" and "view raw content / open share page" into two rows.
- Link rows already existed, but the open action lived outside them, so its ownership was unclear.
- On desktop the copy button was hover-only and the URL text itself opened the link.
- `AssetShareDialog` only showed a raw link for `textResource`, while `/share/asset/:code/raw` serves any single-file resource.

Final implementation:

- `ShareDialogCurrentLink` in `ShareDialogFrame.tsx` gained `onOpen` / `openLabel` / `emphasis`: the URL is selectable text, low-emphasis copy and open icons are always visible at the row end, and a successful copy is confirmed inline.
- The footers of all three creation dialogs (memo, notebook, asset) now only keep "revoke sharing", wired to `ShareRevokeConfirmDialog`.
- Raw link entries stay on the sharer's side: the asset creation dialog always shows the raw content entry for a single-file resource, and the memo creation dialog keeps the upstream default of showing the raw text link row under password protection with copy disabled and no open entry; the raw route itself enforces password protection and expiry (403 / 410).
- Asset raw links now cover any single-file resource and are labelled "view raw text / view raw file" by type.
- `ShareDialogFrame` uses `useInRouterContext`, so "view all" degrades to a plain anchor outside a router context.

### 6. Share records: filters ate the first screen, cards were noisy, action breakpoints mismatched

Problem:

- Every group repeated a four-row filter block, pushing the first record below the fold on mobile; empty groups still rendered filters and a large empty state.
- Cards expanded default empty values such as "no password set, not enabled, not counted, not recorded".
- Card switching used a container query while button enlargement used `@media (max-width: 720px)`, producing card layout with desktop-sized icons at `1024/768`.

Final implementation:

- Filter state moved up to `ShareManagementCard.tsx`: search (280ms debounce), kind scope and a filter panel (method or permission, status, date range), stored per direction, with an active count and "clear filters"; groups keep only sorting and multi-select.
- `ShareManagementSection.tsx` extracts `buildRecordActions`; desktop row actions and the card action bar render the same array, and card mode is driven by a container query so layout and button size share one source.
- Cards expand an equal-width action bar on click or keyboard and collapse on outside pointer down; multi-select hides the per-card action bar.
- Row-level expansion only applies in card mode: `use-share-block-card-mode.ts` decides card mode once, and outside card mode rows neither expand on click nor enter the keyboard focus order.
- An unfiltered empty result renders the empty state (`emptyUnfiltered`), while filtered and error states render their own notices instead of sharing one empty block.
- Single and batch revoke both go through `ShareRevokeConfirmDialog`.
- The page-level heading was removed.

### 7. Received records: duplicated information, unexplained disabled actions, confusing delete semantics

Problem:

- Sharer, permission, source path, time and expiry were laid out in an unbalanced two-column grid, making cards long.
- Disabled download/transfer had no text, and five small icons did not match the card layout.
- Content permission and record deletion are different concepts, easily misread as "read-only means you cannot delete the record".

Final implementation:

- Received records share `ShareManagementSection` (`is-incoming`), the card skeleton and the action bar with share records, while keeping their own fields and actions.
- The permission badge only explains download/transfer; deleting a record is separate, shown by `canDeleteRecord`, pinned to the right in danger styling.
- Action order: preview, download, transfer, share details, delete record.

### 8. Note and table previews: tiny controls, clipped content, footer could lose the back action

Problem:

- Three 30px header icons had no text labels, and mobile still showed a low-value "widen content" toggle.
- Read-only status and content type occupied two rows, compressing the body.
- A 720px table inside the narrow body clipped its third column with no horizontal-scroll hint.
- The footer wrapped on narrow screens, and keeping only one primary action would have lost "back to directory" after folder/notebook drill-down.

Final implementation:

- `ShareManagementPreviewDialog.tsx`: the header merges into title plus subtitle (status · source · restriction), copy moves into the header, the old toolbar row is removed, and "widen content" hides when the dialog is already expanded or the toggle would do nothing.
- `AssetTextEditor.tsx`: hides the widen toggle when the preview area is not wider than the reading cap.
- `AssetMarkdownPreview.tsx`: new `tableScrollHint` shows "swipe horizontally to view the table" when a scrollable table is on screen.
- The footer appears only for folder/notebook drill-down (back to directory) or recipient export actions (download/transfer); closing is handled by the header button.
- The preview body is no longer locked by expiry: expiry binds recipients only and is expressed by the API returning 410.
- Diagram previews receive `diagramControls`.
- Preview and attachment reads are scoped by `method` + `shareId`; a missing storage object returns 409 `shared_resource_missing` and the UI shows "shared file was deleted".

### 9. Mind-map preview: fixed canvas clipping and no visible controls

Problem:

- `ReadOnlyX6Diagram` received `controls={site}` (`site=false`) in share previews, so no controls were visible.
- The "readable first" opening logic is intentional and must not be replaced by forced fit-to-width.
- Ordinary size changes only panned the canvas without re-fitting or re-focusing, so right-hand branches stayed clipped at `1440/1024`.

Final implementation:

- `packages/shared/src/diagram-reader.ts`: adds `fit` / `read` / `manual` modes, `subscribe` / `getState` / `setMode` / `zoomBy` and a `clipped` flag; significant container changes (≥72px or 12%) re-fit, re-read or re-centre according to the current mode instead of only panning.
- `ReadOnlyX6Diagram.tsx`: new toolbar (readable/overview segmented switch, zoom out, zoom in, zoom percentage, fullscreen) plus a "content extends past the canvas" pan hint; control sizing follows container queries and coarse pointer; the theme now follows `resolvedTheme`.
- The preview dialog enables the controls through `diagramControls`, and follows diagram fullscreen via `:has(.edgeever-x6-fullscreen)`.
- Diagram and infographic notes no longer offer "widen content".

### 10. Public link management: hover-only actions and raw links as prominent as current links

Problem:

- On desktop (fine pointer + `min-width: 721px`) copy/open were hover/focus-only, and the URL text itself was the open button.
- On mobile two large buttons outweighed the URL, and the raw link repeated the same button row.

Final implementation:

- `LinkRow` in `ShareManagementDetailDialog.tsx`: always-visible copy and open, copied state, `secondary` emphasis; the URL is selectable text and no longer navigates; raw links are labelled "raw text / raw file" by kind.
- API: `rawLink` is always returned for public shares and the raw route enforces password protection and expiry; preview and attachment reads accept a `method` + `shareId` scope so the right record is resolved when the same content has several shares; expiry binds recipients only; a missing storage object returns 409 `shared_resource_missing`.
- `packages/client`: new `ShareManagementRecordScope` and a single scope-query builder.

### 11. Crossing 1024px unmounted share management and lost dialog state

Problem:

- `renderTabContent` in `SettingsPane.tsx` returned `null` on layout mismatch, so resizing from `1440/1024` to `768` unmounted the whole `ShareManagementCard`, losing open management/preview dialogs and unsaved form state.
- The same root cause affected mind-map previews and tablet rotation.

Final implementation:

- `SettingsPane.tsx`: the sharing tab renders through a single `<main>` branch instead of separate desktop/mobile trees, so the component tree stays mounted across breakpoints.
- `ShareDialogFrame.tsx`: uses `useInRouterContext` so it no longer breaks outside a router context.
- `WorkspaceApp.tsx`: the safe-mode notice offers "back to note list" on narrow screens, `recoveryNoticeDismissed` prevents it from covering the editor again after leaving it, and closing a tool view returns to the list on narrow screens.

## Changes beyond the original audit

- Read-only poster rendering: `public-share-body.ts` detects the poster marker and strips marker text; the new `ReadOnlyPoster` prefers the stored preview image (reusing `api.getResourceBlob` and `toDesktopResourceUrl`), renders in the browser when it is missing, and falls back to Markdown on failure.
- Dark theme: `theme-tokens.css` adjusts switch tokens; `button.tsx` exports dark brand class names for reuse; share management control sizing and dialog animation are adjusted alongside, with theme variables supplied by `theme-tokens.css`; `ui-palette.test.mjs` is updated accordingly.
- Share management surfaces read the shared theme tokens: secondary link boxes and disabled buttons no longer stand out against the panel in dark mode, and disabled/hover fills use the `--card` / `--muted` surfaces; `ui-palette.test.mjs` covers the new tokens.
- Revoke confirmation: new `ShareRevokeConfirmDialog`, with all five entry points sharing `useRevokeConfirm` so the confirm dialog and request state exist once.
- Transfer pre-checks: `share-management-transfer-service.ts` verifies that source objects exist before transferring, covering notes, notebooks, assets, folders and single resources; the folder query fetches `MAX_SHARE_TRANSFER_RESOURCES + 1` rows to detect over-limit batches, existence checks run in fixed-concurrency chunks, and a missing object returns 409 `shared_resource_missing`.
- Inline subfolder creation in both the asset move dialog and the transfer dialog, sharing `useCreateSubfolder`.
- Shared interaction hooks: copy feedback is unified in `useCopyFeedback`, revoke confirmation in `useRevokeConfirm` and subfolder creation in `useCreateSubfolder`, each with a single implementation.
- Copy internationalisation: all share management copy moved to `packages/shared/src/i18n/share-management/*` (9 locales), with no Chinese strings left hard-coded in components.
- Style placement: the table horizontal-scroll hint styles live in `asset-markdown-preview.css` and the diagram control styles in `styles/globals/diagram-reader.css`.

## Interaction rules as implemented

### Input capability and containers

- Coarse pointer: key controls get at least 44×44px hit areas (`edgeever-coarse-target` / `edgeever-touch-hit`) and actions stay visible.
- Fine pointer: compact visual size is kept, but hover is no longer the only entry point.
- Container width decides the form: asset toolbar and grid, share-record table/cards and diagram controls are container-query driven.
- The viewport still decides page-level navigation and the desktop/mobile switch for memo card row actions; asset entry actions are now decided by pointer capability together with container width.

### Action models

- Memos, notebooks, assets and share records each have one action definition (`buildMemoActionGroups` / `buildNotebookActions` / `buildAssetEntryActions` / `buildRecordActions`); desktop menus, mobile sheets, card action bars and table row actions are only surface adapters.
- Action models carry handlers, disabled conditions, danger flags and submenus, without duplicating copy or permission logic.
- Lists centred on open/navigate use "primary hot zone + `…` + bottom panel"; record lists use "select card + equal-width bottom action bar"; batch selection uses a dedicated checkbox mode.

### Link rows

- URL text is selectable and does not open by default.
- Copy/open icons are always visible on desktop and mobile; hover only enhances visuals.
- The current link is primary; the raw link is structurally identical but one level lower. The share detail dialog and the asset creation dialog always show it to the sharer, and the server decides whether the request succeeds; the memo creation dialog keeps the row under password protection but disables copy and hides the open entry.
- Footers carry dialog-level actions only, never link-level open actions.

### Previews

- The header is title, subtitle (status · source · restriction) and tool buttons; closing lives in the header.
- The footer appears only when there is contextual back navigation or recipient export actions.
- Tables get a horizontal-scroll hint; diagrams get readable/overview, zoom, zoom percentage, fullscreen and a pan hint.

## Main files involved

- Memo list: `apps/web/src/components/MemoCard.tsx`, `MemoListPane.tsx`, `MemoListMobileSheets.tsx`, `MemoNotebookSites.tsx`
- Memo detail and mobile editor: `apps/web/src/components/EditorPane.tsx`, `MobileStandaloneTiptapEditor.tsx`, `MobileStandaloneEditorParts.tsx`, `apps/web/src/mobile-edit.tsx`
- Notebook drawer and workspace shell: `apps/web/src/components/WorkspaceMobileChrome.tsx`, `NotebookTreeItem.tsx`, `WorkspaceApp.tsx`, `SettingsPane.tsx`, `EditorPaneErrorBoundary.tsx`, `apps/web/src/lib/notebook-actions.ts`
- Assets: `apps/web/src/components/AssetsPane.tsx`, `assets/assets-pane.css`, `assets/AssetFolderTreeSelect.tsx`, `assets/AssetPickerDialog.tsx`, `apps/web/src/lib/use-create-subfolder.ts`
- Share dialogs: `apps/web/src/components/dialogs/ShareDialogFrame.tsx`, `ShareMemoDialog.tsx`, `ShareNotebookDialog.tsx`, `AssetShareDialog.tsx`, `ConfirmDialogs.tsx`, `share-dialog-layout.ts`
- Share management and preview: `apps/web/src/components/settings/ShareManagementCard.tsx`, `ShareManagementSection.tsx`, `ShareManagementDetailDialog.tsx`, `ShareManagementPreviewDialog.tsx`, `ShareManagementTransferDialog.tsx`, `use-share-block-card-mode.ts`, `share-management-actions.ts`, `share-management-utils.ts`
- Read-only rendering: `apps/web/src/components/ReadOnlyNoteBody.tsx`, `ReadOnlyX6Diagram.tsx`, `ReadOnlyPoster.tsx`, `AssetMarkdownPreview.tsx`, `AssetTextPreview.tsx`, `AssetTextEditor.tsx`, `asset-markdown-preview.css`, `apps/web/src/lib/public-share-body.ts`
- Server and contracts: `apps/api/src/share-management-routes.ts`, `share-management-service.ts`, `share-management-transfer-service.ts`, `packages/client/src/index.ts`, `packages/shared/src/diagram-reader.ts`
- Theme and i18n: `apps/web/src/styles/globals/theme-tokens.css`, `apps/web/src/styles/globals/diagram-reader.css`, `apps/web/src/components/ui/button.tsx`, `apps/web/src/lib/ui-palette.test.mjs`, `packages/shared/src/i18n/*`, `packages/shared/src/i18n/share-management/*`
