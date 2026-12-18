# HTML notes

[简体中文](html-notes.zh-CN.md)

Choose **New note → HTML** to create a self-contained HTML note. The Web editor opens in preview mode and shows the document in a sandboxed iframe. Use **Edit source** to change the complete HTML document (markup, inline CSS, and inline JavaScript), then save to refresh the preview. The toolbar also sets the iframe height in CSS pixels (240–2400, default 720). Title, tags, notebook, pinning, moving, trash, restore, revision history, copying, and templates use the normal note metadata paths.

## Storage, summaries, and safety

The source is stored inside the note itself; no attachment resource is created. Its validated, versioned document is `{ schemaVersion: 1, html, height }`. `contentMarkdown` contains readable plain-text fallback (for excerpts, list search, and FTS) followed by an URI-safe Base64 JSON envelope in an `edgeever-html-v1` HTML comment. The raw source is capped at 1,000,000 characters and the encoded envelope at 1,500,000 characters (chosen to stay below Cloudflare D1's 2 MB row limit, including multi-byte text). The source is round-tripped exactly. List summaries carry `html: true`; the existing HTML comment marker lets list and search SQL detect the type without a migration. Reading a note returns the stored source through `get_memo`/`get_html_note`.

Every Web render path uses one iframe component with `sandbox="allow-scripts"` and **never** `allow-same-origin`, top-navigation, popups, forms, or downloads. The editor and public share pages set the document through `srcdoc`; author HTML is never inserted into the host DOM. Before author markup, an injected meta policy applies:

`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`.

Author CSP tags can only make the policy stricter. Inline scripts and styles work in the opaque-origin sandbox; CSP blocks script network requests (such as `fetch`, XHR, and WebSocket) as well as external fonts, frames, objects, and form targets. Images may be inline `data:` or generated `blob:` content. The sandbox also blocks host same-origin storage, top-level navigation, and popups, but inline scripts can still navigate their own iframe to another address (for example by changing `location` or using meta refresh). This is browser isolation rather than HTML sanitization: a document can still draw its own content or consume CPU inside its frame, and public sharing exposes its rendered page as an HTML share. Invalid envelopes are never passed to the iframe; readers fall back to the safe plain-text projection.

All ordinary content writes are guarded. Generic Markdown clients and MCP `update_memo` cannot replace an existing HTML note's source or convert an ordinary note into an HTML note (`html_update_required`), and MCP `create_memo` rejects HTML markers in favor of `create_html_note`. Malformed or duplicate `edgeever-html-v1` markers are rejected (`invalid_html`), mixing HTML with other special note markers is rejected (`conflicting_note_markers`), and writes canonically serialize the HTML envelope and recompute its plain-text/JSON projection while enforcing a 1,900,000-byte UTF-8 cap across `content_markdown`, `content_json`, and `content_text` (`payload_too_large`). Dedicated HTML edits (`update_html_note` and the Web HTML editor) set `allowDestructiveOverwrite` so replacing a text-heavy page with a graphic/short-text page and changing its title is not falsely blocked. Metadata-only updates still work. Duplicating a note preserves its exact source. Merging any note that contains an HTML envelope is rejected on the server and in the offline/desktop preparation paths (`html_merge_unsupported`) instead of flattening it through the ProseMirror codec. Export/backup and revision restores keep the stored envelope.

## MCP

- `create_html_note` takes `notebookId`, `title`, `html`, optional `height`, and optional `tags`. It returns the memo metadata, full `html`, and `height`.
- `get_html_note` returns `{ memo, html, height }`, including the revision needed for edits. `get_memo` also exposes the note with `html: true` and its stored `contentMarkdown` envelope.
- `update_html_note` takes `memoId` plus any of `html`, `title`, `height`, and optional `expectedRevision`. A stale revision returns `revision_conflict`; changing only metadata is still available through `update_memo` without `contentMarkdown`.
- The tools use the existing `read:memos`/`write:memos` scopes and per-notebook read/write grants. An HTML note's `html`, `height`, and source are compatible with external Agents; no poster-style rendering worker is involved.

## Compatibility and rollout

The React Native Android app and the native iOS app do not execute HTML documents in their rich-text viewers. Each shows an explicit localized unsupported placeholder, keeps rich-text editing locked, and leaves the stored source untouched. Old native clients connected to an old server are not protected by the new server-side write guard.

The public share page and public notebook site reuse the same restricted iframe. Note reference cards use a code icon and ordinary excerpt; they never embed a preview iframe. Copy-to-WeChat uses the plain-text fallback, not the encoded envelope.

No database migration, authentication change, or rendering worker is required. To roll back the UI, remove the creation and editor entries while retaining the stored source, read guard, and the sandboxed public reader; do not strip the marker or convert HTML notes to ordinary Markdown. Schema changes to the envelope must use a new schema version and keep existing guard behavior.

## Verification

Unit and local SQLite tests cover envelope round trips and limits, plain-text extraction, list/search detection, sandbox/CSP attributes, public-share body resolution, MCP create/read/update, scope and notebook-grant checks, generic Markdown write/merge rejection, and native placeholder projection. Web and mobile typechecks plus the Web build are required on every release. Real-browser rendering of the large sample, native device UI, and installed desktop cross-version flows still need separate release validation when those paths change.
