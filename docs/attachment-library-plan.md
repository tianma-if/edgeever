# Workspace Attachment Library Implementation Plan

> Status: The attachment library, public sharing, internal sharing, Shared with Me views, and unified share management are implemented. This document records the attachment domain model, implementation decisions, migration results, final API contract, and route mapping.
>
> Related document: product interaction, permission matrix, read-only preview, download, transfer, and acceptance results for share management are documented in [Share management, received downloads, and transfer design](share-management-design.md).

## Goals

Upgrade memo-bound attachments into a workspace-level attachment library while preserving attachment support inside notes.

Users need to be able to:

- Create nested folders and view direct child folders and files.
- Create plain-text files or upload files.
- Move one or more files or folders.
- Open and edit common plain-text and code files in the app.
- Upload new attachments in notes or insert existing attachments from the attachment library.
- Create public links for files or folders and configure passwords, expiry, custom addresses, and view tracking.
- Share files or folders with other users and update permissions, expiry, or revoke access.
- Preview, download, transfer, and remove shares in Shared with Me and unified share management.
- Use existing API Tokens to access folder-level resources.
- Browse all workspace resources of the matching category in the Image, Document, and Other tabs.

## Fixed Decisions

- Keep the existing upload size chain: Web switches to multipart uploads above 5 MiB, the normal single-request upload limit is 100 MiB, the multipart attachment limit is 1 GiB, and the image limit is 100 MiB.
- Online text editing is limited to 20 MiB. Product copy may display 20 MB, while code constants use 20 MiB.
- Ordinary binary file uploads still require at least 1 byte. Creating, editing, and saving plain-text files allows zero-byte content.
- Do not deduplicate by content. Identical content may exist in multiple resources; SHA-256 is used only for integrity, ETag, and concurrency control.
- File and folder names are unique within the same directory and share one namespace. Different directories may contain the same name.
- Upload or move name collisions are automatically numbered, for example `Report (2).pdf`. A manual rename conflict returns `409 asset_name_conflict` with an available `suggestedName`.
- A folder share represents a dynamic recursive subtree. Moving resources changes the accessible scope accordingly.
- Public attachment pages use `/share/asset/{code}`, direct raw content uses `/share/asset/{code}/raw`, and files inside a folder use `/raw/{fileCode}` and `/files/{fileCode}`.
- New routes use unified namespaces:
  - Resource-owner internal shares: `/api/v1/assets/files/:id/internal-shares` and `/api/v1/assets/folders/:id/internal-shares`.
  - Recipient side: `/api/v1/shared-with-me/assets/...`, following the upstream Shared with Me namespace.
  - Cross-type share management: `/api/v1/shares/...`.
  - Path segments use single English words instead of multi-word hyphenated segments such as `share-management`, `resource-bytes`, or `batch-cancel`.
- Do not keep aliases for routes used during pre-release development. `GET /api/v1/share-management`, `POST /api/v1/internal-shares/batch`, and all renamed legacy paths have been removed.
- Public share random addresses use only `[a-z0-9]`. API creation accepts 8-32 characters with a default of 16. Custom addresses also require 8-32 characters and cannot use the reserved segment `notebook`.
- `resources.public_code` identifies a file inside a folder share. The database generates a random 32-character `[a-z0-9]` value by default.
- View tracking for public and internal shares is explicit and disabled by default. Only when `trackViews=true` does the client call the dedicated `views` endpoint after content opens successfully.
- Internal shares default to `showLocation=true`. When disabled, recipients do not see path segments above the share root in the source workspace.
- Public notes still use `/share/note/{slug}`, raw content uses the canonical `/share/note/{slug}/raw` path, and legacy `.md` links plus legacy single-segment `/share/{slug}` and `/share/{slug}/raw` links remain readable. Therefore `/share/asset` is a valid note address and `asset` does not need to be reserved.
- Internal shares support authorization, updates, and revocation; both public and internal shares have complete lifecycles.
- The first release requires an online connection to browse attachment folders and perform writes. Cached file content remains readable offline.
- Deleting a folder recursively soft-deletes the entire subtree and its resources. If any active resource in the subtree is still referenced by a note, including a note in the trash, the entire deletion returns `409 resource_in_use` without partial changes.
- Folder deletion remains a synchronous request using a set-based recursive CTE and bounded-concurrency object cleanup; it does not introduce background jobs, progress queries, or idempotency keys.
- Share management does not add a materialized summary table. Lists aggregate the public-share and internal-share tables at query time by direction and content type.

## Current Implementation Facts

- `resources` now has workspace, folder, category, name key, revision, and `public_code` fields. `memo_id` is nullable and only records the source note. Resources are related to multiple notes through `memo_resource_references`; authorization no longer depends on the source note.
- Each workspace has one hidden root folder `rf_root_<workspaceId>`. Directory listing, search, and moves all use `resource_folders`.
- The attachment library API, public attachment sharing, internal attachment sharing, Shared with Me attachment views, and `/api/v1/shares/...` share management API are implemented.
- Attachment pages and folder search use server-side pagination. The folder-items endpoint returns direct children, while `/search` recursively searches descendants of the current folder and returns relative paths.
- Folder deletion is synchronous: a set-based recursive CTE performs reference validation, resource and folder soft deletion, and share cleanup in one database batch. After success, objects from resources deleted with the current `deleted_at` are cleaned up, with at most 8 concurrent external S3 delete requests.
- Attachment category tabs query `image`, `document`, and `other` resources directly in the workspace. Categories are resolved and persisted on write instead of relying on the frontend.
- Both the note editor and the attachment text editor use CodeMirror. Language packages load on demand, and Markdown preview is limited to content within 1 MiB.
- Attachment access by API Token is subject to both the `read:resources` / `write:resources` scope and a folder allowlist. `NULL` means the entire workspace, `[]` means no access, and a non-empty array means the listed folders and their descendants.
- Public attachment sharing is unavailable in Demo mode: public reads return `404`, and creation returns `403 demo_mode_restricted`.
- Public attachment pages and endpoints set `X-Robots-Tag: noindex, nofollow, noarchive`.
- Share management, Shared with Me, and internal-share management endpoints require an interactive user session and cannot be called with Agent API Tokens.
- View statistics are reported explicitly through endpoints such as `POST /share/asset/:code/views` and `POST /api/v1/shared-with-me/views`. Normal list, pagination, preview, and download reads do not increment counters automatically.
- `GET /api/v1/shared-with-me/summary` performs a single existence query that checks whether the recipient authorization, source object, owning workspace, and account state are visible. It currently does not filter by `expires_at`. Expiry checks are enforced by list, detail, content access, transfer, and explicit view-report endpoints.

## Domain Model

### Resources

`resources` remains the canonical file-content record.

New fields:

- `public_code`: per-file locator used inside a folder share; 8-32 `[a-z0-9]` characters, unique, with a random 32-character default.
- `workspace_id`: owning workspace.
- `folder_id`: current folder.
- `name_key`: lowercased name key after NFKC normalization.
- `asset_category`: `image | document | other`.
- `revision`: metadata and content revision.

Changes:

- `memo_id` becomes nullable and only records the source note.
- Resource IDs remain stable, and `/api/v1/resources/:id/blob` remains a stable URL.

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

