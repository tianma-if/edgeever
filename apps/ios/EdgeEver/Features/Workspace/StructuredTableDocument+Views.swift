import Foundation
import CoreGraphics

extension StructuredTableDocument {
    func visibleFields(for view: StructuredTableViewInfo?) -> [StructuredTableField] {
        guard !fields.isEmpty else { return [] }
        guard let view, !view.columns.isEmpty else { return fields }
        let byId = Dictionary(uniqueKeysWithValues: fields.map { ($0.id, $0) })
        var ordered: [StructuredTableField] = []
        var configuredIds: Set<String> = []
        for col in view.columns {
            configuredIds.insert(col.fieldId)
            if col.hidden { continue }
            if let field = byId[col.fieldId], !ordered.contains(where: { $0.id == field.id }) {
                ordered.append(field)
            }
        }
        for field in fields where !configuredIds.contains(field.id) {
            ordered.append(field)
        }
        return ordered.isEmpty ? fields : ordered
    }

    func orderedModalFields(for view: StructuredTableViewInfo?) -> [StructuredTableField] {
        let visible = visibleFields(for: view)
        let visibleIds = Set(visible.map(\.id))
        return visible + fields.filter { !visibleIds.contains($0.id) }
    }

    func columnWidth(for field: StructuredTableField, view: StructuredTableViewInfo?, isFrozen: Bool) -> CGFloat {
        let configured = view?.columns.first(where: { $0.fieldId == field.id })?.width
        if isFrozen {
            if let configured {
                return CGFloat(max(116, min(168, Int((configured * 0.72).rounded()))))
            }
            return field.type == .checkbox ? 76 : 138
        }
        if let configured {
            return CGFloat(max(72, min(200, Int((configured * 0.78).rounded()))))
        }
        switch field.type {
        case .text: return 150
        case .number: return 88
        case .checkbox: return 60
        case .date: return 106
        case .datetime: return 138
        case .select: return 108
        case .multiSelect: return 146
        case .url: return 144
        case .attachment: return 120
        }
    }

    func gridColumnSpec(for view: StructuredTableViewInfo?) -> StructuredTableGridColumnSpec? {
        let visible = visibleFields(for: view)
        guard !visible.isEmpty else { return nil }
        let primary = visible.first(where: { $0.isPage }) ?? visible[0]
        let scrollFields = visible.filter { $0.id != primary.id }
        let frozenWidth = columnWidth(for: primary, view: view, isFrozen: true)
        var widths: [String: CGFloat] = [primary.id: frozenWidth]
        var totalScrollWidth: CGFloat = 0
        for field in scrollFields {
            let w = columnWidth(for: field, view: view, isFrozen: false)
            widths[field.id] = w
            totalScrollWidth += w
        }
        return StructuredTableGridColumnSpec(
            frozenField: primary,
            frozenWidth: frozenWidth,
            scrollFields: scrollFields,
            widths: widths,
            totalScrollWidth: totalScrollWidth
        )
    }

    func compactListFields(for view: StructuredTableViewInfo?) -> StructuredTableCompactListLayout? {
        let visible = visibleFields(for: view)
        guard !visible.isEmpty else { return nil }
        let title = visible.first(where: { $0.isPage })
            ?? visible.first(where: { $0.type == .text })
            ?? visible[0]
        let checkbox = visible.first(where: { $0.id != title.id && $0.type == .checkbox && !$0.isFormula })
        let badge = visible.first(where: { $0.id != title.id && $0.type == .select })
        let excluded = Set([title.id, checkbox?.id, badge?.id].compactMap { $0 })
        let secondary = Array(visible.filter { !excluded.contains($0.id) }.prefix(3))
        return StructuredTableCompactListLayout(
            titleField: title,
            checkboxField: checkbox,
            primaryBadgeField: badge,
            secondaryFields: secondary
        )
    }

