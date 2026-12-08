# Opening imported Markdown tables (#1000)

The 265,138-byte report attachment imports as nine tables with 2,696 rows and 44,771 cells. On upstream 91f00477, opening it through the note list blocked Chrome's main thread for 12.6 seconds in one task. A renderer trace showed repeated synchronous style and layout work during editor hydration and header measurements. Parsing took 62 ms in Bun.

Limit the change to the on-screen Web and desktop rich editor. Defer layout for off-screen tables while keeping the full editable document mounted. The main risk is scrolling to an unmeasured table. Check scrolling, selecting and editing distant cells, persistence after reopening, and print layout. Revert the editor styling to roll back. Keep the original attachment outside the repository.

Once the largest table was visible, removing the column-count selectors on individual cells reduced one edit from 6.7 s to 1.5 s. Resolve the same column policy on the table and inherit its width in each cell. Check compact and wide tables.

## Results

| Imported attachment, macOS arm64 | Baseline | Fixed |
| --- | ---: | ---: |
| Chrome 158, reopen persisted note to editable tables and two animation frames | 29.92 s | 1.57 s |
| Chrome, longest task while reopening | 16.55 s | 0.83 s |
| Electron 44.10.2, same desktop profile and note, baseline vs fixed production stylesheet | 31.13 s | 5.61 s |
| Electron, longest task while reopening | 17.99 s | 2.18 s |

These are individual local runs. The self-hosted SQLite instance accepted the attachment, and a subsequent API read returned the change made to a cell in row 1,800. The local D1 instance returned SQLITE_TOOBIG for the real attachment on the baseline; its storage limit is a separate issue. Windows x64 hardware was unavailable.

Screen rendering defers tables with at least 100 rows. Before the first measurement the browser reserves one viewport of height, then remembers the measured height. First scrolling into a table can adjust the scrollbar. The regression uses generated two- and nine-column tables, checks skipped layout and cell sizing, edits the last row, verifies the saved Markdown and checks print visibility. It failed on the baseline and passed in Chromium. The screenshot uses generated content in a separate database.

Both type checks, the Web production build and 85 focused tests passed. In the adjacent Markdown paste E2E suite, two tests passed and the existing paste-and-autosave check timed out waiting for the server on both revisions.
