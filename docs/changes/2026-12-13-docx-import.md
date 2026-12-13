# Word document import · #872

[简体中文](2026-12-13-docx-import.zh-CN.md) · Baseline `864ed692`

## Problem and goal

The Word attachment viewer cannot turn a document into an editable note. Following the [spreadsheet import phase](2026-12-03-spreadsheet-import.md), this phase adds Word (.docx) to Import from other apps on the web and desktop. Users select one or more files and confirm a destination notebook. Each document becomes one regular note titled after the file stem, with its headings, paragraphs, embedded images and basic tables in the body.

## Scope and behavior

- Parse DOCX on demand in the import worker with existing ZIP and XML readers. Read only required package parts. Never execute document code, fetch external resources or upload the source document. Treat source text as text so literal HTML and Markdown cannot create images, special note types or other directives.
- Map paragraph styles and outline levels to headings 1 through 6. Deeper levels use heading 6. Use the first table row as the header and preserve cell content and row and column order. Exact layout, fonts, headers, footers, comments, drawing objects and field evaluation are out of scope. Keep link display text. Flag detected omissions or simplifications such as external images, nested tables and merged cells before confirmation. Legacy .doc files, PDF, PPT, OCR, native mobile apps and the Word attachment viewer are outside this change.
- Follow the declared Word main part and relationships. Stream the required parts and check image signatures during preflight. Accept PNG, JPEG, GIF, WebP and AVIF. Block unsupported or active image types and missing embedded images. Index media per file and stage image chunks only for upload. Released chunks can be read again from the source document.
- Reuse the destination picker, preflight, temporary index, progress, multipart uploads, resource URL rewriting, cancellation and same-task retries. Advertise `docx` through the existing import protocol. The capability check prompts users of older servers to upgrade. Existing note title, body and image size rules apply. No storage, authentication or sync protocol changes.

## Risks and rollback

The main risks are missing text or images, disclosure through external requests, and partially imported notes after cancellation. Report corrupt, encrypted or empty documents and missing required package parts per file and block writes for that batch. Warn about unavailable content such as linked images. Upload each repeated image once within its document and keep resources separate across files. Use the existing receipts and retry handling for failed writes. Reverting the entry point, reader and server format declaration leaves imported notes and attachments usable in the regular editor.

## Acceptance

- Use real DOCX files to check heading levels, Chinese and special characters, paragraph order, table cells, embedded and repeated images, and media with identical names across documents. Check diagnostics and writes for corrupt files, missing parts, external references, empty documents and other formats.
- Use isolated local D1 storage, browser profiles and a macOS Electron development user directory. In both interfaces choose a notebook, inspect preflight, confirm, open, edit, save and reopen. Verify images, tables, resource bytes and external requests. Save sanitized screenshots and results.
- Check existing imports, destinations and retries, both type checks, the web build and the final diff. Production, packaged releases and other desktop platforms are outside local verification.

## Verification results

- Started isolated local D1 and file storage with `bun run dev` at migration `0115`. Tested Firefox 153.0 in a Linux container with only the local dev server forwarded and the macOS Electron 44.10.2 development build with a temporary profile and real test keychain. On each client, opened Profile → Backup and import → Word, chose files and selected an existing notebook. Preflight, progress and results appeared on both.
- Used `tests/fixtures/note-import/docx/温室记录.docx` (synthetic content saved by LibreOffice Writer), a second garden log and a document with external references. Each client created 3 ordinary notes. The greenhouse log retained heading levels 1, 2 and 2. The batch kept 3 references to 2 distinct images with identical package filenames. Edited the final paragraph and a temperature cell in the 3 × 3 table, saved and restarted each client. The edits and images remained visible. Downloaded images matched the original SHA-256 hashes. The linked image raised a preflight warning. Neither the external relationship nor literal HTML or Markdown images contacted the local probe.
- Selecting a valid document with a truncated file and a document missing its embedded image produced 2 errors, disabled confirmation and created zero notes on both clients. Web checks also covered empty documents, CSV and XLSX previews, a Markdown import and switching back to Word. Images appeared in headings, table cells, next to URLs and in image-only documents. Independent parsing verified byte equality for all 5 image types and rejected SVG and bad CRCs for the body or an image. Preflight checks container signatures and archive integrity. The browser decodes the image.
- Review fixed list markers split across text runs, adjacent URLs absorbing images and unnecessary preflight staging of every image. Real API tests covered cancellation, same-task retries, resource cleanup, missing destinations and repeated execution. All 201 import and preview tests and 24 localization tests passed. The checks and build below passed. The web build reported config loader compatibility, externalization of the SAX dependency on Node `stream`, and large chunks. A separate Bun check loaded the built DOCX module and verified the headings and image reference from the fixture.

