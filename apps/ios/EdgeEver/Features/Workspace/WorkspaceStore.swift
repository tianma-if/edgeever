import Foundation
import Observation

@Observable
@MainActor
final class WorkspaceStore {
    var notebooks: [Notebook] = []
    var memos: [MemoSummary] = []
    var selectedNotebookId: String?
    var searchText = ""
    var sort: MemoSortMode = .updatedDesc
    var filter: MobileMemoFilterMode = .all
    var selectedTag: String?
    var totalCount = 0
    var nextOffset: Int?
    var isLoadingList = false
    var isLoadingMore = false
    var listError: String?
    var selectionMode = false
    var selectedMemoIds: Set<String> = []
    var showNotebookPicker = false
    var startCreatingNotebook = false
    var showActions = false
    var showTagFilterPicker = false
    var moveFeedback: MoveFeedback?
    var isUndoingMove = false
    var isMergingMemos = false

    struct MoveUndoGroup: Equatable {
        let notebookId: String
        let memoIds: [String]
    }

    struct MoveFeedback: Equatable {
        let id = UUID()
        let count: Int
        let notebookName: String
        let undoGroups: [MoveUndoGroup]
        let isUndone: Bool
    }

    private var searchTask: Task<Void, Never>?

    var activeNotebook: Notebook? {
        guard let selectedNotebookId else { return nil }
        return notebooks.first { $0.id == selectedNotebookId }
    }

    func reload(env: AppEnvironment, resetOffset: Bool = true) {
        guard let scope = env.session.dataScope else {
            notebooks = []
            memos = []
            return
        }
        do {
            notebooks = try env.mirror.listNotebooks(scope: scope)
            try loadMemos(env: env, scope: scope, resetOffset: resetOffset)
            listError = nil
        } catch {
            listError = error.localizedDescription
        }
    }

    func scheduleSearch(env: AppEnvironment) {
        searchTask?.cancel()
        searchTask = Task {
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
            reload(env: env)
        }
    }

    func loadMemos(env: AppEnvironment, scope: String, resetOffset: Bool) throws {
        isLoadingList = resetOffset
        defer { isLoadingList = false }
        let offset = resetOffset ? 0 : (nextOffset ?? memos.count)
        let notebookIds: [String]? = {
            guard selectedTag == nil, let selectedNotebookId else { return nil }
            return NotebookHierarchy.scopeIds(
                notebooks: notebooks,
                targetNotebookId: selectedNotebookId,
                includeDescendants: env.preferences.showDescendantNotes
            )
        }()
        let result = try env.mirror.listMemos(
            scope: scope,
            params: LocalMemoListParams(
                notebookId: nil,
                notebookIds: notebookIds,
                q: searchText,
                tag: selectedTag,
                sort: sort,
                filter: filter.toMemoFilterMode(),
                limit: 50,
                offset: offset
            )
        )
        if resetOffset {
            memos = result.memos
        } else {
            let existing = Set(memos.map(\.id))
            memos.append(contentsOf: result.memos.filter { !existing.contains($0.id) })
        }
        totalCount = result.totalCount
        nextOffset = result.nextOffset
    }

    func loadMore(env: AppEnvironment) {
        guard let scope = env.session.dataScope, nextOffset != nil, !isLoadingMore else { return }
        isLoadingMore = true
        defer { isLoadingMore = false }
        try? loadMemos(env: env, scope: scope, resetOffset: false)
    }

    func toggleFilter(_ requested: MobileMemoFilterMode) {
        selectedTag = nil
        filter = MobileUI.toggleMemoFilterMode(current: filter, requested: requested)
    }

    func selectTag(_ tag: String?) {
        selectedTag = tag
        selectedNotebookId = nil
        filter = .all
        searchText = ""
        clearSelection()
    }

    func clearTagFilter() {
        selectedTag = nil
        filter = .all
        clearSelection()
    }

    func enterSelection(memoId: String? = nil) {
        selectionMode = true
        if let memoId {
            selectedMemoIds = [memoId]
        }
    }

    func clearSelection() {
        selectionMode = false
        selectedMemoIds = []
    }

    func toggleSelected(_ memoId: String) {
        selectedMemoIds = MobileUI.toggleMemoSelection(current: selectedMemoIds, memoId: memoId)
    }

    var allVisibleMemosSelected: Bool {
        !memos.isEmpty && memos.allSatisfy { selectedMemoIds.contains($0.id) }
    }

