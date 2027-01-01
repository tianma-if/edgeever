import { describe, expect, test } from "bun:test";
import { de } from "./de.ts";
import { enUS } from "./en-US.ts";
import { es } from "./es.ts";
import { fr } from "./fr.ts";
import { ja } from "./ja.ts";
import { pl } from "./pl.ts";
import { ru } from "./ru.ts";
import { zhCN } from "./zh-CN.ts";
import { zhTW } from "./zh-TW.ts";
import { supportedLocales } from "./locales.ts";

const allCatalogs = { zhCN, zhTW, enUS, ja, pl, ru, es, de, fr };

const collectKeys = (value, prefix = "") => {
  if (Array.isArray(value)) {
    if (value.some((item) => item && typeof item === "object")) {
      return value.flatMap((item, index) => collectKeys(item, `${prefix}[${index}]`));
    }
    return [`${prefix}#${value.length}`];
  }
  if (!value || typeof value !== "object") {
    return [prefix];
  }
  return Object.keys(value).flatMap((key) => collectKeys(value[key], prefix ? `${prefix}.${key}` : key));
};

describe("shared i18n catalogs", () => {
  test("ships Japanese alongside Chinese and English with matching keys", () => {
    expect(supportedLocales).toEqual(["zh-CN", "zh-TW", "en-US", "ja", "pl", "ru", "es", "de", "fr"]);
    expect(collectKeys(ja)).toEqual(collectKeys(enUS));
    expect(collectKeys(ja)).toEqual(collectKeys(zhCN));
    expect(ja.login.title).toContain("サインイン");
    expect(ja.editor.imageScale).toContain("画像");
    expect(collectKeys(zhTW)).toEqual(collectKeys(enUS));
    expect(zhTW.login.title).toContain("登入");
    expect(collectKeys(pl)).toEqual(collectKeys(enUS));
    expect(pl.login.title).toContain("Zaloguj");
    expect(collectKeys(ru)).toEqual(collectKeys(enUS));
    expect(ru.login.title).toContain("Вход");
    expect(collectKeys(es)).toEqual(collectKeys(enUS));
    expect(es.login.title).toContain("Iniciar");
    expect(collectKeys(de)).toEqual(collectKeys(enUS));
    expect(de.login.title).toContain("anmelden");
    expect(collectKeys(fr)).toEqual(collectKeys(enUS));
    expect(fr.login.title).toContain("connecter");
  });

  test("identifies the copied item and the size of a batch in every locale", () => {
    for (const [locale, catalog] of Object.entries(allCatalogs)) {
      for (const message of [catalog.notebookTree.idCopied, catalog.editor.noteIdCopied]) {
        expect(message, locale).toContain("{{name}}");
        expect(message, locale).toContain("{{id}}");
      }
      expect(catalog.memoList.idsCopied, locale).toContain("{{count}}");
      expect(catalog.memoList.copyIds.length, locale).toBeGreaterThan(0);
      expect(catalog.memoList.idsCopyFailed.length, locale).toBeGreaterThan(0);
      expect(catalog.memoList.idsUnavailable.length, locale).toBeGreaterThan(0);
    }
  });

  test("ships custom request header limit messages in all nine catalogs", () => {
    for (const [locale, catalog] of Object.entries(allCatalogs)) {
      expect(typeof catalog.aiModel.customHeadersTooMany, locale).toBe("string");
      expect(catalog.aiModel.customHeadersTooMany, locale).toContain("{{count}}");
      expect(typeof catalog.aiModel.customHeadersTooLarge, locale).toBe("string");
      expect(catalog.aiModel.customHeadersTooLarge.length, locale).toBeGreaterThan(0);
    }
  });

  test("ships AGPL-3.0 appropriate legal notices in all nine catalogs", () => {
    for (const [locale, catalog] of Object.entries(allCatalogs)) {
      expect(catalog.legal.title.length, locale).toBeGreaterThan(0);
      expect(catalog.legal.summary, locale).toContain("AGPL-3.0");
      expect(catalog.legal.networkSourceOffer, locale).toContain("AGPL-3.0");
      expect(catalog.legal.viewLicense, locale).toContain("AGPL-3.0");
      expect(catalog.legal.sourceCode.length, locale).toBeGreaterThan(0);
      expect(catalog.legal.trademarkPolicy.length, locale).toBeGreaterThan(0);
      expect(catalog.legal.noWarrantyShort, locale).toContain("AGPL-3.0");
    }
  });
});
