import { strict as assert } from "node:assert";
import { mock } from "bun:test";
import { act, createElement } from "react";
import { parseHTML } from "linkedom";
import { createHtmlDocument, parseHtmlDocument, serializeHtmlDocument } from "@edgeever/shared";
import { useHtmlDrafts } from "../hooks/useHtmlDrafts";
import { MEMO_ID_REMAPPED_EVENT, MEMO_SYNC_ACKNOWLEDGED_EVENT } from "../lib/sync-events";

const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");

let source, titleInput, metadata, flush, finish, lastUpdate;
const t = key => key;
mock.module("react-i18next", () => ({ useTranslation: () => ({ t }) }));
mock.module("./ThemeProvider", () => ({ useAppearanceTheme: () => ({ resolvedTheme: "light" }) }));
mock.module("./editor/EditorPaneChrome", () => ({ IconTooltip: ({ children }) => children }));
mock.module("./HtmlDocumentFrame", () => ({ HtmlDocumentFrame: () => null }));
mock.module("./HtmlSourceEditor", () => ({ HtmlSourceEditor: props => { source = props; return null; } }));
mock.module("./MemoTitleInput", () => ({ MemoTitleInput: props => { titleInput = props; return null; } }));
mock.module("./MemoEditorTopRowLeading", () => ({ MemoEditorFocusModeButton: () => null, MemoEditorTopRowLeading: ({ titleInput }) => titleInput }));
mock.module("./MemoEditorMetadataRow", () => ({ MemoEditorMetadataRow: props => { metadata = props; return null; } }));
mock.module("./dialogs/ShareMemoDialog", () => ({ ShareMemoDialog: () => null }));
const { default: Pane } = await import("./HtmlEditorPane");

const root = createRoot(document.getElementById("root"));
const repository = {
  updateMemo: (current, input) => new Promise((resolve, reject) => {
    lastUpdate = { currentRevision: current.revision, expectedRevision: input.expectedRevision, expectedContentHash: input.expectedContentHash };
    finish = error => error ? reject(error) : resolve({ memo: { ...current, ...input, revision: current.revision + 1 } });
  }),
};
let memo = {
  id: "local_one", title: "First", tags: [], revision: 0,
  contentMarkdown: serializeHtmlDocument(createHtmlDocument("<p>initial</p>")),
};
const register = save => { flush = save; };
const onSaved = async saved => { memo = saved; render(); };
function Workspace({ active, scope }) {
  const drafts = useHtmlDrafts(scope);
  return active && createElement(Pane, {
    key: scope + memo.id, drafts, memo, repository, notebooks: [], readOnly: false,
    onSaved, onRegisterPendingSave: register,
  });
}
function render(active = true, scope = "personal") {
  root.render(createElement(Workspace, { active, scope }));
}
const edit = () => act(async () => {
  [...document.querySelectorAll("button")].find(btn => btn.textContent.includes("html.editSource")).click();
});
const status = () => document.querySelector("[role=status]").textContent;
const warns = () => {
  const event = new window.Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
await act(async () => render());
await edit();
await act(async () => source.onChange("<p>A</p>"));
await act(async () => render(false));
assert.ok(warns());
window.dispatchEvent(new window.CustomEvent(MEMO_ID_REMAPPED_EVENT, { detail: new Map([[memo.id, "local_two"]]) }));
memo = { ...memo, id: "local_two" };
await act(async () => render());
assert.equal(source.value, "<p>A</p>");
assert.equal(status(), "html.unsaved");

let pending;
await act(async () => { pending = flush(); });
assert.equal(status(), "html.saving");
await act(async () => {
  source.onChange("<p>B</p>");
  titleInput.onValueChange("Second");
  metadata.onTagsChange("fresh");
});
await act(async () => { finish(); assert.equal(await pending, false); });
assert.equal(parseHtmlDocument(memo.contentMarkdown).html, "<p>A</p>");
assert.equal(source.value, "<p>B</p>");
assert.equal(titleInput.value, "Second");
assert.equal(metadata.tagsText, "fresh");
assert.equal(status(), "html.unsaved");
await act(async () => { pending = flush(); finish(new Error("Offline")); assert.equal(await pending, false); });
assert.equal(status(), "html.unsaved");
assert.ok(warns());
await act(async () => { pending = flush(); finish(); assert.equal(await pending, true); });
assert.equal(status(), "html.saved");
assert.equal(parseHtmlDocument(memo.contentMarkdown).html, "<p>B</p>");
assert.equal(memo.title, "Second");
assert.deepEqual(memo.tags, ["fresh"]);
assert.ok(!warns());

await edit();
await act(async () => source.onChange("<p>C</p>"));
assert.equal(status(), "html.unsaved");
await act(async () => { pending = flush(); });
assert.equal(status(), "html.saving");
await act(async () => { finish(); assert.equal(await pending, true); });
assert.equal(status(), "html.saved");

const ackMemo = { ...memo, revision: memo.revision + 1, contentHash: "f".repeat(64), updatedAt: new Date().toISOString() };
await edit();
await act(async () => source.onChange("<p>D</p>"));
await act(async () => {
  window.dispatchEvent(new window.CustomEvent(MEMO_SYNC_ACKNOWLEDGED_EVENT, { detail: ackMemo }));
});
assert.equal(status(), "html.unsaved");
assert.equal(source.value, "<p>D</p>");
await act(async () => { pending = flush(); });
assert.equal(status(), "html.saving");
assert.equal(lastUpdate.expectedRevision, ackMemo.revision);
assert.equal(lastUpdate.expectedContentHash, ackMemo.contentHash);
await act(async () => { finish(); assert.equal(await pending, true); });
assert.equal(status(), "html.saved");

await edit();
await act(async () => source.onChange(""));
await act(async () => { assert.equal(await flush(), false); });
assert.equal(status(), "html.unsaved");
await act(async () => source.onChange("<p>not yet saved</p>"));
await act(async () => render(false));
memo = { ...memo, contentMarkdown: serializeHtmlDocument(createHtmlDocument("<p>remote edit</p>")) };
window.confirm = () => false;
await act(async () => render());
await act(async () => { assert.equal(await flush(), false); });
assert.equal(source.value, "<p>not yet saved</p>");
assert.equal(parseHtmlDocument(memo.contentMarkdown).html, "<p>remote edit</p>");
await act(async () => render(true, "other"));
assert.equal(status(), "html.saved");
assert.ok(!warns());
await act(async () => root.unmount());
