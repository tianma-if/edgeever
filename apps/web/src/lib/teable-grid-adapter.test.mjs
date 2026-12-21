import { expect, test } from "bun:test";
import {
  buildTeableGridTheme, coercePastedText, parseCellEditValue, parseTsvMatrix,
  selectionIndices, serializeMatrixToTsv,
} from "./teable-grid-adapter";

test("Canvas normalizes selections and stores linked IDs, even for identical titles", () => {
  const data = [{ id: "a", title: "上海" }, { id: "b", title: "上海" }];
  expect(parseCellEditValue({ type: "link" }, { data })).toEqual(["a", "b"]);
  expect(parseCellEditValue({ type: "multiSelect" }, { data: [...data, " 南京 ", ""] })).toEqual(["上海", "南京"]);
  expect(parseCellEditValue({ type: "select" }, { data: [...data, " 南京 "] })).toBe("南京");
  expect(parseCellEditValue({ type: "number" }, { data: " " })).toBeNull();
});

test("Canvas paste skips derived values, resources, ambiguous links and invalid inputs", () => {
  for (const type of ["attachment", "lookup", "link", "number", "checkbox"]) {
    expect(coercePastedText({ type }, "上海")).toBeUndefined();
  }
  expect(coercePastedText({ type: "checkbox" }, "是")).toBe(true);
  expect(coercePastedText({ type: "checkbox" }, "否")).toBe(false);
  expect(coercePastedText({ type: "number" }, "1,200")).toBe(1200);
  expect(coercePastedText({ type: "multiSelect" }, "甲，乙;甲；丙")).toEqual(["甲", "乙", "丙"]);
});

test("Canvas clipboard preserves quoted cells, line breaks and trailing columns", () => {
  const matrix = [['a"b', "c\td", ""], ["a\nb", "", "3"]];
  expect(parseTsvMatrix(serializeMatrixToTsv(matrix) + "\r\n")).toEqual(matrix);
});

test("Canvas selections retain gaps, clamp reverse ranges and ignore empty selections", () => {
  const select = (type, ranges) => selectionIndices({ type, ranges }, 3, 5);
  expect(select("Rows", [[4, 3], [0, 0]]).rows).toEqual([0, 3, 4]);
  expect(select("Columns", [[0, 0], [2, 4]]).cols).toEqual([0, 2]);
  expect(select("Cells", [[1, 2], [-1, 1]])).toEqual({ cols: [0, 1], rows: [1, 2] });
  expect(select("Cells", [])).toEqual({ cols: [], rows: [] });
});

test("Canvas changes background and text when switching theme", () => {
  const light = buildTeableGridTheme(false);
  const dark = buildTeableGridTheme(true);
  expect(dark.cellBg).not.toBe(light.cellBg);
  expect(dark.cellTextColor).not.toBe(light.cellTextColor);
});
