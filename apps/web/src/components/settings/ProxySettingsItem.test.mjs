import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

describe("proxy settings item", () => {
  test("uses shared settings item classes and the desktop proxy bridge", () => {
    const source = readFileSync(new URL("./ProxySettingsItem.tsx", import.meta.url), "utf8");
    const preferences = readFileSync(new URL("./PreferenceCard.tsx", import.meta.url), "utf8");

    expect(source).toContain('t("settings.proxy.title")');
    expect(source).toContain('t("settings.proxy.description")');
    expect(source).toContain('t("settings.proxy.tunNotice")');
    expect(source).toContain('t("settings.proxy.modeSystem")');
    expect(source).toContain('t("settings.proxy.modeCustom")');
    expect(source).toContain('t("settings.proxy.modeDirect")');
    expect(source).toContain('t("settings.proxy.modeAria")');
    expect(source).toContain('t("settings.proxy.addressLabel")');
    expect(source).toContain('t("settings.proxy.addressPlaceholder")');
    expect(source).toContain('t("settings.proxy.addressAria")');
    expect(source).toContain('t("settings.proxy.bypassLabel")');
    expect(source).toContain('t("settings.proxy.bypassPlaceholder")');
    expect(source).toContain('t("settings.proxy.bypassAria")');
    expect(source).toContain('t("settings.proxy.invalidAddress")');
    expect(source).toContain('t("settings.proxy.saveFailed")');
    expect(source).toContain('t("settings.proxy.save")');
    expect(source).toContain("window.edgeeverDesktop?.proxyPreference");
    expect(source).toContain("bridge.setProxyPreference({ mode: nextMode, address: addressDraft, bypassRules: bypassDraft })");
    // Mode changes and typing stay in drafts; only the save button commits,
    // so a half-typed address is never sent when the mode changes or an
    // input loses focus.
    expect(source).toContain("disabled={busy || !dirty}");
    expect(source).toContain("if (next === \"system\" || next === \"custom\" || next === \"direct\") setModeDraft(next)");
    expect(source).not.toContain("onBlur");
    expect(source).not.toContain("void commit(mode); });");
    expect(source).toContain('role="status"');
    expect(source).toContain("SETTINGS_ITEM_ICON_CLASSNAME");
    expect(source).toContain("SETTINGS_ITEM_TITLE_CLASSNAME");
    expect(source).toContain("SETTINGS_ITEM_DESCRIPTION_CLASSNAME");
    expect(preferences).toContain("<ProxySettingsItem />");
    expect(preferences).toContain('import { ProxySettingsItem } from "./ProxySettingsItem"');
  });

  test("every locale ships the proxy strings the settings item renders", () => {
    const locales = ["de", "en-US", "es", "fr", "ja", "pl", "ru", "zh-CN", "zh-TW"];
    const keys = [
      "title",
      "description",
      "tunNotice",
      "modeSystem",
      "modeCustom",
      "modeDirect",
      "modeAria",
      "addressLabel",
      "addressPlaceholder",
      "addressAria",
      "bypassLabel",
      "bypassPlaceholder",
      "bypassAria",
      "invalidAddress",
      "saveFailed",
      "save",
    ];
    for (const locale of locales) {
      const source = readFileSync(new URL(`../../../../../packages/shared/src/i18n/${locale}.ts`, import.meta.url), "utf8");
      const proxyBlock = source.match(/proxy: \{([\s\S]*?)\n    \},/) ?? source.match(/"proxy": \{([\s\S]*?)\n    \},/);
      expect(proxyBlock, `settings.proxy block missing in ${locale}.ts`).not.toBeNull();
      for (const key of keys) {
        expect(proxyBlock[1].includes(`${key}:`) || proxyBlock[1].includes(`"${key}":`), `${locale}.ts missing settings.proxy.${key}`).toBe(true);
      }
    }
  });
});
