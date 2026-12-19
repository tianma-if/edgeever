# Share management, received downloads, and transfer design

[简体中文](share-management-design.zh-CN.md)

Updated: 2026-12-19. Status: first implementation complete and accepted.

This document consolidates the product requirements, interaction rules, and acceptance results for public links, internal sharing, share management, received records, previews, downloads, and transfers. Migration, API, authorization, and browser verification results are recorded in section 16. The attachment domain model, complete API contract, migration details, and route mapping are maintained in [Workspace Attachment Library Implementation Plan](attachment-library-plan.md); this document keeps only the route summary needed to explain interaction and permissions instead of duplicating the full API tables.

Implementation gaps, TODOs, and statements that an API is not yet available belong only in the design document and implementation plan; they must never be rendered in user-facing pages. The UI should communicate only the actual permission, expiry, status, unavailability reason, and consequences of destructive actions.

## 1. Background and goals

Before this redesign, sharing was distributed across notes, notebooks, attachments, and Settings:

- Public links existed for notes, notebooks, and attachments, but capabilities differed: notes and attachments supported expiry, while notebooks had neither expiry nor view statistics.
- Internal sharing could grant individual notes, notebooks, and attachments, but only with read-only access and without expiry, access status, or centralized management.
- Received notes, notebooks, and attachments already existed in separate entry points, while attachments used a standalone dialog and duplicated the information architecture.
- Received notes and notebooks could not be downloaded or transferred, and existing note duplication only worked within the current workspace.
- The original “read-only” and “download allowed” wording conflicted semantically, so editing mode and export permission had to be separated.

Goals:

- Add expiry, status, permissions, and basic access information to public links and internal shares.
- Provide one share-management page with Share records and Received records tabs, separated by content type.
- Apply one permission model to preview, download, and transfer on the receiving side. View-only records expose no export path.
- Reuse the existing Markdown export semantics for notes and include attachments. Recursively export notebooks as a Markdown ZIP.
- Transfer creates an independent copy in the recipient workspace and does not depend on the source share remaining active.

## 2. Confirmed product decisions

### 2.1 Page structure

- The entry remains Personal Center → Share management.
- Two top-level tabs:
  - **Share records**: public links and internal shares created or managed by the current user.
  - **Received records**: content shared with the current user by others.
- Stopping a share invalidates access and immediately removes its row, so Share records do not keep a canceled lifecycle state or offer a second Delete record action.
- Each tab contains three independent vertical sections: Notes, Notebooks, and Attachments.
- Every section owns its search, filters, selection, and bulk actions. There is no page-level global search or filter.
- Share Management does not show a “Received attachments” shortcut at the top. The existing “Shared with me” attachment entry is the only shortcut and opens a floating dialog that reuses the Received records Attachments section without navigating to Share Management or creating a second data view.

### 2.2 Permissions

Internal sharing has only two permissions:

| Value | UI label | Preview/read | Copy | Download | Transfer | Edit |
| --- | --- | --- | --- | --- | --- | --- |
| `read` | View only | Yes | No | No | No | No |
| `download` | Can download and transfer | Yes | Yes | Yes | Yes | No |

Mixed permissions are not supported. All recipients in one internal share use the same permission. Historical internal shares migrate to View only.

Edit permission, copying during View only, and “read-only but downloadable” are out of scope. Preview never enables editing; permission only controls copy, download, and transfer.

### 2.3 Status and dates

- Status has only two values: Active and Expired.
- There is no Expiring soon state or remaining-day count.
- Dates always use `yyyy/MM/dd`, regardless of whether the date crosses a year.
- No expiry date displays as `Permanently active`.
- Expiry is decided by the server only. Clients never compare against the local clock.
- Received records remain visible after expiry with an Expired status. Preview, download, and transfer are disabled so users do not mistake expiry for data loss.

## 3. List data model

### 3.1 What a row represents

A row represents one **share configuration**, not merely a content object.

- A public link is one row.
- A set of internal recipients with one permission and expiry is one row.
- If a note has both a public link and an internal share, it appears as two rows. Their attributes, status, and actions do not overwrite one another.

This keeps columns stable without forcing link, password, and recipient attributes into one content row or turning the table into an unreadable wide table.

The share lists are page-level aggregate models, not a new unified share table:

- Public links remain in `memo_shares`, `notebook_shares`, and `asset_shares`.
- Internal shares remain in `internal_memo_shares`, `internal_notebook_shares`, and `internal_asset_shares`; one row represents one content object and one recipient.
- Outgoing and incoming internal rows come from the same authorization tables, but are queried by `workspace_id` and `target_user_id` respectively. There is no sender/receiver role column.
- Public links have no recipient grants, so they appear only in outgoing records.

List cells do not add another standalone metadata row. Use a consistent “icon + value” format in one row and separate regions with a thin gray vertical rule. Hover and keyboard focus use shadcn/ui Tooltip. Native HTML `title` is forbidden, and tooltips do not wrap.

The content title and metadata each occupy a fixed single line; the metadata row does not wrap and separates fields with “·”. When space is tight, the row truncates with an ellipsis at the end. The metadata row is focusable and exposes its full value through a tooltip on hover or keyboard focus. The “Select part” action for folder rows occupies its own line by default and is not part of metadata truncation.

### 3.2 Share records

All three sections share the same skeleton, with content-specific summaries.

| Column | Notes | Notebooks | Attachments |
| --- | --- | --- | --- |
| Selection | In selection mode | In selection mode | In selection mode |
| Content | Title, notebook, last updated | Name, note count, subnotebook count, last updated | File/folder name, type, size or item count, path |
| Share method | Internal/public | Internal/public | Internal/public |
| Share information | Public password and access; or recipients, permission, and access | Same as notes | Same as notes |
| Shared at | `yyyy/MM/dd` | `yyyy/MM/dd` | `yyyy/MM/dd` |
| Expiry | Date or Permanently active | Same as notes | Same as notes |
| Status | Active/Expired | Active/Expired | Active/Expired |
| Actions | Preview, Copy link (enabled for public links, disabled for internal shares), Manage, Stop sharing | Same as notes | Same as notes |

Share method:

- A public share appears as a clickable badge. The link belongs to the “Public link” badge.
- Hover/focus shows the full link; click opens it in a new tab.
- An internal share appears as an “Internal share” badge without a public link.

Share information:

- Public link:
  - The first line masks the password by default. An adjacent eye button toggles between masked and clear text. The password text itself is the copy target: clicking either the mask or the clear password copies the actual secret, so no separate copy button is needed. Copying the public link also includes the current password. Passwords appear only in outgoing records and are never returned to recipients.
  - The right side uses an icon plus “Enabled” or “Disabled”. Without a password, the left cell shows “No password” and offers neither copying nor the eye toggle.
  - No password displays as “No password”.
  - Share information uses a content-sized two-column grid, not two equal half-width columns. Both rows share the same column boundaries: the second column starts 16px after the widest left cell, and short text is not pushed to the far right. This keeps both rows structurally consistent without creating a large empty middle region.
- Internal share:
  - The first line uses a single-user icon before the recipient initials, up to four, followed by `+N`; the Internal share method badge keeps the multi-user icon so the same icon is not repeated within one row.
  - Tooltip shows the full recipient names.
  - The unified permission appears at the right edge of the same row.
  - The second access row reuses the same content-sized grid as the first row. Recipient initials and permission, then view count and last access, start from the same left and right column origins without stretching short values or forcing them to the far edge.
