import SwiftUI
import UIKit

@MainActor
private final class BackgroundFlushTaskGuard {
    private var identifier: UIBackgroundTaskIdentifier = .invalid

    func begin(name: String) {
        guard identifier == .invalid else { return }
        identifier = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            Task { @MainActor in
                self?.end()
            }
        }
    }

    func end() {
        guard identifier != .invalid else { return }
        let current = identifier
        identifier = .invalid
        UIApplication.shared.endBackgroundTask(current)
    }
}

extension MemoEditView {
    /// Pull markdown/JSON from TipTap so saves don't race the async change bridge.
    func pullEditorSnapshotIfPossible() async {
        guard let snap = await SharedTipTapRuntime.editor.snapshotContent() else { return }
        viewModel.applyEditorPayload(markdown: snap.markdown, json: snap.json)
    }

    func loadInitial() async {
        guard let scope = env.session.dataScope else { return }
        switch mode {
        case .create(let nb, let seed):
            // A regular create must never inherit state from the previous create
            // session. Clear both in-memory fields and any legacy persisted draft.
            title = ""
            tagsText = ""
            contentMarkdown = ""
            contentJSON = MemoEditViewModel.emptyDocJSON
            notebookId = nb
            memoId = nil
            expectedRevision = nil
            expectedContentHash = nil
            try? env.drafts.clear(scope: scope, key: DraftRepository.newKey)
            if let seed {
                // Only explicit template / clip / share input may prefill a create.
                title = seed.title
                tagsText = seed.tagsText
                contentMarkdown = seed.contentMarkdown
                contentJSON = MemoEditViewModel.emptyDocJSON
            }
            baselineMarkdown = contentMarkdown
        case .edit(let id):
            memoId = id
            // Prefer mirror body over a stale empty draft that could wipe the note.
            if let memo = try? env.mirror.resolveMemo(scope: scope, id: id) {
                title = memo.title ?? ""
                tagsText = memo.tags.joined(separator: ", ")
                contentMarkdown = memo.contentMarkdown
                contentJSON = (try? memo.contentJson.jsonString()) ?? contentJSON
                notebookId = memo.notebookId
                expectedRevision = memo.revision
                expectedContentHash = memo.contentHash
                memoId = memo.id
                // Overlay draft only when it still has body (or memo was already empty).
                if let draft = try? env.drafts.read(scope: scope, key: DraftRepository.memoKey(id)) {
                    let draftBody = draft.contentMarkdown.trimmingCharacters(in: .whitespacesAndNewlines)
                    let memoBody = memo.contentMarkdown.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !draftBody.isEmpty || memoBody.isEmpty {
                        title = draft.title
                        tagsText = draft.tagsText
                        contentMarkdown = draft.contentMarkdown
                        contentJSON = draft.contentJson ?? contentJSON
                        if !draft.notebookId.isEmpty { notebookId = draft.notebookId }
                        expectedRevision = draft.expectedRevision ?? expectedRevision
                    }
                }
            } else if let draft = try? env.drafts.read(scope: scope, key: DraftRepository.memoKey(id)) {
                title = draft.title
                tagsText = draft.tagsText
                contentMarkdown = draft.contentMarkdown
                contentJSON = draft.contentJson ?? contentJSON
                notebookId = draft.notebookId
                expectedRevision = draft.expectedRevision
            }
            baselineMarkdown = contentMarkdown
        }
    }

    /// After server-side rename/delete, pull the latest memo body into the editor.
    func reloadAfterResourceChange() async {
        guard case .edit(let id) = mode, let scope = env.session.dataScope else { return }
        // Prefer live server copy when online.
        if let remote = try? await env.session.client.getMemo(id: id) {
            try? env.mirror.upsertMemo(scope: scope, memo: remote)
            title = remote.title ?? ""
            tagsText = remote.tags.joined(separator: ", ")
            contentMarkdown = remote.contentMarkdown
            contentJSON = (try? remote.contentJson.jsonString()) ?? contentJSON
            expectedRevision = remote.revision
            expectedContentHash = remote.contentHash
            baselineMarkdown = contentMarkdown
            return
        }
        if let memo = try? env.mirror.resolveMemo(scope: scope, id: id) {
            title = memo.title ?? ""
            tagsText = memo.tags.joined(separator: ", ")
            contentMarkdown = memo.contentMarkdown
            contentJSON = (try? memo.contentJson.jsonString()) ?? contentJSON
            expectedRevision = memo.revision
            expectedContentHash = memo.contentHash
            baselineMarkdown = contentMarkdown
        }
    }

    func scheduleSave() {
        viewModel.scheduleSave {
            await persistDraftOrQueue()
        }
    }

