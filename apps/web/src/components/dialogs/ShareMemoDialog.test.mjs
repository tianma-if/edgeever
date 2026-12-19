import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getPublicRawShareUrl, getPublicShareUrl } from "./ShareMemoDialog.tsx";

const source = readFileSync(new URL("./ShareMemoDialog.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("ShareMemoDialog raw markdown link support", () => {
  test("uses the shared share-dialog frame and one-line link/password copy format", () => {
    expect(source).toContain("<ShareDialogFrame");
    expect(source).toContain('`${t("sharing.linkPrefix")}${shareUrl} ${t("sharing.passwordPrefix")}${revealedPassword}`');
  });

  test("generates public share URLs, canonical /raw links, and .md compatibility", () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    try {
      delete globalThis.window;
      const url = getPublicShareUrl("my-custom-note");
      expect(url).toBe("/share/note/my-custom-note");
      expect(`${url}.md`).toBe("/share/note/my-custom-note.md");
      expect(getPublicRawShareUrl("my-custom-note")).toBe("/share/note/my-custom-note/raw");

      globalThis.window = { location: { origin: "https://notes.example.com" } };
      expect(getPublicShareUrl("我的笔记")).toBe(`https://notes.example.com/share/note/${encodeURIComponent("我的笔记")}`);
      expect(getPublicRawShareUrl("我的笔记")).toBe(`https://notes.example.com/share/note/${encodeURIComponent("我的笔记")}/raw`);
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
      else delete globalThis.window;
    }
  });

  test("renders the raw text link row with copy and open controls in the link row", () => {
    expect(source).toContain('t("sharing.rawTextLinkLabel")');
    expect(source).toContain('copyLabel={t("sharing.copyMarkdownLink")}');
    expect(source).toContain('openLabel={t("sharing.openRawText")}');
    expect(source).toContain('onCopy={() => void copyValue("markdown", rawUrl)}');
    expect(source).toContain('window.open(rawUrl, "_blank", "noopener,noreferrer")');
    expect(source).toContain('emphasis="secondary"');
    expect(source).toContain('help={t(share.passwordProtected ? "sharing.markdownPasswordProtectedHint" : "sharing.markdownHint")}');
  });

  test("keeps the footer for dialog-level revoke with confirmation", () => {
    expect(source).not.toContain('t("sharing.openMarkdown")');
    expect(source).toContain("useRevokeConfirm(");
    expect(source).toContain("onClick={revokeConfirm.request}");
    expect(source).toContain("<ShareRevokeConfirmDialog");
  });

  test("keeps the raw text row visible but unavailable under password protection", () => {
    expect(source).toContain('t(share.passwordProtected ? "sharing.markdownPasswordProtectedHint" : "sharing.markdownHint")');
    expect(source).toContain("copyDisabled={share.passwordProtected}");
    expect(source).toContain("onOpen={share.passwordProtected ? undefined :");
    expect(source).not.toContain("{!share.passwordProtected ? (");
  });

  test("hides the QR code when password protection is active", () => {
    expect(source).toContain("{share.passwordProtected ? null : (");
    expect(source).toContain("<ShareQrCode");
  });
});
