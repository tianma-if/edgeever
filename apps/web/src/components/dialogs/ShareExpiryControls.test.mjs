import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "../../../../../packages/shared/src/i18n/en-US.ts";
import { TooltipProvider } from "../ui/tooltip.tsx";
import { ShareExpiryControls } from "./ShareExpiryControls.tsx";

const render = async (props) => {
  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  return renderToStaticMarkup(createElement(I18nextProvider, { i18n }, createElement(TooltipProvider, null,
    createElement(ShareExpiryControls, { expiresAt: null, expired: false, busy: false, invalid: false, onChange() {}, ...props }))));
};

describe("share expiry controls", () => {
  test("a share without expiry shows the picker and no expiry status", async () => {
    const html = await render();
    expect(html).toContain('aria-label="Expiry"');
    expect(html).not.toContain("Expires ");
    expect(html).not.toContain("This link has expired");
  });

  test("an active expiry shows its date", async () => {
    const html = await render({ expiresAt: "2999-01-01T12:00:00.000Z" });
    expect(html).toContain("Expires ");
    expect(html).not.toContain("This link has expired");
  });

  test("an expired share explains the visitor state and keeps the choices", async () => {
    const html = await render({ expiresAt: "2020-01-01T12:00:00.000Z", expired: true });
    expect(html).toContain("Expired ");
    expect(html).toContain("This link has expired. Visitors see an expiry message");
  });

  test("the custom date accepts today, whose end is still in the future", () => {
    const source = readFileSync(new URL("./ShareExpiryControls.tsx", import.meta.url), "utf8");
    expect(source).toContain("const today = toDateInputValue(new Date());");
    expect(source).toContain("min={today}");
  });

  test("a rejected date is reported", async () => {
    expect(await render({ invalid: true })).toContain("Choose a date in the future.");
  });

  test("the custom date picker shares the row and waits for the saved value", () => {
    const source = readFileSync(new URL("./ShareExpiryControls.tsx", import.meta.url), "utf8");
    expect(source).toContain("sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px]");
    expect(source).toContain("submittedCustomExpiresAt");
    expect(source).toContain("expiresAt !== submittedCustomExpiresAt");
  });
});

describe("share dialog expiry and views", () => {
  const dialog = readFileSync(new URL("./ShareMemoDialog.tsx", import.meta.url), "utf8");
  const notebookDialog = readFileSync(new URL("./ShareNotebookDialog.tsx", import.meta.url), "utf8");
  const assetDialog = readFileSync(new URL("./AssetShareDialog.tsx", import.meta.url), "utf8");
  const frame = readFileSync(new URL("./ShareDialogFrame.tsx", import.meta.url), "utf8");
  const settings = readFileSync(new URL("../settings/AssetShareManagement.tsx", import.meta.url), "utf8");

  test("all three create dialogs reuse the same frame and public-link controls", () => {
    for (const source of [dialog, notebookDialog, assetDialog]) {
      expect(source).toContain("<ShareDialogFrame");
      expect(source).toContain("<ShareDialogCurrentLink");
      expect(source).toContain("<ShareDialogViewStats");
    }
    expect(notebookDialog).not.toContain("allowCustomPassword");
    expect(notebookDialog).toContain("<SharePasswordControls");
    expect(notebookDialog).toContain("api.updateNotebookShare(notebookId, { expiresAt })");
  });

  test("the dialog reads expiry from the server and sends only the expiry", () => {
    expect(dialog).toContain("expired={share.expired === true}");
    expect(dialog).toContain("api.updateMemoShare(memoId, { expiresAt })");
    expect(dialog).toContain('expiryMutation.error.code === "share_expiry_invalid"');
  });

  test("the asset dialog keeps the raw text link and open action available under password protection", () => {
    expect(assetDialog).toContain('t("sharing.rawTextLinkLabel")');
    expect(assetDialog).toContain('t("assets.share.openRaw")');
    expect(assetDialog).not.toContain("!effectiveShare?.passwordProtected");
  });

  test("share dialogs expose the compact view-all shortcut and normal clickable links", () => {
    expect(frame).toContain('to="/settings?tab=sharing"');
    expect(frame).toContain('t("sharing.viewAll")');
    expect(frame).toContain("<a");
    expect(frame).toContain('target="_blank"');
    expect(frame).toContain('rel="noopener noreferrer"');
    expect(frame).toContain("group-hover:opacity-100");
    expect(frame).not.toContain("extraActions");
  });

  test("the dialog and the share list show how often a link was opened", () => {
    expect(dialog).toContain("<ShareDialogViewStats");
    expect(frame).toContain('t("sharing.viewsCount", { count: viewCount })');
    expect(frame).toContain('t("sharing.viewsCountUntracked")');
    expect(frame).toContain('t("sharing.viewsTimeUntracked")');
    expect(settings).toContain('t("sharing.viewsCount", { count: share.viewCount })');
    expect(settings).toContain('t("sharing.viewsCountUntracked")');
    expect(settings).toContain('t("sharing.viewsTimeUntracked")');
    expect(settings).toContain('t("sharing.expiredBadge")');
  });
});