    var nextSelectionPinValue: Bool {
        let selected = memos.filter { selectedMemoIds.contains($0.id) }
        return !selected.isEmpty && !selected.allSatisfy(\.isPinned)
    }

    var commonSelectionNotebookId: String? {
        let selected = memos.filter { selectedMemoIds.contains($0.id) }
        guard let first = selected.first?.notebookId, !first.isEmpty else { return nil }
        return selected.allSatisfy { $0.notebookId == first } ? first : nil
    }

    var canMergeSelection: Bool {
        let selected = memos.filter { selectedMemoIds.contains($0.id) }
        return selectedMemoIds.count >= 2 && selected.allSatisfy { !$0.isDeleted } && !isMergingMemos
    }

    func toggleVisibleSelection() {
        let visibleIds = Set(memos.map(\.id))
        if allVisibleMemosSelected {
            selectedMemoIds.subtract(visibleIds)
        } else {
            selectionMode = true
            selectedMemoIds.formUnion(visibleIds)
        }
    }

    func softDelete(env: AppEnvironment, memoId: String) async {
        guard let scope = env.session.dataScope else { return }
        do {
            if memoId.hasPrefix("local:") {
                try env.outbox.cancelMemo(scope: scope, memoId: memoId)
                try env.mirror.deleteMemo(scope: scope, id: memoId)
            } else {
                _ = try env.mirror.softDeleteMemo(scope: scope, id: memoId)
                try await env.session.client.deleteMemo(id: memoId, permanent: false)
            }
            selectedMemoIds.remove(memoId)
            reload(env: env)
        } catch {
            listError = error.localizedDescription
        }
    }

    func softDeleteSelection(env: AppEnvironment) async {
        let ids = Array(selectedMemoIds)
        for id in ids {
            await softDelete(env: env, memoId: id)
        }
        clearSelection()
    }

    func togglePin(env: AppEnvironment, memo: MemoSummary) async {
        guard let scope = env.session.dataScope else { return }
        do {
            let updated = try await env.session.client.updateMemo(
                id: memo.id,
                expectedRevision: nil,
                expectedContentHash: nil,
                editSessionId: nil,
                notebookId: nil,
                title: nil,
                isPinned: !memo.isPinned,
                contentMarkdown: nil,
                tags: nil
            )
            try env.mirror.upsertMemo(scope: scope, memo: updated)
            reload(env: env)
        } catch {
            listError = error.localizedDescription
        }
    }

    func pinSelection(env: AppEnvironment, isPinned: Bool) async {
        guard let scope = env.session.dataScope, !selectedMemoIds.isEmpty else { return }
        do {
            for memoId in selectedMemoIds {
                let updated = try await env.session.client.updateMemo(
                    id: memoId,
                    expectedRevision: nil,
                    expectedContentHash: nil,
                    editSessionId: nil,
                    notebookId: nil,
                    title: nil,
                    isPinned: isPinned,
                    contentMarkdown: nil,
                    tags: nil
                )
                try env.mirror.upsertMemo(scope: scope, memo: updated)
            }
            clearSelection()
            reload(env: env)
        } catch {
            listError = error.localizedDescription
        }
    }

    private func applyNotebookMove(
        env: AppEnvironment,
        scope: String,
        memoIds: [String],
        notebookId: String
    ) throws -> (movedCount: Int, previousByNotebook: [String: [String]]) {
        var previousByNotebook: [String: [String]] = [:]
        var movedCount = 0
        for memoId in memoIds {
            guard var memo = try env.mirror.resolveMemo(scope: scope, id: memoId) else { continue }
            let previousNotebookId = memo.notebookId
            if previousNotebookId != notebookId && !previousNotebookId.isEmpty {
                previousByNotebook[previousNotebookId, default: []].append(memo.id)
            }
            memo.notebookId = notebookId
            memo.updatedAt = EdgeEverDate.nowString()
            try env.mirror.upsertMemo(scope: scope, memo: memo)
            try env.outbox.enqueueUpdate(
                scope: scope,
                payload: MemoUpdatePayload(
                    memoId: memo.id,
                    expectedRevision: memo.revision,
                    expectedContentHash: memo.contentHash,
                    title: memo.title ?? "",
                    contentMarkdown: memo.contentMarkdown,
                    notebookId: notebookId,
                    tags: memo.tags
                )
            )
            movedCount += 1
        }
        return (movedCount, previousByNotebook)
    }

