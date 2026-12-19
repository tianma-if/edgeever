import Foundation

enum StructuredTableFieldType: String, Sendable, Equatable {
    case text
    case number
    case checkbox
    case date
    case datetime
    case select
    case multiSelect
    case url
    case attachment
}

struct StructuredTableField: Identifiable, Sendable, Equatable {
    let id: String
    let name: String
    let type: StructuredTableFieldType
    let options: [String]
    let optionColors: [String: String]
    let isPage: Bool
    let isFormula: Bool
}

struct StructuredTableRecord: Identifiable, Sendable, Equatable {
    let id: String
    var cells: [String: JSONValue]
}

struct StructuredTableViewInfo: Identifiable, Sendable, Equatable {
    let id: String
    let name: String
}

enum StructuredTableOperationPayload: Sendable, Equatable {
    case addRecord(recordId: String, cells: [String: JSONValue])
    case updateRecord(recordId: String, cells: [String: JSONValue])
    case removeRecord(recordId: String)

    func toJSON() -> JSONValue {
        switch self {
        case .addRecord(let recordId, let cells):
            return .object([
                "op": .string("add_record"),
                "recordId": .string(recordId),
                "cells": .object(cells),
            ])
        case .updateRecord(let recordId, let cells):
            return .object([
                "op": .string("update_record"),
                "recordId": .string(recordId),
                "cells": .object(cells),
            ])
        case .removeRecord(let recordId):
            return .object([
                "op": .string("remove_record"),
                "recordId": .string(recordId),
            ])
        }
    }
}

struct StructuredTableDocument: Sendable, Equatable {
    static let markerPrefix = "<!-- edgeever-table-v1:"
    static let recordLimit = 2000

    let schemaVersion: Int
    let fields: [StructuredTableField]
    var records: [StructuredTableRecord]
    let views: [StructuredTableViewInfo]
    let requiresServerExecution: Bool
    let rawRoot: [String: JSONValue]

    static func parse(_ markdown: String) -> StructuredTableDocument? {
        guard let encoded = extractMarkerPayload(from: markdown) else { return nil }
        guard let decodedData = decodeBase64URL(encoded) else { return nil }
        guard let root = try? EdgeEverJSON.decoder.decode([String: JSONValue].self, from: decodedData) else {
            return nil
        }
        guard case .number(let versionNum) = root["schemaVersion"] else { return nil }
        let version = Int(versionNum)
        guard (1...4).contains(version) else { return nil }

        let computedIds: Set<String> = {
            guard case .object(let computed) = root["computed"] else { return [] }
            return Set(computed.keys)
        }()

        guard case .array(let rawFields) = root["fields"], !rawFields.isEmpty else { return nil }
        var fields: [StructuredTableField] = []
        for item in rawFields {
            guard case .object(let obj) = item,
                  case .string(let id) = obj["id"], !id.isEmpty,
                  case .string(let rawType) = obj["type"],
                  let type = StructuredTableFieldType(rawValue: rawType)
            else { return nil }
            let name: String = {
                if case .string(let rawName) = obj["name"], !rawName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    return rawName.trimmingCharacters(in: .whitespacesAndNewlines)
                }
                return "字段"
            }()
            var options: [String] = []
            if case .array(let rawOptions) = obj["options"] {
                for opt in rawOptions {
                    if case .string(let str) = opt, !str.isEmpty { options.append(str) }
                }
            }
            var optionColors: [String: String] = [:]
            if case .object(let rawColors) = obj["optionColors"] {
                for (k, v) in rawColors {
                    if case .string(let c) = v { optionColors[k] = c }
                }
            }
            let isPage: Bool = {
                if case .bool(let flag) = obj["page"] { return flag }
                return false
            }()
            fields.append(StructuredTableField(
                id: id,
                name: name,
                type: type,
                options: options,
                optionColors: optionColors,
                isPage: isPage,
                isFormula: computedIds.contains(id)
            ))
        }

