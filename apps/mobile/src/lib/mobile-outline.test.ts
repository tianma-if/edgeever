import { describe, expect, test as it } from "bun:test";
import {
  areMobileOutlineItemsEqual,
  buildMobileOutlineTree,
  collectOutlineParentPositions,
  findActiveMobileOutlineItem,
  flattenVisibleOutlineTree,
  parseMobileOutlinePayload,
  stripMobileOutlineLeadingEmoji,
  type MobileOutlineItem,
} from "./mobile-outline";

describe("mobile-outline", () => {
  const sample: MobileOutlineItem[] = [
    { level: 1, pos: 1, text: "Intro" },
    { level: 3, pos: 20, text: "Deep Child" },
    { level: 2, pos: 40, text: "Section B" },
    { level: 2, pos: 60, text: "Section C" },
  ];

  it("builds a normalized heading tree without empty levels", () => {
    const tree = buildMobileOutlineTree(sample);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.text).toBe("Intro");
    expect(tree[0]?.children.map((node) => node.text)).toEqual(["Deep Child", "Section B", "Section C"]);
  });

  it("flattens visible rows and respects collapsed parents", () => {
    const tree = buildMobileOutlineTree(sample);
    expect(collectOutlineParentPositions(tree)).toEqual([1]);

    const expanded = flattenVisibleOutlineTree(tree, new Set());
    expect(expanded.map((row) => [row.item.pos, row.depth, row.hasChildren, row.collapsed])).toEqual([
      [1, 0, true, false],
      [20, 1, false, false],
      [40, 1, false, false],
      [60, 1, false, false],
    ]);

    const collapsed = flattenVisibleOutlineTree(tree, new Set([1]));
    expect(collapsed.map((row) => [row.item.pos, row.collapsed])).toEqual([[1, true]]);
  });

  it("finds the last heading at or above the scroll threshold", () => {
    const tops = new Map<number, number | null>([
      [1, -200],
      [20, null],
      [40, 50],
      [60, 320],
    ]);
    const active = findActiveMobileOutlineItem(sample, (item) => tops.get(item.pos) ?? null, 96);
    expect(active?.pos).toBe(40);
  });

  it("parses payloads safely and filters invalid entries", () => {
    const parsed = parseMobileOutlinePayload(JSON.stringify({
      items: [
        { level: 2, pos: 10, text: "  Heading  " },
        { level: 2, pos: 12, text: "   " },
        { level: "bad", pos: 15, text: "Invalid" },
      ],
      activePos: 10,
    }));
    expect(parsed).toEqual({
      items: [{ level: 2, pos: 10, text: "Heading" }],
      activePos: 10,
    });
    expect(parseMobileOutlinePayload("not-json")).toEqual({ items: [], activePos: null });
    expect(areMobileOutlineItemsEqual(sample, [...sample])).toBe(true);
    expect(stripMobileOutlineLeadingEmoji("🚀 Launch Plan")).toBe("Launch Plan");
  });
});
