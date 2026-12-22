# Extension bookmarks (#1187)

Full clips include unwanted text and images when users only need a link. Add a popup action that uses the active HTTP(S) tab title as the memo title and only the link as its body. Apply web-clip and bookmark tags and reuse notebook selection and post-save notebook and tag editing. Let users choose the primary action in settings. Existing settings default to clip. Update Chinese, English, Japanese and Polish.

Limit changes to the extension. Bookmarks skip extraction and image archival. Keep permissions, menus, shortcuts and server behavior unchanged. Risks include unintended primary actions, overflowing labels and saving the wrong page. Revert the extension changes to roll back, retaining saved notes.

## Acceptance

Check settings persistence, titles and links, restricted pages and four locales. Save a public page from the popup against an isolated instance, edit notebook and tags, close the source and reopen in Web to verify content. Check full, region and platform clips and compare screenshots at matching sizes.

## Initial checks

- All 578 tests passed in `bun run test:extension`. The commands `bun run typecheck`, `bun run build:web`, `bun run build:extension` and `bun run build:extension:firefox` passed.
- Chromium used an isolated local instance and a temporary extension copy with test sites preauthorized. The real popup kept clipping primary for old settings, promoted bookmarks after changing settings and disabled actions on internal pages. After saving Example Domain, changing the notebook and tags and closing the source, Web showed the title and link with query and fragment intact. A Hacker News bookmark contained only its title and URL. Whole-page, selected text, area and Hacker News clips retained their content.
- Compared popup screenshots at 340 × 450 and settings at 1100 × 760. The extra row keeps the primary action distinct. English, Japanese and Polish strings loaded separately in test copies wrapped legibly. OS locale switching remains untested.

## First permission prompt

In a fresh Chrome profile, configure the instance and token and save a bookmark from the toolbar. Chrome closes the popup during the permission prompt. The original popup waits for permission before dispatching the save, so allowing access creates no memo. Firefox keeps the popup open.

Move Chrome bookmark execution to the background so it survives popup closure. Keep the source tab and instance from the click, write once after approval and reuse save feedback and organization controls. Denial and dismissal must leave no write or pending task. Limit the fix to bookmarks and keep permissions, page, selection, platform and server behavior unchanged. Risks include duplicate memos or a wrong page or instance. Revert the extension changes to roll back.

Use unmodified permissions and fresh Google Chrome and Firefox profiles. Test toolbar saves on live public pages with approval, denial, dismissal and existing access. Check permission changes and write counts. Close the source, reopen from the Web list, compare title, link text and href, inspect feedback, buttons and editor screenshots, and check old settings and other clipping modes.

## First permission results

Google Chrome 159.0.8154.113 and Firefox 162.0.2 loaded unmodified builds without prior access to the test sites. The Chrome service worker requests permission on receipt of the popup message while reading the tab and settings. Firefox requests permission in the click handler. Only local instance access was added.

- Each first approval and each save with existing access created one bookmark. Denial and dismissal created none. After navigating and approving a new request, only the new URL was saved. Old settings kept clipping primary, and the bookmark preference persisted. Chrome with access retained page, selected text, region and Hacker News capture.
- Chrome showed a success message and an organize action on the source page after first approval. Changing the notebook and tags through that action worked. Firefox showed success and the editor in the popup. After closing the IANA and W3C sources and reopening from the Web list, the editor titles, link text and href matched, including query and fragment.
- Individually reviewed toolbar, permission, save and reopen screenshots. Actions and status were clear. The list abbreviated long titles while the wide editor displayed the full titles and links. First-time permission handling for other clip modes was outside this fix.
