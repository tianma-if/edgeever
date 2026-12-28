import SwiftUI
import UIKit

struct MemoSharePayload: Identifiable {
    let id = UUID()
    let message: String
    let url: URL
}

extension MemoDetailView {
    // MARK: - Sync helpers

    var syncStatus: DetailSyncStatus {
        DetailSyncStatus.derive(outboxStatus: outboxStatus, isGlobalSyncing: env.isSyncing)
    }

    var syncLabel: String {
        env.preferences.t(syncStatus.labelZH, en: syncStatus.labelEN, pl: syncStatus.labelPL)
    }

    var availableNotebooks: [Notebook] {
        (try? env.mirror.listNotebooks(scope: env.session.dataScope ?? "")) ?? []
    }

    func notebookName(for memo: MemoDetail) -> String {
        availableNotebooks.first(where: { $0.id == memo.notebookId })?.name
            ?? env.preferences.t("笔记本", en: "Notebook", pl: "Notatnik")
    }

    func handleSyncStatusPress() {
        switch syncStatus {
        case .conflict:
            detectConflict()
        case .error, .pending:
            Task {
                await env.runSyncCycle(force: true)
                refreshSyncStatus()
                load()
            }
        case .synced, .syncing:
            break
        }
    }

    func load() {
        guard let scope = env.session.dataScope else { return }
        do {
            memo = try env.mirror.resolveMemo(scope: scope, id: memoId)
            if memo == nil {
                error = env.preferences.t("本地未找到该笔记，请先同步。", en: "Note not in local cache. Sync first.", pl: "Notatki nie ma w lokalnej pamięci podręcznej. Najpierw zsynchronizuj.")
            }
        } catch {
            self.error = error.localizedDescription
        }
    }

    func isVisualDiagram(_ memo: MemoDetail) -> Bool {
        memo.contentMarkdown.contains("<!-- edgeever-diagram-v1:")
    }

    func isStructuredTable(_ memo: MemoDetail) -> Bool {
        memo.contentMarkdown.contains("<!-- edgeever-table-v1:")
    }

    func isInfographic(_ memo: MemoDetail) -> Bool {
        memo.contentMarkdown.contains("<!-- edgeever-infographic-v1:")
    }

    func blocksRichTextEdit(_ memo: MemoDetail) -> Bool {
        isVisualDiagram(memo) || isStructuredTable(memo) || isInfographic(memo) || memo.contentMarkdown.contains("<!-- edgeever-poster-v1:")
    }

    func refreshSyncStatus() {
        guard let scope = env.session.dataScope else {
            outboxStatus = nil
            lastOutboxError = nil
            return
        }
        let items = (try? env.outbox.listItems(scope: scope)) ?? []
        if let item = items.first(where: { $0.memoId == memoId }) {
            outboxStatus = item.status
            lastOutboxError = item.lastError
            if item.status == .conflict {
                conflictItem = item
            }
        } else {
            outboxStatus = nil
            lastOutboxError = nil
        }
    }

    func detectConflict() {
        guard let scope = env.session.dataScope else { return }
        let items = (try? env.outbox.listItems(scope: scope)) ?? []
        conflictItem = items.first { $0.memoId == memoId && $0.status == .conflict }
        refreshSyncStatus()
    }

    func copyLocalDraft() async {
        guard let memo else { return }
        let text = [localizedTitle(for: memo), memo.contentMarkdown].filter { !$0.isEmpty }.joined(separator: "\n\n")
        UIPasteboard.general.string = text
    }

    func isTemporaryMemoId(_ id: String) -> Bool {
        id.hasPrefix("local:") || id.hasPrefix("local_")
    }

    func closeSearch() {
        searchOpen = false
        searchQuery = ""
        searchMatchCount = 0
        searchMatchIndex = 0
        SharedTipTapRuntime.viewer.search("", index: 0)
    }

    func localizedTitle(for memo: MemoDetail) -> String {
        let title = memo.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return title.isEmpty ? env.preferences.t("无标题笔记", en: "Untitled note", pl: "Notatka bez tytułu") : title
    }

    func moveMemoToNotebook(_ memo: MemoDetail, notebookId: String) async {
        guard !memo.isDeleted else { return }
        guard !notebookId.isEmpty, notebookId != memo.notebookId else { return }
        guard let scope = env.session.dataScope else { return }
        let revision = memo.revision
        let contentHash = memo.contentHash
        var updated = memo
        updated.notebookId = notebookId
        updated.updatedAt = EdgeEverDate.nowString()
        do {
            try env.mirror.upsertMemo(scope: scope, memo: updated)
            self.memo = updated
            try env.outbox.enqueueUpdate(
                scope: scope,
                payload: MemoUpdatePayload(
                    memoId: updated.id,
                    expectedRevision: revision,
                    expectedContentHash: contentHash,
                    title: updated.title ?? "",
                    contentMarkdown: updated.contentMarkdown,
                    contentJson: try? updated.contentJson.jsonString(),
                    notebookId: notebookId,
                    tags: updated.tags
                )
            )
            await env.runSyncCycle()
            load()
            refreshSyncStatus()
        } catch {
            self.error = error.localizedDescription
            load()
        }
    }