- Inapplicable attributes display `-`; do not fabricate empty values.
- Password, password status, recipients, permission, view count, and last access all use the same “icon + value” format. Icons use a muted color and a consistent size.
- Tooltip trigger elements must not use `overflow: hidden`; truncate long text on an inner child so hover and keyboard-focus tooltips are not clipped. Recipients, password status, permission, view count, and last access all keep their full-value tooltip.

Actions:

- Preview checks the recipient-facing read-only experience.
- Copy link is a direct row action for public links. Internal shares keep the same button position but render it disabled to keep all four action slots strictly aligned.
- Manage opens the unified management dialog.
- Stop sharing is a visible row-level destructive action and is not hidden in a More menu. Bulk stop sharing remains available. Outgoing records do not offer a separate Delete record action because stopping a share already revokes access and removes the row.
- Open link remains available from the Public link badge. Copy link is available both as a row shortcut and in the management dialog.
- Do not show both “Edit share settings” and a duplicate “Manage share”.
- Share records do not show Download or Transfer.
- Public link copying uses `Link: ${link} Password: ${password}`. Without a password, copy only `Link: ${link}` on one line.

### 3.3 Received records

Public links cannot be received records. Share method is always Internal, so this tab does not include a meaningless method filter.

| Column | Notes | Notebooks | Attachments |
| --- | --- | --- | --- |
| Selection | In selection mode | In selection mode | In selection mode |
| Content | Title, notebook, last updated | Name, note count, subnotebook count, last updated | File/folder name, type, size or item count |
| Shared by | Avatar/initials; tooltip shows full name | Same as notes | Same as notes |
| Source/path | Path in the sharer's workspace | Shared root path | Attachment path |
| Permission | View only / Can download and transfer | Same as notes | Same as notes |
| Shared at | `yyyy/MM/dd` | `yyyy/MM/dd` | `yyyy/MM/dd` |
| Expiry | Date or Permanently active | Same as notes | Same as notes |
| Status | Active/Expired | Active/Expired | Active/Expired |
| Actions | Preview, Download, Transfer, Share details, Delete record | Same as notes | Same as notes |

Share details is a visible row-level action and is not hidden in a More menu. Received details are strictly read-only and must not repeat the same field in both Content information and Share information. Delete record appears both as a row action and in the detail footer; it deletes the current user's direct grant without deleting the source content.

### 3.4 Removing records and authorization

- In outgoing records, Stop sharing deletes the public share or the current internal share group. Access is invalidated and the row disappears immediately, so outgoing records do not expose a separate Delete record action. Only the share creator may cancel or update a share; requests from another creator return `403`.
- Removing a recipient in an outgoing internal share deletes only that recipient's grant.
- Delete record deletes the current user's grant for that direct internal share. The source and other recipients are unaffected.
- The incoming delete endpoint must derive the user ID from the current session and may delete only a direct grant whose `target_user_id` matches the current user. Client-supplied identity, another user's grant, and source-content deletion are not accepted.
- Do not add a `dismissed_at`-style hidden flag to received records. Hiding a record while access remains creates a mismatch between the list and actual authorization, and complicates re-sharing, inherited access, and recovery.
- A notebook share creates one received record in the Notebooks section and does not expand its notes into per-note records in the Notes section. Those notes remain accessible through the notebook preview and Shared with me and do not expose separate delete actions. Deleting the source notebook received record removes its subnotebooks and revokes shared access to all notes under it.
- Public links have no recipient grants, so received records never expose a public-link delete action.

### 3.5 Search and filters

Search and filters are stored independently for each section.

| Section | Search scope | Filters |
| --- | --- | --- |
| Share records → Notes/Notebooks | Title/name, path, recipients, custom address/link | Method, status, shared date range |
| Share records → Attachments | File name (recursively across all descendants of shared folders), folder name, path, recipients, custom address/link | Method, status, shared date range |
| Received records → Notes/Notebooks | Title/name, sharer, path | Permission, status, shared date range |
| Received records → Attachments | File name (recursively across all descendants of shared folders), folder name, sharer, path | Permission, status, shared date range |

Attachment search must recursively cover the complete authorized subtree of a shared folder. Entering a file name must match descendant files at any depth. When a folder share has descendant-file hits, keep the original share record row and render matching files as child results beneath it; do not create synthetic file-level share records. With one hit, show the file name and relative path inside the parent row. With multiple hits, show a "N files matched in this folder" summary in the parent row and auto-expand a collapsible child result list. Each child result shows the file icon, file name, and path relative to the shared root; selecting it opens a read-only preview, and returning restores the folder containing that file. On the received side, child results expose inline Download and Transfer when the parent share is valid and permits download and transfer, and each action targets only that child file. Outgoing child results are preview-only. Share-level operations such as method, expiry, permission, management, Stop sharing, and bulk selection remain attached to the parent record. Deduplicate hits by resource ID when multiple recipients grant access to the same file.

Received attachment search reuses the recursive CTE already implemented by `listSharedWithMeAssets`. Outgoing attachment search must use the same semantics in the unified share-record API. Do not recursively load folder levels in the frontend and join them into a search result, and do not add a separate search index. Both paths must preserve server-side cursor pagination, authorization filtering, and filename wildcard escaping.

When the attachment section has a search query, the unified share-record API groups matching files by share record: return one row per share root with `searchHits` containing the file name, path relative to the shared root, containing folder ID, and required metadata. Do not model each matching file as a separate share record. The received side may reuse the existing recursive CTE and then group by `share_id`, so bulk revoke, permission, and expiry operations never split across search results.

All three content sections provide a shared-date range picker. The attachment section is no longer the only section with date filtering. The picker supports start/end dates and four quick ranges: the last 7, 30, 90, and 365 days. The four quick buttons form an equal-width row matching the start/end date row. Dates use `yyyy/MM/dd`, and both endpoints are inclusive.

Use cursor pagination, not offset pagination that can skip records when data changes.

Each section independently requests its first page from the server instead of loading all six sections at once. The server applies search, method or permission, status, and shared-date filtering, then sorts by the requested column. Responses return `records`, `totalCount`, and `nextCursor`. `totalCount` is computed only for the first page without a cursor; Load more requests do not recount the full result set. Cursors are bound to the active sort and return `400` when mismatched. The default page size is 20 and the maximum is 50.

### 3.6 Responsive layout

- Desktop uses a compact table with fixed-height information regions. Additional recipients or long paths do not increase row height.
- The page itself must never overflow horizontally.
- On narrow screens, each section may use an internal horizontally scrollable metadata rail with sticky content and action columns. Content metadata remains on one line rather than increasing row height through wrapping. The whole page must not scroll horizontally.
- Long titles, paths, and recipient lists truncate; the complete value is available through a focusable tooltip.
- Small screens do not depend on hover. Tap and keyboard focus expose the same information.

## 4. Create and manage shares

### 4.1 One entry and state-aware actions

When a share already exists, do not show a gray disabled Share button.

- No public link: “Create public link”. Existing public link: “Manage public link” or “Open link”.
- No internal recipients: “Share internally”. Existing recipients: “Manage internal share”.
- Opening the note share dialog only queries the current public-link state and never auto-creates a link. Creation happens only after the user explicitly clicks Create public link, matching the notebook and attachment flows.
- The internal-share area in create dialogs shows one recipient list and one permission selector. Permissions offer View only and Download and transfer and apply only to newly created shares; existing shares are skipped without overwriting their current settings.
- Each recipient row uses one state-aware action button: Share when the recipient does not cover every target, or Stop sharing when every target is already shared. Do not show a separate disabled Share button or remove icon.
- Stop sharing in the share-record list remains an explicit action and is not mixed with the create-dialog state button.

