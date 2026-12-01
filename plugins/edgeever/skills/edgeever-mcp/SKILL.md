---
name: edgeever-mcp
description: Connect AI agents to a live EdgeEver instance through Remote MCP or the stdio bridge. Use when configuring MCP clients, creating API tokens, calling EdgeEver MCP tools for notes/notebooks/tags/resources, or troubleshooting MCP auth and uploads. Requires a deployed or local EdgeEver URL and token—this repo does not bundle a ready-to-run .mcp.json.
---

# EdgeEver MCP

EdgeEver exposes **Remote MCP** at `{instance}/mcp` (Streamable HTTP) from the same Hono app as the REST API (`apps/api`). A local stdio bridge (`scripts/edgeever-mcp-stdio.mjs`, `bun run mcp:stdio`) forwards stdio clients to that endpoint. Full guide: `docs/mcp-guide.md`.

This agent-skills plugin intentionally does **not** ship `.mcp.json`: every instance needs its own URL and bearer token. Configure the client from Profile → **API / MCP** → **Copy MCP config**, or follow the snippets below.

## 1. Create a token

In the EdgeEver UI: **Profile → API / MCP**.

- Prefer a dedicated token per client.
- **Read-only** for search/summaries; **Full access** only when writes are required.
- **Custom access** whitelists notebooks (parent check includes children). Empty whitelist = no access. Restricted tokens cannot empty trash, run full-workspace sync/backup export, or use workspace-level note templates / AI instructions.

## 2. Client config shapes

### `mcpServers` (Cursor and similar)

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

Replace the host with the real instance (local DEV is typically `http://127.0.0.1:8787/mcp`). Keep tokens out of git.

### Claude Code (HTTP)

```bash
claude mcp add --scope user --transport http edgeever https://notes.example.com/mcp \
  --header "Authorization: Bearer <token>"
claude mcp get edgeever
```

### Stdio-only clients

Save a profile, then point the client at the bridge (absolute path to the script):

```bash
bun run cli -- profile set personal --url https://notes.example.com --token "<token>"
bun /absolute/path/to/edgeever/scripts/edgeever-mcp-stdio.mjs --profile personal
```

Or set `EDGEEVER_URL` + `EDGEEVER_TOKEN` (optional `EDGEEVER_CONFIG` for the config file path). Bun is required.

## 3. Verify

1. Call `get_current_user` — confirm account, workspace, scopes.
2. Call `list_notebooks` — confirm read access.

Suggested standing rule for agents: put new notes in a dedicated notebook, search before creating duplicates, and ask before delete/merge.

## 4. Content format

For prose memos (`get_memo`, `create_memo`, `update_memo`, or `list_memos` with `includeContent: true`), the full body field is `contentMarkdown`. Pass `format: "all"` only when a legacy client still needs `contentJson` / `contentText`. Keyword search (`search_memos`) may include a `snippet` (≤200 chars) plus the older `excerpt`.

## 5. Attach local files (shell-capable agents)

Base64 tool uploads are only practical for tiny files. Preferred path:

1. `create_resource_upload_url` with `kind` (`image`|`attachment`), `mimeType`, exact `byteSize`, optional `filename` / `label`.
2. Run the returned `curl` `PUT` (upload token in `Authorization`; not the MCP token). Exact size/type required; max 100 MiB; URL lives ~15 minutes.
3. `create_memo` / `update_memo` with Markdown plus `resourceIds`.

Unused uploads expire (~24h). Binding needs `write:resources`.

## 6. Tool surface (from `apps/api/src/mcp-tools.ts`)

Use only tools the connected server advertises. Common groups:

- Session: `get_current_user`, `get_workspace_stats`
- Notebooks: `list_notebooks`, `find_notebooks`, `get_notebook`, `create_notebook`, `rename_notebook`, `move_notebook`, `delete_notebook`, `resolve_notebook_path`
- Memos: `search_memos`, `list_memos`, `get_memo`, `create_memo`, `update_memo`, `import_memos`, `trash_memos`, `restore_memos`, `move_memos`, `merge_memos`
- Tags: `list_tags`, `add_tags_to_memos`, `remove_tags_from_memos`, `rename_tag`, `delete_tag`
- Tables: `create_table_memo`, `get_table_records`, `add_table_record`, `update_table_record`, `delete_table_record`, `update_table_schema`
- Diagrams / posters / infographics: `create_diagram_memo`, `get_diagram`, `update_diagram`, `create_infographic_memo`, `create_poster_memo`, `get_poster`, `update_poster`, `request_poster_render`, `get_poster_render_job`, `get_poster_capabilities`, `get_poster_preview`, `export_poster`
- Resources: `create_resource_upload_url`, `upload_memo_image`, `upload_memo_attachment`, `list_memo_resources`, `list_resources`
- Revisions: `list_memo_revisions`, `restore_memo_revision`
- Templates & AI instructions: `list_note_templates`, `get_note_template`, `create_note_template`, `update_note_template`, `delete_note_template`, `use_note_template`, `list_ai_instructions`, `get_ai_instruction`, `create_ai_instruction`, `update_ai_instruction`, `delete_ai_instruction`, `restore_default_ai_instructions`

## 7. Troubleshoot

| Symptom | Fix |
| --- | --- |
| `401` Authentication required | Missing `Authorization: Bearer …` |
| `401` `invalid_token` | Wrong instance, revoked, or mistyped token |
| `403` Origin is not allowed | Browser client with foreign `Origin` — use non-browser client or stdio bridge |
| HTML / invalid JSON | URL is not `{instance}/mcp` |
| Writes refused | Token is read-only or notebook-restricted |
| Upload `410` / `400` / `415` | Expired URL or `byteSize`/`mimeType` mismatch — recreate URL |

Evernote ENEX via MCP helper (optional): `bun run import:evernote` → `scripts/import-evernote-enex-via-mcp.mjs`.
