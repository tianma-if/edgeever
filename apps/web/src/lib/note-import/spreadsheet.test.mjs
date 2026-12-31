import { expect, test } from "bun:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { utils, write } from "xlsx";
import { MemoryImportIndex } from "@edgeever/shared/note-import";
import { CELL_TEXT_LIMIT, TABLE_FIELD_LIMIT, TABLE_RECORD_LIMIT } from "@edgeever/shared/table";
import { SpreadsheetSession } from "./spreadsheet-session";
import { tableDocumentToCsv } from "@edgeever/shared";
import { parseSpreadsheet, mapSheet, buildSpreadsheetTable } from "./spreadsheet";

const csv = text => new File([text], "库存.csv");
const values = doc => doc.records.map(row => doc.fields.map(field => row.cells[field.id]));

test("quoted Chinese CSV, identifiers, literal formulas, mixed values and explicit mappings round trip", async () => {
  const input = '产品ID,价格,描述,代码,混合\n42,12,"中,文\n第二行",0001,2\n43,2,=1+2,12345678901234567890,字';
  const { sheets: [sheet] } = await parseSpreadsheet(csv(input));
  const map = mapSheet(sheet, 1);
  expect(map.types).toEqual(["text", "number", "text", "text", "text"]);
  const doc = buildSpreadsheetTable(sheet, map);
  expect(values(doc)).toEqual([["42", 12, "中,文\n第二行", "0001", "2"], ["43", 2, "=1+2", "12345678901234567890", "字"]]);
  expect(tableDocumentToCsv(doc)).toBe("\uFEFF" + input);
  expect(values(buildSpreadsheetTable(sheet, mapSheet(sheet, 1, { 1: "text" })))[0][1]).toBe("12");
  expect(mapSheet(sheet, 1, { 4: "number" }).error).toBe("invalidNumber");
});

test("a quoted carriage return stays in its cell on CSV export", async () => {
  const input = '内容\n"甲\r乙"';
  const { sheets: [sheet] } = await parseSpreadsheet(csv(input));
  expect(tableDocumentToCsv(buildSpreadsheetTable(sheet, mapSheet(sheet, 1)))).toBe("\uFEFF" + input);
});

test("explicit blank CSV records count toward the limit and normalized field names appear in preview", async () => {
  const { sheets: [sheet] } = await parseSpreadsheet(csv(" 名称 ,库存\n甲,1\n,"));
  const map = mapSheet(sheet, 1);
  expect(map).toMatchObject({ names: ["名称", "库存"], count: 2, normalizedHeader: true, error: "" });
  expect(values(buildSpreadsheetTable(sheet, map))).toEqual([["甲", 1], ["", null]]);
});

test("the complete selection is checked before importing and deselected sheets produce no notes", async () => {
  const files = [csv("价格\n20"), new File([Array(TABLE_RECORD_LIMIT + 2).fill("1").join("\n")], "oversize.csv")].map(file => ({ path: file.name, file }));
  const index = new MemoryImportIndex();
  const session = new SpreadsheetSession(files, index, crypto.randomUUID());
  const initial = await session.scan(new AbortController().signal, () => {});
  expect(initial).toMatchObject({ notes: 2, errors: 1 });
  const [first, second] = initial.spreadsheet.sheets;
  const selected = await session.configure({ key: second.key, selected: false });
  expect(selected).toMatchObject({ notes: 1, errors: 0 });
  expect((await index.page("note")).map(note => note.title)).toEqual(["库存"]);
  await session.configure({ key: first.key, column: 0, type: "text" });
  const doc = await session.readNote(first.key);
  expect(doc.contentMarkdown).toBe((await session.readNote(first.key)).contentMarkdown);
  expect(doc.note.notebookKey).toBe("");
});

test("header selection, row/column limits and text length are checked before creating a note", async () => {
  const { sheets: [sheet] } = await parseSpreadsheet(csv("标题\n名称,数量\n例子,3"));
  expect(mapSheet(sheet, 2)).toMatchObject({ names: ["名称", "数量"], count: 1 });
  expect(mapSheet(sheet, 0).count).toBe(3);
  for (const [text, code] of [
    [Array(TABLE_RECORD_LIMIT + 2).fill("1").join("\n"), "dimensions"],
    [Array(TABLE_FIELD_LIMIT + 1).fill("a").join(","), "dimensions"],
    ["内容\n" + "字".repeat(CELL_TEXT_LIMIT + 1), "cellLength"],
  ]) {
    const { sheets: [source] } = await parseSpreadsheet(csv(text));
    const map = mapSheet(source, 1);
    expect(map.error).toBe(code);
    expect(() => buildSpreadsheetTable(source, map)).toThrow(code);
  }
});