Each workspace has one hidden root folder. The root folder cannot be moved, renamed, or deleted, and it does not appear in normal lists.

Folders and resources share one parent-folder namespace. Database partial unique indexes and triggers together prevent cross-table duplicate names between files and folders. Deleting a folder recursively soft-deletes the entire subtree and its resources and synchronously removes public and internal shares for folders and resources in that subtree.

Reference validation and the writes run in the same database batch: if any active resource in the subtree is still referenced by a note, including a note in the trash, the whole batch is a no-op and returns `409 resource_in_use`, covering a reference added after an earlier check. After a successful delete, resources deleted with the current `deleted_at` are selected and their stored objects are removed on a best-effort basis. A cleanup failure is logged and leaves orphan objects for later garbage collection; it never restores resources that are already unreachable.

### Note References

Add `memo_resource_references`:

- `memo_id`
- `resource_id`
- `created_at`

The primary key is `(memo_id, resource_id)`. A note can insert the same resource multiple times while storing only one reference row.

When an attachment is renamed, the server finds related notes through the reference table. Note rendering prefers the latest resource name from `resourceId`; the name stored in note content is only a compatibility and export cache.

### Public Attachment Shares

Add `asset_shares`:

- `id`
- `workspace_id`
- `resource_id` or `folder_id`
- `public_code`: code in the public URL. The database constraint allows legacy 3-32 characters, while new API writes strictly require 8-32 `[a-z0-9]` characters.
- `token`: used only for password encryption and cookie signing; never exposed in public URLs.
- `password_hash`, `password_encrypted`
- `unlock_failed_count`, `unlock_window_started_at`, `unlock_blocked_until`
- `expires_at`
- `view_count`, `last_viewed_at`
- `track_views`: whether explicit view reporting may increment statistics; defaults to `0`.
- `created_by` and timestamps.

File and folder shares share one table, and a check constraint ensures exactly one target is set. A resource or folder keeps at most one `asset_shares` row; creating another share returns the existing record.

### Internal Shares

Internal sharing continues to use three tables:

- `internal_memo_shares`
- `internal_notebook_shares`
- `internal_asset_shares`

All three tables share these share attributes:

- `permission`: `read | download`
- `expires_at`: `NULL` means permanently valid.
- `view_count`, `last_viewed_at`
- `track_views`: whether explicit view tracking is enabled; disabled by default.
- `show_location`: whether to show the source path to recipients; enabled by default.
- `created_by`, `created_at`, `updated_at`

`internal_asset_shares` uses a check constraint to require exactly one of `resource_id` and `folder_id`, and has unique indexes on `(resource_id, target_user_id)` and `(folder_id, target_user_id)`.

### Share Management Read Model

Share management does not create a new table and does not provide a `GET /api/v1/shares` aggregate endpoint. The server separately queries and aggregates relevant public shares, internal shares, and incoming authorizations by `direction` (`outgoing | incoming`) and `kind` (`note | notebook | asset`).

Each list row represents a share configuration or an incoming authorization, not the content itself. Public links and internal shares do not overwrite each other. An ancestor notebook authorization on the recipient side is not expanded into separate incoming note records.

### API Token Folder Authorization

Add to `api_tokens`:

- `resource_access_json`
- `resource_access_level`
- `resource_access_configured`

Semantics:

- `NULL`: all workspace folders.
- `[]`: no folder access.
- Folder ID array: the listed folders and their descendants.
- `read`: read-only.
- `write`: read and write.
- `resource_access_configured`: distinguishes legacy Tokens that have not been configured from Tokens explicitly configured with an empty allowlist.

Resource APIs must pass both scope and folder ACL checks. Moves require write access to both the source and destination folders. Directory browsing may traverse ancestor paths, but cannot read content from unauthorized subtrees.

## Naming

- Trim leading and trailing whitespace.
- Normalize with Unicode NFKC.
- Build `name_key` from the normalized name and lowercase it.
- Files and folders share one namespace within each directory.
- When an upload or move collides, the server automatically generates a name in the form `Name (2).ext`.
- When a manual rename collides, return `409 asset_name_conflict` and `suggestedName` instead of silently changing user input.
- Reject empty names, `.`, `..`, path separators, and control characters.
- The name length limit is 160 characters.

## Category Rules

- `image`: image resources.
- `document`: PDF, Office, Markdown, TXT, CSV, code, scripts, logs, and ebooks.
- `other`: audio, video, archives, installers, fonts, disk images, databases, design files, models, certificates, and unknown types.

Categories are resolved and persisted on write and rename. Workspace-wide category queries use a composite index and do not recursively traverse folders.

## Online Text Editing

### Supported Scope

The first release supports `text/*`, JSON, XML, YAML, TOML, SQL, Markdown, CSS, JavaScript, TypeScript, and common script or code extensions. It also recognizes common text filenames such as `Dockerfile`, `.env*`, and `.gitignore`. Images can never be edited as text, and binary dotfiles such as `.DS_Store` and `.localized` cannot be edited either.

### Limits and Concurrency

- The maximum size is 20 MiB; exceeding it returns `413 resource_too_large_to_edit` or `editable_text_too_large`.
- Only strict UTF-8 is supported. NUL bytes, invalid UTF-8, and obvious binary content return `415 resource_not_editable` / `editable_text_binary`.
- Empty text files and empty content saves are allowed. Ordinary attachment uploads still require non-empty content.
- Reads return an `etag`, and saves must send the current ETag through `If-Match`. A missing header returns `428 precondition_required`; a stale ETag returns `409 resource_conflict`.
- The `etag` is derived from the content SHA-256. If an older resource lacks SHA-256, the first open computes and persists it within the 20 MiB limit.
- After a successful save, refresh resource lists, summaries, and open references.

### Performance

- CodeMirror and code language packages do not enter the attachment page's initial bundle; language extensions load asynchronously by file type.
- The editor provides line numbers, folding, active-line highlighting, and line wrapping.
- Loading and saving use real byte sizes; large text content does not enter React Query caches.
- Markdown preview uses read-only Tiptap only for content within 1 MiB; larger files stay in source mode.
- Saving sends raw bytes with PUT to avoid JSON escaping growth.

## REST API

The following is the current API contract after migration. Except for public share routes, endpoints run in the authenticated context of the current workspace. Errors use one response format:

```json
{
  "error": {
    "code": "machine_readable_code",
    "message": "Human readable message",
    "details": {}
  }
}
```

### Authentication and Permission Boundaries

- **Attachment library endpoints**: `/api/v1/assets...` accept an interactive session or an API Token with the matching scope. Reads require `read:resources`, and writes require `write:resources`. API Tokens must also pass attachment folder ACL checks.
- **Public attachment sharing**: `/share/asset/:code/...` does not require sign-in, but enforces password, expiry, cookie, password-attempt rate limits, and Demo mode.
- **Public share management, internal shares, Shared with Me, and `/api/v1/shares...`**: interactive user sessions are required; Agent API Tokens receive `403`.
- **Public attachment share management**: `/api/v1/assets/shares...` requires an interactive user session. Demo mode prohibits creating public shares.

### Route Namespaces

