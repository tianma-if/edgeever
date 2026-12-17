# Workspace Attachment Library Implementation Plan

## Goals

Upgrade memo-bound resources into a workspace-level attachment library while preserving attachments inside notes.

Users must be able to:

- Create nested folders.
- Create plain-text files or upload files.
- Browse only the direct children of the current folder.
- Move one or more files or folders.
- Open and edit common plain-text and code files in the app.
- Upload a new attachment from a note or insert an existing attachment from the library.
- Share files or folders and read original content from a link.
- Use existing API Tokens with folder-level authorization.
- View all workspace resources of each category through the image, document, and other tabs.

## Fixed Decisions

- Existing upload size behavior remains unchanged.
- The online text editor accepts files up to 20 MiB. Product copy may use 20 MB.
- Content is not deduplicated. SHA-256 is used for integrity, ETag, and optimistic concurrency only.
- File and folder names are unique within one directory and share one namespace.
- Different directories may contain the same name.
- Upload and move collisions are automatically renamed, for example `Report (2).pdf`.
- Empty files cannot be uploaded, saved, or used as replacement content.
- A new text file is composed in a client-side dialog; the resource is created only after non-empty content is submitted.
- A folder share represents a dynamic recursive subtree.
- Public attachment links use `/share/asset/{code}`, and single-file raw content uses `/share/asset/{code}/raw`.
- New attachment routes use semantic single-word path segments instead of hyphenated words, such as `grants`, `received`, and `recipients`.
- Random codes use only `[a-z0-9]`; creation offers 8–32 characters with a default of 16. A custom code is 3–32 characters and directly replaces the random code.
- Public note links use `/share/note/{slug}` with `.md` alternates. Legacy single-segment `/share/{slug}` links stay readable, so `/share/asset` remains a valid note address and `asset` does not need to be reserved.
- Internal attachment sharing must support revocation; both public and internal sharing have a complete lifecycle.
- Attachment folder browsing and write operations require an online connection in the first release. Cached resource bytes can still be read offline when available.
- Folder deletion is limited to empty folders in the first release.

## Current Facts

- Web uploads switch to 5 MiB multipart chunks above 5 MiB.
- The legacy server upload limit is 100 MiB, multipart attachments are limited to 1 GiB, and images to 100 MiB.
- `resources.memo_id` is currently required and also drives resource authorization.
- Resource filenames have no uniqueness constraint, and resources have no workspace or folder fields.
- The attachment page loads at most 500 records and filters them in the browser.
- The current other tab cannot match regular attachments because every attachment is classified as a document.
- The note editor uses CodeMirror. The attachment text editor also uses CodeMirror, keeps language packages in lazy chunks, and renders Markdown previews only for documents up to 1 MiB.

## Domain Model

### Resources

`resources` remains the canonical file-content record.

New fields:

- `public_code`: per-file locator used inside folder shares; 8–32 `[a-z0-9]` characters and a random 32-character default.
- `workspace_id`: owning workspace.
- `folder_id`: current folder.
- `name_key`: normalized name key.
- `asset_category`: `image | document | other`.
- `revision`: metadata and content revision.

Changes:

- `memo_id` becomes nullable and represents the source memo only.
- Resource IDs and `/api/v1/resources/:id/blob` remain stable.

### Folders

Add `resource_folders`:

- `id`
- `workspace_id`
- `parent_id`
- `name`
- `name_key`
- `revision`
- `created_at`
- `updated_at`
- `deleted_at`

Each workspace has one hidden root folder.

### Memo References

Add `memo_resource_references`:

- `memo_id`
- `resource_id`
- `created_at`

The primary key is `(memo_id, resource_id)`. A note can render one resource multiple times but stores one reference.

### Shares

Add `asset_shares`:

- `id`
- `workspace_id`
- `resource_id` or `folder_id`
- `public_code`: public URL code, 3–32 `[a-z0-9]` characters
- `token`: used only for password encryption and cookie signing, never exposed in public URLs
- password and encryption fields
- `expires_at`
- `view_count`
- `last_viewed_at`
- `created_by`
- timestamps

One table supports file and folder shares with a check constraint requiring exactly one target.

### API Token Folder Access

Add to `api_tokens`:

- `resource_access_json`
- `resource_access_level`

Semantics match notebook access:

- `NULL`: all workspace folders.
- `[]`: no folder access.
- Folder ID array: listed folders and descendants.

Resource APIs require both scope and folder ACL. Moves require write access to source and destination folders.

## Naming

- Trim leading and trailing whitespace.
- Normalize with Unicode NFKC.
- Lowercase the normalized value for `name_key`.
- Files and folders share one namespace per directory.
- Upload and move collisions receive generated names.
- Manual rename collisions return `409` with a suggested name.
- Reject empty names, `.`, `..`, path separators, and control characters.
- Keep the existing 160-character limit.

