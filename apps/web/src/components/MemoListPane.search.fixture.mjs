import { strict as assert } from "node:assert";
import { act, createElement } from "react";
import { parseHTML } from "linkedom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { zhCN } from "../../../../packages/shared/src/i18n/zh-CN.ts";
import { CreateMemoButton } from "./CreateMemoButton.tsx";
import { MemoListPane } from "./MemoListPane.tsx";

// React DOM probes input-event support at module load; expose a DOM with `oninput`
// before loading it so controlled input changes behave like a browser.
const { window } = parseHTML("<!DOCTYPE html><html><body><div id='root'></div></body></html>");
window.document.oninput = null;
window.CompositionEvent = window.Event;
window.matchMedia = (query) => ({
  matches: query === "(min-width: 1024px)",
  media: query,
  onchange: null,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
});
window.HTMLElement.prototype.scrollTo = () => {};
globalThis.window = window;
globalThis.document = window.document;
globalThis.navigator = window.navigator;
globalThis.HTMLElement = window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import("react-dom/client");

const i18n = createInstance();
await i18n.init({ lng: "zh-CN", resources: { "zh-CN": { translation: zhCN } } });
const queryClient = new QueryClient();

const committedSearches = [];
const created = [];
let currentSearch = "";
const renderPane = () => createElement(
  QueryClientProvider,
  { client: queryClient },
  createElement(
    I18nextProvider,
    { i18n },
    createElement(
      TooltipProvider,
      null,
      createElement(MemoListPane, {
        desktopCreateButton: createElement(CreateMemoButton, {
          canCreateMemo: true,
          isCreatingMemo: false,
          onCreateMemo: (...args) => created.push(args),
          onOpenTemplates: () => {},
          onOpenImport: () => {},
        }),
        notebooks: [],
        notebook: null,
        selectedTag: null,
        memos: [],
        totalMemoCount: 0,
        hasMoreMemos: false,
        isLoadingMoreMemos: false,
        selectedMemoId: null,
        selectedMemoIds: new Set(),
        selectionMode: false,
        isCreating: false,
        canCreateMemo: true,
        isPinning: false,
        isMoving: false,
        isMerging: false,
        isExporting: false,
        isDeleting: false,
        view: "notebook",
        search: currentSearch,
        searchFocusToken: 0,
        mobileSearchActive: false,
        filterMode: "all",
        sortMode: "updated-desc",
        onFilterModeChange: () => {},
        onSortModeChange: () => {},
        onLoadMoreMemos: () => {},
        onOpenMemo: () => {},
        onDeleteMemo: () => {},
        onRestoreMemo: () => {},
        onTogglePinMemo: () => {},
        onDuplicateMemo: () => {},
        onMoveMemo: () => {},
        onRequestDocumentAction: () => {},
        onCopyMemoToWeChat: async () => "copied",
        onMoveSelectedMemos: () => {},
        onPinSelectedMemos: () => {},
        onExportSelectedMemos: () => {},
        onDeleteSelectedMemos: () => {},
        onEmptyTrash: () => {},
        onMerge: () => {},
        onEnterSelectionMode: () => {},
        onClearSelection: () => {},
        onToggleMemo: () => {},
        onReplaceSelection: () => {},
        onSearch: (next) => {
          committedSearches.push(next);
          currentSearch = next;
        },
        onCancelMobileSearch: () => {},
        onOpenNotebookPicker: () => {},
        onOpenTags: () => {},
        onOpenAssets: () => {},
        onOpenTrash: () => {},
        onBackFromTrash: () => {},
        onClearTag: () => {},
        onSyncMemos: () => {},
        onCreateMemo: () => {},
        onImportMarkdownFiles: () => {},
        isSyncingMemos: false,
        canSyncMemos: true,
        mobileListActionsOpen: false,
        setMobileListActionsOpen: () => {},
        mobileMoveOpen: false,
        setMobileMoveOpen: () => {},
        mobileMoreOpen: false,
        setMobileMoreOpen: () => {},
        desktopFilterOpen: false,
        setDesktopFilterOpen: () => {},
        desktopSortOpen: false,
        setDesktopSortOpen: () => {},
        desktopActionsOpen: false,
        setDesktopActionsOpen: () => {},
        isLoading: false,
        isRefreshing: false,
        isError: false,
        onRetry: () => {},
        multiSelectKeyDown: false,
      }),
    ),
  ),
);

const root = createRoot(window.document.getElementById("root"));
try {
  await act(async () => {
    root.render(renderPane());
  });

  const create = window.document.querySelector(".edgeever-create-memo-split button");
  assert.ok(create, "desktop creation stays available in the empty list");
  await act(async () => create.click());
  assert.deepEqual(created, [[]], "create one plain memo without passing the click event");
  const emptyAction = [...window.document.querySelectorAll("button")].find(button =>
    button !== create && button.textContent.trim() === i18n.t("memoList.newMemo"));
  assert.ok(emptyAction?.classList.contains("lg:hidden"), "the secondary empty-list action is mobile-only");

  const input = window.document.querySelectorAll('input[role="searchbox"]')[0];
  assert.ok(input, "expected desktop searchbox input");

  const setInputValue = (val) => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, val);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  };

  const waitUntil = async (predicate, timeoutMs = 2000) => {
    const deadline = Date.now() + timeoutMs;
    while (!predicate() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };

  // Rapid typing should update input immediately without committing until debounce fires.
  await act(async () => {
    setInputValue("a");
    setInputValue("ab");
  });
  assert.equal(input.value, "ab");
  assert.deepEqual(committedSearches, []);

  await act(async () => {
    await waitUntil(() => committedSearches.length >= 1);
  });
  assert.deepEqual(committedSearches, ["ab"]);

  await act(async () => {
    root.render(renderPane());
  });

  // IME composition should hold commits until compositionend + debounce.
  await act(async () => {
    input.dispatchEvent(new window.Event("compositionstart", { bubbles: true }));
    setInputValue("n");
    setInputValue("ni");
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 240));
  });
  assert.deepEqual(committedSearches, ["ab"]);

  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, "你");
    input.dispatchEvent(new window.Event("compositionend", { bubbles: true }));
  });
  await act(async () => {
    await waitUntil(() => committedSearches.length >= 2);
  });
  assert.deepEqual(committedSearches, ["ab", "你"]);

  await act(async () => {
    root.render(renderPane());
  });

  // Clearing the search input commits immediately without waiting for debounce.
  await act(async () => {
    setInputValue("");
  });
  assert.deepEqual(committedSearches, ["ab", "你", ""]);

  console.log("MemoListPane search debounce and IME scenarios passed");
} finally {
  await act(async () => {
    root.unmount();
  });
}