| Namespace | Purpose |
| --- | --- |
| `/api/v1/assets...` | The owner's attachment library: folders, lists, search, upload, move, rename, delete, and text editing |
| `/api/v1/assets/files/:id/internal-shares` | The owner's internal sharing for one attachment |
| `/api/v1/assets/folders/:id/internal-shares` | The owner's internal sharing for an attachment folder |
| `/api/v1/internal-shares/recipients` | Internal-share recipient lookup, matching the upstream route |
| `/api/v1/shared-with-me...` | The recipient's Shared with Me view, covering notes, notebooks, and attachments |
| `/api/v1/shares...` | Unified cross-type share management and transfers |
| `/share/asset/:code...` | Public attachment page, data, raw content, download, unlock, and view reporting |

### Attachment Library: Folders and Lists

| Method | Path | Query Parameters / Body | Response and Key Behavior |
| --- | --- | --- | --- |
| `GET` | `/api/v1/assets` | `category=image\|document\|other`, `folderId`, `query`, `cursor`, `limit` | `limit` is clamped to 1-200 and defaults to 100. `query` matches filenames and source note titles. Returns `{ resources, summary?, nextCursor }`. `summary` for the workspace or authorized scope is returned only on the first page without `cursor`. |
| `GET` | `/api/v1/assets/tree` | None | Returns `{ folders }` as a nested folder tree. For a restricted API Token, it returns only browsable ancestors and the authorized subtree. |
| `GET` | `/api/v1/assets/folders/:id/items` | `category`, `query`, `cursor`, `limit` | Returns `{ folder, breadcrumb, folders, resources, nextCursor }`. `folders` contains direct child folders, and `resources` contains direct resources in the current folder. |
| `GET` | `/api/v1/assets/folders/:id/search` | `query`, `limit` | Recursively searches descendant files and folders under the current folder to a maximum depth of 64. `limit` is clamped to 1-100 and defaults to 50. Returns `{ hits }`; each hit contains `id`, `targetType`, `resourceId`, `title`, `folderId`, `relativePath`, `folderPath`, `mimeType`, `byteSize`, and `assetType`. Filenames and source note titles can both match. |
| `GET` | `/api/v1/assets/folders/:id/breadcrumb` | None | Returns `{ breadcrumb }` from the root folder to the current folder. |
| `POST` | `/api/v1/assets/folders` | `{ name, parentId }` | Creates a folder and returns `201 { folder }`. A cross-file/folder name collision in the same directory returns `409` with `suggestedName`. |
| `PATCH` | `/api/v1/assets/folders/:id` | `{ name }` | Renames a folder. The root folder returns `400 resource_root_immutable`, and conflicts return `409`. |
| `DELETE` | `/api/v1/assets/folders/:id` | None | Recursively soft-deletes the folder, all descendant folders, and their resources, and returns `{ ok: true }`. If any resource in the subtree is still referenced by a note, returns `409 resource_in_use` without partial deletion; reference validation and writes run in the same database batch. On success, removes public and internal shares in the subtree and makes a best-effort attempt to delete object content. |

### Attachment Library: Resources, Moves, and Online Editing

| Method | Path | Input | Response and Key Behavior |
| --- | --- | --- | --- |
| `POST` | `/api/v1/assets/folders/:id/files` | `multipart/form-data`, field `file`, optional `resourceId` | The single-request limit is 100 MiB. If Content-Length or the actual file exceeds the limit, returns `413 multipart_upload_required`. Empty files are rejected. Returns `201 { resource }` on success. Images use the image pipeline; other files use the attachment pipeline. |
| `POST` | `/api/v1/assets/folders/:id/uploads` | `{ filename, mimeType?, byteSize, resourceId? }` | Starts a resumable multipart upload. `byteSize` must be a positive safe integer. Returns `201 { upload }`; subsequent requests reuse the existing multipart upload endpoints. |
| `POST` | `/api/v1/assets/folders/:id/text` | `{ folderId, filename, content }` | Creates a text resource and returns `201 { resource }`. Empty `content` is allowed. The current handler uses the request body's `folderId` as the target folder, so the `:id` path value should match `folderId`. |
| `POST` | `/api/v1/assets/move` | `{ resourceIds, folderIds, targetFolderId }` | At most 200 IDs per type, deduplicated, with at least one target. Moves execute in a transaction. Target name conflicts are automatically numbered. A folder cannot move into itself or a descendant; otherwise returns `409 resource_folder_cycle`. Any permission or object error rolls back the entire batch. |
| `PATCH` | `/api/v1/assets/files/:id` | `{ filename }` | Renames the resource and recalculates its category and `name_key`. Conflicts return `409` with `suggestedName`. On success, resource labels in referencing notes are synchronized. |
| `DELETE` | `/api/v1/assets/files/:id` | None | If any note references the resource, returns `409 resource_in_use` with `memoReferenceCount`. When the caller can read notes, it may also return non-trash `memoReferences`. Otherwise soft-deletes the resource, removes related public and internal shares, and makes a best effort to delete object content. |
| `GET` | `/api/v1/assets/files/:id/content` | None | Editable text only, up to 20 MiB. Returns `{ resource, text, language, byteSize, maxBytes, etag }` and sets `ETag` and `Cache-Control: no-store`. |
| `PUT` | `/api/v1/assets/files/:id/content` | Raw UTF-8 bytes; request header `If-Match` is required | Saves text content. A missing `If-Match` returns `428`, exceeding 20 MiB returns `413`, and a content conflict returns `409`. Responds with `{ resource, etag }` and sets the new `ETag`. |

### Attachment Library: Public Share Management

| Method | Path | Query Parameters / Body | Response and Key Behavior |
| --- | --- | --- | --- |
| `GET` | `/api/v1/assets/shares` | `offset`, `limit` | Returns `{ shares, nextOffset }`. `limit` is clamped to 1-100 and defaults to 50. Results sort by `updated_at DESC, id DESC`. Lists only public shares in the current workspace whose target is still valid. |
| `GET` | `/api/v1/assets/shares/:id` | None | Returns `{ share }` with target name, path, and resource or folder summary. When a password exists, the decrypted password is returned to an authenticated interactive user in the current workspace. |
| `POST` | `/api/v1/assets/shares` | `{ resourceId? \| folderId?, codeLength?, trackViews? }` | Exactly one of `resourceId` and `folderId` is required. `codeLength` is 8-32 and defaults to 16; `trackViews` defaults to `false`. Creating another share for the same target returns the existing record instead of creating a second one. Returns `201 { share }`; Demo mode returns `403`. |
| `PATCH` | `/api/v1/assets/shares/:id` | `{ passwordProtected?, password?, code?, codeLength?, expiresAt?, trackViews? }` | At least one field is required. `code` can be set to 8-32 lowercase alphanumeric characters or `null` to regenerate according to `codeLength`; a conflict returns `409 asset_share_code_taken`. Changing the password resets password-attempt rate limiting. |
| `DELETE` | `/api/v1/assets/shares/:id` | None | Immediately deletes the public share so later access fails; returns `{ ok: true }`. |

### Public Attachment Sharing: Public Reads and View Reporting

