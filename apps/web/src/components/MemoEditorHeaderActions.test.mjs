import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const actionsSource = readFileSync(new URL("./MemoEditorHeaderActions.tsx", import.meta.url), "utf8");
const editorPaneSource = readFileSync(new URL("./EditorPane.tsx", import.meta.url), "utf8");
const editorHeaderSource = readFileSync(new URL("./editor/EditorPaneHeader.tsx", import.meta.url), "utf8");
const editorMoreMenuSource = readFileSync(new URL("./editor/EditorPaneMoreMenu.tsx", import.meta.url), "utf8");
const editorOverlaysSource = readFileSync(new URL("./editor/EditorPaneOverlays.tsx", import.meta.url), "utf8");
const editorCanvasSource = readFileSync(new URL("./editor/EditorPaneCanvas.tsx", import.meta.url), "utf8");
const editorSource = [editorPaneSource, editorHeaderSource, editorMoreMenuSource, editorOverlaysSource, editorCanvasSource].join("\n");
const diagramSource = [
  readFileSync(new URL("./DiagramEditorPane.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./diagram/DiagramEditorHeader.tsx", import.meta.url), "utf8"),
].join("\n");
const tableSource = readFileSync(new URL("./TableEditorPane.tsx", import.meta.url), "utf8");
const workspaceSource = [
  readFileSync(new URL("./WorkspaceApp.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./workspace/WorkspaceRightPane.tsx", import.meta.url), "utf8"),
].join("\n");
const workspaceSurfaceSource = readFileSync(new URL("./workspace/WorkspaceEditorSurface.tsx", import.meta.url), "utf8");
const densitySource = readFileSync(new URL("./MemoEditorChromeDensity.ts", import.meta.url), "utf8");
const editorToolbarSource = readFileSync(new URL("./EditorToolbar.tsx", import.meta.url), "utf8");
const diagramToolbarSource = readFileSync(new URL("./DiagramToolbar.tsx", import.meta.url), "utf8");
const toolbarChromeSource = readFileSync(new URL("./MemoEditorToolbarChrome.tsx", import.meta.url), "utf8");
const metadataRowSource = readFileSync(new URL("./MemoEditorMetadataRow.tsx", import.meta.url), "utf8");
const topRowLeadingSource = readFileSync(new URL("./MemoEditorTopRowLeading.tsx", import.meta.url), "utf8");

