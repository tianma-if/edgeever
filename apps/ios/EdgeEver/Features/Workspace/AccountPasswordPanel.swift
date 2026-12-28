import SwiftUI

struct AccountPasswordPanel: View {
    @Environment(AppEnvironment.self) private var env
    @State private var showSheet = false
    @State private var passwordChanged = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(env.preferences.t(
                "登录安全",
                en: "Sign-in security",
                ja: "ログインセキュリティ",
                pl: "Bezpieczeństwo logowania"
            ))
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(AppTheme.secondary)
            .padding(.horizontal, 6)
            .padding(.bottom, 8)

            Button {
                passwordChanged = false
                showSheet = true
            } label: {
                HStack(spacing: 12) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .fill(AppTheme.searchFill)
                            .frame(width: 32, height: 32)
                        Image(systemName: "key.fill")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(AppTheme.meta)
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(env.preferences.t("修改密码", en: "Change password", ja: "パスワードを変更", pl: "Zmień hasło"))
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(AppTheme.title)
                        Text(env.preferences.t(
                            "定期更新密码有助于保护账号安全。",
                            en: "Updating your password regularly helps protect your account.",
                            ja: "パスワードを定期的に更新すると、アカウントの保護に役立ちます。",
                            pl: "Regularna zmiana hasła pomaga chronić konto."
                        ))
                        .font(.system(size: 12))
                        .foregroundStyle(AppTheme.secondary)
                        .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(AppTheme.muted)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .frame(minHeight: 60)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .stroke(AppTheme.border, lineWidth: 1)
            )
            .shadow(color: Color.black.opacity(0.04), radius: 3, x: 0, y: 1)

            if passwordChanged {
                Text(env.preferences.t("密码已修改成功。", en: "Password updated.", ja: "パスワードを変更しました。", pl: "Zaktualizowano hasło."))
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(AppTheme.meta)
                    .padding(.horizontal, 6)
                    .padding(.top, 8)
            }
        }
        .sheet(isPresented: $showSheet) {
            ChangePasswordSheet {
                passwordChanged = true
            }
        }
    }
}

private struct ChangePasswordSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss

    let onCompleted: () -> Void

    private enum Field: Hashable {
        case current, next, confirm
    }

    @State private var currentPassword = ""
    @State private var newPassword = ""
    @State private var confirmPassword = ""
    @State private var errorMessage: String?
    @State private var busy = false
    @FocusState private var focusedField: Field?

    private var canSubmit: Bool {
        !currentPassword.isEmpty && !newPassword.isEmpty && !confirmPassword.isEmpty && !busy
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(env.preferences.t(
                        "修改后会保留当前设备登录，并退出其他设备上的登录会话。",
                        en: "Keeps this device signed in and signs out other sessions.",
                        ja: "この端末のログインは維持し、他の端末のセッションは終了します。",
                        pl: "To urządzenie pozostanie zalogowane, a pozostałe sesje zostaną wylogowane."
                    ))
                    .font(.system(size: 13))
                    .foregroundStyle(AppTheme.secondary)
                    .fixedSize(horizontal: false, vertical: true)

                    passwordField(
                        env.preferences.t("当前密码", en: "Current password", ja: "現在のパスワード", pl: "Bieżące hasło"),
                        text: $currentPassword,
                        field: .current,
                        contentType: .password,
                        submitLabel: .next
                    ) {
                        focusedField = .next
                    }

                    passwordField(
                        env.preferences.t("新密码", en: "New password", ja: "新しいパスワード", pl: "Nowe hasło"),
                        text: $newPassword,
                        field: .next,
                        contentType: .newPassword,
                        submitLabel: .next
                    ) {
                        focusedField = .confirm
                    }

                    passwordField(
                        env.preferences.t("确认新密码", en: "Confirm password", ja: "新しいパスワード（確認）", pl: "Potwierdź hasło"),
                        text: $confirmPassword,
                        field: .confirm,
                        contentType: .newPassword,
                        submitLabel: .done
                    ) {
                        if canSubmit { Task { await submit() } }
                    }

                    if let errorMessage {
                        Text(errorMessage)
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(AppTheme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    Button {
                        Task { await submit() }
                    } label: {
                        HStack(spacing: 8) {
                            if busy {
                                ProgressView().tint(AppTheme.primaryActionText)
                            }
                            Text(busy
                                ? env.preferences.t("正在修改…", en: "Updating…", ja: "変更中…", pl: "Aktualizowanie…")
                                : env.preferences.t("修改密码", en: "Change password", ja: "パスワードを変更", pl: "Zmień hasło"))
                                .font(.system(size: 15, weight: .semibold))
                        }
                        .foregroundStyle(AppTheme.primaryActionText)
                        .frame(maxWidth: .infinity)
                        .frame(minHeight: 48)
                        .background(AppTheme.title)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .opacity(canSubmit ? 1 : 0.42)
                    }
                    .buttonStyle(.plain)
                    .disabled(!canSubmit)
                    .padding(.top, 4)
                }
                .padding(18)
            }
            .background(AppTheme.background.ignoresSafeArea())
            .navigationTitle(env.preferences.t("修改密码", en: "Change password", ja: "パスワードを変更", pl: "Zmień hasło"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(env.preferences.t("取消", en: "Cancel", ja: "キャンセル", pl: "Anuluj")) {
                        dismiss()
                    }
                    .disabled(busy)
                }
            }
        }
        .interactiveDismissDisabled(busy)
        .preferredColorScheme(env.preferences.colorScheme)
    }

    private func passwordField(
        _ label: String,
        text: Binding<String>,
        field: Field,
        contentType: UITextContentType,
        submitLabel: SubmitLabel,
        onSubmit: @escaping () -> Void
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(AppTheme.meta)
            SecureField("••••••••", text: text)
                .textContentType(contentType)
                .submitLabel(submitLabel)
                .focused($focusedField, equals: field)
                .onSubmit(onSubmit)
                .onChange(of: text.wrappedValue) { _, _ in
                    if errorMessage != nil { errorMessage = nil }
                }
                .font(.system(size: 15))
                .padding(.horizontal, 14)
                .frame(minHeight: 46)
                .background(AppTheme.inputFill)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(AppTheme.inputBorder, lineWidth: 1)
                )
        }
    }

    private func submit() async {
        errorMessage = nil
        if newPassword.count < 8 {
            errorMessage = env.preferences.t("新密码至少需要 8 个字符", en: "Password must be at least 8 characters", ja: "パスワードは 8 文字以上必要です", pl: "Hasło musi mieć co najmniej 8 znaków")
            return
        }
        if newPassword != confirmPassword {
            errorMessage = env.preferences.t("两次输入的新密码不一致", en: "Passwords do not match", ja: "新しいパスワードが一致しません", pl: "Hasła nie są zgodne")
            return
        }
        busy = true
        defer { busy = false }
        do {
            try await env.session.client.changePassword(
                current: currentPassword,
                newPassword: newPassword,
                confirm: confirmPassword
            )
            onCompleted()
            dismiss()
        } catch {
            if let api = error as? APIError, api.code == "invalid_current_password" {
                errorMessage = env.preferences.t("当前密码不正确。", en: "The current password is incorrect.", ja: "現在のパスワードが正しくありません。", pl: "Bieżące hasło jest nieprawidłowe.")
            } else {
                errorMessage = error.localizedDescription
            }
        }
    }
}
