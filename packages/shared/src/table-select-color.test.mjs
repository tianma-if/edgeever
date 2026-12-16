import { describe, expect, test } from "bun:test";
import {
  TABLE_SELECT_COLORS,
  cleanTableSelectOptionColors,
  resolveTableSelectOptionColor,
  resolveTableSelectOptionColors,
} from "./table-select-color";
import {
  addTableField,
  createDefaultTableDocument,
  parseTableDocument,
  serializeTableDocument,
  updateTableField,
} from "./table";

describe("table select option colors", () => {
  test("assigns distinct colors to up to 9 options without collisions", () => {
    const options = ["开发", "排查/排障", "联调", "文档/汇报", "沟通/协作", "学习/调研", "需求", "测试", "发布"];
    const colors = resolveTableSelectOptionColors(options);
    expect(colors.size).toBe(options.length);
    expect(new Set(colors.values()).size).toBe(TABLE_SELECT_COLORS.length);
    // Deterministic across calls
    expect([...resolveTableSelectOptionColors(options).entries()]).toEqual([...colors.entries()]);
  });

  test("honors explicit optionColors overrides and avoids colliding with them", () => {
    const options = ["未开始", "进行中", "完成"];
    const overrides = { 完成: "green", 未开始: "gray" };
    const colors = resolveTableSelectOptionColors(options, overrides);
    expect(colors.get("完成")).toBe("green");
    expect(colors.get("未开始")).toBe("gray");
    expect(colors.get("进行中")).not.toBe("green");
    expect(colors.get("进行中")).not.toBe("gray");
  });

  test("falls back deterministically for legacy values outside field.options", () => {
    const field = { options: ["A", "B"], optionColors: { A: "blue" } };
    const legacy = resolveTableSelectOptionColor(field, "已归档");
    expect(TABLE_SELECT_COLORS).toContain(legacy);
    expect(resolveTableSelectOptionColor(field, "已归档")).toBe(legacy);
  });

  test("cleans invalid colors and pruned options when persisting and updating select fields", () => {
    expect(cleanTableSelectOptionColors({ A: "blue", B: "invalid", Ghost: "rose" }, ["A", "B"])).toEqual({
      A: "blue",
    });
    expect(cleanTableSelectOptionColors({ Ghost: "rose" }, ["A"])).toBeUndefined();

    const doc = createDefaultTableDocument();
    const withSelect = addTableField(doc, {
      id: "fld_kind",
      name: "类型",
      type: "select",
      options: ["开发", "联调"],
      optionColors: { 开发: "blue", 联调: "purple" },
    });
    const parsed = parseTableDocument(serializeTableDocument(withSelect));
    expect(parsed?.fields.find((f) => f.id === "fld_kind")?.optionColors).toEqual({
      开发: "blue",
      联调: "purple",
    });

    const pruned = updateTableField(withSelect, "fld_kind", {
      options: ["开发"],
    });
    expect(pruned.fields.find((f) => f.id === "fld_kind")?.optionColors).toEqual({
      开发: "blue",
    });

    const converted = updateTableField(withSelect, "fld_kind", { type: "text" });
    expect(converted.fields.find((f) => f.id === "fld_kind")?.optionColors).toBeUndefined();
  });
});