| Method | Path | Input | Response and Key Behavior |
| --- | --- | --- | --- |
| `POST` | `/share/asset/:code/unlock` | `{ password }` | Verifies the share password and sets an access Cookie scoped only to that share path. Returns `400 share_password_not_required` if no password is required, `403` for a wrong password, `429 share_unlock_rate_limited` after too many attempts, and `410 share_expired` when expired. |
| `POST` | `/share/asset/:code/views` | None | Explicit view reporting. The server rechecks that the share exists, is not expired, and has a valid password Cookie. Increments atomically only when `trackViews=true`, returning `{ ok: true, tracked, viewCount?, lastViewedAt? }`. When tracking is off, returns `tracked: false`. |
| `GET` | `/share/asset/:code/data` | `cursor`, `limit` | `limit` is clamped to 1-200 and defaults to 200. Returns `{ share: { share, target, folder, folders, resources, nextCursor } }`. The first page includes the complete folder tree under the share root and the first resource page; later cursor pages return only the next resource page using the latest folder relationships. A single-file share resource URL is `/share/asset/{code}/raw`; a folder resource URL is `/share/asset/{code}/raw/{publicCode}`. |
| `GET` | `/share/asset/:code/raw` | None | Raw content for a single-file share. When password-protected and not unlocked, responds with `302` to the share page with `next`; after unlock, the page returns to the original raw path from `next` with a full-page navigation and displays the content directly. |
| `GET` | `/share/asset/:code/raw/:fileCode` | None | Reads raw content for a resource with the specified `resources.public_code` inside the public folder subtree. The resource must still be inside the shared subtree. |
| `GET` | `/share/asset/:code/files/:fileCode` | None | Downloads a specified file inside the public folder subtree with an attachment `Content-Disposition`. |

Common behavior for public reads:

- `/share/asset/*` returns `404` in Demo mode. All responses set `X-Robots-Tag: noindex, nofollow, noarchive`.
- Deleted resources or share targets, revoked shares, and resources moved outside a folder share subtree return `404`.
- Expired shares return `410 share_expired`.
- The data and view-reporting endpoints return `403` when the password has not been unlocked. `raw` and `files` redirect to `/share/asset/{code}?next=...` when the password has not been unlocked; after unlock, return to the original path so raw content displays or the download starts directly.
- `GET /share/asset/:code/data`, raw endpoints, and download endpoints do not increment view counts automatically.

### Internal Sharing: Owner Management and Batch Endpoints

Upstream endpoints for notes, notebooks, and Shared with Me remain in place. Owner-side endpoints added by this repository for attachments use `/internal-shares`, and batch grant and revoke endpoints were added under unified share management.

#### Existing Upstream Endpoints

| Method | Path | Input | Response and Key Behavior |
| --- | --- | --- | --- |
| `GET` | `/api/v1/internal-shares/recipients` | `q?` | Queries shareable recipients, up to 50, excluding the current user and disabled accounts. Supports fuzzy matching on username and display name. Returns `{ recipients }`. |
| `GET` | `/api/v1/memos/:id/internal-shares` | None | Lists internal shares for the note and returns `{ shares }`. |
| `POST` | `/api/v1/memos/:id/internal-shares` | `{ userId? \| username?, permission?, expiresAt?, trackViews?, showLocation? }` | Creates or updates the internal share for the same recipient and returns `201 { share }`. Defaults are `permission=read`, `trackViews=false`, and `showLocation=true`. |
| `DELETE` | `/api/v1/memos/:id/internal-shares/:userId` | None | Revokes the note's internal share and returns `{ ok: true }`. |
| `GET` | `/api/v1/notebooks/:id/internal-shares` | None | Lists internal shares for the notebook and returns `{ shares }`. |
| `POST` | `/api/v1/notebooks/:id/internal-shares` | Same as above | Creates or updates the notebook's internal share and returns `201 { share }`. |
| `DELETE` | `/api/v1/notebooks/:id/internal-shares/:userId` | None | Revokes the notebook's internal share and returns `{ ok: true }`. |

The recipient cannot be the current user or belong to the current workspace. An unknown or disabled recipient returns `404`.

#### Attachment Owner Endpoints

| Method | Path | Input | Response and Key Behavior |
| --- | --- | --- | --- |
| `GET` | `/api/v1/assets/files/:id/internal-shares` | None | Lists internal shares for the file and returns `{ shares }`. |
| `POST` | `/api/v1/assets/files/:id/internal-shares` | `{ userId? \| username?, permission?, expiresAt?, trackViews?, showLocation? }` | Creates or updates an internal share for the file and returns `201 { share }`. `permission` defaults to `read`, `showLocation` defaults to `true`, and `trackViews` defaults to `false`. |
| `DELETE` | `/api/v1/assets/files/:id/internal-shares/:userId` | None | Revokes the file's internal share and returns `{ ok: true }`. |
| `GET` | `/api/v1/assets/folders/:id/internal-shares` | None | Lists internal shares for the folder and returns `{ shares }`. |
| `POST` | `/api/v1/assets/folders/:id/internal-shares` | Same as above | Creates or updates an internal share for the folder and returns `201 { share }`. |
| `DELETE` | `/api/v1/assets/folders/:id/internal-shares/:userId` | None | Revokes the folder's internal share and returns `{ ok: true }`. |

#### Batch Grant and Revoke

The old `POST /api/v1/internal-shares/batch` route has been split by operation and completely removed. Request bodies no longer contain an `action` field.

| Method | Path | Request Body | Response and Key Behavior |
| --- | --- | --- | --- |
| `POST` | `/api/v1/shares/internal/grant` | `{ targets, userId? \| username?, permission?, expiresAt?, trackViews?, showLocation? }` | Batch-creates or updates internal shares for the same recipient. `targets` contains 1-100 entries of `{ kind: memo\|notebook\|resource\|folder, targetId }`; duplicate targets are automatically deduplicated. Returns `{ changed, skipped, results }`. |
| `POST` | `/api/v1/shares/internal/revoke` | `{ targets, userId }` | Batch-revokes the same recipient's internal shares for the specified content. `targets` contains 1-100 entries and the response structure matches grant. |

Each batch result item is `{ kind, targetId, status, targetKey }`, where `status` is `granted | revoked | skipped | missing`. `changed` counts actual creates, updates, or revocations. `skipped` includes no-op changes, missing targets, and absent authorizations. Only shares created by the current operator can be updated or revoked; otherwise the endpoint returns `403`.

### Shared with Me: Recipient Endpoints