        guard case .array(let rawRecords) = root["records"] else { return nil }
        var records: [StructuredTableRecord] = []
        for item in rawRecords {
            guard case .object(let obj) = item,
                  case .string(let id) = obj["id"], !id.isEmpty
            else { return nil }
            let cells: [String: JSONValue] = {
                if case .object(let map) = obj["cells"] { return map }
                return [:]
            }()
            records.append(StructuredTableRecord(id: id, cells: cells))
        }

        var views: [StructuredTableViewInfo] = []
        if case .array(let rawViews) = root["views"] {
            for item in rawViews {
                guard case .object(let obj) = item, case .string(let id) = obj["id"] else { continue }
                let name: String = {
                    if case .string(let n) = obj["name"] { return n }
                    return ""
                }()
                views.append(StructuredTableViewInfo(id: id, name: name))
            }
        }
        if views.isEmpty {
            views = [StructuredTableViewInfo(id: "default", name: "")]
        }

        let hasRules: Bool = {
            if case .array(let arr) = root["rules"] { return !arr.isEmpty }
            return false
        }()
        let hasHistoryRef = root["historyRef"] != nil
        let requiresServer = version >= 4 || hasRules || !computedIds.isEmpty || hasHistoryRef

        return StructuredTableDocument(
            schemaVersion: version,
            fields: fields,
            records: records,
            views: views,
            requiresServerExecution: requiresServer,
            rawRoot: root
        )
    }

    static func newRecordId() -> String {
        "rec_\(UUID().uuidString.lowercased())"
    }

    func titleField() -> StructuredTableField? {
        fields.first(where: { $0.isPage }) ?? fields.first(where: { $0.type == .text }) ?? fields.first
    }

    func checkboxField() -> StructuredTableField? {
        fields.first(where: { $0.type == .checkbox && !$0.isFormula })
    }

    func filteredRecords(searchQuery: String) -> [StructuredTableRecord] {
        let trimmed = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !trimmed.isEmpty else { return records }
        let terms = trimmed.split(whereSeparator: \.isWhitespace).map(String.init)
        return records.filter { record in
            let haystack = fields
                .map { displayString(for: $0, value: record.cells[$0.id]) }
                .filter { !$0.isEmpty }
                .joined(separator: " ")
                .lowercased()
            return terms.allSatisfy { haystack.contains($0) }
        }
    }

    func displayString(for field: StructuredTableField, value: JSONValue?) -> String {
        guard let value else { return "" }
        switch value {
        case .null:
            return ""
        case .bool(let flag):
            return flag ? "true" : "false"
        case .number(let num):
            if num.rounded() == num, abs(num) < 1e15 {
                return String(Int64(num))
            }
            return String(num)
        case .string(let str):
            return str
        case .array(let items):
            if field.type == .multiSelect {
                return items.compactMap { item -> String? in
                    if case .string(let s) = item { return s }
                    return nil
                }.joined(separator: ", ")
            }
            return items.compactMap { item -> String? in
                if case .object(let obj) = item, case .string(let name) = obj["filename"] {
                    return name
                }
                if case .string(let s) = item { return s }
                return nil
            }.joined(separator: ", ")
        case .object:
            return ""
        }
    }

    func multiSelectValues(for fieldId: String, in record: StructuredTableRecord) -> [String] {
        guard case .array(let items) = record.cells[fieldId] else { return [] }
        return items.compactMap { item -> String? in
            if case .string(let s) = item, !s.isEmpty { return s }
            return nil
        }
    }

    func addingRecord(id: String = Self.newRecordId(), cells: [String: JSONValue]) -> StructuredTableDocument {
        guard records.count < Self.recordLimit else { return self }
        var normalized: [String: JSONValue] = [:]
        for field in fields {
            normalized[field.id] = cells[field.id] ?? Self.emptyCell(for: field)
        }
        var next = self
        next.records.append(StructuredTableRecord(id: id, cells: normalized))
        return next
    }

    func updatingRecord(id: String, cells: [String: JSONValue]) -> StructuredTableDocument {
        var next = self
        guard let idx = next.records.firstIndex(where: { $0.id == id }) else { return self }
        var updated = next.records[idx].cells
        for (fieldId, value) in cells {
            updated[fieldId] = value
        }
        next.records[idx].cells = updated
        return next
    }

    func duplicatingRecord(id: String, newId: String = Self.newRecordId()) -> StructuredTableDocument {
        guard records.count < Self.recordLimit,
              let idx = records.firstIndex(where: { $0.id == id })
        else { return self }
        let source = records[idx]
        var copyCells: [String: JSONValue] = [:]
        for field in fields where !field.isFormula {
            copyCells[field.id] = source.cells[field.id] ?? Self.emptyCell(for: field)
        }
        var next = self
        next.records.insert(StructuredTableRecord(id: newId, cells: copyCells), at: idx + 1)
        return next
    }

    func removingRecord(id: String) -> StructuredTableDocument {
        var next = self
        next.records.removeAll(where: { $0.id == id })
        return next
    }

    func serializeToMarkdown() throws -> String {
        var root = rawRoot
        root["records"] = .array(records.map { record in
            .object([
                "id": .string(record.id),
                "cells": .object(record.cells),
            ])
        })
        let jsonData = try EdgeEverJSON.encoder.encode(JSONValue.object(root))
        let encoded = encodeBase64URL(jsonData)
        let fallback = fallbackMarkdown()
        return "\(fallback)\n\n<!-- edgeever-table-v1:\(encoded) -->"
    }

    func fallbackMarkdown() -> String {
        let headerCells = fields.map { escapeMarkdownCell($0.name.isEmpty ? "字段" : $0.name) }
        var lines = [
            "| \(headerCells.joined(separator: " | ")) |",
            "| \(fields.map { _ in "---" }.joined(separator: " | ")) |",
        ]
        for record in records {
            let row = fields.map { field -> String in
                if field.type == .attachment, case .array(let items) = record.cells[field.id] {
                    return items.compactMap { item -> String? in
                        guard case .object(let obj) = item,
                              case .string(let rid) = obj["resourceId"],
                              case .string(let name) = obj["filename"]
                        else { return nil }
                        let escapedName = name
                            .replacingOccurrences(of: "\\", with: "\\\\")
                            .replacingOccurrences(of: "[", with: "\\[")
                            .replacingOccurrences(of: "]", with: "\\]")
                        let encodedId = rid.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? rid
                        return "[\(escapedName)](/api/v1/resources/\(encodedId)/blob)"
                    }.joined(separator: " ")
                }
                return escapeMarkdownCell(displayString(for: field, value: record.cells[field.id]))
            }
            lines.append("| \(row.joined(separator: " | ")) |")
        }
        return lines.joined(separator: "\n")
    }

    static func emptyCell(for field: StructuredTableField) -> JSONValue {
        switch field.type {
        case .checkbox: return .bool(false)
        case .number: return .null
        case .attachment, .multiSelect: return .array([])
        case .text, .date, .datetime, .select, .url: return .string("")
        }
    }

    private func escapeMarkdownCell(_ text: String) -> String {
        text
            .replacingOccurrences(of: "\r\n", with: " ")
            .replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "|", with: "\\|")
    }

    private static func extractMarkerPayload(from markdown: String) -> String? {
        guard let startRange = markdown.range(of: markerPrefix) else { return nil }
        let afterStart = markdown[startRange.upperBound...]
        guard let endRange = afterStart.range(of: "-->") else { return nil }
        let raw = afterStart[..<endRange.lowerBound]
            .replacingOccurrences(of: "\\s+", with: "", options: .regularExpression)
        return raw.isEmpty ? nil : raw
    }

    private static func decodeBase64URL(_ value: String) -> Data? {
        var base64 = value
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let remainder = base64.count % 4
        if remainder > 0 {
            base64 += String(repeating: "=", count: 4 - remainder)
        }
        return Data(base64Encoded: base64)
    }

    private func encodeBase64URL(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
