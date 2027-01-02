import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { NotebookTreeItem } from "./NotebookTreeItem.tsx";
import { readGlobalsCss } from "../styles/read-globals-css.mjs";

const source = [
  readFileSync(new URL("./notebook-pane/SidebarPrimitives.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./notebook-pane/SyncStatusBar.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./NotebookPane.tsx", import.meta.url), "utf8"),
].join("\n");
const treeItemSource = readFileSync(new URL("./NotebookTreeItem.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("keeps proactive AI out of primary navigation", () => {
  const primaryNav = source.split('aria-label={t("notebookPane.entries")}>')[1]?.split("</nav>")[0];
  const entries = source.split("const navigation = orderEntries(")[1]?.split("], sidebar.navigation)")[0];
  expect(entries).toContain('label: t("notebookPane.allMemos")');
  expect(primaryNav).toContain("navigation.map");
  expect(primaryNav).toContain('__EDGEEVER_DEVELOPMENT_PROFILE__ === "local"');
  expect(primaryNav).toContain('t("demo.resetButton")');
  expect(entries).not.toContain('t("companion.navTitle")');
  expect(entries).not.toContain("onOpenCompanion");
  expect(entries).not.toContain('t("todoReminders.navTitle")');
  expect(entries).toContain("pluginSnapshot.sidebarItems.map");
});

test("keeps the desktop create-note control compact with one neutral outline", () => {
  const css = readGlobalsCss();

  expect(source).toContain('rounded-xl border border-slate-200/90');
  expect(source).toContain('className="group flex h-10 max-w-[calc(100%-2.25rem)]');
  expect(source).toContain('className="group relative flex h-10 min-w-9 flex-1');
  expect(source).toContain('before:inset-y-2');
  expect(source).toContain('data-[state=open]:bg-workspace-selection data-[state=open]:text-slate-950');
  expect(source).toContain('t("diagram.moreTypes")');
  expect(source).toContain('group-data-[state=open]:rotate-180');
  expect(source).toContain("edgeever-create-memo-split__more-label");
  expect(css).toContain(".edgeever-create-memo-split__more-label");
  expect(css).toContain("@container (max-width: 11.749rem)");
  expect(source).not.toContain('focus-visible:ring-inset focus-visible:ring-emerald-500');
  expect(source).not.toContain('title={t("notebookPane.newMemo")}');
});

test("keeps the desktop sync status bar and sidebar chrome compact and folds template creation into the more-types menu", () => {
  const syncBar = source.split("const SyncStatusBar")[1]?.split("export const NotebookPane")[0];

  expect(syncBar).toContain("h-6 border-transparent bg-transparent px-1.5 text-slate-500");
  expect(syncBar).toContain("flex items-center gap-1.5 rounded-md border transition-all duration-200");
  expect(syncBar).not.toContain("min-h-10");
  expect(syncBar).not.toContain("py-2");
  expect(syncBar).not.toContain("mb-3");
  expect(source).toContain('className="px-3 pt-1"');
  expect(source).toContain('className="hidden shrink-0 px-3 pb-1.5 pt-1 lg:block"');
  expect(source).toContain('className="group flex h-10 max-w-[calc(100%-2.25rem)]');
  expect(source).toContain('className="mb-1 space-y-1"');
  expect(source).not.toContain("mb-1 hidden h-8 w-full items-center justify-start gap-2");
  expect(source).not.toContain("mb-3 hidden h-8 w-full");
  expect(source).not.toContain('className="mb-3 space-y-1"');
  expect(source).not.toContain("mb-2 hidden h-8 w-full");
  expect(source).not.toContain('className="mb-2 space-y-1"');
});

