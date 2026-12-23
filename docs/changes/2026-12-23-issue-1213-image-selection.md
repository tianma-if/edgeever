# Export a note selection as an image

[Issue #1213](https://github.com/tianma-if/edgeever/issues/1213#issuecomment-7975093712) requests direct sharing of an excerpt. The web and desktop note menu exports the entire note, forcing users to copy text to another note or crop an image.

## Scope and boundaries

- Use the existing menu. Capture only a valid selection within the current note body before the menu takes focus. Preserve paragraphs, inline styling, quotes, lists and code within rich text and read-only selections. Parse only selected Markdown in source mode. Whitespace, collapsed ranges and selections outside the body retain whole-note export without a scope control.
- Default to the selection when available. Allow switching to the entire note and back for this dialog only. Existing preferences control the title, notebook, tags, date, signature and branding. Compute reading statistics on the exported body. When the title is hidden, omit the note title from the selection filename and system share title too.
- The main risk is sharing unintended text or an old image. Invalidate the previous image when switching scope. Preview, download, copy and system share use the same generated result. Discard snapshots on close or note change. No selection shortcut, mobile changes, other exports, storage or backend changes. Reverting selection capture and scope switching restores whole-note export.

## Acceptance

Use synthetic notes in an isolated instance. In Chromium and Electron, use the note menu, compare same-size screenshots before and after the change and inspect each preview and downloaded image. Cover partial paragraphs, multiple blocks, formatting, lists, code, source mode, read-only mode, menu focus loss, no selection, switching scope both ways, reopening and changing notes. Check for excluded markers, stale selections and hidden titles in selection results and verify whole-note export. Run relevant tests, targeted Chromium E2E, type checking and the web build. Record gaps.

## Additional acceptance checks

Downloads alone do not verify the other output paths. Check the system clipboard by reading back the image, system sharing, accepting and cancelling the native save dialog and a locally packaged macOS build. Include a non-Chromium browser, tables and embedded images where available. Use isolated profiles and synthetic data. Compare the selection, a round trip through the full note, hidden titles and actual images. Preserve the original clipboard in memory only. Do not send files externally or overwrite existing files. Then review the call paths for correctness, simplicity and fit with the intended design, recording failures and platform limitations.

## Cell selection correction

Drag across one row or a two-by-two rectangle in a rich-text note table and open Share as image. Partial cell selections supply clipped rows. Exporting these directly turns them into stacked paragraphs and loses the column relationships. Wrap just those rows in a table when building the selection document. Exclude unselected headers, adjacent columns and surrounding text. Preserve whole tables, plain whitespace handling and other exports. Check both drag directions, full tables, merged headers and embedded images, then compare previews and downloads after switching scope twice. Revert the wrapper to roll back this correction.

## Comparing separate exports

The initial preview can use a fallback font while the template font finishes loading. In one run this changed the height of the same selection by four pixels. The targeted E2E case selects the built-in sans-serif option in the dialog and hides the update time before comparing the selection, the round trip and an independent reference note byte for byte. Each download must still match its current preview. The application retains its default font and loading behavior.

## Initial local results

- Functional checks passed. With synthetic notes prepared through the local API, drag from midway through the first paragraph to midway through the last and open More note actions → Share as image. Chromium and isolated Electron exported the selection in rich text, Markdown source and reading protection. Switching to the whole note and back, clearing and reopening, changing notes and toggling the title worked as expected. All 26 retained downloads, including two baseline files, matched the SHA-256 of their respective previews.
- Visual checks passed. Inspected 42 screenshots at 1440 × 900 and every download. The excluded markers at both ends of the original whole-note export disappeared from the selection. Bold text, quotes, lists and code were preserved. The active scope was legible in light and dark themes. Long previews scrolled and downloads included the full image. Source mode parses only selected markup, so a line selected without its list marker renders as plain text.
- The initial run passed 89 relevant tests, the Chromium case in `tests/e2e/note-image-selection.spec.ts`, Oxlint on changed source files, `bun run typecheck` and `bun run build:web`. Electron used an isolated download path.

## Additional results and review

- Functionality. Chromium and a local macOS arm64 package passed system clipboard readback and native save confirmation and cancellation. Chrome system sharing delivered “仅选中内容.png” locally with the preview bytes. This Electron runtime did not offer system sharing. The WebKit clipboard test harness failed after comparing against a preview from before font loading completed. That check remains incomplete. WebKit system sharing, signed installers and other desktop platforms remain untested.
- Visual checks. Cells initially appeared as stacked paragraphs. After correction, Chromium, WebKit and the packaged app retained the selected rows and columns. Downloads matched previews after switching scope. Merged headers and the embedded PNG were visible. WebKit showed a rectangular shadow edge on the right of the glass theme in both scopes. Theme styles are unchanged.
- Regression checks. A real cell selection first reproduced an invalid document. After the fix, 68 related tests, targeted Chromium E2E, Oxlint, type checking and the web build passed. Clipboard tests were excluded from this rerun. Reviewed selection capture, switching notes, render cancellation and the output paths.
- After updating the base branch, 69 related tests passed. With the font fixed for the comparison, two consecutive Chromium runs exported byte-identical images for the excerpt in all three views and the independent reference note.