test("XLSX reads cached values including zero, reports missing results, preserves styled IDs, skips empty sheets", async () => {
  const wb = utils.book_new();
  const ws = utils.aoa_to_sheet([["编号", "计算", "缺值", "长号码"], [12, 0, 1, 987654321]]);
  ws.A2.z = "00000";
  ws.B2.f = "2-2";
  ws.C2.f = "3+3";
  utils.book_append_sheet(wb, ws, "中文");
  utils.book_append_sheet(wb, utils.aoa_to_sheet([]), "空");
  utils.book_append_sheet(wb, utils.aoa_to_sheet([["库存"], [100]]), "库房");
  const zip = unzipSync(new Uint8Array(write(wb, { type: "array", bookType: "xlsx" })));
  const path = "xl/worksheets/sheet1.xml";
  zip[path] = strToU8(strFromU8(zip[path]).replace("<f>3+3</f><v>1</v>", "<f>3+3</f>").replace("<v>987654321</v>", "<v>12345678901234567890</v>"));
  const parsed = await parseSpreadsheet(new File([zipSync(zip)], "测试.xlsx"));
  expect(parsed.skipped).toEqual(["空"]);
  expect(parsed.sheets.map(s => s.name)).toEqual(["中文", "库房"]);
  const sheet = parsed.sheets[0];
  expect(sheet.missingResults).toEqual(["C2"]);
  expect(values(buildSpreadsheetTable(sheet, mapSheet(sheet, 1)))).toEqual([["00012", 0, "", "12345678901234567890"]]);
});

test("numeric inference accepts equivalent decimal notation and keeps non-round-tripping decimals as text", async () => {
  const { sheets: [sheet] } = await parseSpreadsheet(csv("数量,指数,精度,编号\n+1.2345678901234560,1e20,1.234567890123456789,001"));
  const map = mapSheet(sheet, 1);
  expect(map.types).toEqual(["number", "number", "text", "text"]);
  expect(values(buildSpreadsheetTable(sheet, map))[0]).toEqual([1.234567890123456, 1e20, "1.234567890123456789", "001"]);
});

test("XLSX distinguishes missing caches from saved zero and preserves styled long IDs and numeric prices", async () => {
  const wb = utils.book_new();
  const ws = utils.aoa_to_sheet([["未缓存", "零", "价格", "编号", "布尔缺值"], [1, 0, 2, 123, true]]);
  ws.A2.f = "1+1";
  ws.B2.f = "1-1";
  ws.E2.f = "TRUE()";
  ws.D2.z = "00000000000000000000";
  utils.book_append_sheet(wb, ws, "报价");
  const zip = unzipSync(new Uint8Array(write(wb, { type: "array", bookType: "xlsx" })));
  const path = "xl/worksheets/sheet1.xml";
  zip[path] = strToU8(strFromU8(zip[path])
    .replace(/<c r="A2"[^>]*><f>1\+1<\/f><v>1<\/v>/, '<c r="A2"><f>1+1</f><v/>')
    .replace("<f>TRUE()</f><v>1</v>", "<f>TRUE()</f>")
    .replace("<v>2</v>", "<v>159.77000000000001</v>")
    .replace("<v>123</v>", "<v>12345678901234567</v>"));
  const { sheets: [sheet] } = await parseSpreadsheet(new File([zipSync(zip)], "报价.xlsx"));
  expect(sheet.missingResults).toEqual(["A2", "E2"]);
  expect(values(buildSpreadsheetTable(sheet, mapSheet(sheet, 1)))[0]).toEqual(["", 0, 159.77, "00012345678901234567", ""]);
});

test("preflight counts fields from the confirmed header onwards and applies limits to the mapped type", async () => {
  const preamble = Array(41).fill("封面").join(",");
  const { sheets: [sheet] } = await parseSpreadsheet(csv(preamble + "\n名称,数量\n甲,1." + "0".repeat(2000)));
  expect(mapSheet(sheet, 1).error).toBe("dimensions");
  const map = mapSheet(sheet, 2);
  expect(map).toMatchObject({ names: ["名称", "数量"], count: 1, error: "" });
  expect(values(buildSpreadsheetTable(sheet, map))).toEqual([["甲", 1]]);
  expect(mapSheet(sheet, 2, { 1: "text" }).error).toBe("cellLength");
});

test("CSV encoding markers preserve Chinese and undecodable source bytes never become replacement characters", async () => {
  const content = "产品,数量\n灯具,5";
  for (const data of [Buffer.from("\uFEFF" + content, "utf16le"), Buffer.from("\uFEFF" + content, "utf16le").swap16()]) {
    const { sheets: [sheet] } = await parseSpreadsheet(new File([data], "产品.csv"));
    expect(values(buildSpreadsheetTable(sheet, mapSheet(sheet, 1)))).toEqual([["灯具", 5]]);
  }
  const legacy = new File([Uint8Array.of(0xc3, 0xfb, 0xb3, 0xc6, 10, 65)], "legacy.csv");
  await expect(parseSpreadsheet(legacy)).rejects.toThrow("csvEncoding");
});

test("a long numeric ID without a resolved format retains its original digits", async () => {
  const wb = utils.book_new();
  const ws = utils.aoa_to_sheet([["编号"], [12345]]);
  ws.A2.z = "00000";
  utils.book_append_sheet(wb, ws, "数据");
  const zip = unzipSync(new Uint8Array(write(wb, { type: "array", bookType: "xlsx" })));
  const styles = "xl/styles.xml", sheet = "xl/worksheets/sheet1.xml";
  zip[styles] = strToU8(strFromU8(zip[styles]).replace(/<xf numFmtId="(?!0")\d+"/, '<xf numFmtId="399"'));
  zip[sheet] = strToU8(strFromU8(zip[sheet]).replace("<v>12345</v>", "<v>12345678901234567890</v>"));
  const { sheets: [source] } = await parseSpreadsheet(new File([zipSync(zip)], "数据.xlsx"));
  expect(values(buildSpreadsheetTable(source, mapSheet(source, 1)))).toEqual([["12345678901234567890"]]);
});
