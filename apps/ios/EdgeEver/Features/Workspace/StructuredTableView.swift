import SwiftUI

struct StructuredTableView: View {
    @Environment(AppEnvironment.self) private var env

    let document: StructuredTableDocument
    let readOnly: Bool
    let isSaving: Bool
    var totalServerRecordCount: Int? = nil
    var hasMoreRemoteRecords: Bool = false
    var isLoadingMoreRemote: Bool = false
    var onLoadMoreRemote: (() async -> Void)? = nil
    let onCommitLocal: (StructuredTableDocument) async -> Void
    let onCommitServerOps: ([StructuredTableOperationPayload]) async -> Void

    @State private var searchQuery = ""
    @State private var searchOpen = false
    @State private var selectedViewId: String?
    @State private var displayModeOverrides: [String: StructuredTableDisplayMode] = [:]
    @State private var editorRecordId: String?
    @State private var editorPrefill: [String: JSONValue] = [:]
    @State private var isCreatingNew = false
    @State private var showSheet = false

    private var activeView: StructuredTableViewInfo {
        document.views.first(where: { $0.id == selectedViewId }) ?? document.views[0]
    }

    private var activeDisplayMode: StructuredTableDisplayMode {
        displayModeOverrides[activeView.id] ?? activeView.defaultDisplayMode
    }

    private var visibleRecords: [StructuredTableRecord] {
        document.records(for: activeView, searchQuery: searchQuery)
    }

    private var groupedSections: [StructuredTableRecordSection]? {
        document.groupedSections(for: activeView, records: visibleRecords)
    }

    private var effectiveRecordCount: Int {
        max(document.records.count, totalServerRecordCount ?? 0)
    }

    private var recordLimitReached: Bool {
        effectiveRecordCount >= StructuredTableDocument.recordLimit
    }

    private var usesServerOperations: Bool {
        document.requiresServerExecution || effectiveRecordCount > 2000
    }

