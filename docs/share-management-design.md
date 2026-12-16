# Share management, received downloads, and transfer design

[简体中文](share-management-design.zh-CN.md)

Updated: 2026-12-15. Status: first implementation complete and under acceptance.

This document consolidates the product requirements and implementation plan for public links, internal sharing, share management, received records, previews, downloads, and transfers. The production page and interactions are now implemented from the sample; migration, API, authorization, and browser verification results are recorded in section 16.

Implementation gaps, TODOs, and statements that an API is not yet available belong only in the design document and implementation plan; they must never be rendered in user-facing pages. The UI should communicate only the actual permission, expiry, status, unavailability reason, and consequences of destructive actions.

## 1. Background and goals

Sharing is currently distributed across notes, notebooks, attachments, and Settings:

- Public links exist for notes, notebooks, and attachments, but capabilities differ. Notes and attachments support expiry; notebooks do not yet have expiry or view statistics.
- Internal sharing can grant notes, notebooks, and attachments to individual users, but only with read-only access. It has no expiry, access status, or centralized management.
- Received notes, notebooks, and attachments already exist in separate entry points, and attachments use a standalone dialog. The information architecture is duplicated.
- Received notes and notebooks cannot be downloaded or transferred. Existing note duplication only works within the current workspace.
- The current “read-only” and “download allowed” wording conflicts semantically. Editing mode and export permission must be separated.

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
- Stop sharing is a visible row-level destructive action and is not hidden in a More menu. Bulk stop sharing remains available.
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

- In outgoing records, Stop sharing deletes the public share or the current internal share group. Access is invalidated and the row disappears immediately, so outgoing records do not expose a separate Delete record action. Only users with management access to the source workspace may execute it.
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
- Notes expose a `.md` raw-text link with copy and open actions. Text-like attachments reuse the existing raw-content link. Note or attachment types without a raw-text representation do not show this block.
- Password-free public links show the existing QR component with PNG/SVG downloads. The QR display is at least 168px so it can be scanned without downloading it. The QR section occupies its own full-width row and is no longer paired with raw text in an equal-height two-column layout. Password-protected links keep the existing behavior of hiding the QR code and use a compact notice plus an `i` tooltip to explain that the password must be removed before generating one.
- Quick expiry choices: Permanent, 1 day, 7 days, and 30 days.
- A date picker supports a custom date. Do not require manual text entry.
- Show view count and last access time.
- Show access statistics as a single `Label: value` line; do not place the label and value on separate lines.
- Never silently rotate link tokens or random addresses. Only change a distributed URL after an explicit rebuild/reset confirmation.
- Use this fixed order: current link, raw-text link when present, custom address, access password, expiry, access summary, then QR code. The raw-text link uses the same full-width link row as the current link, while the QR code uses an independent full-width compact settings block.

#### Internal share

- Show existing recipients and allow removing them individually.
- Search for and add recipients.
- Place permission and expiry side by side in two equal-width regions: Unified permission on the left and Expiry on the right. Stack them on mobile.
- Apply one permission to the entire share. Do not support mixed permissions. Expiry follows the public-link rules.
- Keep the Unified permission and Expiry controls at the same height. Do not show persistent helper copy below the permission control; explain each permission through a Tooltip on hover and keyboard focus.
- Show recipient count, total view count, and last access time.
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

Existing reusable capabilities:

- `apps/web/src/lib/note-markdown-export.ts` creates a single `.md` file but does not include attachments.
- `apps/web/src/lib/markdown-export.ts` exports notes under notebook paths and writes managed attachments into `<note>.assets/`, while rewriting body resource URLs to relative paths.
- `packages/shared/src/backup-markdown.ts` provides safe filenames, unique names, notebook paths, front matter, and resource URL replacement.

Recommended behavior:

- Note without managed attachments: download a single `<title>.md`.
- Note with managed attachments: download a ZIP containing at least:
  - `<notebook path>/<title>.md`
  - `<notebook path>/<title>.assets/<attachment filename>`
- External URLs remain external and are not downloaded.
- Reuse the existing Markdown semantics rather than implementing another body converter.

### 8.3 Notebook download

Notebook download is recursive:

