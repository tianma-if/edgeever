import { describe, expect, test } from "bun:test";
import { getAssetTextLanguageLabel } from "./asset-language-label.ts";

describe("asset text language labels", () => {
  test("uses standard names for known language identifiers", () => {
    expect(getAssetTextLanguageLabel("markdown")).toBe("Markdown");
    expect(getAssetTextLanguageLabel("typescript")).toBe("TypeScript");
    expect(getAssetTextLanguageLabel("javascript")).toBe("JavaScript");
    expect(getAssetTextLanguageLabel("python")).toBe("Python");
    expect(getAssetTextLanguageLabel("powershell")).toBe("PowerShell");
    expect(getAssetTextLanguageLabel("csharp")).toBe("C#");
    expect(getAssetTextLanguageLabel("cpp")).toBe("C++");
    expect(getAssetTextLanguageLabel("graphql")).toBe("GraphQL");
    expect(getAssetTextLanguageLabel("yaml")).toBe("YAML");
  });

  test("maps text and plaintext to Plain Text", () => {
    expect(getAssetTextLanguageLabel("text")).toBe("Plain Text");
    expect(getAssetTextLanguageLabel("plaintext")).toBe("Plain Text");
    expect(getAssetTextLanguageLabel("")).toBe("Plain Text");
    expect(getAssetTextLanguageLabel(null)).toBe("Plain Text");
  });

  test("capitalizes every word in unknown multi-word labels", () => {
    expect(getAssetTextLanguageLabel("plain text")).toBe("Plain Text");
    expect(getAssetTextLanguageLabel("  custom   script language  ")).toBe("Custom Script Language");
    expect(getAssetTextLanguageLabel("unknown")).toBe("Unknown");
  });

  test("keeps explicit casing for names that title case would corrupt", () => {
    expect(getAssetTextLanguageLabel("TypeScript")).toBe("TypeScript");
    expect(getAssetTextLanguageLabel("OBJECTIVE-C")).toBe("Objective-C");
    expect(getAssetTextLanguageLabel("TSX")).toBe("TSX");
  });
});