    func updateMemoTags(_ memo: MemoDetail, tags: [String]) async {
        guard !memo.isDeleted else { return }
        guard tags != memo.tags else { return }
        guard let scope = env.session.dataScope else { return }
        let revision = memo.revision
        let contentHash = memo.contentHash
        var updated = memo
        updated.tags = tags
        updated.updatedAt = EdgeEverDate.nowString()
        do {
            try env.mirror.upsertMemo(scope: scope, memo: updated)
            self.memo = updated
            try env.outbox.enqueueUpdate(
                scope: scope,
                payload: MemoUpdatePayload(
                    memoId: updated.id,
                    expectedRevision: revision,
                    expectedContentHash: contentHash,
                    title: updated.title ?? "",
                    contentMarkdown: updated.contentMarkdown,
                    contentJson: try? updated.contentJson.jsonString(),
                    notebookId: updated.notebookId,
                    tags: tags
                )
            )
            await env.runSyncCycle()
            load()
            refreshSyncStatus()
        } catch {
            self.error = error.localizedDescription
            load()
        }
    }

    func togglePin(_ memo: MemoDetail) async {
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
            self.memo = updated
        } catch {
            self.error = error.localizedDescription
        }
    }

    func applyAiDraft(
        _ draft: String,
        mode: AiDraftApplyMode,
        to sourceMemo: MemoDetail
    ) async throws {
        guard let scope = env.session.dataScope else {
            throw APIError(
                status: -1,
                code: "session_unavailable",
                message: env.preferences.t("登录状态已失效，请重新登录。", en: "Your session has expired. Sign in again.", pl: "Sesja wygasła. Zaloguj się ponownie.")
            )
        }
        let normalizedDraft = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !normalizedDraft.isEmpty else { return }
        let currentContent = sourceMemo.contentMarkdown.trimmingCharacters(in: .whitespacesAndNewlines)
        let contentMarkdown = mode == .append && !currentContent.isEmpty
            ? "\(currentContent)\n\n\(normalizedDraft)"
            : normalizedDraft

        let editSession = try await env.session.client.createMemoEditSession(memoId: sourceMemo.id)
        guard
            editSession.baseRevision == sourceMemo.revision,
            editSession.baseContentHash == sourceMemo.contentHash
        else {
            throw APIError(
                status: 409,
                code: "revision_conflict",
                message: env.preferences.t(
                    "笔记已在其他设备更新，请刷新后重新生成。",
                    en: "This note changed on another device. Refresh it and generate again.",
                    pl: "Ta notatka zmieniła się na innym urządzeniu. Odśwież ją i wygeneruj ponownie."
                )
            )
        }

        let updated = try await env.session.client.updateMemo(
            id: sourceMemo.id,
            expectedRevision: sourceMemo.revision,
            expectedContentHash: sourceMemo.contentHash,
            editSessionId: editSession.id,
            notebookId: nil,
            title: nil,
            isPinned: nil,
            contentMarkdown: contentMarkdown,
            contentJson: nil,
            tags: nil
        )
        try env.mirror.upsertMemo(scope: scope, memo: updated)
        memo = updated
        refreshSyncStatus()
    }

    func shareMemo(_ memo: MemoDetail) async {
        do {
            let share = try await env.session.client.createMemoShare(memoId: memo.id)
            let base = env.session.session?.baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/")) ?? ""
            guard let url = URL(string: "\(base)/share/\(share.token)") else { return }
            let title = memo.title?.trimmingCharacters(in: .whitespacesAndNewlines)
            let displayTitle = title?.isEmpty == false
                ? title!
                : env.preferences.t("无标题笔记", en: "Untitled note", pl: "Notatka bez tytułu")
            memoSharePayload = MemoSharePayload(message: "\(displayTitle)\n\(url.absoluteString)", url: url)
        } catch {
            self.error = error.localizedDescription
        }
    }

    func deleteMemo(_ memo: MemoDetail) async {
        guard let scope = env.session.dataScope else { return }
        do {
            if memo.id.hasPrefix("local:") {
                try env.outbox.cancelMemo(scope: scope, memoId: memo.id)
                try env.mirror.deleteMemo(scope: scope, id: memo.id)
            } else {
                _ = try env.mirror.softDeleteMemo(scope: scope, id: memo.id)
                try await env.session.client.deleteMemo(id: memo.id, permanent: false)
            }
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
