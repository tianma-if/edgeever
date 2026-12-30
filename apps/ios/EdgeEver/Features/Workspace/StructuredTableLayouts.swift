import SwiftUI

enum StructuredTableBadgePalette {
    static func colorPair(for name: String?) -> (bg: Color, fg: Color) {
        switch name {
        case "blue": return (Color.blue.opacity(0.14), Color.blue)
        case "rose": return (Color.red.opacity(0.14), Color.red)
        case "purple": return (Color.purple.opacity(0.14), Color.purple)
        case "amber": return (Color.yellow.opacity(0.20), Color.orange)
        case "orange": return (Color.orange.opacity(0.16), Color.orange)
        case "green": return (Color.green.opacity(0.15), Color.green)
        case "teal": return (Color.teal.opacity(0.15), Color.teal)
        case "pink": return (Color.pink.opacity(0.14), Color.pink)
        default: return (Color.secondary.opacity(0.14), Color.secondary)
        }
    }

    static func resolveColorName(field: StructuredTableField, option: String) -> String {
        if let explicit = field.optionColors[option] { return explicit }
        let palette = ["blue", "green", "amber", "purple", "teal", "orange", "rose", "pink", "gray"]
        if let idx = field.options.firstIndex(of: option) {
            return palette[idx % palette.count]
        }
        return "gray"
    }
}

struct StructuredTableOptionPill: View {
    let field: StructuredTableField
    let option: String
    var compact: Bool = false

    var body: some View {
        let pair = StructuredTableBadgePalette.colorPair(
            for: StructuredTableBadgePalette.resolveColorName(field: field, option: option)
        )
        Text(option)
            .font(.system(size: compact ? 11 : 12, weight: .medium))
            .foregroundStyle(pair.fg)
            .lineLimit(1)
            .padding(.horizontal, compact ? 7 : 8)
            .padding(.vertical, compact ? 2 : 3)
            .background(pair.bg)
            .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
    }
}

private struct StructuredTableHScrollOffsetKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}

private enum StructuredTableGridRowEntry: Identifiable {
    case group(StructuredTableRecordSection, collapsed: Bool)
    case record(StructuredTableRecord, rowIndex: Int)

    var id: String {
        switch self {
        case .group(let section, _): return "g:\(section.id)"
        case .record(let record, _): return "r:\(record.id)"
        }
    }
}

struct StructuredTableGridView: View {
    @Environment(AppEnvironment.self) private var env

    let document: StructuredTableDocument
    let view: StructuredTableViewInfo
    let records: [StructuredTableRecord]
    let sections: [StructuredTableRecordSection]?
    let readOnly: Bool
    let isSaving: Bool
    let onSelectRecord: (String) -> Void
    let onToggleCheckbox: (StructuredTableRecord, StructuredTableField) -> Void

    @State private var hOffset: CGFloat = 0
    @State private var collapsedGroups: Set<String> = []
    @State private var rowLimit: Int = 100

    private let headerHeight: CGFloat = 34
    private let rowHeight: CGFloat = 42
    private let groupHeight: CGFloat = 32

    private var headerBg: Color { Color(light: 0xF4F6F8, dark: 0x18202C) }
    private var groupBg: Color { Color(light: 0xF1F5F9, dark: 0x1A2230) }
    private var rowAltBg: Color { Color(light: 0xFAFBFC, dark: 0x16181C) }

    private var rowEntries: (entries: [StructuredTableGridRowEntry], remaining: Int) {
        var entries: [StructuredTableGridRowEntry] = []
        var rendered = 0
        var total = 0

        if let sections, !sections.isEmpty {
            for section in sections {
                let isCollapsed = collapsedGroups.contains(section.id)
                entries.append(.group(section, collapsed: isCollapsed))
                if isCollapsed { continue }
                total += section.records.count
                for record in section.records {
                    if rendered >= rowLimit { break }
                    entries.append(.record(record, rowIndex: rendered))
                    rendered += 1
                }
            }
        } else {
            total = records.count
            let count = min(records.count, rowLimit)
            for idx in 0..<count {
                entries.append(.record(records[idx], rowIndex: idx))
            }
            rendered = count
        }

        return (entries, max(0, total - rendered))
    }