```sh
bun test apps/web/src/lib/note-import packages/shared/src/note-import tests/note-import.integration.test.mjs tests/markdown-export-import.integration.test.mjs apps/web/src/components/attachments/docx-preview-source.test.mjs apps/web/src/components/attachments/docx-preview-html.test.mjs
bun test packages/shared/src/i18n apps/web/src/i18n
bun run lint
bun run typecheck
bun run typecheck:mobile
bun run build:web
git diff --check
```

Sanitized screenshots, samples and logs are local to `output/2026-12-13-docx-import/` in the worktree. Each client has `report.json`, `blocked.png`, `preflight.png` and `reopened.png`. A missing or locked test keychain triggered system prompts during earlier attempts. The final desktop run checked the default keychain, search list and unlock status before both launches. No new prompts appeared during that run. Application security logic was unchanged.

**Separate editor issue**　An ordinary note starting with the paragraphs `---`, `tags: [important]` and `---` shows an extra properties panel when reopened after a rich-text edit. The body remains intact and no tags are added. The baseline `docToMarkdown` and `resolveMemoContentDoc` reproduce this independently. This change escapes literal input at import time and leaves subsequent shared editor serialization unchanged.

## URL fidelity review

A paragraph without images could display extra backslashes in `https://example.org/file_name?a=1&b=2#part` because automatic links retained Markdown escapes. The converter now keeps HTTP, HTTPS, FTP and www URLs as literal text when they contain escapes, an escaped ampersand or an adjacent image. Ordinary URLs retain their automatic link behavior.

Regression coverage includes split runs, tables, underscores, fragments, query parameters and reopening after edits. A synthetic DOCX imported through the real local API with SQLite and attachment storage retained the URL after editing and fetching the note by ID. All 202 import and preview tests, lint on changed files, type checking and diff checks passed. Additional evidence is in `output/2026-12-13-docx-import/review/`. Firefox and Electron screenshots above predate this fix. An ordinary note containing only `---` can reopen as a horizontal rule after saving through the shared editor. This was reproduced separately and shared serialization was left unchanged.

### End-to-end verification after the URL fix

Firefox 153.0 in an isolated Linux container and the macOS Electron 44.10.2 development build used separate profiles on the worktree with the URL fix. Each client selected a different destination notebook through Personal Center → Backup and Import → Word. Local D1 was at migration `0115`. Both clients passed the following checks.

- A batch containing one valid document, one truncated document and one document with a missing image showed two errors and disabled confirmation. The destination stayed empty and neither client sent a write request.
- Preflight for the valid batch listed five notes and four attachments and warned about an external image. Upload progress was visible after confirmation. Each document produced one note. Heading levels 1–3, 3 × 3 tables and five references to four image resources matched the samples. The pages made no requests to the sample URLs and the local probe received no requests.
- On each client, edits to three note bodies and temperature cells in two of those notes survived saving, process exit, restart and reopening all five notes. The paragraph URL `https://example.org/file_name?a=1&b=2#part` and the table URL `www.example.org/a_b#part`, split across Word text runs, matched the original text without extra backslashes. Images adjacent to URLs and repeated image references remained visible. A separate read-only check of local D1 and R2 confirmed the verified content of all ten notes and matched the SHA-256 hashes of all eight stored resources to the original DOCX images and API downloads.

An additional check halted the first desktop attempt before launch when `useLockInterval` returned 0. A separate temporary keychain confirmed lock on sleep and a timeout of 1,800 seconds. Both desktop launches checked that the temporary keychain was the only configured path, verified the lock settings and confirmed it was unlocked. No system prompts appeared during this run. Both clients exited normally. This pass covered the two clients above and excluded packaged releases and other platforms.

Local evidence is in `output/2026-12-13-docx-import/review/e2e/`. Both `web/` and `electron/` contain `report.json`, `run.log` and 15 sanitized screenshots. Each `07-reopened-2.png` shows both URLs, the image and the edits together. Synthetic documents are in `samples/`, storage checks are in `storage.json` and evidence hashes are in `CHECKSUMS.sha256`.

## Upstream integration

Integrate `28ebe64d` without changing scope. Check row note compatibility, rerun targeted tests, type checks and the Web build, and track existing upstream CI failures separately.

All 226 import, preview and localization tests passed. The import implementation is unchanged. Lint on changed files, type checking and the Web build passed. Desktop UI evidence predates this integration.
