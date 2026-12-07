import { describe, expect, test } from "bun:test";
import {
  buildOutlineRailBars,
  buildOutlineTree,
  findActiveOutlineItem,
  isPointWithinHoverSafeZone,
  MAX_OUTLINE_RAIL_BARS,
  normalizeWheelDelta,
} from "./editor-outline";

const heading = (level, pos, text) => ({ level, pos, text });

describe("editor outline hierarchy", () => {
  test("nests headings beneath the closest preceding shallower heading", () => {
    const tree = buildOutlineTree([
      heading(1, 0, "Project"),
      heading(2, 10, "Plan"),
      heading(3, 20, "Draft"),
      heading(2, 30, "Review"),
      heading(1, 40, "Archive"),
    ]);

    expect(tree.map((item) => item.text)).toEqual(["Project", "Archive"]);
    expect(tree[0]?.children.map((item) => item.text)).toEqual(["Plan", "Review"]);
    expect(tree[0]?.children[0]?.children.map((item) => item.text)).toEqual(["Draft"]);
  });

  test("keeps skipped heading levels attached to the nearest valid ancestor", () => {
    const tree = buildOutlineTree([
      heading(2, 0, "Standalone"),
      heading(4, 10, "Detail"),
      heading(3, 20, "Sibling detail"),
      heading(2, 30, "Next section"),
    ]);

    expect(tree.map((item) => item.text)).toEqual(["Standalone", "Next section"]);
    expect(tree[0]?.children.map((item) => item.text)).toEqual(["Detail", "Sibling detail"]);
  });
});

describe("editor outline mini-rail bars", () => {
  test("maps heading depths and active position 1:1 when within the bar cap", () => {
    const tree = buildOutlineTree([
      heading(2, 0, "Intro"),
      heading(3, 10, "Details"),
      heading(4, 20, "Deep"),
      heading(5, 30, "Deeper"),
      heading(2, 40, "Outro"),
    ]);

    const bars = buildOutlineRailBars(tree, 20);
    expect(bars).toEqual([
      { key: "0", depth: 0, active: false },
      { key: "10", depth: 1, active: false },
      { key: "20", depth: 2, active: true },
      { key: "30", depth: 2, active: false },
      { key: "40", depth: 0, active: false },
    ]);
  });

  test("caps long documents cleanly while keeping exactly one active bucket", () => {
    const items = Array.from({ length: 60 }, (_, index) =>
      heading(index % 10 === 0 ? 1 : index % 3 === 0 ? 2 : 3, index * 10, `Heading ${index + 1}`),
    );
    const tree = buildOutlineTree(items);

    const bars = buildOutlineRailBars(tree, 370);
    expect(bars).toHaveLength(MAX_OUTLINE_RAIL_BARS);
    expect(bars.filter((bar) => bar.active)).toHaveLength(1);
    expect(bars[0]?.depth).toBe(0);
  });

  test("returns an empty array for an empty outline", () => {
    expect(buildOutlineRailBars([], null)).toEqual([]);
  });
});

describe("editor outline hover safe zone", () => {
  const bounds = { top: 100, right: 400, bottom: 320, left: 100 };

  test("treats points inside the bounds and asymmetric right-edge bridge as safe", () => {
    const padding = { top: 12, right: 24, bottom: 12, left: 12 };
    expect(isPointWithinHoverSafeZone({ x: 250, y: 200 }, bounds, padding)).toBe(true);
    expect(isPointWithinHoverSafeZone({ x: 420, y: 200 }, bounds, padding)).toBe(true);
    expect(isPointWithinHoverSafeZone({ x: 90, y: 90 }, bounds, padding)).toBe(true);
  });

  test("rejects points outside the padded safe zone", () => {
    const padding = { top: 12, right: 24, bottom: 12, left: 12 };
    expect(isPointWithinHoverSafeZone({ x: 87, y: 200 }, bounds, padding)).toBe(false);
    expect(isPointWithinHoverSafeZone({ x: 425, y: 200 }, bounds, padding)).toBe(false);
    expect(isPointWithinHoverSafeZone({ x: 250, y: 87 }, bounds, padding)).toBe(false);
    expect(isPointWithinHoverSafeZone({ x: 250, y: 333 }, bounds, padding)).toBe(false);
  });
});

describe("active outline heading lookup", () => {
  test("finds the last heading at or above the threshold with logarithmic probes", () => {
    const items = Array.from({ length: 128 }, (_, index) => heading(2, index * 10, `Chapter ${index + 1}`));
    let probes = 0;

    const active = findActiveOutlineItem(
      items,
      (_item, index) => {
        probes += 1;
        return (index - 73) * 120;
      },
      96,
    );

    expect(active?.pos).toBe(730);
    expect(probes).toBeLessThanOrEqual(10);
  });

  test("returns null when all headings are below the threshold", () => {
    const items = [heading(2, 0, "A"), heading(2, 10, "B"), heading(2, 20, "C")];
    const active = findActiveOutlineItem(items, (_item, index) => 120 + index * 100, 96);
    expect(active).toBeNull();
  });

  test("skips hidden or detached headings whose top measurement is null", () => {
    const items = [heading(2, 0, "A"), heading(2, 10, "Hidden 1"), heading(2, 20, "B"), heading(2, 30, "C")];
    const tops = [10, null, 80, 220];

    expect(findActiveOutlineItem(items, (_item, index) => tops[index] ?? null, 96)?.pos).toBe(20);
    expect(findActiveOutlineItem(items, () => null, 96)).toBeNull();
  });
});

describe("wheel delta normalization", () => {
  test("normalizes pixel, line, and page wheel deltas cleanly", () => {
    expect(normalizeWheelDelta(48, 0, 600)).toBe(48);
    expect(normalizeWheelDelta(3, 1, 600)).toBe(120);
    expect(normalizeWheelDelta(-1, 2, 600)).toBe(-600);
    expect(normalizeWheelDelta(0, 1, 600)).toBe(0);
    expect(normalizeWheelDelta(Number.NaN, 0, 600)).toBe(0);
  });
});