    func filteredRecords(searchQuery: String) -> [StructuredTableRecord] {
        records(for: nil, searchQuery: searchQuery)
    }

    func records(
        for view: StructuredTableViewInfo?,
        searchQuery: String = "",
        now: Date = Date()
    ) -> [StructuredTableRecord] {
        let fieldById = Dictionary(uniqueKeysWithValues: fields.map { ($0.id, $0) })
        var result = records

        if let view, !view.filters.isEmpty {
            result = result.filter { record in
                if view.matchAll {
                    return view.filters.allSatisfy { filter in
                        guard let field = fieldById[filter.fieldId] else { return true }
                        return matchesFilter(field: field, value: record.cells[field.id], filter: filter, now: now)
                    }
                } else {
                    return view.filters.contains { filter in
                        guard let field = fieldById[filter.fieldId] else { return true }
                        return matchesFilter(field: field, value: record.cells[field.id], filter: filter, now: now)
                    }
                }
            }
        }

        if let view, !view.sorts.isEmpty {
            let indexed = result.enumerated().map { ($0.offset, $0.element) }
            result = indexed.sorted { lhs, rhs in
                for sort in view.sorts {
                    guard let field = fieldById[sort.fieldId] else { continue }
                    let cmp = compareCell(
                        field: field,
                        lhs: lhs.1.cells[field.id],
                        rhs: rhs.1.cells[field.id],
                        legacy: sort.isLegacy
                    )
                    if cmp != .orderedSame {
                        return cmp == .orderedAscending ? sort.ascending : !sort.ascending
                    }
                }
                return lhs.0 < rhs.0
            }.map(\.1)
        }

        let trimmed = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !trimmed.isEmpty else { return result }
        let terms = trimmed.split(whereSeparator: \.isWhitespace).map(String.init)
        return result.filter { record in
            let haystack = fields
                .map { displayString(for: $0, value: record.cells[$0.id]) }
                .filter { !$0.isEmpty }
                .joined(separator: " ")
                .lowercased()
            return terms.allSatisfy { haystack.contains($0) }
        }
    }

    func groupedSections(
        for view: StructuredTableViewInfo?,
        records: [StructuredTableRecord]
    ) -> [StructuredTableRecordSection]? {
        guard let group = view?.groupBy,
              let field = fields.first(where: { $0.id == group.fieldId })
        else { return nil }
        let optionOrder = Dictionary(uniqueKeysWithValues: field.options.enumerated().map { ($0.element, $0.offset) })
        struct Bucket {
            let key: String
            let label: String
            let isEmpty: Bool
            let orderRank: Int
            let sortText: String
            var records: [StructuredTableRecord]
        }
        var buckets: [String: Bucket] = [:]
        for record in records {
            let val = record.cells[field.id]
            let key: String
            let label: String
            let isEmpty: Bool
            let rank: Int
            let sortText: String
            switch field.type {
            case .checkbox:
                let checked: Bool = {
                    if case .bool(let flag) = val { return flag }
                    return false
                }()
                key = checked ? "true" : "false"
                label = checked ? "✓" : "—"
                isEmpty = false
                rank = checked ? 0 : 1
                sortText = key
            case .select:
                let raw = displayString(for: field, value: val).trimmingCharacters(in: .whitespacesAndNewlines)
                if raw.isEmpty {
                    key = "__empty__"; label = ""; isEmpty = true; rank = Int.max; sortText = ""
                } else {
                    key = "opt:\(raw)"; label = raw; isEmpty = false
                    rank = optionOrder[raw] ?? (Int.max - 1); sortText = raw
                }
            case .datetime:
                let raw = displayString(for: field, value: val).trimmingCharacters(in: .whitespacesAndNewlines)
                if raw.isEmpty {
                    key = "__empty__"; label = ""; isEmpty = true; rank = Int.max; sortText = ""
                } else {
                    let day = String(raw.prefix(10))
                    key = "dt:\(day)"; label = day; isEmpty = false; rank = 0; sortText = day
                }
            default:
                let raw = displayString(for: field, value: val).trimmingCharacters(in: .whitespacesAndNewlines)
                if raw.isEmpty {
                    key = "__empty__"; label = ""; isEmpty = true; rank = Int.max; sortText = ""
                } else {
                    key = "val:\(raw)"; label = raw; isEmpty = false; rank = 0; sortText = raw
                }
            }
            if var existing = buckets[key] {
                existing.records.append(record)
                buckets[key] = existing
            } else {
                buckets[key] = Bucket(key: key, label: label, isEmpty: isEmpty, orderRank: rank, sortText: sortText, records: [record])
            }
        }
        let sorted = buckets.values.sorted { lhs, rhs in
            if lhs.isEmpty != rhs.isEmpty { return !lhs.isEmpty }
            if lhs.orderRank != rhs.orderRank {
                return group.ascending ? lhs.orderRank < rhs.orderRank : lhs.orderRank > rhs.orderRank
            }
            let cmp = lhs.sortText.localizedStandardCompare(rhs.sortText)
            return group.ascending ? cmp == .orderedAscending : cmp == .orderedDescending
        }
        return sorted.map {
            StructuredTableRecordSection(
                id: $0.key,
                label: $0.label,
                isEmpty: $0.isEmpty,
                field: field,
                records: $0.records
            )
        }
    }

