# #1313 Notebook Markdown export

Selection is limited to 100 notes. Use both existing notebook menus and export permissions. Filter live notebooks in the workspace by subtree, page by cursor and count once. Verify the server scope to prevent older servers from exporting the workspace. Reuse Markdown paths and resources, show progress and allow cancellation. Stream via the save picker when available, otherwise fail explicitly above 128 MiB. Preserve single, selected and backup behavior. Revert this diff to roll back.

Verify both menus on isolated Web and macOS Electron with over 100 notes, duplicate names, hierarchy, resources, isolation, cancellation, retry, errors and large archives. Inspect screenshots and ZIP contents separately.

## Implementation and verification

- `GET /api/v1/exports/markdown?notebookId=…` excludes `ids`, requires notebook, memo and resource read scopes, and still rejects restricted tokens. Fetch 50 notes per page, count once and seek by creation time and ID. The recursive query uses the parent index. Check scope, duplicate IDs, total count and attachment lengths. Only saved server content is exported. Pagination holds no database snapshot. Check the version before saving.
- Use the existing Popover to prevent the longer actions menu from being clipped. Stream via the web save picker. macOS Electron 44.10.2 exposed the picker but immediately returned AbortError, so desktop and browsers without a picker use the 128 MiB buffered download. Abort on ZIP32 size or entry limits. A browser may leave a new empty file on cancellation or an empty export.
- Seed three levels, 105 identically titled notes, an image, a file and an unrelated note through the local API. Both menus on WebKit and macOS Electron produced four archives matching database IDs, body markers, paths and resource links. Both clients passed cancellation and retry, empty scope, recovery from a resource length mismatch and 136 MiB overflow. Chrome saved 17 attachments of 8 MiB each through the native picker with byte-for-byte verification. Individual screenshots showed complete menus and legible progress, failure, empty and overflow dialogs.
- `bun run typecheck`, `bun run build:web` and 45 targeted tests passed. Real SQLite covered tied timestamps, permissions, deleted items, workspace isolation and index plans. ZIP32 extremes, other desktop platforms and packaged builds remain untested.

## #1313 review

Replacing one note with another after the first page produced a 105-note archive containing an initially unrelated note. Read the workspace version before the first query, then load the catalog and reuse the backup version check before committing the archive. Other writes in the workspace may also require a retry. Avoid repeated scans, new permissions and automatic retries. Reject older responses without scope or version. Verify available SHA-256 digests to detect equal-length corruption. Avoid collisions with child directories and hide cancellation once closing the writer becomes irreversible. Revert the review delta to restore the original patch.

An equal-count move caused HTTP 409 and no download. The b15fedb28 server ignored the filter and returned 50 notes on page one. The client requested an upgrade and stopped before further pages or downloads. WebKit and macOS Electron exported three levels with Same.md and Same.assets directories. Verification covered 105 IDs, body markers, parsed relative and same-origin absolute links and both asset digests. Length and digest failures prevented saving. Retry succeeded. Native Chrome cancellation and digest failure left zero-byte new files. All 136 MiB of attachments matched on retry. Resources without digests use length checks only. Single-note and two-note selection downloads matched on Web.

## Actions menu positioning regression

In WebKit, moving the pointer from the row into the portalled menu leaves the row without hover or focus within. The trigger disappears and the menu jumps to the top left, risking a click on the wrong action. Keep the trigger visible while the menu is open and retain existing focus, collision and dismissal behavior. Verify trigger visibility with a real pointer, Appearance and other actions, limited space below the row, keyboard dismissal and both export entries. Reverting the visibility condition restores the positioning risk.

On Escape the trigger was hidden before default focus restoration, leaving focus on the document. Focus the trigger before dismissal so the existing row focus styles keep it visible.

With built assets, one worker and no retries, all eight baseline WebKit cases passed and four PR cases missed the Appearance dialog. After the fix all nine cases passed in both WebKit and Chromium. WebKit, Chrome and macOS Electron checks covered Appearance, Rename, Escape and short viewports. All six ZIPs from the two entries contained 105 notes and two assets with matching paths, links and asset digests.

## Error reporting at export completion

Moving notes out of the subtree during pagination can mask a workspace revision change with a count mismatch. Check the revision after writing the archive, then verify the count before saving. A changed revision prompts the user to stop editing and retry. A count mismatch with an unchanged revision still blocks saving. Keep cancellation, permissions and buffer limits unchanged. Separate browser saving from client archive logic to exercise unscoped responses, empty notebooks, subtree boundaries, concurrent moves, count mismatches and cancellation against the real API and isolated SQLite. Verify the message, absence of downloads and retry on Web and Electron. Reverting this change restores generic error precedence.

Seven client tests passed locally. Moving one of 105 notes after the first page produced HTTP 409 and the retry message in WebKit, Chrome and macOS Electron. WebKit and Electron produced no download. Chrome left an empty new file. Retrying after restoration yielded 105 IDs, three directory levels, body markers and matching links and digests for two assets in all three archives. WebKit and Electron also covered empty notebooks and cancellation.

## Note detail reloads in built UI tests

The cache refresh test reloads a note detail URL after opening the home page. The built fixture missed that route, loading 2,532 development modules in CI. The snapshot after the assertion timed out showed the updated icon. Serve the built entry only for same-origin main document GET navigations to `/notes/:id` in built mode so other requests do not receive HTML. Preserve real APIs, assets, development mode, reloads, sync interruption, timeouts and assertions. Compare traces, repeat the cache case without retries and verify WebKit appearance and Chromium fixture consumers. Reverting the fixture change restores development module loading.

With the same local build, requests from reload to the final snapshot dropped from 2,576 to 329–330, development module requests from 2,539 to zero, and elapsed time from 2.89 s to 1.22–1.54 s. The reloaded document matched the built entry byte for byte. Three consecutive cache runs, nine WebKit appearance tests and 25 related Chromium tests passed without retries.
