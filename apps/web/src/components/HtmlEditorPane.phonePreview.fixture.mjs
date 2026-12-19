import { strict as assert } from "node:assert";
import { mock } from "bun:test";
import { act, createElement } from "react";
import { parseHTML } from "linkedom";
import { createHtmlDocument, serializeHtmlDocument } from "@edgeever/shared";
import { useHtmlDrafts } from "../hooks/useHtmlDrafts";

const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
const phonePreviewValues = new Map();
Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => phonePreviewValues.get(key) ?? null,
    setItem: (key, value) => phonePreviewValues.set(key, String(value)),
  },
});
const { createRoot } = await import("react-dom/client");

let frameProps;
const t = key => key;
mock.module("react-i18next", () => ({ useTranslation: () => ({ t }) }));
mock.module("./ThemeProvider", () => ({ useAppearanceTheme: () => ({ resolvedTheme: "light" }) }));
mock.module("./editor/EditorPaneChrome", () => ({ IconTooltip: ({ children }) => children }));
mock.module("./HtmlDocumentFrame", () => ({ HtmlDocumentFrame: props => { frameProps = props; return null; } }));
mock.module("./HtmlSourceEditor", () => ({ HtmlSourceEditor: () => null }));
mock.module("./MemoTitleInput", () => ({ MemoTitleInput: () => null }));
mock.module("./MemoEditorTopRowLeading", () => ({ MemoEditorFocusModeButton: () => null, MemoEditorTopRowLeading: ({ titleInput }) => titleInput }));
mock.module("./MemoEditorMetadataRow", () => ({ MemoEditorMetadataRow: () => null }));
mock.module("./dialogs/ShareMemoDialog", () => ({ ShareMemoDialog: () => null }));
const { default: Pane } = await import("./HtmlEditorPane");

const memo = {
  id: "memo_phone_preview",
  notebookId: "nb_phone_preview",
  title: "Phone preview",
  tags: [],
  revision: 0,
  contentMarkdown: serializeHtmlDocument(createHtmlDocument("<p>phone preview</p>")),
};
function Workspace() {
  const drafts = useHtmlDrafts("phone-preview-fixture");
  return createElement(Pane, {
    drafts,
    memo,
    notebooks: [],
    repository: {},
    readOnly: false,
    desktopFocusMode: false,
    onBackToList: () => {},
    onSaved: async () => {},
  });
}

const root = createRoot(document.getElementById("root"));
await act(async () => root.render(createElement(Workspace)));

const toggle = () => [...document.querySelectorAll("button")].find(btn => btn.getAttribute("aria-label") === "editor.phonePreview");
const status = () => document.querySelector("[role=status]").textContent;
assert.ok(toggle());
assert.equal(toggle().getAttribute("aria-pressed"), "false");
assert.equal(frameProps.measurementKey, "desktop");
assert.equal(frameProps.className, "rounded-md ring-0");
assert.equal(document.querySelector('[data-html-phone-preview="true"]'), null);
assert.equal(status(), "html.saved");

await act(async () => toggle().click());
assert.equal(toggle().getAttribute("aria-pressed"), "true");
assert.equal(frameProps.measurementKey, "phone");
assert.equal(frameProps.className, "rounded-[30px] ring-0");
assert.ok(document.querySelector('[data-html-phone-preview="true"]'));
assert.equal(phonePreviewValues.get("edgeever.editor.htmlPhonePreviewOpen"), "true");
assert.equal(status(), "html.saved");

await act(async () => toggle().click());
assert.equal(toggle().getAttribute("aria-pressed"), "false");
assert.equal(frameProps.measurementKey, "desktop");
assert.equal(phonePreviewValues.get("edgeever.editor.htmlPhonePreviewOpen"), "false");

await act(async () => toggle().click());
await act(async () => root.unmount());
const secondRoot = createRoot(document.getElementById("root"));
await act(async () => secondRoot.render(createElement(Workspace)));
assert.equal(toggle().getAttribute("aria-pressed"), "true");
assert.equal(frameProps.measurementKey, "phone");
await act(async () => secondRoot.unmount());
