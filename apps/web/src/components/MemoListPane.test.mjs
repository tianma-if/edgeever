import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { parseHTML } from "linkedom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { zhCN } from "../../../../packages/shared/src/i18n/zh-CN.ts";
import { MemoCard } from "./MemoCard.tsx";
import { MemoListPane } from "./MemoListPane.tsx";

const domGlobals = ["window", "document", "navigator", "HTMLElement", "IS_REACT_ACT_ENVIRONMENT", "matchMedia"];
const originalGlobals = new Map(domGlobals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));

const bootstrapWindow = parseHTML("<!DOCTYPE html><html><body></body></html>").window;
bootstrapWindow.document.oninput = null;
bootstrapWindow.CompositionEvent = bootstrapWindow.Event;
globalThis.window = bootstrapWindow;
globalThis.document = bootstrapWindow.document;
const { createRoot } = await import("react-dom/client");
for (const [key, descriptor] of originalGlobals) {
  if (descriptor) Object.defineProperty(globalThis, key, descriptor);
  else delete globalThis[key];
}

const readMemoListPaneSource = () => [
  readFileSync(new URL("./MemoListPane.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./memo-list/MemoSelectionActionBar.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./memo-list/MemoListHeader.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./memo-list/MemoListContextMenu.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./memo-list/useMemoListEffects.ts", import.meta.url), "utf8"),
].join("\n");

let mountedRoot;

