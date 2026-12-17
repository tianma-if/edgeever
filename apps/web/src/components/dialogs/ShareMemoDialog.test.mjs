import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getPublicShareUrl } from "./ShareMemoDialog.tsx";

const source = readFileSync(new URL("./ShareMemoDialog.tsx", import.meta.url), "utf8");

describe("ShareMemoDialog raw markdown link support", () => {
  test("uses the shared share-dialog frame and one-line link/password copy format", () => {
    expect(source).toContain("<ShareDialogFrame");
    expect(source).toContain('`${t("sharing.linkPrefix")}${shareUrl} ${t("sharing.passwordPrefix")}${revealedPassword}`');
  });

  test("generates public share URLs and .md alternates", () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    try {
      delete globalThis.window;
      const url = getPublicShareUrl("my-custom-note");
      expect(url).toBe("/share/note/my-custom-note");
      expect(`${url}.md`).toBe("/share/note/my-custom-note.md");

      globalThis.window = { location: { origin: "https://notes.example.com" } };
      expect(getPublicShareUrl("我的笔记")).toBe(`https://notes.example.com/share/note/${encodeURIComponent("我的笔记")}`);
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
      else delete globalThis.window;
    }
  });

  test("renders the raw markdown link row with a copy control and i18n labels", () => {
    expect(source).toContain('t("sharing.rawMarkdownLinkLabel")');
    expect(source).toContain('help={t("sharing.markdownHint")}');
    expect(source).toContain('copyLabel={t("sharing.copyMarkdownLink")}');
    expect(source).toContain('onCopy={() => void copyValue("markdown", markdownUrl)}');
    expect(source).toContain("{share.passwordProtected ? null : (");
    expect(source).not.toContain("disabled={Boolean(share.passwordProtected)}");
  });

  test("renders open markdown button in actions footer when not password protected", () => {
    expect(source).toContain('t("sharing.openMarkdown")');
    expect(source).toContain('window.open(markdownUrl, "_blank", "noopener,noreferrer")');
    expect(source).toContain('!share.passwordProtected');
  });

  test("hides the raw markdown row and markdown action when password protection is active", () => {
    expect(source).not.toContain("markdownPasswordProtectedHint");
    expect(source).toContain("{share.passwordProtected ? null : (");
    expect(source).toContain("{!share.passwordProtected ? (");
  });
});
