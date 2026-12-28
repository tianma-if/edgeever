import SwiftUI

struct UsersManagementView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var users: [InstanceUser] = []
    @State private var isLoading = true
    @State private var username = ""
    @State private var password = ""
    @State private var error: String?

    private var canCreate: Bool {
        !username.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !password.isEmpty
    }

    var body: some View {
        VStack(spacing: 16) {
            if let error {
                Text(error).font(.system(size: 13)).foregroundStyle(AppTheme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if isLoading && users.isEmpty {
                HStack(spacing: 10) {
                    ProgressView()
                    Text(env.preferences.t("正在加载成员…", en: "Loading members…", ja: "メンバーを読み込み中…", pl: "Wczytywanie członków…"))
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.secondary)
                }
                .frame(maxWidth: .infinity)
                .padding(20)
                .background(AppTheme.card)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            } else if users.isEmpty {
                Text(env.preferences.t("暂无成员", en: "No members yet", ja: "メンバーはまだありません", pl: "Brak członków"))
                    .font(.system(size: 13))
                    .foregroundStyle(AppTheme.secondary)
                    .frame(maxWidth: .infinity)
                    .padding(20)
                    .background(AppTheme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(users.enumerated()), id: \.element.id) { index, user in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(user.displayName ?? user.username)
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(AppTheme.title)
                                Text("@\(user.username) · \(user.role)")
                                    .font(.system(size: 12))
                                    .foregroundStyle(AppTheme.secondary)
                            }
                            Spacer()
                            if user.isDisabled {
                                Text(env.preferences.t("已禁用", en: "Disabled", pl: "Wyłączony"))
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(AppTheme.danger)
                            }
                            if user.role != "owner" {
                                Button {
                                    Task {
                                        _ = try? await env.session.client.updateUser(
                                            userId: user.id,
                                            displayName: nil,
                                            password: nil,
                                            isDisabled: !user.isDisabled
                                        )
                                        await load()
                                    }
                                } label: {
                                    Text(user.isDisabled
                                        ? env.preferences.t("启用", en: "Enable", pl: "Włącz")
                                        : env.preferences.t("禁用", en: "Disable", pl: "Wyłącz"))
                                    .font(.system(size: 13, weight: .bold))
                                    .frame(minWidth: 44, minHeight: 44)
                                    .contentShape(Rectangle())
                                }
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
                Text(env.preferences.t("创建成员", en: "Create member", pl: "Utwórz członka"))
                    .font(.system(size: 14, weight: .heavy))
                    .foregroundStyle(AppTheme.title)
                TextField(env.preferences.t("用户名", en: "Username", pl: "Nazwa użytkownika"), text: $username)
                    .foregroundStyle(AppTheme.title)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(AppTheme.inputFill)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(AppTheme.inputBorder, lineWidth: 1))
                SecureField(env.preferences.t("密码", en: "Password", pl: "Hasło"), text: $password)
                    .foregroundStyle(AppTheme.title)
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(AppTheme.inputFill)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(AppTheme.inputBorder, lineWidth: 1))
                Button {
                    Task {
                        let trimmed = username.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !trimmed.isEmpty, !password.isEmpty else { return }
                        do {
                            _ = try await env.session.client.createUser(
                                username: trimmed, displayName: nil, password: password
                            )
                            username = ""
                            password = ""
                            await load()
                        } catch { self.error = error.localizedDescription }
                    }
                } label: {
                    Text(env.preferences.t("创建", en: "Create", pl: "Utwórz"))
                        .font(.system(size: 14, weight: .heavy))
                        .foregroundStyle(canCreate ? AppTheme.primaryActionText : AppTheme.disabledText)
                        .frame(maxWidth: .infinity)
                        .frame(height: 44)
                        .background(canCreate ? AppTheme.charcoalAction : AppTheme.disabledFill)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.plain)
                .disabled(!canCreate)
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
            users = try await env.session.client.listUsers()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
