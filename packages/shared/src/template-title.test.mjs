import { describe, expect, test } from "bun:test";
import { renderTemplateTitle } from "./template-title";

describe("renderTemplateTitle", () => {
  const now = new Date("2026-11-30T02:25:09.000Z");

  test("renders date, custom date formats, time, weekday, template name, and week number in target timezone", () => {
    expect(
      renderTemplateTitle("{{date}} 【每日反思】", { now, timeZone: "Asia/Shanghai", locale: "zh-CN" }),
    ).toBe("2026-11-30 【每日反思】");

    expect(
      renderTemplateTitle("{{date:YYYY/MM/DD}} {{time}} {{weekday}} {{title}}", {
        now,
        timeZone: "Asia/Shanghai",
        locale: "zh-CN",
        templateName: "每日复盘",
      }),
    ).toBe("2026/11/30 10:25 周一 每日复盘");

    expect(
      renderTemplateTitle("{{date:YY/M/D}} 项目周报｜第 {{周次}} 周", {
        now,
        timeZone: "Asia/Shanghai",
        locale: "zh-CN",
      }),
    ).toBe("26/11/30 项目周报｜第 49 周");
  });

  test("formats localized weekdays and keeps unknown placeholders intact", () => {
    expect(
      renderTemplateTitle("{{weekday}} {{unknown}} {{date:}}", {
        now,
        timeZone: "Asia/Shanghai",
        locale: "en-US",
      }),
    ).toBe("Mon {{unknown}} {{date:}}");
  });

  test("avoids recursive replacement when templateName itself includes placeholders", () => {
    expect(
      renderTemplateTitle("{{title}} - {{date}}", {
        now,
        timeZone: "UTC",
        templateName: "{{title}}",
      }),
    ).toBe("{{title}} - 2026-11-30");
  });

  test("falls back safely when timezone or locale is invalid", () => {
    const rendered = renderTemplateTitle("{{date}} {{weekday}}", {
      now,
      timeZone: "Invalid/Zone",
      locale: "invalid_locale_tag",
    });
    expect(rendered).toMatch(/^\d{4}-\d{2}-\d{2} \S+$/);
    expect(renderTemplateTitle(null)).toBe("");
  });
});
