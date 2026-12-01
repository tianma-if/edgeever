# Discourse topic clipping (#929)

Generic page extraction can retain only one article and lose other posts in the same topic. Recognize Discourse topics in the existing page capture flow and save readable mounted posts with their numbers, authors, bodies and images. When virtual scrolling unmounts the first post, save the remaining mounted posts and state the scope in the note. Keep explicit selection capture on its existing path.

Use topic DOM and metadata across domains. Reuse Markdown conversion, image archival and note creation without new permissions, background fetching or automatic scrolling. The main risks are false positives and duplicate posts. Revert the adapter and its integration to roll back.

Verify custom domains and subpaths, original posts and replies, sparse windows without the first post, duplicate numbers, hidden content, image resource rewriting and non-topic pages. Check the DOM of a public Discourse topic.

Discourse displays quote avatars and emoji inline. Converting them to Markdown images expands them across the editor. Omit avatars and use the supplied character or name for emoji while preserving quote text and authored illustrations. Identify these elements by their Discourse classes so small content images are still archived. Compare the same posts in source and editor screenshots.

## Verification

Both toolbar regression cases identified the topic as a generic page before the change. The extension suite, extension TypeScript check and Chromium and Firefox builds pass. The built script captured #1 and #2 on [Discourse Meta](https://meta.discourse.org/t/newbie-to-discourse/213342) and all six mounted posts (#1 and #3–#7) on [Linux.do](https://linux.do/t/topic/3208166).

The regression reproduced avatars and emoji being converted to Markdown images. After the fix, the topic with an avatar, custom emoji and a 16-pixel illustration uploads only the illustration and rewrites its URL. All 550 extension tests, extension TypeScript checks and Chromium and Firefox builds passed.

Saved both topics again through the Chrome for Testing extension popup to an isolated SQLite instance. Reopened them in the web editor in ego lite. The Linux.do note contains #1 and #3–#10, including the titles, links and excerpts of both quoted cards in the opening post. Discourse Meta retains #1 and #2, with the custom emoji represented inline as `:discourse:` in the reply. Neither note references an avatar or emoji image.

| Passage | Source | Saved note |
| --- | --- | --- |
| FAQ quote in the first Linux.do post | [Original](evidence/2026-12-02-discourse-clip/linuxdo-source.png) | [Editor](evidence/2026-12-02-discourse-clip/linuxdo-replies.png) |
| Greeting and quote in Discourse Meta post 2 | [Original](evidence/2026-12-02-discourse-clip/meta-source.png) | [Editor](evidence/2026-12-02-discourse-clip/meta-note.png) |
