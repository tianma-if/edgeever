import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { enUS } from "../packages/shared/src/i18n/en-US";
import { zhCN } from "../packages/shared/src/i18n/zh-CN";

const readSource = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const editorSource = [
  readSource("../apps/web/src/components/EditorPane.tsx"),
  readSource("../apps/web/src/components/editor/EditorPaneHeader.tsx"),
  readSource("../apps/web/src/components/editor/EditorPaneMoreMenu.tsx"),
  readSource("../apps/web/src/components/editor/EditorPaneOverlays.tsx"),
].join("\n");
const editorActionsSource = readSource("../apps/web/src/components/editor/useEditorDocumentActions.ts");
const memoListSource = [
  readSource("../apps/web/src/components/MemoListPane.tsx"),
  readSource("../apps/web/src/components/memo-list/memo-action-groups.tsx"),
  readSource("../apps/web/src/components/memo-list/MemoListContextMenu.tsx"),
].join("\n");
const shareDialogSource = readSource("../apps/web/src/components/dialogs/ShareMemoDialog.tsx");
const sharePasswordControlsSource = readSource("../apps/web/src/components/dialogs/SharePasswordControls.tsx");
const publicShareSource = readSource("../apps/web/src/components/PublicSharePage.tsx");

describe("note sharing menu", () => {
  test("keeps sharing available while reading is locked and on the phone", () => {
    expect(editorActionsSource).toContain("if (canShareMemo) setShareOpen(true)");
    expect(editorActionsSource).not.toContain("if (!effectiveReadOnly) setShareOpen(true)");
    expect(editorSource).toContain("canShareMemo: Boolean(memo && !prefs.readOnly)");
    // The header keeps exactly one share entry: the direct button when it fits, the menu item otherwise.
    expect(editorSource).toMatch(/\{!readOnly && !showDirectShareButton && \(\s*<DropdownMenuItem/);
    expect(editorSource).toContain("const showDirectShareButton = !readOnly && !mobileEditingActive && editorHeaderWidth >= 760;");
    expect(editorSource).toContain("isMemoShared ? <Globe");
    expect(editorSource).toContain("aria-pressed={isMemoShared}");
    expect(editorSource).toContain('aria-label={t(isLocalMemoId(memo.id) ? "sharing.afterSync" : isMemoShared ? "sharing.manage" : "sharing.action")}');
  });

  test("shows a toast after copying the note for other platforms", () => {
    expect(editorSource).toContain('wechatCopyState === "copied" || wechatCopyState === "error"');
    expect(editorSource).toContain('t(wechatCopyState === "copied" ? "editor.copiedToWeChatNotice" : "editor.copyToWeChatFailed")');
    expect(editorSource).toContain('t("editor.copyToWeChatTooltip")');
    expect(editorSource).toContain("<ClipboardType");
    expect(zhCN.editor.copyToWeChat).toBe("带排版复制");
    expect(zhCN.editor.copiedToWeChat).toBe("已复制");
    expect(enUS.editor.copiedToWeChat).toBe("Copied");
  });

  test("explains why sharing a newly created local note is disabled", () => {
    expect(zhCN.sharing.afterSync).toBe("同步后可分享笔记");
    expect(enUS.sharing.afterSync).toBe("Share note after sync");
    expect(editorSource).toContain('isLocalMemoId(memo.id) ? "sharing.afterSync"');
    expect(memoListSource).toContain(
      'label: t(localMemo ? "sharing.afterSync" : shared ? "sharing.manage" : "sharing.action")',
    );
  });

  test("share dialog can enable an auto-generated access password", () => {
    expect(zhCN.sharing.passwordToggle).toBe("访问密码");
    expect(enUS.sharing.passwordToggle).toBe("Access password");
    expect(shareDialogSource).toContain("<SharePasswordControls");
    expect(sharePasswordControlsSource).toContain('t("sharing.passwordToggle")');
    expect(shareDialogSource).toContain("api.updateMemoShare(memoId, { passwordProtected, ...(password ? { password } : {}) })");
    expect(publicShareSource).toContain("api.unlockPublicMemoShare");
    expect(publicShareSource).toContain("parsePublishedNoteBodyFont(share.bodyFont)");
    expect(publicShareSource).toContain("applyEditorBodyFontPreference");
    expect(publicShareSource).toContain("choice: publishedBodyFont");
  });
});
