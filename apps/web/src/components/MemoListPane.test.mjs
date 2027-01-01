import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { parseHTML } from "linkedom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { TooltipProvider } from "@/components/ui/tooltip";
import { zhCN } from "../../../../packages/shared/src/i18n/zh-CN.ts";
import { MemoCard } from "./MemoCard.tsx";
import { useIdCopyNotice } from "./useIdCopyNotice.ts";
import { selectedMemoIdText } from "../lib/selected-memo-ids.ts";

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
  test("copies one full title and ID per line in list order, including untitled notes", () => {
    const title = "项目文档".repeat(20);
    expect(selectedMemoIdText([
      { id: "z", title: "  A\r\nB\tC  " },
      { id: "a", title: null },
      { id: "d", title: "无标题笔记" },
      { id: "b", title },
    ], 4, "Untitled")).toBe(`A B C\tz\nUntitled\ta\nUntitled\td\n${title}\tb`);
  });

  test("rejects empty, incomplete or unsynced selections instead of copying a partial list", () => {
    const memo = { id: "saved", title: "A" };
    expect(selectedMemoIdText([], 0, "-")).toBeNull();
    expect(selectedMemoIdText([memo], 2, "-")).toBeNull();
    for (const id of ["local_1", "memo_local_2"]) {
      expect(selectedMemoIdText([memo, { id, title: "B" }], 2, "-")).toBeNull();
    }
  });

  test("an older copy cannot overwrite newer feedback across panes", async () => {
    const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const writes = [];
    const panes = {};
    const Target = ({ pane }) => {
      panes[pane] = useIdCopyNotice();
      return null;
    };
    const originalDesktop = window.edgeeverDesktop;
    window.edgeeverDesktop = {
      isAvailable: true,
      copyText: (id) => new Promise((resolve) => writes.push({ id, resolve })),
    };
    try {
      mountedRoot = createRoot(window.document.getElementById("root"));
      await act(async () => mountedRoot.render(["list", "tree"].map((pane) => createElement(Target, { key: pane, pane }))));
      await act(async () => {
        void panes.list.copyId("one", "A");
        void panes.tree.copyId("two", "B");
        writes[1].resolve(true);
      });
      await act(async () => writes[0].resolve(true));
      expect(writes.map(({ id }) => id)).toEqual(["one", "two"]);
      expect(panes.list.notice).toBeNull();
      expect(panes.tree.notice).toEqual({ id: "two", name: "B", status: "copied" });
      await act(async () => {
        void panes.list.copyId("three", "C");
        writes[2].resolve(false);
      });
      expect(panes.tree.notice).toBeNull();
      expect(panes.list.notice.status).toBe("error");
      await act(async () => panes.list.clearNotice());
      expect(panes.list.notice).toBeNull();
    } finally {
      if (originalDesktop === undefined) delete window.edgeeverDesktop;
      else window.edgeeverDesktop = originalDesktop;
    }
  });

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

describe("mobile sharing actions", () => {
  test("keeps note sharing in the desktop context menu", () => {
    const source = readMemoListPaneSource();

    expect(source).toContain("groups={activeMemoActionGroups}");
    expect(source).not.toContain('activeMemoActionGroups.filter((group) => group.id !== "share")');
  });

  test("uses a tooltip for the memo actions sheet close button", () => {
    const source = readFileSync(new URL("./MemoListMobileSheets.tsx", import.meta.url), "utf8");
    const sheet = source.split("export const MobileMemoActionsSheet")[1]?.split("export const")[0];

    expect(sheet).toContain("<ButtonTooltip title={t(\"common.close\")}>");
    expect(sheet).toContain('aria-label={t("common.close")}');
    expect(sheet).not.toContain('variant="ghost" title={t("common.close")}');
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
  test("debounces search commits, waits for IME compositionEnd, and clears immediately", () => {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./MemoListPane.search.fixture.mjs", import.meta.url))],
      {
        cwd: fileURLToPath(new URL("../../../../", import.meta.url)),
        encoding: "utf8",
        timeout: 25_000,
      },
    );
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("MemoListPane search debounce and IME scenarios passed");
  }, 30_000);
});

describe("compact memo card hover actions", () => {
  test("centers desktop hover actions against the card rather than a zero-height wrapper when descriptions are shown", async () => {
    const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
    window.matchMedia = (query) => ({ matches: query === "(min-width: 1024px)", media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.navigator = window.navigator;
    globalThis.HTMLElement = window.HTMLElement;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const i18n = createInstance();
    await i18n.init({ lng: "zh-CN", resources: { "zh-CN": { translation: zhCN } } });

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
                id: "memo-compact-1",
                notebookId: "nb-1",
                title: "流程图笔记",
                excerpt: "第二行描述",
                createdAt: "2026-12-28T00:00:00.000Z",
                updatedAt: "2026-12-28T00:00:00.000Z",
                isPinned: false,
                isDeleted: false,
                tags: ["tag1"],
              },
              selected: false,
              checked: false,
              dragMemoIds: ["memo-compact-1"],
              isTrashView: false,
              selectionMode: false,
              listDensity: "compact",
              showCompactDescription: true,
              sortMode: "updated-desc",
              multiSelectKeyDown: false,
              onOpen: () => {},
              onRestore: () => {},
              onDelete: () => {},
              onOpenContextMenu: () => {},
              onOpenKeyboardContextMenu: () => {},
              onToggle: () => {},
            }),
          ),
        ),
      );
    });

    const desktopActionsTrigger = window.document.querySelector('[data-memo-id="memo-compact-1"] [data-memo-actions-trigger]');
    const desktopActionsBar = desktopActionsTrigger?.parentElement;
    const actionsWrapper = desktopActionsBar?.parentElement;
    expect(desktopActionsBar).not.toBeNull();
    expect(actionsWrapper).not.toBeNull();
    expect(actionsWrapper?.className).toContain("lg:static");
    expect(desktopActionsBar?.className).toContain("top-1/2");
    expect(desktopActionsBar?.className).toContain("-translate-y-1/2");
    expect(desktopActionsBar?.className).not.toContain("top-1.5");
  });
});