## Categories

- `image`: image resources.
- `document`: PDF, Office, Markdown, TXT, CSV, code, scripts, logs, and ebooks.
- `other`: audio, video, archives, installers, fonts, disk images, databases, design files, models, certificates, and unknown types.

Category is resolved on write and persisted. Category tabs use an index rather than recursive folder traversal.

## Online Text Editing

### Supported Files

- `text/*`
- JSON, XML, YAML, TOML, and SQL
- Markdown
- CSS, JavaScript, TypeScript, and common script or code extensions

Unsupported resources do not show an edit action.

### Limits

- Maximum 20 MiB.
- UTF-8 only.
- Reject NUL bytes and obvious binary content.
- Reject an empty save.
- Use resource revision and content SHA-256 for optimistic concurrency.
- Refresh lists, summaries, and open references after save.

### Performance

- Load the editor on demand.
- Keep CodeMirror and language packages out of the attachment page's initial chunk; load language extensions by file type.
- Use CodeMirror for source editing, including line numbers, folding, active-line highlighting, and line wrapping.
- Do not recompute UTF-8 Blob sizes on every input event; use exact byte sizes on load/save and a debounced byte count in the new-file dialog.
- Render Markdown with the read-only Tiptap preview only up to 1 MiB; larger Markdown stays in source mode.
- Keep the 20 MiB body outside React Query caches.
- Keep editor state only for the open file.
- Save raw bytes instead of JSON-escaped text.
- Desktop Web editing at the 20 MiB limit has been exercised and performs acceptably.

## REST API

### Folders

- `GET /api/v1/assets?category=&folderId=&query=&cursor=&limit=`
- `GET /api/v1/assets/tree`
- `GET /api/v1/assets/folders/:id/breadcrumb`
- `GET /api/v1/assets/folders/:id/items?cursor=&limit=`
- `POST /api/v1/assets/folders`
- `PATCH /api/v1/assets/folders/:id`
- `DELETE /api/v1/assets/folders/:id`

### Resources

- `POST /api/v1/assets/folders/:id/files`
- `POST /api/v1/assets/folders/:id/uploads`
- `POST /api/v1/assets/folders/:id/text`
- `PATCH /api/v1/assets/files/:id`
- `DELETE /api/v1/assets/files/:id`
- `GET /api/v1/assets/files/:id/content`
- `PUT /api/v1/assets/files/:id/content`

Content updates use `If-Match`. Existing blob replacement and memo-bound upload routes remain compatible.

### Batch Move

`POST /api/v1/assets/move`

The request contains file IDs, folder IDs, and a destination folder. A batch completes in one transaction. Permission and folder-cycle failures reject the entire batch.

### Sharing

- `GET /api/v1/assets/shares`
- `POST /api/v1/assets/shares`
- `PATCH /api/v1/assets/shares/:id`
- `DELETE /api/v1/assets/shares/:id`
- `POST /share/asset/:code/unlock`
- `GET /share/asset/:code/data?cursor=&limit=`
- `GET /share/asset/:code/raw`
- `GET /share/asset/:code/raw/:fileCode`
- `GET /share/asset/:code/files/:fileCode`

The public page is `/share/asset/{code}`. Reuse password, expiry, cookie, rate limit, QR code, and revocation behavior from existing sharing code. Public links and raw links do not require sign-in unless they are password protected. A protected raw request first redirects to the share page with `next`, then returns to the original request after unlock. The cookie only remembers that this browser unlocked this share; it is not an account login requirement.

### Internal Sharing

- `GET /api/v1/share/recipients?q=`
- `GET /api/v1/assets/files/:id/grants`
- `POST /api/v1/assets/files/:id/grants`
- `DELETE /api/v1/assets/files/:id/grants/:userId`
- `GET /api/v1/assets/folders/:id/grants`
- `POST /api/v1/assets/folders/:id/grants`
- `DELETE /api/v1/assets/folders/:id/grants/:userId`
- `GET /api/v1/assets/received?q=&sharedFrom=&sharedTo=&cursor=&limit=`
- `GET /api/v1/assets/received/folders/:id/items?category=&query=&cursor=&limit=`

The internal-sharing UI supports both grant and revoke; no add-only intermediate state remains.

### Shared With Me Search

- `q` fuzzy-matches file or folder names and the sharing initiator username or display name.
- A file-name match includes matching files recursively inside every shared folder subtree. A sender-only match returns direct shared files and folders without expanding folder contents.
- `sharedFrom` is inclusive and `sharedTo` is exclusive. The web client converts the selected local dates to an ISO timestamp range before requesting.
- Direct files, direct folders, and recursively matched files are combined, sorted by share time, and deduplicated by target. A direct file share wins over a containing-folder match; otherwise the newest matching folder share wins.
- A recursively matched file uses the containing folder share initiator and shared time, and displays that folder path after the shared time.
- Folder traversal is capped at 64 levels. Each root-list page performs exactly one HTTP request and two SQL prepares: one recursive aggregate query for filtering, deduplication, ordering, and pagination, and one batched query for result paths. No per-folder request or per-item path query is allowed.
- Searching files inside the currently open shared folder uses the folder-items endpoint. It remains one HTTP request and four bounded SQL prepares for folder authorization, child folders, the current resource page, and the breadcrumb.