### 4.2 Management dialog

Use a centered floating dialog, not a side sheet.

#### Public link

Align with the existing public-sharing capabilities:

- The current link and the raw-text link, when present, each occupy their own row. Each link uses a bordered single-line field whose text fills the available width and truncates with an ellipsis when needed. On desktop, hovering or keyboard-focusing the field reveals the same Copy link and Open link icon buttons on the right with tooltips; on touch and narrow screens labeled buttons remain visible below the link. Copying the current link uses `Link: ${link} Password: ${password}`; without a password, copy only `Link: ${link}`. Copying the raw-text link copies only the raw URL.
- When present, the raw-text link follows the current link and uses the same label, full-width link text, and action-button structure, not a separate card or settings block.
- Expiry follows Access password and occupies its own row. By default the quick-expiry select fills the row. Selecting Custom date places the select and date picker side by side at a 1:1 width ratio.
- Edit a Custom address. Use Save address rather than the ambiguous Link alias label. Custom-address and access-password inputs share one width track: 400px on desktop, with a shared 240px right-aligned action area. On narrow screens the input and action buttons each take a full row.
- Reset to a random address only after confirmation that the old link will stop working.
- Randomly generate a password, accept a custom password, update it, or remove it. Existing passwords are masked by default. The eye button inside the field reveals clear text and toggles it back to masked. A generated password is revealed automatically; removing the password restores masking and disables the eye button.
- Password changes take effect immediately, and Copy link includes the current password.
- Place an `i` information button beside Expiry, Custom address, Access password, Raw-text link, and QR code headings. Show explanations only on hover or keyboard focus with the shadcn/ui Tooltip; do not retain explanatory paragraphs in the dialog. Native HTML `title` is forbidden.
- Notes expose a `/raw` raw-text link with copy and open actions, while older `.md` links remain readable. Text-like attachments reuse the existing raw-content link. Note or attachment types without a raw-text representation do not show this block. Opening a password-protected raw link shows a password input first; after successful verification, return to the original `/raw` (or legacy `.md`) URL and display the raw content directly without routing to the login page or asking for the password again.
- Password-free public links show the existing QR component with PNG/SVG downloads. The QR display is at least 168px so it can be scanned without downloading it. The QR section occupies its own full-width row and is no longer paired with raw text in an equal-height two-column layout. Password-protected links keep the existing behavior of hiding the QR code and use a compact notice plus an `i` tooltip to explain that the password must be removed before generating one.
- Quick expiry choices: Permanent, 1 day, 7 days, and 30 days.
- A date picker supports a custom date. Do not require manual text entry.
- View tracking is disabled by default and can be toggled in the management dialog. When enabled, show view count and last access time; when disabled, stop writing and preserve existing data while displaying an explicit untracked state.
- Show access statistics as a single `Label: value` line; do not place the label and value on separate lines.
- Never silently rotate link tokens or random addresses. Only change a distributed URL after an explicit rebuild/reset confirmation.
- Use this fixed order: current link, raw-text link when present, custom address, access password, expiry, access summary, then QR code. The raw-text link uses the same full-width link row as the current link, while the QR code uses an independent full-width compact settings block.

#### Internal share

- Show existing recipients and allow removing them individually.
- Search for and add recipients.
- Place permission and expiry side by side in two equal-width regions: Unified permission on the left and Expiry on the right. Stack them on mobile.
- Apply one permission to the entire share. Do not support mixed permissions. Expiry follows the public-link rules.
- Keep the Unified permission and Expiry controls at the same height. Do not show persistent helper copy below the permission control; explain each permission through a Tooltip on hover and keyboard focus.
- Provide View tracking and Show location settings: view tracking is disabled by default, stops writing when disabled, and preserves existing data; Show location is enabled by default, and disabling it makes recipient paths, breadcrumbs, and search results start at the shared root while search remains available.
- Show recipient count; when view tracking is enabled, also show total view count and last access time, and otherwise show the untracked state.
- Save all recipient, permission, and expiry changes in one transaction to avoid partial success.

Public-link and internal-share dialogs use the same section headings, control heights, spacing, footer layout, and destructive-action placement. Internal shares do not render empty fields that apply only to public links.

### 4.3 Expiry semantics

- A date uses the user's local calendar and means the share is valid through the end of that date.
- The API accepts an ISO instant with an offset; the server stores UTC.
- An expired share can be reactivated by setting a future expiry, subject to server-time and source-content checks.
- Deleting or moving source content can invalidate access independently of expiry.

## 5. Preview and permission constraints

### 5.1 Opening content

- Clicking a content title opens a read-only preview instead of downloading immediately.
- Images, PDFs, text, audio, video, folders, and notebooks use read-only previews.
- Unsupported formats show metadata and a clear explanation. Download appears only when the permission allows it.
- Preview does not load edit mode, collaboration menus, Save, or content-management actions.

### 5.2 View only

View only prohibits:

- Copying body text or selected text.
- Copying images, tables, or attachments.
- Downloading a file or a batch.
- Transferring notes, notebooks, attachments, or folders.
- In-product Print/Save As export paths.
- Context-menu and drag-to-save paths.

The frontend must:

- Disable selection, copy, cut, drag, and context-menu events.
- Intercept `Ctrl/Cmd+C` and `Ctrl/Cmd+X`.
- Use a non-editable read-only component for text preview.
- Hide PDF download and print controls.
- Disable native image dragging.

Security boundary: this is product-level access control, not DRM. Browsers must fetch bytes to render previews, and screenshots, developer tools, or OS-level capture cannot be prevented absolutely. The backend must deny unauthorized download and transfer APIs, but the product must not claim that content can never be captured.

### 5.3 Download and transfer permission

- Preview remains read-only and cannot edit the source.
- Copy, download, and transfer are allowed.
- Expiry immediately disables copy, download, and transfer.
- If a share expires during preview, the next content or attachment request must fail with an explicit expired error and the UI must switch to the expired state.

### 5.4 Preview by content type

The shared preview dialog only owns the title, permission state, content loading, and footer actions. Reuse existing read-only rendering paths instead of adding another Markdown, PDF, or table renderer.

| Type | Preview behavior |
| --- | --- |
| Regular note | Extract the reusable read-only article renderer from the public share page. Keep existing Markdown, code, math, image, and resource URL resolution; do not load editor toolbars or save state. |
| Structured table note | Reuse `TableEditorPane` in `readOnly` mode. Keep view switching and reading; hide mutation, field editing, and save actions. |
| Chart, mind map, whiteboard, poster, and other special notes | Reuse the editor's read-only rendering entry. If a type has no safe read-only mode yet, show metadata and a clear explanation instead of falling back to the editor. |
| Notebook | Reuse the directory and single-note reading structure from `PublicNotebookSite` / `PublicNotebookSharePage`, backed by share-scoped data. Opening a note shows its preview and supports returning to the directory. |
| Image | Reuse the attachment center's `AssetLightbox`, including zoom and fit-to-window. Disable native drag-to-save for View only. |
| PDF | Reuse the attachment center's `PdfViewer`, including paging, zoom, and fit-to-width. Hide download and print for View only. |
| Text/Markdown attachment | Reuse `AssetTextEditor` in preview mode and add a forced read-only parameter. Hide edit mode, save, export, and formatting controls. |
| Audio/video | Reuse the attachment center's media preview or the browser's native read-only player. Do not expose a download control. |
| Folder | Browse recursively with the shared folder as the root. Show direct child folders and files at the current level with breadcrumb navigation, current-folder search, and pagination. |
| Unsupported file | Show type, size, source, and an explanation. Show Download only when permission allows. |