test("groups create-menu entries consistently across desktop and mobile without beta badges", () => {
  const createTypeMenu = readFileSync(new URL("./CreateMemoTypeItems.tsx", import.meta.url), "utf8");
  const mobileChrome = readFileSync(new URL("./WorkspaceMobileChrome.tsx", import.meta.url), "utf8");
  const memoCard = readFileSync(new URL("./MemoCard.tsx", import.meta.url), "utf8");
  const workspace = [
    readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
    readFileSync(new URL("./workspace/WorkspaceSidebarAndList.tsx", import.meta.url), "utf8"),
  ].join("\n");

  expect(source).toContain('import { CreateMemoTypeItems } from "./CreateMemoTypeItems";');
  expect(source).toContain("<CreateMemoTypeItems");
  expect(mobileChrome).toContain('import { CreateMemoTypeItems } from "./CreateMemoTypeItems";');
  expect(mobileChrome).toContain("<CreateMemoTypeItems onCreateMemo={onCreateMemo} />");
  expect(mobileChrome).toContain("edgeever-create-memo-icon");
  expect(mobileChrome).toContain("h-mobile-fab w-mobile-fab");
  expect(mobileChrome).toContain("border-4 border-card");
  expect(mobileChrome).not.toContain('<span>{t("nav.createMemo")}</span>');
  expect(mobileChrome).not.toContain("text-emerald-700");

  const docsGroupIndex = createTypeMenu.indexOf('t("diagram.createGroups.docsAndData")');
  const diagramsGroupIndex = createTypeMenu.indexOf('t("diagram.createGroups.diagramsAndWhiteboard")');
  const visualsGroupIndex = createTypeMenu.indexOf('t("diagram.createGroups.visuals")');
  const templatesIndex = createTypeMenu.indexOf('t("templates.useTemplate")');

  expect(docsGroupIndex).toBeGreaterThan(-1);
  expect(diagramsGroupIndex).toBeGreaterThan(docsGroupIndex);
  expect(visualsGroupIndex).toBeGreaterThan(diagramsGroupIndex);
  expect(templatesIndex).toBeGreaterThan(visualsGroupIndex);

  expect(createTypeMenu.indexOf("onCreateMemo()")).toBeGreaterThan(docsGroupIndex);
  expect(createTypeMenu.indexOf('onCreateMemo("table")')).toBeGreaterThan(createTypeMenu.indexOf("onCreateMemo()"));
  expect(createTypeMenu.indexOf('onCreateMemo("table")')).toBeLessThan(diagramsGroupIndex);

  expect(createTypeMenu.indexOf('onCreateMemo("mind-map")')).toBeGreaterThan(diagramsGroupIndex);
  expect(createTypeMenu.indexOf('onCreateMemo("flowchart")')).toBeGreaterThan(createTypeMenu.indexOf('onCreateMemo("mind-map")'));
  expect(createTypeMenu.indexOf('onCreateMemo("architecture")')).toBeGreaterThan(createTypeMenu.indexOf('onCreateMemo("flowchart")'));
  expect(createTypeMenu.indexOf('onCreateMemo("whiteboard")')).toBeGreaterThan(createTypeMenu.indexOf('onCreateMemo("architecture")'));
  expect(createTypeMenu.indexOf('onCreateMemo("whiteboard")')).toBeLessThan(visualsGroupIndex);

  expect(createTypeMenu.indexOf('onCreateMemo("infographic")')).toBeGreaterThan(visualsGroupIndex);
  expect(createTypeMenu.indexOf('onCreateMemo("poster")')).toBeGreaterThan(createTypeMenu.indexOf('onCreateMemo("infographic")'));
  expect(createTypeMenu.indexOf('onCreateMemo("poster")')).toBeLessThan(templatesIndex);

  const posterItem = createTypeMenu.split('onCreateMemo("poster")')[1]?.split("</DropdownMenuItem>")[0] ?? "";
  expect(posterItem).toContain("<ImageIcon");
  expect(posterItem).not.toContain("<FileText");
  expect(memoCard).toContain("<ImageIcon");
  expect(memoCard).not.toContain("FileText");

  expect(createTypeMenu).toContain('t("noteImport.importNotes")');
  expect(createTypeMenu).toContain("onSelect={onOpenImport}");
  expect(workspace).toContain("onOpenImport={() => runtime.noteImport.open(");
  expect(createTypeMenu).not.toContain("DiagramBetaBadge");
  expect(createTypeMenu).not.toContain("Beta");
});

