import SwiftUI
import UIKit

struct ApiTokensView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var tokens: [ApiToken] = []
    @State private var scopes: [String] = []
    @State private var isLoading = true
    @State private var newName = ""
    @State private var createdToken: String?
    @State private var copiedToken = false
    @State private var error: String?

    private var canCreate: Bool {
        !newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        VStack(spacing: 16) {
            if let error {
                Text(error).font(.system(size: 13)).foregroundStyle(AppTheme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if isLoading && tokens.isEmpty {
                HStack(spacing: 10) {
                    ProgressView()
                    Text(env.preferences.t("正在加载 Token…", en: "Loading tokens…", ja: "トークンを読み込み中…", pl: "Wczytywanie tokenów…"))
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.secondary)
                }
                .frame(maxWidth: .infinity)
                .padding(20)
                .background(AppTheme.card)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            } else if tokens.isEmpty {
                Text(env.preferences.t("暂无 API Token", en: "No API tokens yet", ja: "API トークンはまだありません", pl: "Brak tokenów API"))
                    .font(.system(size: 13))
                    .foregroundStyle(AppTheme.secondary)
                    .frame(maxWidth: .infinity)
                    .padding(20)
                    .background(AppTheme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(tokens.enumerated()), id: \.element.id) { index, token in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(token.name)
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(AppTheme.title)
                                Text(token.scopes.joined(separator: ", "))
                                    .font(.system(size: 12))
                                    .foregroundStyle(AppTheme.secondary)
                            }
                            Spacer()
                            Button(role: .destructive) {
                                Task {
                                    try? await env.session.client.revokeApiToken(id: token.id)
                                    await load()
                                }
                            } label: {
                                Text(env.preferences.t("吊销", en: "Revoke", pl: "Unieważnij"))
                                    .font(.system(size: 13, weight: .bold))
                                    .frame(minWidth: 44, minHeight: 44)
                                    .contentShape(Rectangle())
                            }
                        }
                        .padding(.leading, 16)
                        .padding(.trailing, 8)
                        .padding(.vertical, 8)
                        .overlay(alignment: .top) {
                            if index > 0 { Rectangle().fill(AppTheme.cardBorder).frame(height: 1) }
                        }
                    }
                }
                .background(AppTheme.card)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            }

            VStack(alignment: .leading, spacing: 10) {
                Text(env.preferences.t("新建", en: "Create", pl: "Utwórz"))
                    .font(.system(size: 14, weight: .heavy))
                    .foregroundStyle(AppTheme.title)
                TextField(env.preferences.t("名称", en: "Name", pl: "Nazwa"), text: $newName)
                    .foregroundStyle(AppTheme.title)
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(AppTheme.inputFill)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(AppTheme.inputBorder, lineWidth: 1))
                Button {
                    Task { await create() }
                } label: {
                    Text(env.preferences.t("创建 Token", en: "Create token", pl: "Utwórz token"))
                        .font(.system(size: 14, weight: .heavy))
                        .foregroundStyle(canCreate ? AppTheme.primaryActionText : AppTheme.disabledText)
                        .frame(maxWidth: .infinity)
                        .frame(height: 44)
                        .background(canCreate ? AppTheme.charcoalAction : AppTheme.disabledFill)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.plain)
                .disabled(!canCreate)
                if let createdToken {
                    HStack(spacing: 8) {
                        Text(createdToken)
                            .font(.system(size: 12, design: .monospaced))
                            .foregroundStyle(AppTheme.title)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Button {
                            UIPasteboard.general.string = createdToken
                            copiedToken = true
                            DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                                copiedToken = false
                            }
                        } label: {
                            Label(
                                copiedToken
                                    ? env.preferences.t("已复制", en: "Copied", ja: "コピー済み", pl: "Skopiowano")
                                    : env.preferences.t("复制", en: "Copy", ja: "コピー", pl: "Kopiuj"),
                                systemImage: copiedToken ? "checkmark" : "doc.on.doc"
                            )
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(AppTheme.title)
                            .padding(.horizontal, 10)
                            .frame(minHeight: 36)
                            .background(AppTheme.searchFill)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(10)
                    .background(AppTheme.inputFill)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(AppTheme.border, lineWidth: 1))
                }
            }
            .padding(16)
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
        }
        .task { await load() }
    }

    private func load() async {
        isLoading = true
        defer { isLoading = false }
        do {
            let res = try await env.session.client.listApiTokens()
            tokens = res.apiTokens
            scopes = res.availableScopes
        } catch { self.error = error.localizedDescription }
    }

    private func create() async {
        let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        do {
            let created = try await env.session.client.createApiToken(
                name: trimmed,
                scopes: scopes.isEmpty ? ["memos:read", "memos:write"] : scopes
            )
            createdToken = created.token
            copiedToken = false
            newName = ""
            await load()
        } catch { self.error = error.localizedDescription }
    }
}
