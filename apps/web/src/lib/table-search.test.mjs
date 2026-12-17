import { expect, test } from "bun:test";
import { searchTableRows, tableDateTimeText, tableSearchPattern } from "./table-search";

const fields = ["text", "select", "datetime", "attachment", "number", "url"].map(type => ({ id: type, type }));
const rows = [
  { id: "a", cells: { text: "2026-12-16 08:55  待办 → 完成", select: "Review", number: 0 } },
  { id: "b", cells: { datetime: "2026-12-16T08:55:44.936Z", attachment: [{ filename: "A+B.pdf", resourceId: "private" }] } },
  { id: "c", cells: { url: "https://example.com?q=1", text: "Review" } },
];
const find = query => searchTableRows(rows, fields, tableSearchPattern(query)).map(row => row.id);

test("search matches displayed values literally and retains the source order", () => {
  expect(find("  rEvieW ")).toEqual(["a", "c"]);
  expect(find("a+b.")).toEqual(["b"]);
  expect(find("private")).toEqual([]);
  expect(find(".*")).toEqual([]);
  expect(find("→ 完成")).toEqual(["a"]);
  expect(find("?q=")).toEqual(["c"]);
  expect(find(tableDateTimeText(rows[1].cells.datetime))).toContain("b");
  expect(find("0")).toContain("a");
  expect(searchTableRows(rows, fields, tableSearchPattern("   "))).toBe(rows);
});

import { indexText, matchPinyin } from "./pinyin-search";
import { pinyinTerm, tableChineseTexts } from "./table-search";

test("pinyin matches consecutive syllables and maps results to original UTF-16 ranges", () => {
  const find = (text, query) => matchPinyin(indexText(text), pinyinTerm(query));
  for (const query of ["zhangguanjun", "zgj", "ZGJ", "zhanggj", "张gj", "zhang guan jun"]) {
    expect(find("张冠军", query)).toEqual([[0, 3]]);
  }
  expect(find("张冠军", "zhang")).toEqual([[0, 1]]);
  expect(find("😊张冠军冠军", "gj")).toEqual([[3, 5], [5, 7]]);
  expect(find("张三冠军", "zgj")).toEqual([]);
  expect(find("张-冠军", "zgj")).toEqual([]);
  expect(find("张冠军", "z")).toEqual([]);
  for (const [text, term] of [["重庆", "chongqing"], ["银行", "yinhang"], ["长沙", "changsha"], ["音乐", "yinyue"]]) {
    expect(find(text, term)).toEqual([[0, 2]]);
  }
});

test("pinyin indexes unique Chinese cell values and attachment names", () => {
  const data = [{ cells: { text: "测试", attachment: [{ filename: "测试.pdf" }] } }, { cells: { text: "测试" } }];
  expect(tableChineseTexts(data, fields)).toEqual(["测试", "测试.pdf"]);
  expect(searchTableRows(data, fields, /cs/, new Map([["测试.pdf", [[0, 2]]]]))).toEqual([data[0]]);
});