| Method | Path | Query Parameters | Response and Key Behavior |
| --- | --- | --- | --- |
| `GET` | `/api/v1/shared-with-me/summary` | None | Returns `{ hasShared }`, indicating whether the recipient has a visible internal-share source: the authorization exists, the source workspace differs from the current workspace, the content is not deleted, and related accounts are enabled. The query currently does not filter by `expires_at`; expiry checks run in list, detail, content access, transfer, and view-reporting endpoints. |
| `POST` | `/api/v1/shared-with-me/views` | JSON: `{ shareId, kind: note\|notebook\|asset }` | Recipient-side explicit view reporting. The server verifies recipient authorization, source state, and expiry, and increments only when `trackViews=true`. Expired shares return `410`; non-recipients receive `404`. |
| `GET` | `/api/v1/shared-with-me/notebooks` | None | Returns `{ notebooks }`, including share roots, ancestor relationships, and the deduplicated shared notebook tree. |
| `GET` | `/api/v1/shared-with-me/memos` | `notebookId`, `q`, `cursor`, `limit` | Returns `{ memos, nextCursor }`. `limit` is clamped to 1-100 and defaults to 60. `q` matches title and body search criteria. Results may come from direct note shares or ancestor notebook shares. |
| `GET` | `/api/v1/shared-with-me/memos/:id` | None | Returns `{ memo }` detail, permission, and share metadata. Returns `404` when the memo is outside the active shared scope. |
| `GET` | `/api/v1/shared-with-me/assets` | `q`, `sharedFrom`, `sharedTo`, `cursor`, `limit` | Returns `{ assets, nextCursor }`. `limit` is clamped to 1-100 and defaults to 60. `sharedFrom` is inclusive, and `sharedTo` is an exclusive ISO timestamp boundary. |
| `GET` | `/api/v1/shared-with-me/assets/folders/:id/items` | `category`, `query`, `cursor`, `limit`, `includeRecursiveCounts=1` | Returns `ResourceFolderItemsResponse`: `{ folder, breadcrumb, folders, resources, nextCursor }`. Access is limited to shared folder subtrees; `query` filters only direct filenames in the current folder. `includeRecursiveCounts=1` returns recursive file and folder counts. |
| `GET` | `/api/v1/shared-with-me/assets/folders/:id/search` | `query`, `limit` | Searches only the current shared folder subtree and returns `{ hits }`. `limit` is clamped to 1-100 and defaults to 50. Hit paths are relative to the searched root and do not reveal ancestors above the share root. |

Query semantics for the Shared with Me attachment root list:

- `q` fuzzy-matches filenames, folder names, and the sharing initiator's username and display name.
- The server recursively expands shared folders to find matching files only when `q` is present. When only the initiator matches, it returns shared root folders and directly shared files without expanding all descendants.
- Directly shared files, directly shared folders, and recursively matched files are merged, sorted by share time descending and result ID descending for pagination, and deduplicated by target. Direct file shares take precedence over folder shares containing them; among multiple matching folders, the newest matching share wins.
- Nested files inherit the containing folder share's share time, initiator, and permission. Share-time range filters apply to that folder share.
- Folder traversal is capped at depth 64. Each page uses a recursive aggregate query to perform filtering, deduplication, sorting, and pagination, then batch-loads result paths instead of querying per item.
- When `showLocation=false`, returned paths and breadcrumbs start at the share root. When `true`, they may show the full ancestor path in the source workspace.

### Unified Share Management API

Share management covers `outgoing` (share records) and `incoming` (received records), with content types `note | notebook | asset`. The old aggregate endpoint `GET /api/v1/share-management` has been completely removed, and no `GET /api/v1/shares` aggregate endpoint exists. Page interaction and acceptance rules are documented in [Share management design](share-management-design.md); this section defines the API contract only.

| Method | Path | Input | Response and Key Behavior |
| --- | --- | --- | --- |
| `GET` | `/api/v1/shares/counts` | None | Returns `{ outgoing: { notes, notebooks, assets }, incoming: { notes, notebooks, assets } }`. |
| `GET` | `/api/v1/shares/:direction/:kind` | Query parameters below | Returns `{ records, totalCount, nextCursor }`. `totalCount` is computed on the first page without a cursor and is `null` on later pages. |
| `GET` | `/api/v1/shares/:direction/:kind/:contentId` | `method?`, `shareId?` | Returns `{ preview }`. The same content may be both public and internally shared; clients can bind the opened record precisely with `method` / `shareId`. Expired incoming records return `410`, while sharers can still preview their own content. |
| `GET` | `/api/v1/shares/:direction/:kind/:contentId/resources/:resourceId` | `method?`, `shareId?` | Verifies that the resource belongs to the share scope and returns `{ resource }` metadata. |
| `GET` | `/api/v1/shares/:direction/:kind/:contentId/resources/:resourceId/content` | `method?`, `shareId?`, `download?` | Returns resource bytes and supports `Range`. With `download=1`, an incoming record must have `download` permission or the endpoint returns `403`, and it sets attachment `Content-Disposition`. A missing source object returns `409 shared_resource_missing`. |
| `POST` | `/api/v1/shares/transfers` | `{ records, targetNotebookId?, targetFolderId? }` | Copies incoming records into the current user's workspace and returns `{ transferred, notes, notebooks, assets }`. See transfer limits below. |
| `POST` | `/api/v1/shares/outgoing/cancel` | `{ items: [{ method, kind, contentId }] }` | Batch-cancels shares created by the user. `items` contains 1-100 entries. Returns `{ ok: true, cancelled, missing }`. If another user created any share in the batch, returns `403`. |
| `DELETE` | `/api/v1/shares/outgoing/:kind/:contentId` | Query parameter `method=public\|internal` is required | Cancels one public share or the whole internal share group and returns `{ ok: true }`. Returns `404` when absent. |
| `PATCH` | `/api/v1/shares/outgoing/:kind/:contentId` | Query parameter `method=internal` is required; JSON: `{ recipientIds, permission, expiresAt, trackViews, showLocation }` | Replaces or updates the recipient set and common settings in a transaction. `recipientIds` contains 1-100 entries. Expiry must be in the future. Only shares created by the current user can be changed. Returns `{ share }`. |
| `DELETE` | `/api/v1/shares/incoming/:kind/:shareId` | None | Deletes one direct incoming authorization for the current user. The server takes the user ID from the session and deletes only the matching `target_user_id` row without deleting source content. Returns `{ ok: true }`. |

List query parameters:

- `cursor`: opaque stable cursor bound to the current ordering; a mismatch with `sortBy` / `sortDir` returns `400 invalid_cursor`.
- `limit`: integer from 1 to 50, default 20; an invalid value returns `400 invalid_limit`.
- `q`: server-side search. Attachment folder shares recursively match descendant filenames and place hits in that record's `searchHits` instead of creating fake standalone share records.
- `method=public|internal`: share-method filter; incoming records are always `internal`.
- `permission=read|download`: incoming and internal-share permission filter.
- `status=valid|expired`: evaluated using the server's current time.
- `sharedFrom`, `sharedTo`: `YYYY-MM-DD` share-date range. The server converts using UTC day boundaries, and the end date includes the entire day.
- `sortBy=title|method|owner|path|permission|createdAt|expiresAt|status|viewCount`.
- `sortDir=asc|desc`; `createdAt`, `expiresAt`, and `viewCount` default to descending; all other fields default to ascending.

Key list record fields:

- Identity and content: `id`, `kind`, `method`, `contentId`, `shareId`, `shareIds`, `title`, `notebookId`, `notebookName`, `path`, `metadata`, `searchText`.
- Sharing and permissions: `owner`, `recipients`, `permission`, `expiresAt`, `status`, `createdAt`, `updatedAt`.
- Capability flags: `canPreview`, `canCopy`, `canDownload`, `canTransfer`, `canManage`, `canDeleteRecord`, `inherited`.
- Public link: `link`, `rawLink`, `customCode`, `passwordProtected`, `password?`, `viewCount`, `lastViewedAt`, `trackViews`, `showLocation`.
- Attachment: `resourceId`, `folderId`, `assetType`, `mimeType`, `byteSize`, plus `searchHits` for folder searches.

