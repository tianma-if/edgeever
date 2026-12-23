import { matchSupportedLocale, type SupportedLocale } from "./i18n/locales";

export const EDGEEVER_COPYRIGHT_NOTICE = "Copyright © 2026 EdgeEver Contributors";

export const EDGEEVER_LICENSE_SPDX = "AGPL-3.0";

export const EDGEEVER_LICENSE_NAME = "GNU Affero General Public License v3.0";

export const EDGEEVER_SOURCE_URL = "https://github.com/tianma-if/edgeever";

export const EDGEEVER_LICENSE_URL = "https://github.com/tianma-if/edgeever/blob/main/LICENSE";

export const EDGEEVER_TRADEMARK_URL_EN = "https://github.com/tianma-if/edgeever/blob/main/TRADEMARK.md";

export const EDGEEVER_TRADEMARK_URL_ZH = "https://github.com/tianma-if/edgeever/blob/main/TRADEMARK.zh-CN.md";

const TRADEMARK_URL_BY_LOCALE: Record<SupportedLocale, string> = {
  "zh-CN": EDGEEVER_TRADEMARK_URL_ZH,
  "zh-TW": EDGEEVER_TRADEMARK_URL_ZH,
  "en-US": EDGEEVER_TRADEMARK_URL_EN,
  ja: EDGEEVER_TRADEMARK_URL_EN,
  pl: EDGEEVER_TRADEMARK_URL_EN,
  ru: EDGEEVER_TRADEMARK_URL_EN,
  es: EDGEEVER_TRADEMARK_URL_EN,
  de: EDGEEVER_TRADEMARK_URL_EN,
  fr: EDGEEVER_TRADEMARK_URL_EN,
};

export const getEdgeEverTrademarkUrl = (language?: string | null): string => {
  const matched = matchSupportedLocale(language);
  return matched ? TRADEMARK_URL_BY_LOCALE[matched] : EDGEEVER_TRADEMARK_URL_EN;
};