- Resolve the shared root notebook and its descendants.
- Page descendants and resources by a stable cursor.
- Reuse `buildNotebookExportPaths` to preserve hierarchy.
- Export each note as Markdown and its attachments into the matching `.assets/` directory.
- When multiple notes reference one attachment, include it once per archive with a stable path.
- Do not export shares, revisions, Trash, pin state, or access records.

Recommended ZIP layout follows the existing Markdown export:

```text
Product Research/
  Competitive Analysis.md
  Competitive Analysis.assets/
    Interviews.pdf
    Screenshot.png
  User Interviews/
    Interview Guide.md
```

### 8.4 Attachment download

Reuse the attachment page's existing code:

- `apps/web/src/lib/asset-download.ts`
  - `downloadAssetFile`
  - `createAssetArchive`
  - `downloadAssetArchive`
- Single files download directly.
- Folders and multi-selection produce a ZIP.
- Name conflicts use the existing unique-name rules.
- Replace only the data source and authorization layer for shares; do not duplicate the archive writer.

### 8.5 Bulk download

- Bulk download within one section produces one ZIP.
- Notes and notebooks share the Markdown ZIP layout.
- Attachments reuse the attachment archive layout.
- Folder and notebook partial selection is resolved to final descendants by the server.
- Duplicate resources are de-duplicated by resource ID within one archive.

### 8.6 Large files and memory

The current Web Markdown exporter buffers a ZIP in memory with `fflate` and enforces a 128 MiB limit. Notebook downloads may exceed it.

Recommendation:

- Keep the existing Markdown generation and path rewriting.
- Extract a ZIP output adapter.
- Prefer the existing streaming `@zip.js/zip.js` capability for share downloads so the entire ZIP does not remain in memory.
- If the first phase keeps buffered output, disclose the limit before starting and fail explicitly when it is exceeded. Never omit attachments and still report a successful archive.

## 9. Transfer design

### 9.1 General rules

- Transfer performs a deep copy and does not create a cross-workspace reference.
- The recipient receives new note/notebook, resource, and attachment-folder records.
- The copy remains usable after the original share is revoked or expires.
- The target workspace comes from the current session and cannot be supplied by the client.
- Source access is reauthorized through the share. Owner-only endpoints must not be reused directly.
- Name conflicts use unique names. Never overwrite existing data.

### 9.2 Note transfer

Extract the reusable core from `apps/api/src/memo-duplicate-service.ts`:

- Copy title, content JSON, Markdown, plain text, tags, and structured-table content.
- Do not copy source shares, revisions, forms, pin state, or conflict state.
- Copy resource bytes and create new resource records and object keys.
- Create new `memo_resource_references` and rewrite resource IDs in content.
- Rebuild attachment IDs referenced by structured tables.

Differences from the current note duplication flow:

- Source and destination can be different workspaces.
- Source access comes from an internal-share grant rather than source workspace membership.
- Destination attachment folders must be selected or created; source workspace `folder_id` values cannot be reused.

The transfer dialog includes:

- Destination notebook.
- Destination attachment folder.
- Name-conflict behavior.
- Attachment count, total size, and limit information.

### 9.3 Notebook transfer

Full recursive notebook copying does not exist and must be added.

Steps:

1. Validate an active share with download permission.
2. Read the shared notebook tree, descendant notes, and resources using cursor pagination. Do not rescan the whole tree once per note.
3. Create the new root notebook and descendants under the selected destination parent.
4. Create notes parent-first.
5. Copy resources for each note and rewrite references.
6. Preserve notebook ordering, icon, colors, and text styling.
7. Publish only after all content is ready. On failure, remove hidden staging records and new objects.

The transfer dialog includes:

- Destination parent notebook, or Root.
- Destination attachment folder.
- Estimated note count, attachment count, and total size.

### 9.4 Attachment transfer

- Single file: copy one new attachment record and object.
- Folder: recursively create destination folders and copy files.
- Batch: copy in selection order and add suffixes for name conflicts.
- Copy only active, authorized resources.

The attachment transfer dialog includes:

- Destination attachment folder.
- Whether to preserve the original folder hierarchy.
- Name-conflict behavior.

### 9.5 Attachment ownership recommendation

Avoid scattering received attachments directly into the root:

- Note transfer should let the user choose or create a destination attachment folder.
- Notebook transfer preserves relative attachment-folder structure under the selected destination folder.
- Folder transfer preserves its root folder and descendants.

The final default folder structure is pending.

### 9.6 Deduplication and transactions