Transfer limits and behavior:

- `records` contains 1-100 entries, each with `{ kind, contentId, shareId, assetSelection? }`.
- `assetSelection` applies only to folder shares and contains `includeNodeIds` and `excludeNodeIds`, each with up to 1000 IDs and no overlap. IDs outside the share subtree return `400 invalid_selection`.
- A single transfer may contain at most 100 notes, 100 files, and 64 MiB of file bytes; exceeding the limit returns `413 transfer_too_large`.
- Note transfers require `targetNotebookId`; attachments transfer to the workspace root by default or to `targetFolderId` when specified. A missing target returns `404`.
- Before transferring, the server verifies that source shares are valid, the user has transfer permission, source objects exist, and the batch fits the limits. It then deep-copies new records into the user's workspace. Name conflicts are automatically numbered.
- Expired incoming shares return `410`; missing transfer permission returns `403`; a missing source object returns `409 shared_resource_missing`.

### View Tracking and Location Visibility

- `trackViews` defaults to off when creating public shares, creating internal shares, and batch granting shares.
- After content loads or a read-only preview opens successfully, the client explicitly calls the corresponding `views` endpoint once per open. List, pagination, content-read, download, and raw-read endpoints do not increment counters themselves.
- Public shares return `tracked` with optional `viewCount` and `lastViewedAt`; internal shares use the same response structure.
- View reporting after share expiry returns `410`; public attachment reporting before password unlock returns `403`; internal reporting by a non-recipient returns `404`.
- `showLocation` only controls source-path display and does not change actual permissions. When disabled, recipient paths, breadcrumbs, and search results all start at the shared root.

### Route Mapping After Migration

All legacy paths below have been removed and no compatibility aliases are retained. Database schema migration and route renaming are independent; the API does not continue accepting old addresses for compatibility.

| Capability | Legacy Path | Current Path |
| --- | --- | --- |
| File internal share list/create | `/api/v1/assets/files/:id/grants` | `/api/v1/assets/files/:id/internal-shares` |
| File internal share revoke | `/api/v1/assets/files/:id/grants/:userId` | `/api/v1/assets/files/:id/internal-shares/:userId` |
| Folder internal share list/create | `/api/v1/assets/folders/:id/grants` | `/api/v1/assets/folders/:id/internal-shares` |
| Folder internal share revoke | `/api/v1/assets/folders/:id/grants/:userId` | `/api/v1/assets/folders/:id/internal-shares/:userId` |
| Received attachment list | `/api/v1/assets/received` | `/api/v1/shared-with-me/assets` |
| Received attachment folder items | `/api/v1/assets/received/folders/:id/items` | `/api/v1/shared-with-me/assets/folders/:id/items` |
| Owner folder search | `/api/v1/assets/folders/:id/search-hits` | `/api/v1/assets/folders/:id/search` |
| Recipient folder search | `/api/v1/assets/received/folders/:id/search-hits`, `/api/v1/assets/received/folders/:id/search` | `/api/v1/shared-with-me/assets/folders/:id/search` |
| Recipient lookup | `/api/v1/share/recipients` (changed in this repository) | `/api/v1/internal-shares/recipients` (original upstream path) |
| Batch internal grant | `/api/v1/internal-shares/batch` (`action=grant`) | `/api/v1/shares/internal/grant` |
| Batch internal revoke | `/api/v1/internal-shares/batch` (`action=revoke`) | `/api/v1/shares/internal/revoke` |
| Share and received counts | `/api/v1/share-management/counts` | `/api/v1/shares/counts` |
| List by direction and kind | `/api/v1/share-management/:direction/:kind` | `/api/v1/shares/:direction/:kind` |
| Content preview | `/api/v1/share-management/preview/:direction/:kind/:contentId` | `/api/v1/shares/:direction/:kind/:contentId` |
| Shared resource info | `/api/v1/share-management/resources/:direction/:kind/:contentId/:resourceId` | `/api/v1/shares/:direction/:kind/:contentId/resources/:resourceId` |
| Shared resource content | `/api/v1/share-management/resource-bytes/:direction/:kind/:contentId/:resourceId` | `/api/v1/shares/:direction/:kind/:contentId/resources/:resourceId/content` |
| Transfer | `/api/v1/share-management/transfers` | `/api/v1/shares/transfers` |
| Batch cancel shares | `/api/v1/share-management/outgoing/batch-cancel` | `/api/v1/shares/outgoing/cancel` |
| Cancel one share | `/api/v1/share-management/outgoing/:kind/:contentId?method=...` | `/api/v1/shares/outgoing/:kind/:contentId?method=...` |
| Update internal share | `/api/v1/share-management/outgoing/internal/:kind/:contentId` | `/api/v1/shares/outgoing/:kind/:contentId?method=internal` |
| Delete received record | `/api/v1/share-management/incoming/:kind/:shareId` | `/api/v1/shares/incoming/:kind/:shareId` |
| Aggregate share list | `GET /api/v1/share-management` | Removed completely; no aggregate replacement endpoint |

### Common Status Codes

- `400`: invalid parameter types, enums, date ranges, cursors, empty selections, or move requests.
- `403`: missing scope, folder ACL denial, action by a non-creator, locked password, missing download/transfer permission, or Demo mode restriction.
- `404`: missing resource, folder, share, or incoming authorization, or an object the current user is not allowed to know exists.
- `409`: name conflict, folder cycle, resource referenced by notes (including a resource hit while deleting a folder), concurrent content conflict, duplicate share address, or missing source object.
- `410`: expired share.
- `413`: upload or text-editing limit exceeded, or transfer batch exceeded.
- `415`: file type not supported for online text editing, binary content, or non-UTF-8 text.
- `428`: text save missing `If-Match`.
- `429`: too many share-password attempts.

## API Flows

### Standalone and Multipart Uploads

1. The client validates the file in the browser. Ordinary attachments must contain at least 1 byte; text files may be created empty.
2. Files up to 5 MiB may use a Web single-request upload; larger files use resumable upload.
3. `POST /api/v1/assets/folders/:id/files` receives multipart `file`; `POST /api/v1/assets/folders/:id/uploads` only creates an upload session.
4. The server resolves the destination folder, MIME type, and category, and allocates a non-conflicting name.
5. Upload completion writes the resource and folder index and returns a stable `Resource`.
6. A single request over 100 MiB returns `413 multipart_upload_required`; total multipart upload size remains subject to the existing 1 GiB limit.

### Inserting or Uploading Attachments in a Note

1. Open the attachment picker and call paged APIs by folder, category, and search criteria.
2. Inserting an existing attachment stores only its resource ID without uploading new bytes or copying the resource record.
3. Uploading a new attachment from the note editor reuses the existing upload flow and records the current note as the source. It defaults to the workspace root and can later be moved in the attachment library.
4. Saving the note parses resource IDs and writes `memo_resource_references`.

### Moving, Renaming, and Deleting

