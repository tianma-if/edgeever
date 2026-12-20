# Using EdgeEver with MCP clients and AI agents

[简体中文](mcp-guide.zh-CN.md)

## 1. Connect a client

Open **Profile** → **API / MCP**, create a separate token for each client, then select **Copy MCP config**. Choose **Read-only** for search and summaries or **Full access** if the client needs to create or edit notes. If a token leaks, delete it here and create a replacement.

### Restrict a token to specific notebooks

Choose **Custom access** to keep full global scopes but restrict the token to a whitelist of notebooks. Checking a notebook opens it together with all of its sub-notebooks (children show as inherited); to narrow the scope, uncheck the parent and check only the sub-notebooks you want. One access level — **Read-only** or **Read/write** — applies to the whole whitelist. Notebooks that are not whitelisted, including notebooks created later, are invisible to the token; an empty whitelist grants no access at all. You can change an existing token's whitelist and level at any time with **Edit token** — the token value itself does not change, and new permissions apply to the next request. The creation form defaults to **Full access** for the whole workspace. Choose **Read-only** for workspace-wide read access, or **Custom access** to select notebooks; custom access starts with an empty whitelist and grants nothing until notebooks are checked.

Tokens created before notebook whitelists existed are unrestricted and keep working unchanged. Two operations are workspace-wide and are refused for notebook-restricted tokens: emptying the trash and full-workspace sync/backup export. Note templates and AI instructions are workspace-level resources with no notebook owner, so restricted tokens cannot access them either.

Remote clients connect over Streamable HTTP. Use your instance URL followed by `/mcp`, such as `https://notes.example.com/mcp`, and send `Authorization: Bearer <token>`. Check that the copied URL points to your EdgeEver instance.

### Cursor and other clients that use `mcpServers`

Paste the JSON from **Copy MCP config** into your client's MCP settings. The example below shows the `mcpServers` format. Keep the actual token in local settings outside version control.

```json
{
  "mcpServers": {
    "edgeever": {
      "url": "https://notes.example.com/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

### Claude Code

```bash
claude mcp add --scope user --transport http edgeever https://notes.example.com/mcp \
  --header "Authorization: Bearer <token>"
claude mcp get edgeever   # should report "Connected"
```

Omit `--scope user` to register the server for the current project only.

### VS Code

Use `servers` and `type: "http"` in `.vscode/mcp.json` or your user-level `mcp.json`. This example prompts for the token. You can also use `${env:EDGEEVER_TOKEN}` to read it from the environment.

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "edgeever-token",
      "description": "EdgeEver API token",
      "password": true
    }
  ],
  "servers": {
    "edgeever": {
      "type": "http",
      "url": "https://notes.example.com/mcp",
      "headers": { "Authorization": "Bearer ${input:edgeever-token}" }
    }
  }
}
```

### Clients that only support stdio

Install Bun, save a connection profile from the repository root, then configure the client to launch the bridge. Replace the example path with the script's absolute path.

```bash
# Once: save a profile in ~/.edgeever/config.json
bun run cli -- profile set personal --url https://notes.example.com --token "<token>"

# In the client, run:
bun /path/to/edgeever/scripts/edgeever-mcp-stdio.mjs --profile personal
```

You can use the `EDGEEVER_URL` and `EDGEEVER_TOKEN` environment variables instead of `--profile`. OAuth-only connectors cannot connect directly. Use the bridge if your client can launch a local command.

## 2. Verify the connection

Ask the agent to call `get_current_user` and check the account, workspace and token scopes. Then ask it to call `list_notebooks` to confirm read access.

Add a rule in your client's custom instructions, `AGENTS.md` or `CLAUDE.md`. For example, “Put new notes in Agent notes and search for an existing note on the topic first. Ask me before deleting or merging notes.”

When reading, creating, or updating a prose memo with `get_memo`, `create_memo`, `update_memo`, or listing full bodies with `list_memos` and `includeContent: true`, the response includes `contentMarkdown` as the only full body, alongside memo metadata. If an existing integration reads `contentJson` or `contentText`, pass `format: "all"` to retain the previous response.

