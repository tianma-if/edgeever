import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

const legalSectionSource = readFileSync(new URL("./LegalNoticeSection.tsx", import.meta.url), "utf8");
const systemInfoSource = readFileSync(new URL("./SystemInfoPanel.tsx", import.meta.url), "utf8");

describe("AGPL-3.0 appropriate legal notices in Web UI", () => {
  test("renders a minimal footer with a license notice dialog in SystemInfoPanel", () => {
    expect(systemInfoSource).toContain("LegalNoticeSection");
    expect(systemInfoSource).toContain("<LegalNoticeSection />");
    expect(legalSectionSource).toContain("EDGEEVER_COPYRIGHT_NOTICE");
    expect(legalSectionSource).toContain("EDGEEVER_LICENSE_SPDX");
    expect(legalSectionSource).toContain('t("legal.summary")');
    expect(legalSectionSource).toContain('t("legal.networkSourceOffer")');
    expect(legalSectionSource).toContain("EDGEEVER_LICENSE_URL");
    expect(legalSectionSource).toContain("EDGEEVER_SOURCE_URL");
    expect(legalSectionSource).toContain("getEdgeEverTrademarkUrl");
  });
});