    func boardLanes(
        for view: StructuredTableViewInfo?,
        records: [StructuredTableRecord]
    ) -> (field: StructuredTableField, lanes: [StructuredTableBoardLane])? {
        let preferredId: String? = {
            if case .board(let fid) = view?.layout { return fid }
            return nil
        }()
        guard let field = (preferredId.flatMap { fid in fields.first(where: { $0.id == fid && $0.type == .select }) }
                           ?? fields.first(where: { $0.type == .select }))
        else { return nil }

        var order: [String] = field.options
        var grouped: [String: [StructuredTableRecord]] = [:]
        for opt in order { grouped[opt] = [] }
        var emptyRecords: [StructuredTableRecord] = []

        for record in records {
            let val = displayString(for: field, value: record.cells[field.id]).trimmingCharacters(in: .whitespacesAndNewlines)
            if val.isEmpty {
                emptyRecords.append(record)
            } else {
                if grouped[val] == nil {
                    order.append(val)
                    grouped[val] = []
                }
                grouped[val]?.append(record)
            }
        }

        var lanes: [StructuredTableBoardLane] = order.map { option in
            StructuredTableBoardLane(
                id: "opt:\(option)",
                label: option,
                isEmpty: false,
                optionValue: option,
                records: grouped[option] ?? []
            )
        }
        if !emptyRecords.isEmpty || lanes.isEmpty {
            lanes.append(StructuredTableBoardLane(
                id: "__empty__",
                label: "",
                isEmpty: true,
                optionValue: "",
                records: emptyRecords
            ))
        }
        return (field, lanes)
    }

