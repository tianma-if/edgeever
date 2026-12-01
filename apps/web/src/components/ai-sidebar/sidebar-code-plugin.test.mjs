import { describe, expect, test } from "bun:test";
import { sidebarCodePlugin } from "./sidebar-code-plugin";

describe("sidebarCodePlugin", () => {
  test("highlights common languages synchronously with light and dark colors", () => {
    expect(sidebarCodePlugin.supportsLanguage("ts")).toBe(true);
    expect(sidebarCodePlugin.supportsLanguage("tsx")).toBe(true);
    expect(sidebarCodePlugin.supportsLanguage("py")).toBe(true);
    expect(sidebarCodePlugin.supportsLanguage("unknown-exotic-lang")).toBe(false);

    const result = sidebarCodePlugin.highlight({
      code: "const count: number = 42;\n// comment",
      language: "ts",
      themes: ["github-light", "github-dark"],
    });
    expect(result).not.toBeNull();
    expect(result.tokens).toHaveLength(2);
    expect(result.tokens[0].map((t) => t.content).join("")).toBe("const count: number = 42;");
    expect(result.tokens[1].map((t) => t.content).join("")).toBe("// comment");
    const keywordToken = result.tokens[0].find((t) => t.content === "const");
    expect(keywordToken?.color).toBeTruthy();
    expect(keywordToken?.htmlStyle).toEqual({ "--shiki-dark": expect.any(String) });
  });

  test("falls back gracefully to plaintext for unknown languages", () => {
    const result = sidebarCodePlugin.highlight({
      code: "hello\nworld",
      language: "not-a-language",
      themes: ["github-light", "github-dark"],
    });
    expect(result.tokens).toHaveLength(2);
    expect(result.tokens[0][0]?.content).toBe("hello");
    expect(result.tokens[1][0]?.content).toBe("world");
  });
});
