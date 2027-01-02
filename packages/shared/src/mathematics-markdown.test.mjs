import { describe, expect, test } from "bun:test";
import { docToMarkdown, markdownToDoc } from "./content.ts";
import {
  findInlineMathSpans,
  matchBlockMathText,
  matchInlineMathSuffix,
} from "./mathematics-markdown.ts";

describe("math delimiter recognition", () => {
  test("reads an inline formula that ends at the caret", () => {
    expect(matchInlineMathSuffix("Euler $e^{i\\pi}+1=0$")).toEqual({
      index: 6,
      raw: "$e^{i\\pi}+1=0$",
      latex: "e^{i\\pi}+1=0",
    });
  });

  test("leaves currency pairs as text and still finds a later formula", () => {
    const text = "Price $100$ and $12.50$, then $x$";
    expect(findInlineMathSpans(text)).toEqual([
      { index: text.lastIndexOf("$x$"), raw: "$x$", latex: "x" },
    ]);
    expect(matchInlineMathSuffix("$100$")).toBeNull();
    expect(matchInlineMathSuffix("$12,50$")).toBeNull();
  });

  test("opts into numbers without matching escaped dollars, display math or a lone price", () => {
    const source = "$2$, $0.5$, $12,50$, $x$ and $20";
    expect(findInlineMathSpans(source, true).map((span) => span.latex)).toEqual(["2", "0.5", "12,50", "x"]);
    expect(matchInlineMathSuffix("n = $2$", true)?.latex).toBe("2");
    for (const text of ["\\$2$", "$$2$$", "$20", "$2\n3$", "$2\\$"]) {
      expect(findInlineMathSpans(text, true)).toEqual([]);
    }
  });

  test("round-trips numeric Markdown without changing the default parser", () => {
    const source = "$2$ and $x$ and `$3$`";
    const options = { numericInlineMath: true };
    const doc = markdownToDoc(source, options);
    expect(doc.content[0].content.filter((node) => node.type === "inlineMath").map((n) => n.attrs.latex))
      .toEqual(["2", "x"]);
    expect(markdownToDoc(docToMarkdown(doc), options)).toEqual(doc);
    // The next reader may use the currency default, even on the same device.
    expect(markdownToDoc(docToMarkdown(doc))).toEqual(doc);
    expect(markdownToDoc(source).content[0].content[0].text).toBe("$2$ and ");
  });

  test("a price does not claim the opening delimiter of a later formula", () => {
    for (const [text, expected] of [
      ["Cost $20 and $30", []],
      ["$20, $30", []],
      ["$20.50 - $30.50", []],
      ["$20–$30", []],
      ["$20、$30，$2$", ["2"]],
      ["$20, $2$ and $x$", ["2", "x"]],
      ["$20 / $x$", ["x"]],
      ["Fee $20, then $2$ and $x$", ["2", "x"]],
      ["$20 和 $2$", ["2"]],
      ["$20，还有$0.5$", ["0.5"]],
    ]) {
      expect(findInlineMathSpans(text, true).map((span) => span.latex)).toEqual(expected);
      const doc = markdownToDoc(text, { numericInlineMath: true });
      expect(doc.content[0].content.filter((node) => node.type === "inlineMath").map((n) => n.attrs.latex))
        .toEqual(expected);
    }
    expect(matchInlineMathSuffix("$2 + x $", true)?.latex).toBe("2 + x");
    expect(matchInlineMathSuffix("$2xy $", true)?.latex).toBe("2xy");
    expect(matchInlineMathSuffix("$2 xy $", true)?.latex).toBe("2 xy");
    expect(matchInlineMathSuffix("$2 - 3$", true)?.latex).toBe("2 - 3");
  });

  test("does not treat double dollars as inline math", () => {
    expect(findInlineMathSpans("hello $$x$$")).toEqual([]);
    expect(matchInlineMathSuffix("hello $$x$$")).toBeNull();
    expect(matchInlineMathSuffix("$$c+d$")).toBeNull();
    expect(matchInlineMathSuffix("$$c+d$$")).toBeNull();
    expect(matchBlockMathText("hello $$x$$")).toBeNull();
  });

  test("reads a display formula only when it occupies the paragraph", () => {
    expect(matchBlockMathText("$$c+d$$")).toEqual({ latex: "c+d" });
    expect(matchBlockMathText("  $$ c + d $$  ")).toEqual({ latex: "c + d" });
    expect(matchBlockMathText("$$$c$$$")).toBeNull();
    expect(matchBlockMathText("$$ $$")).toBeNull();
  });
});