- De-duplicate by source resource ID within one transfer so multiple notes copy a shared resource only once.
- Do not add global SHA-256 deduplication in the first phase; it complicates object lifetime and reference counting.
- Database changes and object writes need compensating cleanup. A failed transfer must not expose a partial result.
- Small notes can use one transaction and the existing 20-file/64-MiB limit.
- Large notes, notebooks, or attachment folders should use an asynchronous transfer job with progress, status, idempotency keys, and failure details.

### 9.7 Large jobs

Use a resumable transfer-job model rather than copying a large notebook in one Worker request:

- `share_transfer_jobs`: initiator, destination workspace, target type, status, progress, error, timestamps.
- `share_transfer_items`: source item, target item, copied-resource mapping, processing state.
- The client polls the job or consumes an existing event mechanism for progress.
- An idempotency key prevents duplicate copies when the user double-clicks or retries the same selection and destination.

## 10. Data model and migration proposal

The latest migration before share management is `0124_attachment_library.sql`. Implementation adds higher-numbered migrations and must not edit old migrations.

### 10.1 Public shares

Already available:

- `memo_shares`: `expires_at`, `view_count`, `last_viewed_at`.
- `asset_shares`: `expires_at`, `view_count`, `last_viewed_at`.

Required:

- Add `expires_at`, `view_count`, and `last_viewed_at` to `notebook_shares`.
- Add indexes for `(workspace_id, updated_at DESC)` and expiry checks.
- Increment access statistics only when content is successfully opened, not on list requests.
- Public notes, notebooks, and attachments report explicitly through `POST /api/public/shares/:token/views`, `POST /api/public/notebook-shares/:token/views`, and `POST /share/asset/:code/views`; received internal content reports through `POST /api/v1/shared-with-me/views`.
- List, preview-read, pagination, download, `HEAD`, and resource-read endpoints do not increment counters automatically. After content successfully loads or appears, the client reports once per open or preview. The server revalidates the session or valid password, expiry, source-content state, and recipient eligibility before atomically incrementing; a failed count write never blocks viewing.
- Direct public `.md` responses continue to count successful `GET` requests as one view and never count `HEAD`.

### 10.2 Internal shares

Current tables:

- `internal_memo_shares`
- `internal_notebook_shares`
- `internal_asset_shares`

Required:

- Expand the `permission` constraint from `read` to `read | download`.
- Add `expires_at`, where `NULL` means permanent.
- Add `view_count` and `last_viewed_at`.
- Migrate historical rows to `permission = 'read'`, `expires_at = NULL`, and zero counters.

SQLite cannot modify a `CHECK` constraint in place. Rebuild all three tables in a safe order while preserving existing foreign keys, unique indexes, and record IDs.

### 10.3 Unified management read model

No materialized summary table is added. Share Management requests each direction and content-kind section independently; the server merges public and internal records and returns them with indexes and stable cursors:

- Share records → Notes: `memo_shares` plus `internal_memo_shares` grouped by note.
- Share records → Notebooks: `notebook_shares` plus `internal_notebook_shares` grouped by notebook.
- Share records → Attachments: `asset_shares` plus `internal_asset_shares` grouped by resource/folder.
- Received records: direct internal-share reads with expiry, permission, and access information; notebook grants are not expanded into received note records.

An internal-share row is grouped by content and method, with recipients returned as a child collection. The six sections do not block one another, and per-page read volume does not grow with total record count.

### 10.4 Effective permission resolution

A note can be shared directly or only be accessible through an ancestor notebook:

- The received Notes section lists only directly shared notes. Notes accessible only through an ancestor notebook are not expanded into independent note records and are browsed through their notebook received record.
- The record is active if any access path is active.
- Download/transfer is allowed if any active path permits it.
- A direct share can provide more precise sharer and shared-at display data, while permission is the union of all active paths.
- For expiry display, prefer the direct share; otherwise choose the ancestor grant that provides the longest active access.
- Resolve all decisions in SQL/service code. The client consumes `canPreview`, `canDownload`, `canTransfer`, and `expired` only.

### 10.5 Sending, receiving, and record removal