    var body: some View {
        if let spec = document.gridColumnSpec(for: view) {
            let hasScrollCols = !spec.scrollFields.isEmpty
            let built = rowEntries

            VStack(spacing: 0) {
                // Sticky column header synced with horizontal scroll offset
                HStack(spacing: 0) {
                    headerCell(
                        title: spec.frozenField.name,
                        field: spec.frozenField,
                        width: hasScrollCols ? spec.frozenWidth : nil,
                        isFrozen: true,
                        hasRightDivider: hasScrollCols
                    )

                    if hasScrollCols {
                        // Overlay on a flexible clear spacer so wide scroll columns never expand the parent width.
                        Color.clear
                            .frame(minWidth: 0, maxWidth: .infinity, minHeight: headerHeight, maxHeight: headerHeight)
                            .overlay(alignment: .leading) {
                                HStack(spacing: 0) {
                                    ForEach(spec.scrollFields) { field in
                                        headerCell(
                                            title: field.name,
                                            field: field,
                                            width: spec.widths[field.id] ?? 120,
                                            isFrozen: false,
                                            hasRightDivider: true
                                        )
                                    }
                                }
                                .frame(width: spec.totalScrollWidth, height: headerHeight, alignment: .leading)
                                .offset(x: -hOffset)
                                .allowsHitTesting(false)
                            }
                            .clipped()
                    }
                }
                .frame(height: headerHeight)
                .background(headerBg)
                .overlay(alignment: .bottom) {
                    Rectangle().fill(AppTheme.border).frame(height: 0.5)
                }

                // Single vertical ScrollView locks frozen column & horizontal scroll pane vertically
                ScrollView(.vertical) {
                    VStack(spacing: 0) {
                        HStack(alignment: .top, spacing: 0) {
                            // Frozen primary column
                            LazyVStack(spacing: 0) {
                                ForEach(built.entries) { entry in
                                    switch entry {
                                    case .group(let section, let isCollapsed):
                                        groupHeaderLeft(section: section, collapsed: isCollapsed)
                                    case .record(let record, let rowIndex):
                                        frozenRecordCell(record: record, field: spec.frozenField, rowIndex: rowIndex)
                                    }
                                }
                            }
                            .frame(width: hasScrollCols ? spec.frozenWidth : nil)
                            .frame(maxWidth: hasScrollCols ? spec.frozenWidth : .infinity, alignment: .leading)
                            .background(AppTheme.card)
                            .overlay(alignment: .trailing) {
                                if hasScrollCols {
                                    Rectangle()
                                        .fill(AppTheme.border)
                                        .frame(width: hOffset > 1 ? 1 : 0.5)
                                        .shadow(
                                            color: Color.black.opacity(hOffset > 1 ? 0.14 : 0),
                                            radius: 3,
                                            x: 2,
                                            y: 0
                                        )
                                }
                            }
                            .zIndex(2)

                            // Horizontally scrollable data columns
                            if hasScrollCols {
                                ScrollView(.horizontal, showsIndicators: true) {
                                    LazyVStack(spacing: 0) {
                                        ForEach(built.entries) { entry in
                                            switch entry {
                                            case .group(let section, _):
                                                Button {
                                                    toggleGroup(section.id)
                                                } label: {
                                                    Rectangle()
                                                        .fill(groupBg)
                                                        .frame(width: spec.totalScrollWidth, height: groupHeight)
                                                        .overlay(alignment: .bottom) {
                                                            Rectangle().fill(AppTheme.border).frame(height: 0.5)
                                                        }
                                                }
                                                .buttonStyle(.plain)
                                            case .record(let record, let rowIndex):
                                                scrollableRecordRow(
                                                    record: record,
                                                    fields: spec.scrollFields,
                                                    widths: spec.widths,
                                                    rowIndex: rowIndex
                                                )
                                            }
                                        }
                                    }
                                    .frame(width: spec.totalScrollWidth, alignment: .leading)
                                    .background(
                                        GeometryReader { proxy in
                                            Color.clear.preference(
                                                key: StructuredTableHScrollOffsetKey.self,
                                                value: max(0, -proxy.frame(in: .named("structuredTableHScroll")).minX)
                                            )
                                        }
                                    )
                                }
                                .coordinateSpace(name: "structuredTableHScroll")
                                .frame(minWidth: 0, maxWidth: .infinity)
                                .onPreferenceChange(StructuredTableHScrollOffsetKey.self) { next in
                                    if abs(next - hOffset) > 0.25 {
                                        hOffset = next
                                    }
                                }
                            }
                        }

                        if built.remaining > 0 {
                            Button {
                                rowLimit += 100
                            } label: {
                                Text(env.preferences.t(
                                    "显示更多（剩余 \(built.remaining) 条）",
                                    en: "Show more (\(built.remaining) left)",
                                    pl: "Pokaż więcej (pozostało \(built.remaining))"
                                ))
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(AppTheme.title)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 10)
                                .background(AppTheme.searchFill)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                            .buttonStyle(.plain)
                            .padding(.horizontal, 14)
                            .padding(.top, 12)
                        }
                    }
                    .padding(.bottom, 86)
                }
            }
            .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
            .background(AppTheme.card)
        }
    }