## API Flows

### Standalone Upload

1. The client rejects an empty file.
2. Existing size rules select single-request or multipart upload.
3. The server resolves destination and category.
4. The server allocates a non-conflicting name.
5. Upload completion creates the resource and directory index.
6. The stable resource URL is returned.

### Insert Existing Attachment in a Note

1. Open the asset picker.
2. The server pages resources by folder, category, and query.
3. Insert image, PDF, or generic attachment nodes for selected resources.
4. Parse resource IDs and update `memo_resource_references` when saving.
5. No bytes or resource records are copied.

### Upload New Attachment in a Note

1. Reuse the current upload flow.
2. Record the current memo as source; note-editor uploads default to the workspace root and can be moved from the attachment library.
3. Save a reference after inserting the node.

### Rename

1. Validate directory uniqueness and increment the resource revision.
2. Find referencing notes.
3. Render the latest resource name by resource ID.
4. Update saved labels with note revision CAS.
5. A CAS conflict never overwrites a concurrent note edit.

### Delete

1. Check `memo_resource_references`.
2. Block deletion and return reference count when used.
3. Soft-delete only unreferenced resources.
4. Allow folder deletion only when it has no files or child folders.

## UI

### Attachment Page

- Breadcrumb and current folder.
- Toolbar for new folder, new file, upload, move, share, and view mode.
- Unified file and folder rows.
- Edit action beside delete on hover for editable text files.
- Category tabs query the workspace, while folder view shows direct children only.
- Search and pagination are server-driven.

### Asset Picker

- Folder tree or breadcrumb navigation.
- Server search.
- Category filters.
- Multi-select.
- Name, type, size, and path metadata.

### Text Editor

- Dedicated full-page view.
- File name, path, size, and encoding status.
- Save, close, and conflict feedback.
- Unsaved-change confirmation.

### Sharing and Tokens

- Files and folders share one management flow.
- Public-link creation uses a slider to choose an 8–32 character random code with a default of 16; batch creation applies the current length to each new target.
- Custom codes are 3–32 lowercase letters or digits, with no `-` or `_`; saving replaces the current code, and clearing it generates a new random code at the current length.
- A folder share has one share code. Each file is identified by `resource.publicCode` in `/raw/{fileCode}` and `/files/{fileCode}`.
- The public page separates raw content and download URLs; image previews use raw and download buttons use files.
- The internal-sharing tab shows each recipient's coverage count and allows existing grants to be revoked directly.
- The received-assets root keeps the search box on the left and the shared-time range control on the right. File name, initiator, and time filters can be combined.
- Search input is debounced by 300 ms; stale requests are cancelled and the previous result remains visible while the next result loads.
- Recursive file matches keep the two-line row. The first line shows the file name; the second line shows owner, shared time, and folder path without adding a third line.
- The date range uses one 36 px trigger with the same height as the search box. Date inputs, clear, and done actions live in a portalled popover that remains inside the viewport.
- A shared folder view provides file-name search for its direct files and hides child folders while that file search is active.
- Reuse password, expiry, QR code, and revocation components.
- Add a folder tree and read/write selector to API Token editing.

## Migration

Apply the attachment-share URL changes directly in the unreleased `migrations/0124_attachment_library.sql`. Do not add a compatibility migration or preserve pre-release attachment share links that have never been used.

1. Create `resource_folders` and one root per workspace.
2. Create `memo_resource_references`, `asset_shares`, and `internal_asset_shares`, and assign `public_code` to resources and public shares.
3. Add folder authorization fields to `api_tokens`.
4. Add workspace, folder, name key, category, and revision to resources.
5. Move existing resources to the workspace root and create references from `memo_id`.
6. Rename duplicate root names deterministically.
7. Backfill name keys and categories.
8. Rebuild resource backup triggers around `workspace_id`.
9. Add folder, category, reference, and share indexes.

`resources.public_code` uses a random database default so `INSERT ... RETURNING` cannot observe `NULL` before a trigger fills it. `asset_shares.public_code` is generated by the service or supplied as a custom code; `token` remains only as password-encryption and cookie-signing material. The migration does not delete object bytes, change object keys, or change resource IDs.

## ZIP v4 Backup Compatibility

The attachment library must be fully represented in backup and restore rather than relying only on attachments embedded in notes.

