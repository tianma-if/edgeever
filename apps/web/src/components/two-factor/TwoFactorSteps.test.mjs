import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ApiRequestError } from "../../lib/api.ts";
import {
  formatTotpSecret,
  isTotpSetupExpired,
  isTotpSetupExpiredError,
} from "./TwoFactorSteps.tsx";

const stepsSource = readFileSync(new URL("./TwoFactorSteps.tsx", import.meta.url), "utf8");
const cardSource = readFileSync(new URL("../settings/TwoFactorCard.tsx", import.meta.url), "utf8");
const rebindSource = readFileSync(new URL("../TotpRebindScreen.tsx", import.meta.url), "utf8");

describe("TOTP manual setup key display and copy", () => {
  test("normalizes secrets into a continuous uppercase string without spaces", () => {
    expect(formatTotpSecret("64NELIUY5Y3HFWSSMMAWURWK6ZJE5UWM")).toBe("64NELIUY5Y3HFWSSMMAWURWK6ZJE5UWM");
    expect(formatTotpSecret("jbsw y3dp ehpk 3pxp")).toBe("JBSWY3DPEHPK3PXP");
    expect(formatTotpSecret("abcdef")).toBe("ABCDEF");
    expect(formatTotpSecret("")).toBe("");
  });

  test("displays and copies the exact same unspaced secret on web, Android, and iOS", () => {
    expect(stepsSource).toContain("const normalizedSecret = formatTotpSecret(setup.secret);");
    expect(stepsSource).toContain("{normalizedSecret}");
    expect(stepsSource).toContain('<CopyButton text={normalizedSecret} label={t("twoFactor.copy")} disabled={expired} />');

    const mobileSource = readFileSync(new URL("../../../../mobile/src/components/TotpFlowParts.tsx", import.meta.url), "utf8");
    expect(mobileSource).toContain("const manualKey = formatTotpManualKey(setup.secret);");
    expect(mobileSource).toContain("onPress={() => void copy(manualKey)}");

    const iosSource = readFileSync(new URL("../../../../ios/EdgeEver/Features/Security/TotpComponents.swift", import.meta.url), "utf8");
    expect(iosSource).toContain("Text(normalizedSecret)");
    expect(iosSource).toContain("UIPasteboard.general.string = normalizedSecret");
  });

  test("detects setup expiry from expiresAt and server expiry errors", () => {
    const expiresAt = "2026-12-24T17:15:00.000Z";
    expect(isTotpSetupExpired(expiresAt, Date.parse("2026-12-24T17:14:59.999Z"))).toBe(false);
    expect(isTotpSetupExpired(expiresAt, Date.parse("2026-12-24T17:15:00.000Z"))).toBe(true);
    expect(isTotpSetupExpired(expiresAt, Date.parse("2026-12-24T17:20:00.000Z"))).toBe(true);
    expect(isTotpSetupExpired(null)).toBe(false);
    expect(isTotpSetupExpired("invalid")).toBe(false);

    expect(isTotpSetupExpiredError(new ApiRequestError("expired", 400, "totp_setup_expired"))).toBe(true);
    expect(isTotpSetupExpiredError(new ApiRequestError("expired", 400, "recovery_codes_expired"))).toBe(true);
    expect(isTotpSetupExpiredError(new ApiRequestError("bad code", 400, "invalid_totp_code"))).toBe(false);
    expect(isTotpSetupExpiredError(new Error("other"))).toBe(false);
  });

  test("dims expired QR/key and switches primary CTA to restart in both web flows", () => {
    expect(stepsSource).toContain('t("twoFactor.setupExpiredBadge")');
    expect(stepsSource).toContain("disabled={expired}");

    expect(cardSource).toContain("useTotpSetupExpired(stage === \"bind\" ? setup?.expiresAt : null)");
    expect(cardSource).toContain('t("twoFactor.restartSetup")');
    expect(cardSource).toContain("expired={bindExpired}");

    expect(rebindSource).toContain("useTotpSetupExpired(stage === \"bind\" ? setup?.expiresAt : null)");
    expect(rebindSource).toContain('t("twoFactor.restartSetup")');
    expect(rebindSource).toContain("expired={bindExpired}");
  });

  test("keeps two-factor UI strictly neutral charcoal with no green accents", () => {
    const forbiddenWebGreen = /(?:emerald|green)-\d|--brand-green|#16a06e|#10b981|#059669|#15803d/i;
    expect(stepsSource).not.toMatch(forbiddenWebGreen);
    expect(cardSource).not.toMatch(forbiddenWebGreen);
    expect(rebindSource).not.toMatch(forbiddenWebGreen);

    const mobileFiles = [
      "../../../../mobile/src/components/TotpFlowParts.tsx",
      "../../../../mobile/src/screens/TotpSettingsPanel.tsx",
      "../../../../mobile/src/screens/MfaRebindScreen.tsx",
    ];
    const forbiddenMobileGreen = /#(?:16a06e|10b981|059669|047857|15803d|ecfdf5|d1fae5|a7f3d0)/i;
    for (const file of mobileFiles) {
      expect(readFileSync(new URL(file, import.meta.url), "utf8")).not.toMatch(forbiddenMobileGreen);
    }

    const iosFiles = [
      "../../../../ios/EdgeEver/Features/Security/TotpComponents.swift",
      "../../../../ios/EdgeEver/Features/Security/TotpSettingsPanel.swift",
    ];
    for (const file of iosFiles) {
      expect(readFileSync(new URL(file, import.meta.url), "utf8")).not.toContain("AppTheme.accent");
    }
  });
});
