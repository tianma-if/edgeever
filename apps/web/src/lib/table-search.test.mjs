import { expect, test } from "bun:test";
import { filterTableRecordsBySearch, tableSearchValues } from "@edgeever/shared";
import { indexText, matchPinyin } from "./pinyin-search";
import { pinyinTerms } from "./use-table-pinyin";

test("pinyin matches consecutive syllables and maps results to original UTF-16 ranges", () => {
  const find = (text, query) => pinyinTerms(query).flatMap(term => matchPinyin(indexText(text), term));
  for (const query of ["zhangguanjun", "zgj", "ZGJ", "zhanggj", "张gj"]) {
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

test("quick search combines literal and pinyin terms across fields within the same record", () => {
  const fields = ["text", "multiSelect", "attachment"].map(type => ({ id: type, type }));
  const rows = [
    { id: "a", cells: { text: "张冠军", multiSelect: ["Review", "待办"], attachment: [{ filename: "测试+A.pdf", resourceId: "secret" }] } },
    { id: "b", cells: { text: "Zgj", multiSelect: ["Review", "完成"] } },
  ];
  expect(tableSearchValues(fields, rows[0])).toEqual(["张冠军", "Review", "待办", "测试+A.pdf"]);
  const matches = new Map([
    ["张冠军", new Map([["zgj", [[0, 3]]]])],
    ["待办", new Map([["db", [[0, 2]]]])],
    ["测试+A.pdf", new Map([["cs", [[0, 2]]]])],
  ]);
  const find = query => filterTableRecordsBySearch(fields, rows, query, matches).map(row => row.id);
  expect(find(" ZGJ review ")).toEqual(["a", "b"]);
  expect(find("db cs +A.")).toEqual(["a"]);
  expect(find("完成 zgj")).toEqual(["b"]);
  expect(find("完成 cs")).toEqual([]);
  expect(find("secret")).toEqual([]);
  expect(find(".*")).toEqual([]);
});
