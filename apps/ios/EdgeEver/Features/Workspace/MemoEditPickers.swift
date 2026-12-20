import SwiftUI

struct MemoTagPickerSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    @State private var selection: [String]
    @State private var query = ""
    @State private var availableTags: [TagSummary] = []
    @State private var error: String?
    let allowCreate: Bool
    let maxSelections: Int
    let closeOnSelection: Bool
    let title: String
    let titleEN: String
    let titlePL: String
    let onChange: ([String]) -> Void

    init(
        selectedTags: [String],
        allowCreate: Bool = true,
        maxSelections: Int = 24,
        closeOnSelection: Bool = false,
        title: String = "选择标签",
        titleEN: String = "Choose tags",
        titlePL: String = "Wybierz tagi",
        onChange: @escaping ([String]) -> Void
    ) {
        _selection = State(initialValue: selectedTags)
        self.allowCreate = allowCreate
        self.maxSelections = maxSelections
        self.closeOnSelection = closeOnSelection
        self.title = title
        self.titleEN = titleEN
        self.titlePL = titlePL
        self.onChange = onChange
    }

    private var normalizedQuery: String {
        query.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "^#", with: "", options: .regularExpression)
    }

    private var visibleTags: [TagSummary] {
        guard !normalizedQuery.isEmpty else { return availableTags }
        return availableTags.filter { $0.name.localizedCaseInsensitiveContains(normalizedQuery) }
    }

    private var hasExactMatch: Bool {
        availableTags.contains { $0.name.caseInsensitiveCompare(normalizedQuery) == .orderedSame }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                if !selection.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(selection, id: \.self) { tag in
                                Button {
                                    toggle(tag)
                                } label: {
                                    HStack(spacing: 4) {
                                        Text("#\(tag)")
                                        Image(systemName: "xmark")
                                    }
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(AppTheme.accent)
                                    .padding(.horizontal, 11)
                                    .frame(minHeight: 32)
                                    .background(AppTheme.accentSoft)
                                    .clipShape(Capsule())
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel(env.preferences.t("移除标签 \(tag)", en: "Remove tag \(tag)", pl: "Usuń tag \(tag)"))
                            }
                        }
                        .padding(.horizontal, 16)
                    }
                }

                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass").foregroundStyle(AppTheme.muted)
                    TextField(
                        allowCreate
                            ? env.preferences.t("搜索或输入新标签", en: "Search or enter a new tag", pl: "Wyszukaj lub wpisz nowy tag")
                            : env.preferences.t("搜索标签", en: "Search tags", pl: "Szukaj tagów"),
                        text: $query
                    )
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onSubmit {
                            if allowCreate { createTag() }
                        }
                    if allowCreate && !normalizedQuery.isEmpty && !hasExactMatch && selection.count < maxSelections {
                        Button(env.preferences.t("新建", en: "Create", pl: "Utwórz"), action: createTag)
                            .font(.system(size: 13, weight: .bold))
                    }
                }
                .padding(.horizontal, 12)
                .frame(minHeight: 42)
                .background(AppTheme.card)
                .clipShape(RoundedRectangle(cornerRadius: 9))
                .overlay(RoundedRectangle(cornerRadius: 9).stroke(AppTheme.border, lineWidth: 1))
                .padding(.horizontal, 16)

                if let error {
                    Text(error).font(.system(size: 13)).foregroundStyle(AppTheme.danger)
                }

                List(visibleTags, id: \.name) { tag in
                    Button {
                        toggle(tag.name)
                    } label: {
                        HStack {
                            Image(systemName: selection.contains(tag.name) ? "checkmark.square.fill" : "square")
                                .foregroundStyle(selection.contains(tag.name) ? AppTheme.accent : AppTheme.muted)
                            Text("#\(tag.name)").foregroundStyle(AppTheme.title)
                            Spacer()
                            Text(env.preferences.t("\(tag.memoCount) 条笔记", en: "\(tag.memoCount) notes", pl: "Notatki: \(tag.memoCount)"))
                                .font(.system(size: 12))
                                .foregroundStyle(AppTheme.muted)
                        }
                    }
                    .buttonStyle(.plain)
                }
                .listStyle(.plain)
                .overlay {
                    if visibleTags.isEmpty {
                        ContentUnavailableView(
                            env.preferences.t("暂无匹配标签", en: "No matching tags", pl: "Brak pasujących tagów"),
                            systemImage: "tag",
                            description: allowCreate
                                ? Text(env.preferences.t("可以输入名称创建新标签。", en: "Enter a name to create a new tag.", pl: "Wpisz nazwę, aby utworzyć nowy tag."))
                                : Text(env.preferences.t("换个关键词再试。", en: "Try another keyword.", pl: "Spróbuj innego słowa kluczowego."))
                        )
                    }
                }
            }
            .padding(.top, 12)
            .navigationTitle(env.preferences.t(title, en: titleEN, pl: titlePL))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(env.preferences.t("完成", en: "Done", pl: "Gotowe")) { dismiss() }
                }
            }
            .task { loadTags() }
        }
    }

    private func loadTags() {
        guard let scope = env.session.dataScope else { return }
        do {
            availableTags = try env.mirror.listTags(scope: scope)
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func toggle(_ tag: String) {
        selection = MobileUI.toggleTagSelection(current: selection, tag: tag, maxSelections: maxSelections)
        onChange(selection)
        if closeOnSelection {
            dismiss()
        }
    }

    private func createTag() {
        let additions = normalizedQuery
            .split(whereSeparator: { $0 == "," || $0 == "，" || $0.isNewline })
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        for tag in additions where selection.count < maxSelections && !selection.contains(tag) {
            selection.append(tag)
        }
        query = ""
        onChange(selection)
    }
}

// MARK: - Compact notebook picker for create/edit

struct EditNotebookPickerSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    let notebooks: [Notebook]
    let selectedId: String
    var onSelect: (String) -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(env.preferences.t("选择笔记本", en: "Choose notebook", pl: "Wybierz notatnik"))
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(AppTheme.title)
                Spacer()
                Button(env.preferences.t("关闭", en: "Close", pl: "Zamknij")) { dismiss() }
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(AppTheme.slate)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(AppTheme.card)
            .overlay(alignment: .bottom) {
                Rectangle().fill(AppTheme.border).frame(height: 1)
            }

            List {
                ForEach(notebooks, id: \.id) { nb in
                    Button {
                        onSelect(nb.id)
                        dismiss()
                    } label: {
                        HStack {
                            Text(nb.name)
                                .foregroundStyle(AppTheme.title)
                            Spacer()
                            if nb.id == selectedId {
                                Image(systemName: "checkmark")
                                    .foregroundStyle(AppTheme.accent)
                            }
                        }
                    }
                }
            }
            .listStyle(.plain)
        }
        .background(AppTheme.card)
    }
}
