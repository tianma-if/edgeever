import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (relativePath: string) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

const loginSurfaces = [
  "apps/ios/EdgeEver/Features/Auth/LoginView.swift",
  "apps/mobile/src/screens/LoginScreen.tsx",
  "apps/web/src/components/LoginScreen.tsx",
];

const reviewNotes = [
  "apps/mobile/store-assets/app-store/metadata.en-US.md",
  "apps/mobile/store-assets/app-store/metadata.zh-CN.md",
  "apps/mobile/store-assets/app-store/metadata.ja.md",
];

describe("App Review login", () => {
  test("does not offer a fake example.com host or retired public demo credentials on login surfaces", () => {
    for (const path of [...loginSurfaces, ...reviewNotes]) {
      const content = read(path);
      expect(content, path).not.toContain("notes.example.com");
      expect(content, path).not.toContain("demo.edgeever.org");
      expect(content, path).not.toContain("demo#dZ6Q29Zjfor%");
    }
  });

  test("uses a clean self-hosted URL placeholder across all clients", () => {
    expect(read("packages/shared/src/public-demo.ts")).toContain(
      'export const SELF_HOSTED_INSTANCE_URL_PLACEHOLDER = "https://notes.yourdomain.com"',
    );
    expect(read("apps/ios/EdgeEver/Supporting/URL+Normalize.swift")).toContain(
      'static let instanceURLPlaceholder = "https://notes.yourdomain.com"',
    );
    expect(read("apps/ios/EdgeEver/Features/Auth/LoginView.swift")).toContain(
      "EdgeEverSelfHostedDefaults.instanceURLPlaceholder",
    );
    expect(read("apps/mobile/src/screens/LoginScreen.tsx")).toContain(
      "SELF_HOSTED_INSTANCE_URL_PLACEHOLDER",
    );
    expect(read("apps/mobile/src/screens/LoginScreen.tsx")).toContain(
      "placeholder={SELF_HOSTED_INSTANCE_URL_PLACEHOLDER}",
    );
    expect(read("packages/shared/src/i18n/en-US.ts")).toContain(
      'instanceUrlPlaceholder: "https://notes.yourdomain.com"',
    );
    expect(read("packages/shared/src/i18n/zh-CN.ts")).toContain(
      'instanceUrlPlaceholder: "https://notes.yourdomain.com"',
    );
    expect(read("apps/web/src/components/LoginScreen.tsx")).toContain(
      'placeholder={t("login.instanceUrlPlaceholder")}',
    );
  });

  test("keeps private App Review credentials out of public store metadata files", () => {
    for (const path of reviewNotes) {
      const content = read(path);
      expect(content, path).toContain("App Store Connect");
      expect(content, path).not.toContain("ee-demo");
    }
  });
});
