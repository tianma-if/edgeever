import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

describe("startup and auth loading feedback (#1293)", () => {
  test("index.html renders a reduced-motion-safe boot spinner inside #root before JS mounts", () => {
    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
    expect(html).toContain('class="edgeever-boot-loader"');
    expect(html).toContain('role="status"');
    expect(html).toContain("edgeever-boot-spin");
    expect(html).toContain("prefers-reduced-motion: reduce");
    expect(html).not.toMatch(/emerald|brand-green|#16a06e/i);
  });

  test("AuthLoadingScreen shows a restrained spinner and localized loading detail", () => {
    const source = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
    expect(source).toContain('Loader2');
    expect(source).toContain('animate-spin text-muted-foreground motion-reduce:animate-none');
    expect(source).toContain('detail ?? `${t("common.loading")}…`');
    expect(source).toContain('role="status"');
  });
});
