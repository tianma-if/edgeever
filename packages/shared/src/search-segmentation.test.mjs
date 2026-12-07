import { describe, expect, test } from "bun:test";
import {
  buildClientSearchPlan,
  buildSqliteClientSearchClauses,
  filterAndRankByClientSearchPlan,
} from "./search-segmentation.ts";

describe("client Chinese search segmentation plan", () => {
  test("segments continuous Chinese queries without spaces and filters 1-char noise from relaxed clauses", () => {
    const plan = buildClientSearchPlan("谷歌密码");
    expect(plan.strictTokens).toEqual(["密码", "谷歌"]);
    expect(plan.relaxedGroups).toEqual([["密码"], ["谷歌"]]);
    expect(plan.coverageTerms).toEqual(["密码", "谷歌"]);
  });

  test("handles out-of-order multi-word queries, compound phrases, single CJK char, and punctuation", () => {
    expect(buildClientSearchPlan("腾讯云部署").strictTokens).toEqual(["部署", "腾讯", "讯云"]);
    expect(buildClientSearchPlan("部署 深度学习 腾讯").relaxedGroups).toEqual([
      ["部署"],
      ["深度", "学习"],
      ["腾讯"],
    ]);
    expect(buildClientSearchPlan("茶")).toEqual({
      strictTokens: ["茶"],
      relaxedGroups: [],
      coverageTerms: ["茶"],
    });
    expect(buildClientSearchPlan("deploy")).toEqual({
      strictTokens: ["deploy"],
      relaxedGroups: [],
      coverageTerms: ["deploy"],
    });
    expect(buildClientSearchPlan("---")).toEqual({
      strictTokens: ["---"],
      relaxedGroups: [],
      coverageTerms: ["---"],
    });
  });

  test("degrades gracefully with CJK 2-gram relaxed fallback when Intl.Segmenter is unavailable", () => {
    const plan = buildClientSearchPlan("谷歌密码", { segmenter: null });
    expect(plan.strictTokens).toEqual(["谷歌密码"]);
    expect(plan.relaxedGroups).toEqual([["谷歌"], ["歌密"], ["密码"]]);
    expect(plan.coverageTerms).toEqual(["谷歌", "歌密", "密码"]);

    const notes = [
      { id: "exact_pair", text: "我的谷歌账号密码保存在这里", order: 2 },
      { id: "single_word", text: "今天看了一眼谷歌新闻", order: 1 },
      { id: "song", text: "一首好听的歌", order: 0 },
    ];
    const result = filterAndRankByClientSearchPlan(
      notes,
      plan,
      (item) => item.text.toLowerCase(),
      (a, b) => a.order - b.order,
    );
    expect(result.relaxed).toBe(true);
    expect(result.items.map((item) => item.id)).toEqual(["exact_pair", "single_word"]);
  });

  test("ranks strict hits before falling back to coverage-sorted relaxed hits", () => {
    const notes = [
      { id: "google_pwd", text: "谷歌账号密码备忘录", order: 3 },
      { id: "google_only", text: "谷歌搜索技巧", order: 1 },
      { id: "song", text: "周末听一首歌", order: 0 },
    ];

    const strictRes = filterAndRankByClientSearchPlan(
      notes,
      buildClientSearchPlan("谷歌密码"),
      (item) => item.text.toLowerCase(),
      (a, b) => a.order - b.order,
    );
    expect(strictRes.relaxed).toBe(false);
    expect(strictRes.items.map((item) => item.id)).toEqual(["google_pwd"]);

    const relaxedRes = filterAndRankByClientSearchPlan(
      notes.filter((item) => item.id !== "google_pwd"),
      buildClientSearchPlan("谷歌密码"),
      (item) => item.text.toLowerCase(),
      (a, b) => a.order - b.order,
    );
    expect(relaxedRes.relaxed).toBe(true);
    // Single-char "歌" must not match "周末听一首歌"
    expect(relaxedRes.items.map((item) => item.id)).toEqual(["google_only"]);
  });

  test("builds parameterized SQLite instr clauses for strict and relaxed queries", () => {
    const clauses = buildSqliteClientSearchClauses(buildClientSearchPlan("深度学习 deployment"), "haystack");
    expect(clauses.strict).toEqual({
      whereSql: "(instr(haystack, ?) > 0 AND instr(haystack, ?) > 0 AND instr(haystack, ?) > 0)",
      binds: ["深度", "学习", "deployment"],
      coverageSql: null,
      coverageBinds: [],
    });
    expect(clauses.relaxed).toEqual({
      whereSql: "((instr(haystack, ?) > 0 AND instr(haystack, ?) > 0) OR instr(haystack, ?) > 0)",
      binds: ["深度", "学习", "deployment"],
      coverageSql: "(CASE WHEN instr(haystack, ?) > 0 THEN 1 ELSE 0 END + CASE WHEN instr(haystack, ?) > 0 THEN 1 ELSE 0 END + CASE WHEN instr(haystack, ?) > 0 THEN 1 ELSE 0 END)",
      coverageBinds: ["深度", "学习", "deployment"],
    });
  });
});