    private var fabFill: Color { AppTheme.charcoalAction }
    private var fabForeground: Color { AppTheme.primaryActionText }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            VStack(spacing: 0) {
                compactTopBar

                if searchOpen || !searchQuery.isEmpty {
                    searchBar
                }

                if usesServerOperations {
                    HStack(spacing: 6) {
                        Image(systemName: "bolt.horizontal.circle")
                            .font(.system(size: 11))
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
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(AppTheme.card)
                }

                dataViewport

                if hasMoreRemoteRecords, let onLoadMoreRemote {
                    Button {
                        Task { await onLoadMoreRemote() }
                    } label: {
                        HStack(spacing: 6) {
                            if isLoadingMoreRemote {
                                ProgressView().controlSize(.small)
                            }
                            let remaining = max(0, effectiveRecordCount - document.records.count)
                            Text(env.preferences.t(
                                "加载更多记录（已加载 \(document.records.count)/\(effectiveRecordCount)，剩余 \(remaining) 条）",
                                en: "Load more records (\(document.records.count)/\(effectiveRecordCount) loaded, \(remaining) remaining)",
                                pl: "Załaduj więcej (\(document.records.count)/\(effectiveRecordCount), pozostało \(remaining))"
                            ))
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(AppTheme.title)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                        .background(AppTheme.card)
                        .overlay(alignment: .top) {
                            Rectangle().fill(AppTheme.border).frame(height: 0.5)
                        }
                    }
                    .buttonStyle(.plain)
                    .disabled(isLoadingMoreRemote)
                }
            }
            .background(AppTheme.background)
            .task(id: "\(document.records.isEmpty)-\(hasMoreRemoteRecords)") {
                if document.records.isEmpty && hasMoreRemoteRecords && !isLoadingMoreRemote {
                    await onLoadMoreRemote?()
                }
            }

            if !readOnly && !recordLimitReached {
                Button {
                    editorRecordId = nil
                    editorPrefill = [:]
                    isCreatingNew = true
                    showSheet = true
                } label: {
                    Group {
                        if isSaving {
                            ProgressView().controlSize(.small).tint(fabForeground)
                        } else {
                            Image(systemName: "plus")
                                .font(.system(size: 20, weight: .semibold))
                                .foregroundStyle(fabForeground)
                        }
                    }
                    .frame(width: 48, height: 48)
                    .background(fabFill)
                    .clipShape(Circle())
                    .shadow(color: Color.black.opacity(0.18), radius: 8, x: 0, y: 3)
                }
                .buttonStyle(.plain)
                .disabled(isSaving)
                .padding(.trailing, 16)
                .padding(.bottom, 20)
            }
        }
        .sheet(isPresented: $showSheet) {
            let currentRecord = isCreatingNew ? nil : document.records.first(where: { $0.id == editorRecordId })
            let visibleIndex = isCreatingNew ? nil : visibleRecords.firstIndex(where: { $0.id == editorRecordId })
            StructuredTableRecordEditorSheet(
                document: document,
                orderedFields: document.orderedModalFields(for: activeView),
                record: currentRecord,
                initialValues: isCreatingNew ? editorPrefill : [:],
                recordIndex: visibleIndex,
                recordTotal: visibleRecords.count,
                readOnly: readOnly,
                canDuplicate: !recordLimitReached,
                onNavigateRecord: visibleIndex == nil ? nil : { delta in
                    guard let idx = visibleIndex else { return }
                    let nextIdx = idx + delta
                    guard visibleRecords.indices.contains(nextIdx) else { return }
                    editorRecordId = visibleRecords[nextIdx].id
                },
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

    private var compactTopBar: some View {
        HStack(spacing: 8) {
            if document.views.count > 1 {
                Menu {
                    ForEach(document.views) { view in
                        Button {
                            selectedViewId = view.id
                        } label: {
                            Label(
                                viewDisplayName(view),
                                systemImage: view.id == activeView.id ? "checkmark" : iconName(for: view.layout)
                            )
                        }
                    }
                } label: {
                    viewTriggerLabel(showChevron: true)
                }
                .buttonStyle(.plain)
            } else {
                viewTriggerLabel(showChevron: false)
            }

            Spacer(minLength: 4)

            Button {
                cycleDisplayMode()
            } label: {
                Image(systemName: nextModeIconName)
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(AppTheme.title)
                    .frame(width: 30, height: 30)
                    .background(AppTheme.searchFill)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            Button {
                if searchOpen {
                    searchQuery = ""
                    searchOpen = false
                } else {
                    searchOpen = true
                }
            } label: {
                let active = searchOpen || !searchQuery.isEmpty
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(active ? fabForeground : AppTheme.title)
                    .frame(width: 30, height: 30)
                    .background(active ? fabFill : AppTheme.searchFill)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.leading, 12)
        .padding(.trailing, 4)
        .frame(height: 44)
        .background(AppTheme.card)
        .overlay(alignment: .bottom) {
            Rectangle().fill(AppTheme.border).frame(height: 0.5)
        }
    }

    private func viewTriggerLabel(showChevron: Bool) -> some View {
        HStack(spacing: 6) {
            Image(systemName: iconName(for: activeDisplayMode))
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(AppTheme.title)
            Text(viewDisplayName(activeView))
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(AppTheme.title)
                .lineLimit(1)
            Text(visibleRecords.count == effectiveRecordCount
                 ? "\(effectiveRecordCount)"
                 : "\(visibleRecords.count)/\(effectiveRecordCount)")
                .font(.system(size: 12).monospacedDigit())
                .foregroundStyle(AppTheme.secondary)
            if showChevron {
                Image(systemName: "chevron.down")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(AppTheme.secondary)
            }
        }
        .padding(.horizontal, 10)
        .frame(height: 30)
        .background(AppTheme.searchFill)
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    private var searchBar: some View {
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
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .padding(.trailing, -10)
            }
        }
        .padding(.horizontal, 10)
        .frame(height: 34)
        .background(AppTheme.searchFill)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(AppTheme.card)
        .overlay(alignment: .bottom) {
            Rectangle().fill(AppTheme.border).frame(height: 0.5)
        }
    }

    @ViewBuilder
    private var dataViewport: some View {
        if visibleRecords.isEmpty && activeDisplayMode != .board {
            VStack(spacing: 8) {
                Spacer()
                Text(searchQuery.isEmpty && activeView.filters.isEmpty
                     ? env.preferences.t("暂无记录", en: "No records yet", pl: "Brak rekordów")
                     : env.preferences.t("没有匹配的记录", en: "No matching records", pl: "Brak pasujących rekordów"))
                    .font(.system(size: 14))
                    .foregroundStyle(AppTheme.secondary)
                Spacer()
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            switch activeDisplayMode {
            case .board:
                StructuredTableBoardView(
                    document: document,
                    view: activeView,
                    records: visibleRecords,
                    readOnly: readOnly,
                    recordLimitReached: recordLimitReached,
                    onSelectRecord: openRecord,
                    onAddInLane: { prefill in
                        editorRecordId = nil
                        editorPrefill = prefill
                        isCreatingNew = true
                        showSheet = true
                    }
                )
            case .gallery:
                StructuredTableGalleryView(
                    document: document,
                    view: activeView,
                    records: visibleRecords,
                    onSelectRecord: openRecord
                )
            case .list:
                StructuredTableCompactListView(
                    document: document,
                    view: activeView,
                    records: visibleRecords,
                    sections: groupedSections,
                    readOnly: readOnly,
                    isSaving: isSaving,
                    onSelectRecord: openRecord,
                    onToggleCheckbox: toggleCheckbox
                )
            case .grid:
                StructuredTableGridView(
                    document: document,
                    view: activeView,
                    records: visibleRecords,
                    sections: groupedSections,
                    readOnly: readOnly,
                    isSaving: isSaving,
                    onSelectRecord: openRecord,
                    onToggleCheckbox: toggleCheckbox
                )
            }
        }
    }

    private func openRecord(_ recordId: String) {
        editorRecordId = recordId
        editorPrefill = [:]
        isCreatingNew = false
        showSheet = true
    }

    private func toggleCheckbox(_ record: StructuredTableRecord, _ field: StructuredTableField) {
        guard !readOnly && !isSaving && !field.isFormula else { return }
        let checked: Bool = {
            if case .bool(let flag) = record.cells[field.id] { return flag }
            return false
        }()
        Task {
            await saveRecord(cells: [field.id: .bool(!checked)], recordId: record.id)
        }
    }

    private var modeCycle: [StructuredTableDisplayMode] {
        let def = activeView.defaultDisplayMode
        if def == .board || def == .gallery {
            return [def, .grid, .list]
        }
        return [.grid, .list]
    }

    private var nextModeIconName: String {
        let cycle = modeCycle
        let idx = cycle.firstIndex(of: activeDisplayMode) ?? 0
        let next = cycle[(idx + 1) % cycle.count]
        return iconName(for: next)
    }

    private func cycleDisplayMode() {
        let cycle = modeCycle
        let idx = cycle.firstIndex(of: activeDisplayMode) ?? 0
        displayModeOverrides[activeView.id] = cycle[(idx + 1) % cycle.count]
    }

    private func viewDisplayName(_ view: StructuredTableViewInfo) -> String {
        view.name.isEmpty
            ? env.preferences.t("默认视图", en: "Default", pl: "Domyślny")
            : view.name
    }

    private func iconName(for mode: StructuredTableDisplayMode) -> String {
        switch mode {
        case .grid: return "tablecells"
        case .list: return "list.bullet"
        case .board: return "rectangle.split.3x1"
        case .gallery: return "square.grid.2x2"
        }
    }

    private func iconName(for layout: StructuredTableViewLayout) -> String {
        switch layout {
        case .board: return "rectangle.split.3x1"
        case .gallery: return "square.grid.2x2"
        case .list: return "list.bullet"
        case .calendar: return "calendar"
        case .chart: return "chart.bar"
        case .grid: return "tablecells"
        }
    }

    private func saveRecord(cells: [String: JSONValue], recordId: String?) async {
        if usesServerOperations {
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
        if usesServerOperations {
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
        if usesServerOperations {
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
    let orderedFields: [StructuredTableField]
    let record: StructuredTableRecord?
    let initialValues: [String: JSONValue]
    let recordIndex: Int?
    let recordTotal: Int
    let readOnly: Bool
    let canDuplicate: Bool
    let onNavigateRecord: ((Int) -> Void)?
    let onSave: ([String: JSONValue], String?) async -> Void
    let onDuplicate: (String) async -> Void
    let onDelete: (String) async -> Void

    @State private var textDrafts: [String: String] = [:]
    @State private var boolDrafts: [String: Bool] = [:]
    @State private var multiDrafts: [String: [String]] = [:]
    @State private var isDirty = false
    @State private var pendingNavigationDelta: Int?
    @State private var confirmDiscard = false
    @State private var confirmDelete = false
    @State private var saving = false

    private var canGoPrev: Bool {
        guard record != nil, onNavigateRecord != nil, let idx = recordIndex else { return false }
        return idx > 0
    }

    private var canGoNext: Bool {
        guard record != nil, onNavigateRecord != nil, let idx = recordIndex else { return false }
        return idx < recordTotal - 1
    }

    var body: some View {
        NavigationStack {
            Form {
                ForEach(orderedFields) { field in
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
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj")) {
                        dismiss()
                    }
                }
                ToolbarItem(placement: .principal) {
                    VStack(spacing: 1) {
                        Text(record == nil
                             ? env.preferences.t("新增记录", en: "Add record", pl: "Dodaj rekord")
                             : env.preferences.t("记录详情", en: "Record details", pl: "Szczegóły rekordu"))
                            .font(.system(size: 15, weight: .semibold))
                        if record != nil, let idx = recordIndex, recordTotal > 1 {
                            HStack(spacing: 2) {
                                Button {
                                    requestNavigate(-1)
                                } label: {
                                    Image(systemName: "chevron.left")
                                        .font(.system(size: 11, weight: .semibold))
                                        .frame(minWidth: 44, minHeight: 44)
                                        .contentShape(Rectangle())
                                }
                                .disabled(!canGoPrev || saving)
                                Text("\(idx + 1) / \(recordTotal)")
                                    .font(.system(size: 11).monospacedDigit())
                                    .foregroundStyle(AppTheme.secondary)
                                Button {
                                    requestNavigate(1)
                                } label: {
                                    Image(systemName: "chevron.right")
                                        .font(.system(size: 11, weight: .semibold))
                                        .frame(minWidth: 44, minHeight: 44)
                                        .contentShape(Rectangle())
                                }
                                .disabled(!canGoNext || saving)
                            }
                        }
                    }
                }
                if !readOnly {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(env.preferences.t("保存", en: "Save", pl: "Zapisz")) {
                            Task {
                                saving = true
                                await onSave(buildCellsPayload(), record?.id)
                                isDirty = false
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
            .alert(
                env.preferences.t("放弃未保存修改？", en: "Discard unsaved changes?", pl: "Odrzucić niezapisane zmiany?"),
                isPresented: $confirmDiscard
            ) {
                Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj"), role: .cancel) {
                    pendingNavigationDelta = nil
                }
                Button(env.preferences.t("放弃", en: "Discard", pl: "Odrzuć"), role: .destructive) {
                    if let delta = pendingNavigationDelta {
                        isDirty = false
                        pendingNavigationDelta = nil
                        onNavigateRecord?(delta)
                    }
                }
            } message: {
                Text(env.preferences.t("当前记录有未保存的编辑内容。", en: "This record has unsaved edits.", pl: "Ten rekord ma niezapisane zmiany."))
            }
            .onAppear {
                hydrateDrafts()
            }
            .onChange(of: record?.id) { _, _ in
                hydrateDrafts()
            }
        }
        .preferredColorScheme(env.preferences.colorScheme)
    }

    private func requestNavigate(_ delta: Int) {
        guard !saving else { return }
        if isDirty {
            pendingNavigationDelta = delta
            confirmDiscard = true
        } else {
            onNavigateRecord?(delta)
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
                let attachments = record.map { document.attachmentItems(for: field.id, in: $0) } ?? []
                if attachments.isEmpty {
                    Text(env.preferences.t("请在 Web 或桌面端管理附件", en: "Manage attachments on Web or Desktop", pl: "Zarządzaj załącznikami w aplikacji Web lub Desktop"))
                        .foregroundStyle(AppTheme.secondary)
                } else {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(attachments) { item in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.filename)
                                    .foregroundStyle(AppTheme.title)
                                if let raw = item.sourceModifiedAt,
                                   let parsed = StructuredTableDocument.parseISO8601Date(raw)
                                {
                                    let formatted = parsed.formatted(date: .abbreviated, time: .shortened)
                                    Text(env.preferences.t("原件时间：\(formatted)", en: "Original: \(formatted)", pl: "Oryginał: \(formatted)"))
                                        .font(.caption)
                                        .foregroundStyle(AppTheme.secondary)
                                }
                            }
                        }
                    }
                }
            case .checkbox:
                Toggle(
                    field.name,
                    isOn: Binding(
                        get: { boolDrafts[field.id] ?? false },
                        set: {
                            boolDrafts[field.id] = $0
                            isDirty = true
                        }
                    )
                )
                .tint(AppTheme.switchTint)
                .disabled(readOnly)
            case .select:
                Picker(
                    field.name,
                    selection: Binding(
                        get: { textDrafts[field.id] ?? "" },
                        set: {
                            textDrafts[field.id] = $0
                            isDirty = true
                        }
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
                            isDirty = true
                        } label: {
                            HStack {
                                StructuredTableOptionPill(field: field, option: option)
                                Spacer()
                                if isOn {
                                    Image(systemName: "checkmark")
                                        .foregroundStyle(AppTheme.title)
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
                        set: {
                            textDrafts[field.id] = $0
                            isDirty = true
                        }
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
                            set: {
                                textDrafts[field.id] = $0
                                isDirty = true
                            }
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
                            isDirty = true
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
                            set: {
                                textDrafts[field.id] = $0
                                isDirty = true
                            }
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
                        set: {
                            textDrafts[field.id] = $0
                            isDirty = true
                        }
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
            let val = record?.cells[field.id] ?? initialValues[field.id]
            switch field.type {
            case .checkbox:
                if case .bool(let flag) = val { boolDrafts[field.id] = flag }
                else { boolDrafts[field.id] = false }
            case .multiSelect:
                if let record {
                    multiDrafts[field.id] = document.multiSelectValues(for: field.id, in: record)
                } else if case .array(let items) = val {
                    multiDrafts[field.id] = items.compactMap { if case .string(let s) = $0 { return s }; return nil }
                } else {
                    multiDrafts[field.id] = []
                }
            default:
                textDrafts[field.id] = document.displayString(for: field, value: val)
            }
        }
        isDirty = false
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
        operations: [StructuredTableOperationPayload],
        compactTable: Bool = false
    ) async throws -> MemoDetail {
        guard !memo.isDeleted, let scope = env.session.dataScope else { return memo }
        let updated = try await env.session.client.applyTableOperations(
            memoId: memo.id,
            expectedRevision: memo.revision,
            operations: operations.map { $0.toJSON() },
            compactTable: compactTable
        )
        try env.mirror.upsertMemo(scope: scope, memo: updated)
        return updated
    }
}