1. Batch moves execute in one database transaction; the server checks write permission on both the source and destination folders.
2. Target name conflicts are automatically numbered. Moving a folder into itself or a descendant returns `409 resource_folder_cycle`.
3. A manual rename first checks the shared file/folder namespace in the same directory. A conflict returns `409` with `suggestedName`.
4. After a successful rename, resource labels in related notes are updated through the reference table. A note revision CAS conflict never overwrites concurrent edits.
5. When deleting a folder, the server uses a set-based recursive CTE to perform reference validation, resource soft deletion, share cleanup, and folder soft deletion in one database batch. If any resource is still referenced by a note, the whole batch has no effect and returns `409 resource_in_use`; it does not traverse nodes one by one or produce partial deletion.
6. Before deleting a single resource, the server checks all `memo_resource_references`. Any reference, including one from a trashed note, returns `409 resource_in_use`.
7. When deleting a single unreferenced resource, soft-delete it and remove public and internal shares first, then make a best-effort attempt to delete object content. Cleanup failure leaves only orphan objects for later garbage collection, never a visible resource row whose content is already gone.

### Public Sharing

1. Create a share for one resource or folder with `POST /api/v1/assets/shares`; the server generates a random code.
2. Configure password, expiry, custom address, and view-tracking behavior with `PATCH /api/v1/assets/shares/:id`.
3. The public page reads `/share/asset/:code/data`. The first folder-share page returns the folder tree and first resource page; later pages continue with `nextCursor`.
4. For password protection, call `/unlock` first. The server sets a Cookie scoped to that share path; when the unlock entry includes `next`, return to the original raw or download path afterward, otherwise reload share data and raw content.
5. When `trackViews` is enabled, the client calls `/share/asset/:code/views` after data or content displays successfully.
6. Revoking a share deletes the record immediately, so public access returns `404`; expired shares return `410`.

### Internal Sharing and Shared with Me

1. The owner grants access to users in other workspaces through the resource's `/internal-shares` endpoints or `/api/v1/shares/internal/grant`.
2. The server verifies that the recipient is not the current user, not in the current workspace, and not disabled, and writes an audit log.
3. Recipients list directly shared items and recursively matched files through `GET /api/v1/shared-with-me/assets`, browse shared folders with `/items`, and recursively search with `/search`.
4. After previewing, the recipient calls `POST /api/v1/shared-with-me/views` as needed; the system counts only shares with `trackViews` enabled.
5. The owner can revoke individual recipients, batch-revoke, or update the recipient set, permission, expiry, view tracking, and location display in the unified share management dialog.
6. A recipient can call `DELETE /api/v1/shares/incoming/:kind/:shareId` to delete their own direct incoming record without affecting source content or other recipients.

### Share Management and Transfers

1. The share management page separately requests `GET /api/v1/shares/counts` and each direction/type list; it does not request an aggregate endpoint.
2. The server performs search, filtering, sorting, cursor pagination, and capability calculation. Attachment folder searches return descendant hits through `searchHits`.
3. Preview calls the preview endpoint bound to the record's `method` and `shareId`. Attachment content requests metadata or bytes on demand, and downloads recheck permission.
4. Transfers call `POST /api/v1/shares/transfers` and create deep copies in the target notebook or attachment folder.
5. Failed transfers do not report expired, unauthorized, or missing source objects as success; batch overages return an explicit `413`.
6. Cancelling a share removes the public link or internal-share group from the list. Deleting an incoming record removes only the recipient's direct authorization.

## UI Plan

### Attachment Page

- The top bar shows the breadcrumb and current folder. The toolbar provides new folder, new file, upload, move, share, and view mode.
- The current-folder list shows direct child folders and resources. Category tabs show the matching category across the whole workspace.
- On row hover, show an edit button beside delete only for editable text files.
- Search uses `/api/v1/assets/folders/:id/search` to recursively match the current subtree, and results show relative paths. Normal lists use stable cursor pagination.
- A new text file can be created as an empty file before opening the editor; saves use ETag concurrency control.

### Attachment Picker

- Folder tree or breadcrumb navigation, server-side search, category filtering, and pagination.
- Multi-select returns resource IDs without copying bytes.
- Show name, type, size, source note, and path.

### Text Editor

- Dedicated full-screen editing view showing filename, path, size, language, and encoding state.
- Save, close, conflict feedback, and unsaved-change confirmation.
- Supports empty files. Files over 20 MiB, binary files, and non-UTF-8 files cannot enter editing mode.

### Share Management

- Files, folders, notes, and notebooks share the `/api/v1/shares/...` management surface, but each direction and type has independent pagination.
- Public link creation uses an 8-32 character slider with a default of 16. Custom addresses also require 8-32 lowercase letters or digits and disallow `-`, `_`, and the reserved segment `notebook`. Clearing the address regenerates a random code at the current length.
- A folder share has one share code; files inside it use `resource.publicCode` in `/raw/{fileCode}` and `/files/{fileCode}`.
- The public page separates raw content and download URLs. Image previews use raw, while the download button uses the files route.
- The internal-sharing tab shows recipients, unified permission, coverage counts, and access details, and supports revoking an individual recipient or the whole group.
- Public links in share records show password masking and a copy action. Internal records show recipients, permission, view statistics, and last-viewed time.
- Incoming records show the sharer, source path, status, permission, and preview, download, transfer, and delete-record actions.
- The Shared with Me root page keeps the search box and time-range control side by side. Filenames, initiators, and share times can be combined.
- Search input is debounced; stale requests are cancelled, and the previous batch stays visible while the next batch loads.
- Recursive search hits show filename, sharer, share time, and relative path inside the parent record. Searching within the current folder replaces the folder list directly and shows relative paths.
- On the recipient side, `showLocation=false` hides path segments above the share root.
- Reuse the existing password, expiry, QR code, Tooltip, revoke, and confirmation dialog components.

### API Token

- The Token editor provides the attachment folder tree and a read-only/read-write level selector.
- Selecting a folder includes its descendants and displays inheritance. An empty allowlist explicitly means no access rather than all folders.
- Resource reads, uploads, renames, moves, and deletes all use the same folder ACL checks.

## Migration

The attachment library and share management use the following incrementing migrations without modifying previously executed migrations:

| Migration | Purpose |
| --- | --- |
| `0124_attachment_library.sql` | Create `resource_folders`, one root per workspace, cross-table namespace protection, rebuild `resources` and backfill `workspace_id` / `folder_id` / `name_key` / `asset_category` / `public_code`, create `memo_resource_references`, `asset_shares`, and the initial `internal_asset_shares`, add `folder_id` to resource uploads and pending resources, and add attachment folder authorization fields to `api_tokens`. |
| `0125_share_management.sql` | Add expiry and view tracking to `notebook_shares`; rebuild `internal_memo_shares`, `internal_notebook_shares`, and `internal_asset_shares`; extend permission to `read | download`; add expiry, view count, and last-viewed time while preserving existing IDs, foreign keys, and unique constraints. |
| `0126_share_management_queries.sql` | Add indexes for share records, received records, creator filtering, and time ordering. |
| `0127_share_privacy_and_tracking.sql` | Add `track_views` to public shares and `track_views` and `show_location` to internal shares, defaulting view tracking off and location display on. |

Attachment library migration steps:

1. Create `resource_folders` and one root folder per workspace.
2. Create `memo_resource_references`, `asset_shares`, and `internal_asset_shares`, and generate codes for resources and public shares.
3. Add folder authorization fields to `api_tokens`.
4. Add workspace, folder, name key, category, and revision to resources, and rebuild backup triggers and dependent constraints.
5. Move existing resources into the workspace root and create note references from `memo_id`.
6. Deterministically number duplicate root resources, then backfill `name_key` and `asset_category`.
7. Add folder, category, reference, upload, and share indexes.
8. Share management migrations then add expiry, permission, view tracking, privacy fields, and their indexes.

Additional constraints:

- `resources.public_code` uses a database random default so `INSERT ... RETURNING` cannot return `NULL` before a trigger supplies a value.
- `asset_shares.public_code` is generated by the server or supplied as a custom user value; `token` remains only for password encryption and cookie signing.
- Migrations do not delete object-storage files and do not change resource IDs or object keys.
- The historical database check on `asset_shares.public_code` still allows 3-32 characters; creating and updating shares through the API validates 8-32 characters.
- Route migration does not depend on additional schema changes, but clients, servers, and tests must use the final paths together. Legacy entries such as `grants`, `received`, `share-management`, and `internal-shares/batch` are not retained.

## ZIP v4 Backup Compatibility

In addition to attachment-library and share metadata, archives must be fully integrated with backup and restore rather than relying only on attachment copies inside notes:

- Archives continue to use `manifest.json` and upgrade to format version `4` when attachment-library metadata is present.
- `resource-folders.json` stores workspace attachment folders and parent-child relationships.
- `resource-library.json` stores standalone attachments, their containing folders, archive paths, and all `memoIds` references.
- v1, v2, and v3 archives remain importable. Missing attachment-library entries are treated as an empty folder set and no standalone attachments.
- v4 validates unique folder IDs, exactly one root folder when folders exist, and complete acyclic parent chains.
- v4 validates that standalone attachments reside under an archived folder and that every `memoIds` entry points to an archived note.
- Resource counts include attachments in notes and standalone attachments. When one resource is referenced by multiple notes, only one file body is stored.
- Restore order is prompts, notebooks, attachment folders, notes, then attachment content. A standalone attachment whose target folder is missing returns an explicit error instead of falling back to the root.
- The archived root folder maps to the target workspace root. A standalone file directly under the archived root uses the target root folder ID when restored. Same-name files are automatically numbered, and all related notes keep referencing the same restored resource.

Public folder-share reads use cursor pagination:

- `GET /share/asset/:code/data?cursor=&limit=`
- The first page returns the complete folder tree and the first resource page under the share subtree. Later pages return only the next resource page without rereading the folder tree.
- `nextCursor=null` means loading is complete. After resources move into or out of the share subtree, subsequent pages reflect the latest folder relationships.
- Each resource returns `publicCode`, used to build that file's raw and download addresses.

## Implementation Status

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Attachment folders, resources, references, public shares, internal shares, upload fields, and API Token ACL migrations | Completed |
| 2 | Folder CRUD, breadcrumb, paginated lists, recursive search, upload, move, rename, delete, and text-editing APIs | Completed |
| 3 | Web attachment page, server-side category tabs, search, and pagination | Completed |
| 4 | Note attachment picker, reference persistence, and multi-note shared references | Completed |
| 5 | 20 MiB text editing, lazy-loaded CodeMirror, and ETag / If-Match concurrency control | Completed |
| 6 | Public attachment sharing, internal attachment sharing, recipient views, passwords, expiry, revocation, and rate limiting | Completed |
| 7 | Share-management aggregate queries, preview, download, transfer, batch cancel, incoming-record deletion, and view tracking | Completed |
| 8 | Unified route namespaces, legacy route removal, and migration documentation | Completed |

## Test and Acceptance Focus

- Existing resource counts, IDs, object keys, and note references remain unchanged after migrating an old database.
- Same-directory file names are automatically numbered; different directories allow the same name; cross-table file/folder name conflicts are rejected.
- A folder cannot move into itself or a descendant. Any permission or cycle error rejects the entire batch move.
- Ordinary attachment uploads reject empty files, while creating and saving zero-byte text files succeeds.
- A 20 MiB text file is editable; files over 20 MiB return `413`; binary or non-UTF-8 content returns `415`; stale ETags return `409`.
- Multiple notes referencing one attachment display the same name after rename. Referenced resources cannot be deleted directly, including when a referencing note is in the trash.
- Deleting a folder recursively soft-deletes all descendant folders and resources, removes their public and internal shares, and attempts object cleanup; if any resource in the subtree is still referenced by a note, including a trashed note, the whole delete returns `409 resource_in_use` without partial deletion. Conditional writes in the same batch also cover a reference added after the check.
- Deep or wide folder trees use set-based recursive CTE statements and bounded-concurrency object deletion instead of per-node queries or unbounded concurrent requests.
- Backup and Markdown export do not omit live resources whose source note was moved to the trash.
- Folder sharing can access only resources in its subtree. Moving resources into or out of the subtree takes effect on subsequent reads immediately.
- Public-share password, expiry, cookie, rate-limit, Demo mode, revocation, and `X-Robots-Tag` behavior are correct.
- Explicit view reporting counts only shares with `trackViews=true`; lists, preview reads, pagination, and downloads do not automatically increment view counts.
- When `showLocation=false`, shared attachment paths, breadcrumbs, and search hits do not reveal ancestors above the share root.
- Each Shared with Me attachment search page uses one HTTP request and bounded SQL to perform filtering, deduplication, sorting, and path loading. When only the initiator matches, it does not expand the entire shared folder.
- Overlapping folder shares and direct file shares deduplicate by target; deleted descendant folders and resources are excluded.
- The first share-management list page returns `totalCount`, and later pages return `null`; a cursor/order mismatch returns `400`.
- Share-management attachment search recursively matches descendant files and aggregates them into the parent record through `searchHits`.
- Transfers prevalidate permission, expiry, source-object existence, and the 100-note / 100-file / 64 MiB limits. Name conflicts are automatically numbered.
- Recipients can delete only their own direct authorizations; sharers can cancel and modify only shares they created.
- API Token folder ACL constrains lists, reads, uploads, renames, moves, and deletes. Moves require write permission on both source and destination.
- Route tests confirm that legacy paths do not exist, all final paths are registered, and no path contains multi-word hyphenated segments.

## Risks and Rollback

The highest risks are rebuilding the resource table, cross-workspace share authorization, and combined share-management queries.

Rollback strategy:

- Keep new database tables and fields backward-compatible; do not delete old resources during migration.
- Preserve resource IDs, object keys, and original blob URLs.
- Release routes, clients, and tests together. Retain no legacy API aliases; rolling back the application requires rolling back the server, Web client, and caller tests together.
- Retain written objects and attachment-library data. Orphan objects from failed cleanup are handled by later garbage collection.
- Share revocation and incoming-record deletion take effect immediately; no hidden fields or canceled records are stored.
- Validate migration against a real old-database copy before release. On failure, restore a database snapshot instead of editing already executed migrations.

Unverified:

- D1 query plans for directory trees, categories, recursive search, and share-management queries under representative data volumes.
- Actual latency and platform request-timeout limits for deleting very large or very deep folder trees in one synchronous request.
- Rename synchronization cost when one resource is referenced by many notes.
- Peak memory use and failure-compensation cleanup when transferring very large shared folders.