    /// Synchronously persist the latest editor state to local SQLite (`mirror` + `outbox`).
    /// Never awaits network I/O and never blocks on an in-flight sync cycle, so background
    /// transitions and process kills cannot drop unsaved notes or edits.
    @discardableResult
    func persistLocalToStore(allowCreateLocal: Bool) -> Bool {
        guard let scope = env.session.dataScope else { return false }
        guard contentHydrated, !suppressPersistence else { return false }

        let generationAtStart = editGeneration
        // Last chance: only backfill Markdown when the editor supplied none. Never replace
        // valid TipTap Markdown with the intentionally limited native compatibility serializer.
        viewModel.reconcileMarkdownWithJSON()
        if viewModel.wouldClobberNonEmptyBody(isCreate: isCreate) {
            NSLog(
                "MemoEditView: skip persist — refusing body clobber baseText=%d nextText=%d",
                EditorContentCodec.plainTextFromMarkdown(baselineMarkdown).count,
                EditorContentCodec.plainText(markdown: contentMarkdown, json: contentJSON).count
            )
            isDirty = false
            return false
        }

        let now = EdgeEverDate.nowString()

        // Non-empty new notes auto-persist as real `local:` memos in SQLite + outbox
        // instead of using the shared `new` draft key, so a background kill preserves
        // the note in the list while the next "+" still starts blank.
        if isCreate, memoId == nil {
            guard allowCreateLocal else { return false }
            guard viewModel.hasPersistableCreateContent(untitledTitle: untitledNoteTitle) else {
                if generationAtStart == editGeneration {
                    isDirty = false
                }
                return false
            }
            guard !notebookId.isEmpty else {
                return false
            }
            do {
                let outcome = try MemoCreateCommit.commit(
                    scope: scope,
                    memoId: nil,
                    expectedRevision: nil,
                    expectedContentHash: nil,
                    notebookId: notebookId,
                    title: title,
                    untitledTitle: untitledNoteTitle,
                    contentMarkdown: contentMarkdown,
                    contentJSON: contentJSON,
                    tags: tags,
                    mirror: env.mirror,
                    outbox: env.outbox,
                    drafts: env.drafts,
                    now: now
                )
                switch outcome {
                case .createdLocal(let id), .updatedMaterialized(let id):
                    memoId = id
                    expectedRevision = 0
                    expectedContentHash = "local:\(id)"
                }
                if generationAtStart == editGeneration {
                    isDirty = false
                }
                NSLog(
                    "MemoEditView persist auto-create memo=%@ mdLen=%d",
                    memoId ?? "",
                    contentMarkdown.count
                )
                return true
            } catch {
                NSLog("MemoEditView persist auto-create failed: %@", error.localizedDescription)
                return false
            }
        }

        guard let currentMemoId = memoId else {
            return false
        }

        guard var memo = try? env.mirror.resolveMemo(scope: scope, id: currentMemoId) else {
            NSLog("MemoEditView persist: mirror miss for \(currentMemoId)")
            return false
        }
        memoId = memo.id

        let nextTitle = title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? untitledNoteTitle : title
        let existingTitle = (memo.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? untitledNoteTitle
            : (memo.title ?? "")
        let matchesMirror = existingTitle == nextTitle
            && memo.contentMarkdown == contentMarkdown
            && memo.notebookId == notebookId
            && memo.tags == tags
        if matchesMirror && !isDirty {
            return false
        }

        // Capture server base BEFORE writing local content. Never prefer a stale
        // in-memory expectedRevision that lagged behind a completed sync — that was
        // causing endless "Note changed before the offline draft could sync" conflicts.
        let rev = memo.revision
        let hash = memo.contentHash
        memo.title = nextTitle
        memo.contentMarkdown = contentMarkdown
        memo.contentText = contentMarkdown
        memo.tags = tags
        memo.notebookId = notebookId
        memo.updatedAt = now
        memo.excerpt = String(contentMarkdown.prefix(160))
        if let json = try? JSONValue.parse(contentJSON) {
            memo.contentJson = json
        }

        do {
            try env.mirror.upsertMemo(scope: scope, memo: memo)
            try env.outbox.enqueueUpdate(
                scope: scope,
                payload: MemoUpdatePayload(
                    memoId: memo.id,
                    expectedRevision: rev,
                    expectedContentHash: hash,
                    title: nextTitle,
                    contentMarkdown: contentMarkdown,
                    contentJson: contentJSON,
                    notebookId: notebookId,
                    tags: tags
                )
            )
        } catch {
            NSLog("MemoEditView persist update failed memo=%@ error=%@", memo.id, error.localizedDescription)
            return false
        }

        expectedRevision = rev
        expectedContentHash = hash
        if !isCreate {
            try? env.drafts.write(
                scope: scope,
                draft: viewModel.makeDraft(
                    key: DraftRepository.memoKey(memo.id),
                    expectedRevision: rev,
                    updatedAt: now
                )
            )
        }
        if generationAtStart == editGeneration {
            isDirty = false
        }
        NSLog(
            "MemoEditView persist update memo=%@ baseRev=%d mdLen=%d hasImg=%d jsonHasImg=%d",
            memo.id,
            rev,
            contentMarkdown.count,
            contentMarkdown.contains("/api/v1/resources/") ? 1 : 0,
            contentJSON.contains("/api/v1/resources/") ? 1 : 0
        )
        return true
    }

    func syncPersistedEdits() async {
        guard let scope = env.session.dataScope else { return }
        guard !isSaving else { return }
        isSaving = true
        defer {
            isSaving = false
            if isDirty, !suppressPersistence {
                scheduleSave()
            }
        }
        await env.runSyncCycle()
        // Refresh base from mirror after flush so the next keystroke doesn't reuse a dead revision.
        if let id = memoId, let refreshed = try? env.mirror.resolveMemo(scope: scope, id: id) {
            memoId = refreshed.id
            expectedRevision = refreshed.revision
            expectedContentHash = refreshed.contentHash
            if !isCreate, !isDirty {
                try? env.drafts.clear(scope: scope, key: DraftRepository.memoKey(refreshed.id))
            }
        }
    }

    func handleAppLeavingForeground() {
        guard contentHydrated, !suppressPersistence, !isCreating, !isUploading else { return }
        viewModel.cancelScheduledSave()
        // Stage 1: write synchronously to GRDB SQLite before iOS suspends or terminates the app.
        let persistedNow = persistLocalToStore(allowCreateLocal: true)
        // Stage 2: best-effort background task to pull any final WKWebView IME snapshot
        // and flush the outbox to the server if time permits.
        let bgGuard = BackgroundFlushTaskGuard()
        bgGuard.begin(name: "EdgeEverEditorBackgroundFlush")
        Task { @MainActor in
            defer { bgGuard.end() }
            await pullEditorSnapshotIfPossible()
            let persistedAfterSnapshot = persistLocalToStore(allowCreateLocal: true)
            if persistedNow || persistedAfterSnapshot {
                await syncPersistedEdits()
            }
        }
    }

    func persistDraftOrQueue() async {
        guard contentHydrated, !suppressPersistence else { return }
        let persisted = persistLocalToStore(allowCreateLocal: true)
        guard persisted else { return }
        await syncPersistedEdits()
    }

    func commitCreate() async {
        guard let scope = env.session.dataScope else { return }
        guard !notebookId.isEmpty else {
            error = env.preferences.t("请选择笔记本", en: "Choose a notebook", pl: "Wybierz notatnik")
            return
        }
        guard let finishedId = await viewModel.performCreateCommit(operation: {
            // Android createMutation: if image materialize already created a server memo,
            // Done/Back updates that memo — never mint a second local: create.
            let outcome = try MemoCreateCommit.commit(
                scope: scope,
                memoId: memoId,
                expectedRevision: expectedRevision,
                expectedContentHash: expectedContentHash,
                notebookId: notebookId,
                title: title,
                untitledTitle: env.preferences.t("无标题笔记", en: "Untitled note", pl: "Notatka bez tytułu"),
                contentMarkdown: contentMarkdown,
                contentJSON: contentJSON,
                tags: tags,
                mirror: env.mirror,
                outbox: env.outbox,
                drafts: env.drafts
            )
            switch outcome {
            case .createdLocal(let id), .updatedMaterialized(let id):
                memoId = id
            }
            // Prefer mirror id after sync (create may remap local: → server id).
            var resolvedFinishedId = memoId!
            // Belt-and-suspenders: clear create draft again after commit (race with in-flight write).
            try? env.drafts.clear(scope: scope, key: DraftRepository.newKey)
            await env.runSyncCycle()
            if let id = memoId, let refreshed = try? env.mirror.resolveMemo(scope: scope, id: id) {
                expectedRevision = refreshed.revision
                expectedContentHash = refreshed.contentHash
                memoId = refreshed.id
                resolvedFinishedId = refreshed.id
            }
            // Clear again after sync — materialize/persist paths may have re-touched `new`.
            try? env.drafts.clear(scope: scope, key: DraftRepository.newKey)
            return resolvedFinishedId
        }) else { return }
        onCreateFinished?(finishedId)
        // Create modal sits on the list already; WorkspaceView reloads on cover dismiss.
        dismiss()
    }

    func flushPending() async {
        await drainPendingSave()
        _ = persistLocalToStore(allowCreateLocal: false)
        await syncPersistedEdits()
    }

    /// Wait for an in-flight autosave before forcing the latest editor generation to disk.
    func drainPendingSave() async {
        await viewModel.drainScheduledSave {
            await persistDraftOrQueue()
        }
    }
}