- Public shares and internal shares are not merged into one table. Public shares have no user recipient; an internal-share row represents one direct grant from one content object to one recipient.
- Outgoing internal records aggregate `internal_*_shares` by source workspace. Received records query the same tables by `target_user_id`. Both views share the authorization facts but use different APIs and permission checks.
- When the sharer stops an internal share group, delete all recipient grants for that content. Removing one recipient deletes only that recipient's row.
- When a recipient chooses Delete record, delete the current user's direct grant row. Do not delete the source content or affect any other recipient.
- This operates directly on the existing `internal_*_shares` grant row and does not require a new record-deletion table. Permission inheritance continues to resolve through the ancestor notebook grant instead of being copied into a recipient-owned table.
- Do not add hide-only fields to received records. Re-receiving requires a new grant from the sharer.
- A note made accessible through an ancestor notebook grant is not copied into a recipient-owned table or expanded into an independent received note record. Users access it through the source notebook received record, and the delete confirmation states that subnotebooks are removed and shared access to all notes under them ends.
- Stopping a public link invalidates it immediately. No recipient-side deletion record is needed.

## 11. API proposal

Names may change during implementation, but the responsibility boundaries should remain.

### 11.1 Unified lists

- `GET /api/v1/share-management/counts`: returns outgoing and incoming counts for notes, notebooks, and attachments for tab and section badges.
- `GET /api/v1/share-management/:direction/:kind`: `direction` is `outgoing` or `incoming`; `kind` is `note`, `notebook`, or `asset`.
- The legacy aggregate `GET /api/v1/share-management` remains for compatibility and is no longer used by Share Management.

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
- Public records include link, password state, and access statistics.
- Internal records include recipients, unified permission, and access statistics.

#### Explicit view reporting

List and content-read endpoints never increment view statistics automatically. After content loads or appears successfully, the client reports once per open or preview:

- `POST /api/v1/shared-with-me/views` with `{ "kind": "note|notebook|asset", "shareId": "..." }`
- `POST /api/public/shares/:token/views`
- `POST /api/public/notebook-shares/:token/views`
- `POST /share/asset/:code/views`

The server revalidates identity or a valid password, expiry, source-content state, and recipient eligibility before atomically incrementing, then returns `viewCount` and `lastViewedAt`. Direct public `.md` responses still count successful `GET` requests; `HEAD`, list, preview-read, pagination, download, and resource-read requests do not count.

### 11.2 Management

- Public notes, notebooks, and attachments continue to use their existing resource-specific public-share APIs; the unified UI adapts them.
- Add or unify an internal-share update endpoint that accepts the recipient set, permission, and expiry together.
- Recipient add/remove, permission, and expiry changes must commit in one transaction.
- Audit all changes.

### 11.3 Received-content reads

Extend existing endpoints or add share-scoped endpoints for:

- Single-note detail and resources.
- Notebook subtree and paged notes.
- Single-resource download.
- Folder child pagination.

Resource blob authorization must verify:

- The current user is a recipient.
- The share is active.
- The resource belongs to the share scope.
- The operation's required permission.

### 11.4 Transfer

- `POST /api/v1/shared-with-me/transfers`
- The request contains source type, source IDs/subtree, destination notebook or attachment folder, and idempotency key.
- Small jobs return `201` with the created objects.
- Large jobs return `202` with a job ID.
- A status endpoint returns state, progress, results, and recoverable errors.

### 11.5 Delete received record

- `DELETE /api/v1/share-management/incoming/:type/:shareId`
- The server derives the recipient user ID from the current session and deletes only a direct grant whose `target_user_id` matches the current user.
- Deleting an ancestor notebook grant returns the affected scope in the response. After confirmation the client refreshes the related Notes and Notebooks sections.
- Received records support bulk deletion of multiple direct grants in selection mode. The client reuses this endpoint per record, and the server still validates `target_user_id` independently for each request; partial failures are summarized and the list refreshes.
- Public links, another user's grant, hide-only records, and source-content deletion never use this endpoint.

## 12. Existing code reuse map

