import SwiftUI

struct SelectionMoreSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    @Bindable var store: WorkspaceStore
    let onMerge: () -> Void
    let onShare: (MemoSummary) -> Void
    let onShareImage: (MemoSummary) -> Void

    private var shareableMemo: MemoSummary? {
        guard store.selectedMemoIds.count == 1,
              let memo = store.memos.first(where: { store.selectedMemoIds.contains($0.id) }),
              !memo.isDeleted else { return nil }
        return memo
    }

    var body: some View {
        VStack(spacing: 0) {
            Capsule()
                .fill(AppTheme.sheetHandle)
                .frame(width: 42, height: 4)
                .padding(.top, 10)
                .padding(.bottom, 12)

            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(env.preferences.t("批量操作", en: "Batch actions", pl: "Działania zbiorcze"))
                        .font(.system(size: 16, weight: .heavy))
                        .foregroundStyle(AppTheme.title)
                    Text(store.selectedMemoIds.isEmpty
                        ? env.preferences.t("选择笔记", en: "Select notes", pl: "Wybierz notatki")
                        : env.preferences.t("已选择 \(store.selectedMemoIds.count) 条", en: "\(store.selectedMemoIds.count) selected", pl: "Zaznaczone: \(store.selectedMemoIds.count)"))
                        .font(.system(size: 12))
                        .foregroundStyle(AppTheme.secondary)
                }
                Spacer()
                Button { dismiss() } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(AppTheme.title)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(env.preferences.t("关闭", en: "Close", pl: "Zamknij"))
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 8)

            selectionAction(
                icon: "checkmark.square",
                label: store.allVisibleMemosSelected
                    ? env.preferences.t("全不选当前列表", en: "Deselect current list", pl: "Odznacz bieżącą listę")
                    : env.preferences.t("全选当前列表", en: "Select current list", pl: "Zaznacz bieżącą listę"),
                disabled: store.memos.isEmpty
            ) {
                store.toggleVisibleSelection()
                dismiss()
            }

            selectionAction(
                icon: "arrow.triangle.merge",
                label: env.preferences.t("合并笔记", en: "Merge notes", pl: "Scal notatki"),
                disabled: !store.canMergeSelection
            ) {
                dismiss()
                onMerge()
            }

            selectionAction(
                icon: store.nextSelectionPinValue ? "pin" : "pin.slash",
                label: store.nextSelectionPinValue
                    ? env.preferences.t("置顶", en: "Pin", pl: "Przypnij")
                    : env.preferences.t("取消置顶", en: "Unpin", pl: "Odepnij"),
                disabled: store.selectedMemoIds.isEmpty
            ) {
                let target = store.nextSelectionPinValue
                dismiss()
                Task { await store.pinSelection(env: env, isPinned: target) }
            }

            selectionAction(
                icon: "square.and.arrow.up",
                label: env.preferences.t("分享笔记", en: "Share note", pl: "Udostępnij notatkę"),
                disabled: shareableMemo == nil
            ) {
                guard let memo = shareableMemo else { return }
                dismiss()
                onShare(memo)
            }

            selectionAction(
                icon: "photo",
                label: env.preferences.t("分享为图片", en: "Share as image", pl: "Udostępnij jako obraz"),
                disabled: shareableMemo == nil
            ) {
                guard let memo = shareableMemo else { return }
                onShareImage(memo)
                dismiss()
            }

            selectionAction(
                icon: "xmark",
                label: env.preferences.t("取消选择", en: "Clear selection", pl: "Wyczyść zaznaczenie"),
                disabled: false
            ) {
                store.clearSelection()
                dismiss()
            }

            Spacer(minLength: 0)
        }
        .background(AppTheme.card)
        .preferredColorScheme(env.preferences.colorScheme)
    }

    private func selectionAction(
        icon: String,
        label: String,
        disabled: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 17, weight: .semibold))
                    .frame(width: 24)
                Text(label)
                    .font(.system(size: 15, weight: .semibold))
                Spacer()
            }
            .foregroundStyle(disabled ? AppTheme.muted : AppTheme.title)
            .padding(.horizontal, 18)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(disabled)
    }
}

struct MoveNotebookSheet: View {
    @Environment(AppEnvironment.self) private var env
    let notebooks: [Notebook]
    let selectedNotebookId: String?
    var onPick: (String) async -> String?
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var pendingNotebookId: String?
    @State private var moveError: String?

    var body: some View {
        VStack(spacing: 0) {
            Capsule()
                .fill(AppTheme.sheetHandle)
                .frame(width: 42, height: 4)
                .padding(.top, 10)
                .padding(.bottom, 8)

            HStack {
                Text(env.preferences.t("移动到", en: "Move to", pl: "Przenieś do"))
                    .font(.system(size: 15, weight: .heavy))
                    .foregroundStyle(AppTheme.title)
                Spacer()
                Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj")) { dismiss() }
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(AppTheme.slate)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 8)

            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(AppTheme.secondary)
                TextField(env.preferences.t("搜索笔记本", en: "Search notebooks", pl: "Szukaj notatników"), text: $query)
                    .font(.system(size: 14))
            }
            .padding(.horizontal, 12)
            .frame(height: 36)
            .background(AppTheme.searchFill)
            .clipShape(RoundedRectangle(cornerRadius: 6))
            .padding(.horizontal, 12)
            .padding(.bottom, 8)

            if let moveError {
                Text(moveError)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Color.red)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(Color.red.opacity(0.08))
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .padding(.horizontal, 12)
                    .padding(.bottom, 8)
            }

            ScrollView {
                let items = NotebookHierarchy.treeItems(from: notebooks)
                let visible = NotebookHierarchy.searchVisibleIds(notebooks: notebooks, searchText: query)
                VStack(spacing: 2) {
                    ForEach(items.filter { visible.contains($0.id) }) { item in
                        let isPending = pendingNotebookId == item.id
                        let isSelected = selectedNotebookId == item.id
                        let isHighlighted = isPending || isSelected
                        Button {
                            guard pendingNotebookId == nil else { return }
                            pendingNotebookId = item.id
                            moveError = nil
                            Task {
                                let error = await onPick(item.id)
                                await MainActor.run {
                                    pendingNotebookId = nil
                                    if let error {
                                        moveError = error
                                    } else {
                                        dismiss()
                                    }
                                }
                            }
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: "folder")
                                    .font(.system(size: 15, weight: .medium))
                                    .foregroundStyle(isHighlighted ? AppTheme.title : AppTheme.secondary)
                                Text(item.name)
                                    .font(.system(size: 15, weight: isHighlighted ? .bold : .semibold))
                                    .foregroundStyle(AppTheme.title)
                                    .lineLimit(1)
                                Spacer(minLength: 8)
                                if isPending {
                                    ProgressView()
                                        .controlSize(.small)
                                        .tint(AppTheme.title)
                                } else if isSelected {
                                    Image(systemName: "checkmark")
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(AppTheme.title)
                                }
                            }
                            .padding(.leading, CGFloat(min(item.depth * 18, 54)))
                            .padding(.horizontal, 12)
                            .frame(minHeight: 46)
                            .background(
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(isHighlighted ? AppTheme.searchFill : Color.clear)
                            )
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(pendingNotebookId != nil)
                    }
                }
                .padding(.horizontal, 8)
            }
        }
        .background(AppTheme.card)
        .preferredColorScheme(env.preferences.colorScheme)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.hidden)
    }
}
