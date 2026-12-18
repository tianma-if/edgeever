import { describe, expect, test } from "bun:test";
import { FIELD_NAME_LIMIT, TABLE_OPTION_LIMIT, resolveTableSelectOptionColor } from "@edgeever/shared";
import {
  buildPickerOptions,
  canCreatePickerOption,
  filterPickerOptions,
  normalizeOptionPickerQuery,
  resolveInitialPickerHighlight,
  resolvePreviewOptionField,
  stepPickerHighlight,
} from "./table-option-picker";

describe("table-option-picker helpers", () => {
  test("normalizes whitespace like table schema option cleaning", () => {
    expect(normalizeOptionPickerQuery("  待   评审 \n ")).toBe("待 评审");
    expect(normalizeOptionPickerQuery("   ")).toBe("");
  });

  test("preserves schema order while appending unique extra and legacy selected values", () => {
    expect(
      buildPickerOptions(["未开始", "进行中", "完成"], ["已归档", "完成", ""], ["待确认", "进行中", ""]),
    ).toEqual(["未开始", "进行中", "完成", "待确认", "已归档"]);
  });

  test("filters options case-insensitively with normalized whitespace", () => {
    const options = ["Not Started", "In Progress", "Done", "待评审"];
    expect(filterPickerOptions(options, "  in   prog ")).toEqual(["In Progress"]);
    expect(filterPickerOptions(options, "评审")).toEqual(["待评审"]);
    expect(filterPickerOptions(options, "")).toEqual(options);
  });

  test("gates inline option creation by permissions, duplicates, length, and limit", () => {
    const options = ["未开始", "In Progress", "完成"];
    expect(
      canCreatePickerOption({
        query: " 待评审 ",
        allOptions: options,
        fieldOptionCount: options.length,
        enabled: true,
      }),
    ).toBe(true);
    expect(
      canCreatePickerOption({
        query: "in progress",
        allOptions: options,
        fieldOptionCount: options.length,
        enabled: true,
      }),
    ).toBe(false);
    expect(
      canCreatePickerOption({
        query: "待评审",
        allOptions: options,
        fieldOptionCount: TABLE_OPTION_LIMIT,
        enabled: true,
      }),
    ).toBe(false);
    expect(
      canCreatePickerOption({
        query: "a".repeat(FIELD_NAME_LIMIT + 1),
        allOptions: options,
        fieldOptionCount: options.length,
        enabled: true,
      }),
    ).toBe(false);
    expect(
      canCreatePickerOption({
        query: "待评审",
        allOptions: options,
        fieldOptionCount: options.length,
        enabled: false,
      }),
    ).toBe(false);
    expect(
      canCreatePickerOption({
        query: "待评审",
        allOptions: options,
        fieldOptionCount: options.length,
        enabled: true,
        disabled: true,
      }),
    ).toBe(false);
  });

  test("previews the exact deterministic color assigned after appending a new option", () => {
    const field = {
      options: ["未开始", "进行中", "完成"],
      optionColors: { 未开始: "gray", 进行中: "blue", 完成: "green" },
    };
    const previewField = resolvePreviewOptionField(field, "待评审");
    const previewColor = resolveTableSelectOptionColor(previewField, "待评审");
    const committedColor = resolveTableSelectOptionColor(
      { options: [...field.options, "待评审"], optionColors: field.optionColors },
      "待评审",
    );
    expect(previewColor).toBe(committedColor);
  });

  test("computes initial highlight and keyboard wrap-around indices", () => {
    expect(
      resolveInitialPickerHighlight({
        filtered: ["未开始", "进行中", "完成"],
        selectedValues: ["完成"],
        query: "",
        canCreate: false,
      }),
    ).toBe(2);
    expect(
      resolveInitialPickerHighlight({
        filtered: ["进行中"],
        selectedValues: ["完成"],
        query: "进行",
        canCreate: true,
      }),
    ).toBe(0);
    expect(
      resolveInitialPickerHighlight({
        filtered: [],
        selectedValues: [],
        query: "待评审",
        canCreate: true,
      }),
    ).toBe(0);
    expect(
      resolveInitialPickerHighlight({
        filtered: [],
        selectedValues: [],
        query: "不存在",
        canCreate: false,
      }),
    ).toBe(-1);

    expect(stepPickerHighlight(0, 1, 3)).toBe(1);
    expect(stepPickerHighlight(2, 1, 3)).toBe(0);
    expect(stepPickerHighlight(0, -1, 3)).toBe(2);
    expect(stepPickerHighlight(-1, 1, 3)).toBe(0);
    expect(stepPickerHighlight(-1, -1, 3)).toBe(2);
    expect(stepPickerHighlight(0, 1, 0)).toBe(-1);
  });
});
