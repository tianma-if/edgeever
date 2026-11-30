import XCTest
@testable import EdgeEver

final class MemoTemplatesTests: XCTestCase {
    func testCreateSeedFromSelectableTemplate() {
        let template = SelectableMemoTemplate(MemoTemplate(
            id: "tpl",
            name: "我的周报",
            description: "desc",
            title: "【周报】",
            contentMarkdown: "## 本周",
            tags: ["work", "weekly"],
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z"
        ))
        XCTAssertEqual(template.createSeed.title, "【周报】")
        XCTAssertEqual(template.createSeed.contentMarkdown, "## 本周")
        XCTAssertEqual(template.createSeed.tagsText, "work, weekly")
        XCTAssertTrue(template.createSeed.hasContent)
        XCTAssertFalse(CreateMemoSeed(title: "", contentMarkdown: "", tagsText: "").hasContent)
        XCTAssertTrue(CreateMemoSeed(title: "a", contentMarkdown: "", tagsText: "").hasContent)
    }

    func testFromSavedMapsServerTemplate() {
        let saved = MemoTemplate(
            id: "tpl_1",
            name: "自定义",
            description: "说明",
            title: nil,
            contentMarkdown: "# Hi",
            tags: ["x"],
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z"
        )
        let row = SelectableMemoTemplate(saved)
        XCTAssertEqual(row.title, "自定义")
        XCTAssertEqual(row.contentMarkdown, "# Hi")
    }

    func testGalleryEntryBecomesCreateSeed() throws {
        let json = #"{"templates":[{"key":"daily-journal","name":"Dziennik dnia","description":"Opis","title":"Dziennik dnia","contentMarkdown":"- Plan","tags":["template","daily-journal"]}]}"#
        let response = try EdgeEverJSON.decoder.decode(TemplateGalleryResponse.self, from: Data(json.utf8))
        let row = SelectableMemoTemplate(try XCTUnwrap(response.templates.first))
        XCTAssertEqual(row.id, "gallery:daily-journal")
        XCTAssertEqual(row.createSeed.title, "Dziennik dnia")
        XCTAssertEqual(row.createSeed.contentMarkdown, "- Plan")
        XCTAssertEqual(row.createSeed.tagsText, "template, daily-journal")
    }

    func testRenderedSeedReplacesTitleVariables() throws {
        let template = SelectableMemoTemplate(MemoTemplate(
            id: "tpl_vars",
            name: "每日复盘",
            description: nil,
            title: "{{date}} {{date:YYYY/MM/DD}} {{time}} {{weekday}} {{title}} 第 {{周次}} 周 {{unknown}}",
            contentMarkdown: "body",
            tags: [],
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z"
        ))
        let shanghai = try XCTUnwrap(TimeZone(identifier: "Asia/Shanghai"))
        let now = Date(timeIntervalSince1970: 1_796_005_509) // 2026-11-30 10:25:09 +08:00
        let seed = template.renderedSeed(now: now, locale: Locale(identifier: "zh_CN"), timeZone: shanghai)
        XCTAssertEqual(seed.title, "2026-11-30 2026/11/30 10:25 周一 每日复盘 第 49 周 {{unknown}}")
    }
}