    func moveSelection(env: AppEnvironment, notebookId: String) async -> String? {
        guard let scope = env.session.dataScope else {
            return env.preferences.t("移动失败，请重试", en: "Could not move notes. Please try again.", pl: "Nie udało się przenieść. Spróbuj ponownie.")
        }
        let targetIds = Array(selectedMemoIds)
        guard !targetIds.isEmpty else { return nil }
        do {
            let result = try applyNotebookMove(env: env, scope: scope, memoIds: targetIds, notebookId: notebookId)
            guard result.movedCount > 0 else {
                return env.preferences.t("移动失败，请重试", en: "Could not move notes. Please try again.", pl: "Nie udało się przenieść. Spróbuj ponownie.")
            }
            await env.runSyncCycle()
            clearSelection()
            reload(env: env)
            let notebookName = notebooks.first { $0.id == notebookId }?.name
                ?? env.preferences.t("未命名笔记本", en: "Untitled notebook", pl: "Notatnik bez tytułu")
            let undoGroups = result.previousByNotebook
                .map { MoveUndoGroup(notebookId: $0.key, memoIds: $0.value) }
                .sorted { $0.notebookId < $1.notebookId }
            moveFeedback = MoveFeedback(
                count: result.movedCount,
                notebookName: notebookName,
                undoGroups: undoGroups,
                isUndone: false
            )
            return nil
        } catch {
            return env.preferences.t("移动失败，请重试", en: "Could not move notes. Please try again.", pl: "Nie udało się przenieść. Spróbuj ponownie.")
        }
    }

    func undoLastMove(env: AppEnvironment) async -> String? {
        guard let scope = env.session.dataScope,
              let feedback = moveFeedback,
              !feedback.isUndone,
              !feedback.undoGroups.isEmpty else { return nil }
        isUndoingMove = true
        defer { isUndoingMove = false }
        do {
            for group in feedback.undoGroups {
                _ = try applyNotebookMove(env: env, scope: scope, memoIds: group.memoIds, notebookId: group.notebookId)
            }
            await env.runSyncCycle()
            reload(env: env)
            moveFeedback = MoveFeedback(
                count: feedback.count,
                notebookName: feedback.notebookName,
                undoGroups: [],
                isUndone: true
            )
            return nil
        } catch {
            return env.preferences.t("撤销失败", en: "Could not undo", pl: "Nie udało się cofnąć")
        }
    }

    func mergeSelection(env: AppEnvironment) async -> (memo: MemoDetail?, error: String?) {
        guard let scope = env.session.dataScope, selectedMemoIds.count >= 2 else {
            return (nil, nil)
        }
        let ids = memos
            .filter { selectedMemoIds.contains($0.id) }
            .map(\.id)
        let targetIds = ids.count >= 2 ? ids : Array(selectedMemoIds)
        if targetIds.contains(where: { $0.hasPrefix("local:") }) {
            return (nil, env.preferences.t("请等待笔记同步完成。", en: "Please wait for notes to finish syncing.", pl: "Poczekaj na zakończenie synchronizacji notatek."))
        }
        // Without a source title to reuse, the server would name the merged note in Chinese.
        let sources = memos.filter { targetIds.contains($0.id) }
        let allUntitled = sources.count == targetIds.count && sources.allSatisfy { memo in
            let title = memo.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return title.isEmpty || title == "无标题笔记"
        }
        let date = Date().formatted(Date.FormatStyle(
            date: .numeric,
            time: .omitted,
            locale: Locale(identifier: env.preferences.apiLocale)
        ))
        let mergedTitle = allUntitled
            ? env.preferences.t("合并笔记 \(date)", en: "Merged notes \(date)", pl: "Scalone notatki \(date)")
            : nil
        isMergingMemos = true
        defer { isMergingMemos = false }
        do {
            let merged = try await env.session.client.mergeMemos(
                memoIds: targetIds,
                notebookId: selectedNotebookId,
                title: mergedTitle
            )
            try? env.mirror.upsertMemo(scope: scope, memo: merged)
            for id in targetIds {
                _ = try? env.mirror.softDeleteMemo(scope: scope, id: id)
            }
            await env.runSyncCycle()
            clearSelection()
            reload(env: env)
            return (merged, nil)
        } catch {
            return (nil, error.localizedDescription)
        }
    }
}

extension MobileMemoFilterMode {
    func toMemoFilterMode() -> MemoFilterMode {
        switch self {
        case .all: return .all
        case .tagged: return .tagged
        case .untagged: return .untagged
        case .pinned: return .pinned
        }
    }
}
