import { describe, expect, it } from "bun:test";
import { NOTEBOOK_COLORS, readableNotebookColor } from "@edgeever/shared/mobile-native";
import {
  MOBILE_QUICK_NOTEBOOK_COLORS,
  MOBILE_QUICK_NOTEBOOK_ICONS,
  resolveMobileNotebookFeatherIcon,
  resolveMobileNotebookPresentation,
} from "./mobile-notebook-appearance";

describe("mobile-notebook-appearance", () => {
  it("resolves known and fallback notebook icons", () => {
    expect(resolveMobileNotebookFeatherIcon("book-open")).toBe("book-open");
    expect(resolveMobileNotebookFeatherIcon("lightbulb")).toBe("sun");
    expect(resolveMobileNotebookFeatherIcon("unknown-icon")).toBe("book");
    expect(resolveMobileNotebookFeatherIcon(null)).toBe("book");
  });

  it("provides quick icons and all shared notebook colors", () => {
    expect(MOBILE_QUICK_NOTEBOOK_ICONS.length).toBeGreaterThanOrEqual(8);
    expect(MOBILE_QUICK_NOTEBOOK_COLORS).toEqual(NOTEBOOK_COLORS);
  });

  it("resolves default presentation for light and dark themes", () => {
    expect(resolveMobileNotebookPresentation(null, { dark: false })).toEqual({
      iconName: "book",
      iconColor: "#64748b",
      iconContainerColor: null,
      rowBackgroundColor: null,
      titleColor: null,
      isBold: false,
    });
    expect(resolveMobileNotebookPresentation({}, { dark: true })).toEqual({
      iconName: "book",
      iconColor: "#94a3b8",
      iconContainerColor: null,
      rowBackgroundColor: null,
      titleColor: null,
      isBold: false,
    });
  });

  it("applies colorTarget, iconInverted, rowInverted, textColor, and isBold consistently", () => {
    const iconColorOnly = resolveMobileNotebookPresentation(
      { icon: "folder", color: "#2563eb", colorTarget: "icon", isBold: true },
      { dark: false },
    );
    expect(iconColorOnly.iconName).toBe("folder");
    expect(iconColorOnly.iconColor).toBe(readableNotebookColor("#2563eb", false));
    expect(iconColorOnly.titleColor).toBeNull();
    expect(iconColorOnly.isBold).toBe(true);

    const nameOnly = resolveMobileNotebookPresentation(
      { color: "#2563eb", colorTarget: "name" },
      { dark: false },
    );
    expect(nameOnly.iconColor).toBe("#64748b");
    expect(nameOnly.titleColor).toBe(readableNotebookColor("#2563eb", false));

    const iconInverted = resolveMobileNotebookPresentation(
      { color: "#059669", iconInverted: true },
      { dark: true },
    );
    expect(iconInverted.iconContainerColor).toBe(readableNotebookColor("#059669", false));
    expect(iconInverted.iconColor).toBe("#ffffff");
    expect(iconInverted.rowBackgroundColor).toBeNull();

    const rowInverted = resolveMobileNotebookPresentation(
      { color: "#059669", iconInverted: true, rowInverted: true, textColor: "#dc2626" },
      { dark: false },
    );
    expect(rowInverted.rowBackgroundColor).toBe(readableNotebookColor("#059669", false));
    expect(rowInverted.iconContainerColor).toBeNull();
    expect(rowInverted.iconColor).toBe("#ffffff");
    expect(rowInverted.titleColor).toBe("#ffffff");
  });
});