describe("NotebookPane sidebar collapse", () => {
  test("places a desktop-only collapse control in the footer and keeps an expand control when collapsed", () => {
    const expandedFooter = source.split('pwa.sidebarDownloadsTitle')[1]?.split(") : (")[0] ?? source;
    const profileRow = expandedFooter.split('aria-label={t("notebookPane.profile")}')[1]?.split("</div>")[0];

    expect(source).toContain("SidebarCollapseButton");
    expect(source).toContain('t(collapsed ? "notebookPane.expandSidebar" : "notebookPane.collapseSidebar")');
    expect(source).toContain("aria-controls={NOTEBOOK_SIDEBAR_ID}");
    expect(source).toContain('className="hidden lg:inline-flex"');
    expect(source).toContain('collapsed && "hidden"');
    expect(source).toContain("<ChevronsLeft");
    expect(source).toContain("<ChevronsRight");
    expect(profileRow).toContain("<SidebarCollapseButton");
    expect(profileRow.indexOf('t("notebookPane.profile")')).toBeLessThan(profileRow.indexOf("<SidebarCollapseButton"));
    expect(profileRow).toContain('data-cloud-badge="true"');
    expect(profileRow).toContain('data-cloud-tier={cloudTier}');
    expect(profileRow).toContain("{profileIcon}");
    expect(source).toContain("resolveSafeAvatarUrl(user?.avatarUrl)");
    expect(source).toContain("resolveAvatarInitials(user, 1)");
    expect(source).toContain('data-profile-avatar="true"');
    expect(source).toContain('data-profile-avatar-initials="true"');
    expect(source).toContain('referrerPolicy="no-referrer"');
    expect(source).toContain("icon={profileIcon}");
  });

  test("renders an icon rail of primary destinations while the notebook tree is collapsed", () => {
    const rail = source.split('data-notebook-sidebar-rail')[1]?.split(") : (")[0];

    expect(rail).toContain('aria-label={t("notebookPane.newMemo")}');
    expect(rail).toContain("<LayoutGrid");
    expect(rail).toContain("navigation.map");
    expect(rail).toContain('label={t("notebookPane.notebooks")}');
    expect(rail).toContain("renderShortcuts(true)");
    expect(source).toContain('label: t("notebookPane.trash")');
    expect(rail).toContain("<SidebarCollapseButton collapsed");
    expect(rail).toContain('tooltipSide="right"');
  });

  test("wires the desktop workspace grid to a collapsed notebook column", () => {
    const workspace = [
      readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./workspace/WorkspaceSidebarAndList.tsx", import.meta.url), "utf8"),
    ].join("\n");
    const css = readGlobalsCss();

    expect(workspace).toContain("desktopNotebookSidebarCollapsed");
    expect(workspace).toContain("edgeever-workspace-grid--sidebar-collapsed");
    expect(workspace).toContain('id="edgeever-notebook-sidebar"');
    expect(workspace).toContain("collapsed={desktopNotebookSidebarCollapsed}");
    expect(css).toContain(".edgeever-workspace-grid--sidebar-collapsed");
    expect(css).toContain("var(--notebook-sidebar-width)");
    expect(css).toContain("--notebook-sidebar-width: 3.5rem;");
  });
});

describe("NotebookPane tree expansion persistence", () => {
  test("stores collapsed branches outside individual tree items", () => {
    expect(source).toContain("readNotebookTreeCollapsedIdsPreference");
    expect(source).toContain("writeNotebookTreeCollapsedIdsPreference(collapsedNotebookIds)");
    expect(source).toContain("collapsedNotebookIds={collapsedNotebookIds}");
    expect(treeItemSource).toContain("const open = !collapsedNotebookIds.has(node.id)");
    expect(treeItemSource).not.toContain("const [open, setOpen] = useState(true)");
    expect(treeItemSource).not.toContain("if (hasSelectedDescendant) {");
  });

  test("lets the notebooks heading collapse the list without touching each branch", () => {
    const catalogs = ["en-US", "zh-CN", "ja", "pl", "ru"].map((locale) =>
      readFileSync(new URL(`../../../../packages/shared/src/i18n/${locale}.ts`, import.meta.url), "utf8"),
    );

    expect(source).toContain("readNotebookSectionCollapsedPreference");
    expect(source).toContain("writeNotebookSectionCollapsedPreference(notebookSectionCollapsed)");
    expect(source).toContain("data-notebook-section-toggle");
    expect(source).toContain('t(notebookSectionCollapsed ? "notebookPane.expandNotebooks" : "notebookPane.collapseNotebooks")');
    expect(source).toContain("{notebookSectionCollapsed ? null : isLoading ? (");
    expect(source).toContain("setNotebookSectionCollapsed(false)");
    expect(source).toContain("collapsible={!isLoading && tree.length > 0}");

    for (const catalog of catalogs) {
      expect(catalog).toContain("collapseNotebooks:");
      expect(catalog).toContain("expandNotebooks:");
    }
  });
});

