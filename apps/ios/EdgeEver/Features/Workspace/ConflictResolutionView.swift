import SwiftUI

/// Minimal conflict UI: discard local queue item and rehydrate from server.
struct ConflictResolutionView: View {
    @Environment(AppEnvironment.self) private var env
    let item: OutboxItem
    var onResolved: () -> Void

    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 14) {
                Text(env.preferences.t(
                    "本地草稿与服务器版本不一致。你可以丢弃本地更改并采用云端内容，或稍后再处理。",
                    en: "The local draft differs from the server version. Discard local changes and use the cloud version, or resolve it later.",
                    pl: "Lokalny szkic różni się od wersji na serwerze. Odrzuć lokalne zmiany i użyj wersji z chmury lub rozwiąż to później."
                ))
                    .font(.subheadline)
                    .foregroundStyle(AppTheme.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                if let err = item.lastError {
                    Text(err).font(.caption).foregroundStyle(AppTheme.danger)
                }
                if let error {
                    Text(error).font(.caption).foregroundStyle(AppTheme.danger)
                }
                HStack(spacing: 10) {
                    Button {
                        Task { await discardLocal() }
                    } label: {
                        Text(env.preferences.t("丢弃本地", en: "Discard local", pl: "Odrzuć lokalne"))
                            .foregroundStyle(.white)
                            .frame(minHeight: 36)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(AppTheme.dangerAction)
                    .disabled(busy)
                    Button(env.preferences.t("稍后", en: "Later", pl: "Później")) { onResolved() }
                        .buttonStyle(.bordered)
                        .tint(AppTheme.title)
                        .disabled(busy)
                }
                Spacer(minLength: 0)
            }
            .padding(20)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(AppTheme.background.ignoresSafeArea())
            .navigationTitle(env.preferences.t("同步冲突", en: "Sync conflict", pl: "Konflikt synchronizacji"))
            .navigationBarTitleDisplayMode(.inline)
        }
        .presentationDetents([.medium, .large])
        .preferredColorScheme(env.preferences.colorScheme)
    }

    private func discardLocal() async {
        guard let scope = env.session.dataScope else { return }
        busy = true
        defer { busy = false }
        do {
            let remote = try await env.session.client.getMemo(id: item.memoId, includeDeleted: true)
            _ = try env.outbox.remove(scope: scope, id: item.id, expectedVersion: nil)
            try env.mirror.upsertMemo(scope: scope, memo: remote)
            try env.drafts.clear(scope: scope, key: DraftRepository.memoKey(item.memoId))
            onResolved()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
