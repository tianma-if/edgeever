import { describe, expect, test } from "bun:test";
import {
  EDGEEVER_COPYRIGHT_NOTICE,
  EDGEEVER_LICENSE_NAME,
  EDGEEVER_LICENSE_SPDX,
  EDGEEVER_LICENSE_URL,
  EDGEEVER_SOURCE_URL,
  EDGEEVER_TRADEMARK_URL_EN,
  EDGEEVER_TRADEMARK_URL_ZH,
  getEdgeEverTrademarkUrl,
} from "./legal-notice.ts";

describe("EdgeEver AGPL-3.0 legal notice metadata", () => {
  test("exposes copyright, license, and source code references", () => {
    expect(EDGEEVER_COPYRIGHT_NOTICE).toContain("Copyright");
    expect(EDGEEVER_COPYRIGHT_NOTICE).toContain("EdgeEver");
    expect(EDGEEVER_LICENSE_SPDX).toBe("AGPL-3.0");
    expect(EDGEEVER_LICENSE_NAME).toContain("Affero General Public License");
    expect(EDGEEVER_SOURCE_URL).toBe("https://github.com/tianma-if/edgeever");
    expect(EDGEEVER_LICENSE_URL).toBe("https://github.com/tianma-if/edgeever/blob/main/LICENSE");
  });

  test("selects Chinese or English trademark policy URL based on locale", () => {
    expect(getEdgeEverTrademarkUrl("zh-CN")).toBe(EDGEEVER_TRADEMARK_URL_ZH);
    expect(getEdgeEverTrademarkUrl("zh-TW")).toBe(EDGEEVER_TRADEMARK_URL_ZH);
    expect(getEdgeEverTrademarkUrl("en-US")).toBe(EDGEEVER_TRADEMARK_URL_EN);
    expect(getEdgeEverTrademarkUrl("ja")).toBe(EDGEEVER_TRADEMARK_URL_EN);
    expect(getEdgeEverTrademarkUrl(null)).toBe(EDGEEVER_TRADEMARK_URL_EN);
  });
});