Note and notebook previews must use share-scoped APIs for body content and resource URLs. The frontend must not read through owner-workspace endpoints and merely hide edit controls.

### 5.5 Folder preview

Folder previews in Share records and Received records use the same drill-down behavior rather than expanding the entire folder tree at once.

- Opening the preview uses the shared folder as the root and loads only the direct child folders and files of the current folder.
- Child folders appear before files. Selecting a folder enters the next level. Entering or going back resets the current-folder search, pagination, and scroll position.
- The breadcrumb starts at the shared root and only contains the shared subtree, so ancestor folders from the sharer's workspace are never exposed. Breadcrumb items navigate to their level; Back moves to the parent and is disabled at the shared root.
- Selecting a file opens its read-only preview in the same dialog and provides Return to folder. Returning restores the folder that contained the file rather than jumping to the shared root.
- Current-folder search matches only child folders and files at that level; it is not recursive. An empty search shows an explicit no-results state.
- Current-folder search in this section is deliberately different from attachment-section search in 3.5: the former matches only the current level, while the latter recursively matches descendant file names from the shared root. Do not reuse one frontend filter without preserving this scope distinction.
- Each level paginates independently with a stable cursor. Large folders must not load every descendant merely to render the preview.
- Share permission applies to the entire subtree. Insufficient permission, expiry, or revocation moves the current preview into the corresponding state and blocks subsequent folder and file requests.
- Users may drill through any level allowed by the system folder-depth guard. This is recursive navigation, not full tree expansion in the preview.
- Recursive tree expansion and indeterminate states are reserved for the Select some contents dialog, not the read-only preview.

## 6. Selection and bulk actions

### 6.1 Entering selection mode

- Every section toolbar has a Select button.
- Selection mode reveals the selection column, row checkboxes, Select all, selected count, and the bulk action bar.
- Leaving selection mode clears selections in that section only.
- Tablet and narrow-screen layouts use the same model. The bulk bar stays within the section and does not cover navigation.

### 6.2 Partial folder and notebook selection

Selecting a folder or notebook selects all descendants by default and exposes a Partial selection action.

- Deselecting a child makes the parent indeterminate.
- Selection is represented as “parent selected plus exclusions” so the client does not need to load every descendant ID.
- Bulk APIs resolve the final note/file set within the source share authorization.
- Only active records with download permission are selectable. Unavailable rows remain visible but disabled with an explanation.

### 6.3 Bulk actions

- Share records: bulk Stop sharing.
- Received records: bulk Download, bulk Transfer, and bulk Delete received records.
- Incoming selection allows rows that are valid and downloadable/transferable or rows whose received record can be deleted directly; bulk Download and Transfer apply only to the former, and bulk Delete applies only to the latter.
- Notebook shares do not expand their notes into independent received records; notes remain browsable in the notebook preview. Deleting the source notebook received record removes its subnotebooks and revokes shared access to all notes under it.
- If selected rows are ineligible for an action, the bulk bar shows a summary warning; the action processes only eligible rows and never silently widens its scope.

## 7. Attachment “Shared with me” dialog

The “Shared with me” toolbar entry on the attachment page is the only shortcut. Selecting it opens a floating dialog on the same page; it does not navigate to Share Management and does not use `view` / `type` deep-link parameters.

- The dialog reuses the received-attachments section from unified Received records (`ShareManagementCard` in `assetListOnly` mode) and shows only Attachments, not Notes or Notebooks.
- Search, shared-date filtering, status filtering, preview, download, transfer, deletion, multi-selection, and partial-folder selection share the same components and server authorization as unified Received records.
- Do not maintain separate data querying, filtering, pagination, preview, or date-filter components for “Shared with me”.
- Closing the dialog restores the attachment page without changing the current folder, selection, or route.

The attachment list in the dialog must keep parity with the Received records Attachments section:

- Search by filename, sharer, or path, recursively matching descendant files inside shared folders.
- Filter by shared date, status, and permission, with single and bulk actions.
- Provide read-only file preview plus single-file, folder, and bulk download and transfer.
- Support folder drill-down, Back, breadcrumbs, current-folder search, pagination, and partial content selection.
- Support single and bulk deletion of direct received records.

## 8. Download design

### 8.1 Download versus transfer

- Download produces static files for offline use.
- Transfer creates a new editable, manageable data copy in the recipient workspace.
- Both revalidate expiry and permission on the server; neither trusts status returned by a list request.

### 8.2 Note download

Current implementation:

- A single note without application-managed attachments downloads directly as `<title>.md`.
- A single note with application-managed attachments downloads as a ZIP containing `<title>.md` and `<title>.assets/<attachment filename>`, with resource URLs in the Markdown body rewritten to relative paths.
- Safe filenames, duplicate numbering within a directory, path sanitization, and resource URL rewriting reuse `packages/shared/src/backup-markdown.ts`; missing 404 resources are skipped, while other errors stop the download.
- External URLs remain external and third-party resources are not downloaded. Markdown content comes directly from the share preview body, with no separate converter.

### 8.3 Notebook download

Notebook download is currently a browser-side recursive export:

- Read the shared notebook and all descendant notes through `listSharedWithMeMemos` with stable cursor pagination, without repeating a full scan for each note.
- Use the sanitized shared root name as the archive root. Generate each note path from its notebook name and title, appending a number for duplicate directories or note names.
- Export each note as Markdown, write attachments into the matching `.assets/` directory, and rewrite them to relative paths.
- Do not currently deduplicate copies of the same attachment across notes by resource ID; attachment filenames are deduplicated only within their respective directories.
- Do not export shares, revision history, Trash, pin state, or access records by default.

### 8.4 Attachment download

Current implementation:

- `apps/web/src/components/settings/share-management-actions.ts` reuses the attachment-download archive filename helper and download trigger.
- A single file downloads directly; a folder, partial selection, or multi-selection produces a ZIP, with folder archives preserving the shared root name and descendant structure.
- Attachment name conflicts follow the existing unique-filename rules and do not overwrite existing paths.
- Expiry and download permission are revalidated through the share-scoped endpoint before download and on every resource read.

### 8.5 Bulk download

- Bulk download produces one ZIP; a single note without attachments and a single attachment file still download directly.
- Notes and notebooks use the Markdown plus `.assets/` archive structure; attachments keep the attachment library's folder archive structure.
- Currently, only attachment folders support “Select part”; during download the client builds the archive from the shared directory tree, and during transfer the server resolves and validates the same selection.
- Archives avoid conflicts within a directory through unique filenames and do not claim to merge identical resource bytes across notes or directories.

### 8.6 Large files and memory

Current implementation and future optimization:

- Share download uses `@zip.js/zip.js` with `ZipWriter(new BlobWriter(...))` to buffer and generate the ZIP in browser memory, then triggers the download; streaming archive generation has not yet been implemented.
- Any non-404 error during ZIP generation stops the entire download, does not report success, and does not present an incomplete archive as a complete result.
- Streaming writes and large-file limits are future optimizations. Until implemented, keep the synchronous buffered approach and do not claim in documentation or UI that archive output is streamed to disk.

## 9. Transfer design

### 9.1 General rules

