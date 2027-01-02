import { mock } from "bun:test";
import assert from "node:assert/strict";

// Inspect the title and menu callbacks without opening a browser portal or
// installing translation hooks into the shared test process.
mock.module("react-i18next", () => ({
  useTranslation: () => ({ t: key => key }),
  initReactI18next: { type: "3rdParty", init() {} },
  Trans: () => null,
}));
const { EditorPaneHeader } = await import("./EditorPaneHeader.tsx");
const { MobileReadingSize } = await import("./MobileReadingSize.tsx");
const { DropdownMenuCheckboxItem } = await import("../ui/dropdown-menu.tsx");

function elements(tree) {
  if (Array.isArray(tree)) return tree.flatMap(elements);
  return tree?.props ? [tree, ...elements(tree.props.children)] : [];
}
const header = props => elements(EditorPaneHeader({
  memo: { id: "one" },
  voiceRecorder: {},
  shortcutSettings: { toggleReadingProtection: { key: "r" } },
  ...props,
}));

let calls = 0;
let ready = true;
const title = header({ onFocusBody: () => { calls++; return ready; } }).find(e => e.props.titleInput).props.titleInput;
function keyDown(key, patch = {}) {
  let consumed = false;
  title.props.onKeyDown({ nativeEvent: {}, key, preventDefault() { consumed = true; }, ...patch });
  return consumed;
}
assert(keyDown("Tab"));
assert(keyDown("Enter"));
assert(!keyDown("Tab", { shiftKey: true }));
assert(!keyDown("Enter", { nativeEvent: { isComposing: true } }));
assert(!keyDown("Enter", { nativeEvent: { keyCode: 229 } }));
assert(!keyDown("Tab", { metaKey: true }));
assert(!keyDown("a"));
assert.equal(calls, 2);
ready = false;
assert(!keyDown("Tab"));
assert.equal(calls, 3);

for (const size of [14, 16, 18, 20]) {
  let next;
  const items = elements(MobileReadingSize({ size, onChange: value => { next = value; } })).filter(e => e.props.onSelect);
  assert.equal(items.length, 2);
  for (const [index, item] of items.entries()) {
    const target = size + (index ? 2 : -2);
    assert.equal(item.props.disabled, target < 14 || target > 20);
    next = undefined;
    let keptOpen = false;
    item.props.onSelect({ preventDefault() { keptOpen = true; } });
    assert(keptOpen);
    assert.equal(next, item.props.disabled ? undefined : target);
  }
}
for (const readOnly of [false, true]) {
  const view = header({ readOnly, isMobileViewport: true, mobileEditingActive: false });
  assert(view.some(e => e.type === MobileReadingSize));
  assert.equal(view.filter(e => e.type === DropdownMenuCheckboxItem).length, readOnly ? 0 : 2);
  assert(!header({ readOnly, isMobileViewport: true, mobileEditingActive: true }).some(e => e.type === MobileReadingSize));
  assert(!header({ readOnly, isMobileViewport: false }).some(e => e.type === MobileReadingSize));
}
