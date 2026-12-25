import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const readSource = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const memoListSource = [
  readSource("../apps/web/src/components/MemoListPane.tsx"),
  readSource("../apps/web/src/components/memo-list/MemoListContextMenu.tsx"),
  readSource("../apps/web/src/components/memo-list/memo-action-groups.tsx"),
].join("\n");
const workspaceSource = [
  readSource("../apps/web/src/components/WorkspaceApp.tsx"),
  readSource("../apps/web/src/components/workspace/WorkspaceSidebarAndList.tsx"),
].join("\n");
const editorActionsSource = readSource("../apps/web/src/components/editor/useEditorDocumentActions.ts");

describe("memo list WeChat copy", () => {
  test("adds the publish copy action to text-note card menus", () => {
    expect(memoListSource).toContain('t("editor.copyToWeChat")');
    expect(memoListSource).toContain('t("editor.copyToWeChatTooltip")');
    expect(memoListSource).toContain("<ClipboardType");
    expect(memoListSource).toContain("canCopyToWeChat = !memo.diagramKind && !memo.structuredTable && !memo.infographic && !memo.poster && !memo.whiteboard");
    expect(memoListSource).toContain("onCopyToWeChat: (memo) => void handleCopyContextMemoToWeChat(memo)");
    expect(memoListSource).toContain('wechatCopyNotice === "copied" ? "editor.copiedToWeChatNotice" : "editor.copyToWeChatFailed"');
  });

  test("copies the open text note through the editor and other notes from saved markdown", () => {
    expect(workspaceSource).toContain('action: "copy-wechat"');
    expect(workspaceSource).toContain("copyMarkdownToWeChat(memo.contentMarkdown)");
    expect(workspaceSource).toContain("return \"editor\"");
    expect(editorActionsSource).toContain("copyWeChat: () => void handleCopyToWeChat()");
  });
});
