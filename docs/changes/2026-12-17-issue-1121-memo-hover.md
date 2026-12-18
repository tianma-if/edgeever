# #1121 Note list hover cursor

At desktop widths the grab cursor suggests that notes can be reordered. Use the default arrow only on ordinary MemoCard button hover. Keep pressed feedback and notebook drops. Dragging may be less discoverable. Restore the previous cursor class to roll back. Leave sorting, handlers, data and other platform implementations unchanged.

In isolated Chromium and macOS Electron, compare computed hover styles before and after, check pressed feedback and click selection, drag to another notebook and reopen to verify membership. Compare modifier selection, menus, read-only shares and trash.

## Results

In Chromium 151 and the macOS Electron 44.10.2 development app, removing `lg:cursor-grab` changed the computed cursor from `grab` to `default`. Pressing still showed `grabbing` and holding Command showed `copy`. Before and after the change, both clients selected notes, opened action menus and moved notes by dragging. The API and reopened notes after reload confirmed the destination. Read-only and trash cards retained the default cursor and disabled dragging. Read-only cards had no menu. Selection controls and restoring from trash also passed after the change.

`bun run typecheck` and 20 tests for the note list, virtualization and selection passed. Packaged builds and other browsers were not tested.