- Transfer performs a deep copy and does not create a cross-workspace reference.
- The recipient receives new note/notebook, resource, and attachment-folder records.
- A completed transfer remains usable even if the source share is later revoked or expires.
- The target workspace comes only from the current session and cannot be specified by the client.
- Source access must be reauthorized through the share; owner-workspace-only endpoints must not be called directly.
- Name conflicts in files or notebooks generate unique names automatically; existing data must never be overwritten.

### 9.2 Note transfer

The current implementation reuses the `duplicateMemoRecord` deep-copy core in `apps/api/src/memo-duplicate-service.ts`:

- Copy the title, content JSON, Markdown, plain text, tags, structured-table content, and resources referenced by images, attachments, and structured tables.
- Do not copy the source note's shares, revision history, forms, pin state, or conflict state.
- Write resource bytes to new object keys in the target workspace, create new resource records and `memo_resource_references`, and rewrite resource IDs in the body, tables, and charts.
- Source access uses share authorization and expiry validation; the target workspace comes from the current session.
- The transfer dialog includes the target notebook (required), target attachment folder (optional, defaults to the workspace root, and can create child folders), name-conflict notice, and the current batch-limit explanation.

### 9.3 Notebook transfer

The current implementation recursively transfers the shared root and descendant notebooks:

1. Validate that the share is active and permits download, and aggregate note count, resource count, and total bytes before writing.
2. Read the shared notebook tree and descendant notes, preserving notebook names, icons, colors, and ordering.
3. Create the shared root and descendant notebooks under the target notebook; the UI requires selecting a target notebook for both note and notebook transfers.
4. Call the same deep-copy core for each note and copy resources into the selected target attachment folder; that folder is optional and defaults to the workspace root.
5. Number name conflicts automatically and never overwrite existing notebooks or files.

### 9.4 Attachment transfer

- A single file is copied as a new attachment record and object.
- A folder recursively preserves its shared root and descendant structure under the target attachment folder; for partial transfer, the server copies only selected nodes and required ancestor folders according to include/exclude IDs.
- Batch attachments are copied in record order, with suffixes added for name conflicts; every resource must still be active and permit download.
- The dialog provides a target attachment folder (defaults to the root and can create child folders) and explains name conflicts and limits.

### 9.5 Attachment ownership rules

- Attachments transferred by notes and notebooks go into the selected target attachment folder, or the workspace root when omitted; source workspace folder IDs are never reused.
- Attachment-folder transfer preserves the shared root name and descendant hierarchy under the target attachment folder.
- The transfer dialog allows creating a target directory and does not require an additional “Preserve hierarchy” checkbox.

### 9.6 Deduplication and failure handling

- Transfers do not perform global SHA-256 deduplication across records or over time; attachment name conflicts receive automatic numbering.
- If object writes or a database batch fail while copying a single note, already written objects are cleaned up so unreferenced objects or visible partial results are not left behind; different records in one batch are not merged into a cross-record transaction.
- Before copying starts, one request validates all limits together: at most 100 notes, 100 files, and 64 MiB; exceeding a limit returns `413 transfer_too_large` without starting the copy.
- Current synchronous transfers do not provide idempotency keys, job progress, or background recovery.

### 9.7 Future asynchronous transfer design (not implemented)

Transfers are currently synchronous Worker requests; there are no `share_transfer_jobs`, `share_transfer_items`, job-query endpoints, or idempotency keys. If recoverable jobs are needed later for work above the synchronous limits, add a job model that:

- Stores the initiator, target workspace, source selection, destination, status, progress, error, and timestamps.
- Persists source-to-destination mappings to support resumability and failure compensation.
- Lets the client poll or receive events for progress, and uses an idempotency key to prevent duplicate copies from repeated submissions.

## 10. Data model and migration

The attachment library builds on `0124_attachment_library.sql`. Share management has landed `0125_share_management.sql`, `0126_share_management_queries.sql`, and `0127_share_privacy_and_tracking.sql`; migrations that have already run are never modified. See [Workspace Attachment Library Implementation Plan](attachment-library-plan.md) for the complete schema and migration details.

### 10.1 Public shares

Current implementation:

- `memo_shares`, `notebook_shares`, and `asset_shares` all have `expires_at`, `view_count`, and `last_viewed_at`; `notebook_shares` and the query indexes are added by `0125_share_management.sql` and `0126_share_management_queries.sql`.
- All three public-share tables gain `track_views` from `0127_share_privacy_and_tracking.sql`, with a default of `0`, meaning view tracking is disabled by default.
- View statistics increment only when the share enables `trackViews` and content opens successfully; list and pagination queries do not increment them.
- Public notes, notebooks, and attachments report explicitly through `POST /api/public/shares/:token/views`, `POST /api/public/notebook-shares/:token/views`, and `POST /share/asset/:code/views`; received internal content reports through `POST /api/v1/shared-with-me/views`.
- List, preview-read, pagination, download, `HEAD`, and resource-read endpoints do not count automatically. After content loads or displays successfully, the client reports once per open or preview. The server revalidates the session or valid password, expiry, source-content state, and recipient eligibility before atomically incrementing; a failed write never blocks viewing.
- Direct public note raw-content responses (`/raw` and the legacy `.md` alias) still count a successful `GET` as one view; `HEAD` does not count.

### 10.2 Internal shares

The current three tables are:

- `internal_memo_shares`
- `internal_notebook_shares`
- `internal_asset_shares`

Current implementation:

- `internal_memo_shares`, `internal_notebook_shares`, and `internal_asset_shares` support `permission` values `read | download`, and include `expires_at` (`NULL` means permanent), `view_count`, and `last_viewed_at`.
- All three internal-share tables include `track_views` (default `0`) and `show_location` (default `1`); when location display is disabled, recipient paths start at the shared root.
- Historical data migrates to `permission = 'read'`, `expires_at = NULL`, and zero counters; creators missing from old records continue to follow the historical compatibility rule.

Because SQLite cannot modify a `CHECK` constraint in place, the three tables must be rebuilt in a safe order; migrations must preserve existing foreign keys, unique indexes, and record IDs.

### 10.3 Unified management read model

No materialized summary table is added. Share Management requests each direction and content-kind section independently; the server merges public and internal records and returns them with indexes and stable cursors:

- Share records → Notes: `memo_shares` plus `internal_memo_shares` grouped by note.
- Share records → Notebooks: `notebook_shares` plus `internal_notebook_shares` grouped by notebook.
- Share records → Attachments: `asset_shares` plus `internal_asset_shares` grouped by resource/folder.
- Received records: direct internal-share reads with expiry, permission, and access information; notebook grants are not expanded into received note records.

An internal-share list groups one record by content and sharing method, with recipients returned as a child collection. The six sections do not block one another, and per-page read volume does not grow with total record count.

### 10.4 Effective permission resolution

A note may be shared directly or accessed only through an ancestor notebook:

- The received Notes section lists only directly shared notes. Notes reachable only through an ancestor notebook are not expanded into independent note records and are browsed through their notebook received record.
- A record is active when at least one active access path exists.
- Download and transfer are allowed when at least one active path permits them.
- A direct share can provide more precise sharer and shared-at display data, while access permission remains the union of all active paths.
- When displaying expiry, prefer the direct share; without one, choose the ancestor share that provides the longest active access.
- All decisions run in SQL or server code; the client consumes only `canPreview`, `canDownload`, `canTransfer`, and `expired`.

### 10.5 Sending, receiving, and record removal

