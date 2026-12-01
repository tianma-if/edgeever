# Discourse topic clipping (#929)

Generic page extraction can retain only one article and lose other posts in the same topic. Recognize Discourse topics in the existing page capture flow and save readable mounted posts with their numbers, authors, bodies and images. When virtual scrolling unmounts the first post, save the remaining mounted posts and state the scope in the note. Keep explicit selection capture on its existing path.

Use topic DOM and metadata across domains. Reuse Markdown conversion, image archival and note creation without new permissions, background fetching or automatic scrolling. The main risks are false positives and duplicate posts. Revert the adapter and its integration to roll back.

Verify custom domains and subpaths, original posts and replies, sparse windows without the first post, duplicate numbers, hidden content, image resource rewriting and non-topic pages. Check the DOM of a public Discourse topic.

## Verification

Both toolbar regression cases identified the topic as a generic page before the change. The extension suite, extension TypeScript check and Chromium and Firefox builds pass. The built script captured #1 and #2 on [Discourse Meta](https://meta.discourse.org/t/newbie-to-discourse/213342) and all six mounted posts (#1 and #3–#7) on [Linux.do](https://linux.do/t/topic/3208166). Note creation and image rewriting were verified against a mocked instance API. Live-site checks covered extraction.