afterEach(async () => {
  if (mountedRoot) await act(async () => mountedRoot.unmount());
  mountedRoot = undefined;
  for (const [key, descriptor] of originalGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

describe("memo context menu", () => {
  test("opens link sharing at workspace level without requiring a text editor", () => {
    const source = [
      readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./workspace/WorkspaceSidebarAndList.tsx", import.meta.url), "utf8"),
    ].join("\n");
    const dialogsSource = readFileSync(new URL("./WorkspaceDialogs.tsx", import.meta.url), "utf8");
    const handler = source.slice(source.indexOf("onRequestDocumentAction={(memoId:"), source.indexOf("onCopyMemoToWeChat={"));

    expect(handler).toMatch(/if \(action === "share"\) \{\s*setListShareMemoId\(memoId\);\s*return;/);
    expect(handler.indexOf('if (action === "share")')).toBeLessThan(handler.indexOf('setRightView("editor")'));
    expect(source).toContain("listShareMemoId={listShareMemoId}");
    expect(source).toContain("onCloseListShareMemo={() => setListShareMemoId(null)}");
    expect(dialogsSource).toContain("{listShareMemoId && (");
    expect(dialogsSource).toContain("memoId={listShareMemoId}");
    expect(dialogsSource).toContain("if (!open) onCloseListShareMemo()");
  });

  test("uses a Radix submenu for notebook moves so opening the picker does not close the menu", () => {
    const source = readMemoListPaneSource();

    expect(source).toContain("<DropdownMenuSub>");
    expect(source).toContain("<DropdownMenuSubTrigger");
    expect(source).toContain("<DropdownMenuSubContent");
    expect(source).not.toContain("contextMoveOpen");
  });

  test("opens the card menu without a modal scroll lock so the list does not hitch", () => {
    const source = readMemoListPaneSource();

    expect(source).toContain("<DropdownMenu modal={false} open={true}");
    expect(source).toContain("data-[state=open]:animate-none");
    expect(source).toContain("onCloseAutoFocus={(event) => event.preventDefault()}");
  });
});

describe("desktop memo list spacing", () => {
  test("reserves matching desktop scrollbar gutters on both sides", () => {
    const source = readMemoListPaneSource();

    expect(source).toContain("lg:px-2 lg:py-2 lg:pb-3 lg:[scrollbar-gutter:stable_both-edges]");
  });
});

describe("memo list windowing", () => {
  test("renders only virtualized memo cards instead of mapping the whole loaded list", () => {
    const source = readMemoListPaneSource();

    expect(source).toContain("useVirtualizer");
    expect(source).toContain("memoListVirtualizer.getVirtualItems()");
    expect(source).toContain("memoListVirtualizer.measureElement");
    expect(source).not.toContain("{memos.map((memo) => (");
  });
});

describe("empty memo list creation", () => {
  test("does not forward the React click event as a memo kind", () => {
    const source = readMemoListPaneSource();

    expect(source).toContain('onClick={() => onCreateMemo()} disabled={isCreating}');
    expect(source).not.toContain('onClick={onCreateMemo} disabled={isCreating}');
  });
});

describe("desktop bulk move", () => {
  test("keeps a user-chosen notebook instead of snapping back to the current notebook", () => {
    const memoListSource = readMemoListPaneSource();
    const workspaceSource = [
      readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./workspace/WorkspaceRightPane.tsx", import.meta.url), "utf8"),
    ].join("\n");

    expect(memoListSource).toContain("resolveSelectionMoveTargetNotebookId");
    expect(memoListSource).toContain("disabled={selectedCount === 0 || !moveTargetNotebookId || isMoving || isTrashView || !canMove}");
    expect(workspaceSource).toContain("resolveSelectionMoveTargetNotebookId");
    expect(workspaceSource).toContain("canMove={selectionActions.canMoveSelectedMemos}");
    expect(workspaceSource).not.toContain("setSelectionMoveTargetNotebookId(selectedNotebook.id)");
    expect(memoListSource).not.toContain("setMoveTargetNotebookId(notebook.id)");
  });
});

describe("desktop list options menu", () => {
  test("prefixes the list density trigger with the view label like filter and sort", () => {
    const source = readMemoListPaneSource();

    expect(source).toContain('t("memoList.viewTitle", { label: activeListDensityLabel })');
  });

  test("omits redundant sidebar navigation items and only shows empty trash in trash view", () => {
    const memoListSource = readMemoListPaneSource();
    const mobileSheetsSource = readFileSync(new URL("./MemoListMobileSheets.tsx", import.meta.url), "utf8");
    const desktopMenu = memoListSource.split('aria-label={t("memoList.moreActions")}')[1]?.split("</DropdownMenuContent>")[0];

    expect(desktopMenu).toBeDefined();
    expect(desktopMenu).not.toContain('t("memoList.tags")');
    expect(desktopMenu).not.toContain('t("memoList.assets")');
    expect(desktopMenu).not.toContain('t("memoList.trash")');
    expect(desktopMenu).not.toContain("MCP Token");
    expect(desktopMenu).toContain('{view === "trash" && (');
    expect(desktopMenu).toContain('t("memoList.emptyTrash")');

    expect(mobileSheetsSource).not.toContain("MCP Token");
    expect(mobileSheetsSource).toContain('t("mobileSheets.tags")');
    expect(mobileSheetsSource).toContain('t("mobileSheets.assets")');
    expect(mobileSheetsSource).toContain('t("mobileSheets.emptyTrash")');
  });
});

describe("desktop memo selection mode and modifier guard", () => {
  test("does not enter selection mode on a plain click or double click even if multiSelectKeyDown is stale", async () => {
    const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
    window.matchMedia = (query) => ({ matches: query === "(min-width: 1024px)", media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.navigator = window.navigator;
    globalThis.HTMLElement = window.HTMLElement;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const i18n = createInstance();
    await i18n.init({ lng: "zh-CN", resources: { "zh-CN": { translation: zhCN } } });

    let openCount = 0;
    let toggleCount = 0;
    mountedRoot = createRoot(window.document.getElementById("root"));
    await act(async () => {
      mountedRoot.render(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            TooltipProvider,
            null,
            createElement(MemoCard, {
              memo: {
                id: "memo-1",
                notebookId: "nb-1",
                title: "测试笔记",
                excerpt: "正文",
                createdAt: "2026-12-18T00:00:00.000Z",
                updatedAt: "2026-12-18T00:00:00.000Z",
                isPinned: false,
                isDeleted: false,
                tags: [],
              },
              selected: false,
              checked: false,
              dragMemoIds: ["memo-1"],
              isTrashView: false,
              selectionMode: false,
              listDensity: "preview",
              showCompactDescription: true,
              sortMode: "updated-desc",
              multiSelectKeyDown: true,
              onOpen: () => { openCount += 1; },
              onRestore: () => {},
              onDelete: () => {},
              onOpenContextMenu: () => {},
              onOpenSelectionContextMenu: () => {},
              onOpenSelectionKeyboardContextMenu: () => {},
              onOpenKeyboardContextMenu: () => {},
              onToggle: () => { toggleCount += 1; },
            }),
          ),
        ),
      );
    });

    const cardButton = window.document.querySelector('[data-memo-id="memo-1"] button:last-of-type');
    expect(cardButton).not.toBeNull();

    const createPointerClick = (type, modifiers = {}) =>
      Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), {
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        ...modifiers,
      });

    await act(async () => {
      cardButton.dispatchEvent(createPointerClick("mousedown"));
      cardButton.dispatchEvent(createPointerClick("click"));
      cardButton.dispatchEvent(createPointerClick("mousedown"));
      cardButton.dispatchEvent(createPointerClick("click"));
    });
    expect(openCount).toBe(2);
    expect(toggleCount).toBe(0);

    await act(async () => {
      cardButton.dispatchEvent(createPointerClick("mousedown", { metaKey: true }));
      cardButton.dispatchEvent(createPointerClick("click", { metaKey: true }));
    });
    expect(openCount).toBe(2);
    expect(toggleCount).toBe(1);
  });

  test("exposes a desktop clear-selection banner and toggles the list menu item when in selection mode", () => {
    const memoListSource = readMemoListPaneSource();
    const workspaceSource = [
      readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("../hooks/useWorkspaceShortcutsAndBack.ts", import.meta.url), "utf8"),
    ].join("\n");

    expect(memoListSource).toContain("data-memo-selection-banner");
    expect(memoListSource).toContain("onClick={onClearSelection}");
    expect(memoListSource).toContain("onClick={selectionMode ? onClearSelection : onEnterSelectionMode}");
    expect(memoListSource).toContain('selectionMode ? t("memoList.clearSelection") : t("memoList.selectMemo")');
    expect(workspaceSource).toContain('window.addEventListener("pointerdown", syncModifierFromPointer, true)');
    expect(workspaceSource).toContain('document.addEventListener("visibilitychange", handleVisibilityChange)');
  });
});

describe("memo list search debouncing and IME handling", () => {
  test("debounces search commits, waits for IME compositionEnd, and clears immediately", async () => {
    const { window } = parseHTML("<!DOCTYPE html><html><body><div id='root'></div></body></html>");
    window.matchMedia = (query) => ({ matches: query === "(min-width: 1024px)", media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} });
    window.HTMLElement.prototype.scrollTo = () => {};
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.navigator = window.navigator;
    globalThis.HTMLElement = window.HTMLElement;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const i18n = createInstance();
    await i18n.init({ lng: "zh-CN", resources: { "zh-CN": { translation: zhCN } } });
    const queryClient = new QueryClient();

    const committedSearches = [];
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

    mountedRoot = createRoot(window.document.getElementById("root"));
    await act(async () => {
      mountedRoot.render(renderPane());
    });

    const input = window.document.querySelectorAll('input[role="searchbox"]')[0];
    expect(input).toBeDefined();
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
    expect(input.value).toBe("ab");
    expect(committedSearches).toEqual([]);

    await act(async () => {
      await waitUntil(() => committedSearches.length >= 1);
    });
    expect(committedSearches).toEqual(["ab"]);

    await act(async () => {
      mountedRoot.render(renderPane());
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
    expect(committedSearches).toEqual(["ab"]);

    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, "你");
      input.dispatchEvent(new window.Event("compositionend", { bubbles: true }));
    });
    await act(async () => {
      await waitUntil(() => committedSearches.length >= 2);
    });
    expect(committedSearches).toEqual(["ab", "你"]);

    await act(async () => {
      mountedRoot.render(renderPane());
    });

    // Clearing the search input commits immediately without waiting for debounce.
    await act(async () => {
      setInputValue("");
    });
    expect(committedSearches).toEqual(["ab", "你", ""]);
  });
});
