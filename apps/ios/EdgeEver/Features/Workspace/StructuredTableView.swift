import SwiftUI

private func badgeColorPair(for name: String?) -> (bg: Color, fg: Color) {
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

private func resolveOptionColorName(field: StructuredTableField, option: String) -> String {
    if let explicit = field.optionColors[option] { return explicit }
    let palette = ["blue", "green", "amber", "purple", "teal", "orange", "rose", "pink", "gray"]
    if let idx = field.options.firstIndex(of: option) {
        return palette[idx % palette.count]
    }
    return "gray"
}

struct StructuredTableView: View {
    @Environment(AppEnvironment.self) private var env

    let document: StructuredTableDocument
    let readOnly: Bool
    let isSaving: Bool
    let onCommitLocal: (StructuredTableDocument) async -> Void
    let onCommitServerOps: ([StructuredTableOperationPayload]) async -> Void

    @State private var searchQuery = ""
    @State private var selectedViewId: String?
    @State private var editorRecordId: String?
    @State private var isCreatingNew = false
    @State private var showSheet = false

    private var visibleRecords: [StructuredTableRecord] {
        document.filteredRecords(searchQuery: searchQuery)
    }

    private var titleField: StructuredTableField? {
        document.titleField()
    }

    private var checkboxField: StructuredTableField? {
        document.checkboxField()
    }

    private var summaryFields: [StructuredTableField] {
        let excludeIds = Set([titleField?.id, checkboxField?.id].compactMap { $0 })
        return document.fields.filter { !excludeIds.contains($0.id) }
    }

    private var recordLimitReached: Bool {
        document.records.count >= StructuredTableDocument.recordLimit
    }

    var body: some View {
        VStack(spacing: 0) {
            if document.views.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(document.views) { view in
                            let active = (selectedViewId ?? document.views.first?.id) == view.id
                            Button {
                                selectedViewId = view.id
                            } label: {
                                Text(view.name.isEmpty
                                     ? env.preferences.t("默认视图", en: "Default", pl: "Domyślny")
                                     : view.name)
                                    .font(.system(size: 13, weight: active ? .semibold : .medium))
                                    .foregroundStyle(active ? Color.white : AppTheme.title)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(active ? Color.accentColor : AppTheme.card)
                                    .clipShape(Capsule())
                                    .overlay(
                                        Capsule().stroke(active ? Color.clear : AppTheme.border, lineWidth: 1)
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                }
            }

            HStack(spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.secondary)
                    TextField(
                        env.preferences.t("搜索记录…", en: "Search records…", pl: "Szukaj rekordów…"),
                        text: $searchQuery
                    )
                    .font(.system(size: 14))
                    .textFieldStyle(.plain)
                    if !searchQuery.isEmpty {
                        Button {
                            searchQuery = ""
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 14))
                                .foregroundStyle(AppTheme.secondary)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 10)
                .frame(height: 36)
                .background(AppTheme.searchFill)
                .clipShape(RoundedRectangle(cornerRadius: 10))

                Text(visibleRecords.count == document.records.count
                     ? "\(document.records.count)"
                     : "\(visibleRecords.count)/\(document.records.count)")
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(AppTheme.secondary)

                if !readOnly {
                    Button {
                        editorRecordId = nil
                        isCreatingNew = true
                        showSheet = true
                    } label: {
                        HStack(spacing: 4) {
                            if isSaving {
                                ProgressView().controlSize(.mini).tint(.white)
                            } else {
                                Image(systemName: "plus")
                                    .font(.system(size: 13, weight: .semibold))
                            }
                            Text(env.preferences.t("新增", en: "Add", pl: "Dodaj"))
                                .font(.system(size: 13, weight: .semibold))
                        }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 11)
                        .frame(height: 36)
                        .background(Color.accentColor)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                    .disabled(recordLimitReached || isSaving)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)

            if document.requiresServerExecution {
                HStack(spacing: 6) {
                    Image(systemName: "bolt.horizontal.circle")
                        .font(.system(size: 12))
                        .foregroundStyle(AppTheme.secondary)
                    Text(env.preferences.t(
                        "含公式、自动化或活动历史的表格将在联网时由服务端安全写入。",
                        en: "Tables with formulas, automations, or history save online via the server.",
                        pl: "Tabele z formułami lub historią zapisują zmiany online przez serwer."
                    ))
                    .font(.system(size: 11))
                    .foregroundStyle(AppTheme.secondary)
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 6)
            }

            if visibleRecords.isEmpty {
                VStack(spacing: 8) {
                    Spacer()
                    Text(searchQuery.isEmpty
                         ? env.preferences.t("暂无记录", en: "No records yet", pl: "Brak rekordów")
                         : env.preferences.t("没有匹配的记录", en: "No matching records", pl: "Brak pasujących rekordów"))
                        .font(.system(size: 14))
                        .foregroundStyle(AppTheme.secondary)
                    Spacer()
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVStack(spacing: 10) {
                        ForEach(visibleRecords) { record in
                            recordCard(record)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                }
            }
        }
        .background(AppTheme.background)
        .sheet(isPresented: $showSheet) {
            let record = isCreatingNew ? nil : document.records.first(where: { $0.id == editorRecordId })
            StructuredTableRecordEditorSheet(
                document: document,
                record: record,
                readOnly: readOnly,
                canDuplicate: !recordLimitReached,
                onSave: { cells, recordId in
                    await saveRecord(cells: cells, recordId: recordId)
                },
                onDuplicate: { recordId in
                    await duplicateRecord(recordId: recordId)
                },
                onDelete: { recordId in
                    await deleteRecord(recordId: recordId)
                }
            )
            .environment(env)
        }
    }

    @ViewBuilder
    private func recordCard(_ record: StructuredTableRecord) -> some View {
        let titleText: String = {
            guard let field = titleField else {
                return env.preferences.t("未命名记录", en: "Untitled", pl: "Bez tytułu")
            }
            let text = document.displayString(for: field, value: record.cells[field.id])
            return text.isEmpty ? env.preferences.t("未命名记录", en: "Untitled", pl: "Bez tytułu") : text
        }()

        Button {
            editorRecordId = record.id
            isCreatingNew = false
            showSheet = true
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .top, spacing: 8) {
                    if let cb = checkboxField {
                        let checked: Bool = {
                            if case .bool(let flag) = record.cells[cb.id] { return flag }
                            return false
                        }()
                        Button {
                            Task {
                                await saveRecord(cells: [cb.id: .bool(!checked)], recordId: record.id)
                            }
                        } label: {
                            Image(systemName: checked ? "checkmark.square.fill" : "square")
                                .font(.system(size: 18))
                                .foregroundStyle(checked ? Color.accentColor : AppTheme.secondary)
                        }
                        .buttonStyle(.plain)
                        .disabled(readOnly || isSaving)
                    }
                    Text(titleText)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(AppTheme.title)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(AppTheme.secondary.opacity(0.6))
                }

                let metaItems = summaryFields.prefix(6).compactMap { field -> (StructuredTableField, JSONValue)? in
                    guard let val = record.cells[field.id] else { return nil }
                    let rendered = document.displayString(for: field, value: val)
                    return rendered.isEmpty ? nil : (field, val)
                }
                if !metaItems.isEmpty {
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(metaItems, id: \.0.id) { field, val in
                            if field.type == .select, case .string(let option) = val, !option.isEmpty {
                                let pair = badgeColorPair(for: resolveOptionColorName(field: field, option: option))
                                HStack(spacing: 6) {
                                    Text(field.name)
                                        .font(.system(size: 11))
                                        .foregroundStyle(AppTheme.secondary)
                                    Text(option)
                                        .font(.system(size: 12, weight: .medium))
                                        .foregroundStyle(pair.fg)
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 2)
                                        .background(pair.bg)
                                        .clipShape(Capsule())
                                }
                            } else if field.type == .multiSelect {
                                let tags = document.multiSelectValues(for: field.id, in: record)
                                if !tags.isEmpty {
                                    ScrollView(.horizontal, showsIndicators: false) {
                                        HStack(spacing: 5) {
                                            Text(field.name)
                                                .font(.system(size: 11))
                                                .foregroundStyle(AppTheme.secondary)
                                            ForEach(tags, id: \.self) { tag in
                                                let pair = badgeColorPair(for: resolveOptionColorName(field: field, option: tag))
                                                Text(tag)
                                                    .font(.system(size: 12, weight: .medium))
                                                    .foregroundStyle(pair.fg)
                                                    .padding(.horizontal, 8)
                                                    .padding(.vertical, 2)
                                                    .background(pair.bg)
                                                    .clipShape(Capsule())
                                            }
                                        }
                                    }
                                }
                            } else {
                                HStack(spacing: 6) {
                                    Text(field.name)
                                        .font(.system(size: 11))
                                        .foregroundStyle(AppTheme.secondary)
                                    Text(document.displayString(for: field, value: val))
                                        .font(.system(size: 12))
                                        .foregroundStyle(AppTheme.body)
                                        .lineLimit(1)
                                }
                            }
                        }
                    }
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(
                RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func saveRecord(cells: [String: JSONValue], recordId: String?) async {
        if document.requiresServerExecution {
            let op: StructuredTableOperationPayload = if let recordId {
                .updateRecord(recordId: recordId, cells: cells)
            } else {
                .addRecord(recordId: StructuredTableDocument.newRecordId(), cells: cells)
            }
            await onCommitServerOps([op])
        } else {
            let next = if let recordId {
                document.updatingRecord(id: recordId, cells: cells)
            } else {
                document.addingRecord(cells: cells)
            }
            await onCommitLocal(next)
        }
    }

    private func duplicateRecord(recordId: String) async {
        guard let source = document.records.first(where: { $0.id == recordId }) else { return }
        if document.requiresServerExecution {
            var cells: [String: JSONValue] = [:]
            for field in document.fields where !field.isFormula && field.type != .attachment {
                if let val = source.cells[field.id] { cells[field.id] = val }
            }
            await onCommitServerOps([.addRecord(recordId: StructuredTableDocument.newRecordId(), cells: cells)])
        } else {
            await onCommitLocal(document.duplicatingRecord(id: recordId))
        }
    }

    private func deleteRecord(recordId: String) async {
        if document.requiresServerExecution {
            await onCommitServerOps([.removeRecord(recordId: recordId)])
        } else {
            await onCommitLocal(document.removingRecord(id: recordId))
        }
    }
}

struct StructuredTableRecordEditorSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss

    let document: StructuredTableDocument
    let record: StructuredTableRecord?
    let readOnly: Bool
    let canDuplicate: Bool
    let onSave: ([String: JSONValue], String?) async -> Void
    let onDuplicate: (String) async -> Void
    let onDelete: (String) async -> Void

    @State private var textDrafts: [String: String] = [:]
    @State private var boolDrafts: [String: Bool] = [:]
    @State private var multiDrafts: [String: [String]] = [:]
    @State private var confirmDelete = false
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Form {
                ForEach(document.fields) { field in
                    Section {
                        fieldEditor(field)
                    } header: {
                        Text(field.isFormula
                             ? "\(field.name) · \(env.preferences.t("公式", en: "Formula", pl: "Formuła"))"
                             : field.name)
                    }
                }

                if let record, !readOnly {
                    Section {
                        if canDuplicate {
                            Button {
                                Task {
                                    saving = true
                                    await onDuplicate(record.id)
                                    saving = false
                                    dismiss()
                                }
                            } label: {
                                Label(env.preferences.t("复制记录", en: "Duplicate record", pl: "Duplikuj rekord"), systemImage: "doc.on.doc")
                            }
                            .disabled(saving)
                        }
                        Button(role: .destructive) {
                            confirmDelete = true
                        } label: {
                            Label(env.preferences.t("删除记录", en: "Delete record", pl: "Usuń rekord"), systemImage: "trash")
                        }
                        .disabled(saving)
                    }
                }
            }
            .navigationTitle(record == nil
                             ? env.preferences.t("新增记录", en: "Add record", pl: "Dodaj rekord")
                             : env.preferences.t("记录详情", en: "Record details", pl: "Szczegóły rekordu"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj")) {
                        dismiss()
                    }
                }
                if !readOnly {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(env.preferences.t("保存", en: "Save", pl: "Zapisz")) {
                            Task {
                                saving = true
                                await onSave(buildCellsPayload(), record?.id)
                                saving = false
                                dismiss()
                            }
                        }
                        .disabled(saving)
                    }
                }
            }
            .alert(
                env.preferences.t("删除记录", en: "Delete record", pl: "Usuń rekord"),
                isPresented: $confirmDelete
            ) {
                Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj"), role: .cancel) {}
                Button(env.preferences.t("删除", en: "Delete", pl: "Usuń"), role: .destructive) {
                    guard let record else { return }
                    Task {
                        saving = true
                        await onDelete(record.id)
                        saving = false
                        dismiss()
                    }
                }
            } message: {
                Text(env.preferences.t("确定删除这条记录吗？", en: "Delete this record?", pl: "Usunąć ten rekord?"))
            }
            .onAppear {
                hydrateDrafts()
            }
        }
    }

    @ViewBuilder
    private func fieldEditor(_ field: StructuredTableField) -> some View {
        if field.isFormula {
            let value = record.map { document.displayString(for: field, value: $0.cells[field.id]) } ?? ""
            Text(value.isEmpty ? "—" : value)
                .foregroundStyle(AppTheme.secondary)
        } else {
            switch field.type {
            case .attachment:
                let names = record.map { document.displayString(for: field, value: $0.cells[field.id]) } ?? ""
                Text(names.isEmpty
                     ? env.preferences.t("请在 Web 或桌面端管理附件", en: "Manage attachments on Web or Desktop", pl: "Zarządzaj załącznikami w aplikacji Web lub Desktop")
                     : names)
                    .foregroundStyle(AppTheme.secondary)
            case .checkbox:
                Toggle(
                    field.name,
                    isOn: Binding(
                        get: { boolDrafts[field.id] ?? false },
                        set: { boolDrafts[field.id] = $0 }
                    )
                )
                .disabled(readOnly)
            case .select:
                Picker(
                    field.name,
                    selection: Binding(
                        get: { textDrafts[field.id] ?? "" },
                        set: { textDrafts[field.id] = $0 }
                    )
                ) {
                    Text("—").tag("")
                    ForEach(field.options, id: \.self) { option in
                        Text(option).tag(option)
                    }
                }
                .disabled(readOnly)
            case .multiSelect:
                let selected = Set(multiDrafts[field.id] ?? [])
                let options = Array(Set(field.options + (multiDrafts[field.id] ?? []))).sorted { a, b in
                    let ia = field.options.firstIndex(of: a) ?? Int.max
                    let ib = field.options.firstIndex(of: b) ?? Int.max
                    return ia != ib ? ia < ib : a < b
                }
                if options.isEmpty {
                    Text("—").foregroundStyle(AppTheme.secondary)
                } else {
                    ForEach(options, id: \.self) { option in
                        let isOn = selected.contains(option)
                        Button {
                            guard !readOnly else { return }
                            var current = multiDrafts[field.id] ?? []
                            if isOn {
                                current.removeAll(where: { $0 == option })
                            } else {
                                current.append(option)
                            }
                            multiDrafts[field.id] = current
                        } label: {
                            HStack {
                                let pair = badgeColorPair(for: resolveOptionColorName(field: field, option: option))
                                Text(option)
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(pair.fg)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(pair.bg)
                                    .clipShape(Capsule())
                                Spacer()
                                if isOn {
                                    Image(systemName: "checkmark")
                                        .foregroundStyle(Color.accentColor)
                                }
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            case .number:
                TextField(
                    "0",
                    text: Binding(
                        get: { textDrafts[field.id] ?? "" },
                        set: { textDrafts[field.id] = $0 }
                    )
                )
                .keyboardType(.decimalPad)
                .disabled(readOnly)
            case .date, .datetime:
                HStack {
                    TextField(
                        field.type == .date ? "YYYY-MM-DD" : "YYYY-MM-DDTHH:mm:ssZ",
                        text: Binding(
                            get: { textDrafts[field.id] ?? "" },
                            set: { textDrafts[field.id] = $0 }
                        )
                    )
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .disabled(readOnly)
                    if !readOnly {
                        Button(field.type == .date
                               ? env.preferences.t("今天", en: "Today", pl: "Dziś")
                               : env.preferences.t("此刻", en: "Now", pl: "Teraz")) {
                            textDrafts[field.id] = field.type == .date ? todayDateString() : ISO8601DateFormatter().string(from: Date())
                        }
                        .font(.system(size: 13, weight: .medium))
                    }
                }
            case .url:
                let current = textDrafts[field.id] ?? ""
                HStack {
                    TextField(
                        "https://",
                        text: Binding(
                            get: { textDrafts[field.id] ?? "" },
                            set: { textDrafts[field.id] = $0 }
                        )
                    )
                    .keyboardType(.URL)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .disabled(readOnly)
                    if let url = URL(string: current.trimmingCharacters(in: .whitespacesAndNewlines)),
                       let scheme = url.scheme?.lowercased(),
                       scheme == "http" || scheme == "https" {
                        Link(destination: url) {
                            Image(systemName: "arrow.up.right.square")
                        }
                    }
                }
            case .text:
                TextField(
                    field.name,
                    text: Binding(
                        get: { textDrafts[field.id] ?? "" },
                        set: { textDrafts[field.id] = $0 }
                    ),
                    axis: .vertical
                )
                .lineLimit(1...6)
                .disabled(readOnly)
            }
        }
    }

    private func hydrateDrafts() {
        for field in document.fields where !field.isFormula {
            let val = record?.cells[field.id]
            switch field.type {
            case .checkbox:
                if case .bool(let flag) = val { boolDrafts[field.id] = flag }
                else { boolDrafts[field.id] = false }
            case .multiSelect:
                multiDrafts[field.id] = record.map { document.multiSelectValues(for: field.id, in: $0) } ?? []
            default:
                textDrafts[field.id] = document.displayString(for: field, value: val)
            }
        }
    }

    private func buildCellsPayload() -> [String: JSONValue] {
        var cells: [String: JSONValue] = [:]
        for field in document.fields where !field.isFormula && field.type != .attachment {
            switch field.type {
            case .checkbox:
                cells[field.id] = .bool(boolDrafts[field.id] ?? false)
            case .multiSelect:
                cells[field.id] = .array((multiDrafts[field.id] ?? []).map { .string($0) })
            case .number:
                let raw = (textDrafts[field.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if raw.isEmpty {
                    cells[field.id] = .null
                } else if let num = Double(raw), num.isFinite {
                    cells[field.id] = .number(num)
                } else {
                    cells[field.id] = .null
                }
            default:
                let raw = textDrafts[field.id] ?? ""
                cells[field.id] = .string(String(raw.prefix(2000)))
            }
        }
        return cells
    }

    private func todayDateString() -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: Date())
    }
}

@MainActor
enum StructuredTablePersistence {
    static func saveLocally(
        env: AppEnvironment,
        memo: MemoDetail,
        document: StructuredTableDocument
    ) async throws -> MemoDetail {
        guard !memo.isDeleted, let scope = env.session.dataScope else { return memo }
        let markdown = try document.serializeToMarkdown()
        var updated = memo
        updated.contentMarkdown = markdown
        updated.contentText = document.fallbackMarkdown()
        updated.updatedAt = EdgeEverDate.nowString()
        try env.mirror.upsertMemo(scope: scope, memo: updated)
        try env.outbox.enqueueUpdate(
            scope: scope,
            payload: MemoUpdatePayload(
                memoId: updated.id,
                expectedRevision: memo.revision,
                expectedContentHash: memo.contentHash,
                title: updated.title ?? "",
                contentMarkdown: markdown,
                contentJson: nil,
                notebookId: updated.notebookId,
                tags: updated.tags
            )
        )
        await env.runSyncCycle()
        return (try? env.mirror.resolveMemo(scope: scope, id: memo.id)) ?? updated
    }

    static func saveViaServer(
        env: AppEnvironment,
        memo: MemoDetail,
        operations: [StructuredTableOperationPayload]
    ) async throws -> MemoDetail {
        guard !memo.isDeleted, let scope = env.session.dataScope else { return memo }
        let updated = try await env.session.client.applyTableOperations(
            memoId: memo.id,
            expectedRevision: memo.revision,
            operations: operations.map { $0.toJSON() }
        )
        try env.mirror.upsertMemo(scope: scope, memo: updated)
        return updated
    }
}
