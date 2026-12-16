import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { computeDetailsRailTooltipAnchor } from "./DetailsRailTooltip";

describe("DetailsRailTooltip", () => {
  test("anchors near pointer Y inside the visible viewport slice of a tall rail", () => {
    const anchor = computeDetailsRailTooltipAnchor(
      { left: 32, top: -600, bottom: 1400, width: 24, height: 2000 },
      420,
      900,
    );
    expect(anchor).toEqual({
      left: 32,
      top: 408,
      width: 24,
      height: 24,
    });
  });

  test("anchors near the visible midpoint on keyboard focus without pointer coordinates", () => {
    const anchor = computeDetailsRailTooltipAnchor(
      { left: 32, top: 100, bottom: 500, width: 24, height: 400 },
      null,
      900,
    );
    expect(anchor).toEqual({
      left: 32,
      top: 288,
      width: 24,
      height: 24,
    });
  });

  test("returns null when the rail is completely outside the viewport", () => {
    expect(
      computeDetailsRailTooltipAnchor(
        { left: 32, top: 1000, bottom: 1200, width: 24, height: 200 },
        null,
        900,
      ),
    ).toBeNull();
  });

  test("uses shadcn Tooltip without native HTML title attributes", () => {
    const source = readFileSync(join(import.meta.dir, "DetailsRailTooltip.tsx"), "utf8");
    expect(source).toContain("@/components/ui/tooltip");
    expect(source).not.toMatch(/\btitle\s*=/);
    expect(source).not.toContain('setAttribute("title"');
  });
});