describe("NotebookPane client downloads", () => {
  const downloads = readFileSync(new URL("./ClientDownloadLinks.tsx", import.meta.url), "utf8");
  test("keeps sidebar downloads on the web and hides them in the desktop runtime", () => {
    expect(source).toContain("!window.edgeeverDesktop?.isAvailable && (");
    expect(source).toContain("<ClientDownloadLinks />");
  });

  test("labels Windows and Linux by package format instead of a preview badge", () => {

    expect(downloads).toContain(">AppImage</span>");
    expect(downloads).toContain(">EXE</span>");
    expect(downloads).toContain('t("pwa.sidebarLinuxAvailability")');
    expect(downloads).toContain('t("pwa.sidebarWindowsAvailability")');
    expect(downloads).toContain("<Tooltip>");
    expect(downloads).not.toContain("sidebarLinuxBadge");
    expect(downloads).not.toContain("sidebarWindowsBadge");
    expect(downloads).not.toContain('|| "Preview"');
    expect(downloads).not.toContain("bg-amber-50");
  });

  test("renders platform icons inline so desktop protocols do not break them", () => {
    expect(downloads).toContain("<BrandIcon path={APPLE_ICON_PATH}");
    expect(downloads).toContain("<BrandIcon path={WINDOWS_ICON_PATH}");
    expect(downloads).toContain('<BrandIcon path={LINUX_ICON_PATH} className="h-4 w-4"');
    expect(downloads).toContain("<GooglePlayIcon />");
    expect(downloads).toContain("<AppStoreIcon />");
    expect(downloads).toContain("<ChromeIcon />");
    expect(downloads).not.toContain('src="/icons/platforms/');
  });

  test("directs Android downloads to Google Play without a separate APK menu item", () => {
    expect(downloads).toContain("ANDROID_PLAY_URL");
    expect(downloads).toContain('t("pwa.sidebarAndroidGooglePlay")');
    expect(downloads).not.toContain("ANDROID_APK_URL");
    expect(downloads).not.toContain("sidebarAndroidApk");
  });
});

describe("Notebook ID feedback (#1405)", () => {
  test("marks only the copied child without changing the selected parent", async () => {
    const i18n = createInstance();
    await i18n.init({ lng: "en-US", resources: {} });
    const render = (copiedNotebookId) => renderToStaticMarkup(createElement(I18nextProvider, { i18n },
      createElement(NotebookTreeItem, {
        node: { id: "parent", name: "Active", children: [{ id: "child", name: "Copied", children: [] }] },
        depth: 0, selectedNotebookId: "parent", copiedNotebookId, collapsedNotebookIds: new Set(),
      }),
    ));
    const [parent, child] = render("child").split('data-notebook-id="child"');
    expect(parent).toContain('aria-current="page"');
    expect(parent).not.toContain("data-id-copy-target");
    expect(child).toContain('data-id-copy-target="true"');
    expect(child).not.toContain("aria-current");
    const cleared = render(null);
    expect(cleared).not.toContain("data-id-copy-target");
    expect(cleared).toContain('aria-current="page"');
  });

  test("disables copying pending notebooks in both menus and passes the name to desktop and mobile notices", () => {
    const mobile = readFileSync(new URL("./WorkspaceMobileChrome.tsx", import.meta.url), "utf8");
    expect(treeItemSource.match(/onCopyNotebookId\(node\.id, node\.name\)/g)).toHaveLength(2);
    expect(treeItemSource.match(/disabled=\{node\.pendingCreation\}/g)).toHaveLength(2);
    expect(mobile).toContain("onCopyNotebookId(id, node.name)");
    for (const pane of [source, mobile]) {
      expect(pane).toContain('idCopyNotice?.status === "copied" ? idCopyNotice.id : null');
      expect(pane).toContain("name: idCopyNotice.name");
    }
  });
});

