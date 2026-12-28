import { describe, expect, test } from "bun:test";
import { parseHTML } from "linkedom";
import {
  findTableRowOverflowRange,
  findTableRowOverflowTarget,
  hasFragmentRectOverflow,
} from "./note-print-table-pagination.ts";

const bounds = {
  left: 387,
  right: 1052,
  top: 150,
  bottom: 1129,
  width: 665,
  height: 979,
};
const gap = 1128;

const rect = (left, top, width, height) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
});

const attachRects = (element, rects) => {
  Object.defineProperty(element, "getClientRects", {
    value: () => rects,
    configurable: true,
  });
};

const installFakeRangeFactory = (document) => {
  const createFakeRange = () => {
    const range = {
      startContainer: null,
      startOffset: 0,
      endContainer: null,
      endOffset: 0,
      selectNode(node) {
        range.startContainer = node.parentNode;
        range.startOffset = Array.from(node.parentNode.childNodes).indexOf(node);
      },
      setEndAfter(node) {
        range.endContainer = node.parentNode;
        range.endOffset = Array.from(node.parentNode.childNodes).indexOf(node) + 1;
      },
    };
    return range;
  };
  document.createRange = createFakeRange;
  return createFakeRange;
};

describe("hasFragmentRectOverflow", () => {
  test("detects column-2 fragment rects even when union bounding rect stays inside column 1", () => {
    const fragmented = [
      rect(388, 1096, 664, 33),
      rect(2182, 150, 664, 76),
    ];
    expect(hasFragmentRectOverflow(fragmented, bounds, gap)).toBe(true);
  });

  test("ignores rects that fit inside column 1", () => {
    const inside = [rect(388, 800, 664, 120)];
    expect(hasFragmentRectOverflow(inside, bounds, gap)).toBe(false);
  });

  test("detects vertical overflow below page bottom", () => {
    const below = [rect(388, 1130, 664, 40)];
    expect(hasFragmentRectOverflow(below, bounds, gap)).toBe(true);
  });
});

describe("findTableRowOverflowTarget & findTableRowOverflowRange", () => {
  test("returns a range starting at a split body row even when existing overflow landed on a trailing paragraph", () => {
    const { document } = parseHTML(`
      <div id="rendered">
        <p>Intro</p>
        <div class="tableWrapper">
          <table>
            <thead><tr><th>Col</th></tr></thead>
            <tbody>
              <tr id="row-1"><td><p>Row 1</p></td></tr>
              <tr id="row-2"><td><p>Row 2</p></td></tr>
            </tbody>
          </table>
        </div>
        <p id="after">After</p>
      </div>
    `);
    const createRange = installFakeRangeFactory(document);
    const rendered = document.getElementById("rendered");
    for (const el of rendered.querySelectorAll("tr, td, th, p")) {
      attachRects(el, [rect(388, 300, 664, 60)]);
    }
    const row2 = document.getElementById("row-2");
    attachRects(row2, [
      rect(388, 1096, 664, 33),
      rect(2182, 150, 664, 76),
    ]);

    expect(findTableRowOverflowTarget(rendered, bounds, gap)).toBe(row2);

    const after = document.getElementById("after");
    const existingOverflow = createRange();
    existingOverflow.selectNode(after);
    existingOverflow.setEndAfter(rendered.lastChild);

    const result = findTableRowOverflowRange(existingOverflow, rendered, bounds, gap);
    expect(result).toBeDefined();
    expect(result.startContainer).toBe(row2.parentNode);
    expect(result.startContainer.childNodes[result.startOffset]).toBe(row2);
  });

  test("keeps an earlier existing overflow when it precedes the overflowing table row", () => {
    const { document } = parseHTML(`
      <div id="rendered">
        <p id="early">Early</p>
        <div class="tableWrapper">
          <table>
            <tbody>
              <tr id="row-1"><td><p>Row 1</p></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `);
    const createRange = installFakeRangeFactory(document);
    const rendered = document.getElementById("rendered");
    for (const el of rendered.querySelectorAll("tr, td, th, p")) {
      attachRects(el, [rect(388, 300, 664, 60)]);
    }
    const row1 = document.getElementById("row-1");
    attachRects(row1, [
      rect(388, 1096, 664, 33),
      rect(2182, 150, 664, 76),
    ]);

    const early = document.getElementById("early");
    const existingOverflow = createRange();
    existingOverflow.selectNode(early);
    existingOverflow.setEndAfter(rendered.lastChild);

    const result = findTableRowOverflowRange(existingOverflow, rendered, bounds, gap);
    expect(result).toBe(existingOverflow);
  });

  test("breaks before tableWrapper when the first body row overflows below an intro paragraph", () => {
    const { document } = parseHTML(`
      <div id="rendered">
        <p>Intro</p>
        <div class="tableWrapper" id="wrapper">
          <table>
            <thead><tr><th>Col</th></tr></thead>
            <tbody>
              <tr id="row-1"><td><p>Row 1</p></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `);
    installFakeRangeFactory(document);
    const rendered = document.getElementById("rendered");
    for (const el of rendered.querySelectorAll("tr, td, th, p")) {
      attachRects(el, [rect(388, 1050, 664, 40)]);
    }
    const row1 = document.getElementById("row-1");
    attachRects(row1, [
      rect(388, 1096, 664, 33),
      rect(2182, 150, 664, 76),
    ]);

    const wrapper = document.getElementById("wrapper");
    expect(findTableRowOverflowTarget(rendered, bounds, gap)).toBe(wrapper);

    const result = findTableRowOverflowRange(undefined, rendered, bounds, gap);
    expect(result).toBeDefined();
    expect(result.startContainer).toBe(rendered);
    expect(result.startContainer.childNodes[result.startOffset]).toBe(wrapper);
  });

  test("does not break when the overflowing first row has no preceding content on the page", () => {
    const { document } = parseHTML(`
      <div id="rendered">
        <div class="tableWrapper">
          <table>
            <tbody>
              <tr id="row-1"><td><p>Huge row</p></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `);
    installFakeRangeFactory(document);
    const rendered = document.getElementById("rendered");
    for (const el of rendered.querySelectorAll("tr, td, th, p")) {
      attachRects(el, [rect(388, 150, 664, 1100)]);
    }
    const row1 = document.getElementById("row-1");
    attachRects(row1, [
      rect(388, 150, 664, 979),
      rect(2182, 150, 664, 121),
    ]);

    expect(findTableRowOverflowTarget(rendered, bounds, gap)).toBeNull();
    expect(findTableRowOverflowRange(undefined, rendered, bounds, gap)).toBeUndefined();
  });
});