- Public shares and internal shares are not merged into one table. Public shares have no user recipient; one internal-share row represents one direct grant from one content object to one recipient.
- Outgoing internal queries aggregate `internal_*_shares` by source workspace; received records query the same tables by `target_user_id`. Both views share authorization facts but use different APIs and permission checks.
- When a sharer cancels an entire internal-share group, delete all recipient grants for that content; removing one recipient deletes only that recipient's row.
- When a recipient deletes a record, delete their own direct grant row. Do not delete source content or affect other recipients.
- Deletion operates directly on the existing `internal_*_shares` grant rows and requires no new record-deletion table; permission inheritance continues to resolve through ancestor notebook grants instead of being copied into recipient-owned tables.
- Do not add hide-only fields to received records. Re-receiving requires a new grant from the sharer.
- Notes inherited through an ancestor notebook grant are not copied into recipient-owned tables and are not expanded into independent received note records; users access them through the source notebook received record, and the delete confirmation explains that child notebooks are removed and shared access to all notes within them ends.
- Stopping a public link invalidates it immediately, without storing deletion records for recipients.

## 11. API contract summary

The following is the final route summary directly relevant to product interaction. Complete request fields, error codes, and route-migration mappings are maintained in [Workspace Attachment Library Implementation Plan](attachment-library-plan.md); this document does not duplicate the full API tables.

### 11.1 Unified lists

- `GET /api/v1/shares/counts`: returns totals for notes, notebooks, and attachments in both share records and received records for tab and section counts.
- `GET /api/v1/shares/:direction/:kind`: `direction` is `outgoing` or `incoming`; `kind` is `note`, `notebook`, or `asset`.

Parameters:

- `cursor`: opaque stable cursor bound to the active sort; mismatches return `400`
- `limit`: `1` to `50`, default `20`
- `q`: server-side search; the attachment section recursively matches descendant files under shared folders
- `method=public|internal` (share records only)
- `permission=read|download` (received records only)
- `status=valid|expired`
- `sharedFrom`, `sharedTo`: inclusive `YYYY-MM-DD` shared-date bounds
- `sortBy`: `title|method|owner|path|permission|createdAt|expiresAt|status|viewCount`
- `sortDir`: `asc|desc`; `createdAt`, `expiresAt`, and `viewCount` default to descending, and the rest default to ascending

Response:

- `records`: the current page, stably sorted by the requested column.
- `totalCount`: total matching records on the first request; subsequent requests with a cursor return `null` to avoid recounting on every page.
- `nextCursor`: cursor for the next page, or `null` when no more records exist.
- Each record includes server-computed `status`, `expired`, `canPreview`, `canDownload`, and `canTransfer`.
- Public links return link, password state, and access statistics.
- Internal shares return recipients, unified permission, and access statistics.

#### Explicit view reporting

Access statistics are reported through dedicated endpoints and are disabled by default. Only when the share enables `trackViews` does the client report once per open or preview after content loads or displays successfully:

- `POST /api/v1/shared-with-me/views` with `{ "kind": "note|notebook|asset", "shareId": "..." }`
- `POST /api/public/shares/:token/views`
- `POST /api/public/notebook-shares/:token/views`
- `POST /share/asset/:code/views`

The server revalidates identity or a valid password, expiry, source-content state, and recipient eligibility before atomically incrementing, then returns `viewCount` and `lastViewedAt`; when the share has not enabled tracking, it returns `tracked: false`. Direct public note raw-content responses (`/raw` and the legacy `.md` alias) count only when `track_views = 1` and the request is a successful `GET`; `HEAD`, lists, preview reads, pagination, downloads, and resource reads do not count.

### 11.2 Management

- Public notes, notebooks, and attachments continue to use their respective resource-specific public-share management APIs; the unified UI adapts them.
- Existing upstream internal-share and recipient routes remain unchanged: `GET /api/v1/internal-shares/recipients`, `/api/v1/memos/:id/internal-shares`, and `/api/v1/notebooks/:id/internal-shares`.
- Attachment internal-share owner routes are `/api/v1/assets/files/:id/internal-shares` and `/api/v1/assets/folders/:id/internal-shares`; `GET` queries, `POST` grants, and `DELETE .../:userId` revokes.
- Batch internal grant and revoke use `POST /api/v1/shares/internal/grant` and `POST /api/v1/shares/internal/revoke`; target types are `memo | notebook | resource | folder`, with 1-100 items per request.
- Unified internal-share updates use `PATCH /api/v1/shares/outgoing/:kind/:contentId?method=internal`, replacing the recipient set and updating unified permission, expiry, view tracking, and location display in a transaction.
- Single-share cancellation uses `DELETE /api/v1/shares/outgoing/:kind/:contentId?method=public|internal`; bulk cancellation uses `POST /api/v1/shares/outgoing/cancel`.
- Only the share creator may cancel a share or update an internal share; requests from another creator return `403`. All changes write audit logs.

### 11.3 Received-content reads

Received-content reads use these final routes:

- Note list and detail: `GET /api/v1/shared-with-me/memos`, `GET /api/v1/shared-with-me/memos/:id`.
- Shared notebook list: `GET /api/v1/shared-with-me/notebooks`.
- Received attachment list, folder entries, and folder search: `GET /api/v1/shared-with-me/assets`, `GET /api/v1/shared-with-me/assets/folders/:id/items`, and `GET /api/v1/shared-with-me/assets/folders/:id/search`.
- Unified read-only preview: `GET /api/v1/shares/:direction/:kind/:contentId`; `method` and `shareId` can bind the exact record.
- Resource metadata and content: `GET /api/v1/shares/:direction/:kind/:contentId/resources/:resourceId` and `GET /api/v1/shares/:direction/:kind/:contentId/resources/:resourceId/content`; the content endpoint supports `Range` and requires download permission when `download=1`.

The resource-content endpoint must verify all of the following:

- The current user is a recipient.
- The share has not expired.
- The resource belongs to the share scope.
- The permission required by the operation is present.

### 11.4 Transfer

- `POST /api/v1/shares/transfers` is synchronous and returns `{ transferred, notes, notebooks, assets }`.
- The request body is `{ records, targetNotebookId?, targetFolderId? }`; `records` contains 1-100 entries, each with `{ kind, contentId, shareId, assetSelection? }`.
- A single transfer contains at most 100 notes, 100 files, and 64 MiB; exceeding a limit returns `413 transfer_too_large` without starting the copy.
- Note transfer requires `targetNotebookId`; notebook transfer may omit it (the copy becomes a root notebook), while the UI requires selecting a target notebook for both; attachment `targetFolderId` is optional and defaults to the workspace root.
- There is currently no `201` small-job response, `202` large-job response, job ID, job-query endpoint, or idempotency key; asynchronous behavior is only a future option described in 9.7.

### 11.5 Delete received record

- `DELETE /api/v1/shares/incoming/:kind/:shareId`
- The server derives the recipient user ID from the current session and may delete only a direct grant whose `target_user_id` matches the current user.
- A successful call returns only `{ ok: true }` and does not return the affected scope. Deleting an ancestor notebook grant immediately removes shared access from child notebooks and notes inherited through them, and the client refreshes the related sections.
- Received records support bulk deletion of multiple direct grants in selection mode. The client reuses this endpoint for each record; the server independently validates `target_user_id` on every call, summarizes partial failures, and refreshes the list.
- When no matching direct grant exists, return `404`. Public links, another user's grants, hide-only records, and source-content deletion never use this endpoint.

## 12. Existing code reuse map