const CLICK_GUARD = `                      aria-disabled="true"
                      onClick={(event) => {
                        event.stopPropagation();
                      }}`;

describe("NotebookTreeItem inbox delete affordance", () => {
  test("explains why the starter Inbox notebook has no working delete action", () => {
    const catalogs = ["en-US", "zh-CN", "ja", "pl"].map((locale) =>
      readFileSync(new URL(`../../../../packages/shared/src/i18n/${locale}.ts`, import.meta.url), "utf8"),
    );

    expect(treeItemSource).toContain('const isInbox = node.slug === "inbox"');

    // 说明必须是始终可见的 inline 文本：原生 title 在 disabled 项上不可达（pointer-events-none，
    // 且键盘焦点会跳过 disabled 项）。
    expect(treeItemSource).not.toContain('title={t("notebookTree.inboxDeleteHint")}');
    expect(treeItemSource.split('t("notebookTree.inboxDeleteHint")').length - 1).toBe(2);

    // 两个菜单各一份：行内操作菜单 + 右键菜单
    expect(treeItemSource).toContain(CLICK_GUARD);
    expect(treeItemSource).toContain('<ContextMenuSeparator className="my-1 h-px bg-slate-100" />\n              <div');

    for (const catalog of catalogs) {
      expect(catalog).toContain("inboxDeleteHint:");
    }
  });
});

describe("SidebarTrashShortcut", () => {
  test("keeps the empty-trash action available while already in trash view", () => {
    const trashShortcut = source.split("const SidebarTrashShortcut")[1]?.split("const SidebarSectionLabel")[0];

    expect(trashShortcut).toBeDefined();
    expect(trashShortcut).toContain('t("notebookPane.emptyTrash")');
    expect(trashShortcut).not.toContain("{!active && (");
  });
});

describe("Shared-with-me sidebar visibility", () => {
  test("hides the shared-with-me sidebar entry unless active shares exist or the shared view is open", () => {
    const workspace = [
      readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("../hooks/useWorkspaceQueries.ts", import.meta.url), "utf8"),
      readFileSync(new URL("../hooks/useWorkspaceRuntimeEffects.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./workspace/WorkspaceSidebarAndList.tsx", import.meta.url), "utf8"),
    ].join("\n");

    expect(workspace).toContain('queryKey: ["shared-with-me-summary", user?.id]');
    expect(workspace).toContain("api.getSharedWithMeSummary()");
    expect(workspace).toContain("error instanceof ApiRequestError && error.status === 404");
    expect(workspace).toContain("Boolean(sharedWithMeSummaryQuery.data?.hasShared) || memoView === \"shared\"");
    expect(workspace).toContain("showSharedWithMe={queries.showSharedWithMeEntry}");
    expect(workspace).toContain('queryClient.invalidateQueries({ queryKey: ["shared-with-me-summary"] })');
  });
});

