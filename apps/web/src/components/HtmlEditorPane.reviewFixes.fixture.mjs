import { strict as assert } from "node:assert";
import { mock } from "bun:test";
import { act, createElement } from "react";
import { parseHTML } from "linkedom";
import { DEFAULT_MEMO_TITLE, createHtmlDocument, parseHtmlDocument, serializeHtmlDocument } from "@edgeever/shared";
import { deleteHtmlDraftsForNotebooks, useHtmlDrafts } from "../hooks/useHtmlDrafts";
import { withRepositoryMutationEvents } from "../lib/repository-events";
import { MEMO_ID_REMAPPED_EVENT, MEMO_SYNC_ACKNOWLEDGED_EVENT, notifyNotebookIdRemapped } from "../lib/sync-events";

const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
Object.assign(globalThis, { window, document: window.document, CustomEvent: window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");

let source, titleInput, metadata, flush;
let drafts, menu, historyDialog;
mock.module("./MemoEditorHeaderActions", () => ({ MemoEditorHeaderActions: props => { menu = props.moreMenuItems; return null; } }));
mock.module("./dialogs/RevisionHistoryDialog", () => ({ RevisionHistoryDialog: props => { historyDialog = props; return null; } }));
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
const { api } = await import("../lib/api");

const root = createRoot(document.getElementById("root"));
let memo;
let scope = "review-fixes-1";
let active = true;
let repository;
let readOnly = false;
let finishUpdate;
let savedCalls = [];
let lastUpdate;

const makeMemo = (id, extra = {}) => ({
  id,
  title: "Title",
  tags: [],
  revision: 0,
  contentHash: "hash-0",
  contentMarkdown: serializeHtmlDocument(createHtmlDocument("<p>initial</p>")),
  updatedAt: "2026-01-01T00:00:00.000Z",
  notebookId: "nb-1",
  isDeleted: false,
  ...extra,
});

const installRepository = () => {
  lastUpdate = null;
  savedCalls = [];
  repository = {
    updateMemo: (current, input) => new Promise((resolve, reject) => {
      lastUpdate = {
        expectedRevision: input.expectedRevision,
        expectedContentHash: input.expectedContentHash,
        editSessionId: input.editSessionId,
        currentId: current.id,
        notebookId: current.notebookId,
      };
      finishUpdate = error => error ? reject(error) : resolve({
        memo: { ...current, ...input, revision: current.revision + 1, updatedAt: new Date().toISOString() },
      });
    }),
  };
};

function Workspace() {
  drafts = useHtmlDrafts(scope);
  if (!active) return null;
  return createElement(Pane, {
    key: `${scope}:${memo.id}`,
    drafts,
    memo,
    notebooks: [],
    repository: withRepositoryMutationEvents(repository, scope),
    onOpenExecutionCenter: () => {},
    readOnly,
    onSaved: async saved => { savedCalls.push(saved); memo = saved; render(); },
    onRegisterPendingSave: save => { flush = save; },
  });
}
const render = () => root.render(createElement(Workspace));
const tick = async (count = 8) => {
  await act(async () => {
    for (let index = 0; index < count; index += 1) await Promise.resolve();
  });
};
const status = () => document.querySelector("[role=status]").textContent;
const warns = () => {
  const event = new window.Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
const edit = async () => act(async () => {
  [...document.querySelectorAll("button")].find(btn => btn.textContent.includes("html.editSource")).click();
});
const unmountPane = async () => { await act(async () => { active = false; render(); }); };
const mountPane = async () => { await act(async () => { active = true; render(); }); await tick(); };

// --- 1. A save that succeeds after the pane unmounted still clears its draft.
installRepository();
memo = makeMemo("local_unmount_1");
scope = "review-fixes-unmount";
await mountPane();
await edit();
await act(async () => source.onChange("<p>A</p>"));
assert.equal(status(), "html.unsaved");
let pendingSave;
await act(async () => { pendingSave = flush(); });
await unmountPane();
await act(async () => { finishUpdate(); assert.equal(await pendingSave, false); });
await tick();
assert.equal(warns(), false, "the exact snapshot saved while unmounted must not leave a draft behind");
await mountPane();
assert.equal(status(), "html.saved", "reopening the note is clean, not an unsaved source draft");
assert.equal(parseHtmlDocument(memo.contentMarkdown).html, "<p>A</p>");

// --- 2. Editing during the in-flight save keeps the newer draft (even when unmounted).
await edit();
await act(async () => source.onChange("<p>B</p>"));
await act(async () => { pendingSave = flush(); });
await act(async () => source.onChange("<p>B2</p>"));
await unmountPane();
await act(async () => { finishUpdate(); assert.equal(await pendingSave, false); });
await tick();
assert.equal(warns(), true, "a newer edit made during the save must remain a draft");
await mountPane();
assert.equal(source.value, "<p>B2</p>");
assert.equal(status(), "html.unsaved");

// Save the newer draft normally, to return to a clean state.
await act(async () => { pendingSave = flush(); });
await act(async () => { finishUpdate(); assert.equal(await pendingSave, true); });
assert.equal(status(), "html.saved");
assert.equal(warns(), false);

// --- 3. In-flight save during a local-to-remote id remap must use the moved draft and the new id.
installRepository();
memo = makeMemo("local_remap_1");
scope = "review-fixes-remap";
await mountPane();
await edit();
await act(async () => source.onChange("<p>R</p>"));
await act(async () => { pendingSave = flush(); });
assert.equal(lastUpdate.expectedRevision, 0);
await act(async () => {
  window.dispatchEvent(new window.CustomEvent(MEMO_ID_REMAPPED_EVENT, {
    detail: new Map([["local_remap_1", "remote_remap_1"]]),
  }));
});
await act(async () => { finishUpdate(); assert.equal(await pendingSave, true); });
await tick();
assert.equal(savedCalls.length, 1);
assert.equal(savedCalls[0].id, "remote_remap_1", "onSaved must carry the remapped durable id");
assert.equal(memo.id, "remote_remap_1");
assert.equal(warns(), false, "the migrated draft must be consumed by the save, not left behind");
assert.equal(parseHtmlDocument(memo.contentMarkdown).html, "<p>R</p>");

// --- 4. A newer sync ack that lands during updateMemo must not be rolled back by the earlier save result.
installRepository();
memo = makeMemo("local_ack_1", { revision: 4, contentHash: "hash-4" });
scope = "review-fixes-ack";
await mountPane();
await edit();
await act(async () => source.onChange("<p>K</p>"));
await act(async () => { pendingSave = flush(); });
assert.equal(lastUpdate.expectedRevision, 4);
const ackMemo = { ...memo, revision: 9, contentHash: "hash-9", updatedAt: "2026-01-02T00:00:00.000Z" };
await act(async () => {
  window.dispatchEvent(new window.CustomEvent(MEMO_SYNC_ACKNOWLEDGED_EVENT, { detail: ackMemo }));
});
await act(async () => { finishUpdate(); assert.equal(await pendingSave, true); });
await tick();
assert.equal(savedCalls.length, 1);
assert.equal(savedCalls[0].revision, 9, "saved memo must retain the newer acknowledged revision");
assert.equal(savedCalls[0].contentHash, "hash-9");
assert.equal(parseHtmlDocument(savedCalls[0].contentMarkdown).html, "<p>K</p>", "the saved content must not be lost");
assert.equal(memo.revision, 9);
await edit();
await act(async () => source.onChange("<p>K2</p>"));
await act(async () => { pendingSave = flush(); });
assert.equal(lastUpdate.expectedRevision, 9, "the next save must use the retained newer revision");
assert.equal(lastUpdate.expectedContentHash, "hash-9");
await act(async () => { finishUpdate(); assert.equal(await pendingSave, true); });
assert.equal(status(), "html.saved");

// --- 5. Server-normalized title/tags compare as equal; a real change still confirms.
let confirmCalls = 0;
let confirmAnswer = false;
window.confirm = () => { confirmCalls += 1; return confirmAnswer; };

installRepository();
memo = makeMemo("local_norm_1", {
  title: "",
  tags: ["alpha", "alpha", " beta "],
  revision: 2,
  contentHash: "hash-2",
});
scope = "review-fixes-norm";
await mountPane();
await edit();
await act(async () => source.onChange("<p>N</p>"));
// A sync normalized the stored title/tags after this draft's base snapshot was taken.
const normalizedAck = {
  ...memo,
  title: DEFAULT_MEMO_TITLE,
  tags: ["alpha", "beta"],
  revision: 3,
  contentHash: "hash-3",
  updatedAt: "2026-01-03T00:00:00.000Z",
};
await act(async () => {
  window.dispatchEvent(new window.CustomEvent(MEMO_SYNC_ACKNOWLEDGED_EVENT, { detail: normalizedAck }));
});
memo = normalizedAck;
await act(async () => render());
confirmCalls = 0;
await act(async () => { pendingSave = flush(); });
assert.equal(confirmCalls, 0, "default title and duplicate/blank tags are not a remote modification");
assert.equal(lastUpdate.expectedRevision, 3);
await act(async () => { finishUpdate(); assert.equal(await pendingSave, true); });
assert.equal(status(), "html.saved");

// A real remote tag change still needs confirmation.
await act(async () => source.onChange("<p>N</p>"));
await unmountPane();
memo = { ...memo, tags: ["alpha", "beta", "gamma"] };
await mountPane();
confirmAnswer = false;
confirmCalls = 0;
await act(async () => { assert.equal(await flush(), false); });
assert.equal(confirmCalls, 1, "a real remote tag change still asks for confirmation");
confirmAnswer = true;
await act(async () => { pendingSave = flush(); });
await act(async () => { finishUpdate(); assert.equal(await pendingSave, true); });
assert.equal(status(), "html.saved");

// A real remote content change still needs confirmation.
await edit();
await act(async () => source.onChange("<p>N2</p>"));
await unmountPane();
memo = { ...memo, contentMarkdown: serializeHtmlDocument(createHtmlDocument("<p>remote change</p>")) };
await mountPane();
confirmAnswer = false;
confirmCalls = 0;
await act(async () => { assert.equal(await flush(), false); });
assert.equal(confirmCalls, 1, "a real remote content change still asks for confirmation");
confirmAnswer = true;
await act(async () => { pendingSave = flush(); });
await act(async () => { finishUpdate(); assert.equal(await pendingSave, true); });

// --- 6. A failed edit-session creation is retryable on demand, single-flight and succeeds.
let sessionCalls = 0;
let sessionQueue = [];
api.createMemoEditSession = () => new Promise((resolve, reject) => {
  sessionCalls += 1;
  sessionQueue.push({ resolve, reject });
});
installRepository();
memo = makeMemo("remote_session_1", { revision: 1, contentHash: "hash-s1" });
scope = "review-fixes-session";
await mountPane();
assert.equal(sessionCalls, 1, "mount requests an edit session once");
await act(async () => { sessionQueue.shift().reject(new Error("network down")); });
await tick();
assert.ok(document.body.textContent.includes("html.sessionError"), "first failure shows the session error");
const saveButton = () => [...document.querySelectorAll("button")].find(btn => btn.getAttribute("aria-label") === "html.save");
await edit();
await act(async () => source.onChange("<p>S</p>"));
assert.equal(saveButton().hasAttribute("disabled"), false, "after a session failure the dirty save button can retry");
let secondSave;
await act(async () => {
  pendingSave = flush();
  secondSave = flush();
});
assert.equal(sessionCalls, 2, "the retry is single-flight: both saves share one request");
await act(async () => {
  sessionQueue.shift().resolve({ editSession: { id: "edit-session-2", memoId: "remote_session_1", baseRevision: 1, baseContentHash: "hash-s1" } });
});
await tick();
assert.equal(await secondSave, false, "a concurrent save must not start a second update");
assert.equal(lastUpdate.editSessionId, "edit-session-2");
assert.equal(sessionCalls, 2, "the successful retry is the only request for this revision");
await act(async () => { finishUpdate(); assert.equal(await pendingSave, true); });
await tick();
assert.equal(status(), "html.saved");
assert.equal(sessionCalls, 3, "the saved revision requests a fresh session exactly once");

// Read-only panes never request a session.
const beforeReadOnly = sessionCalls;
readOnly = true;
await mountPane();
assert.equal(sessionCalls, beforeReadOnly);
readOnly = false;

// Exercise actual key changes while the old repository promise is unresolved.
api.createMemoEditSession = async id => ({ editSession: { id: "sess", memoId: id } });
const outcomes = {};
for (const kind of ["reopen", "remap", "unmountedRemap", "continueAfterRemap"]) {
  installRepository();
  scope = kind;
  memo = makeMemo("local_" + kind);
  await mountPane();
  await edit();
  await act(async () => source.onChange("<p>A</p>"));
  await act(async () => { pendingSave = flush(); });
  if (kind === "reopen" || kind === "unmountedRemap") await unmountPane();
  if (kind !== "reopen") await act(async () => {
    window.dispatchEvent(new window.CustomEvent(MEMO_ID_REMAPPED_EVENT, {
      detail: new Map([[memo.id, "memo_durable"]]),
    }));
    memo = { ...memo, id: "memo_durable" };
    render();
  });
  if (kind === "reopen") await mountPane();
  if (active) {
    assert.equal(status(), "html.saving");
    assert.equal(await flush(), false, "the new pane cannot start a duplicate write");
  }
  if (kind === "continueAfterRemap") await act(async () => source.onChange("<p>B</p>"));
  await act(async () => { finishUpdate(); await pendingSave; });
  await tick();
  outcomes[kind] = [savedCalls[0]?.id, warns(), active ? status() : null];
  if (active && kind !== "continueAfterRemap") {
    await act(async () => { assert.equal(await flush(), true, "navigation can proceed after the old save"); });
  }
  if (kind === "continueAfterRemap") {
    assert.equal(source.value, "<p>B</p>");
    await act(async () => { pendingSave = flush(); });
    outcomes.nextRevision = lastUpdate.expectedRevision;
    await act(async () => { finishUpdate(); await pendingSave; });
  }
  await unmountPane();
}

for (const kind of ["picker", "list", "notebookRemap"]) {
  scope = kind;
  installRepository();
  memo = makeMemo("local_" + kind);
  let resolveMove;
  repository.moveMemos = () => new Promise(resolve => { resolveMove = resolve; });
  repository.getMemo = async () => ({ memo: { ...memo, notebookId: "nb-2" } });
  await mountPane();
  await edit();
  if (kind === "picker") await act(async () => metadata.onNotebookChange("nb-2"));
  await act(async () => source.onChange("<p>moved draft</p>"));
  await act(async () => {
    if (kind === "picker") resolveMove({ moved: 1, movedMemoIds: [memo.id] });
    if (kind === "list") {
      const moving = withRepositoryMutationEvents(repository, scope).moveMemos({ memoIds: [memo.id], notebookId: "nb-2" });
      resolveMove({ moved: 1, movedMemoIds: [memo.id] });
      await moving;
    }
    if (kind === "notebookRemap") notifyNotebookIdRemapped("nb-1", "nb-2");
    memo = { ...memo, notebookId: "nb-2" };
    render();
  });
  await tick();
  outcomes[kind] = [drafts.get(memo.id).base.notebookId, metadata.selectedNotebookId];
  if (kind === "list") {
    await act(async () => { pendingSave = flush(); });
    outcomes.savedNotebook = lastUpdate.notebookId;
    await act(async () => { finishUpdate(); await pendingSave; });
  } else {
    await unmountPane();
    deleteHtmlDraftsForNotebooks(drafts, new Set(["nb-1"]));
    outcomes[kind].push(warns());
  }
}

// A restored snapshot or a replacement draft invalidates the waiting save.
for (const kind of ["restored", "replaced"]) {
  let resolveSession;
  api.createMemoEditSession = () => new Promise(resolve => { resolveSession = resolve; });
  installRepository();
  scope = kind;
  memo = makeMemo("memo_" + kind);
  await mountPane();
  await edit();
  await act(async () => source.onChange("<p>obsolete</p>"));
  await act(async () => { pendingSave = flush(); });
  if (kind === "restored") {
    const history = menu.props.children.find(child => child?.props?.children?.includes?.("editor.versionHistory"));
    await act(async () => history.props.onClick());
    const restored = makeMemo(memo.id, { contentMarkdown: serializeHtmlDocument(createHtmlDocument("<p>restored</p>")) });
    await act(async () => historyDialog.onRestored(restored));
  } else {
    await act(async () => source.onChange("<p>newer</p>"));
  }
  await act(async () => resolveSession({ editSession: { id: "session", memoId: memo.id } }));
  await act(async () => { if (lastUpdate) finishUpdate(); assert.equal(await pendingSave, false); });
  outcomes[kind] = [Boolean(lastUpdate), warns(), source.value, parseHtmlDocument(memo.contentMarkdown).html];
}
assert.deepEqual(outcomes, {
  reopen: ["local_reopen", false, "html.saved"],
  remap: ["memo_durable", false, "html.saved"],
  unmountedRemap: ["memo_durable", false, null],
  continueAfterRemap: ["memo_durable", true, "html.unsaved"],
  nextRevision: 1,
  picker: ["nb-2", "nb-2", true],
  list: ["nb-2", "nb-2"],
  savedNotebook: "nb-2",
  notebookRemap: ["nb-2", "nb-2", true],
  restored: [false, false, "<p>restored</p>", "<p>restored</p>"],
  replaced: [false, true, "<p>newer</p>", "<p>initial</p>"],
});
await act(async () => root.unmount());
console.log("html review fixes fixture passed");
