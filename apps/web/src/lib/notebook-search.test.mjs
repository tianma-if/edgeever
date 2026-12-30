import { expect, test } from "bun:test";
import { searchNotebooks } from "./notebook-search";
import { searchTitlePinyin } from "./title-search";

test("notebook search ranks exact and prefix titles and distinguishes nested paths", async () => {
  const notebooks = [
    { id: "a", name: "学习笔记" },
    { id: "b", name: "项目管理", parentId: "a" },
    { id: "c", name: "项目管理计划" },
    { id: "d", name: "xmgl" },
    { id: "e", name: "xmgl archive" },
    { id: "f", name: "旧项目管理" },
  ];
  const search = async query => searchNotebooks(notebooks, query,
    await searchTitlePinyin(notebooks.map(n => n.name), query.toLowerCase()));
  expect((await search("XMGL")).map(n => n.id)).toEqual(["d", "e", "b", "c", "f"]);
  expect((await search("xiangmuguanli"))[0].path).toBe("学习笔记 / 项目管理");
  expect(searchNotebooks(notebooks, "学习笔记 / 项目").map(n => n.id)).toEqual(["b"]);
  expect(searchNotebooks(notebooks, "")).toEqual([]);
});