- Archives continue to use `manifest.json` and move to format version `4` when attachment-library metadata is present.
- `resource-folders.json` stores the workspace attachment folders and parent relationships.
- `resource-library.json` stores standalone attachments, their containing folder, archive path, and all `memoIds` references.
- v1, v2, and v3 archives remain importable; missing library entries are treated as no folders and no standalone attachments.
- v4 requires unique folder IDs, exactly one root when folders exist, and complete acyclic parent chains.
- v4 requires standalone attachments to reference an archived folder, and every `memoIds` entry to reference an archived note.
- Resource counts include note attachments and standalone attachments. A resource referenced by multiple notes still stores one file body.
- Restore order is prompts, notebooks, attachment folders, notes, and file bodies. A standalone attachment with a missing target folder fails explicitly instead of falling back to the root.
- The archived root folder maps to the target workspace root. Standalone files stored directly under that archived root use a null folder ID during restore, while non-root missing folders still fail explicitly.
- Same-name files are restored with generated names while every related note keeps referencing the same restored resource.

Public folder-share reads use cursor pagination:

- `GET /share/asset/:code/data?cursor=&limit=`
- The first response contains the complete folder tree and the first resource page under the shared subtree. Continuation responses contain the next resource page without re-reading the folder tree.
- `nextCursor` is `null` after the final page. Resources moved into or out of the shared subtree are reflected by subsequent reads.
- Every resource includes `publicCode`, which builds its raw and download URLs.

## Delivery Order

### 1. Model and Migration

- Extend the unreleased `0124_attachment_library.sql` for the attachment library and share URLs; do not add a separate migration for unused pre-release share links.
- Add old-database migration tests.
- Completion: existing resources remain readable and old notes still load attachments.

### 2. Folder and Resource APIs

- Folder CRUD, breadcrumb, and direct-child listing.
- Category, pagination, search, rename, move, and delete.
- Reuse the existing upload service for standalone uploads.
- Completion: integration tests cover collisions, empty files, and recursive moves.

### 3. Attachment Page

- Folder navigation and management toolbar.
- Upload, create, move, rename, delete.
- Server-side category tabs.
- Completion: the web app supports the full folder workflow.

### 4. Note Asset Picker

- Picker and reference persistence.
- Image, PDF, generic attachment, and table attachment fields.
- Completion: one resource can be referenced by multiple notes without another upload.

### 5. Online Text Editing

- 20 MiB guard, text detection, CodeMirror editor with lazy language support, ETag save, and conflicts.
- Completion: common code files can load, edit, and save.

### 6. Sharing and Token ACL

- File and folder sharing.
- Original-content access.
- Token folder authorization.
- Completion: password, expiry, revoke, and descendant tests pass.

## Tests

- Migration preserves resource IDs, object keys, counts, and memo references.
- Same-directory collisions are renamed.
- Different directories allow the same name.
- File and folder name collisions are rejected.
- A folder cannot move into itself or a descendant.
- Failed batch moves leave no partial result.
- Empty upload, draft save, and replacement are rejected.
- A 20 MiB text file opens; an oversized file is rejected.
- Concurrent content updates return `409`.
- Multiple referencing notes display the latest name after rename.
- Referenced resources cannot be deleted, including while the referencing note is in the trash.
- Backup and Markdown export retain live resources whose source note was moved to the trash.
- Folder shares cannot escape their descendant tree.
- Public-share pagination counts one view per first-page visit.
- Public folder-share continuation pages do not re-read the descendant folder list.
- Internal attachment grants are removed when their target is deleted.
- Received-asset pages batch folder-path reads instead of issuing one recursive query per item.
- Received-asset root search finds matching files in nested shared folders with one HTTP request and two SQL prepares per page.
- Sender-only search does not expand an entire shared folder into file results.
- Combined name and shared-time filters include only nested files whose containing folder share is in the requested range.
- Overlapping folder shares and direct file shares deduplicate by target while deleted descendant folders and resources remain excluded.
- Concurrent cross-table name collisions return `409` with a usable suggested name.
- Token folder ACL applies to list, read, upload, rename, and move.
- Category queries do not traverse folders.
- Cursor pagination remains stable.

## Risk and Rollback

The highest risks are resource-table migration and authorization.

Rollback strategy:

- Keep all schema additions backward-compatible.
- Preserve resource IDs, object keys, and blob URLs.
- Do not preserve the unused pre-release attachment share URL contract; the final contract starts at `/share/asset/{code}`.
- Roll out the migration, routes, and UI together; application rollback relies on the backward-compatible schema and preserved legacy routes.
- Do not delete old resources during migration.
- Keep old routes able to read migrated resources after an app rollback.
- Test the migration against a real old database copy and restore a snapshot on failure.

Unverified:

- D1 query plans for realistic directory and category volumes.
- Rename cost when one resource has many note references.
