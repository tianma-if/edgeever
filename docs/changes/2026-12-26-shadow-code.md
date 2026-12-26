# Open Shadow DOM code in generic full-page clips

At ad0831a1b the popup injects capture.ts via the background script. Deep cloning misses component code, while expanding every component can drop Lit paragraphs and slow down long pages. In the generic prepareDocumentForExtraction candidate copy only, identify open components with visible pre blocks. Keep prose, slots and code in composed order and omit hidden branches and controls. Keep Readability, Domino and Markdown conversion. Leave the source page, dependencies, permissions, tables, closed roots, unloaded content, selections, regions and dedicated extractors unchanged.

Risks include missing prose, duplication and added latency. Remove the copy enhancement call and module to roll back. Browser regression covers nesting, named and default slots, mixed prose, hidden languages, copy buttons, blank lines, indentation and backticks. Compare Chrome and Firefox extension saves on Chinese MDN Array, Lit Shadow DOM and Chinese Python itertools. Close the source and reopen from the local Web list to check order, content and presentation. Compare capture times and recount live MDN examples against the historical 47.

## Initial verification

Follow assignedSlot, parent elements and open-root hosts from each pre to identify affected components. Write only to the inert copy and retain recognizable language classes. A failing case demonstrated that light DOM order lost an outer prose link when an example was passed through a slot. Run `bun run test:e2e --project=chromium extension-shadow-code.spec.ts` to verify the fix, source stability and slot and code order. All 585 extension tests, type checks and Chrome and Firefox extension builds passed.

In isolated profiles, click the full-page action in the extension popup, save locally, close the source and open the note from the Web list. In both browsers MDN went from 2 to 49 blocks. The 47 additions matched the live examples in order with prior prose retained. Lit kept 13 blocks and Python kept 29 with unchanged bodies. Chrome capture-only medians across six alternating rounds excluding warmup were 22.8 → 25.1, 11.8 → 11.6 and 57.3 → 55.8 ms respectively. Examples awaiting rendering, CSS clipping and overlapping elements were not verified.

## Review scope

Chromium reproduced a language allowlist affecting ordinary code, text from slots under hidden ancestors, and transparent code fragments. Limit language annotations to generated code, check composed ancestors and cover copy controls, language switches, ordinary code, blank lines and indentation. Compare with a page without open roots and repeat live saves and reopening in both browsers. Risks are omissions, duplication and latency. Reverse the review delta to roll back.

The language switch also exposed indentation before the Markdown fence when a custom host was treated as inline. Use block semantics in the copy and verify the opening column and internal whitespace.

The first code element in a shared pre may be hidden. A visible JS example was labeled Python. Read language and text from the same visible path and verify both states.

## Review results

Removed the document-wide language allowlist. Restore languages only for marked examples in the copy after Readability cleanup. Read visible text and language together, check slot ancestors and emit custom code hosts as blocks. Both Chromium cases, 585 extension tests, type checks and both extension builds passed. Without open roots, main, article and whole-document outputs matched the original.

Repeated saves, source closure and reopening from the Web list in both browsers against ad0831a1b. MDN went from 2 to 49 blocks with all 47 additions in source order and unchanged prior content. Lit kept 13 blocks and Python 29 with unchanged content. Chrome capture medians were 22.4 → 30.9, 20.7 → 17.7 and 62.7 → 60.7 ms respectively. Visibility checks add capture cost on MDN. Firefox was not timed separately.