| Capability | Relevant code | Current implementation |
| --- | --- | --- |
| Single-note Markdown and note ZIP | `apps/web/src/components/settings/share-management-actions.ts` | Downloads `.md` directly without attachments; with attachments, uses `ZipWriter` to build a ZIP and rewrite relative links |
| Recursive notebook Markdown ZIP | `share-management-actions.ts`, `GET /api/v1/shared-with-me/memos` | Reads all shared notes by cursor and writes them into the archive by owning notebook |
| Markdown paths, filenames, and link rewriting | `packages/shared/src/backup-markdown.ts` | Reuses safe paths, unique filenames, and resource URL replacement directly |
| Attachment file/folder/bulk download | `share-management-actions.ts`, `apps/web/src/lib/asset-download.ts` | Reuses archive filename and download trigger utilities and reads content through share scope |
| ZIP archive output | `@zip.js/zip.js` | Currently buffers in browser memory with `BlobWriter`; streaming output remains a future optimization |
| Note and attachment deep copy | `apps/api/src/memo-duplicate-service.ts` | `duplicateMemoRecord` supports same-/cross-workspace copies, a target resource folder, and object compensation cleanup |
| Shared reads and access authorization | `internal-share-service.ts`, `share-management-service.ts` | Validates expiry, permission, view tracking, and location display |
| Shared resource blob authorization | `share-management-routes.ts`, `share-management-service.ts` | Validates share scope, recipient, expiry, and download permission, with `Range` support |
| Read-only note body | `PublicSharePage.tsx` | Reuses the public-share article reader structure for received previews |
| Read-only notebook directory and body | `PublicNotebookSite.tsx`, `PublicNotebookSharePage.tsx` | Reuses directory, breadcrumb, and note-reading structure with a share-scoped data source |
| Attachment image/PDF/text preview | `AssetLightbox`, `PdfViewer`, `AssetTextEditor` | Reuses existing previews under a forced read-only scope |
| Share-management UI | `ShareManagementCard.tsx` and sibling components | Rebuilt as unified two-tab UI; the attachment-page “Shared with me” dialog reuses the received attachments section |
| Public-share management controls | `ShareMemoDialog`, `ShareNotebookDialog`, `AssetShareDialog`, `ShareExpiryControls` | Reuses and unifies expiry, password, link, view-tracking, and QR controls |

## 13. Security, performance, and failure handling

- All share authorization must use the current session user and workspace and never accept a client-supplied sharer or recipient identity.
- Share-record cancellation and internal-share updates must verify on the server that the current session is the share creator; non-creator requests return `403`. Received-record deletion must verify that `target_user_id` equals the current session user and must not rely on client-supplied user IDs, record direction, or button state; a missing direct grant returns `404`.
- The `expired` value in a list response is never authorization; content, resource blobs, and transfer requests all re-query the database.
- Prevent ID guessing and cross-workspace access: source content must be within an active share scope and target objects must be writable.
- Transfers are currently synchronous and revalidate the share, permission, and limits before copying; completed deep copies remain after later cancellation or expiry, and there are no background jobs that require mid-run revalidation.
- Batch recipient additions, removals, and permission updates use transactions.
- Lists use stable cursors and indexes; do not repeat full scans of share records on every page.
- Note and notebook exports read shared notes page by page and read each resource into the archive individually; the ZIP itself is still buffered in browser memory with `BlobWriter`.
- If object writes or a database batch fail during a single-note deep copy, clean up written objects; records in one batch are not merged into a cross-record transaction.
- View tracking is disabled by default and writes only when a share enables `trackViews`; a failed write must not block preview but must be logged. When `showLocation=false`, return only paths starting at the shared root.
- Expired shares remain visible as records, but must not return bodies, attachment bytes, or downloadable URLs.

## 14. Implemented phases

The following is the delivered first-phase scope. Work above the synchronous transfer limits fails explicitly without creating partially visible data; no asynchronous background jobs are introduced.

### Phase 1: Data and authorization foundation

- Add hardening migrations for internal permission, expiry, and view tracking, plus notebook public-share expiry and view tracking.
- Extend shared-content read authorization and resource-blob authorization.
- Define server-side `status`, `canPreview`, `canDownload`, and `canTransfer`.
- Add API, migration, and cross-workspace authorization tests.

### Phase 2: Unified share-management page

- Rebuild Personal Center → Share management with Share records / Received records tabs.
- Add three content sections, independent search and filters, a shared-date range picker in every section, selection, and responsive layout.
- Add a unified management dialog covering expiry, recipients, passwords, raw-text links, and QR codes; place internal permission and expiry in one row.
- Make Stop sharing and Share details direct row actions.
- Open the attachment-page “Shared with me” dialog in place and reuse the received attachments section without navigating to Share Management.

### Phase 3: Read-only preview

- Extract a unified `SharedContentPreviewDialog`; attachments reuse existing preview components, notes reuse the public article renderer, and notebooks reuse the public directory reading structure.
- In View only, disable copy, download, transfer, printing entry points, and context-menu actions.
- Keep expired rows visible while disabling access.

### Phase 4: Download

- Attachment file, folder, and bulk downloads.
- Single-note Markdown/ZIP download.
- Recursive notebook Markdown ZIP download.
- Extract a share-scoped export data source; it currently buffers ZIPs with `@zip.js/zip.js`, while streaming output remains a future optimization.

### Phase 5: Transfer

- Extract the cross-workspace note-copy core.
- Single-note transfer.
- Attachment file, folder, and bulk transfer.
- Recursive notebook transfer.
- Enforce synchronous limits of 100 notes, 100 files, and 64 MiB, validating the whole batch before copying; no asynchronous jobs, idempotency, or recovery were introduced in the first phase.

## 15. Test plan

### 15.1 Unit tests

- Expiry boundaries: permanent, end of day, expired, and timezone normalization.
- Permission matrix: View only, Download and transfer, and expired.
- Permission union between direct shares and inherited notebook shares.
- Notebook shares do not expand their notes into received note records; directly shared notes still appear in the Notes section.
- Dates always format as `yyyy/MM/dd`.
- Filename, path, duplicate, and Windows reserved-name handling.
- Recursive attachment-search paths start at the shared root and never expose ancestor directories in the sharer's workspace; case handling, `%`, `_`, and the folder-depth guard behave correctly.
- Markdown resource URL rewriting and attachment paths.

### 15.2 API tests

- Recipients can see only records they can access.
- View only cannot call download or transfer APIs.
- After expiry, bodies, blobs, folder children, and transfers are all rejected.
- Revoking a share invalidates access immediately.
- Revoking a share removes the corresponding record from Share records; no separately deletable canceled record remains.
- Only the share creator may cancel a share, update an internal share, or bulk-cancel shares; requests from another creator return `403`.
- Adding/removing recipients and updating permission/expiry are transactional.
- Recipients can delete only their own direct grant and cannot delete source content or another user's grant.
- Deleting an ancestor notebook grant removes its child notebooks from received records and revokes access to every note under them.
- Cross-workspace IDOR, forged source workspace, and forged destination workspace are rejected.
- View tracking defaults to off and location display defaults to on; disabling location display removes ancestor directories above the shared root from recipient paths.
- A synchronous transfer exceeding 100 notes, 100 files, or 64 MiB fails for the whole batch before copying and creates no copy; asynchronous job idempotency is outside the first-phase scope.
- Received attachment search finds descendant files at any depth under a shared folder and returns file name, shared root, and relative path while honoring share permission and cursor pagination.
- Outgoing attachment search uses the same recursive semantics, returns only files the sharer may manage, and does not duplicate share records.
- Aggregating multiple recipients in outgoing share records preserves one share-root record, and concurrent recursive search hits for the same resource are deduplicated by resource ID.

