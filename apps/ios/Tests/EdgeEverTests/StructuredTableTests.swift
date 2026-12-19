import XCTest
@testable import EdgeEver

final class StructuredTableTests: XCTestCase {
    func testParseAndSerializePreservesV4KeysAndMultiSelect() throws {
        let json = """
        {
          "schemaVersion": 4,
          "fields": [
            {"id": "fld_name", "name": "任务", "type": "text"},
            {"id": "fld_tags", "name": "标签", "type": "multiSelect", "options": ["前端", "后端"], "optionColors": {"前端": "blue"}},
            {"id": "fld_done", "name": "完成", "type": "checkbox"}
          ],
          "records": [
            {"id": "rec_1", "cells": {"fld_name": "补齐多维表格", "fld_tags": ["前端", "后端"], "fld_done": true}}
          ],
          "views": [
            {"id": "default", "name": "", "match": "all", "filters": [], "sorts": []}
          ],
          "rules": [
            {"trigger": "create", "condition": true, "actions": []}
          ],
          "history": {"events": [], "deleted": []}
        }
        """
        let encoded = Data(json.utf8)
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        let markdown = "| 任务 | 标签 | 完成 |\n| --- | --- | --- |\n\n<!-- edgeever-table-v1:\(encoded) -->"

        let parsed = try XCTUnwrap(StructuredTableDocument.parse(markdown))
        XCTAssertEqual(parsed.schemaVersion, 4)
        XCTAssertTrue(parsed.requiresServerExecution)
        XCTAssertEqual(parsed.fields.count, 3)
        XCTAssertEqual(parsed.fields[1].type, .multiSelect)
        XCTAssertEqual(parsed.multiSelectValues(for: "fld_tags", in: parsed.records[0]), ["前端", "后端"])

        let updated = parsed.addingRecord(id: "rec_2", cells: [
            "fld_name": .string("新任务"),
            "fld_tags": .array([.string("前端")]),
            "fld_done": .bool(false),
        ])
        let serialized = try updated.serializeToMarkdown()
        let reparsed = try XCTUnwrap(StructuredTableDocument.parse(serialized))
        XCTAssertEqual(reparsed.records.count, 2)
        XCTAssertNotNil(reparsed.rawRoot["rules"])
        XCTAssertNotNil(reparsed.rawRoot["history"])
        XCTAssertEqual(reparsed.filteredRecords(searchQuery: "新任务").map(\.id), ["rec_2"])
    }

    func testPlainV2TableAllowsOfflineLocalEditsAndDuplicateDelete() throws {
        let json = """
        {
          "schemaVersion": 2,
          "fields": [
            {"id": "fld_name", "name": "Name", "type": "text"},
            {"id": "fld_status", "name": "Status", "type": "select", "options": ["Todo", "Done"]}
          ],
          "records": [
            {"id": "rec_1", "cells": {"fld_name": "Alpha", "fld_status": "Todo"}}
          ],
          "views": [
            {"id": "default", "name": "", "match": "all", "filters": [], "sorts": []}
          ]
        }
        """
        let encoded = Data(json.utf8)
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        let doc = try XCTUnwrap(StructuredTableDocument.parse("<!-- edgeever-table-v1:\(encoded) -->"))
        XCTAssertFalse(doc.requiresServerExecution)

        let duped = doc.duplicatingRecord(id: "rec_1", newId: "rec_copy")
        XCTAssertEqual(duped.records.map(\.id), ["rec_1", "rec_copy"])
        XCTAssertEqual(duped.displayString(for: doc.fields[0], value: duped.records[1].cells["fld_name"]), "Alpha")

        let edited = duped.updatingRecord(id: "rec_copy", cells: ["fld_status": .string("Done")])
        XCTAssertEqual(edited.displayString(for: doc.fields[1], value: edited.records[1].cells["fld_status"]), "Done")

        let deleted = edited.removingRecord(id: "rec_1")
        XCTAssertEqual(deleted.records.map(\.id), ["rec_copy"])
    }

    func testViewFilteringSortingColumnsGroupingAndBoardLanes() throws {
        let json = """
        {
          "schemaVersion": 3,
          "fields": [
            {"id": "fld_title", "name": "任务", "type": "text", "page": true},
            {"id": "fld_status", "name": "状态", "type": "select", "options": ["待开始", "进行中", "已完成"]},
            {"id": "fld_cost", "name": "费用", "type": "number"},
            {"id": "fld_link", "name": "链接", "type": "url"},
            {"id": "fld_hidden", "name": "备注", "type": "text"}
          ],
          "records": [
            {"id": "r1", "cells": {"fld_title": "A", "fld_status": "已完成", "fld_cost": 300, "fld_link": "https://edgeever.dev/docs/", "fld_hidden": "x"}},
            {"id": "r2", "cells": {"fld_title": "B", "fld_status": "待开始", "fld_cost": 100}},
            {"id": "r3", "cells": {"fld_title": "C", "fld_status": "进行中", "fld_cost": 200}}
          ],
          "views": [
            {
              "id": "v_active",
              "name": "未完成",
              "match": "all",
              "filters": [{"fieldId": "fld_status", "operator": "notIn", "values": ["已完成"]}],
              "sorts": [{"fieldId": "fld_cost", "direction": "desc"}],
              "columns": [
                {"fieldId": "fld_title", "width": 200},
                {"fieldId": "fld_status"},
                {"fieldId": "fld_hidden", "hidden": true}
              ],
              "groupBy": {"fieldId": "fld_status", "direction": "asc"}
            },
            {
              "id": "v_board",
              "name": "看板",
              "match": "all",
              "filters": [],
              "sorts": [],
              "layout": {"type": "board", "fieldId": "fld_status"}
            }
          ]
        }
        """
        let encoded = Data(json.utf8)
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        let doc = try XCTUnwrap(StructuredTableDocument.parse("<!-- edgeever-table-v1:\(encoded) -->"))

        let activeView = doc.views[0]
        XCTAssertEqual(activeView.defaultDisplayMode, .grid)
        XCTAssertEqual(doc.visibleFields(for: activeView).map(\.id), ["fld_title", "fld_status", "fld_cost", "fld_link"])
        XCTAssertEqual(doc.orderedModalFields(for: activeView).last?.id, "fld_hidden")

        let filtered = doc.records(for: activeView)
        XCTAssertEqual(filtered.map(\.id), ["r3", "r2"])

        let sections = try XCTUnwrap(doc.groupedSections(for: activeView, records: filtered))
        XCTAssertEqual(sections.map(\.label), ["待开始", "进行中"])

        let gridSpec = try XCTUnwrap(doc.gridColumnSpec(for: activeView))
        XCTAssertEqual(gridSpec.frozenField.id, "fld_title")
        XCTAssertEqual(gridSpec.scrollFields.map(\.id), ["fld_status", "fld_cost", "fld_link"])

        let boardView = doc.views[1]
        XCTAssertEqual(boardView.defaultDisplayMode, .board)
        let board = try XCTUnwrap(doc.boardLanes(for: boardView, records: doc.records(for: boardView)))
        XCTAssertEqual(board.lanes.map(\.label), ["待开始", "进行中", "已完成"])
        XCTAssertEqual(doc.compactDisplayString(for: doc.fields[3], value: doc.records[0].cells["fld_link"]), "edgeever.dev/docs")
    }
}