| Capability | Existing code | Treatment |
| --- | --- | --- |
| Single-note Markdown file | `apps/web/src/lib/note-markdown-export.ts` | Reuse when there are no attachments |
| Batch Markdown + attachment ZIP | `apps/web/src/lib/markdown-export.ts` | Add a share-scoped source and reuse |
| Markdown paths, filenames, and link rewriting | `packages/shared/src/backup-markdown.ts` | Reuse directly |
| Attachment file/folder/batch download | `apps/web/src/lib/asset-download.ts` | Add a share-scoped source and reuse |
| Streaming ZIP | `packages/shared/src/backup-archive.ts` | Reuse the general ZIP approach or extract an adapter; do not reuse the backup format |
| Note copy and attachment deep copy | `apps/api/src/memo-duplicate-service.ts` | Extract a shared same-/cross-workspace core |
| Shared-resource authorization | `apps/api/src/internal-share-service.ts` | Add expiry, permission, and access statistics |
| Resource blob authorization | `apps/api/src/resource-routes.ts` | Reuse shared-resource lookup and add permission/expiry checks |
| Note read-only body | `apps/web/src/components/PublicSharePage.tsx` | Extract the public-share article renderer for received previews |
| Notebook read-only directory and body | `apps/web/src/components/PublicNotebookSite.tsx`, `PublicNotebookSharePage.tsx` | Reuse the directory, breadcrumbs, and note-reading structure with a share-scoped data source |
| Image/PDF/text attachment preview | `AssetLightbox`, `PdfViewer`, `AssetTextEditor` | Extract an `AssetPreviewDialog` with a forced read-only scope |
| Current share-management UI | `apps/web/src/components/settings/ShareManagementCard.tsx` and sibling components | Rebuild into the unified tabs |
| Attachment-page “Shared with me” dialog | `apps/web/src/components/settings/ShareManagementCard.tsx` (`assetListOnly`) | Reuse the Received Attachments section directly; do not maintain separate query, filter, or preview components |
| Public-share controls | `ShareMemoDialog`, `ShareNotebookDialog`, `AssetShareDialog`, `ShareExpiryControls` | Extract shared expiry, password, and link controls |
| Raw text and QR code | `ShareMemoDialog` `.md` link, `AssetShareDialog` raw-content link, `ShareQrCode` | Move into the unified public-link management dialog |

## 13. Security, performance, and failure handling

- All share authorization uses the current session user and workspace. Never accept client-supplied sharer/recipient identity.
- Outgoing Stop sharing must revalidate source-workspace and content-management authority on the server. Incoming Delete record must verify that `target_user_id` equals the current session user. Never authorize either operation from a client-supplied user ID, row direction, or button state; return 404 for cross-user requests so record existence is not disclosed.
- A list response's `expired` value is not authorization. Content, blob, and transfer requests re-query the database.
- Prevent ID enumeration and cross-workspace access: source content must be in the active share scope, and the destination must be writable.
- Revalidate still-running large jobs after share revocation. Completed deep copies remain with the recipient.
- Recipient add/remove and permission updates use transactions.
- Lists use stable cursors and indexes. Do not rescan all share records on every page.
- Note and notebook export uses paged reads and enforces limits on attachment bytes, file count, and concurrency.
- Clean up written objects when transfer fails. Never publish partially copied visible data.
- Access-stat write failures must not block preview, but should be logged.
- Expired records remain visible, but content, attachment bytes, and downloadable URLs must not be returned.

## 14. Implemented phases

The following is the delivered first-phase scope. Transfers above the synchronous limits fail explicitly without creating partial visible data; no asynchronous background job is introduced in this phase.

### Phase 1: Data and authorization

- Add a hardening migration for internal permission, expiry, and access statistics, plus notebook public-share expiry and access statistics.
- Extend shared-content and resource-blob authorization.
- Define server-side `status`, `canPreview`, `canDownload`, and `canTransfer`.
- Add API, migration, and cross-workspace authorization tests.

### Phase 2: Unified share-management page

- Rebuild Personal Center → Share management with Share records / Received records tabs.
- Add three content sections, independent search, status/method/permission filters, a shared-date range picker in every section, selection, and responsive layout.
- Add the unified management dialog with expiry, recipient, password, custom-address, raw-text, and QR controls. Put internal permission and expiry side by side.
- Make Stop sharing and Share details visible row actions.
- Open the attachment-page “Shared with me” view in a floating dialog that reuses the Received Attachments section without navigating to Share Management.

### Phase 3: Read-only preview

- Add read-only previews for notes, notebooks, attachments, and folders.
- Disable copy, download, transfer, in-product print, and context-menu paths for View only.
- Keep expired records visible while blocking access.

### Phase 4: Download

- Attachment file, folder, and bulk download.
- Single-note Markdown/ZIP download.
- Recursive notebook Markdown ZIP download.
- Add the share-scoped export source and clear large-file limits.

