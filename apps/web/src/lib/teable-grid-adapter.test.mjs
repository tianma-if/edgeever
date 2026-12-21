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

test("Canvas follows workspace surfaces, selection and focus tokens in either appearance", () => {
  const tokens = {
    "--workspace-editor": "#202025", "--workspace-memo-list": "#18181b",
    "--workspace-selection": "#373940", "--workspace-hover": "#2e3032",
    "--workspace-divider": "#343638", "--workspace-memo-divider": "#404044",
    "--primary": "0 0% 92%", "--primary-foreground": "0 0% 13%",
    "--foreground": "0 0% 87%", "--muted-foreground": "0 0% 63%",
    "--brand-green-hover": "#4c987d", "--scrollbar-thumb": "rgb(145 145 145 / 0.38)",
  };
  const style = { getPropertyValue: name => tokens[name] ?? "" };
  const theme = buildTeableGridTheme(true, style);
  expect(theme).toMatchObject({
    themeKey: "dark", cellBg: "#202025", cellBgHovered: "#2e3032", cellBgSelected: "#373940",
    staticWhite: "hsl(0 0% 13%)", iconBgSelected: "hsl(0 0% 92%)",
    columnStatisticBgHoveredPrimary: "#2e3032", columnStatisticBgHoveredSecondary: "#373940",
    cellLineColor: "#343638", cellTextColor: "hsl(0 0% 87%)", rowHeaderTextColor: "hsl(0 0% 63%)",
    cellLineColorActived: "#4c987d", interactionLineColorHighlight: "#4c987d", columnResizeHandlerBg: "#4c987d",
    columnHeaderBg: "color-mix(in srgb, #18181b 72%, #202025)", scrollBarBg: tokens["--scrollbar-thumb"],
  });
  tokens["--workspace-editor"] = "#fffafa";
  tokens["--foreground"] = "213 13% 16%";
  expect(buildTeableGridTheme(false, style)).toMatchObject({
    themeKey: "light", cellBg: "#fffafa", cellTextColor: "hsl(213 13% 16%)",
  });
});