For a self-contained HTML page, call `create_html_note` with the complete HTML source, then read it with `get_html_note` before calling `update_html_note` with the returned revision. The source lives in the note with no attachment resource and is rendered only inside the Web sandbox (no same-origin access or network). Generic `update_memo` can change metadata and tags but rejects replacing HTML source. `get_memo` keeps the stored envelope and reports `html: true`; see [HTML notes](html-notes.md).

Keyword searches with `search_memos` also return a `snippet` of up to 200 characters when the query or its terms can be located in the body. The original `excerpt` is retained. Results without a located body match, including title-only or tag-only matches, use the existing summary. Read the memo when the answer depends on context outside the snippet.

## 3. Attach local files

`upload_memo_image` and `upload_memo_attachment` take the file as base64 inside the tool call, which is impractical for anything but very small files. When the agent can run shell commands, upload the file first, then create or update the memo with it:

1. Call `create_resource_upload_url` with `kind` (`image` or `attachment`), `mimeType`, the exact `byteSize`, and optionally `filename` and `label` (alt text or link label). No memo is needed.
2. Run the returned `curl` command after replacing `<path-to-file>`. It sends the file with `PUT` to `/api/public/resource-uploads` and carries a dedicated upload token in the `Authorization` header. The MCP token is never part of the command. The `201` response contains `resourceId`, the authenticated `url` and the `markdownImage` or `markdownLink` to insert.
3. Call `create_memo` with that Markdown in `contentMarkdown` and the ids in `resourceIds`. The memo and its files are saved together; if the call fails, nothing is saved and the files stay available for a retry. For an existing memo, pass `resourceIds` to `update_memo`.

Each URL accepts one file of exactly the declared size and type, up to 100 MiB, for 15 minutes. A request with the wrong size or type is rejected without using up the URL, and repeating a successful upload returns the same `resourceId`. The URL also stops working when the token that created it is revoked or loses `write:resources`. An uploaded file that is not bound to a memo within 24 hours is deleted. A workspace can hold up to 20 unused URLs and 100 unbound files (1 GiB) at a time. Binding requires `write:resources`.

## 4. Read note images and attachments