### Phase 5: Transfer

- Extract the cross-workspace note-copy core.
- Add single-note transfer.
- Add attachment file, folder, and bulk transfer.
- Add recursive notebook transfer.
- Add asynchronous jobs, idempotency, and recovery for large jobs.

## 15. Test plan

### 15.1 Unit tests

- Expiry boundary: permanent, end of local day, expired, timezone normalization.
- Permission matrix: View only, Can download and transfer, expired.
- Direct shares and inherited notebook shares resolve as a permission union.
- Notebook shares do not expand their notes into received note records; directly shared notes still appear in the Notes section.
- Dates always format as `yyyy/MM/dd`.
- Filenames, paths, duplicates, and Windows reserved names.
- Recursive attachment-search paths start at the shared root and never expose ancestor folders from the sharer's workspace; case handling, `%`, `_`, and the folder-depth guard are correct.
- Markdown resource URL rewriting and attachment paths.

### 15.2 API tests

- Recipients can see only records they can access.
- View only cannot invoke download or transfer APIs.
- Expired shares reject note bodies, blobs, folder children, and transfers.
- Revoked shares fail immediately.
- Revoking a share removes its outgoing record; no separately deletable canceled record remains.
- Adding/removing recipients and changing permission/expiry are transactional.
- Recipients can delete only their own direct grant and cannot delete source content or another user's grant.
- Cross-workspace IDOR, forged source workspace, and forged destination workspace are rejected.
- Large jobs are idempotent and do not create duplicate copies.
- Received attachment search finds descendant files at any depth under a shared folder and returns the file name, shared root, and relative path while honoring permission and cursor pagination.
- Outgoing attachment search uses the same recursive semantics, returns only files the sharer may manage, and does not duplicate share records.
- Aggregating multiple recipients in outgoing share records keeps one share-root record and deduplicates concurrent recursive search hits for the same resource by resource ID.

### 15.3 Export and transfer tests

- Note without attachments produces `.md`.
- Note with attachments produces ZIP with relative links.
- Duplicate attachment names in a batch archive are made unique.
- Notebook export preserves hierarchy, ordering, empty notebooks, and duplicate notebook names.
- Structured tables, images, attachments, and external URLs export correctly.
- Revoking the source share after transfer leaves a complete usable copy.
- An object-write failure leaves no visible partial copy.
- Missing destination notebook/folder permission is rejected.

### 15.4 UI and accessibility

- No page-level horizontal overflow at 320, 390, 768, 1024, and 1440px.
- Selection, indeterminate state, Select all, leaving selection mode, and section isolation.
- Every content section can independently filter by shared-date range.
- Tooltips are visible on hover and keyboard focus and do not wrap.
- Passwords in outgoing records are masked by default. The eye button toggles clear text with mouse and keyboard activation. Received records never return the password.
- Copying a public link uses `Link: ... Password: ...` on one line and omits an empty password segment.
- Stop sharing, Share details, and incoming Delete record are visible row actions rather than More-menu items; outgoing records do not show Delete record.
- Notes, notebooks, attachments, and folders enter the correct read-only preview implementation.
- Folder previews drill into child folders without leaving the shared root; files return to their containing folder, and search never matches descendants recursively.
- Attachment-section search finds descendant files at any depth: a single hit shows its file name and relative path inside the parent row, while multiple hits keep the parent row and auto-expand a collapsible child result list with preview plus permission-aware Download and Transfer on the received side; share-level actions always remain on the parent row.
- Opening a file from search results or folder preview makes Return to folder restore that file's containing folder; clearing the query restores normal share metadata without changing the parent row height.
- Current-folder search still matches only the current level; entering a child folder or returning to a parent clears the search and shows only that level's items.
- Expired records remain visible; disabled actions explain why.
- View-only preview cannot be copied through in-product entry points.
- User-facing pages and dialogs never show development notes such as “not yet available,” “API pending,” or “under construction.”
- Light/dark contrast, focus styling, and reduced motion.

## 16. Delivered result and acceptance

### 16.1 Delivered scope