describe("Cloud trial sidebar entry", () => {
  test("places a clickable underlined charcoal trial link in the bottom-left footer and marks native handling", () => {
    const sidebarWrapper = readFileSync(new URL("./workspace/WorkspaceSidebarAndList.tsx", import.meta.url), "utf8");
    const catalogs = ["en-US", "zh-CN", "zh-TW", "ja", "de", "es", "fr", "pl", "ru"].map((locale) =>
      readFileSync(new URL(`../../../../packages/shared/src/i18n/${locale}.ts`, import.meta.url), "utf8"),
    );

    expect(source).toContain('data-cloud-trial-entry="true"');
    expect(source).toContain('data-cloud-readonly-entry={cloudReadOnly ? "true" : undefined}');
    expect(source).toContain('data-cloud-promo-active={activeCloudPromo ? "true" : undefined}');
    expect(source).toContain('data-cloud-promo-badge="true"');
    expect(source).toContain('cloudTier === "trial" || cloudTier === "free" || cloudReadOnly');
    expect(source).toContain("resolveActiveCloudPromo(cloud?.promo)");
    expect(source).toContain('t("accountInfo.cloudTrialDaysLeft"');
    expect(source).toContain('t("accountInfo.cloudReadOnly")');
    expect(source).toContain('t("accountInfo.cloudTrialBuy")');
    expect(source).toContain("text-slate-900 underline decoration-slate-900/45 underline-offset-[3px]");
    expect(source).toContain("{cloud && cloudTier && !showSidebarTrialLink ? (");
    expect(sidebarWrapper).toContain('data-cloud-trial-handled={cloud?.isTrial && cloud?.billingUrl ? "true" : undefined}');

    const trialBlock = source.split('data-cloud-trial-entry="true"')[1]?.split("</a>")[0] ?? "";
    expect(trialBlock).not.toContain("emerald");
    expect(trialBlock).not.toContain("green");

    for (const catalog of catalogs) {
      expect(catalog).toContain("cloudTrialDaysLeft");
      expect(catalog).toContain("cloudTrialBuy");
      expect(catalog).toContain("cloudReadOnly");
      expect(catalog).toContain("cloudPromo");
      expect(catalog).toContain("new_year_early_bird");
    }
  });
});

describe("NotebookPane selection scrolling", () => {
  const effect = source.slice(source.indexOf("if (scrolledNotebookId.current"), source.indexOf("const pinnedTagHighlighted"));

  test("scrolls once after mount and skips tree refreshes for the same selection", () => {
    expect(effect).toMatch(/if \(scrolledNotebookId.current === selectedNotebookId\) return;[\s\S]*selectedNode\.scrollIntoView\(\{ block: "nearest" \}\);\s*scrolledNotebookId.current = selectedNotebookId;/);
  });

  test("clears the previous selection before waiting for another notebook or All notes", () => {
    expect(effect).toMatch(/scrolledNotebookId.current = null;\s*if \(!selectedNotebookId \|\| collapsed \|\| notebookSectionCollapsed \|\| isLoading\) return;/);
  });

  test("waits for closed ancestors and hidden rows before recording a scroll", () => {
    expect(effect).toContain("getNotebookAncestorIds(tree, selectedNotebookId)");
    expect(effect).toContain("id !== selectedNotebookId && collapsedNotebookIds.has(id)");
    expect(effect).toContain("if (!selectedNode) return;");
    expect(effect).toMatch(/if \(!selectedNode.getClientRects\(\).length\)[\s\S]*observer.observe\(selectedNode\);\s*return;/);
    expect(effect).toContain("[selectedNotebookId, tree, collapsedNotebookIds, collapsed, notebookSectionCollapsed, isLoading]");
  });

  test("cancels pending work on selection change or unmount", () => {
    expect(effect).toMatch(/const timer = window.setTimeout\(scroll, 0\);\s*return \(\) => \{\s*window.clearTimeout\(timer\);\s*observer\?\.disconnect\(\);/);
  });
});

describe("NotebookTreeItem drag and drop (#1404)", () => {
  test("expands the target notebook only when dropping inside and draws after indicator below expanded children", () => {
    expect(treeItemSource).toContain('if (position === "inside") {\n      onOpenChange(node.id, true);\n    }');
    expect(treeItemSource).toContain('<div className="relative" data-notebook-subtree={node.id}>');
    expect(treeItemSource).toContain("data-notebook-drop-after={node.id}");
    expect(treeItemSource.indexOf("data-notebook-drop-after")).toBeGreaterThan(treeItemSource.indexOf("node.children.map"));
    expect(source).toContain("onMoveNotebook(notebookId, targetNotebookId, position, { fromSortMode: currentSortMode });");
  });
});