Obtain the target `resourceId` from `list_memo_resources`, `list_resources`, or a `/api/v1/resources/<id>/blob` link in the memo body, then read its content (requires `read:resources` and obeys the token's notebook whitelist):

1. **Inline reading (`read_resource`)**:
   - **Raster images** (PNG, JPEG, WebP, GIF, up to 4 MiB): returned directly as an MCP `image` content block alongside JSON metadata (without duplicating base64 in text or `structuredContent`).
   - **UTF-8 text attachments** (plain text, Markdown, logs, JSON, CSV, XML, YAML, SVG, and common source/config files): returned as UTF-8 text aligned on character boundaries, defaulting to 64 KiB per call (up to 256 KiB) with `offset`, `maxBytes`, and `nextOffset` for pagination.
   - Oversized images (> 4 MiB), PDFs, Office files, audio/video, and other binary files return metadata and an unavailable reason instead of bloating the context window.
2. **Local download (`create_resource_download_url`)**:
   - When the agent has shell access and needs to inspect a PDF, archive, media file, or image over 4 MiB, call `create_resource_download_url` to obtain a 15-minute single-resource download URL and `curl` command.
   - Replace `<path-to-file>` with a local destination path and run the command. It fetches via `GET /api/public/resource-downloads` (supporting HTTP `Range`) with a dedicated download token in `Authorization`—the MCP token never appears in the command.
   - Every download re-validates live access: the URL stops working immediately if the creating token is revoked, loses `read:resources`, loses read access to the owning notebook, or the resource is deleted. A workspace can hold up to 50 active download URLs at a time.

## 5. Manage structured tables (formulas, automations, views, and activity)

MCP exposes semantic table tools with parity to the Web workspace (all mutations require optimistic concurrency via `expectedRevision`):

1. **Create and inspect (`create_table_memo` / `get_table_records`)**:
   - `create_table_memo` accepts all 8 storage field types, optional select `optionColors`, and optional `trackHistory: true` (automatically upgrades the table to v4 with activity tracking).
   - `get_table_records` returns fields (formula columns include `readOnly: true` and text `formula`; row-memo columns include `page: true`), `schemaVersion`, named `views`, automation `rules`, and evaluated record cells (rows with an active readable row memo include `rowMemoId`). Pass `viewId` to filter and sort by a named view, or `includeHistory: true` (with optional `recordId`, `historyFieldId`, `historyLimit`) to read property change activity.
2. **Schema, formulas, rules, history, and views (`update_table_schema`)**:
   - Supports `add_field`, `update_field` (including select `optionColors`), `remove_field`, `set_formula` (create a formula column or convert/edit an unbound non-page column with automatic result-type inference, including `TODAY()`, `DAYS_BETWEEN`, `ABS`, `CONCAT`, comparison/logical operators, and history functions), `remove_formula` (convert back to a regular type and reset cells to empty), `add_timestamp_rule`, `add_rule`, `update_rule`, `remove_rule`, `set_track_history`, `clear_history`, `set_page_field`, `upsert_view`, and `remove_view`.
   - Any operation that clears existing cells, removes attachments, or clears history can be previewed with `dryRun: true` (`changedCellCount`, `removedAttachmentCount`, `clearedHistoryCount`, `affectedFormulaFields`) and requires `allowDataChanges: true` to execute.
3. **Single and batch record writes (`add_table_record` / `update_table_record` / `delete_table_record` / `batch_table_records`)**:
   - `batch_table_records` atomically applies 1–50 `add_record` / `update_record` / `remove_record` operations in a single revision, running rules and recording property history in order.
4. **Open or create a row memo (`open_table_row_memo`)**:
   - Idempotently opens or creates the linked row memo for one table record (`memoId` + `recordId`), returning `{ memo, created }` (requires a text column enabled with `update_table_schema` `set_page_field`). Follow up with `get_memo` / `update_memo` on the returned `memo.id` to edit the body; titles stay two-way synced with the table cell.

## 6. Manage and run external connectors

MCP tokens with **full workspace access** (not restricted to a notebook whitelist) can configure and operate external connectors (Notion, Feishu Docs, Email IMAP, and future ecosystem providers):

1. Call `list_connector_providers` first to inspect each provider's declarative `credentialFields`, `bindingFields`, and `pushTargetFields`.
2. Call `create_connector` / `update_connector` to save config and secrets (secrets are write-only, encrypted at rest, and never returned by MCP), then call `test_connector` to verify connectivity (desktop-only providers such as IMAP run from the desktop app).
3. Call `browse_connector` to inspect remote items, `create_connector_binding` / `update_connector_binding` / `run_connector_binding` to configure destination notebooks, tags, desktop cron schedules, and incremental pulls, and `push_memo_to_connector` to create or update remote documents (remotely modified documents are protected against silent overwrite unless `force: true` is passed).

## 7. Troubleshoot

| Symptom | Cause and fix |
|---|---|
| `401` with "Authentication required" | The client sent no credentials. Check that the `Authorization` header is set, including the header name and the `Bearer ` prefix. |
| `401` with `error="invalid_token"` in the `WWW-Authenticate` header | The token was sent but rejected. Check that it belongs to this instance; if it was deleted or replaced, create a new token and update the client. |
| `403` "Origin is not allowed" | A browser-based client sent a foreign `Origin`. Run the client outside the browser or through the stdio bridge. |
| The client reports invalid JSON or an HTML page | The URL does not point at `/mcp` on the server (for example a typo, `//mcp`, or the desktop app address). |
| Tools that change data are refused | The token is read-only. Use **Full access** only if the client needs to write. |
| An upload URL returns `410` | It was already used for another file or has expired. Call `create_resource_upload_url` again. |
| An upload URL returns `400` or `415` | The file does not match the declared `byteSize` or `mimeType`. Check the size with `wc -c` and send the same file again. |
| `create_memo` reports a resource is not a pending upload | The id is wrong, already bound, or the file was not bound within 24 hours. Upload it again. |
| A download URL returns `410` | The download URL passed its 15-minute expiry. Call `create_resource_download_url` again. |
| A download URL returns `401` or `403` | The download token is invalid, or the creating API token was revoked, lost `read:resources`, or lost read access to the owning notebook. |

Older instances may return the same generic `401` for missing and rejected credentials. Check the instance URL, header and token first.