- Added `0125_share_management.sql` for internal-share permission, expiry, and access statistics, plus public-notebook expiry and access statistics. Historical internal shares migrate to View only. Added `0126_share_management_queries.sql` for pagination, sorting, and received-side query indexes. Added `0127_share_privacy_and_tracking.sql` for opt-in access tracking and source-location visibility.
- Personal Center → Share management is rebuilt with Share records / Received records tabs and Notes, Notebooks, Attachments sections. The page uses an immersive wide content area: compact tables at 1440px and the sample card layout at 1024px and below.
- All six list sections independently use server-side cursor pagination, search and filters, column sorting, first-page totals, Load more, and error retry; clicking a sortable header toggles direction.
- Each section owns search, method or permission filters, status filters, selection, shared-date range filters, and bulk actions. Attachment search recursively matches descendants of shared folders while always keeping the parent share record row; multiple matched files auto-expand as a collapsible child result list with preview and permission-aware Download and Transfer on the received side, while share-level actions remain on the parent row.
- Public-link management covers the current link, raw-text link, custom address, password generation/update/removal, expiry, access statistics, and QR code. Passwords are masked by default; the eye toggles clear text, and clicking the password or Copy link copies the current secret. Copied links use `Link: ${link} Password: ${password}`.
- Public note sharing no longer auto-creates a link when the dialog opens. It now uses an explicit Create public link action consistent with notebook and attachment sharing; existing links enter management directly, and lookup failures retain an independent retry.
- Internal-share management covers adding/removing recipients, unified permission, expiry, and transactional saving. Permission and expiry are equal-height peers, and permission explanations use the `i` Tooltip.
- Stopping an outgoing share immediately revokes access and removes the row; canceled records and a second delete action are not retained. Received records support single and bulk deletion, and both remove only the current user's direct grants without deleting source content or another user's grant.
- Notes, notebooks, attachments, and folders have read-only previews. Notes reuse the Markdown reader; notebooks reuse directory and note-reading structure; attachments reuse existing image, PDF, text, audio, and video previews. Folders support drilling, back navigation, current-folder search, and 40-item Load more pages.
- View only disables in-product copy, download, transfer, PDF download/new-window controls, and common copy shortcuts. Received records never expose public-link passwords. Expired records remain visible while preview, download, and transfer are disabled.
- Received downloads support single-note Markdown, note-with-attachments ZIP, recursive notebook Markdown ZIP, and attachment file/folder/bulk ZIP. Notebook export pages through every shared note rather than the 200-note preview limit, and duplicate filenames are made unique across the entire archive.
- Received transfers support notes, notebooks, attachment files, folders, and partial folder content. Transfers create independent copies in the recipient workspace; one task is limited to 100 notes, 100 attachment files, and the existing deep-copy byte limit.
- Every cancel, recipient update, download, transfer, and received-record delete derives the user and workspace from the current session and revalidates share status, permission, and source/destination scope on the server. Requests whose ownership cannot be proven return 404.

### 16.2 First-phase boundaries

- View-only-with-download, mixed permissions, and preview editing are not supported.
- Unsupported preview formats under View only show metadata only, without download or new-window controls.
- Large jobs do not enter an asynchronous queue; exceeding the synchronous limits fails the whole task without changing destination data.
- Password-protected public links keep the QR code hidden and explain that the password must be removed first.
- The same content appears as two rows when both a public link and an internal share exist, with independent attributes and status.
- Lists read 20 rows per page by default; viewing all matching records requires loading additional pages instead of returning the complete result set at once.

### 16.3 Verification

- `bun run typecheck`, `bun run typecheck:mobile`, `bun run build:web`, and `git diff --check` pass.
- All 371 tests in the share and client-contract targeted regression pass (2906 assertions), covering server pagination/filtering/sorting, explicit public and internal view reporting, public note/notebook/attachment sharing, internal authorization, recursive attachment search, download permissions, partial-folder transfer, received-record delete ownership, and frontend entry behavior.
- Initial browser acceptance checked 1440, 1024, 768, and 390px with no page-level horizontal overflow; 1440px matches the sample table structure and small screens use the sample card layout.
- Initial browser acceptance covered password masking/clear/copy, public-link copy format, disabled internal Copy link, equal font sizes for current and raw-text links, equal-height internal permission/expiry controls, and View-only PDF preview exposing neither download nor new-window controls.
- Initial local acceptance used the isolated `.wrangler/visual-share-state-20261215`. The pre-existing `.wrangler/state` has inconsistent migration state, was not used for that validation, and was neither cleaned nor overwritten.