### 15.3 Export and transfer tests

- A single note without attachments outputs `.md`.
- A single note with attachments outputs a ZIP with relative links preserved.
- Duplicate attachment names in multi-note archives are automatically deduplicated.
- Recursive notebook export preserves hierarchy, ordering, empty notebooks, and duplicate notebook names.
- Structured-table notes, images, attachments, and external URLs export correctly.
- Revoking the source share after transfer leaves a complete usable copy.
- A resource-object write failure leaves no visible partial result.
- Insufficient destination notebook/folder permission is rejected.

### 15.4 UI and accessibility

- No page-level horizontal overflow at 320, 390, 768, 1024, and 1440px.
- Multi-selection, indeterminate state, Select all, leaving selection mode, and cross-section isolation.
- Every content section independently filters by shared-date range.
- Tooltips are visible on hover and keyboard focus and do not wrap.
- Passwords in share records are masked by default; the eye button toggles clear text and masking with mouse and keyboard activation. Received records never return passwords.
- Copying a public link uses `Link: ... Password: ...`; when no password exists, no empty password segment is appended.
- Cancel sharing, share details, and received-record deletion are visible row actions rather than More-menu items; share records do not show a Delete record action.
- Notes, notebooks, attachments, and folders enter the correct read-only preview implementation.
- Folder preview drills into child folders and breadcrumbs never leave the shared root; opening a file returns to its containing folder, and search does not recursively match descendants.
- Attachment-section search finds descendant files at any depth: a single hit shows its file name and relative path within the parent record; multiple hits keep the parent record and auto-expand a collapsible child-result list. Child results support preview, and received-side Download and Transfer follow the parent share's permission, while share-level actions always remain on the parent record.
- Opening a file from a search hit or folder preview makes “Return to folder” restore that file's containing folder; clearing the search restores normal share-record metadata without changing the parent row height.
- Current-folder search still matches only the current level; entering a child folder or returning to a parent clears the search and displays only that level's results.
- Expired records remain visible, with disabled actions and an explanation.
- View-only preview cannot be copied through in-product copy entry points.
- User-facing pages and dialogs must not show development notes such as “pending,” “API incomplete,” or “under construction.”
- Light/dark contrast, focus styling, and reduced motion.

## 16. Delivered result and acceptance

### 16.1 Delivered scope

- Added `0125_share_management.sql` for internal-share permission, expiry, and view tracking, plus public notebook-share expiry and view tracking; historical internal shares migrate to View only. Added `0126_share_management_queries.sql` for pagination, sorting, and recipient-side query indexes. Added `0127_share_privacy_and_tracking.sql` to add opt-in `track_views` to public and internal shares and default-on `show_location` to internal shares.
- Personal Center → Share management is rebuilt with Share records / Received records tabs and Notes, Notebooks, and Attachments sections in each tab. The page uses an immersive wide content area: a compact table at 1440px and the sample card layout at 1024px and below.
- All six list sections independently use server-side cursor pagination, server-side search and filters, server-side column sorting, first-screen totals, Load more, and failure retry; clicking a sortable header toggles direction.
- Each section has independent search, method or permission filters, valid/expired filters, multi-selection, shared-date ranges, and bulk actions. Attachment search recursively matches descendant files in shared folders; the parent share record remains, and multiple matched files auto-expand as a collapsible child-result list. Child results support preview and, on the received side, permission-aware download/transfer, while share-level actions remain attached to the parent record.
- Public-link management covers the current link, raw-text link, custom address, random password generation/update/removal, expiry, access tracking (disabled by default and toggleable), and QR code. Disabling tracking stops writes while preserving existing data. Passwords are masked by default; the eye toggles clear text, and clicking the password or Copy link copies the current actual password. The copied link format is `Link: ${link} Password: ${password}`.
- Note raw-content links use the canonical `/share/note/{slug}/raw` path, while legacy `.md` links remain readable; after unlocking a password-protected note or attachment raw link, the browser returns to the original `/raw` URL and directly displays the raw content or starts the download without going through the login page.
- Public note sharing no longer auto-creates a link when opening the dialog. It now follows notebook and attachment sharing with an explicit Create public link action; existing links enter management directly, and lookup failures retain an independent retry.
- Internal-share management covers adding/removing recipients, unified permission, expiry, default-off View tracking, default-on Show location, and saving in a transaction. Permission and expiry sit side by side at equal height, and permission explanations use an `i` Tooltip.
- Stopping a share immediately revokes access and removes it from the list; no separate canceled record or delete button remains. Received records support single and bulk deletion that removes only the current user's direct grants without deleting source content or another user's grants.
- Notes, notebooks, attachments, and folders all support read-only previews. Notes reuse the Markdown reader; notebooks reuse directory and note-reading structure; attachments reuse existing image, PDF, text, audio, and video previews. Folders support drill-down, Back, current-folder search, and 40-item Load more pages.
- View only disables in-product copy, download, transfer, PDF download/new-window controls, and common copy shortcuts. Received records never return public-link passwords. Expired records remain visible while preview, download, and transfer are all disabled.
- Received downloads support single-note Markdown, note-with-attachments ZIP, recursive notebook Markdown ZIP, and attachment file/folder/bulk ZIP. Notebook export pages through every shared note rather than being limited by the 200-note preview limit; duplicate note filenames across pages are automatically numbered within their directories.
- Received transfers support notes, notebooks, attachment files, and folders, including partial folder contents. Transfers synchronously create independent copies in the recipient workspace; one request is limited to 100 notes, 100 files, and 64 MiB and validates the batch before copying.
- Every cancel, recipient update, download, transfer, and received-record delete endpoint derives the user and workspace from the current session and revalidates share status, permissions, and source/target scope on the server. Non-creator share cancellation or updates return `403`; a missing or non-owned direct received grant returns `404`.

### 16.2 First-phase boundaries

- View-only-with-download, mixed permissions, and preview editing are not supported.
- File types without an online preview show metadata only under View only, with no download or new-window entry.
- Current downloads use `BlobWriter` to buffer ZIPs in browser memory and do not yet stream output; transfers are synchronous requests that reject the whole batch before copying when over limits, with no background jobs, progress, or idempotency keys.
- Password-protected public links continue to hide the QR code and explain that the password must be removed first.
- When the same content has both a public link and an internal share, it appears as two rows so their attributes and status can be managed independently.
- Lists read 20 rows per page by default; viewing all matching records requires Load more rather than returning the complete result set at once.

### 16.3 Verification

- `bun run typecheck`, `bun run typecheck:mobile`, `bun run build:web`, and `git diff --check` all pass.
- The targeted share and client-contract regression passed 371 tests (2906 assertions), covering server pagination/filtering/sorting, explicit public and internal view reporting, public note/notebook/attachment sharing, internal-share authorization, recursive attachment search, download permissions, partial-folder transfer, received-record delete identity checks, and frontend entry behavior.
- Initial browser acceptance at 1440, 1024, 768, and 390px verified no page-level horizontal scrolling; the 1440px table matches the sample structure and small screens reflow as cards.
- Initial browser acceptance covered password masking/clear text/copy, public-link copy format, disabled internal Copy link, matching font sizes for current and raw-text links, equal-height internal permission and expiry controls, and View-only PDF previews exposing no download or new-window controls.
- Initial local temporary acceptance used the isolated `.wrangler/visual-share-state-20261215`. The pre-existing `.wrangler/state` has inconsistent migration state, was not used for that acceptance, and was neither cleaned nor overwritten.