describe("shared memo editor header actions", () => {
  test("owns every action shared by text and diagram notes", () => {
    const directActions = actionsSource.split("<DropdownMenu ")[0];
    expect(directActions).toContain('aria-label={t("editor.searchCurrentMemo")}');
    expect(directActions).toContain("onClick={onSearch}");
    expect(actionsSource).not.toContain("<GitHubRepositoryLink");
    expect(actionsSource).not.toContain("SystemInfoDialog");
    expect(actionsSource).not.toContain("systemInfo.title");
    expect(actionsSource).not.toContain("setPreference(nextTheme)");
    expect(actionsSource).not.toContain('t("common.githubRepository")');
    expect(actionsSource).toContain("<ExecutionCenterButton");
    expect(actionsSource).toContain("<MoreHorizontal");
  });

  test("is reused by both editors while text-only actions remain explicit slots", () => {
    expect(editorSource).toContain("<MemoEditorHeaderActions");
    expect(diagramSource).toContain("<MemoEditorHeaderActions");
    expect(editorSource).toContain("textNoteMenuItems=");
    expect(editorSource).toContain("data-ai-assistant-launcher");
    expect(editorSource).not.toContain("textNoteActions=");
    expect(diagramSource).not.toContain("textNoteActions=");
    expect(diagramSource).toContain("data-ai-assistant-launcher");
    expect(diagramSource).toContain("<AiSidebar");
    expect(diagramSource).not.toContain("<WeChatIcon");
  });

  test("shares notebook and tag metadata controls across text and diagram notes", () => {
    expect(editorSource).toContain("<MemoEditorMetadataRow");
    expect(diagramSource).toContain("<MemoEditorMetadataRow");
    expect(metadataRowSource).toContain("<EditorTagPicker");
    expect(metadataRowSource).toContain("<MobileNotebookSelectSheet");
    expect(metadataRowSource).toContain("<Select");
    expect(topRowLeadingSource).toContain("<Maximize2");
    expect(topRowLeadingSource).toContain("onToggleDesktopFocusMode");
    expect(editorSource).toContain("<MemoEditorTopRowLeading");
    expect(diagramSource).toContain("<MemoEditorTopRowLeading");
    expect(editorSource).not.toContain("<EditorTagPicker");
    expect(diagramSource).not.toContain("<EditorTagPicker");
    expect(editorSource).not.toContain("<Maximize2");
    expect(diagramSource).not.toContain("<Maximize2");
    expect(metadataRowSource).not.toContain("<Maximize2");
  });

  test("opens the same assistant on diagram and table notes", () => {
    expect(tableSource).toContain("data-ai-assistant-launcher");
    expect(tableSource).toContain("<AiSidebar");
    expect(tableSource).not.toContain("infographic=");
    expect(diagramSource).not.toContain("infographic=");
    const diagramPane = workspaceSurfaceSource.slice(workspaceSurfaceSource.indexOf("<DiagramEditorPane"), workspaceSurfaceSource.indexOf("<InfographicEditorPane"));
    const tablePane = workspaceSurfaceSource.slice(workspaceSurfaceSource.indexOf("<TableEditorPane"), workspaceSurfaceSource.indexOf("<EditorPane\n"));
    expect(workspaceSource).toContain("companionAvailable={authRequired && Boolean(user) && !demoMode}");
    expect(diagramPane).toContain("aiAssistantOpenToken={noteAiAssistantOpenToken}");
    expect(diagramPane).toContain("companionAvailable={companionAvailable}");
    expect(tablePane).toContain("aiAssistantOpenToken={noteAiAssistantOpenToken}");
    expect(tablePane).toContain("notebooks={notebooks}");
    expect(tablePane).toContain("companionAvailable={companionAvailable}");
  });

  test("leaves sequential note navigation to the memo list", () => {
    expect(editorSource).not.toContain("onOpenPreviousMemo");
    expect(editorSource).not.toContain("onOpenNextMemo");
    expect(diagramSource).not.toContain("onOpenPreviousMemo");
    expect(diagramSource).not.toContain("onOpenNextMemo");
  });

  test("applies one shared compact density standard to both editors", () => {
    expect(editorSource).toContain("MEMO_EDITOR_TOP_ROW_CLASS_NAME");
    expect(diagramSource).toContain("MEMO_EDITOR_TOP_ROW_CLASS_NAME");
    expect(editorToolbarSource).toContain("<MemoEditorToolbarRow");
    expect(diagramToolbarSource).toContain("<MemoEditorToolbarRow");
    expect(editorToolbarSource).toContain("<MemoEditorToolbarDivider");
    expect(diagramToolbarSource).toContain("<MemoEditorToolbarDivider");
    expect(toolbarChromeSource).toContain("MEMO_EDITOR_TOOLBAR_PADDING_CLASS_NAME");
    expect(editorToolbarSource).toContain("MEMO_EDITOR_TOOLBAR_COLLAPSED_CLASS_NAME");
    expect(editorToolbarSource).toContain('item.classList.toggle("invisible", wrapped)');
    expect(densitySource).toContain("sm:min-h-9 sm:py-0.5");
    expect(densitySource).toContain("sm:px-4 sm:py-0.5");
    expect(densitySource).toContain("max-h-12 overflow-hidden sm:max-h-9");
    expect(densitySource.match(/MEMO_EDITOR_TOP_ROW_CLASS_NAME =\s*"([^"]+)"/)?.[1]).not.toContain("sm:px-7");
    expect(densitySource.match(/MEMO_EDITOR_TOOLBAR_PADDING_CLASS_NAME =\s*"([^"]+)"/)?.[1]).not.toContain("sm:px-7");
    expect(densitySource).toContain("[--editor-reading-gutter:1rem] sm:[--editor-reading-gutter:1.75rem] lg:[--editor-reading-gutter:6rem]");
    expect(densitySource).not.toContain("min-[1600px]:flex");
  });

  test("cycles rich text and markdown from one toolbar button", () => {
    expect(editorToolbarSource).toContain("const nextEditorViewMode = EDITOR_VIEW_MODES[activeEditorView === \"rich\" ? 1 : 0]");
    expect(editorToolbarSource).toContain("onEditorViewChange(nextEditorViewMode.value)");
    expect(editorToolbarSource).not.toContain("EDITOR_VIEW_MODES.map");
    expect(editorToolbarSource).not.toContain('t("editorToolbar.viewMode")');
  });

  test("aligns the note title, notebook row, and article on one reading gutter", () => {
    expect(editorSource).toContain("MEMO_EDITOR_READING_GUTTER_CLASS_NAME");
    expect(densitySource).toContain('px-[var(--editor-reading-gutter)]');
    expect(densitySource).toContain("MEMO_EDITOR_READING_GUTTER_CLASS_NAME");
    expect(editorSource).toContain("overflow-y-auto lg:[scrollbar-gutter:stable_both-edges]");
  });

  test("renders linked connectors in the editor header as an icon-only button with tooltip details", () => {
    const connectorHeaderBlock = editorHeaderSource.slice(
      editorHeaderSource.indexOf("{!readOnly && primaryConnectorLink ? ("),
      editorHeaderSource.indexOf("<EditorPaneMoreMenu"),
    );
    expect(connectorHeaderBlock).toContain("<ConnectorProviderIcon providerId={primaryConnectorLink.providerId}");
    expect(connectorHeaderBlock).toContain('size={memoConnectorLinksCount > 1 ? "sm" : "icon"}');
    expect(connectorHeaderBlock).toContain("label={connectorButtonTooltip}");
    expect(connectorHeaderBlock).toContain("aria-label={connectorButtonTooltip}");
    expect(connectorHeaderBlock).not.toContain("primaryConnectorLink.connectorName");
  });

  test("places the desktop toolbar toggle at the right edge below the title bar instead of the status cluster", () => {
    const statusCluster = editorHeaderSource.slice(
      editorHeaderSource.indexOf("ref={setHeaderStatusCluster}"),
      editorHeaderSource.indexOf("<EditorPaneMoreMenu"),
    );
    expect(statusCluster).not.toContain("onToggleDesktopToolbarVisible");
    expect(editorToolbarSource).toContain('data-editor-toolbar-toggle="collapse"');
    expect(editorToolbarSource).toContain('t("editor.collapseToolbar")');
    expect(editorToolbarSource).toContain("<PanelTopClose");
    expect(editorHeaderSource).toContain('data-editor-toolbar-toggle="expand"');
    expect(editorHeaderSource).toContain('t("editor.expandToolbar")');
    expect(editorHeaderSource).toContain("<PanelTopOpen");
  });

  test("prevents dropdown close focus restoration from stealing focus when opening note search", () => {
    expect(actionsSource).toContain("suppressCloseAutoFocusRef");
    expect(actionsSource).toContain("onCloseAutoFocus");
    expect(actionsSource).toContain("event.preventDefault()");
    expect(actionsSource).toContain("onSearch?.()");
    expect(editorSource).toContain("focusRequestToken={noteSearchFocusRequestToken}");
    expect(diagramSource).toContain("focusRequestToken={searchFocusRequestToken}");
  });
});
