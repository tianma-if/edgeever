import { describe, expect, test } from "bun:test";
import { buildRevisionDiffRows } from "./revision-diff.ts";

describe("buildRevisionDiffRows", () => {
  test("aligns inserted lines without shifting unchanged content", () => {
    const result = buildRevisionDiffRows("alpha\nbeta", "alpha\ninserted\nbeta");

    expect(result.changed).toBe(1);
    expect(result.leftRows).toEqual([
      { lineNumber: 1, text: "alpha", state: "same" },
      { lineNumber: null, text: "", state: "empty" },
      { lineNumber: 2, text: "beta", state: "same" },
    ]);
    expect(result.rightRows).toEqual([
      { lineNumber: 1, text: "alpha", state: "same" },
      { lineNumber: 2, text: "inserted", state: "changed" },
      { lineNumber: 3, text: "beta", state: "same" },
    ]);
  });

  test("pairs replacement lines as changed rows", () => {
    const result = buildRevisionDiffRows("before\nkeep", "after\nkeep");

    expect(result.changed).toBe(1);
    expect(result.leftRows[0]).toEqual({ lineNumber: 1, text: "before", state: "changed" });
    expect(result.rightRows[0]).toEqual({ lineNumber: 1, text: "after", state: "changed" });
  });

  test("reports no changes for identical content", () => {
    const result = buildRevisionDiffRows("same\ncontent", "same\ncontent");

    expect(result.changed).toBe(0);
    expect(result.leftRows).toEqual(result.rightRows);
  });

  test("keeps surrounding same lines and exact line numbers for a localized HTML edit", () => {
    const shared = Array.from({ length: 400 }, (_, index) => `<section data-index="${index}">Row ${index}</section>`);
    const previous = ["<!doctype html>", "<html>", ...shared, "  </main>", "</body>", "</html>"].join("\n");
    const nextLines = ["<!doctype html>", "<html>", ...shared, "  </main>", "</body>", "</html>"];
    nextLines[202] = `<section data-index="200">Changed row 200</section>`;
    const next = nextLines.join("\n");
    const result = buildRevisionDiffRows(previous, next);

    expect(result.changed).toBe(1);
    expect(result.leftRows).toHaveLength(405);
    expect(result.leftRows[202]).toEqual({ lineNumber: 203, text: shared[200], state: "changed" });
    expect(result.rightRows[202]).toEqual({ lineNumber: 203, text: nextLines[202], state: "changed" });
    expect(result.leftRows[0]).toEqual({ lineNumber: 1, text: "<!doctype html>", state: "same" });
    expect(result.rightRows.at(-1)).toEqual({ lineNumber: 405, text: "</html>", state: "same" });
  });

  test("does not trim repeated common prefix lines in a way that changes row alignment", () => {
    const result = buildRevisionDiffRows("<div>\nA\nX\n</div>", "<div>\nA\nA\nX\n</div>");

    expect(result.changed).toBe(1);
    expect(result.leftRows).toEqual([
      { lineNumber: 1, text: "<div>", state: "same" },
      { lineNumber: null, text: "", state: "empty" },
      { lineNumber: 2, text: "A", state: "same" },
      { lineNumber: 3, text: "X", state: "same" },
      { lineNumber: 4, text: "</div>", state: "same" },
    ]);
    expect(result.rightRows).toEqual([
      { lineNumber: 1, text: "<div>", state: "same" },
      { lineNumber: 2, text: "A", state: "changed" },
      { lineNumber: 3, text: "A", state: "same" },
      { lineNumber: 4, text: "X", state: "same" },
      { lineNumber: 5, text: "</div>", state: "same" },
    ]);
  });

  test("bounds large repeated HTML revisions and keeps the complete sources aligned at the tail", () => {
    const repeated = "<p>item</p>\n".repeat(10_000);
    const left = repeated + "old\n</body>";
    const right = repeated + "new\nextra\n</body>";
    const { leftRows, rightRows, changed } = buildRevisionDiffRows(left, right);
    expect(changed).toBe(2);
    expect(leftRows[10_001].state).toBe("empty");
    expect(rightRows[10_001]).toEqual({ lineNumber: 10_002, text: "extra", state: "changed" });
    expect(leftRows.at(-1)).toEqual({ lineNumber: 10_002, text: "</body>", state: "same" });
    expect(leftRows.filter(row => row.lineNumber).map(row => row.text).join("\n")).toBe(left);
    expect(rightRows.map(row => row.text).join("\n")).toBe(right);
    expect(buildRevisionDiffRows(right, left).leftRows).toEqual(rightRows);
  });

  test("matches the full-matrix alignment for repeated lines", () => {
    const legacy = (leftText, rightText) => {
      const leftLines = leftText.split("\n");
      const rightLines = rightText.split("\n");
      const matrix = Array.from({ length: leftLines.length + 1 }, () => Array(rightLines.length + 1).fill(0));
      for (let l = 1; l <= leftLines.length; l += 1) for (let r = 1; r <= rightLines.length; r += 1) {
        matrix[l][r] = leftLines[l - 1] === rightLines[r - 1] ? matrix[l - 1][r - 1] + 1 : Math.max(matrix[l - 1][r], matrix[l][r - 1]);
      }
      const actions = [];
      let l = leftLines.length, r = rightLines.length;
      while (l > 0 || r > 0) {
        if (l > 0 && r > 0 && leftLines[l - 1] === rightLines[r - 1]) { actions.push(["same", leftLines[l - 1], rightLines[r - 1]]); l -= 1; r -= 1; }
        else if (r > 0 && (l === 0 || matrix[l][r - 1] >= matrix[l - 1][r])) { actions.push(["added", rightLines[r - 1]]); r -= 1; }
        else { actions.push(["removed", leftLines[l - 1]]); l -= 1; }
      }
      actions.reverse();
      const leftRows = [], rightRows = [];
      let ln = 1, rn = 1, i = 0;
      while (i < actions.length) {
        const action = actions[i];
        if (action[0] === "same") { leftRows.push({ lineNumber: ln++, text: action[1], state: "same" }); rightRows.push({ lineNumber: rn++, text: action[2], state: "same" }); i += 1; continue; }
        const removed = [], added = [];
        while (i < actions.length && actions[i][0] !== "same") { if (actions[i][0] === "removed") removed.push(actions[i][1]); else added.push(actions[i][1]); i += 1; }
        for (let k = 0; k < Math.max(removed.length, added.length); k += 1) {
          leftRows.push(k < removed.length ? { lineNumber: ln++, text: removed[k], state: "changed" } : { lineNumber: null, text: "", state: "empty" });
          rightRows.push(k < added.length ? { lineNumber: rn++, text: added[k], state: "changed" } : { lineNumber: null, text: "", state: "empty" });
        }
      }
      const changed = leftRows.reduce((total, row, index) => total + (row.state !== "same" || rightRows[index]?.state !== "same" ? 1 : 0), 0);
      return { changed, leftRows, rightRows };
    };
    let seed = 20261218;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed; };
    const tokens = ["<div>", "</div>", "<p>", "</p>", "A", "B", ""];
    for (let iteration = 0; iteration < 600; iteration += 1) {
      const left = Array.from({ length: 1 + (random() % 9) }, () => tokens[random() % tokens.length]).join("\n");
      const right = Array.from({ length: 1 + (random() % 9) }, () => tokens[random() % tokens.length]).join("\n");
      expect(buildRevisionDiffRows(left, right)).toEqual(legacy(left, right));
    }
  });
});