    func compactDisplayString(for field: StructuredTableField, value: JSONValue?) -> String {
        guard let value else { return "" }
        if field.type == .checkbox {
            if case .bool(let flag) = value { return flag ? "✓" : "" }
            return ""
        }
        if field.type == .attachment, case .array(let items) = value {
            let names = items.compactMap { item -> String? in
                if case .object(let obj) = item, case .string(let name) = obj["filename"], !name.isEmpty { return name }
                if case .string(let s) = item, !s.isEmpty { return s }
                return nil
            }
            guard let first = names.first else { return "" }
            return names.count == 1 ? first : "\(first) +\(names.count - 1)"
        }
        let raw = displayString(for: field, value: value).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return "" }
        if field.type == .url {
            var trimmed = raw
            if trimmed.lowercased().hasPrefix("https://") { trimmed.removeFirst(8) }
            else if trimmed.lowercased().hasPrefix("http://") { trimmed.removeFirst(7) }
            if trimmed.hasSuffix("/") { trimmed.removeLast() }
            return trimmed
        }
        if field.type == .datetime, raw.contains("T"), let date = Self.parseISO8601Date(raw) {
            let formatter = DateFormatter()
            formatter.calendar = Calendar(identifier: .gregorian)
            formatter.dateFormat = "yyyy-MM-dd HH:mm"
            return formatter.string(from: date)
        }
        return raw
    }

    private func matchesFilter(
        field: StructuredTableField,
        value: JSONValue?,
        filter: StructuredTableFilter,
        now: Date
    ) -> Bool {
        let op = filter.operatorName
        let isEmptyVal: Bool = {
            guard let value else { return true }
            switch value {
            case .null: return true
            case .bool(let flag): return field.type == .checkbox ? !flag : false
            case .string(let s): return s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            case .array(let arr): return arr.isEmpty
            case .number: return false
            case .object: return true
            }
        }()
        if op == "empty" { return isEmptyVal }
        if op == "notEmpty" { return !isEmptyVal }

        if field.type == .checkbox {
            let flag: Bool = {
                if case .bool(let b) = value { return b }
                return false
            }()
            let expected: Bool = {
                if case .bool(let b) = filter.value { return b }
                if case .string(let s) = filter.value { return s == "true" }
                return false
            }()
            return op == "neq" ? flag != expected : flag == expected
        }

        if field.type == .number {
            guard case .number(let num) = value else { return false }
            let expected: Double? = {
                if case .number(let n) = filter.value { return n }
                if case .string(let s) = filter.value { return Double(s) }
                return nil
            }()
            guard let expected else { return true }
            switch op {
            case "eq": return num == expected
            case "neq": return num != expected
            case "lt": return num < expected
            case "lte": return num <= expected
            case "gt": return num > expected
            case "gte": return num >= expected
            default: return true
            }
        }

        if field.type == .multiSelect {
            let items: Set<String> = {
                guard case .array(let arr) = value else { return [] }
                return Set(arr.compactMap { if case .string(let s) = $0 { return s }; return nil })
            }()
            switch op {
            case "hasAny": return !filter.values.isEmpty && filter.values.contains { items.contains($0) }
            case "hasAll": return !filter.values.isEmpty && filter.values.allSatisfy { items.contains($0) }
            case "hasNone": return filter.values.allSatisfy { !items.contains($0) }
            default:
                let target = filterStringValue(filter.value).lowercased()
                return op == "eq"
                    ? items.contains { $0.lowercased() == target }
                    : items.contains { $0.lowercased().contains(target) }
            }
        }

        if field.type == .select {
            let current = displayString(for: field, value: value)
            switch op {
            case "in": return filter.values.contains(current)
            case "notIn": return !filter.values.contains(current)
            case "eq": return current == filterStringValue(filter.value)
            case "neq": return current != filterStringValue(filter.value)
            default: return current.lowercased().contains(filterStringValue(filter.value).lowercased())
            }
        }

        if field.type == .date || field.type == .datetime {
            let raw = displayString(for: field, value: value).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !raw.isEmpty else { return false }
            let cellDay: String = {
                if field.type == .datetime, let parsed = Self.parseISO8601Date(raw) {
                    return Self.localDayString(from: parsed)
                }
                return String(raw.prefix(10))
            }()
            if let range = Self.relativeDateRange(operatorName: op, now: now) {
                return cellDay >= range.0 && cellDay <= range.1
            }
            let expected = filterStringValue(filter.value)
            let expectedDay = String(expected.prefix(10))
            switch op {
            case "eq": return cellDay == expectedDay
            case "lt": return cellDay < expectedDay
            case "gt": return cellDay > expectedDay
            case "between":
                guard let endVal = filter.endValue else { return true }
                return cellDay >= expectedDay && cellDay <= String(endVal.prefix(10))
            default: return true
            }
        }

        let current = displayString(for: field, value: value)
        let expected = filterStringValue(filter.value)
        switch op {
        case "eq": return current == expected
        case "neq": return current != expected
        case "notContains": return !current.lowercased().contains(expected.lowercased())
        case "contains": return current.lowercased().contains(expected.lowercased())
        default: return true
        }
    }

    private func compareCell(
        field: StructuredTableField,
        lhs: JSONValue?,
        rhs: JSONValue?,
        legacy: Bool
    ) -> ComparisonResult {
        switch field.type {
        case .number:
            let a: Double? = { if case .number(let n) = lhs { return n }; return nil }()
            let b: Double? = { if case .number(let n) = rhs { return n }; return nil }()
            switch (a, b) {
            case (nil, nil): return .orderedSame
            case (nil, _): return .orderedDescending
            case (_, nil): return .orderedAscending
            case let (x?, y?): return x == y ? .orderedSame : (x < y ? .orderedAscending : .orderedDescending)
            }
        case .checkbox:
            let a = { if case .bool(let flag) = lhs { return flag ? 1 : 0 }; return 0 }()
            let b = { if case .bool(let flag) = rhs { return flag ? 1 : 0 }; return 0 }()
            return a == b ? .orderedSame : (a < b ? .orderedAscending : .orderedDescending)
        case .select where !legacy:
            let a = displayString(for: field, value: lhs)
            let b = displayString(for: field, value: rhs)
            if a.isEmpty && b.isEmpty { return .orderedSame }
            if a.isEmpty { return .orderedDescending }
            if b.isEmpty { return .orderedAscending }
            let ia = field.options.firstIndex(of: a) ?? Int.max
            let ib = field.options.firstIndex(of: b) ?? Int.max
            if ia != ib { return ia < ib ? .orderedAscending : .orderedDescending }
            return a.localizedStandardCompare(b)
        default:
            let a = displayString(for: field, value: lhs)
            let b = displayString(for: field, value: rhs)
            if a.isEmpty && b.isEmpty { return .orderedSame }
            if a.isEmpty { return .orderedDescending }
            if b.isEmpty { return .orderedAscending }
            return a.localizedStandardCompare(b)
        }
    }

    private func filterStringValue(_ val: JSONValue?) -> String {
        guard let val else { return "" }
        switch val {
        case .string(let s): return s
        case .number(let n): return String(n)
        case .bool(let b): return b ? "true" : "false"
        default: return ""
        }
    }

    private static func localDayString(from date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    private static func relativeDateRange(operatorName: String, now: Date) -> (String, String)? {
        let cal = Calendar(identifier: .gregorian)
        func offset(_ days: Int) -> String {
            let target = cal.date(byAdding: .day, value: days, to: now) ?? now
            return localDayString(from: target)
        }
        switch operatorName {
        case "today":
            let d = localDayString(from: now); return (d, d)
        case "yesterday":
            let d = offset(-1); return (d, d)
        case "tomorrow":
            let d = offset(1); return (d, d)
        case "past7Days":
            return (offset(-6), localDayString(from: now))
        case "next7Days":
            return (localDayString(from: now), offset(6))
        case "thisWeek":
            let weekday = cal.component(.weekday, from: now)
            let deltaToMonday = -((weekday + 5) % 7)
            return (offset(deltaToMonday), offset(deltaToMonday + 6))
        case "thisMonth":
            let comps = cal.dateComponents([.year, .month], from: now)
            guard let start = cal.date(from: comps),
                  let range = cal.range(of: .day, in: .month, for: start),
                  let end = cal.date(byAdding: .day, value: range.count - 1, to: start)
            else { return nil }
            return (localDayString(from: start), localDayString(from: end))
        default:
            return nil
        }
    }

    private static func parseISO8601Date(_ raw: String) -> Date? {
        let withFrac = ISO8601DateFormatter()
        withFrac.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = withFrac.date(from: raw) { return d }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: raw)
    }
}