    private func toggleGroup(_ id: String) {
        if collapsedGroups.contains(id) {
            collapsedGroups.remove(id)
        } else {
            collapsedGroups.insert(id)
        }
    }

    @ViewBuilder
    private func headerCell(
        title: String,
        field: StructuredTableField,
        width: CGFloat?,
        isFrozen: Bool,
        hasRightDivider: Bool
    ) -> some View {
        let alignment: Alignment = field.type == .number ? .trailing : (field.type == .checkbox ? .center : .leading)
        Text(title)
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(AppTheme.secondary)
            .lineLimit(1)
            .padding(.horizontal, 10)
            .frame(width: width, height: headerHeight, alignment: alignment)
            .frame(maxWidth: width == nil ? .infinity : width, alignment: alignment)
            .overlay(alignment: .trailing) {
                if hasRightDivider {
                    Rectangle()
                        .fill(isFrozen ? AppTheme.border : AppTheme.border.opacity(0.6))
                        .frame(width: isFrozen && hOffset > 1 ? 1 : 0.5)
                }
            }
    }

    @ViewBuilder
    private func groupHeaderLeft(section: StructuredTableRecordSection, collapsed: Bool) -> some View {
        Button {
            toggleGroup(section.id)
        } label: {
            HStack(spacing: 5) {
                Image(systemName: collapsed ? "chevron.right" : "chevron.down")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(AppTheme.secondary)
                if let field = section.field, field.type == .select, !section.isEmpty {
                    StructuredTableOptionPill(field: field, option: section.label, compact: true)
                } else {
                    Text(section.isEmpty
                         ? env.preferences.t("未分组", en: "Uncategorized", pl: "Bez grupy")
                         : section.label)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(section.isEmpty ? AppTheme.secondary : AppTheme.title)
                        .lineLimit(1)
                }
                Spacer(minLength: 2)
                Text("\(section.records.count)")
                    .font(.system(size: 11).monospacedDigit())
                    .foregroundStyle(AppTheme.secondary)
            }
            .padding(.horizontal, 8)
            .frame(maxWidth: .infinity, minHeight: groupHeight, maxHeight: groupHeight, alignment: .leading)
            .background(groupBg)
            .overlay(alignment: .bottom) {
                Rectangle().fill(AppTheme.border).frame(height: 0.5)
            }
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func frozenRecordCell(
        record: StructuredTableRecord,
        field: StructuredTableField,
        rowIndex: Int
    ) -> some View {
        Button {
            onSelectRecord(record.id)
        } label: {
            cellContent(record: record, field: field, isFrozen: true)
                .padding(.horizontal, 10)
                .frame(maxWidth: .infinity, minHeight: rowHeight, maxHeight: rowHeight, alignment: .leading)
                .background(rowIndex % 2 == 1 ? rowAltBg : AppTheme.card)
                .overlay(alignment: .bottom) {
                    Rectangle().fill(AppTheme.border.opacity(0.65)).frame(height: 0.5)
                }
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func scrollableRecordRow(
        record: StructuredTableRecord,
        fields: [StructuredTableField],
        widths: [String: CGFloat],
        rowIndex: Int
    ) -> some View {
        Button {
            onSelectRecord(record.id)
        } label: {
            HStack(spacing: 0) {
                ForEach(fields) { field in
                    let alignment: Alignment = field.type == .number ? .trailing : (field.type == .checkbox ? .center : .leading)
                    cellContent(record: record, field: field, isFrozen: false)
                        .padding(.horizontal, 10)
                        .frame(width: widths[field.id] ?? 120, height: rowHeight, alignment: alignment)
                        .overlay(alignment: .trailing) {
                            Rectangle().fill(AppTheme.border.opacity(0.5)).frame(width: 0.5)
                        }
                }
            }
            .background(rowIndex % 2 == 1 ? rowAltBg : AppTheme.card)
            .overlay(alignment: .bottom) {
                Rectangle().fill(AppTheme.border.opacity(0.65)).frame(height: 0.5)
            }
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func cellContent(
        record: StructuredTableRecord,
        field: StructuredTableField,
        isFrozen: Bool
    ) -> some View {
        let value = record.cells[field.id]
        if field.type == .checkbox {
            let checked: Bool = {
                if case .bool(let flag) = value { return flag }
                return false
            }()
            Button {
                onToggleCheckbox(record, field)
            } label: {
                Image(systemName: checked ? "checkmark.square.fill" : "square")
                    .font(.system(size: 16))
                    .foregroundStyle(checked ? AppTheme.title : AppTheme.muted)
                    .frame(width: 30, height: 30)
            }
            .buttonStyle(.plain)
            .disabled(readOnly || isSaving || field.isFormula)
        } else if field.type == .select, case .string(let option) = value, !option.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            StructuredTableOptionPill(field: field, option: option, compact: true)
        } else if field.type == .multiSelect {
            let tags = document.multiSelectValues(for: field.id, in: record)
            if tags.isEmpty {
                Text("—").font(.system(size: 12)).foregroundStyle(AppTheme.muted)
            } else {
                HStack(spacing: 4) {
                    ForEach(Array(tags.prefix(2)), id: \.self) { tag in
                        StructuredTableOptionPill(field: field, option: tag, compact: true)
                    }
                    if tags.count > 2 {
                        Text("+\(tags.count - 2)")
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(AppTheme.secondary)
                    }
                }
            }
        } else {
            let formatted = document.compactDisplayString(for: field, value: value)
            if formatted.isEmpty {
                if isFrozen {
                    Text(env.preferences.t("未命名记录", en: "Untitled", pl: "Bez tytułu"))
                        .font(.system(size: 13))
                        .italic()
                        .foregroundStyle(AppTheme.muted)
                        .lineLimit(1)
                } else {
                    Text("—").font(.system(size: 12)).foregroundStyle(AppTheme.muted)
                }
            } else {
                Text(formatted)
                    .font(field.type == .number || field.type == .date || field.type == .datetime
                          ? .system(size: 13, weight: isFrozen ? .medium : .regular).monospacedDigit()
                          : .system(size: 13, weight: isFrozen ? .medium : .regular))
                    .foregroundStyle(field.type == .url ? AppTheme.infoAction : (isFrozen ? AppTheme.title : AppTheme.body))
                    .lineLimit(1)
            }
        }
    }
}

struct StructuredTableCompactListView: View {
    @Environment(AppEnvironment.self) private var env

    let document: StructuredTableDocument
    let view: StructuredTableViewInfo
    let records: [StructuredTableRecord]
    let sections: [StructuredTableRecordSection]?
    let readOnly: Bool
    let isSaving: Bool
    let onSelectRecord: (String) -> Void
    let onToggleCheckbox: (StructuredTableRecord, StructuredTableField) -> Void

    @State private var collapsedGroups: Set<String> = []
    @State private var rowLimit = 100

    private var groupBg: Color { Color(light: 0xF1F5F9, dark: 0x1A2230) }

    private var slicedSections: [(section: StructuredTableRecordSection, visibleRecords: [StructuredTableRecord])] {
        guard let sections, !sections.isEmpty else { return [] }
        var remaining = rowLimit
        var out: [(section: StructuredTableRecordSection, visibleRecords: [StructuredTableRecord])] = []
        for section in sections {
            guard remaining > 0 else { break }
            let slice = Array(section.records.prefix(remaining))
            remaining -= slice.count
            out.append((section: section, visibleRecords: slice))
        }
        return out
    }

    var body: some View {
        if let layout = document.compactListFields(for: view) {
            ScrollView {
                LazyVStack(spacing: 0) {
                    if !slicedSections.isEmpty {
                        ForEach(slicedSections, id: \.section.id) { entry in
                            let section = entry.section
                            let isCollapsed = collapsedGroups.contains(section.id)
                            Button {
                                if isCollapsed { collapsedGroups.remove(section.id) }
                                else { collapsedGroups.insert(section.id) }
                            } label: {
                                HStack(spacing: 6) {
                                    Image(systemName: isCollapsed ? "chevron.right" : "chevron.down")
                                        .font(.system(size: 11, weight: .semibold))
                                        .foregroundStyle(AppTheme.secondary)
                                    if let field = section.field, field.type == .select, !section.isEmpty {
                                        StructuredTableOptionPill(field: field, option: section.label, compact: true)
                                    } else {
                                        Text(section.isEmpty
                                             ? env.preferences.t("未分组", en: "Uncategorized", pl: "Bez grupy")
                                             : section.label)
                                            .font(.system(size: 12, weight: .semibold))
                                            .foregroundStyle(AppTheme.title)
                                    }
                                    Text("\(section.records.count)")
                                        .font(.system(size: 12).monospacedDigit())
                                        .foregroundStyle(AppTheme.secondary)
                                    Spacer()
                                }
                                .padding(.horizontal, 14)
                                .frame(height: 34)
                                .background(groupBg)
                                .overlay(alignment: .bottom) {
                                    Rectangle().fill(AppTheme.border).frame(height: 0.5)
                                }
                            }
                            .buttonStyle(.plain)

                            if !isCollapsed {
                                ForEach(entry.visibleRecords) { record in
                                    compactRow(record: record, layout: layout)
                                }
                            }
                        }
                    } else {
                        ForEach(Array(records.prefix(rowLimit))) { record in
                            compactRow(record: record, layout: layout)
                        }
                    }
                    if records.count > rowLimit {
                        let remaining = records.count - rowLimit
                        Button {
                            rowLimit += 100
                        } label: {
                            Text(env.preferences.t(
                                "显示更多（剩余 \(remaining) 条）",
                                en: "Show more (\(remaining) remaining)",
                                pl: "Pokaż więcej (pozostało \(remaining))"
                            ))
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(AppTheme.title)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(AppTheme.searchFill)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.bottom, 88)
            }
            .background(AppTheme.card)
        }
    }

    @ViewBuilder
    private func compactRow(record: StructuredTableRecord, layout: StructuredTableCompactListLayout) -> some View {
        let titleRaw = document.compactDisplayString(for: layout.titleField, value: record.cells[layout.titleField.id])
        let titleText = titleRaw.isEmpty ? env.preferences.t("未命名记录", en: "Untitled", pl: "Bez tytułu") : titleRaw
        let isChecked: Bool = {
            guard let cb = layout.checkboxField, case .bool(let flag) = record.cells[cb.id] else { return false }
            return flag
        }()
        let badgeValue: String? = {
            guard let badgeField = layout.primaryBadgeField,
                  case .string(let s) = record.cells[badgeField.id]
            else { return nil }
            let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }()
        let metaParts: [String] = layout.secondaryFields.compactMap { field in
            let text = document.compactDisplayString(for: field, value: record.cells[field.id])
            guard !text.isEmpty else { return nil }
            if field.type == .number || field.type == .checkbox {
                return "\(field.name) \(text)"
            }
            return text
        }

        Button {
            onSelectRecord(record.id)
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    if let cb = layout.checkboxField {
                        Button {
                            onToggleCheckbox(record, cb)
                        } label: {
                            Image(systemName: isChecked ? "checkmark.square.fill" : "square")
                                .font(.system(size: 17))
                                .foregroundStyle(isChecked ? AppTheme.title : AppTheme.muted)
                        }
                        .buttonStyle(.plain)
                        .disabled(readOnly || isSaving)
                    }

                    Text(titleText)
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(AppTheme.title)
                        .strikethrough(isChecked)
                        .opacity(isChecked ? 0.55 : 1)
                        .lineLimit(1)

                    Spacer(minLength: 6)

                    if let badgeField = layout.primaryBadgeField, let badgeValue {
                        StructuredTableOptionPill(field: badgeField, option: badgeValue, compact: true)
                    }

                    Image(systemName: "chevron.right")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(AppTheme.muted)
                }

                if !metaParts.isEmpty {
                    Text(metaParts.joined(separator: "  ·  "))
                        .font(.system(size: 12))
                        .foregroundStyle(AppTheme.secondary)
                        .lineLimit(1)
                        .padding(.leading, layout.checkboxField == nil ? 0 : 25)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(AppTheme.card)
            .overlay(alignment: .bottom) {
                Rectangle().fill(AppTheme.border.opacity(0.65)).frame(height: 0.5)
            }
        }
        .buttonStyle(.plain)
    }
}

struct StructuredTableBoardView: View {
    @Environment(AppEnvironment.self) private var env

    let document: StructuredTableDocument
    let view: StructuredTableViewInfo
    let records: [StructuredTableRecord]
    let readOnly: Bool
    let recordLimitReached: Bool
    let onSelectRecord: (String) -> Void
    let onAddInLane: ([String: JSONValue]) -> Void

    private var laneBg: Color { Color(light: 0xF1F5F9, dark: 0x1A2230) }

    var body: some View {
        if let board = document.boardLanes(for: view, records: records) {
            let visible = document.visibleFields(for: view)
            let titleField = visible.first(where: { $0.isPage }) ?? visible.first(where: { $0.type == .text }) ?? visible[0]
            let cardFields = Array(visible.filter { $0.id != titleField.id && $0.id != board.field.id }.prefix(3))

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 10) {
                    ForEach(board.lanes) { lane in
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(spacing: 6) {
                                if lane.isEmpty {
                                    Text(env.preferences.t("未分组", en: "Uncategorized", pl: "Bez grupy"))
                                        .font(.system(size: 13, weight: .semibold))
                                        .foregroundStyle(AppTheme.secondary)
                                } else {
                                    StructuredTableOptionPill(field: board.field, option: lane.label)
                                }
                                Text("\(lane.records.count)")
                                    .font(.system(size: 12).monospacedDigit())
                                    .foregroundStyle(AppTheme.secondary)
                                Spacer()
                                if !readOnly && !recordLimitReached {
                                    Button {
                                        onAddInLane([board.field.id: .string(lane.optionValue)])
                                    } label: {
                                        Image(systemName: "plus")
                                            .font(.system(size: 12, weight: .semibold))
                                            .foregroundStyle(AppTheme.title)
                                            .frame(width: 26, height: 26)
                                            .background(AppTheme.card)
                                            .clipShape(RoundedRectangle(cornerRadius: 7))
                                            .overlay(
                                                RoundedRectangle(cornerRadius: 7).stroke(AppTheme.border, lineWidth: 0.5)
                                            )
                                    }
                                    .buttonStyle(.plain)
                                }
                            }

                            ScrollView(.vertical, showsIndicators: false) {
                                LazyVStack(spacing: 8) {
                                    if lane.records.isEmpty {
                                        Text(env.preferences.t("暂无记录", en: "No records", pl: "Brak rekordów"))
                                            .font(.system(size: 12))
                                            .foregroundStyle(AppTheme.muted)
                                            .frame(maxWidth: .infinity)
                                            .padding(.vertical, 20)
                                    } else {
                                        ForEach(lane.records) { record in
                                            let rawTitle = document.compactDisplayString(for: titleField, value: record.cells[titleField.id])
                                            let title = rawTitle.isEmpty ? env.preferences.t("未命名记录", en: "Untitled", pl: "Bez tytułu") : rawTitle
                                            Button {
                                                onSelectRecord(record.id)
                                            } label: {
                                                VStack(alignment: .leading, spacing: 6) {
                                                    Text(title)
                                                        .font(.system(size: 14, weight: .medium))
                                                        .foregroundStyle(AppTheme.title)
                                                        .multilineTextAlignment(.leading)
                                                        .lineLimit(2)

                                                    if !cardFields.isEmpty {
                                                        VStack(alignment: .leading, spacing: 4) {
                                                            ForEach(cardFields) { field in
                                                                let val = record.cells[field.id]
                                                                if field.type == .select, case .string(let opt) = val, !opt.isEmpty {
                                                                    StructuredTableOptionPill(field: field, option: opt, compact: true)
                                                                } else {
                                                                    let txt = document.compactDisplayString(for: field, value: val)
                                                                    if !txt.isEmpty {
                                                                        Text(field.type == .number ? "\(field.name): \(txt)" : txt)
                                                                            .font(.system(size: 12))
                                                                            .foregroundStyle(AppTheme.secondary)
                                                                            .lineLimit(1)
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                                .padding(10)
                                                .frame(maxWidth: .infinity, alignment: .leading)
                                                .background(AppTheme.card)
                                                .clipShape(RoundedRectangle(cornerRadius: 9))
                                                .overlay(
                                                    RoundedRectangle(cornerRadius: 9).stroke(AppTheme.border, lineWidth: 0.5)
                                                )
                                            }
                                            .buttonStyle(.plain)
                                        }
                                    }
                                }
                                .padding(.bottom, 12)
                            }
                        }
                        .padding(10)
                        .frame(width: 274)
                        .background(laneBg)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 0.5)
                        )
                    }
                }
                .padding(.horizontal, 12)
                .padding(.top, 10)
                .padding(.bottom, 86)
            }
            .background(AppTheme.background)
        }
    }
}

struct StructuredTableGalleryView: View {
    @Environment(AppEnvironment.self) private var env

    let document: StructuredTableDocument
    let view: StructuredTableViewInfo
    let records: [StructuredTableRecord]
    let onSelectRecord: (String) -> Void

    private let columns = [
        GridItem(.flexible(), spacing: 10),
        GridItem(.flexible(), spacing: 10),
    ]

    var body: some View {
        if let layout = document.compactListFields(for: view) {
            ScrollView {
                LazyVGrid(columns: columns, spacing: 10) {
                    ForEach(records) { record in
                        let rawTitle = document.compactDisplayString(for: layout.titleField, value: record.cells[layout.titleField.id])
                        let title = rawTitle.isEmpty ? env.preferences.t("未命名记录", en: "Untitled", pl: "Bez tytułu") : rawTitle
                        let badge: String? = {
                            guard let bf = layout.primaryBadgeField, case .string(let s) = record.cells[bf.id] else { return nil }
                            let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
                            return trimmed.isEmpty ? nil : trimmed
                        }()

                        Button {
                            onSelectRecord(record.id)
                        } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                Text(title)
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(AppTheme.title)
                                    .multilineTextAlignment(.leading)
                                    .lineLimit(2)
                                if let bf = layout.primaryBadgeField, let badge {
                                    StructuredTableOptionPill(field: bf, option: badge, compact: true)
                                }
                                ForEach(Array(layout.secondaryFields.prefix(2))) { field in
                                    let txt = document.compactDisplayString(for: field, value: record.cells[field.id])
                                    if !txt.isEmpty {
                                        Text(txt)
                                            .font(.system(size: 12))
                                            .foregroundStyle(AppTheme.secondary)
                                            .lineLimit(1)
                                    }
                                }
                                Spacer(minLength: 0)
                            }
                            .padding(11)
                            .frame(maxWidth: .infinity, minHeight: 96, alignment: .topLeading)
                            .background(AppTheme.card)
                            .clipShape(RoundedRectangle(cornerRadius: 11))
                            .overlay(
                                RoundedRectangle(cornerRadius: 11).stroke(AppTheme.border, lineWidth: 0.5)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(12)
                .padding(.bottom, 84)
            }
            .background(AppTheme.background)
        }
    }
}
